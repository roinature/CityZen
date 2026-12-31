import * as THREE from 'three';
/** Model units per metre: DLC vehicle geometry stays in metres inside its scaled root. */
const UNITS_PER_METRE_SAFE = 1;

/**
 * Moving parts of a DLC vehicle, read from the names of its GLB nodes:
 * - `joint-horse`: everything ahead of the hitch. Its origin is the hinge; the rest of the vehicle bends about it too.
 * - `axle-<n>`: wheels with their origin at the hub. The hub's height is the rolling radius.
 * - `axle-<n>-front`: steering wheels; these also turn with the driver's steering input.
 * A vehicle without such nodes stays one rigid body.
 *
 * Meshes of `joint-horse` with the shape keys `walk0` to `walk<n>`, evenly spaced over one stride, walk as they travel.
 * Their base shape is the standing horse.
 */
const JOINT_NAME = /^(joint-horse|axle-\d+(?:-front)?)$/;

/** Furthest that the horse, and the cart, each turn from the vehicle's own heading. */
export const MAX_HITCH_ANGLE = 0.24;
/** The wheelbase, in world units, for which traffic states its steering angle (see CarManager). */
const STEER_WHEELBASE = 0.22;
/** Length of one stride, as a share of the horse and its shafts. */
const STRIDE = 0.55;
/** Strides per second at most. Traffic outruns a walk, and faster legs would only blur. */
const MAX_CADENCE = 2.2;
/** Speed, in vehicle units per second, from which the horse is in full stride; below it the steps shrink to a stand. */
const FULL_STRIDE_SPEED = 0.8;
/** How quickly the steps grow and shrink, per second. */
const STRIDE_EASE = 7;

export interface VehiclePart { geometry: THREE.BufferGeometry; material: THREE.Material; joint?: string; walk?: number[]; /** Part of a static draft horse or ox (node `draft-horse` / `draft-ox`), bobbed with its gait. */
  draft?: boolean }

/** Nodes holding a draft animal added in front of a wagon. */
const DRAFT_NODE = /^draft-(horse|ox|animal)/;

/** Whether a mesh belongs to a draft animal group. */
export function draftAnimalOf(mesh: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) if (DRAFT_NODE.test(node.name)) return true;
  return false;
}

/**
 * Strides per second of a draft animal covering `speed` metres per second: about 1 at a walk,
 * 1.6 at a trot, 2.2 at a canter and up to 2.8 at a gallop.
 */
export function draftStrideRate(speed: number): number {
  const kmh = Math.abs(speed) * 3.6;
  if (kmh < 0.3) return 0;
  return Math.min(2.8, 0.45 + kmh * 0.075);
}
export interface VehicleJoints {
  /** Origin of each joint in the model's normalized space. */
  origins: Map<string, THREE.Vector3>;
  /** Explicit rolling radius, for wheels whose centres sit above the track contact patch. */
  wheelRadii?: Map<string, number>;
  /** Distance from the hitch to the middle of the horse and of the cart. */
  reach: { horse: number; cart: number };
  /** Distance covered by one cycle of the walk. */
  stride: number;
}

/** The size of a mesh at rest. three.js would add the reach of every shape key. */
export function restBounds(geometry: THREE.BufferGeometry): THREE.Box3 {
  return new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute);
}

/** The shape keys of a mesh's walk, in order, if it has one. */
export function walkFramesOf(mesh: THREE.Mesh): number[] | undefined {
  const frames: number[] = [];
  for (let i = 0; mesh.morphTargetDictionary?.[`walk${i}`] !== undefined; i++) frames.push(mesh.morphTargetDictionary[`walk${i}`]);
  return frames.length > 1 ? frames : undefined;
}

/** The joint that a mesh of the loaded model hangs from, if any. */
export function vehicleJointOf(mesh: THREE.Object3D): THREE.Object3D | undefined {
  for (let node = mesh.parent; node; node = node.parent) if (JOINT_NAME.test(node.name)) return node;
  return undefined;
}

/** Call once the parts are centred; moves each part's geometry into the space of its joint. */
export function prepareVehicleJoints(parts: readonly VehiclePart[], origins: Map<string, THREE.Vector3>, wheelRadii?: Map<string, number>): VehicleJoints | undefined {
  if (!origins.size) return undefined;
  const boxes = { horse: new THREE.Box3(), cart: new THREE.Box3() };
  for (const { geometry, joint } of parts) {
    boxes[joint === 'joint-horse' ? 'horse' : 'cart'].union(restBounds(geometry));
    const origin = joint && origins.get(joint);
    if (origin) geometry.translate(-origin.x, -origin.y, -origin.z);
    geometry.computeBoundingSphere();
    geometry.boundingBox = restBounds(geometry);
  }
  const hinge = origins.get('joint-horse')?.x ?? 0;
  const middle = (box: THREE.Box3) => box.isEmpty() ? 0 : Math.abs((box.min.x + box.max.x) / 2 - hinge);
  return { origins, wheelRadii, reach: { horse: middle(boxes.horse), cart: middle(boxes.cart) }, stride: STRIDE * (boxes.horse.max.x - boxes.horse.min.x) };
}

/** Where the animals in front of a vehicle stand, in world units from its middle. */
export interface DraftTeam { front: number; back: number; halfWidth: number }

function draftTeamOf(parts: readonly VehiclePart[], joints: VehicleJoints | undefined, scale: number): DraftTeam | undefined {
  const box = new THREE.Box3();
  for (const part of parts) {
    if (!part.draft && part.joint !== 'joint-horse') continue;
    const bounds = (part.geometry.boundingBox ?? restBounds(part.geometry)).clone(), origin = part.joint && joints?.origins.get(part.joint);
    box.union(origin ? bounds.translate(origin) : bounds);
  }
  return box.isEmpty() ? undefined
    : { front: box.max.x * scale, back: box.min.x * scale, halfWidth: (box.max.z - box.min.z) / 2 * scale };
}

/**
 * Adds a vehicle's meshes to `root`, sharing geometry and materials between vehicles. With joints, the horse leads into
 * a turn, the cart swings in behind it and the wheels roll. `scale` is the size of the model in the world.
 */
export function assembleVehicle(root: THREE.Group, parts: readonly VehiclePart[], joints: VehicleJoints | undefined, scale: number): void {
  root.userData.draftTeam = draftTeamOf(parts, joints, scale);
  // Static draft animals ride a pivot at their hoof line so they can bob and nod with their gait.
  let draftPivot: THREE.Group | null = null;
  if (parts.some(part => part.draft)) {
    draftPivot = new THREE.Group();
    draftPivot.name = 'draft-gait';
    root.add(draftPivot);
  }
  const add = (parent: THREE.Object3D, part: VehiclePart) => {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    (part.draft && draftPivot ? draftPivot : parent).add(mesh);
    if (part.walk) walkers.push({ weights: mesh.morphTargetInfluences!, frames: part.walk });
  };
  const walkers: Array<{ weights: number[]; frames: number[] }> = [];
  let gaitPhase = 0, gaitAmount = 0;
  /** Bobs and nods the draft animals in time with their strides; still when the vehicle is stopped. */
  const gait = (distance: number, dt: number) => {
    if (!draftPivot || dt <= 0) return;
    const metres = Math.abs(distance) / scale / UNITS_PER_METRE_SAFE;
    const speed = metres / dt;
    const target = Math.min(1, speed / 1.2);
    gaitAmount += (target - gaitAmount) * (1 - Math.exp(-6 * dt));
    if (gaitAmount < 0.003 && !target) gaitAmount = 0;
    gaitPhase = (gaitPhase + draftStrideRate(speed) * dt) % 1;
    const a = gaitPhase * Math.PI * 2;
    // Model units are metres.
    draftPivot.position.y = Math.abs(Math.sin(a)) * 0.07 * gaitAmount;
    draftPivot.rotation.z = Math.sin(a) * 0.035 * gaitAmount;
  };
  if (!joints) {
    for (const part of parts) add(root, part);
    if (draftPivot) root.userData.updateVehicleMotion = (distance: number, _steer: number, dt = 1 / 60) => gait(distance, dt);
    return;
  }
  const hinge = joints.origins.get('joint-horse');
  const cart = new THREE.Group();
  cart.name = 'joint-cart';
  // Its contents keep the vehicle's coordinates, so it holds them back by the hinge's offset.
  const cartBody = new THREE.Group();
  cartBody.name = 'joint-cart-body';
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
  let phase = 0, stepping = 0;
  const walk = (distance: number, dt: number) => {
    const travelled = Math.abs(distance) / scale;
    const target = dt > 0 ? Math.min(1, travelled / dt / FULL_STRIDE_SPEED) : stepping;
    if (!target && !stepping) return;
    stepping += (target - stepping) * (1 - Math.exp(-STRIDE_EASE * dt));
    if (stepping < 0.002 && !target) stepping = 0;
    const strideSpeed = dt > 0 ? travelled / dt / UNITS_PER_METRE_SAFE : 0;
    const cadence = walkers.length ? Math.min(MAX_CADENCE, travelled / Math.max(joints.stride, 1e-6) / Math.max(dt, 1e-6)) : 0;
    // Walking horses keep their stride length; faster gaits step quicker, up to a gallop.
    const rate = Math.max(cadence, Math.min(2.8, draftStrideRate(strideSpeed)));
    phase = (phase + Math.sign(distance) * rate * dt + 1) % 1;
    for (const { weights, frames } of walkers) {
      const at = phase * frames.length, frame = Math.floor(at) % frames.length, blend = at - Math.floor(at);
      weights.fill(0);
      weights[frames[frame]] = stepping * (1 - blend);
      weights[frames[(frame + 1) % frames.length]] = stepping * blend;
    }
  };
  // Signed travel drives everything: a waiting cart keeps its bend and its wheels still, and its horse comes to a stand.
  root.userData.updateVehicleMotion = (distance: number, steer: number, dt = 1 / 60) => {
    walk(distance, dt);
    gait(distance, dt);
    for (const axle of axles) if (axle.name.endsWith('-front')) axle.rotation.y = steer;
    if (!distance) return;
    for (const axle of axles) axle.rotation.z = (axle.rotation.z - distance / ((joints.wheelRadii?.get(axle.name) ?? axle.position.y) * scale)) % (2 * Math.PI);
    if (!horse) return;
    const curvature = Math.tan(steer) / STEER_WHEELBASE;
    // The bend builds up and dies away over about half the length of the vehicle.
    const ease = 1 - Math.exp(-Math.abs(distance) / ((joints.reach.horse + joints.reach.cart) * scale));
    horse.rotation.y += (clamp(curvature * joints.reach.horse * scale) - horse.rotation.y) * ease;
    cart.rotation.y += (clamp(-curvature * joints.reach.cart * scale) - cart.rotation.y) * ease;
  };
}
