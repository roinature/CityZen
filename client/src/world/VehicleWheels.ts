import * as THREE from 'three';
import { POLICE_CAR_SCALE, TAXI_SCALE } from './CarScale.js';

interface WheelSpec { x: number; y: number; z: number; radius: number; width: number; front: boolean }
interface Wheel { steering: THREE.Group; spinner: THREE.Group; radius: number; front: boolean }
export type WheelModel = 'pickup' | 'cheetah' | 'mini' | 'civic' | 'fiesta' | 'kansai' | 'kawasaki' | 'ridgeback' | 'longhaul' | 'gigant' | 'daf' | 'daf-trailer' | 'police' | 'fire' | 'taxi' | 'ambulance' | 'garbage';
interface Layout { wheels: WheelSpec[]; materials: RegExp; roundOnly?: RegExp }
const axle = (x: number, y: number, z: number, radius: number, width: number, front: boolean): WheelSpec[] =>
  [-1, 1].map(side => ({ x, y, z: z * side, radius, width, front }));
const scaled = (k: number, wheels: WheelSpec[]): WheelSpec[] =>
  wheels.map(w => ({ ...w, x: w.x * k, y: w.y * k, z: w.z * k, radius: w.radius * k, width: w.width * k }));
// Measured in each factory's baked geometry coordinates; rolling accounts for instance scale.
const layouts: Record<WheelModel, Layout> = {
  pickup: { wheels: [...axle(.1795, .0393, .078, .0395, .032, true), ...axle(-.1628, .0393, .078, .0395, .032, false)], materials: /^pickup-(rubber|chrome)$/ },
  cheetah: { wheels: [...axle(.14285, .03732, .101, .0374, .04, true), ...axle(-.14945, .03732, .106, .0374, .04, false)], materials: /^cheetah-(chrome|details)$/, roundOnly: /details/ },
  mini: { wheels: [...axle(.1597, .04793, .092, .048, .07, true), ...axle(-.16374, .04793, .092, .048, .07, false)], materials: /^mini-(rubber|chrome|black|rim-badge)$/, roundOnly: /black/ },
  civic: { wheels: [...axle(.1577, .0377, .100, .038, .034, true), ...axle(-.1658, .0377, .100, .038, .034, false)], materials: /^civic-(rubber|rim|chrome)$/ },
  fiesta: { wheels: [...axle(.15443, .03802, .097, .038, .03, true), ...axle(-.17132, .0379, .097, .038, .03, false)], materials: /^fiesta-(llanta|FIESTA_rin|disk)$/ },
  kansai: { wheels: [...axle(.1265, .0483, .106, .0485, .06, true), ...axle(-.148, .0483, .106, .0485, .06, false)], materials: /^kansai-wheels_and_bottom$/, roundOnly: /./ },
  // The replacement Ninja GLB: tyre centres measured on the loaded (x0.28) geometry.
  // Turned half a circle with the model (see KawasakiNinja.ts): the steering front wheel is now at +X.
  kawasaki: { wheels: [{ x: .1013, y: .0372, z: -.001, radius: .0408, width: .055, front: true }, { x: -.0947, y: .0380, z: -.0035, radius: .0415, width: .055, front: false }], materials: /^Ninja (black rubber and seat|alloy wheels and forks)$/ },
  // Axles from the model's manifest, x0.28 as loaded.
  ridgeback: { wheels: [{ x: .0999, y: .0405, z: 0, radius: .0402, width: .03, front: true }, { x: -.0956, y: .0399, z: 0, radius: .0396, width: .03, front: false }], materials: /^ridgeback-(tyre|rim|disc)$/ },
  longhaul: { wheels: [{ x: .1023, y: .0379, z: 0, radius: .0377, width: .03, front: true }, { x: -.0804, y: .0368, z: 0, radius: .0366, width: .03, front: false }], materials: /^longhaul-(tyre|rim|disc)$/ },
  gigant: { wheels: [{ x: .0838, y: .0562, z: 0, radius: .0562, width: .03, front: true }, { x: -.0838, y: .0562, z: 0, radius: .0562, width: .03, front: false }], materials: /^(Tires|Rims|Rims2|Flat_black\.glossy|Flat_black|Material\.005|gigantDecal2|GIGANTLOGO\.001|blackdecal2|glossycolor|levers)$/ },
  // DAF XF tractor (centred at x = 0 after shifting by -0.323): front steer axle + rear drive dualies.
  daf: { wheels: [
    ...axle(.0945, .0325, .0643, .0325, .022, true),
    { x: -.1187, y: .0325, z: -.0643, radius: .0325, width: .022, front: false },
    { x: -.1187, y: .0325, z: -.0424, radius: .0325, width: .022, front: false },
    { x: -.1187, y: .0325, z: .0643, radius: .0325, width: .022, front: false },
    { x: -.1187, y: .0325, z: .0424, radius: .0325, width: .022, front: false },
  ], materials: /^daf-rubber$/, roundOnly: /./ },
  // DAF XF semi-trailer tri-axle in trailerPivot coordinates (origin at fifth-wheel kingpin).
  'daf-trailer': { wheels: [
    ...[-.3858, -.4638, -.5418].flatMap(x => axle(x, -.0369, .0614, .0341, .022, false)),
  ], materials: /^daf-rubber$/, roundOnly: /./ },
  // police-car.glb measurements, scaled as PoliceCar bakes it.
  police: { wheels: scaled(POLICE_CAR_SCALE, [...axle(.168, .038, .104, .038, .032, true), ...axle(-.164, .038, .104, .038, .032, false)]), materials: /^police-(tyre|rim|hub|brake)$/ },
  // img2threejs-taxi bake.json wheel centres (unit length), scaled as Taxi bakes it.
  taxi: { wheels: scaled(TAXI_SCALE, [...axle(.30185, .06295, .14596, .06295, .05455, true), ...axle(-.22905, .06295, .14596, .06295, .05455, false)]), materials: /^taxi-(tyre-rubber|wheel-steel|chrome)$/ },
  fire: { wheels: [...axle(.17052, .03479, .074, .0357, .04, true), ...axle(-.18391, .03479, .0555, .0357, .068, false)], materials: /^(bombllanta|bombruedafron|bomruedaback)$/ },
  ambulance: { wheels: [...axle(.185, .044, .106, .044, .036, true), ...axle(-.155, .044, .108, .044, .038, false)], materials: /^ambulance-(tyre|rim|rim-hub|brake)$/ },
  garbage: { wheels: [...axle(.205, .048, .122, .048, .036, true), ...axle(-.105, .048, .122, .048, .038, false), ...axle(-.210, .048, .122, .048, .038, false)], materials: /^garbage-(tyre|rim|hub|brake)$/ },
};

interface Piece { geometry: THREE.BufferGeometry; wheel: number }
// Split once per shared source geometry, never once per car or per frame.
const cache = new WeakMap<THREE.BufferGeometry, Map<string, Piece[]>>();

function extract(source: THREE.BufferGeometry, indices: number[], origin?: WheelSpec): THREE.BufferGeometry {
  const remap = new Map<number, number>(), vertices: number[] = [], mapped: number[] = [];
  for (const index of indices) {
    let next = remap.get(index);
    if (next === undefined) { next = vertices.length; vertices.push(index); remap.set(index, next); }
    mapped.push(next);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const array = new (attribute.array.constructor as typeof Float32Array)(vertices.length * attribute.itemSize);
    const copy = new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized);
    for (let i = 0; i < vertices.length; i++) for (let k = 0; k < attribute.itemSize; k++)
      copy.setComponent(i, k, attribute.getComponent(vertices[i], k));
    out.setAttribute(name, copy);
  }
  out.setIndex(mapped);
  if (origin) out.translate(-origin.x, -origin.y, -origin.z);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

function split(geometry: THREE.BufferGeometry, model: WheelModel, material: string): Piece[] {
  const key = `${model}:${material}`;
  let saved = cache.get(geometry);
  if (saved?.has(key)) return saved.get(key)!;
  if (!saved) { saved = new Map(); cache.set(geometry, saved); }
  const layout = layouts[model], p = geometry.getAttribute('position'), count = geometry.index?.count ?? p.count;
  const parent = new Int32Array(p.count).map((_, i) => i);
  const find = (index: number): number => {
    while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; }
    return index;
  };
  const union = (a: number, b: number) => { parent[find(a)] = find(b); };
  const at = (i: number) => geometry.index?.getX(i) ?? i;
  // Welding positions reunites UV/normal seams without changing any attributes.
  const weld = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) / 1e-5)}:${Math.round(p.getY(i) / 1e-5)}:${Math.round(p.getZ(i) / 1e-5)}`;
    const other = weld.get(k);
    if (other === undefined) weld.set(k, i); else union(i, other);
  }
  for (let i = 0; i < count; i += 3) { union(at(i), at(i + 1)); union(at(i), at(i + 2)); }
  const components = new Map<number, { bounds: THREE.Box3; indices: number[] }>();
  const point = new THREE.Vector3();
  for (let i = 0; i < count; i += 3) {
    const root = find(at(i));
    let component = components.get(root);
    if (!component) { component = { bounds: new THREE.Box3(), indices: [] }; components.set(root, component); }
    for (let k = 0; k < 3; k++) { const v = at(i + k); component.indices.push(v); component.bounds.expandByPoint(point.fromBufferAttribute(p, v)); }
  }
  const buckets: number[][] = Array.from({ length: layout.wheels.length + 1 }, () => []);
  for (const { bounds, indices } of components.values()) {
    const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    const wheel = layout.wheels.findIndex(w => {
      const margin = w.radius * 1.06;
      if (bounds.min.x < w.x - margin || bounds.max.x > w.x + margin || bounds.min.y < w.y - margin || bounds.max.y > w.y + margin
        || bounds.min.z < w.z - w.width / 2 || bounds.max.z > w.z + w.width / 2) return false;
      // Mixed tyre/chassis materials also contain suspension and brake calipers.
      return !layout.roundOnly?.test(material) || (size.x > w.radius * .7 && size.y > w.radius * .7
        && Math.hypot(center.x - w.x, center.y - w.y) < w.radius * .3);
    });
    if (wheel >= 0) buckets[wheel + 1].push(...indices);
    else if (model === 'kawasaki' && material === 'Brushed alloy frame and engine') {
      // The bike's rims share connected geometry with its frame. Isolate the
      // inner rim/hub cylinder; the outer fork legs remain on the static body.
      for (let i = 0; i < indices.length; i += 3) {
        const rim = layout.wheels.findIndex(w => indices.slice(i, i + 3).every(v =>
          Math.hypot(p.getX(v) - w.x, p.getY(v) - w.y) < w.radius * .78 && Math.abs(p.getZ(v) - w.z) < .012));
        buckets[rim + 1].push(indices[i], indices[i + 1], indices[i + 2]);
      }
    } else buckets[0].push(...indices);
  }
  const pieces = buckets.flatMap((indices, i) => indices.length ? [{ geometry: extract(geometry, indices, i ? layout.wheels[i - 1] : undefined), wheel: i - 1 }] : []);
  saved.set(key, pieces);
  return pieces;
}

/** Give each instance private wheel pivots while keeping geometry and textures shared. */
export function rigVehicleWheels(group: THREE.Group, model: WheelModel): void {
  group.userData.vehicleModel = model;
  const layout = layouts[model];
  const wheels = layout.wheels.map(w => createWheelPivot(group, w.x, w.y, w.z, w.radius, w.front));
  for (const child of [...group.children]) {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material) || !layout.materials.test(child.material.name)) continue;
    const pieces = split(child.geometry, model, child.material.name);
    group.remove(child);
    for (const piece of pieces) {
      const mesh = new THREE.Mesh(piece.geometry, child.material);
      mesh.receiveShadow = child.receiveShadow; mesh.castShadow = child.castShadow;
      mesh.name = piece.wheel >= 0 ? `wheel-surface-${piece.wheel}` : child.name;
      (piece.wheel >= 0 ? wheels[piece.wheel].spinner : group).add(mesh);
    }
  }
}

export function createWheelPivot(group: THREE.Group, x: number, y: number, z: number, radius: number, front: boolean): Wheel {
  const steering = new THREE.Group(), spinner = new THREE.Group();
  steering.name = front ? 'front-wheel' : 'rear-wheel'; spinner.name = 'wheel-spinner';
  steering.position.set(x, y, z); steering.add(spinner); group.add(steering);
  const wheel: Wheel = { steering, spinner, radius, front };
  (group.userData.vehicleWheels ??= [] as Wheel[]).push(wheel);
  return wheel;
}

/** Signed travel drives rotation: stopped and blocked vehicles keep their wheels still. */
export function advanceVehicleWheels(root: THREE.Object3D, distance: number, steer = 0, dt = 1 / 60): void {
  const visit = (node: THREE.Object3D, parentScale: number) => {
    node.userData.updateVehicleMotion?.(distance, steer, dt);
    const scale = parentScale * Math.abs(node.scale.x);
    const wheels = node.userData.vehicleWheels as Wheel[] | undefined;
    if (wheels) for (const wheel of wheels) {
      if (scale > 1e-8) wheel.spinner.rotation.z = (wheel.spinner.rotation.z - distance / (wheel.radius * scale)) % (2 * Math.PI);
      wheel.steering.rotation.y = wheel.front ? steer : 0;
    }
    for (const child of node.children) visit(child, scale);
  };
  visit(root, 1);
}
