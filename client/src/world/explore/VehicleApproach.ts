import type * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import type { Rideable } from '../CarManager.js';
import { articulatedRigOf, trailerWorldPose } from '../ArticulatedTrailer.js';
import { vehicleCabin } from '../VehicleCabins.js';
import { isMotorcycleModel } from '../KawasakiNinja.js';
import { bodyExtents, walkingTankBody } from '../VehicleExtents.js';

/** Room a person on foot takes beside a vehicle, in cells (about 0.29 m): shoulders almost brushing it. */
export const VEHICLE_CLEARANCE = 0.024;
/** How far from a vehicle's bodywork (not its middle) it can be picked, in cells. */
export const VEHICLE_REACH = 0.5;
/** Cells of extra distance a vehicle straight behind the walker counts as having. */
const BEHIND_PENALTY = 0.45;
/** Cells of extra distance a moving vehicle counts as having, so one left standing wins. */
const MOVING_PENALTY = 0.2;
const MOVING = 0.02;

export interface Point { x: number; z: number }
/** A rectangle on the ground, in cells, turned by `yaw` (+X is the nose at zero). */
export interface Box extends Point { yaw: number; halfLength: number; halfWidth: number }

const bikeExtents = (mesh: THREE.Object3D) => ({ halfLength: .14 * mesh.scale.x / CELL_SIZE, halfWidth: .057 * mesh.scale.z / CELL_SIZE });

/** The bodywork of a vehicle as it stands: one box, or a tractor's and its trailer's. */
export function vehicleBoxes(car: Rideable): Box[] {
  const { x, z, yaw, mesh } = car;
  const rig = articulatedRigOf(mesh);
  if (rig) {
    const trailer = trailerWorldPose(x, z, yaw, rig);
    return [{ x, z, yaw, ...rig.tractorExtents }, { x: trailer.centerX, z: trailer.centerZ, yaw: trailer.yaw, ...rig.trailerExtents }];
  }
  if (isMotorcycleModel(mesh.userData.vehicleModel)) return [{ x, z, yaw, ...bikeExtents(mesh) }];
  if (mesh.userData.vehicleGunRig) {
    const { halfLength, halfWidth, offsetX, offsetZ } = walkingTankBody(mesh), c = Math.cos(yaw), s = Math.sin(yaw);
    return [{ x: x + offsetX * c + offsetZ * s, z: z - offsetX * s + offsetZ * c, yaw, halfLength, halfWidth }];
  }
  const { halfLength, halfWidth } = bodyExtents(mesh);
  // The measured width takes in the mirrors; a person stands against the doors.
  const cabin = vehicleCabin(mesh);
  return [{ x, z, yaw, halfLength, halfWidth: cabin ? Math.min(halfWidth, cabin.hinge[2] * mesh.scale.z / CELL_SIZE) : halfWidth }];
}

/** The boxes of every vehicle standing about this spot. */
export function vehicleBoxesNear(cars: readonly (Rideable & { readonly leaving?: number })[], x: number, z: number): Box[] {
  // The longest lorry is under three cells from its middle to its end.
  return cars.filter(car => (car.leaving ?? -1) < 0 && Math.abs(car.x - x) < 3 && Math.abs(car.z - z) < 3)
    .flatMap(vehicleBoxes).filter(box => Math.hypot(box.x - x, box.z - z) < 1.2 + box.halfLength);
}

const toLocal = (box: Box, x: number, z: number): [number, number] => {
  const c = Math.cos(box.yaw), s = Math.sin(box.yaw), dx = x - box.x, dz = z - box.z;
  return [dx * c - dz * s, dx * s + dz * c];
};
const toWorld = (box: Box, along: number, across: number): Point => {
  const c = Math.cos(box.yaw), s = Math.sin(box.yaw);
  return { x: box.x + along * c + across * s, z: box.z - along * s + across * c };
};
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** Distance from a point to the nearest of these boxes, and where on it that is. Zero inside. */
export function nearestOnBoxes(boxes: readonly Box[], x: number, z: number): Point & { distance: number } {
  let best = { x, z, distance: Infinity };
  for (const box of boxes) {
    const [a, b] = toLocal(box, x, z);
    const on = toWorld(box, clamp(a, box.halfLength), clamp(b, box.halfWidth));
    const distance = Math.hypot(x - on.x, z - on.z);
    if (distance < best.distance) best = { ...on, distance };
  }
  return best;
}

/** How strongly a walker at (x, z) facing `yaw` means the thing at `at`: its distance, more if they face away. Lowest wins. */
export function attention(at: Point, distance: number, x: number, z: number, yaw: number): number {
  const dx = at.x - x, dz = at.z - z, length = Math.hypot(dx, dz);
  const facing = length < 1e-6 ? 1 : (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / length;
  return distance + BEHIND_PENALTY * (1 - facing) / 2;
}

/** The vehicle the walker is at: nearest by its bodywork, favouring the one faced and ones standing still. */
export function pickVehicle<T extends Rideable & { readonly leaving?: number }>(
  cars: readonly T[], x: number, z: number, yaw: number, canBoard: (car: T) => boolean = () => true,
): { target: T; score: number } | null {
  let best: { target: T; score: number } | null = null;
  for (const target of cars) {
    // The longest lorry is under two cells: skip measuring anything farther.
    if ((target.leaving ?? -1) >= 0 || Math.abs(target.x - x) > 3 || Math.abs(target.z - z) > 3) continue;
    const on = nearestOnBoxes(vehicleBoxes(target), x, z);
    if (on.distance > VEHICLE_REACH || !canBoard(target)) continue;
    const score = attention(on, on.distance, x, z, yaw) + (Math.abs(target.v) > MOVING ? MOVING_PENALTY : 0);
    if (!best || score < best.score) best = { target, score };
  }
  return best;
}

/** Total overlap of a person at (x, z) with these boxes, in cells. */
export function overlap(boxes: readonly Box[], x: number, z: number, radius = VEHICLE_CLEARANCE): number {
  let sum = 0;
  for (const box of boxes) {
    const [a, b] = toLocal(box, x, z);
    const inside = Math.min(box.halfLength - Math.abs(a), box.halfWidth - Math.abs(b));
    const depth = inside > 0 ? inside + radius : radius - Math.hypot(Math.max(0, Math.abs(a) - box.halfLength), Math.max(0, Math.abs(b) - box.halfWidth));
    if (depth > 1e-9) sum += depth;
  }
  return sum;
}

/** Slides a person out of the bodywork they walked into, the shortest way, leaving them right against it. */
export function pushOut(boxes: readonly Box[], x: number, z: number, radius = VEHICLE_CLEARANCE): Point {
  // Between two cars, coming out of one can lead into the other: a few rounds settle it.
  for (let round = 0; round < 4; round++) {
    let moved = false;
    for (const box of boxes) {
      const [a, b] = toLocal(box, x, z);
      const ea = Math.abs(a) - box.halfLength, eb = Math.abs(b) - box.halfWidth;
      let out: Point;
      if (ea <= 0 && eb <= 0) {
        out = ea > eb ? toWorld(box, (a < 0 ? -1 : 1) * (box.halfLength + radius), b) : toWorld(box, a, (b < 0 ? -1 : 1) * (box.halfWidth + radius));
      } else {
        const ca = clamp(a, box.halfLength), cb = clamp(b, box.halfWidth), d = Math.hypot(a - ca, b - cb);
        if (d >= radius - 1e-9) continue;
        out = toWorld(box, ca + (a - ca) / d * radius, cb + (b - cb) / d * radius);
      }
      ({ x, z } = out);
      moved = true;
    }
    if (!moved) break;
  }
  return { x, z };
}

/** Whether the straight walk from p to q passes through a box grown by `grow`. */
function crosses(box: Box, p: Point, q: Point, grow: number): boolean {
  const [a, b] = toLocal(box, p.x, p.z), [c, d] = toLocal(box, q.x, q.z);
  let from = 0, to = 1;
  for (const [start, delta, half] of [[a, c - a, box.halfLength + grow], [b, d - b, box.halfWidth + grow]]) {
    if (Math.abs(delta) < 1e-9) {
      if (Math.abs(start) >= half) return false;
      continue;
    }
    const t0 = (-half - start) / delta, t1 = (half - start) / delta;
    from = Math.max(from, Math.min(t0, t1));
    to = Math.min(to, Math.max(t0, t1));
    if (from >= to) return false;
  }
  return true;
}

/**
 * The shortest walk to `goal` round every box, by their corners; null if there is no way through.
 * `clear` answers for everything that is not a vehicle: walls, water, street furniture.
 */
export function planApproach(start: Point, goal: Point, boxes: readonly Box[], clear: (x: number, z: number) => boolean): Point[] | null {
  // A hair under the clearance, so standing right against a car is not standing in it.
  const grow = VEHICLE_CLEARANCE - .002;
  const nodes: Point[] = [start, goal];
  for (const box of boxes) {
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const corner = toWorld(box, a * (box.halfLength + VEHICLE_CLEARANCE), b * (box.halfWidth + VEHICLE_CLEARANCE));
      if (!boxes.some(other => crosses(other, corner, corner, grow)) && clear(corner.x, corner.z)) nodes.push(corner);
    }
  }
  const open = (p: Point, q: Point) => {
    if (boxes.some(box => crosses(box, p, q, grow))) return false;
    const steps = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / VEHICLE_CLEARANCE);
    for (let i = 1; i <= steps; i++) if (!clear(p.x + (q.x - p.x) * i / steps, p.z + (q.z - p.z) * i / steps)) return false;
    return true;
  };
  const cost = nodes.map((_, i) => i === 0 ? 0 : Infinity), via = nodes.map(() => -1), done = nodes.map(() => false);
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;
    if (at < 0) return null;
    if (at === 1) break;
    done[at] = true;
    for (let i = 1; i < nodes.length; i++) {
      if (done[i]) continue;
      const next = cost[at] + Math.hypot(nodes[i].x - nodes[at].x, nodes[i].z - nodes[at].z);
      if (next < cost[i] && open(nodes[at], nodes[i])) { cost[i] = next; via[i] = at; }
    }
  }
  const route: Point[] = [];
  for (let i = 1; i > 0; i = via[i]) route.unshift({ x: nodes[i].x, z: nodes[i].z });
  return route;
}
