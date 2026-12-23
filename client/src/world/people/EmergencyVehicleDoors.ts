import * as THREE from 'three';
import type { EmergencyCrewVehicle } from './EmergencyCrewControl.js';
import { hasVehicleDoors, poseVehicleDoor } from '../VehicleDoors.js';
import { poseAmbulanceRearDoors } from '../Ambulance.js';
import { poseGarbageHopper } from '../GarbageTruck.js';
import { hasPoliceFrontDoors, posePoliceFrontDoor, posePoliceRearDoor } from '../PoliceCar.js';
export { poseAmbulanceRearDoors, poseGarbageHopper, posePoliceFrontDoor, posePoliceRearDoor };

type Vertex = number[][];
interface Rig { pivots: Map<number, THREE.Group>; restore: () => void }
const rigs = new WeakMap<THREE.Group, Rig>();

/** Clip a polygon into two halves, interpolating UVs/normals along every cut edge. */
function split(polygon: Vertex[], axis: number, bound: number, sign: number): [Vertex[], Vertex[]] {
  const inside: Vertex[] = [], outside: Vertex[] = [];
  if (!polygon.length) return [inside, outside];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = sign * (a[0][axis] - bound), db = sign * (b[0][axis] - bound);
    (da >= 0 ? inside : outside).push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      const edge = a.map((attribute, k) => attribute.map((value, c) => value + (b[k][c] - value) * t));
      inside.push(edge); outside.push(edge);
    }
  }
  return [inside, outside];
}

/** Extract rectangular cab panels from the existing body, preserving materials and texture coordinates. */
export function emergencyVehicleDoors(vehicle: EmergencyCrewVehicle): Rig {
  const root = vehicle.mesh, cached = rigs.get(root);
  if (cached) return cached;
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const sources: THREE.Mesh[] = [];
  const bounds = new THREE.Box3();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || object.name === 'contact-shadow') return;
    for (let node: THREE.Object3D | null = object; node && node !== root; node = node.parent)
      if (/wheel|tyre|tire|spinner|front-door|rear-door|hopper-blade|hopper-tailgate/i.test(node.name)) return;
    sources.push(object);
    object.geometry.computeBoundingBox();
    bounds.union(object.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld)));
  });
  const halfLength = Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x));
  const halfWidth = Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z));
  const x0 = halfLength * (vehicle.kind === 'police' ? -.40 : vehicle.kind === 'ambulance' ? .44 : vehicle.kind === 'garbage' ? .36 : .30);
  const x1 = halfLength * (vehicle.kind === 'police' ? .42 : vehicle.kind === 'garbage' ? .88 : .91);
  const y0 = bounds.min.y + (bounds.max.y - bounds.min.y) * .20;
  const y1 = Math.min(bounds.min.y + (bounds.max.y - bounds.min.y) * .84,
    vehicle.kind === 'ambulance' ? bounds.min.y + .195 : vehicle.kind === 'garbage' ? bounds.min.y + .245 : Infinity);
  const pivots = new Map<number, THREE.Group>();
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.name = `crew-door-${side}`;
    pivot.position.set(x1, y0, side * halfWidth);
    root.add(pivot); pivots.set(side, pivot);
  }
  const restore: (() => void)[] = [];
  for (const source of sources) {
    const original = source.geometry;
    const relative = new THREE.Matrix4().multiplyMatrices(inverse, source.matrixWorld);
    const geometry = original.index ? original.toNonIndexed() : original.clone();
    geometry.applyMatrix4(relative);
    const names = ['position', ...Object.keys(geometry.attributes).filter(name => name !== 'position')];
    const attributes = names.map(name => geometry.getAttribute(name));
    const buckets = [0, -1, 1].map(() => ({ arrays: attributes.map(() => [] as number[]), groups: [] as THREE.BufferGeometry['groups'] }));
    let cut = false;
    const append = (bucket: typeof buckets[number], polygon: Vertex[], materialIndex: number) => {
      const start = bucket.arrays[0].length / 3;
      for (let j = 1; j + 1 < polygon.length; j++) for (const vertex of [polygon[0], polygon[j], polygon[j + 1]])
        vertex.forEach((values, k) => bucket.arrays[k].push(...values));
      const count = bucket.arrays[0].length / 3 - start;
      const last = bucket.groups.at(-1);
      if (count && last?.materialIndex === materialIndex && last.start + last.count === start) last.count += count;
      else if (count) bucket.groups.push({ start, count, materialIndex });
    };
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: attributes[0].count, materialIndex: 0 }];
    for (const group of groups) for (let i = group.start; i < group.start + group.count; i += 3) {
      let polygon: Vertex[] = [0, 1, 2].map(offset => attributes.map(attribute =>
        Array.from({ length: attribute.itemSize }, (_, c) => attribute.getComponent(i + offset, c))));
      const side = polygon.reduce((sum, vertex) => sum + vertex[0][2], 0) >= 0 ? 1 : -1;
      for (const [axis, bound, sign] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1], [2, side * halfWidth * .72, side]]) {
        const [inside, outside] = split(polygon, axis, bound, sign);
        append(buckets[0], outside, group.materialIndex ?? 0);
        polygon = inside;
      }
      if (polygon.length >= 3) { cut = true; append(buckets[side === -1 ? 1 : 2], polygon, group.materialIndex ?? 0); }
    }
    geometry.dispose();
    if (!cut) continue;
    const make = (bucket: typeof buckets[number]) => {
      const result = new THREE.BufferGeometry();
      names.forEach((name, i) => result.setAttribute(name, new THREE.Float32BufferAttribute(bucket.arrays[i], attributes[i].itemSize)));
      result.groups = bucket.groups;
      result.computeBoundingBox(); result.computeBoundingSphere();
      return result;
    };
    const body = make(buckets[0]).applyMatrix4(relative.clone().invert());
    source.geometry = body;
    restore.push(() => { source.geometry = original; body.dispose(); });
    for (const [index, side] of [[1, -1], [2, 1]]) {
      if (!buckets[index].arrays[0].length) continue;
      const pivot = pivots.get(side)!;
      const panel = make(buckets[index]).translate(-pivot.position.x, -pivot.position.y, -pivot.position.z);
      const mesh = new THREE.Mesh(panel, source.material); mesh.receiveShadow = true;
      mesh.name = 'crew-door-panel'; pivot.add(mesh);
      restore.push(() => panel.dispose());
    }
  }
  const rig = { pivots, restore: () => { restore.forEach(fn => fn()); pivots.forEach(pivot => pivot.removeFromParent()); } };
  rigs.set(root, rig);
  return rig;
}

export function poseEmergencyVehicleDoor(vehicle: EmergencyCrewVehicle, side: number, amount: number): void {
  if (vehicle.kind === 'construction' && hasVehicleDoors(vehicle.mesh)) {
    poseVehicleDoor(vehicle.mesh, side as -1 | 1, amount);
    return;
  }
  if (vehicle.kind === 'police' && hasPoliceFrontDoors(vehicle.mesh)) {
    posePoliceFrontDoor(vehicle.mesh, side as -1 | 1, amount);
    return;
  }
  const pivot = emergencyVehicleDoors(vehicle).pivots.get(side);
  if (pivot) pivot.rotation.y = side * Math.PI * .38 * amount;
}

export function disposeEmergencyVehicleDoors(root: THREE.Group): void {
  poseAmbulanceRearDoors(root, 0);
  poseGarbageHopper(root, 0, 0);
  posePoliceFrontDoor(root, -1, 0);
  posePoliceFrontDoor(root, 1, 0);
  posePoliceRearDoor(root, -1, 0);
  posePoliceRearDoor(root, 1, 0);
  rigs.get(root)?.restore(); rigs.delete(root);
}
