import {planTransportReshape} from '@cityzen/shared';
import { freeformRoadIdsAt, planLiveRoadLots, proposedFreeformRoads, normalizeGridSlots } from '@cityzen/shared';
import { quoteRoadParcels, isParcelZone, parcelAt, surfacePolygons, type ParcelStroke } from '@cityzen/shared';
import { parcelOverlay } from '../world/ParcelOverlay.js';
import { planFreeformTransport, smoothTransportStroke, supportsFreeformTransport, type TransportDrawMode } from '@cityzen/shared';
import { buildFreeformTransport } from '../world/FreeformTransportSurface.js';
import { FARM_USES, getFarmTileProblem, isStuntPiece, layoutStuntTrack, quoteFarmParcel, stuntSnapHeading, type FarmUse } from '@cityzen/shared';
import * as THREE from 'three';
import {
  BuildingType, resolveRoundaboutPlacement,
  type Position,
  type CityState,
  type EdgeDirection,
  type PlacedBuilding,
  type PlaceBuildingsPayload,
  type RoadOrientation,
  type UtilityLayer,
  type ZoneDensity,
  type ZoneType,
  getZoneColor,
  canCrossRail,
  findGridBuildingToDemolish,
  isGeneratorBuilding,
  isPowerConductorBuilding,
  isRailStation,
  isRailTrack,
  isRoad,
  isSewageFacilityBuilding,
  isUtilityConduit,
  isCityWall,
  isWaterConduit,
  isWaterFacilityBuilding,
  isWaterfront,
  isZone,
  BUILDING_DEFS,
  ZONE_DENSITY_COSTS,
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  MAX_ROAD_ELEVATION,
  ROAD_ELEVATION_STEP,
  normalizeRoadElevation,
  POWER_GENERATOR_RADIUS,
  POWER_LINE_RADIUS,
  POWER_MAX_SPAN,
  POWER_PYLON_STEP,
  POWER_SUBSTATION_RADIUS,
  canPlaceBuilding,
  getRailStationTrackRow,
  isRailStationFlipped,
  computePowerCableSpans,
  getEffectiveSize,
  getPlacementCost,
  getRoadUpgradeCredit,
  planZoneStreets,
  getSubstationUpgradeRadiusBonus,
  getBaseServiceRadius,
  getWaterfrontFacing,
  replacesRoads,
  resolveWaterfrontOrientation,
  HEADINGS,
  isRoadDrivable,
  type Heading,
} from '@cityzen/shared';
import { stuntRampFacing } from '../world/StuntRamps.js';
import { SIDES, indexRoads, type RoadTile } from '../world/RoadSurface.js';
import { alignModelToRoad, canAlignToRoad } from '../world/RoadAlignment.js';
import { serviceFront } from '../world/ServiceModels.js';
import { buildServiceRadiusMesh } from '../world/ServiceCoverageOverlay.js';
import {
  BuildingFactory,
  type ConduitConnections,
  type ConduitDirection,
} from '../world/BuildingFactory.js';
import type { GridRect } from '../world/CityBuildings.js';
import { isBuildingModelReady } from '../world/ImportedBuildings.js';
import { CITY_STYLES, type CityStyleId } from '../world/CityStyle.js';
import { GridRaycaster } from './Raycaster.js';
import { getGround, groundAt, groundPad } from '../world/ground.js';
import {
  computeWideRoadStroke,
  isWideRoadType,
  resolveWideRoadPlacement,
  type CursorPoint,
} from './wideRoadAlignment.js';
import type { ToolMode } from '../ui/BuildTools.js';
import { drapeAt, drapeGeometry } from '../world/drape.js';
import { hasParkingStructure, layoutParkingLots, paintParkingLot, parkingRect } from '../world/ParkingLayout.js';
import { MeshBuilder } from '../world/MeshBuilder.js';
import { POLE_WIRE_OFFSET, POLE_WIRE_Y, POWER_POLE_NODE, createPoleSiter } from '../world/PowerPoles.js';

function disposePreviewGroup(group: THREE.Group): void {
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Line)) return;
    if (child instanceof THREE.InstancedMesh) child.dispose();
    if (!child.userData.sharedGeometry) child.geometry.dispose();
    if (!child.userData.sharedMaterial) {
      if (Array.isArray(child.material)) {
        for (const m of child.material) m.dispose();
      } else {
        child.material.dispose();
      }
    }
  });
}

function isLineDragType(type: BuildingType): boolean {
  return (isRoad(type) && !replacesRoads(type))
    || (isRailTrack(type) && type !== BuildingType.RAIL_CROSSING)
    || isCityWall(type)
    || isUtilityConduit(type);
}

function supportsRoadElevationType(type: BuildingType | null): boolean {
  return Boolean(type && ((isRoad(type) && !replacesRoads(type))
    || (isRailTrack(type) && type !== BuildingType.RAIL_CROSSING)));
}

function addElevationPreviewPiers(
  parent: THREE.Object3D,
  w: number,
  d: number,
  lift: number,
  valid: boolean,
): void {
  if (lift <= 0.02) return;
  const mat = new THREE.MeshBasicMaterial({
    color: valid ? 0x94a3b8 : 0xf87171,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const pierH = lift;
  const colGeo = new THREE.CylinderGeometry(0.07 * CELL_SIZE, 0.09 * CELL_SIZE, pierH, 8);
  const offsets: Array<[number, number]> = w > CELL_SIZE || d > CELL_SIZE
    ? [[-w * 0.28, -d * 0.28], [w * 0.28, -d * 0.28], [-w * 0.28, d * 0.28], [w * 0.28, d * 0.28]]
    : [[-0.26 * CELL_SIZE, 0], [0.26 * CELL_SIZE, 0]];
  for (const [ox, oz] of offsets) {
    const col = new THREE.Mesh(colGeo, mat);
    col.position.set(ox, -pierH / 2, oz);
    parent.add(col);
  }
}

function isRectDragType(type: BuildingType): boolean {
  return isZone(type) || isParkingLot(type);
}

/** Open parking, laid out over the rectangle drawn for it. Eras that park in a building place it tile by tile. */
function isParkingLot(type: BuildingType): boolean {
  return type === BuildingType.PARKING && !hasParkingStructure();
}

function computeLineDragOrientation(start: Position, end: Position): RoadOrientation {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  return Math.abs(dx) >= Math.abs(dz) ? 'EW' : 'NS';
}

function computeStraightLine(start: Position, end: Position, stepW: number, stepD: number, gridSize: number = DEFAULT_GRID_SIZE): Position[] {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const positions: Position[] = [];
  const maxX = gridSize - stepW;
  const maxZ = gridSize - stepD;

  // Clamp the start so the line always begins within valid bounds
  const clampedStart: Position = {
    x: Math.max(0, Math.min(maxX, start.x)),
    z: Math.max(0, Math.min(maxZ, start.z)),
  };

  if (Math.abs(dx) >= Math.abs(dz)) {
    // Horizontal dominant — clamp end x to grid bounds
    const dir = dx >= 0 ? 1 : -1;
    const clampedEndX = Math.max(0, Math.min(maxX, end.x));
    const dist = Math.abs(clampedEndX - clampedStart.x);
    const steps = Math.floor(dist / stepW);
    for (let i = 0; i <= steps; i++) {
      positions.push({ x: clampedStart.x + i * stepW * dir, z: clampedStart.z });
    }
  } else {
    // Vertical dominant — clamp end z to grid bounds
    const dir = dz >= 0 ? 1 : -1;
    const clampedEndZ = Math.max(0, Math.min(maxZ, end.z));
    const dist = Math.abs(clampedEndZ - clampedStart.z);
    const steps = Math.floor(dist / stepD);
    for (let i = 0; i <= steps; i++) {
      positions.push({ x: clampedStart.x, z: clampedStart.z + i * stepD * dir });
    }
  }

  return positions;
}

/** The cells of a straight wall stroke. It leaves out the roads and railways it crosses, which get gates. */
function computeWallLine(state: CityState | null, start: Position, end: Position): Position[] {
  const line = computeStraightLine(start, end, 1, 1);
  if (!state) return line;
  const roads = new Set(state.buildings.filter(b => isRoad(b.type)).map(b => b.id));
  return line.filter(({ x, z }) => {
    const cell = state.grid[x]?.[z];
    return !cell?.railId && !(cell?.buildingId && roads.has(cell.buildingId));
  });
}

function getPowerRangeForType(type: BuildingType): number {
  if (type === BuildingType.ENERGY_SUBSTATION) return POWER_SUBSTATION_RADIUS;
  if (isGeneratorBuilding(type)) return POWER_GENERATOR_RADIUS;
  if (type === BuildingType.UTILITY_POWER_LINE) return POWER_LINE_RADIUS;
  return 0;
}

function hasConductorOnCell(state: CityState, x: number, z: number, ignoreBuildingId?: string): boolean {
  const cell = state.grid[x]?.[z];
  if (!cell) return false;
  if (cell.powerLineId && cell.powerLineId !== ignoreBuildingId) return true;
  if (cell.buildingId && cell.buildingId !== ignoreBuildingId) {
    const b = state.buildings.find(item => item.id === cell.buildingId);
    return Boolean(b && isPowerConductorBuilding(b.type));
  }
  return false;
}

/**
 * Computes spaced pylon positions along a free-angle line from `start` to `end`
 * (every `POWER_PYLON_STEP = 5` tiles, stretching overhead cables across the gap).
 * If `start` already holds a power plant/substation/pylon and the drag extends away,
 * skips placing a duplicate pylon at `start` so cables stretch cleanly from the existing anchor.
 */
function computeSpacedPowerLinePositions(
  state: CityState | null,
  start: Position,
  end: Position,
): Position[] {
  const maxCoord = (state?.grid.length || DEFAULT_GRID_SIZE) - 1;
  const s: Position = {
    x: Math.max(0, Math.min(maxCoord, start.x)),
    z: Math.max(0, Math.min(maxCoord, start.z)),
  };
  const e: Position = {
    x: Math.max(0, Math.min(maxCoord, end.x)),
    z: Math.max(0, Math.min(maxCoord, end.z)),
  };

  const dx = e.x - s.x;
  const dz = e.z - s.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.5) return [s];

  const segments = Math.max(1, Math.ceil(dist / POWER_PYLON_STEP));
  const startAnchored = Boolean(state && hasConductorOnCell(state, s.x, s.z));
  const endAnchored = Boolean(state && hasConductorOnCell(state, e.x, e.z));
  const out: Position[] = [];
  let prevAnchor: Position = s;

  for (let i = 0; i <= segments; i++) {
    if (i === 0 && startAnchored && segments >= 1) continue;
    if (i === segments && endAnchored && out.length > 0) continue;

    const t = i / segments;
    let px = Math.round(s.x + dx * t);
    let pz = Math.round(s.z + dz * t);

    // If an intermediate tower lands on water or an unplaceable cell, nudge <= 1 tile onto dry ground
    if (state && i > 0 && i < segments) {
      const ok = canPlaceBuilding(
        state.grid, { x: px, z: pz }, BuildingType.UTILITY_POWER_LINE, state.resources, true, state.buildings,
      ).valid;
      if (!ok) {
        const nextX = s.x + dx * ((i + 1) / segments);
        const nextZ = s.z + dz * ((i + 1) / segments);
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const nx = px + ox;
          const nz = pz + oz;
          if (nx < 0 || nz < 0 || nx > maxCoord || nz > maxCoord) continue;
          if (Math.hypot(nx - prevAnchor.x, nz - prevAnchor.z) > POWER_MAX_SPAN) continue;
          if (Math.hypot(nextX - nx, nextZ - nz) > POWER_MAX_SPAN) continue;
          if (canPlaceBuilding(
            state.grid, { x: nx, z: nz }, BuildingType.UTILITY_POWER_LINE, state.resources, true, state.buildings,
          ).valid) {
            px = nx;
            pz = nz;
            break;
          }
        }
      }
    }

    if (out.length === 0 || out[out.length - 1].x !== px || out[out.length - 1].z !== pz) {
      out.push({ x: px, z: pz });
      prevAnchor = { x: px, z: pz };
    }
  }

  return out.length > 0 ? out : [e];
}

/**
 * Builds golden circular range rings and stretched catenary preview cables
 * for hovered or dragged power infrastructure.
 */
function buildPowerPreviewOverlay(
  state: CityState,
  ghostBuildings: PlacedBuilding[],
  radiusTiles: number,
  showCables: boolean,
  ignoreBuildingId?: string,
): THREE.Group {
  const group = new THREE.Group();
  const rWorld = (radiusTiles + 0.35) * CELL_SIZE;

  if (radiusTiles > 0 && ghostBuildings.length > 0) {
    const discGeo = new THREE.CircleGeometry(rWorld, 36).rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    });
    const ringGeo = new THREE.RingGeometry(rWorld - 0.07 * CELL_SIZE, rWorld, 44).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffeb3b,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Each reach is draped over the ground, so it reads on a slope instead of cutting into it.
    const ground = getGround();
    for (const gb of ghostBuildings) {
      const { w, d } = getEffectiveSize(gb.type, gb.orientation);
      const cx = (gb.position.x + w * 0.5) * CELL_SIZE;
      const cz = (gb.position.z + d * 0.5) * CELL_SIZE;
      const disc = new THREE.Mesh(drapeAt(discGeo, ground, cx, cz), discMat);
      disc.position.set(cx, 0.032, cz);
      disc.renderOrder = 4;
      const ring = new THREE.Mesh(drapeAt(ringGeo, ground, cx, cz), ringMat);
      ring.position.set(cx, 0.036, cz);
      ring.renderOrder = 5;
      group.add(disc, ring);
    }
  }

  if (showCables && ghostBuildings.length > 0) {
    const ghostIds = new Set(ghostBuildings.map(g => g.id));
    const existingConductors = state.buildings.filter(
      b => b.id !== ignoreBuildingId && isPowerConductorBuilding(b.type),
    );
    const activeGhosts = ghostBuildings.filter(
      g => !hasConductorOnCell(state, g.position.x, g.position.z, ignoreBuildingId),
    );
    if (activeGhosts.length > 0) {
      // Poles on a road stand on its sidewalk; run the preview cables to where they will be.
      const siteOf = createPoleSiter(state);
      const poleSite = (id: string) => {
        const b = ghostIds.has(id) ? activeGhosts.find(g => g.id === id) : existingConductors.find(c => c.id === id);
        return b?.type === BuildingType.UTILITY_POWER_LINE ? siteOf(b.position.x, b.position.z) : undefined;
      };
      const spans = computePowerCableSpans([...existingConductors, ...activeGhosts], POWER_MAX_SPAN)
        .filter(sp => ghostIds.has(sp.fromId) || ghostIds.has(sp.toId))
        .map(sp => {
          const a = poleSite(sp.fromId);
          const b = poleSite(sp.toId);
          return { ...sp, ax: a?.x ?? sp.ax, az: a?.z ?? sp.az, bx: b?.x ?? sp.bx, bz: b?.z ?? sp.bz };
        });

      if (spans.length > 0) {
        const SEGS = 6;
        const wireY = POLE_WIRE_Y * CELL_SIZE;
        const chordGeo = new THREE.CylinderGeometry(0.006 * CELL_SIZE, 0.006 * CELL_SIZE, 1, 6);
        const chordMat = new THREE.MeshBasicMaterial({
          color: 0xffeb3b,
          transparent: true,
          opacity: 0.9,
        });
        const wires = new THREE.InstancedMesh(chordGeo, chordMat, spans.length * 2 * SEGS);
        const upAxis = new THREE.Vector3(0, 1, 0);
        const p0 = new THREE.Vector3();
        const p1 = new THREE.Vector3();
        const delta = new THREE.Vector3();
        const mid = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scaleVec = new THREE.Vector3();
        const mat = new THREE.Matrix4();

        let wi = 0;
        for (const sp of spans) {
          const ax = sp.ax * CELL_SIZE;
          const az = sp.az * CELL_SIZE;
          const bx = sp.bx * CELL_SIZE;
          const bz = sp.bz * CELL_SIZE;
          const dx = bx - ax;
          const dz = bz - az;
          const len = Math.hypot(dx, dz) || 0.001;
          const perpX = (-dz / len) * POLE_WIRE_OFFSET * CELL_SIZE;
          const perpZ = (dx / len) * POLE_WIRE_OFFSET * CELL_SIZE;
          const sagMax = Math.min(0.2, 0.03 * Math.max(1, sp.distance)) * CELL_SIZE;

          for (const side of [-1, 1]) {
            const ox = side * perpX;
            const oz = side * perpZ;
            for (let s = 0; s < SEGS; s++) {
              const t0 = s / SEGS;
              const t1 = (s + 1) / SEGS;
              p0.set(ax + dx * t0 + ox, wireY - 4 * sagMax * t0 * (1 - t0), az + dz * t0 + oz);
              p1.set(ax + dx * t1 + ox, wireY - 4 * sagMax * t1 * (1 - t1), az + dz * t1 + oz);
              delta.subVectors(p1, p0);
              const segLen = delta.length();
              mid.addVectors(p0, p1).multiplyScalar(0.5);
              quat.setFromUnitVectors(upAxis, delta.normalize());
              scaleVec.set(1, segLen * 1.02, 1);
              mat.compose(mid, quat, scaleVec);
              wires.setMatrixAt(wi++, mat);
            }
          }
        }
        wires.count = wi;
        wires.computeBoundingSphere();
        group.add(wires);
      }
    }
  }

  return group;
}

export class BuildMode {
  private scene: THREE.Scene;
  private getCamera: () => THREE.Camera;
  private raycaster: GridRaycaster;
  private factory: BuildingFactory;

  private selectedType: BuildingType | null = null;
  private selectedDensity: ZoneDensity | null = null;
  private movingBuilding: PlacedBuilding | null = null;
  private preferredOrientation: RoadOrientation = 'EW';
  private manualOrientationOverride: RoadOrientation | null = null;
  /** The way a stunt ramp being placed or moved launches, once turned with R; null leaves it to face its road. */
  private heading: Heading | null = null;
  private styleId: CityStyleId = 'classic';
  private previewMesh: THREE.Group | null = null;
  private previewMeshKey: string | null = null;
  private currentHoverPos: Position | null = null;
  private currentHoverWorld: { x: number; z: number } | null = null;
  private lastMoveAnchorWorld: { x: number; z: number } | null = null;
  private hoverFlowDir: ConduitDirection = 'E';
  private dragStartWorld: { x: number; z: number } | null = null;

  // Tool mode & active utility layer
  private toolMode: ToolMode = 'pointer';
  private activeLayer: UtilityLayer = 'surface';
  private brushSize = 1;
  private roadElevation = 0;
  private transportDrawMode: TransportDrawMode = 'tile';
  private freeformPoints: Position[] = [];
  onTransportDrawModeChange: ((mode: TransportDrawMode) => void) | null = null;

  // Drag state (shared by line and rect drag)
  private isDragging = false;
  private unlimitedMoney = false;

  // Line drag state (for roads)
  private lineDragStart: Position | null = null;
  private lineDragPreviewGroup: THREE.Group | null = null;

  // Rectangle drag state (for zones and Auto Stunt area selection)
  private rectDragStart: Position | null = null;
  private rectPreviewGroup: THREE.Group | null = null;
  private areaSelectActive = false;

  // Bulldoze preview
  private bulldozePreviewGroup: THREE.Group | null = null;

  // Previews are only rebuilt when something relevant changes (see previewKey)
  private lastPreviewKey: string | null = null;

  // Touch placement: a tap puts a stroke start or a building ghost on the map, a one-finger drag
  // adjusts it, and nothing is built until confirmTouch().
  private touchPending = false;
  /** Ground point under the finger and the target's world point when an adjusting drag began. */
  private touchDragAnchor: { finger: { x: number; z: number }; target: { x: number; z: number } } | null = null;

  onPaint: ((stroke: PlaceBuildingsPayload) => void) | null = null;
  onPlace: ((pos: Position, type: BuildingType, density?: ZoneDensity, orientation?: RoadOrientation, heading?: Heading, elevation?: number) => void) | null = null;
  /** Fired whenever the road/rail elevation tier or its visibility changes. */
  onRoadElevationChange: ((elevation: number, visible: boolean) => void) | null = null;
  /** Fired when the player finishes dragging a rectangle in Auto Stunt area-select mode. */
  onAreaSelected: ((rect: GridRect) => void) | null = null;
  /** Live status while hovering or dragging an Auto Stunt area (`w === 0` while hovering before drag). */
  onStuntAreaStatus: ((info: { w: number; d: number; emptyCount: number; valid: boolean } | null) => void) | null = null;
  onMoveBuilding: ((building: PlacedBuilding, pos: Position, orientation?: RoadOrientation, heading?: Heading) => void) | null = null;
  onCancelMove: ((building: PlacedBuilding) => void) | null = null;
  onMoveStatusUpdate: ((building: PlacedBuilding | null, valid?: boolean, invalidReason?: string, rotatable?: boolean) => void) | null = null;
  onDemolish: ((pos: Position, layer: UtilityLayer, parcelId?: string) => void) | null = null;
  onEdgeRoadClick: ((direction: EdgeDirection, position: number) => boolean) | null = null;
  /** A pointer-tool tap on the ground outside the town, in world units. */
  onOutsideTap: ((x: number, z: number) => void) | null = null;
  /**
   * Checked first on every pointer-tool tap, with the screen position: returns
   * true when it handled the tap (a connection point beacon on the map edge).
   */
  onPointerPick: ((clientX: number, clientY: number) => boolean) | null = null;
  /** Types the pointer tool may select; null for all. */
  pickable: ((type: BuildingType) => boolean) | null = null;
  onSelectBuilding: ((building: PlacedBuilding | null) => void) | null = null;
  /** Reports the cost of what is about to be placed (null = nothing), whether affordable, any terrain-leveling fee included, and optional invalid placement hint. */
  onDragCostUpdate: ((cost: number | null, affordable?: boolean, gradingCost?: number, invalidReason?: string, note?: string) => void) | null = null;
  /** Footprint whose existing zoned buildings should step aside for a valid hover preview. */
  onPreviewClearance: ((rect: GridRect | null) => void) | null = null;
  /** A touch placement started (with whether it can rotate) or ended (null). */
  onTouchPendingChange: ((pending: { rotatable: boolean } | null) => void) | null = null;

  constructor(scene: THREE.Scene, getCamera: () => THREE.Camera, canvas: HTMLCanvasElement) {
    this.scene = scene;
    this.getCamera = getCamera;
    this.raycaster = new GridRaycaster(canvas);
    this.factory = new BuildingFactory();
  }

  private farmUse: FarmUse = 'crops';

  select(type: BuildingType, farmUse: FarmUse = 'crops'): void {
    this.farmUse = farmUse;
    if (this.areaSelectActive) {
      this.areaSelectActive = false;
      this.onStuntAreaStatus?.(null);
    }
    this.endTouch();
    if (this.movingBuilding) {
      this.movingBuilding = null;
      this.onMoveStatusUpdate?.(null);
    }
    this.cancelInteraction();
    this.selectedType = type;
    this.manualOrientationOverride = null;
    this.heading = null;
    this.lastPreviewKey = null;
    this.clearPreview();
    this.clearRectPreview();
    this.onRoadElevationChange?.(this.roadElevation, supportsRoadElevationType(type));
    this.onZoneLayoutChange?.();
  }

  /** Enters drag-a-rectangle mode to pick the zone where Auto Stunt will build. */
  selectStuntArea(): void {
    this.endTouch();
    if (this.movingBuilding) {
      this.movingBuilding = null;
      this.onMoveStatusUpdate?.(null);
    }
    this.selectedType = null;
    this.selectedDensity = null;
    this.areaSelectActive = true;
    this.manualOrientationOverride = null;
    this.heading = null;
    this.lastPreviewKey = null;
    this.clearPreview();
    this.clearLineDragPreview();
    this.clearRectPreview();
  }

  isStuntAreaSelected(): boolean {
    return this.areaSelectActive;
  }

  startMove(building: PlacedBuilding): void {
    this.selectedType = null;
    this.selectedDensity = null;
    if (this.areaSelectActive) {
      this.areaSelectActive = false;
      this.onStuntAreaStatus?.(null);
    }
    this.endTouch();
    this.movingBuilding = building;
    this.preferredOrientation = building.orientation ?? 'EW';
    this.manualOrientationOverride = building.orientation ?? null;
    this.heading = building.heading ?? null;
    this.cancelInteraction();
    this.clearPreview();
    this.clearBulldozePreview();
    this.lastPreviewKey = null;
    this.onDragCostUpdate?.(null);
    this.onMoveStatusUpdate?.(building, true, undefined, this.isRotatableType(building.type));
  }

  cancelMove(notify = false): void {
    const prev = this.movingBuilding;
    if (!prev) return;
    this.endTouch();
    this.movingBuilding = null;
    this.manualOrientationOverride = null;
    this.clearPreview();
    this.lastPreviewKey = null;
    this.onMoveStatusUpdate?.(null);
    if (notify) this.onCancelMove?.(prev);
  }

  isMoving(): boolean {
    return this.movingBuilding !== null;
  }

  getMovingBuilding(): PlacedBuilding | null {
    return this.movingBuilding;
  }

  isRotatableType(type: BuildingType): boolean {
    return isWaterfront(type)
      || isStuntPiece(type)
      || type === BuildingType.TRANS_HARBOR
      || isRailStation(type)
      || (!isZone(type) && !isRoad(type) && BUILDING_DEFS[type].size.w !== BUILDING_DEFS[type].size.d);
  }

  setDensity(density: ZoneDensity | null): void {
    this.selectedDensity = density;
    this.lastPreviewKey = null;
  }

  rotateSelection(): void {
    // A stunt piece turns a quarter clockwise each time, starting from the way it stands.
    const stuntType = this.movingBuilding?.type ?? this.selectedType;
    if (stuntType && isStuntPiece(stuntType)) {
      const from = this.heading ?? this.unturnedStuntHeading(this.currentCityState, this.currentHoverPos, this.movingBuilding?.id);
      this.heading = HEADINGS[(HEADINGS.indexOf(from) + 1) % HEADINGS.length];
      this.lastPreviewKey = null;
      return;
    }
    this.preferredOrientation = this.preferredOrientation === 'EW' ? 'NS' : 'EW';
    this.manualOrientationOverride = this.preferredOrientation;
    this.hoverFlowDir = this.preferredOrientation === 'NS' ? 'S' : 'E';
    this.lastPreviewKey = null;
  }

  deselect(): void {
    this.endTouch();
    this.selectedType = null;
    this.selectedDensity = null;
    if (this.areaSelectActive) {
      this.areaSelectActive = false;
      this.onStuntAreaStatus?.(null);
    }
    if (this.movingBuilding) {
      this.movingBuilding = null;
      this.onMoveStatusUpdate?.(null);
    }
    this.manualOrientationOverride = null;
    this.cancelInteraction();
    this.clearHover();
    this.onRoadElevationChange?.(this.roadElevation, false);
    this.onZoneLayoutChange?.();
  }

  zoneLayout: 'road' | 'grid' = 'road';
  parcelWidth = 1.5;
  parcelDepth = 2;
  onZoneLayoutChange: (() => void) | null = null;
  supportsRoadLots(): boolean {
    return !this.movingBuilding && this.toolMode === 'build' && !!this.selectedType && isParcelZone(this.selectedType)
      && !!this.currentCityState?.buildings.some(b => isRoad(b.type) && b.freeformSegments?.length);
  }
  setZoneLayout(mode: 'road' | 'grid', width = this.parcelWidth, depth = this.parcelDepth): void {
    this.cancelTouch(); this.cancelInteraction();
    this.zoneLayout = mode; this.parcelWidth = width; this.parcelDepth = depth;
    this.lastPreviewKey = null; this.onZoneLayoutChange?.();
    if (this.currentCityState) this.updatePreview(this.currentCityState);
  }
  private usesRoadLots(): boolean { return this.zoneLayout === 'road' && this.supportsRoadLots(); }
  private parcelStroke(): ParcelStroke {
    const end = this.currentHoverWorld ?? { x: this.currentHoverPos!.x * CELL_SIZE, z: this.currentHoverPos!.z * CELL_SIZE };
    const start = this.dragStartWorld ?? end;
    return { start: { x: start.x / CELL_SIZE, z: start.z / CELL_SIZE }, end: { x: end.x / CELL_SIZE, z: end.z / CELL_SIZE }, width: this.parcelWidth, depth: this.parcelDepth };
  }

  freeformEditMode = false;
  private editRoadIds: string[] = [];
  setFreeformEditMode(enabled: boolean): void {
    this.cancelTouch();this.cancelInteraction();this.freeformEditMode=enabled;this.lastPreviewKey=null;
    if(this.currentCityState)this.updatePreview(this.currentCityState);
  }
  private beginFreeformEdit(world: Position): void {
    this.editRoadIds=this.freeformEditMode && this.selectedType && supportsFreeformTransport(this.selectedType) && this.currentCityState
      ? freeformRoadIdsAt(this.currentCityState.buildings,{x:world.x/CELL_SIZE,z:world.z/CELL_SIZE},isRailTrack(this.selectedType)) : [];
  }

  getTransportDrawMode(): TransportDrawMode { return this.transportDrawMode; }

  setTransportDrawMode(mode: TransportDrawMode): void {
    if (mode === this.transportDrawMode) return;
    this.cancelTouch();
    this.cancelInteraction();
    this.transportDrawMode = mode;
    if (mode === 'freeform') this.roadElevation = 0;
    this.lastPreviewKey = null;
    this.onTransportDrawModeChange?.(mode);
    this.onRoadElevationChange?.(this.roadElevation, this.supportsActiveRoadElevation());
    if (this.currentCityState) this.updatePreview(this.currentCityState);
  }

  private usesFreeform(): boolean {
    return this.transportDrawMode === 'freeform' && supportsFreeformTransport(this.selectedType);
  }

  private appendFreeformPoint(world: Position): void {
    const size = this.currentCityState?.grid.length ?? DEFAULT_GRID_SIZE;
    const p = { x: Math.max(.001, Math.min(size - .001, world.x / CELL_SIZE)),
      z: Math.max(.001, Math.min(size - .001, world.z / CELL_SIZE)) };
    const last = this.freeformPoints.at(-1);
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) >= .28) {
      if (this.freeformPoints.length < 500) this.freeformPoints.push(p);
    }
  }

  private freeformPath(): Position[] {
    const points = [...this.freeformPoints];
    if (this.currentHoverWorld) {
      const size = this.currentCityState?.grid.length ?? DEFAULT_GRID_SIZE;
      const end = { x: Math.max(.001, Math.min(size - .001, this.currentHoverWorld.x / CELL_SIZE)),
        z: Math.max(.001, Math.min(size - .001, this.currentHoverWorld.z / CELL_SIZE)) };
      if (!points.length || Math.hypot(end.x - points.at(-1)!.x, end.z - points.at(-1)!.z) > .01) points.push(end);
    }
    return smoothTransportStroke(points);
  }

  private freeformQuote(state: CityState): { pieces: ReturnType<typeof planFreeformTransport>; changes?: ReturnType<typeof planLiveRoadLots>['changes']; valid: boolean; cost: number; reason?: string } {
    const type = this.selectedType!;
    const reshape=planTransportReshape(state.buildings,type,this.freeformPath(),this.editRoadIds);
    const pieces = planFreeformTransport(reshape.path, type, state.grid.length);
    const retained=new Map(reshape.retained.map(b=>[b.id,b]));
    const base={...state,buildings:state.buildings.map(b=>retained.get(b.id)??b)};
    const live = isRoad(type) && pieces.length ? planLiveRoadLots(base,proposedFreeformRoads(base,type,pieces,reshape.removedIds),reshape.removedIds) : null;
    const changed = new Map(live?.changes.map(c=>[c.buildingId,c.parcel]) ?? []);
    const validationBuildings = base.buildings.filter(b=>!reshape.removedIds.includes(b.id)).map(b=>changed.has(b.id)?{...b,parcel:changed.get(b.id)!}:b);
    const validationGrid=state.grid.map(column=>column.map(cell=>({...cell,parcelIds:cell.parcelIds?.slice()})));
    normalizeGridSlots(validationGrid,validationBuildings);
    const { w, d } = getEffectiveSize(type, 'EW');
    const leveled = new Set<string>();
    let cost = 0, reason: string | undefined = reshape.reason ?? live?.reason;
    if(this.freeformEditMode && !this.editRoadIds.length) reason = 'Start on a freeform route to reshape it';
    for (const piece of pieces) {
      const p = piece.position;
      const cell = validationGrid[p.x]?.[p.z];
      const existing = validationBuildings.find(b => b.id === (isRailTrack(type) ? cell?.railId : cell?.buildingId));
      const matches = existing?.type === type && !existing.elevation && existing.position.x === p.x && existing.position.z === p.z
        && (!existing.orientation || existing.orientation === 'EW' || w === d);
      for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
        if (validationGrid[p.x + dx]?.[p.z + dz]?.terrain === 'water') reason ??= 'Freeform routes need dry ground';
      }
      const check = canPlaceBuilding(validationGrid, p, type, state.resources, true, validationBuildings, undefined, 'EW', matches ? existing?.id : undefined, undefined, undefined, surfacePolygons({ id: '__preview', type, position: p, orientation: 'EW', placedAt: 0, placedBy: '', freeformSegments: piece.segments }));
      if (!check.valid) reason ??= check.reason ?? 'Route is blocked';
      if (matches) continue;
      const quote = getPlacementCost(validationGrid, p, type, undefined, 'EW', leveled);
      const upgrade = getRoadUpgradeCredit(validationGrid, p, type, validationBuildings, 'EW');
      cost += Math.max(0, quote.totalCost - upgrade.credit);
      for (const cell of quote.gradedCells) leveled.add(`${cell.x},${cell.z}`);
    }
    if (!this.canAfford(state, cost)) reason ??= 'Not enough money';
    return { pieces, changes: live?.changes, cost, valid: !!pieces.length && !reason, reason };
  }

  getRoadElevation(): number {
    return this.roadElevation;
  }

  supportsActiveRoadElevation(): boolean {
    return !this.movingBuilding && this.toolMode === 'build' && supportsRoadElevationType(this.selectedType);
  }

  setRoadElevation(level: number): void {
    if (this.usesFreeform()) return;
    const next = normalizeRoadElevation(level);
    if (next === this.roadElevation) return;
    this.roadElevation = next;
    this.lastPreviewKey = null;
    this.onRoadElevationChange?.(this.roadElevation, this.supportsActiveRoadElevation());
    if (this.currentCityState) this.updatePreview(this.currentCityState);
  }

  stepRoadElevation(delta: number): void {
    this.setRoadElevation(Math.max(0, Math.min(MAX_ROAD_ELEVATION, this.roadElevation + delta)));
  }

  getSelectedType(): BuildingType | null {
    return this.selectedType;
  }

  setUnlimitedMoney(enabled: boolean): void {
    this.unlimitedMoney = enabled;
  }

  setStyle(style: CityStyleId): void {
    if (this.styleId === style) return;
    this.styleId = style;
    this.lastPreviewKey = null;
  }

  setToolMode(mode: ToolMode): void {
    this.toolMode = mode;
    if (mode !== 'build') {
      this.deselect();
    }
  }

  getToolMode(): ToolMode {
    return this.toolMode;
  }

  setActiveLayer(layer: UtilityLayer): void {
    if (this.activeLayer === layer) return;
    this.activeLayer = layer;
    this.lastPreviewKey = null;
  }

  getActiveLayer(): UtilityLayer {
    return this.activeLayer;
  }

  setBrushSize(size: number): void {
    this.brushSize = Math.max(1, Math.min(3, size));
  }

  /** Cost of one unit of the selected type (zones are priced by density). */
  private getUnitCost(): number {
    if (!this.selectedType) return 0;
    if (isZone(this.selectedType) && this.selectedDensity) {
      return ZONE_DENSITY_COSTS[this.selectedDensity];
    }
    return BUILDING_DEFS[this.selectedType].cost;
  }

  /** Everything the preview depends on. Unchanged key → keep the existing preview meshes. */
  private previewKey(state: CityState | null): string {
    const previewed = this.movingBuilding?.type ?? this.selectedType;
    const pos = (p: Position | null) => (p ? `${p.x},${p.z}` : '-');
    const lastId = state?.buildings.length ? state.buildings[state.buildings.length - 1].id : '';
    const subDragDir = this.isDragging && this.lineDragStart && this.currentHoverPos
      && this.lineDragStart.x === this.currentHoverPos.x && this.lineDragStart.z === this.currentHoverPos.z
      ? this.computeActiveDragFlowDir()
      : '';
    return [
      this.toolMode, this.activeLayer, this.selectedType, this.selectedDensity, this.farmUse, this.areaSelectActive,
      previewed === BuildingType.ZONE_AGRICULTURE ? state?.updatedAt : undefined,
      this.movingBuilding?.id ?? '', this.movingBuilding?.upgradeLevel ?? '', this.movingBuilding?.developmentLevel ?? '',
      this.preferredOrientation, this.manualOrientationOverride, this.hoverFlowDir, subDragDir, this.brushSize, this.roadElevation, this.styleId, this.transportDrawMode, this.freeformEditMode,
      this.toolMode === 'bulldoze' ? JSON.stringify(this.currentHoverWorld) : '', this.freeformPoints.length, this.zoneLayout, this.parcelWidth, this.parcelDepth, (this.usesFreeform() || this.usesRoadLots()) ? JSON.stringify(this.currentHoverWorld) : '',
      pos(this.currentHoverPos), this.stationSideKey(), this.isDragging, pos(this.lineDragStart), pos(this.rectDragStart),
      state?.id, state?.buildings.length, lastId, state?.resources.money, this.unlimitedMoney,
      previewed && isBuildingModelReady(previewed),
    ].join('|');
  }

  private hasMatchingUtilityNeighbor(state: CityState, x: number, z: number, type: BuildingType): boolean {
    const cell = state.grid[x]?.[z];
    if (!cell) return false;
    if (isWaterConduit(type)) {
      if (cell.waterPipeId) return true;
      if (cell.buildingId) {
        const b = state.buildings.find(item => item.id === cell.buildingId);
        return Boolean(b && isWaterFacilityBuilding(b.type));
      }
      return false;
    }
    if (type === BuildingType.UTILITY_SEWAGE_PIPE) {
      if (cell.sewagePipeId) return true;
      if (cell.buildingId) {
        const b = state.buildings.find(item => item.id === cell.buildingId);
        return Boolean(b && isSewageFacilityBuilding(b.type));
      }
      return false;
    }
    if (type === BuildingType.UTILITY_POWER_LINE) {
      if (cell.powerLineId) return true;
      if (cell.buildingId) {
        const b = state.buildings.find(item => item.id === cell.buildingId);
        return Boolean(b && isPowerConductorBuilding(b.type));
      }
      return false;
    }
    return false;
  }

  private computeHoverConduitConnections(
    state: CityState,
    pos: Position,
    type: BuildingType,
    orientation: RoadOrientation,
  ): ConduitConnections {
    const n = this.hasMatchingUtilityNeighbor(state, pos.x, pos.z - 1, type);
    const s = this.hasMatchingUtilityNeighbor(state, pos.x, pos.z + 1, type);
    const w = this.hasMatchingUtilityNeighbor(state, pos.x - 1, pos.z, type);
    const e = this.hasMatchingUtilityNeighbor(state, pos.x + 1, pos.z, type);
    const count = Number(n) + Number(s) + Number(e) + Number(w);

    if (count >= 2) {
      return { n, s, e, w, flowDir: this.hoverFlowDir };
    }
    if (count === 1) {
      // Connect into the adjacent pipe/facility AND extend outward in the build direction
      const outN = n || (orientation === 'NS' && this.hoverFlowDir === 'N') || (!n && !s && orientation === 'NS' && !e && !w);
      const outS = s || (orientation === 'NS' && this.hoverFlowDir === 'S') || (n && orientation === 'NS');
      const outW = w || (orientation === 'EW' && this.hoverFlowDir === 'W');
      const outE = e || (orientation === 'EW' && this.hoverFlowDir === 'E') || (w && orientation === 'EW');
      // If orientation wasn't turned perpendicular, extend straight through opposite the single neighbor
      if (!outN && !outS && !outE && !outW) {
        return { n: n || s, s: n || s, e: e || w, w: e || w };
      }
      const straightThrough =
        (n && orientation === 'NS') ? { n: true, s: true, e: false, w: false, flowDir: 'S' as const }
        : (s && orientation === 'NS') ? { n: true, s: true, e: false, w: false, flowDir: 'N' as const }
        : (w && orientation === 'EW') ? { n: false, s: false, e: true, w: true, flowDir: 'E' as const }
        : (e && orientation === 'EW') ? { n: false, s: false, e: true, w: true, flowDir: 'W' as const }
        : {
            n: n || (orientation === 'NS' && this.hoverFlowDir === 'N'),
            s: s || (orientation === 'NS' && this.hoverFlowDir === 'S'),
            e: e || (orientation === 'EW' && this.hoverFlowDir === 'E'),
            w: w || (orientation === 'EW' && this.hoverFlowDir === 'W'),
            flowDir: this.hoverFlowDir,
          };
      return straightThrough;
    }

    return orientation === 'NS'
      ? { n: true, s: true, e: false, w: false, flowDir: this.hoverFlowDir === 'N' || this.hoverFlowDir === 'S' ? this.hoverFlowDir : 'S' }
      : { n: false, s: false, e: true, w: true, flowDir: this.hoverFlowDir === 'E' || this.hoverFlowDir === 'W' ? this.hoverFlowDir : 'E' };
  }

  private computeActiveDragFlowDir(): ConduitDirection {
    if (this.lineDragStart && this.currentHoverPos) {
      const dx = this.currentHoverPos.x - this.lineDragStart.x;
      const dz = this.currentHoverPos.z - this.lineDragStart.z;
      if (dx !== 0 || dz !== 0) {
        if (Math.abs(dx) >= Math.abs(dz)) return dx >= 0 ? 'E' : 'W';
        return dz >= 0 ? 'S' : 'N';
      }
    }
    if (this.dragStartWorld && this.currentHoverWorld) {
      const wx = this.currentHoverWorld.x - this.dragStartWorld.x;
      const wz = this.currentHoverWorld.z - this.dragStartWorld.z;
      if (Math.hypot(wx, wz) >= CELL_SIZE * 0.12) {
        if (Math.abs(wx) >= Math.abs(wz)) return wx >= 0 ? 'E' : 'W';
        return wz >= 0 ? 'S' : 'N';
      }
    }
    return this.hoverFlowDir;
  }

  private computeActiveLineDragOrientation(state?: CityState | null): RoadOrientation {
    if (this.lineDragStart && this.currentHoverPos) {
      const dx = this.currentHoverPos.x - this.lineDragStart.x;
      const dz = this.currentHoverPos.z - this.lineDragStart.z;
      if (dx !== 0 || dz !== 0) {
        return computeLineDragOrientation(this.lineDragStart, this.currentHoverPos);
      }
    }
    if (this.dragStartWorld && this.currentHoverWorld) {
      const wx = this.currentHoverWorld.x - this.dragStartWorld.x;
      const wz = this.currentHoverWorld.z - this.dragStartWorld.z;
      if (Math.hypot(wx, wz) >= CELL_SIZE * 0.12) {
        return Math.abs(wx) >= Math.abs(wz) ? 'EW' : 'NS';
      }
    }
    if (state && this.lineDragStart && this.selectedType) {
      return this.resolveHoverOrientation(state, this.lineDragStart, this.selectedType) ?? this.preferredOrientation;
    }
    return this.preferredOrientation;
  }

  private getRailBuildingAt(state: CityState, x: number, z: number): PlacedBuilding | undefined {
    const cell = state.grid[x]?.[z];
    if (!cell) return undefined;
    if (cell.railId) {
      return state.buildings.find(item => item.id === cell.railId);
    }
    if (cell.buildingId) {
      const b = state.buildings.find(item => item.id === cell.buildingId);
      if (b && isRailTrack(b.type)) return b;
    }
    return undefined;
  }

  private detectRailAxisAt(state: CityState, x: number, z: number): RoadOrientation | null {
    const railBuilding = this.getRailBuildingAt(state, x, z);
    if (!railBuilding) return null;
    const hasRail = (nx: number, nz: number) => Boolean(this.getRailBuildingAt(state, nx, nz));
    const ew = hasRail(x + 1, z) || hasRail(x - 1, z);
    const ns = hasRail(x, z + 1) || hasRail(x, z - 1);
    if (ew && !ns) return 'EW';
    if (ns && !ew) return 'NS';
    return railBuilding.orientation ?? 'EW';
  }

  /**
   * Whether the pointer is in the north (EW line) or west (NS line) half of the hovered
   * cell: a station placed from there stands on that side of the track.
   */
  private pointerOnFarSide(cursor: Position, axis: RoadOrientation): boolean {
    const world = this.currentHoverWorld;
    if (!world) return false;
    const offset = axis === 'EW' ? world.z / CELL_SIZE - cursor.z : world.x / CELL_SIZE - cursor.x;
    return offset >= 0 && offset < 0.5;
  }

  /** The part of the preview key that follows the pointer within a cell, for rail stations. */
  private stationSideKey(): string {
    const type = this.movingBuilding?.type ?? this.selectedType;
    const cursor = this.currentHoverPos;
    if (!type || !cursor || !isRailStation(type)) return '';
    return `${this.pointerOnFarSide(cursor, 'EW')},${this.pointerOnFarSide(cursor, 'NS')}`;
  }

  /**
   * Where a rail station would go for a hovered cell: its track row snapped onto the
   * straight track under or beside the cursor, centred along the line and turned to match
   * it, so the model's platform tracks join the rails either side. The station stands on
   * the cursor's side of the track, or on the other side when only that one is free.
   */
  private resolveStationPlacement(
    state: CityState,
    cursor: Position,
    type: BuildingType,
    ignoreBuildingId?: string,
  ): { pos: Position; orientation: RoadOrientation } {
    const railAt = (x: number, z: number) => {
      const b = this.getRailBuildingAt(state, x, z);
      return b && b.id !== ignoreBuildingId ? b : undefined;
    };
    const cursorAxis = railAt(cursor.x, cursor.z) ? this.detectRailAxisAt(state, cursor.x, cursor.z) : null;
    const manual = this.manualOrientationOverride;
    const axes: RoadOrientation[] = manual
      ? [manual]
      : cursorAxis
        ? [cursorAxis, cursorAxis === 'EW' ? 'NS' : 'EW']
        : [this.preferredOrientation, this.preferredOrientation === 'EW' ? 'NS' : 'EW'];

    let fallback: { pos: Position; orientation: RoadOrientation } | null = null;
    for (const axis of axes) {
      const { w, d } = getEffectiveSize(type, axis);
      // Along the line: centred on the cursor first, then nudged either way.
      const length = axis === 'EW' ? w : d;
      const centre = Math.floor((length - 1) / 2);
      const along = [centre];
      for (let k = 1; k < length; k++) {
        if (centre - k >= 0) along.push(centre - k);
        if (centre + k < length) along.push(centre + k);
      }
      // Across the line: the track row on the cursor, or the cursor on the station body beside it.
      const depth = axis === 'EW' ? d : w;
      const far = this.pointerOnFarSide(cursor, axis);
      const across = [{ back: 0, flipped: far }, { back: 0, flipped: !far }];
      for (let back = 1; back < depth; back++) across.push({ back, flipped: far }, { back, flipped: !far });
      for (const { back, flipped } of across) {
        const step = flipped ? back : -back;
        const lineX = axis === 'EW' ? cursor.x : cursor.x + step;
        const lineZ = axis === 'EW' ? cursor.z + step : cursor.z;
        // The footprint starts at the track row, or ends there when flipped.
        const rowOffset = flipped ? depth - 1 : 0;
        if (!railAt(lineX, lineZ) && !this.isOwnStationRow(state, ignoreBuildingId, lineX, lineZ)) continue;
        for (const offset of along) {
          const pos = axis === 'EW'
            ? { x: cursor.x - offset, z: lineZ - rowOffset }
            : { x: lineX - rowOffset, z: cursor.z - offset };
          const ok = canPlaceBuilding(
            state.grid, pos, type, state.resources, true, state.buildings, undefined, axis, ignoreBuildingId,
          ).valid;
          if (ok) return { pos, orientation: axis };
          // `along` starts centred, so the first refused spot is the one to show.
          fallback ??= { pos, orientation: axis };
        }
      }
    }
    return fallback ?? { pos: cursor, orientation: axes[0] };
  }

  /** Whether a cell is on the track row of the station being moved (track it already stands on). */
  private isOwnStationRow(state: CityState, stationId: string | undefined, x: number, z: number): boolean {
    if (!stationId) return false;
    const station = state.buildings.find(b => b.id === stationId);
    if (!station) return false;
    return getRailStationTrackRow(station.type, station.position, station.orientation, station.flipped)
      .some(c => c.x === x && c.z === z);
  }

  /**
   * The way a stunt piece left unturned would head at `pos`: on from the open
   * end of a track pointing into that cell, or else away from the road beside it.
   */
  private unturnedStuntHeading(state: CityState | null | undefined, pos: Position | null | undefined, ignoreId?: string): Heading {
    return this.snapStuntHeading(state, pos, ignoreId) ?? this.roadHeading(state, pos);
  }

  /**
   * The level a stunt piece put at `pos` heading `heading` would start at, as
   * the track it joins has climbed by then; undefined for a kicker that joins
   * no track (it stays the plain ramp).
   */
  private previewStuntLevel(state: CityState, pos: Position, type: BuildingType, heading: Heading, ignoreId?: string): number | undefined {
    const probe: PlacedBuilding = { id: '__stunt-preview', type, position: pos, heading, placedBy: '', placedAt: 0 };
    const others = state.buildings.filter(b => b.id !== ignoreId
      && !(b.position.x === pos.x && b.position.z === pos.z && isStuntPiece(b.type)));
    const slot = layoutStuntTrack([...others, probe]).get(probe.id);
    if (!slot) return undefined;
    if (type === BuildingType.STUNT_RAMP && !slot.prev) return undefined;
    return slot.level;
  }

  private snapStuntHeading(state: CityState | null | undefined, pos: Position | null | undefined, ignoreId?: string): Heading | null {
    return state && pos ? stuntSnapHeading(state.buildings, pos, undefined, ignoreId) : null;
  }

  /** The way a stunt ramp left unturned would launch at `pos`: away from the road beside it, or north. */
  private roadHeading(state: CityState | null | undefined, pos: Position | null | undefined): Heading {
    if (!state || !pos) return 'N';
    // The roads within two cells: enough to tell a straight street from a junction.
    const roads = new Map<string, RoadTile>();
    for (let x = pos.x - 2; x <= pos.x + 2; x++) {
      for (let z = pos.z - 2; z <= pos.z + 2; z++) {
        const id = state.grid[x]?.[z]?.buildingId;
        const building = id ? state.buildings.find(item => item.id === id && isRoadDrivable(item.type)) : undefined;
        if (building) roads.set(`${x},${z}`, { building, type: building.type, x, z });
      }
    }
    const foot = stuntRampFacing({ id: '', type: BuildingType.STUNT_RAMP, position: pos, placedBy: '', placedAt: 0 }, roads);
    return ({ S: 'N', N: 'S', W: 'E', E: 'W' } as const)[foot];
  }

  private detectRoadAxisAt(state: CityState, x: number, z: number): RoadOrientation | null {
    const surfaceId = state.grid[x]?.[z]?.buildingId;
    if (!surfaceId) return null;
    const road = state.buildings.find(item => item.id === surfaceId && isRoad(item.type));
    if (!road) return null;
    if (road.type === BuildingType.ROAD_AVENUE || road.type === BuildingType.ROAD_HIGHWAY) {
      return road.orientation ?? 'EW';
    }
    const hasRoad = (nx: number, nz: number) => {
      const id = state.grid[nx]?.[nz]?.buildingId;
      return Boolean(id && state.buildings.some(item => item.id === id && isRoad(item.type)));
    };
    const ew = hasRoad(x + 1, z) || hasRoad(x - 1, z);
    const ns = hasRoad(x, z + 1) || hasRoad(x, z - 1);
    if (ew && !ns) return 'EW';
    if (ns && !ew) return 'NS';
    return road.orientation ?? 'EW';
  }

  private detectCrossingPreviewAxis(
    state: CityState,
    pos: Position,
    type: BuildingType,
    orientation?: RoadOrientation,
  ): RoadOrientation | undefined {
    if (canCrossRail(type)) {
      const { w, d } = getEffectiveSize(type, orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          const railAxis = this.detectRailAxisAt(state, pos.x + dx, pos.z + dz);
          if (railAxis) return railAxis;
        }
      }
      return undefined;
    }
    if (isRailTrack(type) && type !== BuildingType.RAIL_CROSSING) {
      const roadAxis = this.detectRoadAxisAt(state, pos.x, pos.z);
      if (roadAxis) return orientation ?? (roadAxis === 'EW' ? 'NS' : 'EW');
    }
    return undefined;
  }

  private resolveHoverOrientation(
    state: CityState,
    pos: Position,
    type: BuildingType,
    ignoreBuildingId?: string,
  ): RoadOrientation | undefined {
    if (isUtilityConduit(type)) {
      const n = this.hasMatchingUtilityNeighbor(state, pos.x, pos.z - 1, type);
      const s = this.hasMatchingUtilityNeighbor(state, pos.x, pos.z + 1, type);
      const w = this.hasMatchingUtilityNeighbor(state, pos.x - 1, pos.z, type);
      const e = this.hasMatchingUtilityNeighbor(state, pos.x + 1, pos.z, type);
      if ((n || s) && !(e || w)) return 'NS';
      if ((e || w) && !(n || s)) return 'EW';
      // Align with underlying road when hovering along a street without existing pipe neighbors
      const surfaceId = state.grid[pos.x]?.[pos.z]?.buildingId;
      if (surfaceId) {
        const road = state.buildings.find(b => b.id === surfaceId && isRoad(b.type));
        if (road?.orientation) return road.orientation;
      }
      return this.preferredOrientation;
    }
    if (isWaterfront(type)) {
      return resolveWaterfrontOrientation(state.grid, pos, type, state.buildings, this.preferredOrientation, ignoreBuildingId);
    }
    if (type === BuildingType.TRANS_HARBOR) {
      const facingPref = getWaterfrontFacing(state.grid, pos, type, this.preferredOrientation);
      if (facingPref) return this.preferredOrientation;
      const alt: RoadOrientation = this.preferredOrientation === 'EW' ? 'NS' : 'EW';
      if (getWaterfrontFacing(state.grid, pos, type, alt)) return alt;
    }
    if (type === BuildingType.RAIL_CROSSING) {
      const hasRail = (nx: number, nz: number) => Boolean(this.getRailBuildingAt(state, nx, nz));
      const railEW = hasRail(pos.x + 1, pos.z) || hasRail(pos.x - 1, pos.z);
      const railNS = hasRail(pos.x, pos.z + 1) || hasRail(pos.x, pos.z - 1);
      if (railEW && !railNS) return 'EW';
      if (railNS && !railEW) return 'NS';
      const roadAxis = this.detectRoadAxisAt(state, pos.x, pos.z);
      if (roadAxis) return roadAxis === 'EW' ? 'NS' : 'EW';
      return this.preferredOrientation;
    }
    if (isRailTrack(type) || isRailStation(type)) {
      if (isRailTrack(type)) {
        const roadAxis = this.detectRoadAxisAt(state, pos.x, pos.z);
        if (roadAxis) return roadAxis === 'EW' ? 'NS' : 'EW';
      }
      return this.preferredOrientation;
    }
    if (isWideRoadType(type)) {
      return resolveWideRoadPlacement(
        state,
        pos,
        type,
        this.preferredOrientation,
        this.manualOrientationOverride ?? undefined,
        this.cursorPoint(this.currentHoverWorld),
      ).orientation;
    }
    const def = BUILDING_DEFS[type];
    if (!isZone(type) && !isRoad(type) && def.size.w !== def.size.d) {
      return this.preferredOrientation;
    }
    return undefined;
  }

  /** The pointer in grid cells, not rounded down: which half of a cell it is over. */
  private cursorPoint(world: { x: number; z: number } | null | undefined): CursorPoint | undefined {
    return world ? { x: world.x / CELL_SIZE, z: world.z / CELL_SIZE } : undefined;
  }

  private canAfford(state: CityState, cost: number): boolean {
    return this.unlimitedMoney || state.resources.money >= cost;
  }

  updatePreview(state: CityState | null): void {
    // Rebuilding preview meshes every frame is wasteful (a zone drag can be
    // hundreds of cells) — only do it when the inputs actually changed.
    const key = this.previewKey(state);
    if (key === this.lastPreviewKey) return;
    this.lastPreviewKey = key;

    // Bulldoze preview
    if (this.toolMode === 'bulldoze' && this.currentHoverPos && state) {
      this.clearPreview();
      this.clearLineDragPreview();
      this.clearRectPreview();
      this.updateBulldozePreview(state);
      return;
    }
    this.clearBulldozePreview();

    if (!this.movingBuilding && this.toolMode === 'build' && this.areaSelectActive) {
      this.clearPreview();
      this.clearLineDragPreview();
      if (!state || !this.currentHoverPos) {
        this.clearRectPreview();
        this.onStuntAreaStatus?.(null);
        return;
      }
      if (this.isDragging && this.rectDragStart) {
        this.updateStuntAreaPreview(state);
      } else {
        this.drawRectPreview([[[this.currentHoverPos], 0xf2c230, 0.45, 0]]);
        this.onStuntAreaStatus?.({ w: 0, d: 0, emptyCount: 0, valid: true });
      }
      return;
    }

    let activeType = this.movingBuilding?.type ?? this.selectedType;
    const roundaboutPlacement = !this.movingBuilding && activeType === BuildingType.ROAD_ROUNDABOUT && state && this.currentHoverPos
      ? resolveRoundaboutPlacement(this.currentHoverPos, state.buildings) : null;
    if (roundaboutPlacement) activeType = roundaboutPlacement.type;
    const ignoreBuildingId = this.movingBuilding?.id;

    if (!activeType || !this.currentHoverPos || !state) {
      this.clearPreview();
      this.clearLineDragPreview();
      this.clearRectPreview();
      if (this.movingBuilding) {
        this.onMoveStatusUpdate?.(this.movingBuilding, true, undefined, this.isRotatableType(this.movingBuilding.type));
      } else {
        this.onDragCostUpdate?.(null);
      }
      return;
    }

    if (this.usesRoadLots()) {
      this.clearPreview(); this.clearLineDragPreview(); this.clearRectPreview();
      const quote = quoteRoadParcels(state, this.parcelStroke(), activeType, this.selectedDensity ?? undefined, this.unlimitedMoney);
      this.rectPreviewGroup = new THREE.Group();
      for (const entry of quote.entries) this.rectPreviewGroup.add(parcelOverlay(entry.parcel.boundary, quote.valid ? new THREE.Color(getZoneColor(activeType as ZoneType, this.selectedDensity ?? undefined)).getHex() : 0xe96359, .45, getGround()));
      for (const parcel of quote.blocked) this.rectPreviewGroup.add(parcelOverlay(parcel.boundary, 0xe96359, .35, getGround()));
      this.scene.add(this.rectPreviewGroup);
      this.onDragCostUpdate?.(quote.cost, this.canAfford(state, quote.cost), 0, quote.valid ? undefined : quote.reason);
      return;
    }

    // Line drag preview for roads
    if (!this.movingBuilding && this.isDragging && this.lineDragStart && isLineDragType(activeType)) {
      this.clearPreview();
      this.updateLineDragPreview(state);
      return;
    }

    // A parking lot shows its bays and entrance before and while it is drawn
    if (!this.movingBuilding && isParkingLot(activeType)) {
      this.clearPreview();
      this.clearLineDragPreview();
      this.updateParkingPreview(state);
      return;
    }

    // Rectangle drag preview for zones
    if (!this.movingBuilding && this.isDragging && this.rectDragStart && isRectDragType(activeType)) {
      this.clearPreview();
      this.updateRectPreview(state);
      return;
    }

    // Normal single-cell preview (both build and move modes)
    this.clearRectPreview();
    this.clearLineDragPreview();

    const widePlacement = !this.movingBuilding && isWideRoadType(activeType)
      ? resolveWideRoadPlacement(
          state,
          this.currentHoverPos,
          activeType,
          this.preferredOrientation,
          this.manualOrientationOverride ?? undefined,
          this.cursorPoint(this.currentHoverWorld),
        )
      : null;
    const stationPlacement = !widePlacement && isRailStation(activeType)
      ? this.resolveStationPlacement(state, this.currentHoverPos, activeType, ignoreBuildingId)
      : null;
    const snapped = widePlacement ?? stationPlacement;
    const hoverPos = roundaboutPlacement?.pos ?? (snapped ? snapped.pos : this.currentHoverPos);
    const orientation = snapped
      ? snapped.orientation
      : this.resolveHoverOrientation(state, hoverPos, activeType, ignoreBuildingId);
    const facing = (isWaterfront(activeType) || activeType === BuildingType.TRANS_HARBOR)
      ? getWaterfrontFacing(state.grid, hoverPos, activeType, orientation) ?? undefined
      // A stunt ramp is shown the way it will stand: its foot at the edge opposite where it launches.
      : isStuntPiece(activeType)
        ? ({ N: 'S', S: 'N', E: 'W', W: 'E' } as const)[this.heading ?? this.unturnedStuntHeading(state, hoverPos, ignoreBuildingId)]
        : undefined;
    const conduitConnections = isUtilityConduit(activeType)
      ? this.computeHoverConduitConnections(state, hoverPos, activeType, orientation ?? 'EW')
      : undefined;
    const connKey = conduitConnections
      ? `${Number(conduitConnections.n)}${Number(conduitConnections.s)}${Number(conduitConnections.e)}${Number(conduitConnections.w)}${conduitConnections.flowDir ?? ''}`
      : '';
    const farm = activeType === BuildingType.ZONE_AGRICULTURE ? FARM_USES[this.farmUse] : undefined;
    const activeDensity = this.movingBuilding ? this.movingBuilding.density : (this.selectedDensity ?? undefined);
    const zoneInfo = !isZone(activeType)
      ? undefined
      : this.movingBuilding
        ? { density: this.movingBuilding.density, developmentLevel: this.movingBuilding.developmentLevel }
        : { density: activeDensity, color: farm?.color };
    const zoneKey = zoneInfo ? `${zoneInfo.density ?? ''}:${zoneInfo.developmentLevel ?? 0}:${farm?.color ?? ''}` : '';

    const occupantId = farm ? state.grid[hoverPos.x]?.[hoverPos.z]?.buildingId : undefined;
    const occupant = occupantId ? state.buildings.find(b => b.id === occupantId) : undefined;
    const redrawId = occupant?.farm && occupant.farm.use !== this.farmUse ? occupant.id : undefined;
    const farmProblem = farm && (getFarmTileProblem(state.grid, hoverPos, redrawId)
      ?? (!redrawId && !this.canAfford(state, farm.cost) ? 'Not enough money' : undefined));
    const activeElevation = !this.movingBuilding && supportsRoadElevationType(activeType)
      ? this.roadElevation
      : undefined;
    const result = farm ? { valid: !farmProblem, reason: farmProblem } : canPlaceBuilding(
      state.grid, hoverPos, activeType,
      state.resources, this.movingBuilding ? true : this.unlimitedMoney, state.buildings,
      activeDensity, orientation, ignoreBuildingId, undefined, activeElevation,
    );
    const flipped = isRailStationFlipped(
      state.grid, hoverPos, activeType, orientation, state.buildings, ignoreBuildingId,
    );
    const crossingAxis = result.valid
      ? this.detectCrossingPreviewAxis(state, hoverPos, activeType, orientation)
      : undefined;

    const stuntLevel = isStuntPiece(activeType) && facing
      ? this.previewStuntLevel(state, hoverPos, activeType, ({ N: 'S', S: 'N', E: 'W', W: 'E' } as const)[facing], ignoreBuildingId)
      : undefined;
    const meshKey = `${activeType}|${result.valid}|${this.styleId}|${orientation ?? ''}|${facing ?? ''}|${connKey}|${crossingAxis ?? ''}|${zoneKey}|${flipped}|${isBuildingModelReady(activeType)}|${stuntLevel ?? ''}|${activeElevation ?? ''}`;
    const { w: effW, d: effD } = getEffectiveSize(activeType, orientation);
    const w = effW * CELL_SIZE;
    const d = effD * CELL_SIZE;
    const elevLift = activeElevation ? activeElevation * ROAD_ELEVATION_STEP * CELL_SIZE : 0;
    if (!this.previewMesh || this.previewMeshKey !== meshKey) {
      this.disposePreviewOnly();
      this.previewMesh = this.factory.createPreview(
        activeType,
        result.valid,
        CITY_STYLES[this.styleId],
        orientation,
        facing,
        conduitConnections,
        crossingAxis,
        zoneInfo,
        flipped,
        stuntLevel,
      );
      if (elevLift > 0) {
        addElevationPreviewPiers(this.previewMesh, w, d, elevLift, result.valid);
      }
      this.previewMesh.userData.rawRoadRotation = this.previewMesh.rotation.y;
      this.previewMesh.userData.rawRoadScale = this.previewMesh.scale.toArray();
      this.previewMeshKey = meshKey;
      this.scene.add(this.previewMesh);
    }

    const baseGroundY = activeElevation
      ? groundAt(hoverPos.x + effW / 2, hoverPos.z + effD / 2)
      : groundPad(activeType, orientation, hoverPos.x, hoverPos.z);
    this.previewMesh.rotation.y = this.previewMesh.userData.rawRoadRotation;
    this.previewMesh.scale.fromArray(this.previewMesh.userData.rawRoadScale);
    this.previewMesh.position.set(
      hoverPos.x * CELL_SIZE + w / 2,
      baseGroundY + elevLift,
      hoverPos.z * CELL_SIZE + d / 2,
    );
    if (canAlignToRoad(activeType) && !isZone(activeType)) {
      const roads = indexRoads(state.buildings);
      const preview: PlacedBuilding = { id: '__preview__', type: activeType, position: hoverPos, orientation, placedBy: '', placedAt: 0 };
      const front = serviceFront(preview, state.grid, roads)?.front ?? [0, 1];
      alignModelToRoad(this.previewMesh, { ...hoverPos, w: effW, d: effD }, roads, { x: front[0], z: front[1] });
    }
    if (activeType === BuildingType.UTILITY_POWER_LINE) {
      // On a road the pole goes on the sidewalk; show it there.
      const site = createPoleSiter(state)(hoverPos.x, hoverPos.z);
      this.previewMesh.getObjectByName(POWER_POLE_NODE)?.position.set(
        (site.x - hoverPos.x - 0.5) * CELL_SIZE, 0, (site.z - hoverPos.z - 0.5) * CELL_SIZE,
      );
    }

    // Show circular power range & live stretched snap cables when hovering power infrastructure
    const basePowerRange = getPowerRangeForType(activeType);
    const powerRange = basePowerRange > 0 && this.movingBuilding
      ? basePowerRange + getSubstationUpgradeRadiusBonus(this.movingBuilding)
      : basePowerRange;
    if (powerRange > 0) {
      this.clearLineDragPreview();
      const ghostEntry: PlacedBuilding = {
        id: '__hover_power__',
        type: activeType,
        position: hoverPos,
        placedBy: '',
        placedAt: 0,
        orientation,
        ...(this.movingBuilding?.upgradeLevel ? { upgradeLevel: this.movingBuilding.upgradeLevel } : {}),
      };
      this.lineDragPreviewGroup = buildPowerPreviewOverlay(
        state,
        [ghostEntry],
        powerRange,
        (activeType === BuildingType.UTILITY_POWER_LINE || Boolean(this.movingBuilding)) && result.valid,
        ignoreBuildingId,
      );
      this.scene.add(this.lineDragPreviewGroup);
    } else if (getBaseServiceRadius(activeType) > 0) {
      // Neighbourhood services: show the radius of effect at the hovered spot.
      this.clearLineDragPreview();
      const ring = buildServiceRadiusMesh({
        type: activeType,
        position: hoverPos,
        orientation,
        upgradeLevel: this.movingBuilding?.upgradeLevel,
      }, { fillOpacity: 0.1, ringOpacity: result.valid ? 0.9 : 0.4 });
      if (ring) {
        const group = new THREE.Group();
        group.add(ring);
        this.lineDragPreviewGroup = group;
        this.scene.add(group);
      }
    }

    if (result.valid && !isZone(activeType) && !isUtilityConduit(activeType)) {
      this.onPreviewClearance?.({
        x: hoverPos.x,
        z: hoverPos.z,
        w: effW,
        d: effD,
      });
    } else {
      this.onPreviewClearance?.(null);
    }

    if (this.movingBuilding) {
      this.onDragCostUpdate?.(null);
      this.onMoveStatusUpdate?.(
        this.movingBuilding,
        result.valid,
        !result.valid ? result.reason : undefined,
        this.isRotatableType(activeType),
      );
      return;
    }

    const quote = getPlacementCost(
      state.grid,
      hoverPos,
      activeType,
      this.selectedDensity ?? undefined,
      orientation,
    );
    const { gradingCost } = quote;
    // Building over a smaller road costs only the difference.
    const totalCost = farm?.cost ?? Math.max(
      0, quote.totalCost - getRoadUpgradeCredit(state.grid, hoverPos, activeType, state.buildings, orientation, activeElevation).credit,
    );
    const invalidHint = !result.valid && result.reason && result.reason !== 'Cell occupied' && result.reason !== 'Not enough money'
      ? result.reason
      : undefined;
    this.onDragCostUpdate?.(totalCost, this.canAfford(state, totalCost), gradingCost, invalidHint);
  }

  private getRectanglePositions(start: Position, end: Position): Position[] {
    const positions: Position[] = [];
    for (let x = Math.min(start.x, end.x); x <= Math.max(start.x, end.x); x++) {
      for (let z = Math.min(start.z, end.z); z <= Math.max(start.z, end.z); z++) {
        positions.push({ x, z });
      }
    }
    return positions;
  }

  private updateStuntAreaPreview(state: CityState): void {
    this.clearRectPreview();
    if (!this.rectDragStart || !this.currentHoverPos) return;
    const positions = this.getRectanglePositions(this.rectDragStart, this.currentHoverPos);
    const empty: Position[] = [];
    const blocked: Position[] = [];
    for (const p of positions) {
      const cell = state.grid[p.x]?.[p.z];
      const ok = !!cell && cell.buildingId === null && !cell.railId
        && cell.terrain !== 'water' && cell.terrain !== 'steep'
        && canPlaceBuilding(state.grid, p, BuildingType.STUNT_STRAIGHT, state.resources, true, state.buildings).valid;
      (ok ? empty : blocked).push(p);
    }
    const groups: Array<[Position[], number, number, number]> = [];
    if (empty.length) groups.push([empty, 0xf2c230, 0.55, 0]);
    if (blocked.length) groups.push([blocked, 0xd8362b, 0.3, 0]);
    this.drawRectPreview(groups);
    const w = Math.abs(this.currentHoverPos.x - this.rectDragStart.x) + 1;
    const d = Math.abs(this.currentHoverPos.z - this.rectDragStart.z) + 1;
    this.onStuntAreaStatus?.({ w, d, emptyCount: empty.length, valid: empty.length >= 6 });
  }

  /** The lot under the cursor or the drag: its rectangle, the tiles still to pave, and why it cannot be built. */
  private parkingQuote(state: CityState): { rect: GridRect; cells: Position[]; blocked: Position[]; cost: number; gradingCost: number; reason?: string } {
    const end = this.currentHoverPos!;
    const rect = parkingRect(this.rectDragStart ?? end, end, state.grid.length);
    const cells: Position[] = [], blocked: Position[] = [];
    const types = new Map(state.buildings.map(b => [b.id, b.type]));
    const leveled = new Set<string>();
    let cost = 0, gradingCost = 0, reason: string | undefined;
    for (const position of this.getRectanglePositions({ x: rect.x, z: rect.z }, { x: rect.x + rect.w - 1, z: rect.z + rect.d - 1 })) {
      const id = state.grid[position.x]?.[position.z]?.buildingId;
      // Drawn over a lot that stands, the rectangle enlarges it.
      if (id && types.get(id) === BuildingType.PARKING) continue;
      const result = canPlaceBuilding(state.grid, position, BuildingType.PARKING, state.resources, true, state.buildings);
      if (!result.valid) {
        blocked.push(position);
        reason ??= result.reason ?? 'Cell occupied';
        continue;
      }
      const quote = getPlacementCost(state.grid, position, BuildingType.PARKING, undefined, undefined, leveled);
      for (const c of quote.gradedCells) leveled.add(`${c.x},${c.z}`);
      cells.push(position);
      cost += quote.totalCost;
      gradingCost += quote.gradingCost;
    }
    if (!reason && !cells.length) reason = 'Already a parking lot';
    return { rect, cells, blocked, cost, gradingCost, reason };
  }

  private updateParkingPreview(state: CityState): void {
    this.clearRectPreview();
    const { rect, cells, blocked, cost, gradingCost, reason } = this.parkingQuote(state);
    const affordable = this.canAfford(state, cost);
    if (reason || !affordable) {
      this.drawRectPreview([[cells, 0xff0000, 0.3, 1], [blocked, 0xff0000, 0.6, 1]]);
      this.onDragCostUpdate?.(cost, affordable, gradingCost, reason);
      return;
    }
    // Laid out together with the lots it will join, exactly as it will be built.
    const planned = cells.map((position, i): PlacedBuilding => ({ id: `__parking_${i}__`, type: BuildingType.PARKING, position, placedBy: '', placedAt: 0 }));
    const standing = state.buildings.filter(b => b.type === BuildingType.PARKING);
    const lot = layoutParkingLots([...planned, ...standing], indexRoads(state.buildings)).find(l => l.cells.includes(planned[0]))!;
    const style = CITY_STYLES[this.styleId];
    const mesh = new MeshBuilder();
    for (const { position: { x, z } } of lot.cells) mesh.rect(x, z, x + 1, z + 1, 0.05, style.asphalt);
    paintParkingLot(mesh, lot, style, 0.02);
    for (const { mouthX, mouthZ, side } of lot.entrances) {
      // The way in from the street.
      const [dx, dz] = SIDES[side];
      const at = (along: number, across: number) => [mouthX + dx * along - dz * across, mouthZ + dz * along + dx * across] as const;
      mesh.polygon([at(-0.3, -0.2), at(-0.3, 0.2), at(0.12, 0)], 0.07, 0xffe6ab);
    }
    const surface = new THREE.Mesh(drapeGeometry(mesh.build().scale(CELL_SIZE, CELL_SIZE, CELL_SIZE), getGround()), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    surface.renderOrder = 20;
    this.rectPreviewGroup = new THREE.Group();
    this.rectPreviewGroup.add(surface);
    this.scene.add(this.rectPreviewGroup);
    const note = `${rect.w}×${rect.d} tiles · ${lot.bays.length} spaces${lot.entrances.length ? '' : ' · no street beside it for an entrance'}`;
    this.onDragCostUpdate?.(cost, true, gradingCost, undefined, note);
  }

  private updateRectPreview(state: CityState): void {
    this.clearRectPreview();
    if (!this.rectDragStart || !this.currentHoverPos || !this.selectedType) return;

    const positions = this.getRectanglePositions(this.rectDragStart, this.currentHoverPos);
    if (this.selectedType === BuildingType.ZONE_AGRICULTURE) {
      const quote = quoteFarmParcel(state, positions, this.farmUse, this.unlimitedMoney);
      const color = quote.valid ? new THREE.Color(FARM_USES[this.farmUse].color).getHex() : 0xff0000;
      this.drawRectPreview([[positions, color, 0.6, 1]]);
      if (quote.valid && quote.entrance) {
        const { x, z, dx, dz } = quote.entrance;
        const entry = new THREE.Mesh(
          new THREE.BoxGeometry(0.46 * CELL_SIZE, 0.08 * CELL_SIZE, 0.46 * CELL_SIZE),
          new THREE.MeshBasicMaterial({ color: 0xffe6ab }),
        );
        const gx = x - dx * 0.24, gz = z - dz * 0.24;
        entry.position.set(gx * CELL_SIZE, (getGround()?.heightAt(gx, gz) ?? 0) + 0.36 * CELL_SIZE, gz * CELL_SIZE);
        this.rectPreviewGroup?.add(entry);
      }
      this.onDragCostUpdate?.(quote.cost, quote.valid || quote.reason !== 'Not enough money', 0, quote.valid ? undefined : quote.reason);
      return;
    }

    const placeable: Position[] = [];
    const rezoned: Position[] = [];
    const blocked: Position[] = [];
    const unitCost = this.getUnitCost();
    let cost = 0;
    let gradingCost = 0;
    let outOfMoney = false;

    // The streets the zone will come with are built, and paid for, before its lots.
    const streets: Position[] = [];
    const streetCells = new Set<string>();
    const leveled = new Set<string>();
    for (const { positions: cells, orientation } of planZoneStreets(state.grid, positions, state.buildings)) {
      for (const position of cells) {
        streetCells.add(`${position.x},${position.z}`);
        const quote = getPlacementCost(state.grid, position, BuildingType.ROAD_STREET, undefined, orientation, leveled);
        if (!this.canAfford(state, cost + quote.totalCost)) {
          blocked.push(position);
          outOfMoney = true;
          continue;
        }
        streets.push(position);
        cost += quote.totalCost;
        gradingCost += quote.gradingCost;
        for (const c of quote.gradedCells) leveled.add(`${c.x},${c.z}`);
      }
    }

    for (const position of positions) {
      const key = `${position.x},${position.z}`;
      if (streetCells.has(key)) continue;
      const cell = state.grid[position.x]?.[position.z];
      const free = canPlaceBuilding(
        state.grid, position, this.selectedType, state.resources, true, state.buildings,
        this.selectedDensity ?? undefined,
      ).valid || (leveled.has(key) && !cell?.buildingId && !cell?.railId);
      if (free && this.canAfford(state, cost + unitCost)) {
        // Valid on an occupied tile means it rezones an existing zone.
        (state.grid[position.x]?.[position.z]?.buildingId ? rezoned : placeable).push(position);
        cost += unitCost;
      } else {
        blocked.push(position);
        outOfMoney ||= free;
      }
    }
    // Valid tiles show the colour (density shade) they will become; rezoned tiles are more opaque
    // so the change stands out over the existing zone tint.
    const zoneColor = isZone(this.selectedType)
      ? new THREE.Color(getZoneColor(this.selectedType as ZoneType, this.selectedDensity ?? undefined)).getHex()
      : 0x00ff00;
    this.drawRectPreview([
      [placeable, zoneColor, 0.5, 0.85],
      [rezoned, zoneColor, 0.85, 0.85],
      [blocked, 0xff0000, 0.5, 0.85],
      [streets, new THREE.Color(BUILDING_DEFS[BuildingType.ROAD_STREET].color).getHex(), 0.85, 1],
    ]);
    this.onDragCostUpdate?.(cost, !outOfMoney, gradingCost);
  }

  private drawRectPreview(groups: readonly (readonly [Position[], number, number, number])[]): void {
    this.rectPreviewGroup = new THREE.Group();
    for (const [positions, color, opacity, cellWidth] of groups) {
      if (!positions.length) continue;
      const width = CELL_SIZE * cellWidth;
      const geometry = new THREE.BoxGeometry(width, 0.3, width);
      const material = new THREE.MeshLambertMaterial({
        color,
        transparent: true,
        opacity,
      });
      const tiles = new THREE.InstancedMesh(geometry, material, positions.length);
      const transform = new THREE.Matrix4();
      positions.forEach(({ x, z }, index) => {
        const pad = getGround()?.padY({ x, z, w: 1, d: 1 }) ?? 0;
        transform.makeTranslation((x + 0.5) * CELL_SIZE, pad + 0.15, (z + 0.5) * CELL_SIZE);
        tiles.setMatrixAt(index, transform);
      });
      tiles.instanceMatrix.needsUpdate = true;
      this.rectPreviewGroup.add(tiles);
    }

    this.scene.add(this.rectPreviewGroup);
  }

  canDraw(): boolean {
    if (!this.movingBuilding && this.toolMode === 'build' && this.areaSelectActive) return true;
    return !this.movingBuilding && this.toolMode === 'build' && this.selectedType !== null &&
      (isLineDragType(this.selectedType) || isRectDragType(this.selectedType));
  }

  hover(x: number, y: number): void {
    // A pending touch placement only moves through touchTap/touchDragMove.
    if (this.touchPending) return;
    const cam = this.getCamera();
    const world = this.raycaster.getWorldPosition(x, y, cam);
    if (world || !this.isDragging) this.currentHoverWorld = world;
    if (world && this.isDragging && this.usesFreeform()) this.appendFreeformPoint(world);
    if (world && !this.isDragging && !this.movingBuilding) {
      if (!this.lastMoveAnchorWorld) {
        this.lastMoveAnchorWorld = world;
      } else {
        const dx = world.x - this.lastMoveAnchorWorld.x;
        const dz = world.z - this.lastMoveAnchorWorld.z;
        if (Math.hypot(dx, dz) >= CELL_SIZE * 0.55) {
          if (Math.abs(dx) > Math.abs(dz) * 1.2) {
            this.preferredOrientation = 'EW';
            this.hoverFlowDir = dx >= 0 ? 'E' : 'W';
            this.lastMoveAnchorWorld = world;
          } else if (Math.abs(dz) > Math.abs(dx) * 1.2) {
            this.preferredOrientation = 'NS';
            this.hoverFlowDir = dz >= 0 ? 'S' : 'N';
            this.lastMoveAnchorWorld = world;
          }
        }
      }
    }
    const pos = this.raycaster.getGridPosition(x, y, cam, this.isDragging);
    if (
      !this.isDragging
      && !this.movingBuilding
      && pos
      && (!this.currentHoverPos || pos.x !== this.currentHoverPos.x || pos.z !== this.currentHoverPos.z)
    ) {
      this.manualOrientationOverride = null;
    }
    // While drawing, a missed raycast must not wipe the stroke's endpoint: keep the last good cell.
    if (pos || !this.isDragging) this.currentHoverPos = pos;
  }

  clearHover(): void {
    if (this.touchPending) return;
    this.currentHoverPos = null;
    this.currentHoverWorld = null;
    this.lastMoveAnchorWorld = null;
    if (!this.movingBuilding) {
      this.manualOrientationOverride = null;
    }
    this.clearPreview();
    this.clearBulldozePreview();
    this.lastPreviewKey = null;
    if (this.movingBuilding) {
      this.onMoveStatusUpdate?.(this.movingBuilding, true, undefined, this.isRotatableType(this.movingBuilding.type));
    } else {
      this.onDragCostUpdate?.(null);
    }
  }

  /** Returns false when no stroke could start (no cell under the pointer). */
  startDraw(x: number, y: number): boolean {
    this.hover(x, y);
    if (!this.currentHoverPos) return false;
    if (this.areaSelectActive) {
      this.isDragging = true;
      this.dragStartWorld = this.currentHoverWorld ? { ...this.currentHoverWorld } : null;
      this.rectDragStart = this.currentHoverPos;
      return true;
    }
    if (!this.selectedType) return false;
    this.isDragging = true;
    if (this.usesFreeform() && this.currentHoverWorld) {this.beginFreeformEdit(this.currentHoverWorld);this.appendFreeformPoint(this.currentHoverWorld);}
    this.dragStartWorld = this.currentHoverWorld ? { ...this.currentHoverWorld } : null;
    if (isRectDragType(this.selectedType)) {
      this.rectDragStart = this.currentHoverPos;
    } else {
      this.lineDragStart = this.currentHoverPos;
    }
    return true;
  }

  finishDraw(x: number, y: number): void {
    this.hover(x, y);
    this.commitStroke();
    this.cancelInteraction();
  }

  /** Paints the stroke from the drag start to the current end cell. */
  private commitStroke(): void {
    if (this.isDragging && this.areaSelectActive && this.rectDragStart && this.currentHoverPos) {
      const x = Math.min(this.rectDragStart.x, this.currentHoverPos.x);
      const z = Math.min(this.rectDragStart.z, this.currentHoverPos.z);
      const w = Math.abs(this.currentHoverPos.x - this.rectDragStart.x) + 1;
      const d = Math.abs(this.currentHoverPos.z - this.rectDragStart.z) + 1;
      this.onAreaSelected?.({ x, z, w, d });
      return;
    }
    if (this.isDragging && this.selectedType && this.currentHoverPos) {
      const type = this.selectedType;
      if (this.usesRoadLots() && this.currentCityState) {
        const stroke = this.parcelStroke(), quote = quoteRoadParcels(this.currentCityState, stroke, type, this.selectedDensity ?? undefined, this.unlimitedMoney);
        if (quote.valid) this.onPaint?.({ type, density: this.selectedDensity ?? undefined, positions: quote.entries.map(e => ({x: Math.floor(e.parcel.centre.x), z: Math.floor(e.parcel.centre.z)})), parcelStroke: stroke });
        return;
      }
      if (this.lineDragStart && this.usesFreeform() && this.currentCityState) {
        const quote = this.freeformQuote(this.currentCityState);
        if (quote.valid) this.onPaint?.({ type, positions: quote.pieces.map(p => p.position), freeformPath: this.freeformPath(), ...(this.editRoadIds.length ? {replaceFreeformIds:this.editRoadIds.slice()} : {}) });
        return;
      }
      if (this.lineDragStart && isLineDragType(type)) {
        if (isWideRoadType(type) && this.currentCityState) {
          const stroke = computeWideRoadStroke(
            this.currentCityState,
            this.lineDragStart,
            this.currentHoverPos,
            type,
            this.preferredOrientation,
            this.manualOrientationOverride,
            this.cursorPoint(this.dragStartWorld),
            this.cursorPoint(this.currentHoverWorld),
          );
          this.onPaint?.({
            positions: stroke.positions,
            type,
            orientation: stroke.orientation,
            ...(supportsRoadElevationType(type) ? { elevation: this.roadElevation } : {}),
          });
        } else {
          const orientation = this.computeActiveLineDragOrientation(this.currentCityState);
          const { w, d } = getEffectiveSize(type, orientation);
          const positions = type === BuildingType.UTILITY_POWER_LINE
            ? computeSpacedPowerLinePositions(this.currentCityState, this.lineDragStart, this.currentHoverPos)
            : isCityWall(type)
              ? computeWallLine(this.currentCityState, this.lineDragStart, this.currentHoverPos)
              : computeStraightLine(this.lineDragStart, this.currentHoverPos, w, d);
          if (positions.length) {
            this.onPaint?.({
              positions,
              type,
              orientation,
              ...(supportsRoadElevationType(type) ? { elevation: this.roadElevation } : {}),
            });
          }
        }
      } else if (this.rectDragStart && isRectDragType(type)) {
        if (isParkingLot(type)) {
          // All of it or nothing: a lot with holes has no room for its aisles.
          if (!this.currentCityState) return;
          const { cells, cost, reason } = this.parkingQuote(this.currentCityState);
          if (!reason && this.canAfford(this.currentCityState, cost)) this.onPaint?.({ positions: cells, type });
          return;
        }
        const positions = this.getRectanglePositions(this.rectDragStart, this.currentHoverPos);
        if (type === BuildingType.ZONE_AGRICULTURE) {
          if (this.currentCityState && quoteFarmParcel(this.currentCityState, positions, this.farmUse, this.unlimitedMoney).valid) {
            this.onPaint?.({ positions, type, farmUse: this.farmUse });
          }
        } else {
          this.onPaint?.({ positions, type, density: this.selectedDensity ?? undefined, streets: true });
        }
      }
    }
  }

  cancelInteraction(): void {
    // A pending touch stroke survives gesture resets; endTouch/cancelTouch end it.
    if (this.touchPending) return;
    this.isDragging = false;
    this.lineDragStart = null;
    this.freeformPoints = [];
    this.editRoadIds = [];
    this.dragStartWorld = null;
    this.rectDragStart = null;
    this.lastPreviewKey = null;
    this.clearLineDragPreview();
    this.clearRectPreview();
  }

  tap(x: number, y: number): void {
    const cam = this.getCamera();
    const pos = this.raycaster.getGridPosition(x, y, cam);
    // Stations go on the clicked side of the track, so use the click itself, not the last hover.
    this.currentHoverWorld = this.raycaster.getWorldPosition(x, y, cam);
    if (this.movingBuilding) {
      if (pos) this.moveTo(pos);
      return;
    }
    if (this.toolMode === 'pointer') {
      if (this.onPointerPick?.(x, y)) return;
      if (!pos) {
        const ground = this.raycaster.getWorldPosition(x, y, cam);
        this.onSelectBuilding?.(null);
        if (ground) this.onOutsideTap?.(ground.x, ground.z);
        return;
      }
      if (this.checkEdgeRoadClick(pos)) return;
      const picked = this.currentCityState
        ? this.raycaster.pickBuilding(x, y, cam, this.currentCityState, this.pickable ?? undefined)
        : null;
      this.onSelectBuilding?.(picked);
      return;
    }
    if (!pos) return;
    if (this.toolMode === 'bulldoze') {
      this.demolishArea(pos);
    } else if (this.selectedType && !this.canDraw()) {
      this.placeAt(pos);
    }
  }

  private moveTo(pos: Position): void {
    const moving = this.movingBuilding;
    if (!moving) return;
    if (this.currentCityState && isRailStation(moving.type)) {
      const aligned = this.resolveStationPlacement(this.currentCityState, pos, moving.type, moving.id);
      this.onMoveBuilding?.(moving, aligned.pos, aligned.orientation);
      return;
    }
    const orientation = this.currentCityState
      ? this.resolveHoverOrientation(this.currentCityState, pos, moving.type, moving.id)
      : moving.orientation;
    this.onMoveBuilding?.(moving, pos, orientation, this.heading ?? undefined);
  }

  private placeAt(pos: Position): void {
    if (!this.selectedType) return;
    if (this.currentCityState && isWideRoadType(this.selectedType)) {
      const aligned = resolveWideRoadPlacement(
        this.currentCityState,
        pos,
        this.selectedType,
        this.preferredOrientation,
        this.manualOrientationOverride ?? undefined,
        this.cursorPoint(this.currentHoverWorld),
      );
      const elev = supportsRoadElevationType(this.selectedType) ? this.roadElevation : undefined;
      this.onPlace?.(aligned.pos, this.selectedType, this.selectedDensity ?? undefined, aligned.orientation, undefined, elev);
    } else if (this.currentCityState && isRailStation(this.selectedType)) {
      const aligned = this.resolveStationPlacement(this.currentCityState, pos, this.selectedType);
      this.onPlace?.(aligned.pos, this.selectedType, undefined, aligned.orientation);
    } else {
      const orientation = this.currentCityState
        ? this.resolveHoverOrientation(this.currentCityState, pos, this.selectedType)
        : undefined;
      // A track piece heads on from the track it joins; an unturned kicker on its own keeps facing its road.
      const stunt = isStuntPiece(this.selectedType);
      const heading = this.heading
        ?? (stunt ? this.snapStuntHeading(this.currentCityState, pos)
          ?? (this.selectedType === BuildingType.STUNT_RAMP ? null : this.roadHeading(this.currentCityState, pos)) : null);
      const elev = supportsRoadElevationType(this.selectedType) ? this.roadElevation : undefined;
      this.onPlace?.(pos, this.selectedType, this.selectedDensity ?? undefined, orientation, heading ?? undefined, elev);
      // The next piece snaps on to this one rather than keeping this one's turn.
      if (stunt) {
        this.heading = null;
        this.lastPreviewKey = null;
      }
    }
  }

  // --- Touch placement -------------------------------------------------------

  hasTouchPending(): boolean {
    return this.touchPending;
  }

  /**
   * A touch tap with a build tool, or while moving a building. The first tap puts the stroke start
   * (roads, zones) or the building ghost on the tapped cell; later taps move the stroke end or the
   * ghost there. Returns false when the tap is not a placement (pointer and bulldoze tools).
   */
  touchTap(x: number, y: number): boolean {
    if (!this.movingBuilding && (this.toolMode !== 'build' || (!this.selectedType && !this.areaSelectActive))) return false;
    const world = this.raycaster.getWorldPosition(x, y, this.getCamera());
    const pos = world ? this.worldToCell(world) : null;
    if (!world || !pos) return true;
    if (!this.touchPending) {
      if (this.canDraw() && (this.selectedType || this.areaSelectActive)) {
        this.isDragging = true;
        if (this.usesFreeform()) {this.beginFreeformEdit(world);this.appendFreeformPoint(world);}
        this.dragStartWorld = { ...world };
        if (this.areaSelectActive || (this.selectedType && isRectDragType(this.selectedType))) this.rectDragStart = pos;
        else this.lineDragStart = pos;
      }
      this.touchPending = true;
      this.notifyTouchPending();
    }
    this.setTouchTarget(world, pos);
    return true;
  }

  /** Starts a one-finger drag that slides the stroke end or the ghost by the finger's movement. */
  touchDragBegin(x: number, y: number): void {
    if (!this.touchPending || !this.currentHoverPos) return;
    const finger = this.raycaster.getWorldPosition(x, y, this.getCamera());
    if (!finger) return;
    const target = this.currentHoverWorld ?? {
      x: (this.currentHoverPos.x + 0.5) * CELL_SIZE,
      z: (this.currentHoverPos.z + 0.5) * CELL_SIZE,
    };
    this.touchDragAnchor = { finger, target: { ...target } };
  }

  touchDragMove(x: number, y: number): void {
    const anchor = this.touchDragAnchor;
    if (!this.touchPending || !anchor) return;
    const finger = this.raycaster.getWorldPosition(x, y, this.getCamera());
    if (!finger) return;
    const world = {
      x: anchor.target.x + finger.x - anchor.finger.x,
      z: anchor.target.z + finger.z - anchor.finger.z,
    };
    this.setTouchTarget(world, this.worldToCell(world));
  }

  touchDragEnd(): void {
    this.touchDragAnchor = null;
  }

  /** Builds the pending stroke or building, or moves the building being moved. */
  confirmTouch(): void {
    if (!this.touchPending) return;
    const pos = this.currentHoverPos;
    if (pos) {
      if (this.isDragging) this.commitStroke();
      else if (this.movingBuilding) this.moveTo(pos);
      else this.placeAt(pos);
    }
    this.endTouch();
  }

  /** Drops the pending placement; while moving a building it also cancels the move. */
  cancelTouch(): void {
    if (!this.touchPending) return;
    this.endTouch();
    if (this.movingBuilding) this.cancelMove(true);
  }

  private endTouch(): void {
    if (!this.touchPending) return;
    this.touchPending = false;
    this.touchDragAnchor = null;
    this.cancelInteraction();
    this.clearHover();
    this.notifyTouchPending();
  }

  private notifyTouchPending(): void {
    const type = this.movingBuilding?.type ?? this.selectedType;
    this.onTouchPendingChange?.(this.touchPending
      ? { rotatable: !this.isDragging && !!type && this.isRotatableType(type) }
      : null);
  }

  private setTouchTarget(world: { x: number; z: number }, pos: Position): void {
    this.currentHoverWorld = world;
    if (this.isDragging && this.usesFreeform()) this.appendFreeformPoint(world);
    this.currentHoverPos = pos;
  }

  private worldToCell(world: { x: number; z: number }): Position {
    const size = this.currentCityState?.grid.length || DEFAULT_GRID_SIZE;
    return {
      x: Math.min(size - 1, Math.max(0, Math.floor(world.x / CELL_SIZE))),
      z: Math.min(size - 1, Math.max(0, Math.floor(world.z / CELL_SIZE))),
    };
  }

  private demolishArea(center: Position): void {
    if (!this.onDemolish) return;
    if (this.brushSize === 1 && this.activeLayer === 'surface' && this.currentHoverWorld && this.currentCityState) {
      const lot = parcelAt(this.currentCityState.buildings, { x: this.currentHoverWorld.x / CELL_SIZE, z: this.currentHoverWorld.z / CELL_SIZE });
      if (lot) { this.onDemolish(center, this.activeLayer, lot.id); return; }
    }
    const half = Math.floor(this.brushSize / 2);
    for (let dx = -half; dx < this.brushSize - half; dx++) {
      for (let dz = -half; dz < this.brushSize - half; dz++) {
        this.onDemolish({ x: center.x + dx, z: center.z + dz }, this.activeLayer);
      }
    }
  }

  demolishAt(x: number, y: number): void {
    const pos = this.raycaster.getGridPosition(x, y, this.getCamera());
    const world = this.raycaster.getWorldPosition(x, y, this.getCamera());
    const lot = world && this.currentCityState && this.activeLayer === 'surface' ? parcelAt(this.currentCityState.buildings, {x: world.x / CELL_SIZE, z: world.z / CELL_SIZE}) : undefined;
    if (pos) this.onDemolish?.(pos, this.activeLayer, lot?.id);
  }

  /**
   * Check if clicked position is an edge road and emit callback for cross-city navigation.
   */
  private checkEdgeRoadClick(pos: Position): boolean {
    if (!this.currentCityState || !this.onEdgeRoadClick) return false;

    // Find building at this position
    const cell = this.currentCityState.grid[pos.x]?.[pos.z];
    if (!cell?.buildingId) return false;

    const building = this.currentCityState.buildings.find((b: PlacedBuilding) => b.id === cell.buildingId);
    if (!building || !isRoad(building.type)) return false;

    // Check if this road is at an edge
    const maxCoord = (this.currentCityState?.grid.length || DEFAULT_GRID_SIZE) - 1;
    let direction: EdgeDirection | null = null;
    let edgePosition: number | null = null;

    if (pos.x === 0) {
      direction = 'west';
      edgePosition = pos.z;
    } else if (pos.x === maxCoord) {
      direction = 'east';
      edgePosition = pos.z;
    } else if (pos.z === 0) {
      direction = 'north';
      edgePosition = pos.x;
    } else if (pos.z === maxCoord) {
      direction = 'south';
      edgePosition = pos.x;
    }

    if (direction && edgePosition !== null) {
      return this.onEdgeRoadClick(direction, edgePosition);
    }
    return false;
  }

  private currentCityState: CityState | null = null;

  setCityState(state: CityState | null): void {
    this.currentCityState = state;
    this.onZoneLayoutChange?.();
  }

  private updateLineDragPreview(state: CityState): void {
    this.clearLineDragPreview();
    if (!this.lineDragStart || !this.currentHoverPos || !this.selectedType) return;

    const type = this.selectedType;
    if (this.usesFreeform()) {
      const quote = this.freeformQuote(state);
      const buildings: PlacedBuilding[] = quote.pieces.map((piece, i) => ({
        id: `__freeform_${i}`, type, position: piece.position, orientation: 'EW', placedBy: '', placedAt: 0,
        freeformSegments: piece.segments,
      }));
      this.lineDragPreviewGroup = buildFreeformTransport(buildings, quote.valid);
      for (const change of quote.changes ?? []) this.lineDragPreviewGroup.add(parcelOverlay(change.parcel.boundary, quote.valid ? 0x72dbaf : 0xe96359, .28, getGround()));
      this.scene.add(this.lineDragPreviewGroup);
      this.onDragCostUpdate?.(quote.cost, this.canAfford(state, quote.cost), 0, quote.reason);
      return;
    }
    const isPowerLine = type === BuildingType.UTILITY_POWER_LINE;
    const wideStroke = isWideRoadType(type)
      ? computeWideRoadStroke(
          state,
          this.lineDragStart,
          this.currentHoverPos,
          type,
          this.preferredOrientation,
          this.manualOrientationOverride,
          this.cursorPoint(this.dragStartWorld),
          this.cursorPoint(this.currentHoverWorld),
        )
      : null;
    const orientation = wideStroke
      ? wideStroke.orientation
      : this.computeActiveLineDragOrientation(state);
    const flowDir = this.computeActiveDragFlowDir();
    const { w: effW, d: effD } = getEffectiveSize(type, orientation);
    const positions = wideStroke
      ? wideStroke.positions
      : isPowerLine
        ? computeSpacedPowerLinePositions(state, this.lineDragStart, this.currentHoverPos)
        : isCityWall(type)
          ? computeWallLine(state, this.lineDragStart, this.currentHoverPos)
          : computeStraightLine(this.lineDragStart, this.currentHoverPos, effW, effD);
    const strokeCells = new Set(positions.map(p => `${p.x},${p.z}`));
    const conduit = isUtilityConduit(type);

    this.lineDragPreviewGroup = new THREE.Group();
    const w = effW * CELL_SIZE;
    const d = effD * CELL_SIZE;
    const leveled = new Set<string>();
    const validPowerGhosts: PlacedBuilding[] = [];
    let totalCost = 0;
    let gradingCost = 0;

    const activeElevation = supportsRoadElevationType(type) ? this.roadElevation : undefined;
    const elevLift = activeElevation ? activeElevation * ROAD_ELEVATION_STEP * CELL_SIZE : 0;

    for (let idx = 0; idx < positions.length; idx++) {
      const pos = positions[idx];
      const placeable = canPlaceBuilding(
        state.grid, pos, type, state.resources, true, state.buildings, undefined, orientation, undefined, undefined, activeElevation,
      ).valid;
      let segValid = false;
      if (placeable) {
        const quote = getPlacementCost(state.grid, pos, type, undefined, orientation, leveled);
        const { credit } = getRoadUpgradeCredit(state.grid, pos, type, state.buildings, orientation, activeElevation);
        const nextTotal = totalCost + Math.max(0, quote.totalCost - credit);
        segValid = this.canAfford(state, nextTotal);
        totalCost = nextTotal;
        gradingCost += quote.gradingCost;
        for (const cell of quote.gradedCells) {
          leveled.add(`${cell.x},${cell.z}`);
        }
      }

      if (isPowerLine) {
        validPowerGhosts.push({
          id: `__drag_power_${idx}__`,
          type,
          position: pos,
          placedBy: '',
          placedAt: 0,
          orientation,
        });
      }

      let conduitConnections: ConduitConnections | undefined;
      if (conduit && !isPowerLine) {
        if (positions.length === 1) {
          conduitConnections = {
            ...this.computeHoverConduitConnections(state, pos, type, orientation),
            flowDir,
          };
        } else {
          const isLast = idx === positions.length - 1;
          const isFirst = idx === 0;
          const hasAt = (nx: number, nz: number) =>
            strokeCells.has(`${nx},${nz}`) || this.hasMatchingUtilityNeighbor(state, nx, nz, type);
          conduitConnections = {
            n: hasAt(pos.x, pos.z - 1) || (isLast && flowDir === 'N') || (isFirst && flowDir === 'S' && !hasAt(pos.x, pos.z - 1)),
            s: hasAt(pos.x, pos.z + 1) || (isLast && flowDir === 'S') || (isFirst && flowDir === 'N' && !hasAt(pos.x, pos.z + 1)),
            w: hasAt(pos.x - 1, pos.z) || (isLast && flowDir === 'W') || (isFirst && flowDir === 'E' && !hasAt(pos.x - 1, pos.z)),
            e: hasAt(pos.x + 1, pos.z) || (isLast && flowDir === 'E') || (isFirst && flowDir === 'W' && !hasAt(pos.x + 1, pos.z)),
            flowDir,
          };
        }
      }

      const crossingAxis = segValid
        ? this.detectCrossingPreviewAxis(state, pos, type, orientation)
        : undefined;
      const ghost = this.factory.createGhostPreview(
        type, orientation, CITY_STYLES[this.styleId], segValid, conduitConnections, crossingAxis,
      );
      // Orient power pylon crossarm perpendicular to the free-angle drag vector
      if (isPowerLine && this.lineDragStart) {
        const sdx = this.currentHoverPos.x - this.lineDragStart.x;
        const sdz = this.currentHoverPos.z - this.lineDragStart.z;
        if (Math.hypot(sdx, sdz) >= 0.5) {
          ghost.rotation.y = Math.atan2(-sdz, sdx);
          if (orientation === 'NS') {
            ghost.rotation.y -= Math.PI / 2;
          }
        }
      }
      const baseY = activeElevation
        ? groundAt(pos.x + effW / 2, pos.z + effD / 2)
        : groundPad(type, orientation, pos.x, pos.z);
      ghost.position.set(
        pos.x * CELL_SIZE + w / 2,
        baseY + elevLift,
        pos.z * CELL_SIZE + d / 2,
      );
      if (elevLift > 0) {
        addElevationPreviewPiers(ghost, w, d, elevLift, segValid);
      }
      this.lineDragPreviewGroup.add(ghost);
    }

    if (isPowerLine && validPowerGhosts.length > 0) {
      this.lineDragPreviewGroup.add(
        buildPowerPreviewOverlay(state, validPowerGhosts, POWER_LINE_RADIUS, true),
      );
    }

    this.scene.add(this.lineDragPreviewGroup);

    // Update cost indicator (includes deduplicated terrain-leveling fee)
    this.onDragCostUpdate?.(totalCost, this.canAfford(state, totalCost), gradingCost);
  }

  private clearLineDragPreview(): void {
    if (this.lineDragPreviewGroup) {
      this.scene.remove(this.lineDragPreviewGroup);
      disposePreviewGroup(this.lineDragPreviewGroup);
      this.lineDragPreviewGroup = null;
    }
  }

  private disposePreviewOnly(): void {
    if (this.previewMesh) {
      this.scene.remove(this.previewMesh);
      disposePreviewGroup(this.previewMesh);
      this.previewMesh = null;
      this.previewMeshKey = null;
    }
  }

  private clearPreview(): void {
    this.disposePreviewOnly();
    this.onPreviewClearance?.(null);
  }

  private updateBulldozePreview(state: CityState): void {
    this.clearBulldozePreview();
    if (!this.currentHoverPos) return;

    this.bulldozePreviewGroup = new THREE.Group();
    if (this.brushSize === 1 && this.activeLayer === 'surface' && this.currentHoverWorld) {
      const lot = parcelAt(state.buildings, {x: this.currentHoverWorld.x / CELL_SIZE, z: this.currentHoverWorld.z / CELL_SIZE});
      if (lot) {
        this.bulldozePreviewGroup.add(parcelOverlay(lot.parcel!.boundary, 0xef5656, .5, getGround()));
        this.scene.add(this.bulldozePreviewGroup); return;
      }
    }
    const half = Math.floor(this.brushSize / 2);
    const seen = new Set<string>();
    let siteOf: ReturnType<typeof createPoleSiter> | undefined;

    for (let dx = -half; dx < this.brushSize - half; dx++) {
      for (let dz = -half; dz < this.brushSize - half; dz++) {
        const x = this.currentHoverPos.x + dx;
        const z = this.currentHoverPos.z + dz;
        const curGridSize = this.currentCityState?.grid.length || DEFAULT_GRID_SIZE;
        if (x < 0 || z < 0 || x >= curGridSize || z >= curGridSize) continue;

        const building = findGridBuildingToDemolish(state.grid, state.buildings, { x, z }, this.activeLayer);
        if (!building || seen.has(building.id)) continue;
        seen.add(building.id);

        if (building.parcel) {
          this.bulldozePreviewGroup.add(parcelOverlay(building.parcel.boundary, 0xef5656, .5, getGround()));
          continue;
        }
        if (building.type === BuildingType.UTILITY_POWER_LINE) {
          // Mark just the pole, where it stands, so it reads apart from the road under it.
          const site = (siteOf ??= createPoleSiter(state))(building.position.x, building.position.z);
          const pole = this.factory.createPowerPoleBulldozePreview();
          pole.position.set(site.x * CELL_SIZE, groundAt(site.x, site.z), site.z * CELL_SIZE);
          this.bulldozePreviewGroup.add(pole);
          continue;
        }

        const { w: effW, d: effD } = getEffectiveSize(building.type, building.orientation, building.farm);
        const w = effW * CELL_SIZE;
        const d = effD * CELL_SIZE;

        const preview = this.factory.createBulldozePreview(building.type, building.orientation);
        if (building.farm) preview.scale.set(effW, 1, effD);
        preview.position.set(
          building.position.x * CELL_SIZE + w / 2,
          building.farm ? (getGround()?.padY({ ...building.position, w: effW, d: effD }) ?? 0)
            : groundPad(building.type, building.orientation, building.position.x, building.position.z),
          building.position.z * CELL_SIZE + d / 2,
        );
        this.bulldozePreviewGroup.add(preview);
      }
    }

    this.scene.add(this.bulldozePreviewGroup);
  }

  private clearBulldozePreview(): void {
    if (this.bulldozePreviewGroup) {
      this.scene.remove(this.bulldozePreviewGroup);
      disposePreviewGroup(this.bulldozePreviewGroup);
      this.bulldozePreviewGroup = null;
    }
  }

  private clearRectPreview(): void {
    if (this.rectPreviewGroup) {
      this.scene.remove(this.rectPreviewGroup);
      disposePreviewGroup(this.rectPreviewGroup);
      this.rectPreviewGroup = null;
    }
  }
}
