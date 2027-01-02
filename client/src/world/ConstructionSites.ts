import { resolveTownCulture as resolveTownCultureSafe } from '../cart/cultureRegistry.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  CELL_SIZE, DEFAULT_GRID_SIZE, REGION_RADIUS, buildingFootprint, isRoad, isRailTrack,
  eraConstructionLook, resolveCultureScaffolding,
  type Footprint, type PlacedBuilding, type ResolvedScaffoldingConfig,
} from '@cityzen/shared';
import { groundAt, groundPitch } from './ground.js';
import { isTransportType } from './transportView.js';
import { CAR_SCALE, UNITS_PER_METRE } from './CarScale.js';
import { ROLLERS, ROLLER_METRES, loadStreetModel, streetModel } from './StreetModels.js';
import { cloneScaffoldingProp, loadScaffoldingProp } from './ScaffoldingProp.js';
import type { Obstacle } from './explore/ObstacleMap.js';

interface Site {
  building: PlacedBuilding;
  rect: Footprint;
  start: number;
  end: number;
  /** Waiting for one of the town's building crews: nothing stands here yet. */
  queued: boolean;
  dx: number;
  dz: number;
  height: number;
  standing: number;
  base: number;
  prop: THREE.Group;
  frame: THREE.Group;
  floors: THREE.Mesh[];
  /** Marks out the plot while it waits for a building crew, in place of the scaffold. */
  stakes?: THREE.Mesh;
}

interface SiteBounds {
  rect: Footprint;
  height: number;
  base: number;
  standing?: number;
}

const cube = new THREE.BoxGeometry();
const drum = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2);
const poleCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
const steel = new THREE.MeshStandardMaterial({ color: 0x616b6b });
const timber = new THREE.MeshStandardMaterial({ color: 0xb0885f });
const yellow = new THREE.MeshStandardMaterial({ color: 0xe4a824 });
const glass = new THREE.MeshStandardMaterial({ color: 0x335364 });
const poleWood = new THREE.MeshStandardMaterial({ color: 0x8a6239 });
const darkWood = new THREE.MeshStandardMaterial({ color: 0x5a3d24 });
const plank = new THREE.MeshStandardMaterial({ color: 0xc09a6a });
const stone = new THREE.MeshStandardMaterial({ color: 0xb8b0a0 });

type EraSiteStyle = ReturnType<typeof eraConstructionLook>['site'];

const materialCache = new Map<string, THREE.MeshStandardMaterial>();
function cachedMat(
  color: number,
  opts: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number; opacity?: number; doubleSide?: boolean } = {},
): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.roughness ?? 0.85}|${opts.metalness ?? 0.05}|${opts.emissive ?? -1}|${opts.emissiveIntensity ?? 0}|${opts.opacity ?? 1}|${opts.doubleSide ? 1 : 0}`;
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.85,
      metalness: opts.metalness ?? 0.05,
      ...(opts.emissive !== undefined ? { emissive: opts.emissive, emissiveIntensity: opts.emissiveIntensity ?? 1.0 } : {}),
      ...(opts.opacity !== undefined && opts.opacity < 1 ? { transparent: true, opacity: opts.opacity, depthWrite: false } : {}),
      ...(opts.doubleSide ? { side: THREE.DoubleSide } : {}),
    });
    materialCache.set(key, m);
  }
  return m;
}

interface SiteMaterials {
  pole: THREE.MeshStandardMaterial;
  deck: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  accentField: THREE.MeshStandardMaterial;
  perimeter: THREE.MeshStandardMaterial;
  crane: THREE.MeshStandardMaterial;
  rope: THREE.MeshStandardMaterial;
}

function materialsFor(spec: ResolvedScaffoldingConfig): SiteMaterials {
  const metallic = spec.method === 'tubular-steel' || spec.method === 'riveted-steel' || spec.method === 'holo-grid' || spec.method === 'reef-dome';
  return {
    pole: cachedMat(spec.colors.pole, { roughness: metallic ? 0.45 : 0.88, metalness: metallic ? 0.55 : 0.05 }),
    deck: cachedMat(spec.colors.deck, {
      roughness: spec.emissive ? 0.35 : 0.9,
      metalness: spec.emissive ? 0.25 : 0.04,
      ...(spec.emissive ? { emissive: spec.colors.deck, emissiveIntensity: 0.45, opacity: 0.72 } : {}),
    }),
    accent: cachedMat(spec.colors.accent, {
      roughness: spec.emissive ? 0.25 : 0.85,
      metalness: spec.emissive ? 0.2 : 0.05,
      ...(spec.emissive ? { emissive: spec.colors.accent, emissiveIntensity: 1.1 } : {}),
      doubleSide: true,
    }),
    accentField: cachedMat(spec.colors.accent, {
      roughness: 0.25,
      metalness: 0.1,
      ...(spec.emissive ? { emissive: spec.colors.accent, emissiveIntensity: 0.9 } : {}),
      opacity: spec.emissive ? 0.24 : 0.82,
      doubleSide: true,
    }),
    perimeter: cachedMat(spec.colors.perimeter, {
      roughness: spec.emissive ? 0.3 : 0.88,
      metalness: spec.emissive ? 0.2 : 0.05,
      ...(spec.emissive && spec.perimeter === 'laser-fence' ? { emissive: spec.colors.perimeter, emissiveIntensity: 1.1 } : {}),
    }),
    crane: cachedMat(spec.colors.crane, {
      roughness: metallic ? 0.45 : 0.85,
      metalness: metallic ? 0.45 : 0.08,
      ...(spec.emissive ? { emissive: spec.colors.crane, emissiveIntensity: 0.8 } : {}),
    }),
    rope: cachedMat(0xb59a62, { roughness: 0.95, metalness: 0 }),
  };
}

// Compact, single-operator machines, fitted to the pickup and pedestrian scale.
const WORK_VEHICLE_SCALE = CAR_SCALE * .8;

function part(group: THREE.Group, material: THREE.Material, x: number, y: number, z: number,
  w: number, h: number, d: number, geometry: THREE.BufferGeometry = cube): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function roller(style: EraSiteStyle = 'modern'): THREE.Group {
  if (PRE_MOTOR_SITES.includes(style)) return stoneRoller();
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  for (const x of [-0.17, 0.17]) part(group, steel, x, 0.09, 0, 0.09, 0.09, 0.31, drum);
  part(group, yellow, 0, 0.19, 0, 0.43, 0.10, 0.26);
  part(group, glass, -0.09, 0.30, 0, 0.15, 0.16, 0.21);
  part(group, yellow, -0.09, 0.39, 0, 0.21, 0.03, 0.27);
  return group;
}

/** One of the imported rollers, always the same at a place; the plain one works until it has loaded. */
function modernRoller(x: number, z: number): THREE.Group {
  const id = ROLLERS[THREE.MathUtils.euclideanModulo(x * 7 + z * 13, ROLLERS.length)];
  const group = new THREE.Group();
  const show = () => {
    const { geometry, material } = streetModel(id)!;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = id;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.scale.setScalar(ROLLER_METRES * UNITS_PER_METRE);
    group.clear();
    group.add(mesh);
  };
  if (streetModel(id)) show();
  else {
    group.add(roller());
    loadStreetModel(id).then(show, error => console.warn(`Road roller ${id} unavailable; keeping the plain one.`, error));
  }
  return group;
}

/** Rail-mounted work car with a stack of sleepers and a front lifting gantry. */
function trackLayer(style: EraSiteStyle = 'modern'): THREE.Group {
  if (PRE_MOTOR_SITES.includes(style)) return timberTrackWagon();
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  for (const x of [-0.24, 0.24]) for (const z of [-0.12, 0.12]) {
    part(group, steel, x, 0.07, z, 0.07, 0.07, 0.05, drum);
  }
  part(group, yellow, 0, 0.15, 0, 0.75, 0.10, 0.32);
  part(group, glass, -0.24, 0.26, 0, 0.17, 0.18, 0.25);
  part(group, yellow, -0.24, 0.36, 0, 0.21, 0.035, 0.29);
  for (let i = 0; i < 3; i++) part(group, timber, 0.02, 0.22 + i * 0.045, 0, 0.18, 0.035, 0.34);
  for (const z of [-0.13, 0.13]) part(group, yellow, 0.25, 0.32, z, 0.04, 0.29, 0.04);
  part(group, yellow, 0.35, 0.47, 0, 0.28, 0.04, 0.30);
  part(group, steel, 0.45, 0.35, 0, 0.018, 0.23, 0.018);
  part(group, timber, 0.45, 0.23, 0, 0.07, 0.045, 0.36);
  return group;
}

const PRE_MOTOR_SITES: readonly EraSiteStyle[] = ['timber', 'edo', 'bamboo', 'frontier'];

/** Pre-motor road work: a stone roller drum in a wooden frame, drawn by animals or pulled by hand. */
function stoneRoller(): THREE.Group {
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  part(group, stone, 0, 0.12, 0, 0.12, 0.12, 0.42, drum);
  for (const z of [-0.24, 0.24]) part(group, poleWood, 0, 0.14, z, 0.36, 0.05, 0.04);
  part(group, poleWood, -0.2, 0.14, 0, 0.04, 0.05, 0.52);
  part(group, poleWood, 0.34, 0.1, 0, 0.34, 0.03, 0.04);
  return group;
}

/** Pre-motor rail work: a wooden flat wagon stacked with sleepers. */
function timberTrackWagon(): THREE.Group {
  const group = new THREE.Group();
  group.scale.setScalar(WORK_VEHICLE_SCALE);
  for (const x of [-0.22, 0.22]) for (const z of [-0.13, 0.13]) part(group, darkWood, x, 0.06, z, 0.06, 0.06, 0.04, drum);
  part(group, poleWood, 0, 0.14, 0, 0.72, 0.06, 0.34);
  for (let i = 0; i < 3; i++) part(group, plank, 0, 0.2 + i * 0.045, 0, 0.5, 0.04, 0.3);
  return group;
}

/* -------------------------------------------------------------------------- */
/*  Ground-level perimeter builders                                           */
/* -------------------------------------------------------------------------- */

function buildPerimeter(
  prop: THREE.Group, w: number, d: number, spec: ResolvedScaffoldingConfig, mats: SiteMaterials,
): void {
  switch (spec.perimeter) {
    case 'hoarding': {
      // Continuous wooden hoarding fence around the front, back, and sides.
      const h = 0.16;
      for (const z of [-d / 2, d / 2]) {
        part(prop, mats.perimeter, 0, h / 2, z, w, h, 0.022);
        part(prop, mats.pole, 0, h + 0.01, z, w + 0.02, 0.02, 0.03);
      }
      for (const x of [-w / 2, w / 2]) {
        part(prop, mats.perimeter, x, h / 2, 0, 0.022, h, d);
        for (const z of [-d / 2, 0, d / 2]) part(prop, mats.pole, x, h / 2 + 0.015, z, 0.035, h + 0.03, 0.035);
      }
      break;
    }
    case 'wattle': {
      // Woven wattle hurdles: upright stakes + 3 horizontal rails on front/back & sides.
      const h = 0.12;
      for (const z of [-d / 2, d / 2]) {
        const count = Math.max(3, Math.round(w / 0.22));
        for (let i = 0; i <= count; i++) {
          const x = -w / 2 + (w * i) / count;
          part(prop, mats.pole, x, h / 2, z, 0.018, h + 0.02, 0.018, poleCyl);
        }
        for (const y of [0.03, 0.065, 0.10]) part(prop, mats.perimeter, 0, y, z, w, 0.016, 0.016);
      }
      for (const x of [-w / 2, w / 2]) {
        for (const y of [0.03, 0.075]) part(prop, mats.perimeter, x, y, 0, 0.016, 0.016, d);
      }
      break;
    }
    case 'stone-blocks': {
      // Stacked dressed stone / mudbrick blocks and timber skids along the work frontage.
      for (const z of [-d / 2 - 0.02, d / 2 + 0.02]) {
        part(prop, mats.perimeter, -w * 0.26, 0.045, z, w * 0.24, 0.09, 0.08);
        part(prop, mats.perimeter, w * 0.22, 0.04, z, w * 0.2, 0.08, 0.075);
        part(prop, mats.perimeter, -w * 0.24, 0.12, z, w * 0.14, 0.06, 0.065);
      }
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(prop, mats.pole, x, 0.05, z, 0.04, 0.10, 0.04);
      }
      break;
    }
    case 'sandbags': {
      // Double-course staggered sandbag berms on corners and frontage.
      const bagW = Math.min(0.16, w * 0.22);
      for (const z of [-d / 2, d / 2]) {
        const n = Math.max(3, Math.floor(w / (bagW * 1.1)));
        for (let i = 0; i < n; i++) {
          const x = -w / 2 + bagW * 0.6 + (w - bagW * 1.2) * (n > 1 ? i / (n - 1) : 0.5);
          part(prop, mats.perimeter, x, 0.032, z, bagW, 0.064, 0.075);
          if (i % 2 === 0) part(prop, mats.perimeter, x, 0.088, z, bagW * 0.9, 0.052, 0.065);
        }
      }
      for (const x of [-w / 2, w / 2]) part(prop, mats.pole, x, 0.06, 0, 0.025, 0.12, d * 0.7);
      break;
    }
    case 'cloth-drape': {
      // Perimeter poles with draped cloth/reed screening panels.
      const h = 0.15;
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(prop, mats.pole, x, h / 2 + 0.02, z, 0.024, h + 0.04, 0.024, poleCyl);
      }
      for (const z of [-d / 2, d / 2]) {
        part(prop, mats.perimeter, 0, h * 0.52, z, w * 0.94, h * 0.82, 0.012);
        part(prop, mats.accent, 0, h * 0.92, z, w, 0.022, 0.016);
      }
      for (const x of [-w / 2, w / 2]) {
        part(prop, mats.perimeter, x, h * 0.52, 0, 0.012, h * 0.82, d * 0.94);
      }
      break;
    }
    case 'laser-fence': {
      // Dark corner emitter bollards + glowing horizontal laser barrier beams.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(prop, mats.pole, x, 0.075, z, 0.04, 0.15, 0.04);
        part(prop, mats.perimeter, x, 0.155, z, 0.028, 0.02, 0.028);
      }
      for (const y of [0.06, 0.12]) {
        for (const z of [-d / 2, d / 2]) part(prop, mats.perimeter, 0, y, z, w, 0.01, 0.01);
        for (const x of [-w / 2, w / 2]) part(prop, mats.perimeter, x, y, 0, 0.01, 0.01, d);
      }
      break;
    }
    case 'buoy-ring': {
      // Titanium perimeter bulkhead rails + glowing buoyant corner beacons.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(prop, mats.pole, x, 0.07, z, 0.04, 0.14, 0.04, poleCyl);
        part(prop, mats.perimeter, x, 0.16, z, 0.048, 0.048, 0.048, poleCyl);
      }
      for (const z of [-d / 2, d / 2]) part(prop, mats.pole, 0, 0.07, z, w, 0.022, 0.022);
      for (const x of [-w / 2, w / 2]) part(prop, mats.pole, x, 0.07, 0, 0.022, 0.022, d);
      break;
    }
    case 'barriers':
    default: {
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(prop, mats.perimeter, x, 0.075, z, 0.045, 0.15, 0.045);
      }
      for (const z of [-d / 2, d / 2]) {
        for (const x of [-w * 0.34, w * 0.34]) part(prop, mats.perimeter, x, 0.09, z, w * 0.32, 0.075, 0.022);
      }
      break;
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Hoist / crane / assembly rig builders                                     */
/* -------------------------------------------------------------------------- */

function buildHoist(
  prop: THREE.Group, w: number, d: number, rise: number, standing: number,
  spec: ResolvedScaffoldingConfig, mats: SiteMaterials,
): void {
  // Optional DLC custom GLB prop/crane takes precedence when configured.
  if (spec.propModelUrl) {
    const holder = new THREE.Group();
    holder.position.set(w / 2 + 0.1, 0, d / 2 - 0.05);
    prop.add(holder);
    const mount = (mesh: THREE.Group) => {
      mesh.scale.setScalar(spec.propScale);
      holder.clear();
      holder.add(mesh);
    };
    const ready = cloneScaffoldingProp(spec.cultureId);
    if (ready) {
      mount(ready);
      return;
    }
    loadScaffoldingProp(spec.cultureId).then(loaded => {
      if (loaded) mount(loaded);
    });
  }

  const totalH = standing + rise;
  switch (spec.hoist) {
    case 'none':
      return;
    case 'sledge-ramp': {
      // Timber sledge carrying a stone block at the ramp foot, with hauling ropes.
      const sx = w / 2 + 0.14, sz = 0;
      for (const dz of [-0.045, 0.045]) part(prop, mats.crane, sx, 0.014, sz + dz, 0.22, 0.02, 0.022);
      part(prop, mats.deck, sx, 0.03, sz, 0.18, 0.016, 0.12);
      part(prop, mats.perimeter, sx, 0.085, sz, 0.12, 0.09, 0.09);
      for (const dz of [-0.03, 0.03]) part(prop, mats.rope, sx + 0.14, 0.04, sz + dz, 0.14, 0.008, 0.008);
      return;
    }
    case 'treadwheel': {
      const x = w / 2 + 0.12, z = d / 2 - 0.05;
      const h = Math.max(0.5, totalH * 0.92);
      part(prop, mats.crane, x, h / 2, z, 0.035, h, 0.035);
      const jib = part(prop, mats.pole, x - 0.16, h - 0.05, z, 0.36, 0.025, 0.025);
      jib.rotation.z = 0.35;
      part(prop, mats.rope, x - 0.32, h - 0.2, z, 0.008, 0.22, 0.008);
      part(prop, mats.perimeter, x - 0.32, h - 0.32, z, 0.075, 0.06, 0.06);
      const wheel = part(prop, mats.pole, x + 0.02, 0.2, z + 0.07, 0.19, 0.19, 0.05, drum);
      wheel.rotation.y = Math.PI / 2;
      return;
    }
    case 'sheerlegs': {
      // Twin-pole A-frame timber sheerlegs with guy rope and hanging tackle.
      const x = w / 2 + 0.1, z = 0;
      const h = Math.max(0.45, totalH * 0.88);
      const spread = Math.min(0.24, d * 0.32);
      const legLen = Math.hypot(h, spread);
      const tilt = Math.atan2(spread, h);
      for (const s of [-1, 1]) {
        const leg = part(prop, mats.crane, x, h / 2, z + (s * spread) / 2, 0.026, legLen, 0.026, poleCyl);
        leg.rotation.x = -s * tilt;
      }
      const guy = part(prop, mats.rope, x + 0.16, h * 0.52, z, 0.008, Math.hypot(h, 0.32), 0.008);
      guy.rotation.z = Math.atan2(0.32, h);
      part(prop, mats.rope, x - 0.06, h * 0.65, z, 0.009, h * 0.55, 0.009);
      part(prop, mats.perimeter, x - 0.06, h * 0.36, z, 0.07, 0.055, 0.055);
      return;
    }
    case 'gin-pole': {
      // Guyed timber gin pole / frontier derrick with cross-arm & pulley.
      const x = w / 2 + 0.1, z = d / 2 - 0.04;
      const h = Math.max(0.52, totalH + 0.12);
      part(prop, mats.crane, x, h / 2, z, 0.032, h, 0.032, poleCyl);
      const arm = part(prop, mats.pole, x - 0.14, h - 0.06, z, 0.32, 0.024, 0.024);
      arm.rotation.z = 0.22;
      const strut = part(prop, mats.pole, x - 0.07, h - 0.15, z, 0.18, 0.018, 0.018);
      strut.rotation.z = 0.72;
      part(prop, mats.rope, x - 0.27, h - 0.18, z, 0.008, 0.22, 0.008);
      return;
    }
    case 'stiffleg-derrick': {
      // Riveted steel stiff-leg derrick crane with twin backstays and angled boom.
      const x = w / 2 + 0.08, z = d / 2 - 0.06;
      const h = Math.max(0.62, totalH + 0.18);
      part(prop, mats.crane, x, h / 2, z, 0.045, h, 0.045);
      // Stiff-leg backstays
      const stay1 = part(prop, mats.crane, x + 0.12, h * 0.5, z, 0.022, Math.hypot(h, 0.24), 0.022);
      stay1.rotation.z = Math.atan2(0.24, h);
      const stay2 = part(prop, mats.crane, x, h * 0.5, z + 0.12, 0.022, Math.hypot(h, 0.24), 0.022);
      stay2.rotation.x = -Math.atan2(0.24, h);
      const boomLen = Math.max(0.45, Math.min(0.85, w * 0.75));
      const boom = part(prop, mats.accent, x - boomLen * 0.42, h - 0.04, z, boomLen, 0.032, 0.032);
      boom.rotation.z = 0.36;
      part(prop, mats.rope, x - boomLen * 0.8, h - 0.16, z, 0.009, 0.32, 0.009);
      return;
    }
    case 'tower-crane': {
      // Modern slewing tower crane beside taller sites (or compact jib on low sites).
      const x = w / 2 + 0.1, z = d / 2 - 0.05;
      const h = Math.max(0.65, totalH + 0.24);
      const jibLen = Math.max(0.55, Math.min(1.1, w * 0.92));
      part(prop, mats.crane, x, h / 2, z, 0.055, h, 0.055);
      part(prop, mats.crane, x - jibLen * 0.32, h, z, jibLen, 0.042, 0.045);
      part(prop, mats.pole, x + 0.16, h - 0.02, z, 0.11, 0.065, 0.07); // counterweight
      part(prop, glass, x - 0.04, h - 0.06, z + 0.04, 0.065, 0.065, 0.055); // operator cab
      part(prop, mats.pole, x - jibLen * 0.65, h - 0.18, z, 0.009, 0.32, 0.009);
      return;
    }
    case 'drone-gantry': {
      // Hovering cyberpunk welder drones with downward glowing plasma beams.
      const h = Math.max(0.55, totalH + 0.22);
      for (const side of [-1, 1]) {
        const dx = side * (w * 0.32), dz = -side * (d * 0.22);
        part(prop, mats.pole, dx, h, dz, 0.14, 0.04, 0.14, poleCyl);
        part(prop, mats.crane, dx, h + 0.022, dz, 0.17, 0.014, 0.17, poleCyl);
        part(prop, mats.accentField, dx, h * 0.55, dz, 0.018, h * 0.85, 0.018, poleCyl);
      }
      return;
    }
    case 'rov-arm': {
      // Tethered underwater buoyancy pod + articulated ROV manipulator crane arm.
      const x = w / 2 + 0.14, z = d / 2 - 0.04;
      const h = Math.max(0.45, totalH * 0.82);
      part(prop, mats.pole, x, h / 2, z, 0.014, h, 0.014, poleCyl); // tether
      part(prop, mats.crane, x, h, z, 0.16, 0.085, 0.11); // buoyancy hull
      part(prop, mats.accent, x - 0.075, h, z, 0.025, 0.045, 0.06); // work floodlight
      const arm = part(prop, mats.pole, x - 0.16, h - 0.08, z, 0.24, 0.024, 0.024);
      arm.rotation.z = 0.45;
      return;
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Era-specific structural scaffolding builders                              */
/* -------------------------------------------------------------------------- */

const stakeWood = new THREE.MeshLambertMaterial({ color: 0xc79a5b });
const stakeGeometries = new Map<string, THREE.BufferGeometry>();

/** A stake at each corner of a plot with a line strung between them. Plots of a size share one geometry. */
function plotStakes({ w, d }: Footprint): THREE.Mesh {
  const key = `${w},${d}`;
  let geometry = stakeGeometries.get(key);
  if (!geometry) {
    const x = w * 0.44, z = d * 0.44;
    const box = (sx: number, sy: number, sz: number, px: number, py: number, pz: number) =>
      new THREE.BoxGeometry(sx, sy, sz).translate(px, py, pz);
    geometry = mergeGeometries([
      ...[-x, x].flatMap(px => [-z, z].map(pz => box(0.025, 0.12, 0.025, px, 0.06, pz))),
      ...[-z, z].map(pz => box(x * 2, 0.008, 0.008, 0, 0.095, pz)),
      ...[-x, x].map(px => box(0.008, 0.008, z * 2, px, 0.095, 0)),
    ]);
    stakeGeometries.set(key, geometry);
  }
  const mesh = new THREE.Mesh(geometry, stakeWood);
  mesh.name = 'plot-stakes';
  return mesh;
}

function scaffold(site: Site, spec: ResolvedScaffoldingConfig): void {
  const mats = materialsFor(spec);
  const { prop, frame, rect, height, standing, floors } = site;
  const w = rect.w * 0.92, d = rect.d * 0.92;
  const rise = Math.max(0.18, height - standing);
  frame.position.y = standing;
  prop.add(frame);

  prop.userData.scaffoldingCulture = spec.cultureId;
  prop.userData.scaffoldingMethod = spec.method;
  prop.userData.scaffoldingHoist = spec.hoist;
  prop.userData.scaffoldingPerimeter = spec.perimeter;

  const levels = Math.max(1, Math.min(12, Math.ceil(rise / 0.38)));

  buildPerimeter(prop, w, d, spec, mats);

  switch (spec.method) {
    case 'mudbrick-ramp': {
      // Sloped earthen/mudbrick construction ramp climbing along the +x side,
      // with embedded timber traction sleepers and palm-log shoring on the opposite corners.
      const rampW = Math.min(0.28, w * 0.35);
      const rampLen = Math.hypot(d * 0.94, rise * 0.85);
      const rampPitch = Math.atan2(rise * 0.85, d * 0.94);
      const rx = w / 2 + rampW * 0.28;
      // Stepped mudbrick ramp core
      const steps = Math.max(3, levels * 2);
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const sh = Math.max(0.06, rise * 0.88 * t);
        const sz = -d * 0.46 + d * 0.92 * t;
        part(frame, mats.deck, rx, sh / 2, sz, rampW, sh, (d * 0.94) / steps);
      }
      // Timber traction beams along the ramp top surface
      for (let i = 1; i <= steps; i++) {
        const t = i / (steps + 1);
        const ry = rise * 0.88 * t + 0.014;
        const rz = -d * 0.46 + d * 0.92 * t;
        part(frame, mats.pole, rx, ry, rz, rampW * 1.05, 0.018, 0.025);
      }
      // Retaining rail along outer edge of ramp
      const rail = part(frame, mats.pole, rx + rampW * 0.48, rise * 0.45, 0, 0.022, 0.028, rampLen);
      rail.rotation.x = -rampPitch;
      // Corner palm-log shoring posts & rising masonry course decks
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.032, rise, 0.032, poleCyl);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.032, standing, 0.032, poleCyl);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        for (const z of [-d / 2, d / 2]) part(frame, mats.accent, 0, y, z, w, 0.024, 0.045);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.04, d * 0.84));
      }
      break;
    }

    case 'ashlar-putlog': {
      // Classical & Ancient Near East stone masonry scaffolding:
      // heavy square timber standards, protruding putlog ledges, plank walkways, and wooden ladders.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.032, rise, 0.032);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.032, standing, 0.032);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.deck, 0, y, z, w + 0.08, 0.03, 0.085);
          // Protruding putlog ends
          for (const px of [-w * 0.3, 0, w * 0.3]) part(frame, mats.pole, px, y - 0.024, z, 0.026, 0.024, 0.14);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.028, 0.028, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.036, d * 0.84));
      }
      // Timber ladder leaning up the front face
      const lx = -w * 0.28, lz = d / 2 + 0.05;
      for (const dx of [-0.032, 0.032]) part(frame, mats.pole, lx + dx, rise / 2, lz, 0.014, rise, 0.014);
      const rungs = Math.max(3, Math.floor(rise / 0.11));
      for (let r = 1; r <= rungs; r++) part(frame, mats.deck, lx, (rise * r) / (rungs + 1), lz, 0.072, 0.012, 0.014);
      break;
    }

    case 'wattle-timber': {
      // Medieval & Ethiopian round-pole timber scaffolding with lashed putlogs & diagonal braces.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.03, rise + 0.06, 0.03, poleCyl);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.03, standing, 0.03, poleCyl);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const step = rise / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.deck, 0, y, z, w + 0.06, 0.028, 0.08);
          const brace = part(frame, mats.pole, 0, y - step / 2, z, Math.hypot(w, step), 0.02, 0.02);
          brace.rotation.z = Math.atan2(step, w) * (n % 2 ? 1 : -1);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.026, 0.026, d + 0.05);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.034, d * 0.84));
      }
      break;
    }

    case 'log-cribbing': {
      // Viking / Norse hewn log cribbing & timber bents with angled gable rafters on top.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.042, rise, 0.042, poleCyl);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.042, standing, 0.042, poleCyl);
      }
      const courses = Math.max(2, Math.min(10, Math.ceil(rise / 0.22)));
      for (let c = 1; c <= courses; c++) {
        const y = (rise * c) / courses;
        for (const z of [-d / 2, d / 2]) part(frame, mats.pole, 0, y, z, w + 0.1, 0.034, 0.036);
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y - 0.016, 0, 0.036, 0.034, d + 0.1);
      }
      // Rising gable A-frame roof rafters on top of the frame
      const roofH = Math.min(0.28, w * 0.32);
      const rafterLen = Math.hypot(w * 0.52, roofH);
      const rafterAngle = Math.atan2(roofH, w * 0.52);
      for (const z of [-d / 2, 0, d / 2]) {
        for (const s of [-1, 1]) {
          const r = part(frame, mats.deck, (s * w) / 4, rise + roofH / 2, z, rafterLen, 0.024, 0.024);
          r.rotation.z = -s * rafterAngle;
        }
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.036, d * 0.84));
      }
      break;
    }

    case 'edo-ashiba': {
      // Edo Japan dark-timber lashed ashiba pole scaffold with draped cloth/noren screens.
      const baysX = Math.max(2, Math.round(w / 0.45));
      for (let i = 0; i <= baysX; i++) {
        const x = -w / 2 + (w * i) / baysX;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.pole, x, rise / 2, z, 0.024, rise + 0.05, 0.024, poleCyl);
          if (standing && (i === 0 || i === baysX)) part(prop, mats.pole, x, standing / 2, z, 0.024, standing, 0.024, poleCyl);
        }
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const step = rise / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.deck, 0, y, z, w + 0.04, 0.024, 0.07);
          // Draped indigo/accent cloth dust screens hanging down half a tier
          part(frame, mats.accentField, 0, y - step * 0.36, z + (z > 0 ? 0.025 : -0.025), w * 0.92, step * 0.56, 0.01);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.022, 0.022, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.03, d * 0.84));
      }
      break;
    }

    case 'bamboo-lattice': {
      // Dense multi-bay lashed bamboo grid (Ming China, Ancient India, Polynesia).
      const colsX = Math.max(3, Math.min(7, Math.round(w / 0.28) + 1));
      const colsZ = Math.max(3, Math.min(7, Math.round(d / 0.28) + 1));
      for (let i = 0; i < colsX; i++) {
        const x = -w / 2 + (w * i) / (colsX - 1);
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.pole, x, rise / 2, z, 0.018, rise + 0.06, 0.018, poleCyl);
          if (standing && (i === 0 || i === colsX - 1)) part(prop, mats.pole, x, standing / 2, z, 0.018, standing, 0.018, poleCyl);
        }
      }
      for (let j = 1; j < colsZ - 1; j++) {
        const z = -d / 2 + (d * j) / (colsZ - 1);
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, rise / 2, z, 0.018, rise + 0.04, 0.018, poleCyl);
      }
      const ledgers = Math.max(2, Math.min(14, Math.ceil(rise / 0.24)));
      for (let n = 1; n <= ledgers; n++) {
        const y = (rise * n) / ledgers;
        for (const z of [-d / 2, d / 2]) part(frame, mats.pole, 0, y, z, w + 0.06, 0.016, 0.016);
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.016, 0.016, d + 0.06);
      }
      // Diagonal bamboo lashing poles across front & back
      for (const z of [-d / 2, d / 2]) {
        const diagLen = Math.hypot(w, rise);
        const angle = Math.atan2(rise, w);
        for (const s of [-1, 1]) {
          const b = part(frame, mats.accent, 0, rise / 2, z + (z > 0 ? 0.012 : -0.012), diagLen, 0.014, 0.014);
          b.rotation.z = s * angle;
        }
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        for (const z of [-d / 2, d / 2]) part(frame, mats.deck, 0, y, z, w, 0.02, 0.065);
        floors.push(part(frame, mats.deck, 0, y - 0.032, 0, w * 0.84, 0.028, d * 0.84));
      }
      break;
    }

    case 'arch-centering': {
      // Islamic Golden Age timber scaffolding with segmented wooden arch centering formwork.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.028, rise, 0.028, poleCyl);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.028, standing, 0.028, poleCyl);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const step = rise / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.deck, 0, y, z, w, 0.026, 0.074);
          // Pointed wooden arch centering ribs inside each bay
          const ribLen = Math.hypot(w * 0.48, step * 0.72);
          const ribAngle = Math.atan2(step * 0.72, w * 0.48);
          for (const s of [-1, 1]) {
            const rib = part(frame, mats.pole, (s * w) / 4, y - step * 0.36, z, ribLen, 0.02, 0.024);
            rib.rotation.z = -s * ribAngle;
          }
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.024, 0.024, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.034, d * 0.84));
      }
      // Woven sun-shade canopy bar across the top
      part(frame, mats.accentField, 0, rise + 0.04, 0, w * 0.9, 0.014, d * 0.9);
      break;
    }

    case 'rammed-earth': {
      // Tibetan Plateau tamped-earth formwork shutters clamped around the rising walls + prayer-flag trim.
      const clampCount = Math.max(3, Math.round(w / 0.32));
      for (let i = 0; i <= clampCount; i++) {
        const x = -w / 2 + (w * i) / clampCount;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.pole, x, rise / 2, z, 0.024, rise + 0.05, 0.024);
          if (standing && (i === 0 || i === clampCount)) part(prop, mats.pole, x, standing / 2, z, 0.024, standing, 0.024);
        }
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const shutterH = Math.min(0.14, (rise / levels) * 0.45);
        for (const z of [-d / 2, d / 2]) part(frame, mats.deck, 0, y - shutterH / 2, z, w, shutterH, 0.03);
        for (const x of [-w / 2, w / 2]) part(frame, mats.deck, x, y - shutterH / 2, 0, 0.03, shutterH, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.036, d * 0.84));
      }
      // Top crimson/accent cloth banner strip around the frame
      for (const z of [-d / 2, d / 2]) part(frame, mats.accent, 0, rise + 0.02, z, w, 0.035, 0.012);
      break;
    }

    case 'balloon-frame': {
      // Wild West Frontier dimensional lumber balloon framing: closely spaced wall studs + plates + plank walkways.
      const studsX = Math.max(4, Math.min(9, Math.round(w / 0.22) + 1));
      const studsZ = Math.max(4, Math.min(9, Math.round(d / 0.22) + 1));
      for (let i = 0; i < studsX; i++) {
        const x = -w / 2 + (w * i) / (studsX - 1);
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.pole, x, rise / 2, z, 0.02, rise, 0.028);
          if (standing && (i === 0 || i === studsX - 1)) part(prop, mats.pole, x, standing / 2, z, 0.026, standing, 0.026);
        }
      }
      for (let j = 1; j < studsZ - 1; j++) {
        const z = -d / 2 + (d * j) / (studsZ - 1);
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, rise / 2, z, 0.028, rise, 0.02);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const step = rise / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.deck, 0, y, z, w + 0.04, 0.028, 0.075);
          const brace = part(frame, mats.accent, 0, y - step / 2, z, Math.hypot(w * 0.5, step), 0.018, 0.018);
          brace.rotation.z = Math.atan2(step, w * 0.5) * (n % 2 ? 1 : -1);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.03, 0.028, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.032, d * 0.84));
      }
      break;
    }

    case 'riveted-steel': {
      // 1920s Art Deco rising riveted steel I-beam skeleton with deep floor girders & timber decking.
      const cols = Math.max(2, Math.min(4, Math.round(w / 0.55) + 1));
      for (let i = 0; i < cols; i++) {
        const x = -w / 2 + (w * i) / (cols - 1);
        for (const z of [-d / 2, d / 2]) {
          // H-column profile
          part(frame, mats.pole, x, rise / 2, z, 0.042, rise, 0.024);
          part(frame, mats.pole, x, rise / 2, z, 0.024, rise, 0.042);
          if (standing && (i === 0 || i === cols - 1)) part(prop, mats.pole, x, standing / 2, z, 0.04, standing, 0.04);
        }
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const step = rise / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.pole, 0, y, z, w, 0.055, 0.036); // deep steel girder
          const brace = part(frame, mats.accent, 0, y - step / 2, z, Math.hypot(w, step), 0.016, 0.016);
          brace.rotation.z = Math.atan2(step, w) * (n % 2 ? 1 : -1);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.036, 0.055, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.86, 0.03, d * 0.86));
      }
      break;
    }

    case 'concrete-shuttering': {
      // Interwar / Early Israel / WW2 concrete formwork shuttering panels + tubular/timber props.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.028, rise, 0.028);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.028, standing, 0.028);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        const step = rise / levels;
        const panelH = Math.min(0.16, step * 0.48);
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.accent, 0, y - panelH * 0.5, z, w * 0.96, panelH, 0.025);
          const brace = part(frame, mats.pole, 0, y - step / 2, z, Math.hypot(w, step), 0.016, 0.016);
          brace.rotation.z = Math.atan2(step, w) * (n % 2 ? 1 : -1);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.accent, x, y - panelH * 0.5, 0, 0.025, panelH, d * 0.96);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.038, d * 0.84));
      }
      break;
    }

    case 'holo-grid': {
      // Cyberpunk 2099 dark carbon-alloy corner pylons + glowing translucent holographic field walls & scan-lines.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.038, rise, 0.038);
        part(frame, mats.accent, x, rise + 0.02, z, 0.046, 0.032, 0.046);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.038, standing, 0.038);
      }
      // Translucent holographic containment walls
      for (const z of [-d / 2, d / 2]) part(frame, mats.accentField, 0, rise / 2, z, w, rise, 0.01);
      for (const x of [-w / 2, w / 2]) part(frame, mats.accentField, x, rise / 2, 0, 0.01, rise, d);
      // Glowing horizontal laser scan-lines & floating energy floor planes
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        for (const z of [-d / 2, d / 2]) part(frame, mats.accent, 0, y, z, w, 0.014, 0.014);
        for (const x of [-w / 2, w / 2]) part(frame, mats.accent, x, y, 0, 0.014, 0.014, d);
        floors.push(part(frame, mats.deck, 0, y - 0.03, 0, w * 0.86, 0.022, d * 0.86));
      }
      break;
    }

    case 'reef-dome': {
      // Abyssal Reef pressurized habitat ribs + translucent aqua pressure panels + bulkhead deck rings.
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.034, rise, 0.034, poleCyl);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.034, standing, 0.034, poleCyl);
      }
      // Translucent pressurized side membranes
      for (const z of [-d / 2, d / 2]) part(frame, mats.accentField, 0, rise / 2, z, w * 0.94, rise * 0.94, 0.012);
      for (const x of [-w / 2, w / 2]) part(frame, mats.accentField, x, rise / 2, 0, 0.012, rise * 0.94, d * 0.94);
      // Angled dome cap ribs across the top
      const capH = Math.min(0.24, Math.min(w, d) * 0.28);
      const ribLenX = Math.hypot(w * 0.5, capH);
      const ribAngX = Math.atan2(capH, w * 0.5);
      for (const z of [-d / 2, 0, d / 2]) {
        for (const s of [-1, 1]) {
          const rib = part(frame, mats.pole, (s * w) / 4, rise + capH / 2, z, ribLenX, 0.024, 0.024);
          rib.rotation.z = -s * ribAngX;
        }
      }
      part(frame, mats.accent, 0, rise + capH, 0, 0.08, 0.03, 0.08, poleCyl); // pressure crown beacon
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        for (const z of [-d / 2, d / 2]) part(frame, mats.pole, 0, y, z, w, 0.028, 0.034);
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.034, 0.028, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.032, d * 0.84));
      }
      break;
    }

    case 'tubular-steel':
    default: {
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
        part(frame, mats.pole, x, rise / 2, z, 0.025, rise, 0.025, poleCyl);
        if (standing) part(prop, mats.pole, x, standing / 2, z, 0.025, standing, 0.025, poleCyl);
      }
      for (let n = 1; n <= levels; n++) {
        const y = (rise * n) / levels;
        for (const z of [-d / 2, d / 2]) {
          part(frame, mats.accent, 0, y, z, w, 0.027, 0.076);
          const step = rise / levels;
          const brace = part(frame, mats.pole, 0, y - step / 2, z, Math.hypot(w, step), 0.018, 0.018);
          brace.rotation.z = Math.atan2(step, w) * (n % 2 ? 1 : -1);
        }
        for (const x of [-w / 2, w / 2]) part(frame, mats.pole, x, y, 0, 0.025, 0.025, d);
        floors.push(part(frame, mats.deck, 0, y - 0.035, 0, w * 0.84, 0.034, d * 0.84));
      }
      break;
    }
  }

  buildHoist(prop, w, d, rise, standing, spec, mats);
}

type Layer = 'surface' | 'rail' | 'bridge';

const SIZE = DEFAULT_GRID_SIZE;
const SPAN = REGION_RADIUS * 2 + 1;
const LAYER_VALUES = 2 * SIZE * SIZE * 4;

/**
 * The work going on in every town of the region: one texture layer per town, by
 * its tile. Towns draw with the same materials (street props, imported models),
 * so a material is patched once and finds the mask of whichever town it is
 * drawing from the position. Tiles repeat every SPAN, which no region exceeds.
 */
const works = {
  origin: { value: new THREE.Vector3() },
  mask: { value: null as THREE.DataArrayTexture | null },
  owners: new Map<number, ConstructionSites>(),
  patches: new Map<THREE.Material, { users: Set<ConstructionSites>; restore: () => void }>(),
};

function writeLayer(layer: number, pixels: Float32Array | null): void {
  const mask = works.mask.value ??= new THREE.DataArrayTexture(
    new Float32Array(LAYER_VALUES * SPAN * SPAN), SIZE, SIZE * 2, SPAN * SPAN);
  mask.format = THREE.RGBAFormat;
  mask.type = THREE.FloatType;
  const data = mask.image.data as Float32Array;
  if (pixels) data.set(pixels, layer * LAYER_VALUES);
  else data.fill(0, layer * LAYER_VALUES, (layer + 1) * LAYER_VALUES);
  mask.addLayerUpdate(layer);
  mask.needsUpdate = true;
}

function patch(mat: THREE.Material, layer: Layer): Set<ConstructionSites> {
  const users = new Set<ConstructionSites>();
  const compile = mat.onBeforeCompile;
  const cacheKey = mat.customProgramCacheKey;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '-construction-' + layer;
  mat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.workOrigin = works.origin;
    shader.uniforms.workMask = works.mask;
    shader.vertexShader = 'uniform vec3 workOrigin; varying vec3 workPosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 workVertex = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        workVertex = instanceMatrix * workVertex;
      #endif
      workPosition = (modelMatrix * workVertex).xyz - workOrigin;
    `);
    shader.fragmentShader = 'uniform sampler2DArray workMask; varying vec3 workPosition;\n' +
      shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
        #include <clipping_planes_fragment>
        vec2 workTile = floor(workPosition.xz / ${SIZE}.);
        vec2 workAt = workPosition.xz - workTile * ${SIZE}.;
        ivec2 workSlot = ivec2(mod(workTile, ${SPAN}.));
        ivec3 workCell = ivec3(min(ivec2(workAt), ivec2(${SIZE - 1})), workSlot.y * ${SPAN} + workSlot.x);
        vec4 work = texelFetch(workMask, workCell, 0);
        ${layer === 'surface' ? '' : `
        vec4 rail = texelFetch(workMask, workCell + ivec3(0, ${SIZE}, 0), 0);
        if (rail.a == 1. && dot(rail.xy, workAt) > rail.z) discard;`}
        ${layer === 'rail' ? '' : 'if (work.a == 1. && dot(work.xy, workAt) > work.z) discard;'}
        if (work.a == 2. && workPosition.y > work.z) discard;
      `);
  };
  mat.needsUpdate = true;
  const restore = () => {
    mat.onBeforeCompile = compile;
    mat.customProgramCacheKey = cacheKey;
    mat.removeEventListener('dispose', restore);
    mat.needsUpdate = true;
    works.patches.delete(mat);
  };
  mat.addEventListener('dispose', restore);
  works.patches.set(mat, { users, restore });
  return users;
}

/** A tile mask clips the existing batched meshes without rebuilding the city as work advances. */
export class ConstructionSites {
  readonly group = new THREE.Group();
  /** Show only work on roads, railways and transport buildings. */
  transportOnly = false;
  private sites = new Map<string, Site>();
  private rev = 0;
  /** The town's construction-site style, from its culture. */
  private siteStyle: EraSiteStyle = 'modern';
  private scaffoldingSpec: ResolvedScaffoldingConfig = resolveCultureScaffolding(null);
  private siteCulture: string | null = null;
  private scaffoldingKey = '';

  /** Dress this town's sites for its culture: per-DLC scaffolding method, hoist, perimeter & colors. */
  setCulture(cultureId: string | null | undefined): void {
    const id = cultureId ?? null;
    const culture = resolveTownCultureSafe(id);
    const style = eraConstructionLook(culture).site;
    const spec = resolveCultureScaffolding(culture);
    const key = `${spec.cultureId}|${spec.method}|${spec.hoist}|${spec.perimeter}|${spec.colors.pole}|${spec.colors.deck}|${spec.colors.accent}|${spec.colors.perimeter}|${spec.colors.crane}|${spec.emissive}|${spec.propModelUrl ?? ''}`;
    if (id === this.siteCulture && style === this.siteStyle && key === this.scaffoldingKey) return;
    this.siteCulture = id;
    this.siteStyle = style;
    this.scaffoldingSpec = spec;
    this.scaffoldingKey = key;
    // Rebuild the props in the new style on the next sync.
    for (const site of this.sites.values()) this.group.remove(site.prop);
    this.sites.clear();
    this.rev++;
  }

  /** Increments whenever active construction sites change, for obstacle-map invalidation. */
  get revision(): number {
    return this.rev;
  }

  /** Solid perimeter obstacles for active building construction sites (scaffolding & barriers). */
  getObstacles(): Obstacle[] {
    const out: Obstacle[] = [];
    for (const site of this.sites.values()) {
      if (site.queued || isRoad(site.building.type) || isRailTrack(site.building.type)) continue;
      const { rect, height, base } = site;
      const w = rect.w * 0.92, d = rect.d * 0.92;
      const cx = rect.x + rect.w / 2, cz = rect.z + rect.d / 2;
      out.push({
        x0: cx - w / 2, z0: cz - d / 2, x1: cx + w / 2, z1: cz + d / 2,
        base: base / CELL_SIZE, top: Math.max(0.22, height),
      });
    }
    return out;
  }
  private pixels?: Float32Array;
  /** Where this town's work is in the shared mask; -1 while it has none. */
  private slot = -1;
  private depth = {
    surface: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
    rail: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
    bridge: new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }),
  };
  private casters = new Set<THREE.Mesh>();

  private removeSite({ prop, stakes }: Site): void {
    this.group.remove(prop);
    if (stakes) this.group.remove(stakes);
  }

  /** Synchronize the active sites and pick one scaffold per rendered footprint. */
  start(buildings: readonly PlacedBuilding[],
    bounds: (b: PlacedBuilding) => SiteBounds): void {
    const lots = new Map<string, { building: PlacedBuilding; bounds: SiteBounds }>();
    for (const building of buildings) {
      if (!building.construction) continue;
      const segment = isRailTrack(building.type) || isRoad(building.type);
      const size = segment ? { rect: buildingFootprint(building), height: 0, base: 0 } : bounds(building);
      const { x, z, w, d } = size.rect;
      const key = segment ? building.id : `${x},${z},${w},${d}`;
      const current = lots.get(key)?.building.construction;
      // Multi-tile complexes share a scaffold until the last part of the job is done.
      const end = building.construction.crewDeadline ?? building.construction.end;
      if (current && (current.crewDeadline ?? current.end) >= end) continue;
      lots.set(key, { building, bounds: size });
    }
    let changed = false;
    for (const [key, site] of this.sites) {
      if (lots.has(key)) continue;
      this.removeSite(site);
      this.sites.delete(key);
      changed = true;
    }
    for (const [key, lot] of lots) {
      const { building, bounds: { rect, height, base } } = lot;
      const standing = Math.min(height, lot.bounds.standing ?? 0);
      const { start, end, dx = 0, dz = 0 } = building.construction!;
      const queued = !!building.construction!.queued;
      const old = this.sites.get(key);
      if (old && old.height === height && old.base === base && old.standing === standing) {
        if (old.queued !== queued) changed = true; // Once its crew comes the plot is something to walk into.
        Object.assign(old, { building, start, end, dx, dz, queued });
        continue;
      }
      if (old) this.removeSite(old);
      const rail = isRailTrack(building.type);
      const segment = rail || isRoad(building.type);
      const site: Site = { building, rect, height, base, standing, dx, dz, start, end, queued,
        prop: rail ? trackLayer(this.siteStyle) : !segment ? new THREE.Group() : this.siteStyle === 'modern' ? modernRoller(rect.x, rect.z) : roller(this.siteStyle), frame: new THREE.Group(), floors: [] };
      if (!segment) scaffold(site, this.scaffoldingSpec);
      this.group.add(site.prop);
      this.sites.set(key, site);
      changed = true;
    }
    if (changed) this.rev++;
    if (this.sites.size) this.pixels ??= new Float32Array(LAYER_VALUES);
    this.place();
  }

  /** Call when the town has been moved: its work goes to the mask of the tile it now stands on. */
  place(): void {
    if (!this.pixels) return;
    const at = this.group.getWorldPosition(new THREE.Vector3()).divideScalar(CELL_SIZE);
    const tx = Math.round(at.x / SIZE), tz = Math.round(at.z / SIZE);
    works.origin.value.set(at.x - tx * SIZE, at.y, at.z - tz * SIZE);
    const slot = THREE.MathUtils.euclideanModulo(tz, SPAN) * SPAN + THREE.MathUtils.euclideanModulo(tx, SPAN);
    if (slot === this.slot) return;
    this.leaveSlot();
    this.slot = slot;
    works.owners.set(slot, this);
    writeLayer(slot, this.pixels);
  }

  /** Empty this town's layer, unless a town that moved here has already taken it. */
  private leaveSlot(): void {
    if (works.owners.get(this.slot) === this) {
      works.owners.delete(this.slot);
      writeLayer(this.slot, null);
    }
    this.slot = -1;
  }

  bind(root: THREE.Object3D, layer: Layer = 'surface'): void {
    this.place();
    if (!this.pixels) return;
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials: THREE.Material[] = ([] as THREE.Material[]).concat(object.material);
      if (object.castShadow && !object.customDepthMaterial) {
        object.customDepthMaterial = this.depth[layer];
        this.casters.add(object);
      }
      if (object.customDepthMaterial) materials.push(object.customDepthMaterial);
      for (const mat of materials) {
        if (mat instanceof THREE.ShaderMaterial) continue;
        (works.patches.get(mat)?.users ?? patch(mat, layer)).add(this);
      }
    });
  }

  reconcile(buildings: readonly PlacedBuilding[]): void {
    if (!this.sites.size) return;
    const live = new Map(buildings.map(b => [b.id, b]));
    for (const [key, site] of this.sites) {
      const old = site.building, b = live.get(old.id);
      if (!b || b.position.x !== old.position.x || b.position.z !== old.position.z || b.orientation !== old.orientation) {
        this.removeSite(site);
        this.sites.delete(key);
      } else if (b.construction) {
        if (site.queued !== !!b.construction.queued) this.rev++;
        site.queued = !!b.construction.queued;
        site.building = b;
        site.start = b.construction.start;
        site.end = b.construction.end;
      }
    }
  }

  update(now: number, confirmed: number): void {
    const { pixels } = this;
    if (!pixels) return;
    pixels.fill(0);
    for (const [id, site] of this.sites) {
      const { dx, dz, rect, prop, frame, height, standing, base } = site;
      const pending = site.queued || !!site.building.construction?.crewPending;
      const p = pending ? 0 : THREE.MathUtils.clamp((now - site.start) / (site.end - site.start), 0, 0.999);
      if (!pending && confirmed >= site.end) {
        this.removeSite(site);
        this.sites.delete(id);
        continue;
      }
      const segment = dx !== 0 || dz !== 0;
      const x = rect.x + rect.w * (0.5 + dx * (p - 0.5));
      const z = rect.z + rect.d * (0.5 + dz * (p - 0.5));
      const facade = THREE.MathUtils.smoothstep(p, 0.26, 0.93);
      const cutoff = segment ? x * dx + z * dz
        : THREE.MathUtils.lerp(base + (standing || -0.02), base + height + 0.05, facade);
      // Rollers and track layers come with the crew: none waits on a segment the crew has not reached.
      if (site.queued && !site.stakes) this.group.add(site.stakes = plotStakes(rect));
      if (site.stakes) {
        site.stakes.visible = site.queued && !this.transportOnly;
        site.stakes.position.set(x, base, z);
      }
      prop.visible = !site.queued && (!segment || confirmed >= site.start && !pending)
        && (!this.transportOnly || isTransportType(site.building.type));
      prop.position.set(x, segment ? groundAt(x, z) + 0.04 : base, z);
      if (segment) {
        const yaw = Math.atan2(-dz, dx);
        prop.rotation.set(0, yaw, groundPitch(x, z, yaw, 0.15));
      } else {
        frame.scale.y = THREE.MathUtils.lerp(0.18, 1, THREE.MathUtils.smoothstep(p, 0.02, 0.55))
          * (1 - THREE.MathUtils.smoothstep(p, 0.9, 1));
        site.floors.forEach((floor, i) => {
          const start = 0.08 + 0.60 * (i + 1) / site.floors.length;
          floor.visible = p >= start && cutoff - base - standing < floor.position.y * frame.scale.y;
          floor.scale.x = rect.w * 0.92 * 0.84 * THREE.MathUtils.clamp((p - start) * 14, 0, 1);
        });
        prop.scale.y = 1 - THREE.MathUtils.smoothstep(p, 0.96, 1);
      }
      // The upper half holds track progress independently of the street at a level crossing.
      const rowOffset = isRailTrack(site.building.type) ? SIZE : 0;
      for (let j = rect.z; j < rect.z + rect.d; j++) for (let i = rect.x; i < rect.x + rect.w; i++) {
        pixels.set([dx, dz, cutoff, segment ? 1 : 2], 4 * ((j + rowOffset) * SIZE + i));
      }
    }
    if (this.sites.size) writeLayer(this.slot, pixels);
    else this.releaseMask();
  }

  private releaseMask(): void {
    // Once no town builds with a material, draw it with its own program again.
    for (const [material, { users, restore }] of works.patches) {
      if (!users.delete(this) || users.size) continue;
      restore();
      material.dispose();
    }
    for (const mesh of this.casters) mesh.customDepthMaterial = undefined;
    this.casters.clear();
    this.leaveSlot();
    this.pixels = undefined;
    if (works.owners.size) return;
    works.mask.value?.dispose();
    works.mask.value = null;
  }

  clear(): void {
    if (this.sites.size) this.rev++;
    this.group.clear();
    this.sites.clear();
    this.releaseMask();
  }
}
