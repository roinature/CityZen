import * as THREE from 'three';
import { PIPE_HEIGHT, PIPE_RADIUS, pumpingStationConnection } from './PipeLayout.js';
import { hasPumpingStation } from './PumpingStation.js';
import {
  POLE_ARM_LENGTH,
  POLE_ARM_SECTION,
  POLE_HEIGHT,
  POLE_RADIUS_BASE,
  POLE_RADIUS_TOP,
  POLE_WIRE_OFFSET,
  POLE_WIRE_Y,
  createPoleSiter,
} from './PowerPoles.js';
import { AQUEDUCT_BOXES, AQUEDUCT_YAW, CASTELLUM_SPOUT_KIT, SIDE_CANAL_KIT, getAqueductKit, loadAqueductKit, type AqueductDirection, type AqueductKit } from './Aqueduct.js';
import { ViewScale } from './DetailLevels.js';
import { getGround, groundAt, withGround } from './ground.js';
import {
  BuildingType,
  CELL_FLAG_POWER,
  CELL_FLAG_SEWAGE,
  CELL_FLAG_WATER,
  CELL_FLAG_WATER_SOURCE,
  CELL_SIZE,
  POWER_MAX_SPAN,
  computePowerCableSpans,
  evaluateCityUtilities,
  getEffectiveSize,
  isGeneratorBuilding,
  isPowerConductorBuilding,
  isSewageFacilityBuilding,
  isWaterConduit,
  isWaterFacilityBuilding,
  type CityState,
  type PlacedBuilding,
  type UtilityGridReport,
  type UtilityLayer,
} from '@cityzen/shared';

function disposeGroup(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    if (child instanceof THREE.InstancedMesh) child.dispose();
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        for (const m of child.material) m.dispose();
      } else {
        child.material.dispose();
      }
    }
  }
}

/**
 * Renders 3D utility infrastructure and dedicated layer editor overlays:
 * - Overhead Power Lines (`UTILITY_POWER_LINE`): steel pylons & catenary spans
 *   visible in both normal city view and highlighted in the Power Layer.
 * - Dedicated Layer Overlays (`'power' | 'water' | 'sewage'`):
 *   - Groundwater aquifers & shoreline water sources (`'water'`)
 *   - Underground pressurized Water Pipes & junction collars (`'water'`)
 *   - Underground draining Sewage Pipes & manholes (`'sewage'`)
 *   - Coverage zones & per-building powered / watered / drained status markers.
 */
/** Cells along the side of a block of aqueducts, drawn and culled as one. */
const AQUEDUCT_BLOCK = 16;
/** Share of the view's height a pier spans below which aqueducts are drawn as boxes, and the slack to change back. */
const AQUEDUCT_FAR_AT = 0.03;
const AQUEDUCT_SLACK = 1.15;

interface AqueductTile { x: number; z: number; y: number; hex: number; arms: Array<{ dir: AqueductDirection; slope: number }> }
interface AqueductBlock { box: THREE.Box3; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[]; distant: boolean }

/** The highest ground of a cell, so a flat square laid on it never dips below. */
function cellTop(x: number, z: number): number {
  return getGround()?.padY({ x, z, w: 1, d: 1 }) ?? 0;
}

export class UtilityOverlay {
  readonly powerLinesGroup = new THREE.Group();
  readonly aqueductsGroup = new THREE.Group();
  readonly layerGroup = new THREE.Group();

  private activeLayer: UtilityLayer = 'surface';
  private lastReport: UtilityGridReport | null = null;
  private aqueductBlocks: AqueductBlock[] = [];
  /** Counts aqueduct rebuilds, so a model that arrives late only redraws the latest. */
  private aqueductRevision = 0;
  private readonly view = new ViewScale();

  constructor() {
    this.powerLinesGroup.name = 'utility-power-lines';
    this.aqueductsGroup.name = 'utility-aqueducts';
    this.layerGroup.name = 'utility-layer-overlay';
    this.layerGroup.visible = false;
  }

  getActiveLayer(): UtilityLayer {
    return this.activeLayer;
  }

  getLastReport(): UtilityGridReport | null {
    return this.lastReport;
  }

  setActiveLayer(layer: UtilityLayer, state: CityState | null): UtilityGridReport | null {
    this.activeLayer = layer;
    this.layerGroup.visible = layer !== 'surface';
    if (!state) {
      this.clear();
      return null;
    }
    return this.rebuild(state);
  }

  rebuild(state: CityState): UtilityGridReport {
    const report = evaluateCityUtilities(state);
    this.lastReport = report;

    this.rebuildOverheadPowerLines(state, report);
    this.rebuildAqueducts(state, report);
    disposeGroup(this.layerGroup);
    if (this.activeLayer !== 'surface') {
      this.rebuildActiveLayer(state, report, this.activeLayer);
    }
    return report;
  }

  clear(): void {
    this.lastReport = null;
    disposeGroup(this.powerLinesGroup);
    this.clearAqueducts();
    disposeGroup(this.layerGroup);
  }

  /** Call before drawing each frame: aqueducts far from the camera are drawn as boxes. */
  prepareDraw(camera: THREE.Camera): void {
    if (!this.aqueductsGroup.visible || !this.aqueductBlocks.some(block => block.near.length)) return;
    this.view.set(camera, this.aqueductsGroup);
    for (const block of this.aqueductBlocks) {
      if (!block.near.length) continue;
      const distant = this.view.spanNear(CELL_SIZE, block.box) < AQUEDUCT_FAR_AT * (block.distant ? AQUEDUCT_SLACK : 1);
      if (distant === block.distant) continue;
      block.distant = distant;
      for (const mesh of block.near) mesh.visible = !distant;
      for (const mesh of block.far) mesh.visible = distant;
    }
  }

  // ── Above-Ground Roman Stone Aqueducts (Visible on Surface when eraRules.aqueducts is true) ──

  private clearAqueducts(): void {
    this.aqueductRevision++;
    this.aqueductBlocks = [];
    disposeGroup(this.aqueductsGroup);
  }

  private rebuildAqueducts(state: CityState, report: UtilityGridReport): void {
    this.clearAqueducts();
    if (!state.eraRules?.aqueducts) return;

    const pipes = state.buildings.filter(b => b.type === BuildingType.UTILITY_WATER_PIPE);
    const canals = state.buildings.filter(b => b.type === BuildingType.UTILITY_WATER_CANAL);
    if (!pipes.length && !canals.length) return;

    const kit = pipes.length ? getAqueductKit(state.cultureId) : null;
    if (pipes.length && !kit) {
      const revision = this.aqueductRevision, ground = getGround();
      void loadAqueductKit(state.cultureId).then(loaded => {
        if (loaded && revision === this.aqueductRevision) withGround(ground, () => this.rebuildAqueducts(state, report));
      });
    }

    const size = report.gridSize;
    const isPipeAt = new Uint8Array(size * size);
    const isCanalAt = new Uint8Array(size * size);
    const isFacilityAt = new Uint8Array(size * size);
    for (const b of state.buildings) {
      const pipe = b.type === BuildingType.UTILITY_WATER_PIPE;
      const canal = b.type === BuildingType.UTILITY_WATER_CANAL;
      const facility = isWaterFacilityBuilding(b.type);
      if (!pipe && !canal && !facility) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          const cx = b.position.x + dx, cz = b.position.z + dz;
          if (cx >= 0 && cx < size && cz >= 0 && cz < size) {
            if (pipe) isPipeAt[cx * size + cz] = 1;
            if (canal) isCanalAt[cx * size + cz] = 1;
            if (facility) isFacilityAt[cx * size + cz] = 1;
          }
        }
      }
    }

    const waterColorFor = (id: string): number => {
      const st = report.waterPipeState.get(id) ?? 'dry';
      return st === 'pressurized' ? 0x29a8df : st === 'low_pressure' ? 0xe8a238 : 0x9e9382;
    };

    const blocks = new Map<string, AqueductTile[]>();
    const spoutTiles: AqueductTile[] = [];
    for (const p of pipes) {
      const { x, z } = p.position;
      const y = groundAt(x + 0.5, z + 0.5);
      const arms: AqueductTile['arms'] = [];
      const spouts: AqueductTile['arms'] = [];
      for (const [dir, dx, dz] of [['E', 1, 0], ['W', -1, 0], ['S', 0, 1], ['N', 0, -1]] as const) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const nIdx = nx * size + nz;
        if (isPipeAt[nIdx] || isFacilityAt[nIdx]) {
          // On sloping ground both arms of an arch climb or fall to meet halfway between their piers.
          const slope = isPipeAt[nIdx] ? (groundAt(nx + 0.5, nz + 0.5) - y) / CELL_SIZE : 0;
          arms.push({ dir, slope });
        } else if (isCanalAt[nIdx]) {
          // Where a tall Main Aqueduct splinters into a ground-level Side Canal, render a stone castellum spout.
          spouts.push({ dir, slope: 0 });
        }
      }
      const hex = waterColorFor(p.id);
      const key = `${Math.floor(x / AQUEDUCT_BLOCK)},${Math.floor(z / AQUEDUCT_BLOCK)}`;
      let tiles = blocks.get(key);
      if (!tiles) blocks.set(key, tiles = []);
      tiles.push({ x, z, y, hex, arms });
      if (spouts.length) spoutTiles.push({ x, z, y, hex, arms: spouts });
    }

    for (const tiles of blocks.values()) {
      const near = kit ? this.addAqueductMeshes(kit, tiles) : [];
      const far = this.addAqueductMeshes(AQUEDUCT_BOXES, tiles);
      if (near.length) for (const mesh of far) mesh.visible = false;
      const box = new THREE.Box3();
      for (const { x, y, z } of tiles) {
        box.expandByPoint(new THREE.Vector3(x * CELL_SIZE, y, z * CELL_SIZE));
        box.expandByPoint(new THREE.Vector3((x + 1) * CELL_SIZE, y + 1.1 * CELL_SIZE, (z + 1) * CELL_SIZE));
      }
      this.aqueductBlocks.push({ box, near, far, distant: false });
    }

    if (spoutTiles.length) {
      this.addAqueductMeshes(CASTELLUM_SPOUT_KIT, spoutTiles);
    }

    // Low ground-level stone Side Canals (drawn directly in aqueductsGroup alongside the main trunk)
    if (canals.length) {
      const canalTiles: AqueductTile[] = [];
      for (const c of canals) {
        const { x, z } = c.position;
        const y = groundAt(x + 0.5, z + 0.5);
        const arms: AqueductTile['arms'] = [];
        for (const [dir, dx, dz] of [['E', 1, 0], ['W', -1, 0], ['S', 0, 1], ['N', 0, -1]] as const) {
          const nx = x + dx, nz = z + dz;
          if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
          const nIdx = nx * size + nz;
          if (!isCanalAt[nIdx] && !isPipeAt[nIdx] && !isFacilityAt[nIdx]) continue;
          const slope = isCanalAt[nIdx] ? (groundAt(nx + 0.5, nz + 0.5) - y) / CELL_SIZE : 0;
          arms.push({ dir, slope });
        }
        canalTiles.push({ x, z, y, hex: waterColorFor(c.id), arms });
      }
      this.addAqueductMeshes(SIDE_CANAL_KIT, canalTiles);
    }
  }

  /** One instanced mesh for each part of the kit, over all these tiles. */
  private addAqueductMeshes(kit: AqueductKit, tiles: readonly AqueductTile[]): THREE.InstancedMesh[] {
    const armCount = tiles.reduce((sum, tile) => sum + tile.arms.length, 0);
    const transform = new THREE.Matrix4(), slant = new THREE.Matrix4();
    const color = new THREE.Color();
    const meshes: THREE.InstancedMesh[] = [];
    for (const part of kit) {
      const count = part.slot === 'pier' ? tiles.length : armCount;
      if (!count) continue;
      const material = part.material.clone();
      if (part.water) material.color.setHex(0xffffff); // Each instance has its own.
      const mesh = new THREE.InstancedMesh(part.geometry.clone().scale(CELL_SIZE, CELL_SIZE, CELL_SIZE), material, count);
      mesh.name = `aqueduct-${part.name}`;
      mesh.castShadow = !part.water;
      mesh.receiveShadow = true;
      let i = 0;
      for (const tile of tiles) {
        for (const arm of part.slot === 'pier' ? [null] : tile.arms) {
          transform.makeRotationY(arm ? AQUEDUCT_YAW[arm.dir] : 0)
            .setPosition((tile.x + 0.5) * CELL_SIZE, tile.y, (tile.z + 0.5) * CELL_SIZE);
          if (arm?.slope) transform.multiply(slant.set(1, 0, 0, 0, arm.slope, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
          mesh.setMatrixAt(i, transform);
          if (part.water) mesh.setColorAt(i, color.setHex(tile.hex));
          i++;
        }
      }
      mesh.computeBoundingSphere();
      this.aqueductsGroup.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  }

  // ── Overhead Power Lines & Stretched Catenary Spans (Always Visible) ──

  private rebuildOverheadPowerLines(state: CityState, report: UtilityGridReport): void {
    disposeGroup(this.powerLinesGroup);
    const conductors = state.buildings.filter(b => isPowerConductorBuilding(b.type));
    if (!conductors.length) return;

    const lines = conductors.filter(b => b.type === BuildingType.UTILITY_POWER_LINE);
    if (!lines.length && conductors.length < 2) return;

    // Poles on a road stand on its sidewalk, so the cables run to where each pole actually is.
    const siteOf = createPoleSiter(state);
    const poleSites = new Map(lines.map(l => [l.id, siteOf(l.position.x, l.position.z)] as const));
    const spans = computePowerCableSpans(conductors, POWER_MAX_SPAN).map(sp => {
      const a = poleSites.get(sp.fromId);
      const b = poleSites.get(sp.toId);
      return {
        ...sp,
        ax: a?.x ?? sp.ax,
        az: a?.z ?? sp.az,
        bx: b?.x ?? sp.bx,
        bz: b?.z ?? sp.bz,
      };
    });
    if (!lines.length && !spans.length) return;

    const powerHighlight = this.activeLayer === 'power';
    // The first electric lines hung from plain wooden poles.
    const timber = Boolean(state.eraRules?.optionalPower);
    const byId = new Map(conductors.map(b => [b.id, b]));

    const conductorState = (id: string): 'energized' | 'overloaded' | 'unenergized' =>
      report.powerLineState.get(id) ?? (byId.has(id) && isGeneratorBuilding(byId.get(id)!.type) ? 'energized' : 'unenergized');

    // Compute average span tangent per pylon so crossarms rotate perpendicular to cable runs
    const tangentX = new Map<string, number>();
    const tangentZ = new Map<string, number>();
    for (const sp of spans) {
      const dx = sp.bx - sp.ax;
      const dz = sp.bz - sp.az;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      for (const id of [sp.fromId, sp.toId]) {
        const px = tangentX.get(id);
        const pz = tangentZ.get(id);
        if (px === undefined || pz === undefined) {
          tangentX.set(id, ux);
          tangentZ.set(id, uz);
        } else {
          // Align vector sign before summing so opposing outgoing cables reinforce the line axis
          const sign = px * ux + pz * uz < 0 ? -1 : 1;
          tangentX.set(id, px + sign * ux);
          tangentZ.set(id, pz + sign * uz);
        }
      }
    }

    const pylonHeight = POLE_HEIGHT * CELL_SIZE;
    const wireY = POLE_WIRE_Y * CELL_SIZE;
    const wireOffset = POLE_WIRE_OFFSET * CELL_SIZE;
    const transform = new THREE.Matrix4();
    const rotMat = new THREE.Matrix4();
    const color = new THREE.Color();

    // 1. Distribution Poles + Oriented Crossarms + Twin Insulators
    if (lines.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(POLE_RADIUS_TOP * CELL_SIZE, POLE_RADIUS_BASE * CELL_SIZE, pylonHeight, 8);
      const poleMat = new THREE.MeshStandardMaterial({
        color: powerHighlight ? 0xe2e8f0 : timber ? 0x6b4a30 : 0x7e8a92,
        roughness: 0.55,
        metalness: 0.38,
      });
      const poles = new THREE.InstancedMesh(poleGeo, poleMat, lines.length);

      const armGeo = new THREE.BoxGeometry(POLE_ARM_SECTION * CELL_SIZE, POLE_ARM_SECTION * CELL_SIZE, POLE_ARM_LENGTH * CELL_SIZE);
      const armMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 });
      const arms = new THREE.InstancedMesh(armGeo, armMat, lines.length);

      const insGeo = new THREE.CylinderGeometry(0.4 * POLE_RADIUS_TOP * CELL_SIZE, 0.6 * POLE_RADIUS_TOP * CELL_SIZE, 2.5 * POLE_ARM_SECTION * CELL_SIZE, 8);
      const insMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.1 });
      const insulators = new THREE.InstancedMesh(insGeo, insMat, lines.length * 2);

      lines.forEach((line, i) => {
        const site = poleSites.get(line.id)!;
        const wx = site.x * CELL_SIZE;
        const wz = site.z * CELL_SIZE;
        const ground = groundAt(site.x, site.z);
        transform.makeTranslation(wx, ground + pylonHeight * 0.5, wz);
        poles.setMatrixAt(i, transform);

        const tx = tangentX.get(line.id) ?? (line.orientation === 'NS' ? 0 : 1);
        const tz = tangentZ.get(line.id) ?? (line.orientation === 'NS' ? 1 : 0);
        // Box local Z is the wide crossarm axis; rotate around Y so local X aligns with cable tangent (tx, tz)
        const yaw = Math.atan2(-tz, tx);
        rotMat.makeRotationY(yaw);
        transform.makeTranslation(wx, ground + wireY - POLE_ARM_SECTION * CELL_SIZE, wz).multiply(rotMat);
        arms.setMatrixAt(i, transform);

        const st = report.powerLineState.get(line.id) ?? 'unenergized';
        // Grid state colours only show in the power view; in the city the hardware is plain steel.
        const armHex = !powerHighlight
          ? timber ? 0x7a5638 : 0x8d9aa2
          : st === 'energized'
            ? 0xffd54f
            : st === 'overloaded'
              ? 0xff9800
              : 0x607d8b;
        arms.setColorAt(i, color.setHex(armHex));

        // Perpendicular unit vector in XZ for the twin insulator bells
        const tLen = Math.hypot(tx, tz) || 1;
        const perpX = (-tz / tLen) * wireOffset;
        const perpZ = (tx / tLen) * wireOffset;
        const insHex = !powerHighlight
          ? 0xb0bec5
          : st === 'energized' ? 0xffe082 : st === 'overloaded' ? 0xffab40 : 0x90a4ae;
        color.setHex(insHex);
        for (let side = 0; side < 2; side++) {
          const s = side === 0 ? -1 : 1;
          transform.makeTranslation(wx + s * perpX, ground + wireY, wz + s * perpZ);
          insulators.setMatrixAt(i * 2 + side, transform);
          insulators.setColorAt(i * 2 + side, color);
        }
      });

      poles.computeBoundingSphere();
      arms.computeBoundingSphere();
      insulators.computeBoundingSphere();
      this.powerLinesGroup.add(poles, arms, insulators);
    }

    // 2. Stretched Twin Catenary Overhead Cables (drooping gracefully across up to POWER_MAX_SPAN tiles)
    if (spans.length > 0) {
      const CATENARY_SEGS = 6;
      // A real conductor is a couple of centimetres across; the power view keeps them readable.
      const radius = (powerHighlight ? 0.006 : 0.0018) * CELL_SIZE;
      const chordGeo = new THREE.CylinderGeometry(radius, radius, 1, 6);
      const wireMat = new THREE.MeshBasicMaterial({
        transparent: powerHighlight,
        opacity: powerHighlight ? 0.96 : 1.0,
      });
      const totalChords = spans.length * 2 * CATENARY_SEGS;
      const wires = new THREE.InstancedMesh(chordGeo, wireMat, totalChords);

      const upAxis = new THREE.Vector3(0, 1, 0);
      const p0 = new THREE.Vector3();
      const p1 = new THREE.Vector3();
      const delta = new THREE.Vector3();
      const mid = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scaleVec = new THREE.Vector3();

      let wi = 0;
      for (const sp of spans) {
        const stA = conductorState(sp.fromId);
        const stB = conductorState(sp.toId);
        const state = (stA === 'overloaded' || stB === 'overloaded')
          ? 'overloaded'
          : (stA === 'energized' || stB === 'energized')
            ? 'energized'
            : 'unenergized';

        const hex = !powerHighlight
          ? 0x2f3e46
          : state === 'energized'
            ? 0xffeb3b
            : state === 'overloaded'
              ? 0xff7043
              : 0x78909c;
        color.setHex(hex);

        const ax = sp.ax * CELL_SIZE;
        const az = sp.az * CELL_SIZE;
        const bx = sp.bx * CELL_SIZE;
        const bz = sp.bz * CELL_SIZE;
        const dx = bx - ax;
        const dz = bz - az;
        const horizLen = Math.hypot(dx, dz) || 0.001;
        const perpX = (-dz / horizLen) * wireOffset;
        const perpZ = (dx / horizLen) * wireOffset;
        const sagMax = Math.min(0.2, 0.03 * Math.max(1, sp.distance)) * CELL_SIZE;
        const groundA = groundAt(sp.ax, sp.az);
        const groundB = groundAt(sp.bx, sp.bz);

        for (const side of [-1, 1]) {
          const ox = side * perpX;
          const oz = side * perpZ;
          for (let s = 0; s < CATENARY_SEGS; s++) {
            const t0 = s / CATENARY_SEGS;
            const t1 = (s + 1) / CATENARY_SEGS;
            const y0 = groundA + (groundB - groundA) * t0 + wireY - 4 * sagMax * t0 * (1 - t0);
            const y1 = groundA + (groundB - groundA) * t1 + wireY - 4 * sagMax * t1 * (1 - t1);

            p0.set(ax + dx * t0 + ox, y0, az + dz * t0 + oz);
            p1.set(ax + dx * t1 + ox, y1, az + dz * t1 + oz);
            delta.subVectors(p1, p0);
            const segLen = delta.length();
            mid.addVectors(p0, p1).multiplyScalar(0.5);
            quat.setFromUnitVectors(upAxis, delta.normalize());
            scaleVec.set(1, segLen * 1.02, 1);

            transform.compose(mid, quat, scaleVec);
            wires.setMatrixAt(wi, transform);
            wires.setColorAt(wi, color);
            wi++;
          }
        }
      }
      wires.count = wi;
      wires.computeBoundingSphere();
      this.powerLinesGroup.add(wires);
    }
  }

  // ── Dedicated Layer Overlays (Power / Water / Sewage) ──────

  private rebuildActiveLayer(state: CityState, report: UtilityGridReport, layer: Exclude<UtilityLayer, 'surface'>): void {
    const size = report.gridSize;
    const transform = new THREE.Matrix4();
    const color = new THREE.Color();

    // 1. Hydrology Water Source Tiles (in Water Layer)
    if (layer === 'water') {
      const sourceCells: Array<{ x: number; z: number; richness: number; openWater: boolean }> = [];
      for (let x = 0; x < size; x++) {
        for (let z = 0; z < size; z++) {
          const idx = x * size + z;
          if ((report.cellFlags[idx] & CELL_FLAG_WATER_SOURCE) !== 0) {
            sourceCells.push({
              x,
              z,
              richness: report.waterRichness[idx] / 100,
              openWater: state.grid[x]?.[z]?.terrain === 'water',
            });
          }
        }
      }
      if (sourceCells.length > 0) {
        const srcGeo = new THREE.PlaneGeometry(CELL_SIZE * 0.96, CELL_SIZE * 0.96).rotateX(-Math.PI / 2);
        const srcMat = new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
        const srcMesh = new THREE.InstancedMesh(srcGeo, srcMat, sourceCells.length);
        srcMesh.renderOrder = 5;
        sourceCells.forEach((c, i) => {
          transform.makeTranslation((c.x + 0.5) * CELL_SIZE, cellTop(c.x, c.z) + 0.022, (c.z + 0.5) * CELL_SIZE);
          srcMesh.setMatrixAt(i, transform);
          srcMesh.setColorAt(i, color.setHex(c.openWater ? 0x0277bd : c.richness >= 0.8 ? 0x00b0ff : 0x29b6f6));
        });
        srcMesh.computeBoundingSphere();
        this.layerGroup.add(srcMesh);
      }
    }

    // 2. Service Coverage Carpet
    const covMask = layer === 'power' ? CELL_FLAG_POWER : layer === 'water' ? CELL_FLAG_WATER : CELL_FLAG_SEWAGE;
    const covHex = layer === 'power' ? 0xffd54f : layer === 'water' ? 0x4fc3f7 : 0x26a69a;
    const coveredCells: Array<[number, number]> = [];
    for (let x = 0; x < size; x++) {
      for (let z = 0; z < size; z++) {
        if ((report.cellFlags[x * size + z] & covMask) !== 0) {
          coveredCells.push([x, z]);
        }
      }
    }
    // Every cell counts as served where electricity is optional, so there only the lit buildings are marked.
    if (coveredCells.length > 0 && !(layer === 'power' && state.eraRules?.optionalPower)) {
      const covGeo = new THREE.PlaneGeometry(CELL_SIZE * 0.98, CELL_SIZE * 0.98).rotateX(-Math.PI / 2);
      const covMat = new THREE.MeshBasicMaterial({
        color: covHex,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const covMesh = new THREE.InstancedMesh(covGeo, covMat, coveredCells.length);
      covMesh.renderOrder = 6;
      coveredCells.forEach(([x, z], i) => {
        transform.makeTranslation((x + 0.5) * CELL_SIZE, cellTop(x, z) + 0.028, (z + 0.5) * CELL_SIZE);
        covMesh.setMatrixAt(i, transform);
      });
      covMesh.computeBoundingSphere();
      this.layerGroup.add(covMesh);
    }

    // 3. Underground Water / Sewage Pipe Network Meshes
    if (layer === 'water' || layer === 'sewage') {
      this.buildPipeNetworkMesh(state, report, layer);
    }

    // 4. Per-Building Status Indicators (Green/Cyan/Gold = Served, Amber = Partial, Red = Unserved)
    const statusPads: Array<{ x: number; z: number; w: number; d: number; hex: number }> = [];
    for (const b of state.buildings) {
      const st = report.buildings.get(b.id);
      if (!st) continue;
      let hex: number | null = null;

      if (layer === 'power' && st.powerDemandMW > 0 && !b.type.startsWith('road_')) {
        hex = st.powerState === 'powered' ? 0x69f0ae
          : st.powerState === 'brownout' ? 0xffab40
          : 0xff5252;
      } else if (layer === 'water' && st.waterDemandM3 > 0) {
        hex = st.waterState === 'supplied' ? 0x40c4ff
          : st.waterState === 'low_pressure' ? 0xffab40
          : 0xff5252;
      } else if (layer === 'sewage' && st.sewageOutputM3 > 0) {
        hex = st.sewageState === 'drained' ? 0x64ffda
          : st.sewageState === 'backed_up' ? 0xff6e40
          : 0xff5252;
      }

      if (hex !== null) {
        const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
        statusPads.push({ x: b.position.x, z: b.position.z, w, d, hex });
      }
    }

    if (statusPads.length > 0) {
      const padGeo = new THREE.BoxGeometry(1, 0.06 * CELL_SIZE, 1);
      const padMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const pads = new THREE.InstancedMesh(padGeo, padMat, statusPads.length);
      pads.renderOrder = 8;
      statusPads.forEach((p, i) => {
        transform
          .makeScale(p.w * CELL_SIZE * 0.86, 1, p.d * CELL_SIZE * 0.86)
          .setPosition((p.x + p.w / 2) * CELL_SIZE, (getGround()?.padY(p) ?? 0) + 0.06 * CELL_SIZE, (p.z + p.d / 2) * CELL_SIZE);
        pads.setMatrixAt(i, transform);
        pads.setColorAt(i, color.setHex(p.hex));
      });
      pads.computeBoundingSphere();
      this.layerGroup.add(pads);
    }
  }

  private buildPipeNetworkMesh(
    state: CityState,
    report: UtilityGridReport,
    layer: 'water' | 'sewage',
  ): void {
    const size = report.gridSize;
    const isWater = layer === 'water';
    const isPipe = isWater ? isWaterConduit : (t: BuildingType) => t === BuildingType.UTILITY_SEWAGE_PIPE;
    const pipes = state.buildings.filter(b => isPipe(b.type));
    if (!pipes.length) return;

    const hasNetworkAt = new Uint8Array(size * size);
    const pipeAt = new Map<number, string>();
    const stationAt = new Map<number, PlacedBuilding>();

    for (const b of state.buildings) {
      const inLayer = isPipe(b.type)
        || (isWater ? isWaterFacilityBuilding(b.type) : isSewageFacilityBuilding(b.type));
      if (!inLayer) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          const cx = b.position.x + dx, cz = b.position.z + dz;
          if (cx >= 0 && cx < size && cz >= 0 && cz < size) {
            hasNetworkAt[cx * size + cz] = 1;
            if (isWater && b.type === BuildingType.WATER_PUMP_STATION && hasPumpingStation()) {
              stationAt.set(cx * size + cz, b);
            }
          }
        }
      }
      if (isPipe(b.type)) {
        pipeAt.set(b.position.x * size + b.position.z, b.id);
      }
    }

    const colorForPipe = (id: string): number => {
      if (isWater) {
        const st = report.waterPipeState.get(id) ?? 'dry';
        return st === 'pressurized' ? 0x00b0ff : st === 'low_pressure' ? 0xffa726 : 0x78909c;
      }
      const st = report.sewagePipeState.get(id) ?? 'disconnected';
      return st === 'draining' ? 0x26a69a : st === 'backed_up' ? 0xff7043 : 0x8d6e63;
    };

    const pipeY = PIPE_HEIGHT * CELL_SIZE;
    const radius = PIPE_RADIUS * CELL_SIZE;
    const transform = new THREE.Matrix4();
    const color = new THREE.Color();

    // Junction hubs on each pipe cell
    const hubGeo = new THREE.CylinderGeometry(radius * 1.28, radius * 1.28, radius * 1.6, 12);
    const hubMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2 });
    const hubs = new THREE.InstancedMesh(hubGeo, hubMat, pipes.length);
    hubs.renderOrder = 9;
    hubs.name = 'pipe-junctions';

    pipes.forEach((p, i) => {
      transform.makeTranslation((p.position.x + 0.5) * CELL_SIZE, groundAt(p.position.x + 0.5, p.position.z + 0.5) + pipeY, (p.position.z + 0.5) * CELL_SIZE);
      hubs.setMatrixAt(i, transform);
      hubs.setColorAt(i, color.setHex(colorForPipe(p.id)));
    });
    hubs.computeBoundingSphere();
    this.layerGroup.add(hubs);

    // Cylindrical pipe segments connecting adjacent pipe/facility cells (plus directional barrel for isolated single tiles)
    const segs: Array<{ mx: number; mz: number; ew: boolean; len: number; hex: number }> = [];
    const stationJoints = new Map<string, { x: number; z: number; hex: number }>();
    const addStationConnection = (p: PlacedBuilding, dx: number, dz: number, hex: number): boolean => {
      const station = stationAt.get((p.position.x + dx) * size + p.position.z + dz);
      if (!station) return false;
      const cx = station.position.x + 1, cz = station.position.z + 1;
      const points = pumpingStationConnection({ x: p.position.x + 0.5 - cx, z: p.position.z + 0.5 - cz });
      for (const point of points.slice(1)) {
        const x = (cx + point.x) * CELL_SIZE, z = (cz + point.z) * CELL_SIZE;
        stationJoints.set(`${x}:${z}`, { x, z, hex });
      }
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        segs.push({ mx: (cx + (a.x + b.x) / 2) * CELL_SIZE, mz: (cz + (a.z + b.z) / 2) * CELL_SIZE,
          ew: Math.abs(a.x - b.x) > 1e-6, len: Math.hypot(a.x - b.x, a.z - b.z) * CELL_SIZE, hex });
      }
      return true;
    };
    for (const p of pipes) {
      const { x, z } = p.position;
      const hex = colorForPipe(p.id);
      const hasE = x + 1 < size && Boolean(hasNetworkAt[(x + 1) * size + z]);
      const hasW = x - 1 >= 0 && Boolean(hasNetworkAt[(x - 1) * size + z]);
      const hasS = z + 1 < size && Boolean(hasNetworkAt[x * size + (z + 1)]);
      const hasN = z - 1 >= 0 && Boolean(hasNetworkAt[x * size + (z - 1)]);

      if (!hasE && !hasW && !hasS && !hasN) {
        // Standalone single pipe: orient barrel along its placed build direction
        segs.push({
          mx: (x + 0.5) * CELL_SIZE,
          mz: (z + 0.5) * CELL_SIZE,
          ew: p.orientation !== 'NS',
          len: CELL_SIZE * 0.88,
          hex,
        });
        continue;
      }

      if (hasE && !addStationConnection(p, 1, 0, hex)) {
        segs.push({ mx: (x + 1) * CELL_SIZE, mz: (z + 0.5) * CELL_SIZE, ew: true, len: CELL_SIZE, hex });
      }
      if (hasS && !addStationConnection(p, 0, 1, hex)) {
        segs.push({ mx: (x + 0.5) * CELL_SIZE, mz: (z + 1) * CELL_SIZE, ew: false, len: CELL_SIZE, hex });
      }
      if (hasW && !pipeAt.has((x - 1) * size + z) && !addStationConnection(p, -1, 0, hex)) {
        segs.push({ mx: x * CELL_SIZE, mz: (z + 0.5) * CELL_SIZE, ew: true, len: CELL_SIZE, hex });
      }
      if (hasN && !pipeAt.has(x * size + (z - 1)) && !addStationConnection(p, 0, -1, hex)) {
        segs.push({ mx: (x + 0.5) * CELL_SIZE, mz: z * CELL_SIZE, ew: false, len: CELL_SIZE, hex });
      }
    }

    if (stationJoints.size) {
      const elbows = new THREE.InstancedMesh(
        new THREE.SphereGeometry(radius, 12, 8),
        new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.15 }),
        stationJoints.size,
      );
      elbows.name = 'pipe-station-elbows';
      elbows.renderOrder = 9;
      [...stationJoints.values()].forEach((joint, i) => {
        transform.makeTranslation(joint.x, groundAt(joint.x / CELL_SIZE, joint.z / CELL_SIZE) + pipeY, joint.z);
        elbows.setMatrixAt(i, transform);
        elbows.setColorAt(i, color.setHex(joint.hex));
      });
      elbows.computeBoundingSphere();
      this.layerGroup.add(elbows);
    }

    if (segs.length > 0) {
      const cylGeo = new THREE.CylinderGeometry(radius, radius, 1, 12).rotateZ(Math.PI / 2);
      const cylMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.15 });
      const tubes = new THREE.InstancedMesh(cylGeo, cylMat, segs.length);
      tubes.renderOrder = 9;
      tubes.name = 'pipe-segments';
      const rotY = new THREE.Matrix4().makeRotationY(Math.PI / 2);
      const pitch = new THREE.Matrix4();
      const scaleMat = new THREE.Matrix4();

      segs.forEach((s, i) => {
        // On sloping ground a segment tilts to keep the same height above both its ends.
        // Local +x runs east, or (after the turn) north for north-south segments.
        const half = s.len / 2 / CELL_SIZE;
        const [ax, az, bx, bz] = s.ew
          ? [s.mx / CELL_SIZE - half, s.mz / CELL_SIZE, s.mx / CELL_SIZE + half, s.mz / CELL_SIZE]
          : [s.mx / CELL_SIZE, s.mz / CELL_SIZE + half, s.mx / CELL_SIZE, s.mz / CELL_SIZE - half];
        const ya = groundAt(ax, az);
        const yb = groundAt(bx, bz);
        transform.makeTranslation(s.mx, (ya + yb) / 2 + pipeY, s.mz);
        if (!s.ew) transform.multiply(rotY);
        transform.multiply(pitch.makeRotationZ(Math.atan2(yb - ya, s.len)));
        transform.multiply(scaleMat.makeScale(Math.hypot(s.len, yb - ya), 1, 1));
        tubes.setMatrixAt(i, transform);
        tubes.setColorAt(i, color.setHex(s.hex));
      });
      tubes.computeBoundingSphere();
      this.layerGroup.add(tubes);
    }
  }
}
