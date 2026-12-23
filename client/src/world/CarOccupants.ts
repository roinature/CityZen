import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_SCALE } from './CarScale.js';
import { EXPLORE_HUMAN_HEIGHT } from './HumanScale.js';
import { vehicleCabin } from './VehicleCabins.js';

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
/** The DAF lorry's driving seat (hips), in its own units: the cab is the front tenth of the rig. */
const DAF_SEAT = [.452, .13, .04] as const;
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
  if (current) {
    if (current.parent) return false;
    mesh.add(current);
    return true;
  }
  // Without seats (a motorbike carries its own rider) there is no one to add, ever.
  const layout = layoutOf(mesh);
  if (!layout) {
    mesh.userData.occupants = new THREE.Group();
    mesh.add(mesh.userData.occupants);
    return false;
  }
  tintGlass(mesh);
  const group = new THREE.Group();
  group.name = 'car-occupants';
  const count = Math.min(layout.seats.length, occupantCount(id));
  for (let i = 0; i < count; i++) {
    const seat = layout.seats[i];
    const look = hash(id * 7 + i * 13) % LOOKS;
    const shirt = shirtMaterials[hash(id * 11 + i * 5 + 3) % shirtMaterials.length];
    for (const [geometry, material] of [
      [figureGeometry(seat.role, layout.recline, 'shirt', look), shirt],
      [figureGeometry(seat.role, layout.recline, 'rest', look), restMaterial],
    ] as const) {
      const part = new THREE.Mesh(geometry, material);
      part.name = 'car-occupant';
      part.userData.occupant = true;
      part.position.set(seat.x, seat.y, seat.z);
      part.scale.setScalar(layout.scale);
      group.add(part);
    }
  }
  mesh.userData.occupants = group;
  mesh.add(group);
  return true;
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

function layoutOf(mesh: THREE.Group): Layout | null {
  const key = mesh.userData.vehicleModel as string | undefined;
  if (!key) return null;
  if (layouts.has(key)) return layouts.get(key)!;
  const layout = measureLayout(mesh);
  layouts.set(key, layout);
  return layout;
}

function measureLayout(mesh: THREE.Group): Layout | null {
  let scale = FIGURE_SCALE / ((mesh.userData.trafficScale as number | undefined) ?? CAR_SCALE);
  const cabin = vehicleCabin(mesh);
  if (cabin) {
    // Cabin seats are in world units at the fleet's scale; the driver sits on the side the doors call 1.
    const [x, y, z] = cabin.seat.map(v => v / CAR_SCALE);
    // Low roofs: shrink everyone until their heads clear the top of the glass.
    const glass = glassBounds(mesh, cabin.glass);
    const head = HEAD_TOP * Math.cos(torsoTilt(cabin.recline));
    if (!glass.isEmpty()) scale = Math.min(scale, (glass.max.y - y) * .9 / head);
    const seats: Seat[] = [{ x, y, z, role: 'driver' }, { x, y, z: -z, role: 'passenger' }];
    // The supercar is a two-seater.
    if (mesh.userData.vehicleModel !== 'cheetah') {
      const back = cabin.rear && cabin.frontCenter !== undefined ? cabin.frontCenter - cabin.rear.center : REAR_ROW;
      seats.push({ x: x - back, y: y + .004, z, role: 'passenger' }, { x: x - back, y: y + .004, z: -z, role: 'passenger' });
    }
    return { seats, recline: cabin.recline, scale };
  }
  if (mesh.userData.vehicleModel === 'daf') {
    // The lorry has no cabin of record: its crew sit high up behind the windscreen.
    const [x, y, z] = DAF_SEAT;
    return { seats: [{ x, y, z, role: 'driver' }, { x, y, z: -z, role: 'passenger' }], recline: 0, scale };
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

/** How far back a seated torso leans, as the explorer's does in the same seat. */
function torsoTilt(recline: number): number {
  return Math.atan(recline) - .1;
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
