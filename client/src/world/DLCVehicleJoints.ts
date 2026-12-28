import * as THREE from 'three';

/**
 * Moving parts of a DLC vehicle, read from the names of its GLB nodes:
 * - `joint-horse`: everything ahead of the hitch. Its origin is the hinge; the rest of the vehicle bends about it too.
 * - `axle-<n>`: a pair of wheels, with its origin at the hub. The hub's height is the radius.
 * A vehicle without such nodes stays one rigid body.
 */
const JOINT_NAME = /^(joint-horse|axle-\d+)$/;

/** Furthest that the horse, and the cart, each turn from the vehicle's own heading. */
export const MAX_HITCH_ANGLE = 0.24;
/** The wheelbase, in world units, for which traffic states its steering angle (see CarManager). */
const STEER_WHEELBASE = 0.22;

export interface VehiclePart { geometry: THREE.BufferGeometry; material: THREE.Material; joint?: string }
export interface VehicleJoints {
  /** Origin of each joint in the model's normalized space. */
  origins: Map<string, THREE.Vector3>;
  /** Distance from the hitch to the middle of the horse and of the cart. */
  reach: { horse: number; cart: number };
}

/** The joint that a mesh of the loaded model hangs from, if any. */
export function vehicleJointOf(mesh: THREE.Object3D): THREE.Object3D | undefined {
  for (let node = mesh.parent; node; node = node.parent) if (JOINT_NAME.test(node.name)) return node;
  return undefined;
}

/** Call once the parts are centred; moves each part's geometry into the space of its joint. */
export function prepareVehicleJoints(parts: readonly VehiclePart[], origins: Map<string, THREE.Vector3>): VehicleJoints | undefined {
  if (!origins.size) return undefined;
  const boxes = { horse: new THREE.Box3(), cart: new THREE.Box3() };
  for (const { geometry, joint } of parts) {
    geometry.computeBoundingBox();
    boxes[joint === 'joint-horse' ? 'horse' : 'cart'].union(geometry.boundingBox!);
    const origin = joint && origins.get(joint);
    if (origin) geometry.translate(-origin.x, -origin.y, -origin.z);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  const hinge = origins.get('joint-horse')?.x ?? 0;
  const middle = (box: THREE.Box3) => box.isEmpty() ? 0 : Math.abs((box.min.x + box.max.x) / 2 - hinge);
  return { origins, reach: { horse: middle(boxes.horse), cart: middle(boxes.cart) } };
}

/**
 * Adds a vehicle's meshes to `root`, sharing geometry and materials between vehicles. With joints, the horse leads into
 * a turn, the cart swings in behind it and the wheels roll. `scale` is the size of the model in the world.
 */
export function assembleVehicle(root: THREE.Group, parts: readonly VehiclePart[], joints: VehicleJoints | undefined, scale: number): void {
  const add = (parent: THREE.Object3D, part: VehiclePart) => {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  if (!joints) {
    for (const part of parts) add(root, part);
    return;
  }
  const hinge = joints.origins.get('joint-horse');
  const cart = new THREE.Group();
  cart.name = 'joint-cart';
  // Its contents keep the vehicle's coordinates, so it holds them back by the hinge's offset.
  const cartBody = new THREE.Group();
  if (hinge) {
    cart.position.copy(hinge);
    cartBody.position.copy(hinge).negate();
  }
  cart.add(cartBody);
  root.add(cart);
  const pivots = new Map<string, THREE.Group>();
  for (const [name, origin] of joints.origins) {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.copy(origin);
    (name === 'joint-horse' ? root : cartBody).add(pivot);
    pivots.set(name, pivot);
  }
  for (const part of parts) add((part.joint && pivots.get(part.joint)) || cartBody, part);

  const horse = pivots.get('joint-horse');
  const axles = [...pivots].filter(([name]) => name !== 'joint-horse').map(([, pivot]) => pivot);
  const clamp = (angle: number) => Math.max(-MAX_HITCH_ANGLE, Math.min(MAX_HITCH_ANGLE, angle));
  // Signed travel drives everything: a waiting cart keeps its bend and its wheels still.
  root.userData.updateVehicleMotion = (distance: number, steer: number) => {
    if (!distance) return;
    for (const axle of axles) axle.rotation.z = (axle.rotation.z - distance / (axle.position.y * scale)) % (2 * Math.PI);
    if (!horse) return;
    const curvature = Math.tan(steer) / STEER_WHEELBASE;
    // The bend builds up and dies away over about half the length of the vehicle.
    const ease = 1 - Math.exp(-Math.abs(distance) / ((joints.reach.horse + joints.reach.cart) * scale));
    horse.rotation.y += (clamp(curvature * joints.reach.horse * scale) - horse.rotation.y) * ease;
    cart.rotation.y += (clamp(-curvature * joints.reach.cart * scale) - cart.rotation.y) * ease;
  };
}
