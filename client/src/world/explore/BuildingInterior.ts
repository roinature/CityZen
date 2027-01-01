import * as THREE from 'three';
import { createFireTruck, loadFireTruck } from '../FireTruck.js';
import { createAmbulance, loadAmbulance } from '../Ambulance.js';
import { createGarbageTruck, loadGarbageTruck } from '../GarbageTruck.js';
import { createPoliceCar, loadPoliceCar } from '../PoliceCar.js';
import { createServiceVehicleMesh, resolveServiceVehicleForCulture, type ServiceKind } from '../ServiceVehicles.js';
import { CELL_METRES, CELL_SIZE } from '@cityzen/shared';
import { INTERIOR_FRONT, METRES_PER_CELL, type PascalItem } from './PascalInterior.js';
import { floorWalls, type FloorPlan, type PlanDoor, type PlanFloor, type PlanRect, type PlanRoom, type RoomKind } from '../floorplans/FloorPlan.js';
import type { BuildingEntrance } from './ObstacleMap.js';
import { makeInteriorPlan, type InteriorBox, type InteriorPlan, type InteriorProp } from './InteriorPlans.js';
import { SHOP_KEEPER, SHOP_SERVE, shopFloorPlan } from '../floorplans/shops.js';
import { PlayerFigure } from './PlayerFigure.js';
import { keeperOutfitForCulture, type PlayerLook, type ShopKind } from './PlayerWallet.js';

/** Height of the apparatus bay door opening, in cells (3.7 m: clears the 2.84 m indoor engine). */
export const BAY_DOOR_HEIGHT = 0.31;
/** Seconds for the bay door to roll fully up or down. */
const BAY_DOOR_SECONDS = 2.2;
/** How far open the door must be for the engine to drive out. */
export const BAY_DOOR_PASSABLE = 0.85;

export interface BayTruck {
  prop: InteriorProp;
  model: THREE.Group | null;
  solid: InteriorBox;
  x: number;
  z: number;
  yaw: number;
  home: { x: number; z: number };
  halfLength: number;
  halfWidth: number;
  height: number;
}

interface FireBay {
  doorX: number;
  doorZ: number;
  doorWidth: number;
  room: PlanRect;
  open: number;
  target: number;
  panels: Array<{ mesh: THREE.Mesh; baseY: number }>;
  door: THREE.Group | null;
  doorSolid: InteriorBox;
  switchX: number;
  trucks: BayTruck[];
  planDoor: { x: number; z: number };
}

/**
 * The truck's left-hand side, in interior coordinates. The model faces +X and its left is -Z.
 * The mesh is turned by rotation.y = yaw (the plan's -PI/2 plus any steering), and a rotation
 * by r carries model -Z to (-sin? ) ...: x' = x cos r + z sin r, z' = -x sin r + z cos r, so
 * (0, -1) -> (-sin r, -cos r).
 */
function leftOf(yaw: number): [number, number] {
  return [-Math.sin(yaw), -Math.cos(yaw)];
}

/** What each kind of shopkeeper wears behind the counter. */
const KEEPER_LOOKS: Record<ShopKind, PlayerLook> = {
  clothes: { outfit: { jacket: 0x2e3136, shirt: 0xeeeae0, trousers: 0x2e3136 }, hair: { shade: 0x3a2a1f }, tattoos: [], clean: 1, gun: null },
  barber: { outfit: { jacket: 0xeeeae0, shirt: 0x1f2630, trousers: 0x1c1b1d }, hair: { crop: 0.6, shade: 0x17171a }, tattoos: [], clean: 1, gun: null },
  laundry: { outfit: { jacket: 0x3fb6a8, shirt: 0xeeeae0, trousers: 0x2b3340 }, hair: {}, tattoos: [], clean: 1, gun: null },
  tattoo: { outfit: { jacket: 0x1c1b1d, shirt: 0x26282b, trousers: 0x202226 }, hair: { shade: 0x2f6fe0 }, tattoos: ['star', 'bands', 'rose'], clean: 1, gun: null },
  cars: { outfit: { jacket: 0x24365e, shirt: 0xbcd3ea, trousers: 0x24365e }, hair: { crop: 0.3 }, tattoos: [], clean: 1, gun: null },
  guns: { outfit: { jacket: 0x55613a, shirt: 0x26282b, trousers: 0x3b3a33 }, hair: { crop: 0.8 }, tattoos: ['anchor'], clean: 1, gun: null },
  saddles: { outfit: { jacket: 0x6b3d20, shirt: 0xd9cfb8, trousers: 0x3b3a33 }, hair: { shade: 0x5a3a22 }, tattoos: [], clean: 1, gun: null },
};
/** How near (in cells) the customer must come for the shopkeeper to turn to them, and to be served. */
const KEEPER_NOTICE = 1.2;
const SERVE_REACH = 0.16;

/**
 * Realistic upper-bound heights (in metres) and raw GLB bounding-box sizes for bundled Kenney
 * furniture models, matched to the 1.87 m explorer at CELL_METRES (12 m/cell). Keeps furniture
 * human-proportioned across all plans without shrinking indoor fleet vehicles.
 */
const KENNEY_FURNITURE_FIT: Readonly<Record<string, { maxH: number; size: readonly [number, number, number] }>> = {
  bathroomSink: { maxH: 0.86, size: [0.34, 0.56, 0.29] },
  bedDouble: { maxH: 0.62, size: [1.623, 0.505, 1.912] },
  bedSingle: { maxH: 0.58, size: [1.623, 0.505, 1.892] },
  bookcaseOpenLow: { maxH: 1.05, size: [0.4, 0.4, 0.25] },
  cabinetBed: { maxH: 0.58, size: [0.266, 0.233, 0.217] },
  cabinetTelevision: { maxH: 0.58, size: [0.8, 0.31, 0.25] },
  chair: { maxH: 0.9, size: [0.2, 0.47, 0.2] },
  chairDesk: { maxH: 0.96, size: [0.479, 0.418, 0.443] },
  desk: { maxH: 0.78, size: [0.734, 0.384, 0.556] },
  kitchenFridge: { maxH: 1.9, size: [0.43, 0.92, 0.317] },
  kitchenSink: { maxH: 0.92, size: [0.43, 0.49, 0.48] },
  kitchenStove: { maxH: 0.9, size: [0.43, 0.45, 0.48] },
  loungeDesignSofa: { maxH: 0.85, size: [1.12, 0.4, 0.41] },
  loungeSofa: { maxH: 0.88, size: [0.98, 0.46, 0.41] },
  pottedPlant: { maxH: 1.25, size: [0.255, 0.536, 0.291] },
  rugRectangle: { maxH: 0.04, size: [1.57, 0.01, 0.92] },
  shower: { maxH: 2.15, size: [1.3, 2.493, 1.28] },
  tableCoffee: { maxH: 0.44, size: [0.661, 0.23, 0.4] },
  tableRound: { maxH: 0.76, size: [0.693, 0.367, 0.8] },
  televisionModern: { maxH: 0.85, size: [0.685, 0.455, 0.128] },
  toilet: { maxH: 0.82, size: [1.005, 0.949, 0.79] },
};

/** Clamps a Kenney furniture prop to realistic human-scale bounds while preserving its aspect ratio. */
export function fitFurnitureProp<T extends InteriorProp>(prop: T): T {
  const spec = prop.model ? KENNEY_FURNITURE_FIT[prop.model] : undefined;
  if (!spec) return prop;
  const yaw = prop.yaw ?? 0;
  const cos = Math.abs(Math.cos(yaw)), sin = Math.abs(Math.sin(yaw));
  const sx = spec.size[0] * cos + spec.size[2] * sin;
  const sy = spec.size[1];
  const sz = spec.size[0] * sin + spec.size[2] * cos;
  const capH = Math.min(prop.h, spec.maxH / CELL_METRES);
  const scale = Math.min(prop.w / sx, prop.d / sz, capH / sy);
  return { ...prop, w: sx * scale, h: sy * scale, d: sz * scale };
}

/** Kenney stand-ins for Pascal pieces, used only when Pascal's own model cannot be loaded. */
const PASCAL_FURNITURE: Readonly<Record<string, string>> = {
  'double-bed': 'bedDouble',
  'single-bed': 'bedSingle',
  'bedside-table': 'cabinetBed',
  sofa: 'loungeSofa',
  'coffee-table': 'tableCoffee',
  'tv-stand': 'cabinetTelevision',
  'dining-table': 'tableRound',
  'dining-chair': 'chair',
  kitchen: 'kitchenSink',
  stove: 'kitchenStove',
  fridge: 'kitchenFridge',
  'shower-square': 'shower',
  toilet: 'toilet',
  'bathroom-sink': 'bathroomSink',
};

const ROOM_FLOORS: Record<RoomKind, number> = {
  'vehicle-bay': 0x777d80, briefing: 0x9a8568, control: 0x66707a, interview: 0x8b8f92, evidence: 0x80807a,
  gallery: 0xb9a184, auditorium: 0x6d3f45, stage: 0xa8794a,
  library: 0xa27c55, lecture: 0xad8f6a, courtroom: 0x8f6f52, chamber: 0x6f8068,
  exam: 0xc4d3d1, ward: 0xcdd9d6, emergency: 0xb9c9c7, theatre: 0x9fb7b3, pharmacy: 0xc9c6b8, lab: 0xaebabd,
  cellblock: 0x83888b, corridor: 0x9a9891, cell: 0x74797c, yard: 0x8d9a78, gym: 0xc09560, classroom: 0xb0916c, gear: 0x8a8681, workshop: 0x827a70, tower: 0x8f8a84,
  mess: 0xc9c2ac, washroom: 0xb6c7c5, office: 0xb68b61, lobby: 0xa99a82,
  dorm: 0xa98461, dayroom: 0xb68b61, shop: 0xc8bba6,
};
const PLAN_HEIGHT = 0.34;
const PLAN_DOOR_HEIGHT = 0.27;
const WALL = 0.025;

/** Unlit walls need two shades for corners to read. */
const wallShade = (alongX: boolean) => alongX ? 0xe7dfce : 0xd8cfbd;

const models = new Map<string, Promise<THREE.Group>>();
function loadFurniture(name: string): Promise<THREE.Group> {
  let pending = models.get(name);
  if (!pending) {
    pending = import('three/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kenney-furniture/${name}.glb`))
      .then(gltf => gltf.scene);
    models.set(name, pending);
    // A temporary download failure can be retried on the next visit.
    void pending.catch(() => models.delete(name));
  }
  return pending;
}

/** Floor pieces lower than this (rugs, mats) are walked over, in metres. */
const SOLID_ITEM_HEIGHT = 0.15;

/**
 * Where to look for a Pascal item's model, best first. Catalogue pieces, whether the desktop editor's
 * `/items/<id>/model.glb` or the web editor's hosted `.../items/system/<id>/model.glb`, come from the
 * copies bundled under models/pascal-items; a hosted model is also tried at its own address. Uploads
 * that live only in the editor's own storage (`asset://`, `blob:`) are not readable here.
 */
export function pascalItemUrls(src: string | undefined, base?: string): string[] {
  if (!src) return [];
  const catalogue = /^(?:\/|https:\/\/[^?#]*\/)?items\/(?:system\/)?([a-z0-9-]+)\/model\.glb$/i.exec(src);
  const hosted = /^https:\/\//i.test(src) ? [src] : [];
  // Vite supplies BASE_URL; outside it (the unit tests) the game is served from the root.
  base ??= import.meta.env?.BASE_URL ?? '/';
  return catalogue ? [`${base}models/pascal-items/${catalogue[1].toLowerCase()}/model.glb`, ...hosted] : hosted;
}

const pascalItems = new Map<string, Promise<THREE.Group>>();
let dracoLoader: import('three/addons/loaders/DRACOLoader.js').DRACOLoader | undefined;
/** Pascal's models are mostly Draco-compressed; three's decoder is served from /draco. */
function loadPascalItem(url: string): Promise<THREE.Group> {
  let pending = pascalItems.get(url);
  if (!pending) {
    pending = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js'),
    ]).then(([{ GLTFLoader }, { DRACOLoader }]) => {
      const loader = new GLTFLoader();
      loader.setDRACOLoader(dracoLoader ??= new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`));
      return loader.loadAsync(url);
    }).then(gltf => gltf.scene);
    pascalItems.set(url, pending);
    // A temporary download failure can be retried on the next visit.
    void pending.catch(() => pascalItems.delete(url));
  }
  return pending;
}

/** The first of a piece's addresses that loads. */
async function loadFirstPascalItem(urls: readonly string[]): Promise<THREE.Group> {
  let failure: unknown = new Error('No address for this Pascal item');
  for (const url of urls) {
    try {
      return await loadPascalItem(url);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

/** Working and formal rooms get a painted or panelled lower wall. */
const WORK_ROOMS: ReadonlySet<RoomKind> = new Set(['vehicle-bay', 'gear', 'tower', 'workshop', 'evidence', 'cellblock', 'cell',
  'exam', 'ward', 'emergency', 'theatre', 'lab', 'classroom', 'lecture', 'courtroom', 'chamber',
  'auditorium', 'stage']);
/** Props that are the city's own vehicles rather than furniture. */
const VEHICLES: ReadonlySet<string> = new Set(['fire-truck', 'police-car', 'ambulance', 'garbage-truck', 'bus']);
const BARS = 0x59646c;

/** Whether the wall along `axis` at `at` separates a cell from its corridor at `middle`. */
function isBarred(rooms: readonly PlanRoom[], axis: 'x' | 'z', at: number, middle: number): boolean {
  const beside = (kind: RoomKind) => rooms.some(r => {
    if (r.kind !== kind) return false;
    const [lo, hi, a, b] = axis === 'x' ? [r.x0, r.x1, r.z0, r.z1] : [r.z0, r.z1, r.x0, r.x1];
    // Inclusive: one wall run can end its middle on the divider between two cells.
    return middle > lo - 1e-6 && middle < hi + 1e-6 && (Math.abs(a - at) < 1e-6 || Math.abs(b - at) < 1e-6);
  });
  return beside('cell') && beside('cellblock');
}
const TRIM = 0x6d5646;

/** A fresh model for one visit: a Kenney furniture piece, or one of the city's own fleet vehicles. */
/** The fleet vehicle parked in a station bay, matching the town's era (a modern truck only in motor eras). */
async function loadFleetProp(name: string, kind: ServiceKind, modern: () => Promise<THREE.Group>): Promise<THREE.Group> {
  if (resolveServiceVehicleForCulture(kind).source === 'modern') return modern();
  const { group } = createServiceVehicleMesh(kind);
  // The street shadow is wider than the body and would shrink the fit.
  group.children[0].removeFromParent();
  group.scale.setScalar(1);
  group.name = `interior-${name}`;
  return group;
}

async function loadProp(name: string): Promise<THREE.Group> {
  if (name === 'fire-truck') return loadFleetProp(name, 'fire', async () => createFireTruck(await loadFireTruck()).group);
  if (name === 'police-car') return loadFleetProp(name, 'police', async () => createPoliceCar(await loadPoliceCar()).group);
  if (name === 'ambulance') return loadFleetProp(name, 'ambulance', async () => createAmbulance(await loadAmbulance()).group);
  if (name === 'garbage-truck') return loadFleetProp(name, 'garbage', async () => createGarbageTruck(await loadGarbageTruck()).group);
  if (name === 'bus') {
    const { group } = createServiceVehicleMesh(name);
    await group.userData.bodyReady; // Fitted to its bay by the body it ends up with.
    // The street shadow is wider than the body and would shrink the fit.
    group.children[0].removeFromParent();
    group.scale.setScalar(1);
    return group;
  }
  return (await loadFurniture(name)).clone(true);
}

export type InteriorCutawayMode = 'follow' | 'overhead' | 'eyes';

const CUTAWAY_CEILING_NAMES: ReadonlySet<string> = new Set(['ceiling', 'ceiling-light']);
const CUTAWAY_WALL_NAMES: ReadonlySet<string> = new Set([
  'front-wall', 'back-wall', 'side-wall', 'outline-wall', 'partition', 'lintel',
  'window-frame', 'daylight-window', 'exit-frame', 'exit-door', 'door-handle',
  'door-jamb', 'door-head', 'dado', 'dado-stripe', 'skirting',
  'engine-door-frame', 'engine-door-panel', 'engine-door-glazing', 'bar-rail', 'bar',
]);
const CUTAWAY_ENTER_MARGIN = 0.065;
const CUTAWAY_EXIT_MARGIN = 0.095;
const CUTAWAY_GHOST_OPACITY = 0.14;
const CUTAWAY_FADE_RATE = 12;

interface CutawayWall {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  w: number;
  d: number;
  occluded: boolean;
  opacity: number;
}

/** True when the horizontal segment (ax, az) -> (bx, bz) intersects the AABB centered at (cx, cz) expanded by margin. */
function segmentIntersectsBox(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, hw: number, hd: number, margin: number,
): boolean {
  const minX = cx - hw - margin, maxX = cx + hw + margin;
  const minZ = cz - hd - margin, maxZ = cz + hd + margin;
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) < 1e-9) {
    if (ax < minX || ax > maxX) return false;
  } else {
    const inv = 1 / dx;
    let lo = (minX - ax) * inv, hi = (maxX - ax) * inv;
    if (lo > hi) { const tmp = lo; lo = hi; hi = tmp; }
    t0 = Math.max(t0, lo);
    t1 = Math.min(t1, hi);
    if (t0 > t1) return false;
  }
  if (Math.abs(dz) < 1e-9) {
    if (az < minZ || az > maxZ) return false;
  } else {
    const inv = 1 / dz;
    let lo = (minZ - az) * inv, hi = (maxZ - az) * inv;
    if (lo > hi) { const tmp = lo; lo = hi; hi = tmp; }
    t0 = Math.max(t0, lo);
    t1 = Math.min(t1, hi);
    if (t0 > t1) return false;
  }
  return t1 >= 0 && t0 <= 1;
}

/** Furnished interiors below terrain, isolated from city geometry. */
export class BuildingInterior {
  readonly group = new THREE.Group();
  readonly floor = -20;
  private solids: InteriorBox[] = [];
  /** The walls among the solids: what a camera must not look through. */
  private walls: InteriorBox[] = [];
  /** Floor to ceiling, in cells. */
  private height = 0.34;
  /** Walkable ground, relative to the entrance. */
  private area: PlanRect[] = [];
  /** Named rooms on the current floor, relative to the entrance. */
  private rooms: Array<{ name: string; kind: RoomKind; x0: number; x1: number; z0: number; z1: number }> = [];
  /** Ceiling meshes hidden only for the overhead cutaway view. */
  private ceilingMeshes: THREE.Mesh[] = [];
  /** Wall and trim meshes that fade cleanly when between camera and player. */
  private wallMeshes: CutawayWall[] = [];
  /** Lights owned by this interior, toggled off cleanly on leave. */
  private lights: THREE.Light[] = [];
  private cutawayMode: InteriorCutawayMode = 'eyes';
  private generation = 0;
  private plan: InteriorPlan | null = null;
  private storey = 0;
  private lift: { x: number; z: number } | null = null;
  /** The person behind a shop's counter, and where they stand relative to the entrance. */
  private keeper: { figure: PlayerFigure; x: number; z: number; yaw: number } | null = null;
  /** Where a shop's customer is served, relative to the entrance. */
  private serve: { x: number; z: number } | null = null;
  /** Resolves after this visit's furniture has loaded (fallbacks remain on failure). */
  ready: Promise<void> = Promise.resolve();
  entrance: BuildingEntrance | null = null;
  /** The apparatus bay's fire engines and roll-up door, on a fire station's ground floor. */
  private bay: FireBay | null = null;

  constructor() {
    this.group.name = 'building-interior';
    this.group.visible = false;
  }

  private box(name: string, x: number, y: number, z: number, w: number, h: number, d: number, color: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * CELL_SIZE, h * CELL_SIZE, d * CELL_SIZE),
      new THREE.MeshBasicMaterial({ color }));
    mesh.name = name;
    mesh.position.set(x * CELL_SIZE, (y + h / 2) * CELL_SIZE, z * CELL_SIZE);
    this.group.add(mesh);
    if (CUTAWAY_CEILING_NAMES.has(name)) {
      this.ceilingMeshes.push(mesh);
    } else if (CUTAWAY_WALL_NAMES.has(name)) {
      this.wallMeshes.push({ mesh, x, z, w, d, occluded: false, opacity: 1 });
    }
    return mesh;
  }

  private clear(): void {
    // The figure owns its materials (and shares its model): it is let go of on its own.
    this.keeper?.figure.dispose();
    this.keeper = null;
    this.serve = null;
    this.group.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.dispose();
      }
    });
    this.group.clear();
    this.solids = [];
    this.walls = [];
    this.area = [];
    this.rooms = [];
    this.ceilingMeshes = [];
    this.wallMeshes = [];
    this.bay = null;
    this.lights = [];
    this.cutawayMode = 'eyes';
    this.plan = null;
    this.lift = null;
  }

  private async furnish(prop: InteriorProp, generation: number, fallback: THREE.Mesh): Promise<void> {
    try {
      const model = await loadProp(prop.model);
      if (generation !== this.generation) {
        model.userData.disposeVehicle?.();
        return;
      }
      model.rotation.y = prop.yaw ?? 0;
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const scale = Math.min(prop.w / size.x, prop.d / size.z, prop.h / size.y) * CELL_SIZE;
      model.scale.setScalar(scale);
      model.position.set(prop.x * CELL_SIZE - center.x * scale, (prop.y ?? 0) * CELL_SIZE - bounds.min.y * scale,
        prop.z * CELL_SIZE - center.z * scale);
      model.name = VEHICLES.has(prop.model) ? `interior-${prop.model}` : `kenney-${prop.model}`;
      const bayTruck = this.bay?.trucks.find(t => t.prop === prop);
      if (bayTruck) bayTruck.model = model;
      // Each visit owns its geometry/material copies; the shared source survives disposal.
      model.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry = child.geometry.clone();
          child.material = Array.isArray(child.material)
            ? child.material.map(material => material.clone()) : child.material.clone();
        }
      });
      // The copies above replace the vehicle's own light materials.
      model.userData.disposeVehicle?.();
      fallback.removeFromParent();
      fallback.geometry.dispose();
      (fallback.material as THREE.Material).dispose();
      this.group.add(model);
    } catch (error) {
      if (generation === this.generation) console.warn(`Interior furniture ${prop.model} unavailable; retaining fallback.`, error);
    }
  }

  /** Pascal's own model for a piece, placed as the editor draws it; else the Kenney stand-in, else the box. */
  private async placePascalItem(item: PascalItem, urls: readonly string[], generation: number, fallback: THREE.Mesh,
    stand?: InteriorProp): Promise<void> {
    try {
      const source = await loadFirstPascalItem(urls);
      if (generation !== this.generation) return;
      const model = source.clone(true);
      model.position.fromArray(item.model.offset);
      model.rotation.fromArray(item.model.rotation);
      model.scale.fromArray(item.model.scale);
      const scaled = new THREE.Group();
      scaled.scale.fromArray(item.scale);
      scaled.add(model);
      const placed = new THREE.Group();
      placed.name = `pascal-item-${item.assetId ?? item.name}`;
      placed.position.set(item.x * CELL_SIZE, item.y * CELL_SIZE, item.z * CELL_SIZE);
      placed.quaternion.fromArray(item.quaternion);
      placed.scale.setScalar(CELL_SIZE / METRES_PER_CELL);
      placed.add(scaled);
      // Each visit owns its geometry/material copies; the shared source survives disposal.
      placed.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.geometry = child.geometry.clone();
          child.material = Array.isArray(child.material)
            ? child.material.map(material => material.clone()) : child.material.clone();
        }
      });
      fallback.removeFromParent();
      fallback.geometry.dispose();
      (fallback.material as THREE.Material).dispose();
      this.group.add(placed);
    } catch (error) {
      if (generation !== this.generation) return;
      console.warn(`Pascal item ${item.assetId ?? item.name} unavailable; using a stand-in.`, error);
      if (stand) await this.furnish(stand, generation, fallback);
    }
  }

  enter(entrance: BuildingEntrance, storeyId?: string): void {
    const generation = ++this.generation;
    this.clear();
    this.entrance = entrance;
    const floors = this.floors();
    this.storey = Math.max(0, floors.findIndex(floor => floor.id === storeyId));
    const floorPlan = entrance.floorPlan ?? (entrance.shop ? shopFloorPlan(entrance.shop) : undefined);
    if (floorPlan) {
      this.enterPlan(floorPlan, generation);
      if (entrance.shop) this.staffShop(entrance.shop, floorPlan);
      return;
    }
    const current = entrance.liveBuilding?.floors[this.storey];
    const stacked = floors.length > 1;
    // The built-in furnishing assumes a rectangle, so other shapes show only what Pascal placed.
    const plan = this.plan = makeInteriorPlan(entrance.key, entrance.label, entrance.interiorPlanId, current,
      stacked || (current?.outline.length ?? 0) > 1);
    this.group.userData.plan = plan.id;
    this.group.userData.storey = current?.id;
    const { pascal } = plan;
    const height = this.height = pascal?.height ?? 0.34;
    const width = plan.halfWidth * 2;
    const depth = INTERIOR_FRONT - plan.back;
    const middle = (plan.back + INTERIOR_FRONT) / 2;
    // An L or U shaped Pascal floor is built wall by wall around its outline.
    const shaped = pascal && pascal.outline.length > 1 ? pascal : undefined;
    this.area = shaped?.outline.map(r => ({ ...r }))
      ?? [{ x0: -plan.halfWidth, x1: plan.halfWidth, z0: plan.back, z1: INTERIOR_FRONT }];
    for (const r of this.area) {
      const x = (r.x0 + r.x1) / 2, w = r.x1 - r.x0;
      this.box('oak-floor', x, -0.025, (r.z0 + r.z1) / 2, w, 0.025, r.z1 - r.z0, 0xb68b61);
      for (let z = r.z0; z < r.z1; z += 0.1) this.box('floorboard', x, 0.0002, z, w, 0.001, 0.003, 0x98734f);
      this.box('ceiling', x, height, (r.z0 + r.z1) / 2, shaped ? w : width + 0.08, 0.025, r.z1 - r.z0 + (shaped ? 0 : 0.08), 0xf4eee1);
    }
    if (!stacked && !shaped && plan.back < -0.25) this.box('bathroom-tiles', (plan.halfWidth + 0.2) / 2, 0.001, (plan.back - 0.25) / 2, plan.halfWidth - 0.2, 0.002, -0.25 - plan.back, 0xb6c7c5);
    const paint = (side: string, fallback: number) =>
      current?.facades.find(facade => facade.side === side)?.interiorColor ?? fallback;
    if (shaped) {
      this.outlineWalls(shaped, height, middle);
    } else {
      this.box('back-wall', 0, 0, plan.back - 0.02, width + 0.08, height, 0.04, paint('back', plan.accent));
      this.box('front-wall', 0, 0, INTERIOR_FRONT + 0.02, width + 0.08, height, 0.04, paint('front', 0xe7dfce));
      this.box('side-wall', -plan.halfWidth - 0.02, 0, middle, 0.04, height, depth, paint('left', 0xe7dfce));
      this.box('side-wall', plan.halfWidth + 0.02, 0, middle, 0.04, height, depth, paint('right', 0xe7dfce));
    }
    for (const wall of plan.walls) {
      this.box('partition', wall.x, wall.y ?? 0, wall.z, wall.w, wall.h ?? height, wall.d, wall.color ?? 0xe7dfce);
      if (!wall.y) {
        this.solids.push(wall);
        this.walls.push(wall);
      }
    }
    const door = pascal?.door ?? { x: 0, w: 0.19, h: 0.27, color: undefined };
    if (this.storey === 0) {
      this.box('exit-frame', door.x, 0, INTERIOR_FRONT - 0.008, door.w + 0.04, door.h + 0.02, 0.02, 0xf9f1df);
      this.box('exit-door', door.x, 0, INTERIOR_FRONT - 0.022, door.w, door.h, 0.012, door.color ?? plan.accent);
      this.box('door-handle', door.x - door.w * 0.35, door.h * 0.44, INTERIOR_FRONT - 0.035, 0.012, 0.012, 0.018, 0xe8be67);
    }
    if (!shaped) {
      const backWindows = pascal?.backWindows ?? [-plan.halfWidth / 2, plan.halfWidth / 2]
        .map(x => ({ x, y: 0.15, w: 0.32, h: 0.13, color: undefined }));
      const addWindows = (windows: typeof backWindows, z: number, inward: number) => {
        for (const { x, y, w, h, color } of windows) {
          this.box('window-frame', x, y - 0.01, z + inward * 0.008, w + 0.04, h + 0.03, 0.02, color ?? 0xf9f1df);
          this.box('daylight-window', x, y, z + inward * 0.02, w, h, 0.01, 0xadd9e5);
        }
      };
      addWindows(backWindows, plan.back, 1);
      if (pascal) {
        addWindows(pascal.frontWindows, INTERIOR_FRONT, -1);
        for (const [side, sign] of [['left', -1], ['right', 1]] as const) {
          const facade = pascal.facades.find(value => value.side === side);
          for (const window of facade?.openings ?? []) {
            if (window.type !== 'window') continue;
            this.box('window-frame', sign * (plan.halfWidth - 0.008), window.y - 0.01, middle + window.x,
              0.02, window.h + 0.03, window.w + 0.04, window.color ?? 0xf9f1df);
            this.box('daylight-window', sign * (plan.halfWidth - 0.02), window.y, middle + window.x,
              0.01, window.h, window.w, 0xadd9e5);
          }
        }
      }
    }
    this.addLights(0, height, middle);
    this.addProps(plan.props, generation, plan.accent);
    const furniture = [this.ready];
    for (const item of current?.items ?? []) {
      const urls = pascalItemUrls(item.src);
      const kenney = item.assetId ? PASCAL_FURNITURE[item.assetId] : undefined;
      // The placeholder is Pascal's own: the item's box, standing on its origin.
      const mesh = this.box(urls.length || kenney ? `fallback-${item.assetId ?? item.name}` : item.name,
        item.x, item.y, item.z, item.w, item.h, item.d, 0xab8b6a);
      mesh.quaternion.fromArray(item.quaternion);
      mesh.position.sub(new THREE.Vector3(0, item.h / 2 * CELL_SIZE, 0))
        .add(new THREE.Vector3(0, item.h / 2 * CELL_SIZE, 0).applyQuaternion(mesh.quaternion));
      const sin = Math.abs(Math.sin(item.yaw)), cos = Math.abs(Math.cos(item.yaw));
      const footprint = { ...item, w: item.w * cos + item.d * sin, d: item.w * sin + item.d * cos };
      // Pieces on walls, ceilings or other furniture, and rugs, are not in the way.
      if (item.mount === 'floor' && item.h * METRES_PER_CELL >= SOLID_ITEM_HEIGHT) this.solids.push(footprint);
      if (urls.length) furniture.push(this.placePascalItem(item, urls, generation, mesh, kenney ? { ...footprint, model: kenney } : undefined));
      else if (kenney) furniture.push(this.furnish({ ...footprint, model: kenney }, generation, mesh));
    }
    this.ready = Promise.all(furniture).then(() => {});
    this.lift = stacked ? this.placeLift(height) : null;
    this.show();
  }

  /** Exterior walls and their windows, one run of the outline at a time. */
  private outlineWalls(floor: NonNullable<InteriorPlan['pascal']>, height: number, middle: number): void {
    for (const facade of floor.facades) {
      const across = facade.side === 'front' || facade.side === 'back';
      const outward = facade.side === 'front' || facade.side === 'right' ? 1 : -1;
      const face = (name: string, along: number, y: number, length: number, h: number, thickness: number, offset: number, color: number) => {
        const line = facade.at + outward * offset;
        this.box(name, across ? along : line, y, middle + (across ? line : along),
          across ? length : thickness, h, across ? thickness : length, color);
      };
      face('outline-wall', facade.center, 0, facade.length, height, 0.04, 0.02, facade.interiorColor ?? 0xe7dfce);
      for (const window of facade.openings) {
        if (window.type !== 'window') continue;
        face('window-frame', window.x, window.y - 0.01, window.w + 0.04, window.h + 0.03, 0.02, -0.008, window.color ?? 0xf9f1df);
        face('daylight-window', window.x, window.y, window.w, window.h, 0.01, -0.02, 0xadd9e5);
      }
    }
  }

  private floors(): ReadonlyArray<{ id: string; name: string }> {
    return this.entrance?.floorPlan?.floors ?? this.entrance?.liveBuilding?.floors ?? [];
  }

  /** Puts the shopkeeper behind the counter, facing the door. */
  private staffShop(kind: ShopKind, plan: FloorPlan): void {
    const dx = -plan.streetDoor.x, dz = INTERIOR_FRONT - plan.streetDoor.z;
    const figure = new PlayerFigure();
    const baseLook = KEEPER_LOOKS[kind];
    const eraClothes = keeperOutfitForCulture();
    const look: PlayerLook = eraClothes
      ? {
          ...baseLook,
          outfit: eraClothes.outfit,
          scuba: Boolean(eraClothes.scuba),
          ...(eraClothes.accessories?.length ? { accessories: eraClothes.accessories } : {}),
          ...(eraClothes.accessoryColor !== undefined ? { accessoryColor: eraClothes.accessoryColor } : {}),
          ...(eraClothes.modelUrl ? { modelUrl: eraClothes.modelUrl } : {}),
        }
      : baseLook;
    figure.avatar.setLook(look);
    figure.group.name = 'shopkeeper';
    // Facing +z, towards the street door.
    const keeper = this.keeper = { figure, x: SHOP_KEEPER.x + dx, z: SHOP_KEEPER.z + dz, yaw: -Math.PI / 2 };
    figure.group.position.set(keeper.x * CELL_SIZE, 0, keeper.z * CELL_SIZE);
    figure.group.rotation.y = keeper.yaw;
    figure.walk(1 / 60, 0, null);
    this.group.add(figure.group);
    this.serve = { x: SHOP_SERVE.x + dx, z: SHOP_SERVE.z + dz };
  }

  /** Each frame indoors: the shopkeeper idles and turns to watch a customer at (x, z), in city cells. */
  update(dt: number, x: number, z: number): void {
    const keeper = this.keeper, entrance = this.entrance;
    if (!keeper || !entrance) return;
    const ox = x - entrance.x - keeper.x, oz = z - entrance.z - keeper.z;
    // Towards the customer when they are near and in front of the counter; otherwise back to the door.
    const want = Math.hypot(ox, oz) < KEEPER_NOTICE && oz > 0.05 ? Math.atan2(-oz, ox) : -Math.PI / 2;
    const turn = Math.atan2(Math.sin(want - keeper.yaw), Math.cos(want - keeper.yaw));
    keeper.yaw += turn * (1 - Math.exp(-dt * 5));
    keeper.figure.group.rotation.y = keeper.yaw;
    keeper.figure.walk(dt, 0, null);
  }

  /** The shop this interior is, when it is one. */
  get shop(): ShopKind | undefined {
    return this.entrance?.shop;
  }

  /** True when a customer at (x, z) stands at the counter, close enough to be served. */
  atCounter(x: number, z: number): boolean {
    const entrance = this.entrance, serve = this.serve;
    return !!entrance && !!serve && Math.hypot(x - entrance.x - serve.x, z - entrance.z - serve.z) < SERVE_REACH;
  }

  private addLights(x: number, height: number, z: number): void {
    // Warm, balanced interior lighting so 3D furniture and avatars read crisply across every room.
    const ambient = new THREE.AmbientLight(0xfff9f0, 1.15);
    const hemi = new THREE.HemisphereLight(0xfff6e8, 0xa8947c, 0.95);
    const main = new THREE.PointLight(0xffe8c2, 1.1, 6 * CELL_SIZE, 1.1);
    main.position.set(x * CELL_SIZE, (height - 0.05) * CELL_SIZE, z * CELL_SIZE);
    this.lights.push(ambient, hemi, main);
    this.group.add(ambient, hemi, main);
    // Multi-room floor plans get subtle warm fill lights in their largest rooms so side rooms never feel murky.
    if (this.rooms.length > 1) {
      const sorted = [...this.rooms]
        .filter(r => r.kind !== 'yard')
        .sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))
        .slice(0, 3);
      for (const room of sorted) {
        const rx = (room.x0 + room.x1) / 2, rz = (room.z0 + room.z1) / 2;
        if (Math.hypot(rx - x, rz - z) < 0.35) continue;
        const fill = new THREE.PointLight(0xffe9c8, 0.65, 4 * CELL_SIZE, 1.2);
        fill.position.set(rx * CELL_SIZE, (height - 0.06) * CELL_SIZE, rz * CELL_SIZE);
        this.lights.push(fill);
        this.group.add(fill);
      }
    }
  }

  private show(): void {
    const entrance = this.entrance!;
    this.group.position.set(entrance.x * CELL_SIZE, this.floor, entrance.z * CELL_SIZE);
    for (const light of this.lights) light.visible = true;
    this.group.visible = true;
  }

  /** One storey of a floor plan: any union of rooms, with doorways between them. */
  private enterPlan(plan: FloorPlan, generation: number): void {
    const floor = plan.floors[this.storey];
    // The street door lands where every interior keeps its exit.
    const dx = -plan.streetDoor.x, dz = INTERIOR_FRONT - plan.streetDoor.z;
    const height = this.height = PLAN_HEIGHT;
    this.group.userData.plan = 'floor-plan';
    this.group.userData.storey = floor.id;
    for (const room of floor.rooms) {
      const x = (room.x0 + room.x1) / 2 + dx, z = (room.z0 + room.z1) / 2 + dz;
      const w = room.x1 - room.x0, d = room.z1 - room.z0;
      const rect = { x0: room.x0 + dx, x1: room.x1 + dx, z0: room.z0 + dz, z1: room.z1 + dz };
      this.area.push(rect);
      this.rooms.push({ name: room.name, kind: room.kind, ...rect });
      this.box(`floor-${room.kind}`, x, -0.025, z, w, 0.025, d, ROOM_FLOORS[room.kind]);
      // A yard is open to a painted sky; every other room has a strip light along its longer side.
      this.box('ceiling', x, height, z, w, 0.025, d, room.kind === 'yard' ? 0xbfe0ee : 0xf4eee1);
      if (room.kind !== 'yard') {
        this.box('ceiling-light', x, height - 0.006, z, w > d ? w * 0.4 : 0.035, 0.006, w > d ? 0.035 : d * 0.4, 0xffffff);
      }
      if (room.kind === 'vehicle-bay') {
        for (const side of [-1, 1]) this.box('bay-line', x + side * (w / 2 - 0.06), 0.001, z, 0.012, 0.002, d - 0.12, 0xe8be42);
      }
    }
    const street = plan.streetDoor;
    const openings = this.storey === 0 ? [...floor.doors, street] : floor.doors;
    for (const wall of floorWalls(floor.rooms, openings)) {
      const along = wall.axis === 'x';
      const length = wall.to - wall.from, middle = (wall.from + wall.to) / 2;
      const x = (along ? middle : wall.at) + dx, z = (along ? wall.at : middle) + dz;
      // Exact lengths keep each doorway as wide as the plan says.
      const w = along ? length : WALL, d = along ? WALL : length;
      const bayDoor = along && wall.inward < 0 && floor.rooms.some(r => r.kind === 'vehicle-bay'
        && Math.abs(r.z1 - wall.at) < 1e-6 && middle > r.x0 && middle < r.x1);
      const fireBay = bayDoor && this.storey === 0 && floor.props.some(p => p.model === 'fire-truck');
      if (fireBay) {
        this.fireBayOpening(floor, wall, x, z, length, dx, dz, height);
        continue;
      }
      this.solids.push({ x, z, w, d });
      this.walls.push({ x, z, w, d });
      if (isBarred(floor.rooms, wall.axis, wall.at, middle)) {
        this.bars(x, z, length, along, height);
        continue;
      }
      this.box('partition', x, 0, z, w, height, d, wallShade(along));
      if (wall.exterior && length > 0.3 && !bayDoor) {
        const inset = wall.inward * (WALL / 2 + 0.003);
        const wx = x + (along ? 0 : inset), wz = z + (along ? inset : 0);
        this.box('window-frame', wx, 0.13, wz, along ? 0.17 : 0.004, 0.13, along ? 0.004 : 0.17, 0xf9f1df);
        this.box('daylight-window', wx + (along ? 0 : wall.inward * 0.003), 0.14, wz + (along ? wall.inward * 0.003 : 0),
          along ? 0.15 : 0.004, 0.11, along ? 0.004 : 0.15, 0xadd9e5);
      }
    }
    this.trimRooms(plan, floor, openings, dx, dz);
    const uncut = floorWalls(floor.rooms, []);
    for (const door of openings) {
      const along = uncut.some(wall => wall.axis === 'x' && Math.abs(wall.at - door.z) < 1e-6
        && door.x > wall.from && door.x < wall.to);
      if (!isBarred(floor.rooms, along ? 'x' : 'z', along ? door.z : door.x, along ? door.x : door.z)) {
        this.box('lintel', door.x + dx, PLAN_DOOR_HEIGHT, door.z + dz,
          along ? door.width : WALL, height - PLAN_DOOR_HEIGHT, along ? WALL : door.width, wallShade(along));
      }
      this.doorFrame(door.x + dx, door.z + dz, door.width, along);
    }
    if (this.storey === 0) {
      const x = street.x + dx, z = street.z + dz;
      this.box('exit-door', x, 0, z - 0.008, street.width, PLAN_DOOR_HEIGHT, 0.012, plan.accent.door);
      this.box('door-handle', x - street.width * 0.35, 0.12, z - 0.02, 0.012, 0.012, 0.012, 0xe8be67);
      this.solids.push({ x, z, w: street.width, d: WALL });
      this.walls.push({ x, z, w: street.width, d: WALL });
    }
    const xs = this.area.flatMap(r => [r.x0, r.x1]), zs = this.area.flatMap(r => [r.z0, r.z1]);
    this.addLights((Math.min(...xs) + Math.max(...xs)) / 2, height, (Math.min(...zs) + Math.max(...zs)) / 2);
    this.addProps(floor.props.map(prop => ({
      ...prop, model: prop.model ?? '', x: prop.x + dx, z: prop.z + dz,
    })), generation, 0x8b7d6b);
    if (plan.floors.length > 1) {
      this.lift = { x: plan.lift.x + dx, z: plan.lift.z + dz };
      this.addLiftPanel(this.lift.x, this.lift.z, height);
    }
    this.show();
  }

  /** A cell front: rails and uprights that can be seen through but not walked through. */
  private bars(x: number, z: number, length: number, along: boolean, height: number): void {
    for (const y of [0, PLAN_DOOR_HEIGHT, height - 0.012]) {
      this.box('bar-rail', x, y, z, along ? length : 0.012, 0.012, along ? 0.012 : length, BARS);
    }
    const count = Math.max(1, Math.round(length / 0.03));
    for (let i = 0; i <= count; i++) {
      const offset = (i / count - 0.5) * length;
      this.box('bar', x + (along ? offset : 0), 0, z + (along ? 0 : offset), 0.006, height, 0.006, BARS);
    }
  }

  private doorFrame(x: number, z: number, width: number, along: boolean): void {
    const depth = WALL + 0.008, jamb = 0.009;
    for (const side of [-1, 1]) {
      const offset = side * (width - jamb) / 2;
      this.box('door-jamb', x + (along ? offset : 0), 0, z + (along ? 0 : offset),
        along ? jamb : depth, PLAN_DOOR_HEIGHT, along ? depth : jamb, TRIM);
    }
    this.box('door-head', x, PLAN_DOOR_HEIGHT - jamb, z, along ? width : depth, jamb, along ? depth : width, TRIM);
  }

  /** Skirting, painted dados and the engine doors, applied to each room's own side of its walls. */
  private trimRooms(plan: FloorPlan, floor: PlanFloor, openings: readonly PlanDoor[], dx: number, dz: number): void {
    for (const room of floor.rooms) {
      for (const wall of floorWalls([room], openings)) {
        const along = wall.axis === 'x';
        const length = wall.to - wall.from - WALL, middle = (wall.from + wall.to) / 2;
        if (length <= 0 || room.kind === 'yard' || isBarred(floor.rooms, wall.axis, wall.at, middle)) continue;
        const face = wall.at + wall.inward * (WALL / 2 + 0.002);
        const x = (along ? middle : face) + dx, z = (along ? face : middle) + dz;
        const strip = (name: string, y: number, h: number, color: number) =>
          this.box(name, x, y, z, along ? length : 0.004, h, along ? 0.004 : length, color);
        if (room.kind === 'vehicle-bay' && along && Math.abs(wall.at - room.z1) < 1e-6) {
          this.engineDoor(room, x, z - 0.003, length, plan.accent.dadoShade);
        } else if (WORK_ROOMS.has(room.kind)) {
          strip('dado', 0, 0.085, along ? plan.accent.dado : plan.accent.dadoShade);
          strip('dado-stripe', 0.085, 0.01, 0xf4eee1);
        } else {
          strip('skirting', 0, 0.022, TRIM);
        }
      }
    }
  }

  /** The closed sectional door the vehicles leave by, seen from inside the bay. */
  private engineDoor(room: PlanRoom, x: number, z: number, length: number, frame: number): void {
    const width = Math.min(length, room.x1 - room.x0) - 0.14;
    if (width <= 0) return;
    const bay = this.bay;
    if (!bay || Math.abs(bay.doorX - x) > 1e-6) {
      this.box('engine-door-frame', x, 0, z, width + 0.04, 0.3, 0.004, frame);
      for (let i = 0; i < 6; i++) {
        const glazed = i === 4;
        this.box(glazed ? 'engine-door-glazing' : 'engine-door-panel', x, 0.004 + i * 0.047, z - 0.004,
          width, 0.043, 0.004, glazed ? 0xadd9e5 : 0xbfc7cb);
      }
      return;
    }
    // Fire bays: the sectional door lifts panel by panel into the header when opened.
    const door = new THREE.Group();
    door.name = 'engine-door';
    this.group.add(door);
    const panel = (name: string, px: number, y: number, pz: number, w: number, h: number, d: number, color: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w * CELL_SIZE, h * CELL_SIZE, d * CELL_SIZE),
        new THREE.MeshBasicMaterial({ color }));
      mesh.name = name;
      mesh.position.set(px * CELL_SIZE, (y + h / 2) * CELL_SIZE, pz * CELL_SIZE);
      door.add(mesh);
      return mesh;
    };
    for (const side of [-1, 1]) {
      panel('engine-door-frame', x + side * (width / 2 + 0.01), 0, z, 0.02, BAY_DOOR_HEIGHT + 0.012, 0.006, frame);
    }
    panel('engine-door-frame', x, BAY_DOOR_HEIGHT, z, width + 0.04, 0.012, 0.006, frame);
    const sections = 6, gap = 0.003;
    const sectionH = (BAY_DOOR_HEIGHT - 0.004) / sections - gap;
    for (let i = 0; i < sections; i++) {
      const glazed = i === 4;
      const mesh = panel(glazed ? 'engine-door-glazing' : 'engine-door-panel', x, 0.002 + i * (sectionH + gap), z - 0.004,
        width, sectionH, 0.004, glazed ? 0xadd9e5 : 0xbfc7cb);
      bay.panels.push({ mesh, baseY: mesh.position.y });
    }
    bay.door = door;
    // A wall switch beside the door, on the bay side.
    const sx = x + width / 2 + 0.06;
    panel('bay-door-switch', sx, 0.1, z - 0.012, 0.018, 0.03, 0.008, 0x3b4248);
    panel('bay-door-switch-button', sx, 0.112, z - 0.017, 0.008, 0.008, 0.004, 0xd32f2f);
    bay.switchX = sx;
  }

  /**
   * The street wall of a fire station's apparatus bay, with the bay door opening cut out of it:
   * piers either side, a header above, and daylight and the driveway apron beyond the threshold.
   */
  private fireBayOpening(floor: PlanFloor, wall: { from: number; to: number }, x: number, z: number, length: number,
    dx: number, dz: number, height: number): void {
    const room = floor.rooms.find(r => r.kind === 'vehicle-bay' && Math.abs(r.z1 + dz - z) < 1e-6)!;
    const cx = (room.x0 + room.x1) / 2 + dx;
    const width = Math.min(length, room.x1 - room.x0) - 0.14;
    const x0 = x - length / 2, x1 = x + length / 2;
    const left = cx - width / 2, right = cx + width / 2;
    const piece = (px: number, y: number, w: number, h: number, solid: boolean) => {
      if (w <= 1e-6 || h <= 1e-6) return;
      this.box('partition', px, y, z, w, h, WALL, wallShade(true));
      this.walls.push({ x: px, z, w, d: WALL });
      if (solid) this.solids.push({ x: px, z, w, d: WALL });
    };
    piece((x0 + left) / 2, 0, left - x0, height, true);
    piece((right + x1) / 2, 0, x1 - right, height, true);
    piece(cx, BAY_DOOR_HEIGHT, width, height - BAY_DOOR_HEIGHT, false);
    // The closed door is solid; it stops blocking once it has lifted clear.
    const doorSolid = { x: cx, z, w: width, d: WALL };
    this.solids.push(doorSolid);
    // Beyond the threshold: the apron, the street and a bright sky.
    const out = z + WALL / 2;
    const slab = (name: string, y: number, h: number, color: number, depth: number, dzOut: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry((width + 1.6) * CELL_SIZE, h * CELL_SIZE, depth * CELL_SIZE),
        new THREE.MeshBasicMaterial({ color }));
      mesh.name = name;
      mesh.position.set(cx * CELL_SIZE, (y + h / 2) * CELL_SIZE, (out + dzOut) * CELL_SIZE);
      this.group.add(mesh);
    };
    slab('bay-outside-apron', -0.03, 0.03, 0x9a9ea2, 0.9, 0.45);
    slab('bay-outside-street', -0.03, 0.03, 0x6a6e72, 0.5, 1.15);
    const backdrop = (name: string, y: number, h: number, color: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry((width + 1.6) * CELL_SIZE, h * CELL_SIZE),
        new THREE.MeshBasicMaterial({ color }));
      mesh.name = name;
      mesh.position.set(cx * CELL_SIZE, y * CELL_SIZE, (out + 1.38) * CELL_SIZE);
      mesh.rotation.y = Math.PI;
      this.group.add(mesh);
    };
    backdrop('bay-outside-sky', 0.57, 1.2, 0xbfe0ee);
    backdrop('bay-outside-buildings', 0.08, 0.16, 0xd9cfc0);
    this.bay = {
      doorX: cx, doorZ: z, doorWidth: width,
      room: { x0: room.x0 + dx, x1: room.x1 + dx, z0: room.z0 + dz, z1: room.z1 + dz },
      open: 0, target: 0, panels: [], door: null, doorSolid, switchX: cx + width / 2 + 0.06, trucks: [],
      planDoor: { x: (room.x0 + room.x1) / 2, z: room.z1 },
    };
  }

  private bayTruck(prop: InteriorProp): void {
    if (!this.bay) return;
    this.bay.trucks.push({
      prop, model: null, solid: prop, x: prop.x, z: prop.z, yaw: -Math.PI / 2,
      home: { x: prop.x, z: prop.z }, halfLength: prop.d / 2, halfWidth: prop.w / 2, height: prop.h,
    });
  }

  /** Solid props block the walker; those naming a model swap their box for it once loaded. */
  private addProps(props: Array<InteriorProp & { color?: number }>, generation: number, accent: number): void {
    const furniture = props.flatMap(raw => {
      const prop = fitFurnitureProp(raw);
      if (prop.solid !== false) this.solids.push(prop);
      if (prop.model === 'fire-truck' && this.storey === 0) this.bayTruck(prop);
      const fallback = this.box(prop.model ? `fallback-${prop.model}` : 'fixture',
        prop.x, prop.y ?? 0, prop.z, prop.w, prop.h, prop.d, prop.color ?? accent);
      return prop.model ? [this.furnish(prop, generation, fallback)] : [];
    });
    this.ready = Promise.all(furniture).then(() => {});
  }

  leave(): void {
    ++this.generation;
    this.resetCutaway();
    for (const light of this.lights) light.visible = false;
    this.entrance = null;
    this.group.visible = false;
  }

  /** Restores all ceiling and wall meshes to fully opaque and visible. */
  resetCutaway(): void {
    this.cutawayMode = 'eyes';
    for (const mesh of this.ceilingMeshes) mesh.visible = true;
    for (const wall of this.wallMeshes) {
      wall.occluded = false;
      wall.opacity = 1;
      const mat = wall.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1;
      mat.transparent = false;
      mat.depthWrite = true;
      wall.mesh.visible = true;
    }
  }

  /**
   * Smart indoor cutaway: hides ceilings only in overhead views and smoothly fades
   * walls standing between the camera and player (with hysteresis so walls never flicker).
   * In first-person ('eyes') mode, every wall and ceiling stays solid.
   */
  updateCutaway(cameraPos: THREE.Vector3, playerPos: THREE.Vector3, mode: InteriorCutawayMode, dt: number): void {
    const entrance = this.entrance;
    if (!entrance) return;
    this.cutawayMode = mode;
    const hideCeilings = mode === 'overhead';
    for (const mesh of this.ceilingMeshes) mesh.visible = !hideCeilings;

    const camX = cameraPos.x / CELL_SIZE - entrance.x;
    const camZ = cameraPos.z / CELL_SIZE - entrance.z;
    const px = playerPos.x / CELL_SIZE - entrance.x;
    const pz = playerPos.z / CELL_SIZE - entrance.z;
    const snap = dt <= 0;
    const alpha = snap ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * CUTAWAY_FADE_RATE);

    for (const wall of this.wallMeshes) {
      let occluded = false;
      if (mode !== 'eyes') {
        const margin = wall.occluded ? CUTAWAY_EXIT_MARGIN : CUTAWAY_ENTER_MARGIN;
        occluded = segmentIntersectsBox(camX, camZ, px, pz, wall.x, wall.z, wall.w / 2, wall.d / 2, margin);
        if (!occluded && mode === 'follow') {
          // Also fade walls/door-jambs right in front of the camera lens (on the camera side of the player)
          // so foreground door frames never block the left/right edges of the viewport.
          const vx = camX - px, vz = camZ - pz;
          const vLenSq = vx * vx + vz * vz;
          if (vLenSq > 1e-6) {
            const wx = wall.x - px, wz = wall.z - pz;
            const along = (wx * vx + wz * vz) / vLenSq;
            if (along > 0.15 && along < 1.35) {
              const distToCam = Math.hypot(
                Math.max(Math.abs(camX - wall.x) - wall.w / 2, 0),
                Math.max(Math.abs(camZ - wall.z) - wall.d / 2, 0),
              );
              const lensMargin = wall.occluded ? 0.34 : 0.28;
              if (distToCam < lensMargin) occluded = true;
            }
          }
        }
      }
      wall.occluded = occluded;
      const target = occluded ? CUTAWAY_GHOST_OPACITY : 1;
      wall.opacity = snap ? target : wall.opacity + (target - wall.opacity) * alpha;
      if (Math.abs(wall.opacity - target) < 0.005) wall.opacity = target;
      const mat = wall.mesh.material as THREE.MeshBasicMaterial;
      const faded = wall.opacity < 0.99;
      if (mat.transparent !== faded) {
        mat.transparent = faded;
        mat.depthWrite = !faded;
        mat.needsUpdate = true;
      }
      mat.opacity = wall.opacity;
      wall.mesh.visible = wall.opacity > 0.04;
    }
  }

  /** Current cutaway mode, for diagnostics and tests. */
  get activeCutawayMode(): InteriorCutawayMode {
    return this.cutawayMode;
  }

  /** Name of the room at world cell coordinates (x, z), when inside a multi-room floor plan. */
  roomNameAt(x: number, z: number): string | null {
    const entrance = this.entrance;
    if (!entrance || !this.rooms.length) return null;
    const lx = x - entrance.x, lz = z - entrance.z;
    const room = this.rooms.find(r => lx >= r.x0 && lx <= r.x1 && lz >= r.z0 && lz <= r.z1);
    return room?.name ?? null;
  }

  blocked(x: number, z: number, radius: number): boolean {
    if (!this.entrance || !this.area.length) return true;
    x -= this.entrance.x; z -= this.entrance.z;
    // Circular footprint check keeps the walker strictly on floor slabs without snagging square corners on doorways.
    const diag = radius * Math.SQRT1_2;
    const samples: ReadonlyArray<readonly [number, number]> = [
      [0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius],
      [diag, diag], [diag, -diag], [-diag, diag], [-diag, -diag],
    ];
    for (const [ox, oz] of samples) {
      if (!this.area.some(r => x + ox >= r.x0 && x + ox <= r.x1 && z + oz >= r.z0 && z + oz <= r.z1)) return true;
    }
    return this.solids.some(o => {
      const dx = Math.max(Math.abs(x - o.x) - o.w / 2, 0);
      const dz = Math.max(Math.abs(z - o.z) - o.d / 2, 0);
      return dx * dx + dz * dz < radius * radius;
    });
  }

  /** World height of the ceiling. */
  get ceiling(): number {
    return this.floor + this.height * CELL_SIZE;
  }

  /** True when a camera at (x, z) is inside the rooms, clear of every wall (furniture may be seen past). */
  inView(x: number, z: number, radius: number): boolean {
    if (!this.entrance || !this.area.length) return false;
    x -= this.entrance.x; z -= this.entrance.z;
    for (const ox of [-radius, 0, radius]) {
      for (const oz of [-radius, 0, radius]) {
        if (!this.area.some(r => x + ox >= r.x0 && x + ox <= r.x1 && z + oz >= r.z0 && z + oz <= r.z1)) return false;
      }
    }
    return !this.walls.some(o => Math.abs(x - o.x) < o.w / 2 + radius && Math.abs(z - o.z) < o.d / 2 + radius);
  }

  entryPosition(): { x: number; z: number } {
    const entrance = this.entrance!;
    const x = entrance.x + (this.plan?.pascal?.door?.x ?? 0);
    for (const z of [0.38, 0.45, 0.5, 0.55, 0.6]) {
      if (!this.blocked(x, entrance.z + z, 0.04)) return { x, z: entrance.z + z };
    }
    return { x: entrance.x, z: entrance.z + 0.38 };
  }

  atExit(x: number, z: number): boolean {
    const doorX = this.plan?.pascal?.door?.x ?? 0;
    return this.storey === 0 && !!this.entrance && Math.hypot(x - this.entrance.x - doorX, z - this.entrance.z - 0.65) < 0.3;
  }

  get storeyId(): string | undefined {
    return this.floors()[this.storey]?.id;
  }

  get storeyName(): string | undefined {
    const floors = this.floors();
    return floors.length > 1 ? floors[this.storey]?.name : undefined;
  }

  liftDestination(x: number, z: number): string | undefined {
    const index = this.liftIndex(x, z);
    return index === undefined ? undefined : this.floors()[index].name;
  }

  takeLift(x: number, z: number): { x: number; z: number } | undefined {
    const next = this.liftIndex(x, z);
    const entrance = this.entrance;
    if (!entrance || next === undefined) return;
    this.enter(entrance, this.floors()[next].id);
    return this.landingPosition();
  }

  landingPosition(): { x: number; z: number } {
    const entrance = this.entrance!;
    return this.lift ? { x: entrance.x + this.lift.x, z: entrance.z + this.lift.z - 0.1 } : this.entryPosition();
  }

  private liftIndex(x: number, z: number): number | undefined {
    const entrance = this.entrance;
    if (!entrance || !this.lift) return;
    const dx = x - entrance.x - this.lift.x;
    const dz = z - entrance.z - this.lift.z;
    const down = this.storey > 0 ? Math.hypot(dx + 0.085, dz) : Infinity;
    const up = this.storey < this.floors().length - 1 ? Math.hypot(dx - 0.085, dz) : Infinity;
    if (Math.min(down, up) >= 0.145) return;
    return this.storey + (down < up ? -1 : 1);
  }

  private addLiftPanel(x: number, z: number, height: number): void {
    const y = Math.min(0.18, height * 0.65);
    this.box('lift-panel', x, y - 0.045, z, 0.245, 0.09, 0.015, 0x35414c);
    for (const direction of [-1, 1]) {
      if (!this.floors()[this.storey + direction]) continue;
      const arrow = new THREE.Mesh(new THREE.CircleGeometry(0.024 * CELL_SIZE, 3, direction > 0 ? Math.PI / 2 : -Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xf3e2a4, side: THREE.DoubleSide }));
      arrow.name = direction > 0 ? 'lift-up' : 'lift-down';
      arrow.position.set((x + direction * 0.085) * CELL_SIZE, y * CELL_SIZE, (z - 0.009) * CELL_SIZE);
      this.group.add(arrow);
    }
  }

  private placeLift(height: number): { x: number; z: number } | null {
    const entrance = this.entrance!;
    const plan = this.plan!;
    const exitX = this.storey === 0 ? plan.pascal?.door?.x : undefined;
    // On the ground floor the lift must be in the same walkable area as the street entrance.
    const street = exitX === undefined ? null : this.entryPosition();
    const step = 0.08;
    const reachable = new Set<string>();
    if (street && !this.blocked(street.x, street.z, 0.05)) {
      const queue = [[0, 0]];
      reachable.add('0,0');
      for (let i = 0; i < queue.length; i++) {
        const [x, z] = queue[i];
        for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nx = x + dx, nz = z + dz;
          const key = `${nx},${nz}`;
          if (reachable.has(key) || this.blocked(street.x + nx * step, street.z + nz * step, 0.055)) continue;
          reachable.add(key);
          queue.push([nx, nz]);
        }
      }
    }
    // Find room to stand next to either control. Start near the front of the floor.
    const preferred = [0.42, -0.42, 0, 0.65, -0.65];
    const positions = new Set(preferred);
    for (let x = -plan.halfWidth + 0.17; x < plan.halfWidth - 0.16; x += 0.16) positions.add(x);
    for (let z = INTERIOR_FRONT - 0.035; z >= plan.back + 0.16; z -= 0.16) {
      for (const x of positions) {
        if (exitX !== undefined && Math.hypot(x - exitX, z - INTERIOR_FRONT) < 0.4) continue;
        const clear = [-0.085, 0, 0.085].every(dx =>
          !this.blocked(entrance.x + x + dx, entrance.z + z - 0.1, 0.07));
        if (!clear) continue;
        if (street) {
          const sx = Math.round((entrance.x + x - street.x) / step);
          const sz = Math.round((entrance.z + z - 0.1 - street.z) / step);
          if (!reachable.has(`${sx},${sz}`)) continue;
        }
        this.addLiftPanel(x, z, height);
        return { x, z };
      }
    }
    return null;
  }

  /** Advances the bay door animation. */
  updateBayDoor(dt: number): void {
    const bay = this.bay;
    if (!bay) return;
    const before = bay.open;
    const step = dt / BAY_DOOR_SECONDS;
    bay.open = bay.target > bay.open ? Math.min(bay.target, bay.open + step) : Math.max(bay.target, bay.open - step);
    if (bay.open === before) return;
    const lift = bay.open * (BAY_DOOR_HEIGHT - 0.012) * CELL_SIZE;
    for (const { mesh, baseY } of bay.panels) {
      mesh.position.y = baseY + lift;
      // Panels that have risen into the header roll out of sight above the opening.
      const h = (mesh.geometry as THREE.BoxGeometry).parameters.height;
      mesh.visible = mesh.position.y - h / 2 < BAY_DOOR_HEIGHT * CELL_SIZE - 0.002;
    }
    const index = this.solids.indexOf(bay.doorSolid);
    if (bay.open >= BAY_DOOR_PASSABLE && index >= 0) this.solids.splice(index, 1);
    if (bay.open < BAY_DOOR_PASSABLE && index < 0) this.solids.push(bay.doorSolid);
  }

  get hasFireBay(): boolean {
    return !!this.bay && !!this.entrance;
  }

  /** 0 closed .. 1 fully open. */
  get bayDoorOpen(): number {
    return this.bay?.open ?? 0;
  }

  get bayDoorOpening(): boolean {
    return !!this.bay && this.bay.target > 0.5;
  }

  toggleBayDoor(): boolean {
    const bay = this.bay;
    if (!bay) return false;
    bay.target = bay.target > 0.5 ? 0 : 1;
    return bay.target > 0.5;
  }

  private local(x: number, z: number): [number, number] {
    return [x - this.entrance!.x, z - this.entrance!.z];
  }

  /** Whether (x, z) is inside the apparatus bay. */
  inFireBay(x: number, z: number): boolean {
    if (!this.bay || !this.entrance) return false;
    const [lx, lz] = this.local(x, z);
    const r = this.bay.room;
    return lx >= r.x0 && lx <= r.x1 && lz >= r.z0 && lz <= r.z1;
  }

  /** The fire engine whose side (x, z) stands beside, close enough to climb in. */
  fireTruckNear(x: number, z: number): BayTruck | null {
    if (!this.bay || !this.entrance) return null;
    const [lx, lz] = this.local(x, z);
    let best: BayTruck | null = null, bestD = Infinity;
    for (const t of this.bay.trucks) {
      const ddx = lx - t.x, ddz = lz - t.z;
      // Model +X (the nose) turned by rotation.y = yaw lands on (cos yaw, -sin yaw).
      const along = ddx * Math.cos(t.yaw) - ddz * Math.sin(t.yaw);
      const across = -(ddx * Math.sin(t.yaw) + ddz * Math.cos(t.yaw));
      const ox = Math.max(Math.abs(along) - t.halfLength, 0), oz = Math.max(Math.abs(across) - t.halfWidth, 0);
      const d = Math.hypot(ox, oz);
      if (d < 0.16 && d < bestD) { best = t; bestD = d; }
    }
    return best;
  }

  /** Near the bay door or its wall switch, on foot. */
  atBayDoorSwitch(x: number, z: number): boolean {
    if (!this.bay || !this.entrance) return false;
    const [lx, lz] = this.local(x, z);
    const bay = this.bay;
    if (Math.hypot(lx - bay.switchX, lz - bay.doorZ) < 0.16) return true;
    return Math.abs(lz - bay.doorZ) < 0.2 && Math.abs(lx - bay.doorX) < bay.doorWidth / 2 + 0.05;
  }

  /** Where the driver climbs in and out: beside the cab door on the truck's left. */
  driverDoorSpot(t: BayTruck): { x: number; z: number } {
    const e = this.entrance!;
    const [lx, lz] = leftOf(t.yaw);
    const cab = t.halfLength * 0.55;
    const fx = Math.cos(t.yaw), fz = -Math.sin(t.yaw);
    const off = t.halfWidth + 0.07;
    const spot = { x: e.x + t.x + lx * off + fx * cab, z: e.z + t.z + lz * off + fz * cab };
    if (!this.blocked(spot.x, spot.z, 0.04)) return spot;
    return { x: e.x + t.x - lx * off + fx * cab, z: e.z + t.z - lz * off + fz * cab };
  }

  /** The left-hand driver's seat in the cab. */
  driverSeat(t: BayTruck): { x: number; z: number; yaw: number } {
    const e = this.entrance!;
    const [lx, lz] = leftOf(t.yaw);
    const fx = Math.cos(t.yaw), fz = -Math.sin(t.yaw);
    const cab = t.halfLength * 0.62;
    return {
      x: e.x + t.x + lx * t.halfWidth * 0.45 + fx * cab,
      z: e.z + t.z + lz * t.halfWidth * 0.45 + fz * cab,
      yaw: t.yaw,
    };
  }

  truckPose(t: BayTruck): { x: number; z: number; yaw: number } {
    const e = this.entrance!;
    return { x: e.x + t.x, z: e.z + t.z, yaw: t.yaw };
  }

  truckHalfLength(t: BayTruck): number {
    return t.halfLength;
  }

  /**
   * Moves a bay engine to (nx, nz, yaw) in walker coordinates. Returns 'door' if something
   * (the closed bay door, a wall or a prop) stopped it, 'out' once its nose reaches the open
   * doorway, else null.
   */
  moveBayTruck(t: BayTruck, nx: number, nz: number, yaw: number): 'door' | 'out' | 'blocked' | null {
    const bay = this.bay!, e = this.entrance!;
    const lx = nx - e.x, lz = nz - e.z;
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const rx = -fz, rz = fx;
    const corners: Array<[number, number]> = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      corners.push([lx + fx * t.halfLength * a + rx * t.halfWidth * b, lz + fz * t.halfLength * a + rz * t.halfWidth * b]);
    }
    const nose = Math.max(...corners.map(c => c[1]));
    const doorPlane = bay.doorZ - WALL / 2;
    const open = bay.open >= BAY_DOOR_PASSABLE;
    const r = bay.room;
    const inside = corners.every(([cx, cz]) => cx > r.x0 + 0.01 && cx < r.x1 - 0.01 && cz > r.z0 + 0.01);
    const hits = this.solids.some(o => o !== t.solid && o !== bay.doorSolid && corners.some(([cx, cz]) =>
      Math.abs(cx - o.x) < o.w / 2 && Math.abs(cz - o.z) < o.d / 2));
    if (!inside || hits) return 'blocked';
    if (nose > doorPlane - 0.002) {
      if (!open) return 'door';
      if (fz > 0.5) return 'out';
      return 'blocked';
    }
    t.x = lx; t.z = lz; t.yaw = yaw;
    this.placeBayTruck(t);
    return null;
  }

  private placeBayTruck(t: BayTruck): void {
    const c = Math.abs(Math.cos(t.yaw)), s = Math.abs(Math.sin(t.yaw));
    t.solid.w = 2 * (t.halfLength * c + t.halfWidth * s);
    t.solid.d = 2 * (t.halfLength * s + t.halfWidth * c);
    t.solid.x = t.x; t.solid.z = t.z;
    if (t.model) {
      t.model.rotation.y = t.yaw;
      t.model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(t.model);
      const center = bounds.getCenter(new THREE.Vector3());
      t.model.position.x += t.x * CELL_SIZE - center.x;
      t.model.position.z += t.z * CELL_SIZE - center.z;
    }
  }

  /** Where the driven engine appears outside: on the apron in front of the bay, facing the street. */
  bayExitPose(): { x: number; z: number; yaw: number } | null {
    const entrance = this.entrance;
    const plan = entrance?.floorPlan;
    if (!entrance || !plan || !this.bay) return null;
    const fx = entrance.fx, fz = entrance.fz;
    const turn = (px: number, pz: number): [number, number] => [px * fz + pz * fx, -px * fx + pz * fz];
    const [sx, sz] = turn(plan.streetDoor.x, plan.streetDoor.z);
    const cx = entrance.x - fx * 0.028 - sx, cz = entrance.z - fz * 0.028 - sz;
    const [bx, bz] = turn(this.bay.planDoor.x, this.bay.planDoor.z);
    // Just outside the portal, nose toward the street.
    const ahead = 0.36;
    return { x: cx + bx + fx * ahead, z: cz + bz + fz * ahead, yaw: Math.atan2(-fz, fx) };
  }

  dispose(): void {
    ++this.generation;
    this.entrance = null;
    this.group.removeFromParent();
    this.clear();
  }
}
