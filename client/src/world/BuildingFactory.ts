import { PIPE_HEIGHT, PIPE_RADIUS } from './PipeLayout.js';
import {
  POLE_ARM_LENGTH,
  POLE_ARM_SECTION,
  POLE_HEIGHT,
  POLE_RADIUS_BASE,
  POLE_RADIUS_TOP,
  POLE_WIRE_OFFSET,
  POLE_WIRE_Y,
  POWER_POLE_NODE,
} from './PowerPoles.js';
import * as THREE from 'three';
import {
  isRoundabout, getRoundaboutGeometry,
  BUILDING_DEFS, CELL_SIZE, BuildingType, ZoneDensity, getZoneColor, getZoneLevelDef, isRailTrack, isRoad, isCityWall, isUtilityConduit, isZone, getEffectiveSize,
  isStuntPiece, type RoadOrientation, type StuntType, type WaterfrontFacing, type ZoneType,
} from '@cityzen/shared';
import { createCityWallTile } from './CityWalls.js';
import { getWallKit, loadWallKit } from './WallKit.js';
import { createAqueductTile, createSideCanalTile, loadAqueductKit } from './Aqueduct.js';
import { CityBuildings } from './CityBuildings.js';
import { CITY_STYLES, type CityStyle } from './CityStyle.js';
import { createDirtRoadModel } from './DirtRoad.js';
import { loadBuildingModel } from './ImportedBuildings.js';
import { buildServiceModelMesh, hasServiceModel } from './ServiceModels.js';
import { getActiveDLCBuildingModel } from './DLCBuildingModels.js';
import { getActiveCulture } from '../cart/cultureRegistry.js';
import { MeshBuilder } from './MeshBuilder.js';
import { MIN_PARKING_SIDE, hasParkingStructure, layoutParkingLots, paintParkingLot } from './ParkingLayout.js';
import { planStuntRamp, stuntRampMesh } from './StuntRamps.js';
import { stuntPiecePreview } from './StuntTrack.js';

const VALID_BORDER = 0x4ade80;
const VALID_PAD = 0x22c55e;
const INVALID_BORDER = 0xf87171;
const INVALID_PAD = 0xef4444;

function addFootprintFrame(group: THREE.Group, w: number, d: number, valid: boolean): void {
  const padMat = new THREE.MeshBasicMaterial({
    color: valid ? VALID_PAD : INVALID_PAD,
    transparent: true,
    opacity: valid ? 0.18 : 0.34,
    depthWrite: false,
  });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.98, d * 0.98).rotateX(-Math.PI / 2), padMat);
  pad.position.y = 0.066;
  pad.renderOrder = 12;
  group.add(pad);

  const borderThickness = 0.055;
  const borderMat = new THREE.MeshBasicMaterial({
    color: valid ? VALID_BORDER : INVALID_BORDER,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const addBar = (bw: number, bd: number, x: number, z: number) => {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(bw, bd).rotateX(-Math.PI / 2), borderMat.clone());
    bar.position.set(x, 0.07, z);
    bar.renderOrder = 13;
    group.add(bar);
  };
  const hw = (w * 0.98) / 2;
  const hd = (d * 0.98) / 2;
  addBar(w * 0.98, borderThickness, 0, -hd + borderThickness / 2);
  addBar(w * 0.98, borderThickness, 0, hd - borderThickness / 2);
  addBar(borderThickness, d * 0.98 - borderThickness * 2, -hw + borderThickness / 2, 0);
  addBar(borderThickness, d * 0.98 - borderThickness * 2, hw - borderThickness / 2, 0);
  borderMat.dispose();
}

function buildParkPreview(style: CityStyle): THREE.Group {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  add(new THREE.BoxGeometry(1, 0.03, 1), style.lawn, 0, 0.015, 0);
  add(new THREE.BoxGeometry(0.88, 0.015, 0.1), style.walk, 0, 0.032, 0);
  add(new THREE.BoxGeometry(0.1, 0.015, 0.88), style.walk, 0, 0.032, 0);
  for (const [tx, tz] of [[-0.26, -0.26], [0.26, -0.24], [-0.24, 0.27], [0.27, 0.25]]) {
    add(new THREE.CylinderGeometry(0.024, 0.034, 0.22, 6), 0x6b4f35, tx, 0.14, tz);
    add(new THREE.IcosahedronGeometry(0.19, 1), style.leaves[0], tx, 0.36, tz);
  }
  group.scale.setScalar(CELL_SIZE);
  return group;
}

/** A lot on its own, drawn by the same layout as one in town, with a few stand-in cars. */
function buildParkingPreview(style: CityStyle, size = MIN_PARKING_SIDE): THREE.Group {
  const group = new THREE.Group();
  const cells = Array.from({ length: size * size }, (_, i): import('@cityzen/shared').PlacedBuilding => ({
    id: `preview-${i}`, type: BuildingType.PARKING, position: { x: i % size, z: Math.floor(i / size) }, placedBy: '', placedAt: 0,
  }));
  const [lot] = layoutParkingLots(cells, new Map());
  const surface = new MeshBuilder();
  surface.rect(0, 0, size, size, 0.03, style.asphalt);
  paintParkingLot(surface, lot, style);
  const ground = new THREE.Mesh(surface.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
  group.add(ground);
  const add = (w: number, h: number, l: number, color: number, x: number, y: number, z: number, turned: boolean) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(turned ? l : w, h, turned ? w : l), new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  const paints = [0x2f5f9e, 0xb8352f, 0xd8d8d4];
  lot.bays.filter((_, i) => i % 3 !== 1).forEach(({ x0, x1, z0, z1, out }, i) => {
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2, turned = out[0] !== 0;
    add(0.16, 0.06, 0.34, paints[i % paints.length], x, 0.07, z, turned);
    add(0.14, 0.05, 0.18, 0x20262c, x, 0.125, z, turned);
  });
  for (const child of group.children) { child.position.x -= size / 2; child.position.z -= size / 2; }
  group.scale.setScalar(CELL_SIZE);
  return group;
}

function buildRoundaboutPreview(style: CityStyle, type: BuildingType): THREE.Group {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  const { radius, islandRadius, lanes } = getRoundaboutGeometry(type);
  const dirt = type === BuildingType.ROAD_ROUNDABOUT_DIRT;
  add(new THREE.CylinderGeometry(radius, radius, 0.04, 48), dirt ? style.dirt : style.asphalt, 0, 0.02, 0);
  add(new THREE.CylinderGeometry(islandRadius, islandRadius, 0.07, 32), dirt ? style.dirt : style.walk, 0, 0.035, 0);
  add(new THREE.CylinderGeometry(islandRadius - 0.06, islandRadius - 0.06, 0.08, 32), style.lawn, 0, 0.04, 0);
  if (!dirt) {
    for (let lane = 1; lane < lanes; lane++) {
      const r = islandRadius + (radius * 0.95 - islandRadius) * lane / lanes;
      for (let dash = 0; dash < 32; dash++) {
        add(new THREE.RingGeometry(r, r + 0.025, 3, 1, dash * Math.PI / 16, Math.PI / 32).rotateX(-Math.PI / 2), style.paint, 0, 0.045, 0);
      }
    }
  }
  add(new THREE.CylinderGeometry(0.03, 0.045, 0.32, 6), 0x6b4f35, 0, 0.22, 0);
  add(new THREE.IcosahedronGeometry(0.28, 1), style.leaves[0], 0, 0.54, 0);
  group.scale.setScalar(CELL_SIZE);
  return group;
}

function buildRailTrackPreview(
  type: BuildingType,
  orientation?: RoadOrientation,
  electrifiedCrossing = false,
): THREE.Group {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.25 }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  const isElec = type === BuildingType.RAIL_ELECTRIFIED || electrifiedCrossing;
  const isCrossing = type === BuildingType.RAIL_CROSSING;

  if (isCrossing) {
    add(new THREE.BoxGeometry(0.96, 0.025, 0.96), 0x45494f, 0, 0.015, 0);
    add(new THREE.BoxGeometry(0.98, 0.028, 0.9), 0x585e66, 0, 0.022, 0);
    for (const track of [-0.2, 0.2]) {
      for (const rz of [-0.075, 0.075]) {
        add(new THREE.BoxGeometry(1.0, 0.02, 0.028), 0x9aa4ae, 0, 0.042, track + rz);
      }
      if (isElec) add(new THREE.BoxGeometry(1.0, 0.014, 0.014), 0x37474f, 0, 0.68, track);
    }
    for (const side of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.022, 0.026, 0.5, 8), 0x455a64, side * 0.46, 0.25, side * 0.47);
      add(new THREE.BoxGeometry(0.15, 0.04, 0.03), 0xd32f2f, side * 0.46, 0.36, side * 0.47);
    }
  } else {
    add(new THREE.BoxGeometry(1.0, 0.028, 0.86), isElec ? 0x7b7872 : 0x6f695f, 0, 0.018, 0);
    const tieColor = isElec ? 0xa2a7ad : 0x5d432c;
    for (const track of [-0.2, 0.2]) {
      for (const tx of [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42]) {
        add(new THREE.BoxGeometry(0.04, 0.016, 0.25), tieColor, tx, 0.034, track);
      }
      for (const rz of [-0.075, 0.075]) {
        add(new THREE.BoxGeometry(1.0, 0.02, 0.028), 0x9aa4ae, 0, 0.046, track + rz);
      }
      if (isElec) add(new THREE.BoxGeometry(1.0, 0.014, 0.014), 0x37474f, 0, 0.68, track);
    }
    if (isElec) {
      for (const side of [-1, 1]) add(new THREE.BoxGeometry(0.036, 0.78, 0.036), 0x78909c, 0, 0.39, side * 0.47);
      add(new THREE.BoxGeometry(0.026, 0.026, 0.98), 0x78909c, 0, 0.76, 0);
    }
  }

  if (orientation === 'NS') {
    group.rotation.y = Math.PI / 2;
  }
  group.scale.setScalar(CELL_SIZE);
  return group;
}

export type ConduitDirection = 'N' | 'S' | 'E' | 'W';

export interface ConduitConnections {
  n: boolean;
  s: boolean;
  e: boolean;
  w: boolean;
  flowDir?: ConduitDirection;
}

function defaultConduitConnections(orientation?: RoadOrientation): ConduitConnections {
  return orientation === 'NS'
    ? { n: true, s: true, e: false, w: false }
    : { n: false, s: false, e: true, w: true };
}

function buildCityWallPreview(orientation?: RoadOrientation, tower = false): THREE.Group {
  void loadWallKit();
  return createCityWallTile(getActiveCulture().rules?.cityWalls ?? 'stone', orientation === 'NS' ? ['N', 'S'] : ['E', 'W'], tower, getWallKit());
}

function buildConduitPreview(
  type: BuildingType,
  orientation?: RoadOrientation,
  connections?: ConduitConnections,
): THREE.Group {
  const conn = connections && (connections.n || connections.s || connections.e || connections.w)
    ? connections
    : defaultConduitConnections(orientation);

  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.28 }));
    mesh.position.set(x, y, z);
    group.add(mesh);
  };

  const hasEW = conn.e || conn.w;
  const hasNS = conn.n || conn.s;

  if (type === BuildingType.UTILITY_POWER_LINE) {
    // Slim distribution pole at real-metre scale (see PowerPoles); cables stretch dynamically between poles.
    // Grouped so placement can slide it onto the sidewalk when the tile is a road.
    const ns = (hasNS && !hasEW) || (!hasEW && !hasNS && orientation === 'NS');
    const pole = new THREE.Group();
    pole.name = POWER_POLE_NODE;
    const part = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.28 }));
      mesh.position.set(x, y, z);
      pole.add(mesh);
    };
    part(new THREE.CylinderGeometry(POLE_RADIUS_BASE * 2.2, POLE_RADIUS_BASE * 2.6, 0.02, 10), 0x607d8b, 0, 0.01, 0);
    part(new THREE.CylinderGeometry(POLE_RADIUS_TOP, POLE_RADIUS_BASE, POLE_HEIGHT, 8), 0x90a4ae, 0, POLE_HEIGHT / 2, 0);
    const armY = POLE_WIRE_Y - POLE_ARM_SECTION;
    part(ns
      ? new THREE.BoxGeometry(POLE_ARM_LENGTH, POLE_ARM_SECTION, POLE_ARM_SECTION)
      : new THREE.BoxGeometry(POLE_ARM_SECTION, POLE_ARM_SECTION, POLE_ARM_LENGTH), 0xb0bec5, 0, armY, 0);
    for (const s of [-POLE_WIRE_OFFSET, POLE_WIRE_OFFSET]) {
      const ins = new THREE.CylinderGeometry(0.4 * POLE_RADIUS_TOP, 0.6 * POLE_RADIUS_TOP, 2.5 * POLE_ARM_SECTION, 8);
      part(ins, 0xffd54f, ns ? s : 0, POLE_WIRE_Y, ns ? 0 : s);
    }
    group.add(pole);
  } else if (type === BuildingType.UTILITY_WATER_PIPE && getActiveCulture().rules?.aqueducts) {
    // Above-ground Roman stone aqueduct. Plain until the DLC's model arrives.
    void loadAqueductKit();
    group.add(createAqueductTile([
      ...(conn.n ? ['N' as const] : []), ...(conn.s ? ['S' as const] : []),
      ...(conn.e ? ['E' as const] : []), ...(conn.w ? ['W' as const] : []),
    ]));
  } else if (type === BuildingType.UTILITY_WATER_CANAL) {
    // Low ground-level Roman stone side canal.
    group.add(createSideCanalTile([
      ...(conn.n ? ['N' as const] : []), ...(conn.s ? ['S' as const] : []),
      ...(conn.e ? ['E' as const] : []), ...(conn.w ? ['W' as const] : []),
    ]));
  } else {
    const pipeColor = type === BuildingType.UTILITY_WATER_PIPE ? 0x29b6f6 : 0x26a69a;
    const collarColor = type === BuildingType.UTILITY_WATER_PIPE ? 0x0288d1 : 0x00796b;
    const arrowColor = type === BuildingType.UTILITY_WATER_PIPE ? 0xb3e5fc : 0xa7ffeb;
    const y = PIPE_HEIGHT;
    const r = PIPE_RADIUS;

    // Rounded central weld joint + vertical inspection hub so elbows & tees join cleanly
    add(new THREE.SphereGeometry(r * 1.18, 14, 10), collarColor, 0, y, 0);
    add(new THREE.CylinderGeometry(r * 1.28, r * 1.28, r * 1.6, 14), collarColor, 0, y + r * 0.18, 0);

    const addArm = (dir: ConduitDirection) => {
      const ns = dir === 'N' || dir === 'S';
      const sign = dir === 'S' || dir === 'E' ? 1 : -1;
      const armGeo = ns
        ? new THREE.CylinderGeometry(r, r, 0.5, 14).rotateX(Math.PI / 2)
        : new THREE.CylinderGeometry(r, r, 0.5, 14).rotateZ(Math.PI / 2);
      add(armGeo, pipeColor, ns ? 0 : sign * 0.25, y, ns ? sign * 0.25 : 0);

      const flangeGeo = ns
        ? new THREE.CylinderGeometry(r * 1.24, r * 1.24, r * 0.4, 12).rotateX(Math.PI / 2)
        : new THREE.CylinderGeometry(r * 1.24, r * 1.24, r * 0.4, 12).rotateZ(Math.PI / 2);
      add(flangeGeo, collarColor, ns ? 0 : sign * 0.43, y, ns ? sign * 0.43 : 0);
    };

    if (conn.n) addArm('N');
    if (conn.s) addArm('S');
    if (conn.e) addArm('E');
    if (conn.w) addArm('W');

    // Directional chevron cone on top of the pipe pointing along the active build direction
    if (conn.flowDir) {
      const d = conn.flowDir;
      const cone = new THREE.ConeGeometry(r * 0.77, r * 1.64, 10);
      if (d === 'E') cone.rotateZ(-Math.PI / 2);
      else if (d === 'W') cone.rotateZ(Math.PI / 2);
      else if (d === 'S') cone.rotateX(Math.PI / 2);
      else cone.rotateX(-Math.PI / 2);
      const offset = 0.2;
      add(
        cone,
        arrowColor,
        d === 'E' ? offset : d === 'W' ? -offset : 0,
        y + r * 1.22,
        d === 'S' ? offset : d === 'N' ? -offset : 0,
      );
    }
  }
  group.scale.setScalar(CELL_SIZE);
  return group;
}

/**
 * Turns a real 3D building group into a non-shadow-casting ghost preview:
 * a depth pre-pass prevents internal geometry from bleeding through translucent
 * walls, while keeping authentic materials (or red tint when placement is blocked).
 */
/** A stunt ramp centred on the origin with its foot at the `facing` edge: the south one, rising towards -z, by default. */
function buildStuntRampPreview(facing: WaterfrontFacing = 'S'): THREE.Group {
  const group = new THREE.Group();
  group.add(stuntRampMesh([planStuntRamp({ position: { x: -0.5, z: -0.5 } }, facing)]));
  return group;
}

/** A stunt-track piece centred on the origin, entered from its `facing` edge: from the south, heading north, by default. */
function buildStuntPiecePreview(type: StuntType, facing: WaterfrontFacing = 'S', level?: number): THREE.Group {
  const group = new THREE.Group();
  group.add(stuntPiecePreview(type, ({ S: 'N', N: 'S', E: 'W', W: 'E' } as const)[facing], level));
  return group;
}

function styleAsGhostPreview(model: THREE.Group, valid: boolean, w: number, d: number): THREE.Group {
  const meshes: THREE.Mesh[] = [];
  model.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = false;
      child.receiveShadow = false;
      meshes.push(child);
    }
  });

  const invalidTint = new THREE.Color(0xff5252);
  for (const mesh of meshes) {
    const parent = mesh.parent;
    if (parent) {
      const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
      let prepass: THREE.Mesh;
      if (mesh instanceof THREE.InstancedMesh) {
        const inst = new THREE.InstancedMesh(mesh.geometry, depthMat, mesh.count);
        inst.instanceMatrix.copy(mesh.instanceMatrix);
        prepass = inst;
      } else {
        prepass = new THREE.Mesh(mesh.geometry, depthMat);
      }
      prepass.position.copy(mesh.position);
      prepass.rotation.copy(mesh.rotation);
      prepass.scale.copy(mesh.scale);
      prepass.castShadow = false;
      prepass.receiveShadow = false;
      prepass.renderOrder = 10;
      if (mesh.userData.sharedGeometry) prepass.userData.sharedGeometry = true;
      parent.add(prepass);
    }

    // Clone materials before tinting so cached/shared prototypes (e.g. DLC GLBs) are never mutated.
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => m.clone());
    } else if (mesh.material) {
      mesh.material = mesh.material.clone();
    }
    mesh.userData.sharedMaterial = false;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of materials) {
      mat.transparent = true;
      mat.opacity = valid ? 0.86 : 0.72;
      mat.depthWrite = false;
      mat.depthFunc = THREE.LessEqualDepth;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (valid) {
          mat.emissive.setHex(0x1b5e20);
          mat.emissiveIntensity = 0.08;
        } else {
          mat.color.lerp(invalidTint, 0.65);
          mat.emissive.setHex(0xb71c1c);
          mat.emissiveIntensity = 0.45;
        }
      }
    }
    mesh.renderOrder = 11;
  }

  const wrapper = new THREE.Group();
  wrapper.add(model);
  addFootprintFrame(wrapper, w, d, valid);
  return wrapper;
}

export class BuildingFactory {
  // Catalogue icons for infrastructure buildings
  public static readonly INFRASTRUCTURE_TEXTURES: Partial<Record<BuildingType, string>> = {
    [BuildingType.ENERGY_WIND_TURBINE]: 'wind_turbine_facade.webp',
    [BuildingType.ENERGY_SOLAR_FARM]: 'solar_farm_facade.webp',
    [BuildingType.ENERGY_COAL_PLANT]: 'coal_plant_facade.webp',
    [BuildingType.ENERGY_NUCLEAR_PLANT]: 'nuclear_plant_facade.webp',
    [BuildingType.POLICE_STATION]: 'police_station_facade.webp',
    [BuildingType.POLICE_HQ]: 'police_hq_facade.webp',
    [BuildingType.POLICE_JAIL]: 'police_jail_facade.webp',
    [BuildingType.POLICE_ACADEMY]: 'police_academy_facade.webp',
    [BuildingType.HEALTH_CLINIC]: 'clinic_facade.webp',
    [BuildingType.HEALTH_HOSPITAL]: 'hospital_facade.webp',
    [BuildingType.HEALTH_RESEARCH_CENTER]: 'research_center_facade.webp',
    [BuildingType.FIRE_STATION]: 'fire_station_facade.webp',
    [BuildingType.FIRE_HQ]: 'fire_hq_roof.webp',
    [BuildingType.FIRE_HELICOPTER]: 'fire_helicopter_roof.webp',
    [BuildingType.FIRE_TRAINING]: 'fire_training_roof.webp',
    [BuildingType.WATER_TOWER]: 'water_tower_facade.webp',
    [BuildingType.WATER_PUMP_STATION]: 'water_pump_facade.webp',
    [BuildingType.WATER_TREATMENT]: 'water_treatment_facade.webp',
    [BuildingType.WATER_SEWAGE_PLANT]: 'sewage_plant_facade.webp',
    [BuildingType.EDU_ELEMENTARY]: 'elementary_facade.webp',
    [BuildingType.EDU_HIGH_SCHOOL]: 'high_school_facade.webp',
    [BuildingType.EDU_UNIVERSITY]: 'university_facade.webp',
    [BuildingType.EDU_LIBRARY]: 'library_facade.webp',
    [BuildingType.GOV_CITY_HALL]: 'city_hall_facade.webp',
    [BuildingType.GOV_COURTHOUSE]: 'courthouse_facade.webp',
    [BuildingType.GOV_PARLIAMENT]: 'parliament_facade.webp',
    [BuildingType.GOV_MONUMENT]: 'monument_facade.webp',
    [BuildingType.TOUR_LANDMARK]: 'landmark_facade.webp',
    [BuildingType.TOUR_REICHSTAG]: 'reichstag_facade.webp',
    [BuildingType.TOUR_MUSEUM]: 'museum_facade.webp',
    [BuildingType.TOUR_STADIUM]: 'stadium_facade.webp',
    [BuildingType.TOUR_AMUSEMENT]: 'amusement_park_facade.webp',
    [BuildingType.TRANS_BUS_DEPOT]: 'bus_depot_facade.webp',
    [BuildingType.TRANS_TRAIN_STATION]: 'train_station_facade.webp',
    [BuildingType.TRANS_SMALL_AIRPORT]: 'airport_facade.webp',
    [BuildingType.TRANS_AIRPORT]: 'airport_facade.webp',
    [BuildingType.TRANS_HARBOR]: 'harbor_facade.webp',
    [BuildingType.HEALTH_CEMETERY]: 'cemetery_facade.webp',
    [BuildingType.ART_GALLERY]: 'art_gallery_facade.webp',
    [BuildingType.ART_THEATER]: 'theater_facade.webp',
    [BuildingType.ART_CONCERT_HALL]: 'concert_hall_facade.webp',
    [BuildingType.ART_SCULPTURE_PARK]: 'sculpture_park_facade.webp',
    [BuildingType.WATERFRONT_DOCK]: 'dock_facade.webp',
    [BuildingType.WATERFRONT_MARINA]: 'marina_facade.webp',
    [BuildingType.WATERFRONT_FERRY]: 'ferry_terminal_facade.webp',
    [BuildingType.WATERFRONT_PORT]: 'cargo_port_facade.webp',
  };

  /**
   * Returns a path to an image file representing the building icon/preview.
   */
  public static getBuildingIcon(type: BuildingType): string | null {
    const base = import.meta.env?.BASE_URL ?? '/';

    if (this.INFRASTRUCTURE_TEXTURES[type]) {
      return `${base}textures/buildings/${this.INFRASTRUCTURE_TEXTURES[type]}`;
    }

    if (type === BuildingType.ENERGY_STEAM_DYNAMO) return `${base}toolbar/modern/steam-dynamo.webp`;
    if (type === BuildingType.ENERGY_DIESEL_GENERATOR) return `${base}toolbar/modern/diesel-generator.webp`;
    if (type === BuildingType.ZONE_RESIDENTIAL) return `${base}textures/buildings/residential_facade.webp`;
    if (type === BuildingType.ZONE_COMMERCIAL) return `${base}textures/buildings/commercial_facade.webp`;
    if (type === BuildingType.ZONE_INDUSTRIAL) return `${base}textures/buildings/industrial_facade.webp`;

    return null;
  }

  /** Opaque standalone geometry for the collection viewer, without placement overlays. */
  createGalleryModel(type: BuildingType, style: CityStyle = CITY_STYLES.classic): THREE.Group {
    if (type === BuildingType.PARK && !getActiveDLCBuildingModel(type)) return buildParkPreview(style);
    if (type === BuildingType.PARKING && !hasParkingStructure()) return buildParkingPreview(style);
    if (type === BuildingType.STUNT_RAMP) return buildStuntRampPreview();
    if (isStuntPiece(type)) return buildStuntPiecePreview(type);
    if (isRoundabout(type)) return buildRoundaboutPreview(style, type);
    if (isRailTrack(type)) return buildRailTrackPreview(type);
    if (isUtilityConduit(type)) return buildConduitPreview(type);
    if (isCityWall(type)) return buildCityWallPreview(undefined, true);
    if (type === BuildingType.ROAD_DIRT) return createDirtRoadModel();
    if (isRoad(type)) {
      const preview = this.createPreview(type, true, style);
      // The final five children are the placement pad and its four borders.
      for (const child of preview.children.slice(-5)) {
        preview.remove(child);
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          (child.material as THREE.Material).dispose();
        }
      }
      preview.traverse(child => {
        if (child instanceof THREE.Mesh) {
          const material = child.material as THREE.Material;
          material.opacity = 1; material.transparent = false; material.depthWrite = true;
        }
      });
      return preview;
    }
    return hasServiceModel(type)
      ? buildServiceModelMesh(type, style)
      : CityBuildings.createServiceModelMesh(type, style, undefined, 'S', true);
  }

  createPreview(
    type: BuildingType,
    valid: boolean,
    style: CityStyle = CITY_STYLES.classic,
    orientation?: RoadOrientation,
    facing?: WaterfrontFacing,
    conduitConnections?: ConduitConnections,
    crossingRailOrientation?: RoadOrientation,
    zoneInfo?: { density?: ZoneDensity; developmentLevel?: number; color?: string },
    flipped = false,
    /** Stunt pieces only: the level the piece starts at where it is being put, once it joins a track. */
    stuntLevel?: number,
  ): THREE.Group {
    const def = BUILDING_DEFS[type];
    const { w: effW, d: effD } = getEffectiveSize(type, orientation);
    const w = effW * CELL_SIZE;
    const d = effD * CELL_SIZE;

    if (isZone(type)) {
      const group = new THREE.Group();
      const zoneColor = zoneInfo?.color ?? getZoneColor(type as ZoneType, zoneInfo?.density);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.9, 0.08, d * 0.9),
        new THREE.MeshLambertMaterial({
          color: valid ? new THREE.Color(zoneColor).getHex() : INVALID_PAD,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        }),
      );
      mesh.position.y = 0.05;
      group.add(mesh);
      const devLevel = zoneInfo?.developmentLevel ?? 0;
      if (devLevel > 0) {
        const baseH = getZoneLevelDef(type as ZoneType, zoneInfo?.density, devLevel).height;
        const massH = Math.max(0.45, Math.min(2.6, baseH * 0.34)) * CELL_SIZE;
        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(w * 0.68, massH, d * 0.68),
          new THREE.MeshLambertMaterial({
            color: valid ? new THREE.Color(zoneColor).lerp(new THREE.Color(0xffffff), 0.35).getHex() : INVALID_PAD,
            transparent: true,
            opacity: valid ? 0.62 : 0.48,
            depthWrite: false,
          }),
        );
        tower.position.y = 0.09 + massH / 2;
        tower.renderOrder = 11;
        group.add(tower);
      }
      addFootprintFrame(group, w, d, valid);
      return group;
    }

    if (isRoundabout(type)) {
      return styleAsGhostPreview(buildRoundaboutPreview(style, type), valid, w, d);
    }

    if (isRoad(type)) {
      const group = new THREE.Group();
      const dirt = type === BuildingType.ROAD_DIRT;
      const roadColor = valid ? (dirt ? style.dirt : style.asphalt) : INVALID_PAD;
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.96, 0.04, d * 0.96),
        new THREE.MeshLambertMaterial({ color: roadColor, transparent: true, opacity: 0.72, depthWrite: false }),
      );
      slab.position.y = 0.045;
      slab.renderOrder = 11;
      group.add(slab);
      if (valid && crossingRailOrientation) {
        const railEW = crossingRailOrientation === 'EW';
        const span = (railEW ? effW : effD) * CELL_SIZE;
        const deck = new THREE.Mesh(
          new THREE.BoxGeometry(railEW ? span * 0.98 : 0.48 * CELL_SIZE, 0.03, railEW ? 0.48 * CELL_SIZE : span * 0.98),
          new THREE.MeshLambertMaterial({ color: dirt ? 0x6d5843 : 0x585e66, transparent: true, opacity: 0.85, depthWrite: false }),
        );
        deck.position.y = 0.054;
        deck.renderOrder = 12;
        group.add(deck);
      }
      addFootprintFrame(group, w, d, valid);
      return group;
    }

    if (isRailTrack(type)) {
      const previewType = crossingRailOrientation ? BuildingType.RAIL_CROSSING : type;
      return styleAsGhostPreview(
        buildRailTrackPreview(previewType, crossingRailOrientation ?? orientation, type === BuildingType.RAIL_ELECTRIFIED),
        valid,
        w,
        d,
      );
    }

    if (isUtilityConduit(type)) {
      return styleAsGhostPreview(buildConduitPreview(type, orientation, conduitConnections), valid, w, d);
    }

    if (isCityWall(type)) {
      return styleAsGhostPreview(buildCityWallPreview(orientation), valid, w, d);
    }

    if (type === BuildingType.PARK && !getActiveDLCBuildingModel(type)) {
      return styleAsGhostPreview(buildParkPreview(style), valid, w, d);
    }

    if (type === BuildingType.PARKING && !hasParkingStructure()) {
      return styleAsGhostPreview(buildParkingPreview(style, 1), valid, w, d);
    }

    // A kicker on its own is the plain ramp; one ending a track is a piece of it, at its height.
    if (type === BuildingType.STUNT_RAMP && stuntLevel === undefined) {
      return styleAsGhostPreview(buildStuntRampPreview(facing), valid, w, d);
    }

    if (isStuntPiece(type)) {
      return styleAsGhostPreview(buildStuntPiecePreview(type, facing, stuntLevel), valid, w, d);
    }

    // Until its model arrives, a building's preview is the frame of its lot.
    void loadBuildingModel(type);
    const model = hasServiceModel(type)
      ? buildServiceModelMesh(type, style, orientation, facing, undefined, 0, flipped)
      : CityBuildings.createServiceModelMesh(type, style, orientation);

    return styleAsGhostPreview(model, valid, w, d);
  }

  /** A red column round a power pole, marking it for removal without the tile under it. */
  createPowerPoleBulldozePreview(): THREE.Group {
    const group = new THREE.Group();
    const radius = Math.max(POLE_WIRE_OFFSET * 0.9, 0.06) * CELL_SIZE;
    const height = (POLE_HEIGHT + 0.03) * CELL_SIZE;
    const material = new THREE.MeshLambertMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 16), material);
    mesh.position.y = height / 2;
    mesh.renderOrder = 22;
    group.add(mesh);
    return group;
  }

  createBulldozePreview(type: BuildingType, orientation?: RoadOrientation): THREE.Group {
    const def = BUILDING_DEFS[type];
    const group = new THREE.Group();

    const { w: effW, d: effD } = getEffectiveSize(type, orientation);
    const w = effW * CELL_SIZE;
    const d = effD * CELL_SIZE;
    const flat = isZone(type) || isRoad(type) || isRailTrack(type) || isUtilityConduit(type)
      || type === BuildingType.PARK || type === BuildingType.PARKING;
    const h = flat ? 0.18 : 0.55 + (def.height || 1) * 0.24;

    const geometry = new THREE.BoxGeometry(w * 0.92, h, d * 0.92);
    const material = new THREE.MeshLambertMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = h / 2 + 0.02;
    mesh.renderOrder = 22;
    group.add(mesh);
    addFootprintFrame(group, w, d, false);

    return group;
  }

  createGhostPreview(
    type: BuildingType,
    orientation?: RoadOrientation,
    style: CityStyle = CITY_STYLES.classic,
    valid = true,
    conduitConnections?: ConduitConnections,
    crossingRailOrientation?: RoadOrientation,
  ): THREE.Group {
    if (isUtilityConduit(type)) {
      const { w: effW, d: effD } = getEffectiveSize(type, orientation);
      return styleAsGhostPreview(
        buildConduitPreview(type, orientation, conduitConnections),
        valid,
        effW * CELL_SIZE,
        effD * CELL_SIZE,
      );
    }

    if (isRailTrack(type)) {
      const { w: effW, d: effD } = getEffectiveSize(type, orientation);
      const previewType = crossingRailOrientation ? BuildingType.RAIL_CROSSING : type;
      return styleAsGhostPreview(
        buildRailTrackPreview(previewType, crossingRailOrientation ?? orientation, type === BuildingType.RAIL_ELECTRIFIED),
        valid,
        effW * CELL_SIZE,
        effD * CELL_SIZE,
      );
    }

    if (isCityWall(type)) {
      return styleAsGhostPreview(buildCityWallPreview(orientation), valid, CELL_SIZE, CELL_SIZE);
    }

    const group = new THREE.Group();

    const { w: effW, d: effD } = getEffectiveSize(type, orientation);
    const w = effW * CELL_SIZE;
    const d = effD * CELL_SIZE;
    const dirt = type === BuildingType.ROAD_DIRT;

    const geometry = new THREE.BoxGeometry(w * 0.96, 0.045, d * 0.96);
    const material = new THREE.MeshLambertMaterial({
      color: valid ? (dirt ? style.dirt : style.asphalt) : INVALID_PAD,
      transparent: true,
      opacity: valid ? 0.65 : 0.5,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = 0.046;
    mesh.renderOrder = 11;
    group.add(mesh);

    if (valid && crossingRailOrientation) {
      const railEW = crossingRailOrientation === 'EW';
      const span = (railEW ? effW : effD) * CELL_SIZE;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(railEW ? span * 0.98 : 0.48 * CELL_SIZE, 0.03, railEW ? 0.48 * CELL_SIZE : span * 0.98),
        new THREE.MeshLambertMaterial({ color: dirt ? 0x6d5843 : 0x585e66, transparent: true, opacity: 0.88, depthWrite: false }),
      );
      deck.position.y = 0.056;
      deck.renderOrder = 12;
      group.add(deck);
      addFootprintFrame(group, w, d, true);
    }

    return group;
  }
}
