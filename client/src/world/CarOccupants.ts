import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_SCALE } from './CarScale.js';
import { DAF_TRACTOR_CENTER_X } from './DafTruck.js';
import { draftOfMesh } from './DLCVehicleModels.js';
import { EXPLORE_HUMAN_HEIGHT } from './HumanScale.js';
import { vehicleCabin } from './VehicleCabins.js';
import { seatedWorker } from './people/SeatedWorkers.js';
import { seatedCrowd } from './people/SeatedCrowd.js';
import type { SeatedRole } from './people/SeatedWorkers.js';

/**
 * The people inside ambient traffic: a driver in every car on the road, and
 * now and then a passenger or a back seat full.
 *
 * Every figure is two meshes built from geometry and materials shared by the
 * whole fleet (a shirt, tinted per figure, and the rest, coloured per vertex),
 * so CarBatches draws them with the cars that carry them, a draw call or two
 * for every seated person in town.
 */

/** Figures are modelled in the same units as the explorer's stand-in figure: about 0.21 tall. */
const FIGURE_HEIGHT = .21;
/** Figure units to world units. */
const FIGURE_SCALE = EXPLORE_HUMAN_HEIGHT / FIGURE_HEIGHT;
/** How far behind the front seats the back seat sits, in a car's own units, where its model gives no rear doors. */
const REAR_ROW = .1;
/** Top of a seated figure's head above its hips, in figure units. */
const HEAD_TOP = .12;
/**
 * Maximum figure scale in a wagon's normalized model units (authored in metres): keeps riders
 * proportional to the wagon and its horses when an ambient pack entry scales a long coach down.
 */
const MAX_WAGON_FIGURE_SCALE = 1.75 / FIGURE_HEIGHT;
/** Draft vehicles whose GLB already carries a sculpted charioteer, rider or walker. */
const BAKED_RIDER_VEHICLES = new Set([
  'greek-chariot', 'hoplite-patrol-chariot', 'hire-chariot',
  'yak-caravan', 'noble-pony', 'mounted-guard', 'water-yak',
  'fuel-basket-yak', 'pilgrim-yaks', 'hired-pony', 'timber-yaks',
  // Ming China
  'buffalo-cart', 'mule-carriage', 'scholar-rider', 'imperial-guard', 'water-vat-cart', 'night-soil-cart',
  'passenger-cart', 'timber-cart',
  // Ancient India
  'bullock-cart', 'horse-chariot', 'royal-elephant', 'lancer-guard', 'water-pot-cart', 'sweeper-cart',
  'pilgrim-wagon', 'hired-gig', 'stone-cart',
  // Imperial Ethiopia
  'coffee-caravan', 'salt-caravan', 'emperors-mule', 'horseman', 'guard-rider', 'water-donkeys',
  'sweepers-donkey', 'hired-mule', 'timber-oxen',
]);
/**
 * Driver seat (hips) in normalized GLB space (centered X/Z, bottom Y=0, nose +X) for every
 * animal-drawn wagon, cart, chariot, carriage, coach and sledge shipped in the culture DLC packs.
 */
const WAGON_SEATS: Record<string, readonly [number, number, number]> = {
  // Age of Pyramids
  'egyptian-chariot': [-1.25, 1.1, 0],
  'medjay-chariot': [-1.25, 1.1, 0],
  'hired-chariot': [-1.25, 1.1, 0],
  'stone-sledge': [-0.35, 1.25, 0],
  'stone-block-sledge': [-0.35, 1.25, 0],
  'papyrus-cart': [-0.35, 1.25, 0],
  'nile-water-cart': [-0.35, 1.25, 0],
  'reed-basket-cart': [-0.35, 1.25, 0],
  'nile-passenger-cart': [-0.35, 1.25, 0],
  'imhotep-litter': [-0.35, 1.25, 0],
  'camel-wagon': [-0.4, 1.35, 0],
  // Ancient Greece
  'olive-ox-cart': [-0.44, 1.25, 0],
  'water-amphora-wagon': [-0.1, 1.35, 0],
  'asclepius-healer-wagon': [-0.44, 1.25, 0],
  'agora-handcart-omnibus': [-0.44, 1.25, 0],
  'marble-ox-wagon': [-0.44, 1.25, 0],
  // Edo Japan
  'gissha-oxcart': [0.05, 1.15, 0],
  // Medieval Europe
  'ox-cart': [-0.76, 1.15, 0],
  'raker-refuse-cart': [-0.76, 1.15, 0],
  'masons-timber-wagon': [-0.76, 1.15, 0],
  'noble-carriage': [0.08, 2.2, 0],
  'infirmary-wagon': [0.08, 2.2, 0],
  'hired-carriage': [0.08, 2.2, 0],
  'hay-wagon': [0.07, 1.44, 0],
  'travelling-coach': [0.6, 1.75, 0],
  'town-passenger-wagon': [0.6, 1.75, 0],
  'watch-patrol-cart': [-0.15, 1.55, 0],
  'water-barrel-cart': [-0.09, 1.52, 0],
  // Occupied Europe
  'farm-wagon': [-0.23, 1.42, 0],
  // Polynesian Island
  'coconut-ox-cart': [-0.76, 1.18, 0],
  'tapa-trade-wagon': [-0.25, 1.22, 0],
  'healer-litter-cart': [-0.25, 1.22, 0],
  'village-wagon': [-0.25, 1.22, 0],
  'guardian-patrol-cart': [-0.3, 1.45, 0],
  'water-gourd-cart': [-0.3, 1.45, 0],
  // Imperial Rome
  'chariot': [-1.43, 1.15, 0],
  'praetorian-chariot': [-1.43, 1.15, 0],
  'cisium-hire-cart': [-1.43, 1.15, 0],
  'amphora-cart': [-0.35, 1.28, 0],
  'vigiles-wagon': [-0.35, 1.28, 0],
  'cloaca-cart': [-0.35, 1.28, 0],
  'plaustrum-stone-cart': [-0.35, 1.28, 0],
  'patrician-carriage': [-0.43, 1.22, 0],
  'medicus-cart': [-0.43, 1.22, 0],
  'raeda-omnibus': [-0.43, 1.22, 0],
  // Viking Norse
  'norse-ox-cart': [-0.76, 1.15, 0],
  'midden-cart': [-0.76, 1.15, 0],
  'timber-sledge': [-0.5, 1.25, 0],
  'timber-haul-sledge': [-0.5, 1.25, 0],
  'merchant-wagon': [-0.05, 1.35, 0],
  'healer-wagon': [-0.05, 1.35, 0],
  'passenger-wagon': [-0.05, 1.35, 0],
  'hired-wagon': [-0.05, 1.35, 0],
  'huskarl-patrol-cart': [-0.31, 1.5, 0],
  'water-cask-wagon': [-0.31, 1.52, 0],
  // Wild West
  'conestoga-wagon': [-0.12, 1.7, 0],
  'night-soil-wagon': [-0.12, 1.7, 0],
  'concord-stagecoach': [-0.35, 2.28, 0],
  'passenger-stagecoach': [-0.35, 2.28, 0],
  'buckboard-wagon': [-0.23, 1.42, 0],
  'ambulance-wagon': [-0.23, 1.42, 0],
  'hired-buckboard': [-0.23, 1.42, 0],
  'lumber-wagon': [-0.23, 1.42, 0],
  'overland-coach': [0.6, 1.75, 0],
  'sheriff-buggy': [-1.12, 1.42, 0],
  'water-tanker-wagon': [-0.07, 1.55, 0],
};
/**
 * The DAF lorry's driving seat (hips) in tractor-local units (shifted by -DAF_TRACTOR_CENTER_X):
 * set back behind the steering wheel and down below the windshield sill so the driver's head
 * frames cleanly inside the glass and their legs/feet stay tucked inside the cab footwell.
 * The cab is left-hand drive: the driver sits on the vehicle's left (-Z), the passenger on +Z.
 */
const DAF_SEAT = [.416 - DAF_TRACTOR_CENTER_X, .106, -.038] as const;
/** Scale of the wrapper every service vehicle is drawn in (see createServiceVehicleMesh). */
const SERVICE_SCALE = .9;
/**
 * Service vehicles, by model: the driver's seat (hips) and the top of the cabin
 * glass in the wrapper's units, and how many ride up front. A cab and a bus
 * carry only their driver; their passengers are real ones. The fire engine
 * has none: its windows are painted on, so no one could be seen inside.
 * A crew are the same workers who get out at the scene (see WorkerFigures); a cab,
 * bus or lorry has its own driver.
 */
const SERVICE_SEATS: Record<string, { seat: readonly [number, number, number]; roof: number; crew: number; solid?: boolean; worker?: SeatedRole }> = {
  police: { seat: [-.011, .037, -.04], roof: .134, crew: 2, worker: 'police' },
  taxi: { seat: [-.002, .037, -.034], roof: .107, crew: 1, solid: true, worker: 'taxi' },
  ambulance: { seat: [.15, .1, -.06], roof: .236, crew: 2, solid: true, worker: 'medical' },
  garbage: { seat: [.2, .118, -.06], roof: .236, crew: 2, solid: true, worker: 'construction' },
  default: { seat: [.26, .1, -.07], roof: .23, crew: 1, solid: true, worker: 'bus' },
};
/**
 * A solid body (one with no cab modelled inside) hides anyone seated in it, so
 * its windows are drawn as a mask: the panes clear the frame's alpha where they
 * show, the people are drawn nearer the camera by up to SEEN_DEPTH but only
 * where alpha was cleared, and the panes put alpha back. The tinted glass then
 * goes over them as usual.
 */
const SEEN_DEPTH = .15;
const MASK_ORDER = 10;
const SEEN_ORDER = 11;
const UNMASK_ORDER = 12;

/** Leaves colour as it is and sets alpha to `alpha` wherever a pane shows. */
function maskMaterial(alpha: 0 | 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    name: alpha ? 'cab-window-unmask' : 'cab-window-mask',
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: alpha ? THREE.OneFactor : THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
    // The panes of a solid body lie flush with its paint.
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}
const windowMask = maskMaterial(0);
const windowUnmask = maskMaterial(1);

/** A person's material as seen through a solid body's window mask (see above). */
const seenThrough = new Map<THREE.Material, THREE.Material>();
function seenThroughMaterial(material: THREE.MeshStandardMaterial): THREE.Material {
  let seen = seenThrough.get(material);
  if (seen) return seen;
  const copy = material.clone();
  copy.name = `${material.name}-seen-through`;
  copy.blending = THREE.CustomBlending;
  copy.blendEquation = THREE.AddEquation;
  copy.blendSrc = THREE.OneMinusDstAlphaFactor; copy.blendDst = THREE.DstAlphaFactor;
  copy.blendSrcAlpha = THREE.ZeroFactor; copy.blendDstAlpha = THREE.OneFactor;
  copy.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec3 towardEye = isOrthographic ? vec3(0.0, 0.0, 1.0) : -normalize(mvPosition.xyz);
      vec4 nearer = projectionMatrix * vec4(mvPosition.xyz + towardEye * ${SEEN_DEPTH.toFixed(3)}, 1.0);
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;`);
  };
  copy.customProgramCacheKey = () => 'seen-through';
  seenThrough.set(material, seen = copy);
  return seen;
}

/** Opacity of tinted cabin glass, dark but enough to make out who is inside. */
const GLASS_OPACITY = .42;

const SHIRTS = [0x2f6fb0, 0xc2453a, 0x3c8d5a, 0xe0a23a, 0x6b4fa0, 0x2d2f33, 0xe8e4da, 0x8a2f4f, 0x4f8fa8, 0xb86b3a];
const SKINS = [0xf1c7a5, 0xd9a77f, 0xb8845a, 0x8d5b3c, 0x5e3b27];
const HAIRS = [0x1d1611, 0x3a2a1f, 0x6e4a2a, 0xb8925a, 0x8f8a84, 0x2a1d17];
const TROUSERS = [0x30353d, 0x2b3550, 0x4a3e32, 0x3d3d3d];
/** Distinct looks for the skin, hair and trousers; shirts vary on their own. */
const LOOKS = 8;

type Role = 'driver' | 'passenger';

interface Seat { x: number; y: number; z: number; role: Role }

/** Seats of a model in its own units, front row first: driver, front passenger, then the back. */
interface Layout {
  seats: Seat[];
  recline: number;
  /** Figure units to the model's own units, which its traffic scale makes world units. */
  scale: number;
  /** A fixed crew, in place of a random number of passengers. */
  crew?: number;
  /** The body is solid behind its glass: the windows are cut through to show who is inside. */
  solid?: boolean;
  /** A service crew, seated as the workers they are rather than as passers-by. */
  worker?: SeatedRole;
}

const layouts = new Map<string, Layout | null>();
const geometries = new Map<string, THREE.BufferGeometry>();
const shirtMaterials = SHIRTS.map(color => {
  const material = new THREE.MeshStandardMaterial({ color, roughness: .85, name: 'occupant-shirt' });
  material.userData.paint = true; // One shirt batch, tinted per figure: see CarBatches.
  return material;
});
const restMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, name: 'occupant' });
const tinted = new WeakSet<THREE.Material>();

/**
 * Seat the people a car carries, or empty it: `occupied` is false for a parked,
 * player-driven or otherwise driverless car. `id` keeps the same people in the
 * same car, however often its model is swapped. True when who is aboard
 * changed, so a batched car must be gathered again.
 */
export function syncCarOccupants(mesh: THREE.Group, id: number, occupied: boolean): boolean {
  const current = mesh.userData.occupants as THREE.Group | undefined;
  if (!occupied) {
    if (!current?.parent) return false;
    current.removeFromParent();
    return true;
  }
  // A DLC service or construction wagon waits until its GLB body has swapped in for the placeholder.
  const host = occupantHost(mesh);
  if (!host) return false;
  // A service vehicle's detailed body arrives after it is on the road, with glass of its own.
  if (mesh.userData.tintedFor !== mesh.name) {
    mesh.userData.tintedFor = mesh.name;
    tintGlass(mesh);
    if (layoutOf(mesh)?.solid) maskWindows(mesh);
  }
  if (current) {
    if (current.parent) return false;
    host.add(current);
    return true;
  }
  // Without seats (a motorbike carries its own rider) there is no one to add, ever.
  const layout = layoutOf(mesh);
  if (!layout) {
    mesh.userData.occupants = new THREE.Group();
    host.add(mesh.userData.occupants);
    return false;
  }
  // A crew's own figures, or the sidewalk crowd's people for everyone else, load on first use:
  // until then the car waits empty, and if they never come, the stand-in figures take the seats.
  const crew = layout.worker ? seatedWorker(layout.worker, FIGURE_HEIGHT) : undefined;
  const crowd = layout.worker ? undefined : seatedCrowd(FIGURE_HEIGHT);
  if (layout.worker ? !crew : !crowd) return false;
  const group = new THREE.Group();
  group.name = 'car-occupants';
  group.userData.sharedOccupants = true;
  const count = Math.min(layout.seats.length, layout.crew ?? occupantCount(id));
  for (let i = 0; i < count; i++) {
    const seat = layout.seats[i];
    if (crew && crew !== 'failed') {
      for (const { geometry, material } of crew[seat.role]) addPart(group, layout, seat, geometry, material);
      continue;
    }
    if (crowd && crowd !== 'failed' && crowd.adults.length) {
      // Adults up front; now and then a child in the back. No one sits beside their double.
      const child = i >= 2 && crowd.children.length > 0 && hash(id * 19 + i * 7) % 100 < 40;
      const pool = child ? crowd.children : crowd.adults;
      const { geometry, material } = pool[(hash(id * 23 + 1) + i * 5) % pool.length][seat.role];
      addPart(group, layout, seat, geometry, material);
      continue;
    }
    const look = hash(id * 7 + i * 13) % LOOKS;
    const shirt = shirtMaterials[hash(id * 11 + i * 5 + 3) % shirtMaterials.length];
    for (const [geometry, material] of [
      [figureGeometry(seat.role, layout.recline, 'shirt', look), shirt],
      [figureGeometry(seat.role, layout.recline, 'rest', look), restMaterial],
    ] as const) addPart(group, layout, seat, geometry, material);
  }
  mesh.userData.occupants = group;
  host.add(group);
  return true;
}

function addPart(group: THREE.Group, layout: Layout, seat: Seat, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): void {
  const part = new THREE.Mesh(geometry, layout.solid ? seenThroughMaterial(material) : material);
  part.name = 'car-occupant';
  part.userData.occupant = true;
  part.position.set(seat.x, seat.y, seat.z);
  part.scale.setScalar(layout.scale);
  if (layout.solid) part.renderOrder = SEEN_ORDER;
  group.add(part);
}

/** Take the people out before a car's own parts are disposed of: their geometry is shared by the fleet. */
export function detachCarOccupants(mesh: THREE.Group): void {
  (mesh.userData.occupants as THREE.Group | undefined)?.removeFromParent();
  mesh.userData.occupants = undefined;
}

/** Driver alone most often; sometimes a passenger, now and then a full car. */
function occupantCount(id: number): number {
  const roll = hash(id * 31 + 17) % 100;
  return roll < 52 ? 1 : roll < 80 ? 2 : roll < 92 ? 3 : 4;
}

function hash(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

function findDlcBody(mesh: THREE.Group): THREE.Group | null {
  if (mesh.userData.isDlcVehicle) return mesh;
  for (const child of mesh.children) {
    if (child instanceof THREE.Group && child.userData.isDlcVehicle) return child;
  }
  return null;
}

/** Where a vehicle's occupants attach: inside `joint-cart-body` so riders bend with an articulated wagon. */
function occupantHost(mesh: THREE.Group): THREE.Object3D | null {
  if (!draftOfMesh(mesh)) return mesh;
  const body = findDlcBody(mesh);
  if (!body) return null;
  return body.getObjectByName('joint-cart-body') ?? body;
}

function layoutOf(mesh: THREE.Group): Layout | null {
  if (draftOfMesh(mesh)) {
    const body = findDlcBody(mesh);
    if (!body) return null;
    const rawId = (body.userData.dlcVehicleId ?? mesh.userData.dlcVehicleId ?? mesh.name) as string;
    const trafficScale = (body.userData.trafficScale ?? mesh.userData.trafficScale ?? CAR_SCALE) as number;
    const key = `draft:${rawId}:${trafficScale.toFixed(5)}`;
    if (layouts.has(key)) return layouts.get(key)!;
    const layout = measureDraftLayout(body, rawId, trafficScale);
    layouts.set(key, layout);
    return layout;
  }
  const key = mesh.userData.vehicleModel as string | undefined;
  if (!key) return null;
  if (layouts.has(key)) return layouts.get(key)!;
  const layout = measureLayout(mesh);
  layouts.set(key, layout);
  return layout;
}

function measureDraftLayout(body: THREE.Group, rawId: string, trafficScale: number): Layout | null {
  const bareId = rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : rawId;
  if (BAKED_RIDER_VEHICLES.has(bareId)) return null;
  const seat = WAGON_SEATS[bareId] ?? fallbackWagonSeat(body);
  const scale = Math.min(FIGURE_SCALE / trafficScale, MAX_WAGON_FIGURE_SCALE);
  return {
    seats: [{ x: seat[0], y: seat[1], z: seat[2], role: 'driver' }],
    recline: 0,
    scale,
    crew: 1,
  };
}

/** Places a driver near the front of an unknown custom draft wagon's cart body, behind its draft animal. */
function fallbackWagonSeat(body: THREE.Group): readonly [number, number, number] {
  const box = new THREE.Box3();
  const partBox = new THREE.Box3();
  body.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const mat4 = new THREE.Matrix4();
  body.traverse(node => {
    if (!(node instanceof THREE.Mesh) || node.name === 'contact-shadow' || node.userData.occupant) return;
    for (let p: THREE.Object3D | null = node; p && p !== body; p = p.parent) {
      if (p.name === 'joint-horse' || p.name === 'draft-gait') return;
    }
    node.geometry.boundingBox ?? node.geometry.computeBoundingBox();
    if (!node.geometry.boundingBox) return;
    mat4.multiplyMatrices(toBody, node.matrixWorld);
    partBox.copy(node.geometry.boundingBox).applyMatrix4(mat4);
    box.union(partBox);
  });
  if (box.isEmpty()) return [-0.3, 1.25, 0];
  const x = THREE.MathUtils.lerp(box.min.x, box.max.x, 0.72);
  const y = Math.min(Math.max(box.max.y * 0.65, 1.05), 2.1);
  return [x, y, 0];
}

function measureLayout(mesh: THREE.Group): Layout | null {
  let scale = FIGURE_SCALE / ((mesh.userData.trafficScale as number | undefined) ?? CAR_SCALE);
  const cabin = vehicleCabin(mesh);
  if (cabin) {
    // Cabin seats are in world units at the fleet's scale. Left-hand drive: the driver sits on the
    // vehicle's left (-Z), whichever side the cabin table's lateral offset was written with.
    const [x, y, across] = cabin.seat.map(v => v / CAR_SCALE);
    const z = -Math.abs(across);
    // Low roofs: shrink everyone until their heads clear the top of the glass.
    const glass = glassBounds(mesh, cabin.glass);
    // The crowd's people sit upright, however far the seat reclines.
    const head = HEAD_TOP;
    if (!glass.isEmpty()) scale = Math.min(scale, (glass.max.y - y) * .9 / head);
    const seats: Seat[] = [{ x, y, z, role: 'driver' }, { x, y, z: -z, role: 'passenger' }];
    // The supercar is a two-seater.
    if (mesh.userData.vehicleModel !== 'cheetah') {
      const back = cabin.rear && cabin.frontCenter !== undefined ? cabin.frontCenter - cabin.rear.center : REAR_ROW;
      seats.push({ x: x - back, y: y + .004, z, role: 'passenger' }, { x: x - back, y: y + .004, z: -z, role: 'passenger' });
    }
    return { seats, recline: cabin.recline, scale };
  }
  const service = SERVICE_SEATS[mesh.userData.vehicleModel as string];
  if (service) {
    // Service bodies sit in a wrapper at their own scale; their seats are in its units.
    const [x, y, z] = service.seat;
    const fitted = Math.min(FIGURE_SCALE / SERVICE_SCALE, (service.roof - y) * .9 / HEAD_TOP);
    const seats: Seat[] = [{ x, y, z, role: 'driver' }, { x, y, z: -z, role: 'passenger' }];
    return { seats, recline: 0, scale: fitted, crew: service.crew, solid: service.solid, worker: service.worker };
  }
  if (mesh.userData.vehicleModel === 'daf') {
    // The lorry has no cabin of record: its crew sit high up behind the windscreen.
    const [x, y, z] = DAF_SEAT;
    return { seats: [{ x, y, z, role: 'driver' }, { x, y, z: -z, role: 'passenger' }], recline: 0, scale, worker: 'delivery' };
  }
  return null;
}

/** Where a model's cabin glass (material `name`) is, in its own units. */
function glassBounds(mesh: THREE.Group, name: string): THREE.Box3 {
  const glass = new THREE.Box3();
  mesh.updateMatrixWorld(true);
  const toLocal = mesh.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  mesh.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
    if (node.material.name !== name) return;
    node.geometry.boundingBox ?? node.geometry.computeBoundingBox();
    box.copy(node.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, node.matrixWorld));
    glass.union(box);
  });
  return glass;
}

/**
 * How far back a seated torso leans, as the explorer's does in the same seat,
 * short of a supercar's full recline, which would put the head through its sloping roof.
 */
function torsoTilt(recline: number): number {
  return Math.min(Math.atan(recline) - .1, .45);
}

/** Let the people inside show through dark cabin glass. The material is shared by every car of a model. */
function tintGlass(mesh: THREE.Group): void {
  const name = vehicleCabin(mesh)?.glass;
  mesh.traverse(node => {
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
    const material = node.material as THREE.MeshStandardMaterial;
    if (tinted.has(material) || (name ? material.name !== name : !/glass|window/i.test(material.name))) return;
    tinted.add(material);
    if (material.transparent && material.opacity < 1) return;
    material.transparent = true;
    material.opacity = GLASS_OPACITY;
    material.needsUpdate = true;
  });
}

/** Draw each pane of a solid body's glass as the mask its people are seen through. */
function maskWindows(mesh: THREE.Group): void {
  const panes: THREE.Mesh[] = [];
  mesh.traverse(node => {
    if (node instanceof THREE.Mesh && !Array.isArray(node.material) && /glass|window/i.test(node.material.name)) panes.push(node);
  });
  for (const pane of panes) {
    for (const [material, order] of [[windowMask, MASK_ORDER], [windowUnmask, UNMASK_ORDER]] as const) {
      const mask = new THREE.Mesh(pane.geometry, material);
      mask.name = 'cab-window-mask';
      mask.renderOrder = order;
      mask.userData.occupant = true;
      pane.add(mask);
    }
  }
}

/**
 * One seated figure's shirt or everything else, hips at the origin, facing +X
 * (each car's nose), in figure units. A driver's hands are on the wheel; a
 * passenger's rest in their lap.
 */
function figureGeometry(role: Role, recline: number, part: 'shirt' | 'rest', look: number): THREE.BufferGeometry {
  const key = `${role}:${recline}:${part}:${part === 'rest' ? look : 0}`;
  let geometry = geometries.get(key);
  if (geometry) return geometry;

  const skin = new THREE.Color(SKINS[look % SKINS.length]);
  const hair = new THREE.Color(HAIRS[(look * 5 + 1) % HAIRS.length]);
  const trousers = new THREE.Color(TROUSERS[(look * 3 + 2) % TROUSERS.length]);
  const shoe = new THREE.Color(0x1d1d1f);
  const shirts: THREE.BufferGeometry[] = [], rest: THREE.BufferGeometry[] = [];
  const box = (into: THREE.BufferGeometry[], w: number, h: number, d: number, at: THREE.Matrix4, color?: THREE.Color) => {
    const piece = new THREE.BoxGeometry(w, h, d).applyMatrix4(at);
    if (color) {
      const colors = new Float32Array(piece.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
      piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    into.push(piece);
  };
  const m = () => new THREE.Matrix4();
  const translate = (x: number, y: number, z = 0) => m().makeTranslation(x, y, z);
  const turn = (angle: number) => m().makeRotationZ(angle);

  // Torso, leaning as the explorer does in the same seat.
  const torso = turn(torsoTilt(recline));
  box(shirts, .038, .075, .064, m().multiplyMatrices(torso, translate(0, .035)));
  box(rest, .034, .036, .032, m().multiplyMatrices(torso, translate(0, .093)), skin);
  box(rest, .036, .012, .034, m().multiplyMatrices(torso, translate(-.002, .114)), hair);
  box(rest, .008, .03, .034, m().multiplyMatrices(torso, translate(-.016, .1)), hair);

  // Arms from the shoulders: a driver's reach for the wheel, a passenger's hands in the lap.
  const [upper, lower] = role === 'driver' ? [1.0, .55] : [.3, 1.05];
  for (const side of [-1, 1]) {
    const shoulder = m().multiplyMatrices(torso, translate(0, .065, side * .04));
    const arm = m().multiplyMatrices(shoulder, turn(upper));
    box(shirts, .018, .035, .018, m().multiplyMatrices(arm, translate(0, -.0175)));
    const forearm = m().multiplyMatrices(arm, m().multiplyMatrices(translate(0, -.035), turn(lower)));
    box(shirts, .018, .035, .018, m().multiplyMatrices(forearm, translate(0, -.0175)));
    box(rest, .016, .014, .016, m().multiplyMatrices(forearm, translate(0, -.037)), skin);

    // Thighs along the seat, shins down into the footwell.
    box(rest, .0425, .026, .026, translate(.02125, 0, side * .017), trousers);
    box(rest, .026, .0425, .026, translate(.0425, -.02125, side * .017), trousers);
    box(rest, .04, .012, .026, translate(.0495, -.0415, side * .017), shoe);
  }

  const pieces = part === 'shirt' ? shirts : rest;
  geometry = mergeGeometries(pieces)!;
  for (const piece of [...shirts, ...rest]) piece.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometries.set(key, geometry);
  return geometry;
}
