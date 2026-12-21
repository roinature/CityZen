import type { WorkerAssignment } from './WorkerAssignments.js';

export const WORKER_WALK_SPEED = .098;
export const BOARDING_SECONDS = .8;
export type WorkerPhase = 'disembarking' | 'approaching' | 'working' | 'leaving' | 'boarding' | 'finished';
export interface WorkerMotion {
  assignment: WorkerAssignment;
  phase: WorkerPhase;
  /** Distance from the entry point along the frontage, in cells. */
  distance: number;
  workTime: number;
  transition: number;
}

export function workerMotion(assignment: WorkerAssignment): WorkerMotion {
  return { assignment, phase: assignment.vehicle ? 'disembarking' : 'approaching', distance: 0, workTime: 0,
    transition: -(assignment.vehicle?.delay ?? 0) };
}

export function recallWorker(motion: WorkerMotion): void {
  if (motion.phase === 'finished' || motion.phase === 'boarding' || motion.phase === 'leaving') return;
  if (motion.phase === 'disembarking') {
    motion.phase = 'boarding';
    motion.transition = BOARDING_SECONDS - Math.max(0, motion.transition);
  } else motion.phase = 'leaving';
}

const routeOf = (a: WorkerAssignment) => a.route ?? [{ x: a.startX, z: a.startZ }, { x: a.x, z: a.z }];
export function workerRouteLength(a: WorkerAssignment): number {
  const route = routeOf(a);
  return route.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - route[i].x, point.z - route[i].z), 0);
}

/** Returns the actual distance walked, so animation stride never advances while stopped. */
export function advanceWorker(motion: WorkerMotion, dt: number): number {
  if (dt <= 0 || motion.phase === 'finished') return 0;
  if (motion.phase === 'disembarking' || motion.phase === 'boarding') {
    motion.transition += dt;
    if (motion.transition >= BOARDING_SECONDS) {
      motion.phase = motion.phase === 'boarding' ? 'finished' : 'approaching';
      motion.transition = 0;
    }
    return 0;
  }
  if (motion.phase === 'working') { motion.workTime += dt; return 0; }
  const a = motion.assignment;
  const length = workerRouteLength(a);
  const previous = motion.distance;
  if (motion.phase === 'approaching') {
    motion.distance = Math.min(length, previous + WORKER_WALK_SPEED * dt);
    if (motion.distance >= length) motion.phase = 'working';
  } else {
    motion.distance = Math.max(0, previous - WORKER_WALK_SPEED * dt);
    if (motion.distance === 0) {
      motion.phase = a.vehicle ? 'boarding' : 'finished';
      motion.transition = 0;
    }
  }
  return Math.abs(motion.distance - previous);
}

export function workerPosition(motion: WorkerMotion): { x: number; z: number; yaw: number; lift?: number } {
  const a = motion.assignment;
  if (a.vehicle && (motion.phase === 'disembarking' || motion.phase === 'boarding')) {
    const p = Math.max(0, Math.min(1, motion.transition / BOARDING_SECONDS));
    const outside = motion.phase === 'boarding' ? 1 - p : p;
    const dx = a.startX - a.vehicle.cabinX, dz = a.startZ - a.vehicle.cabinZ;
    return { x: a.vehicle.cabinX + dx * outside, z: a.vehicle.cabinZ + dz * outside,
      yaw: Math.atan2(dx, dz) + (motion.phase === 'boarding' ? Math.PI : 0), lift: a.route?.[0].lift ?? 0 };
  }
  const route = routeOf(a);
  let remaining = motion.distance, index = 0;
  while (index < route.length - 2) {
    const length = Math.hypot(route[index + 1].x - route[index].x, route[index + 1].z - route[index].z);
    if (remaining < length) break;
    remaining -= length; index++;
  }
  const from = route[index], to = route[index + 1];
  const dx = to.x - from.x, dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  const p = length > 0 ? Math.min(1, remaining / length) : 1;
  const moving = motion.phase === 'approaching' || motion.phase === 'leaving';
  const sign = motion.phase === 'leaving' ? -1 : 1;
  return { x: from.x + dx * p, z: from.z + dz * p,
    ...(a.route ? { lift: (from.lift ?? 0) + ((to.lift ?? 0) - (from.lift ?? 0)) * p } : {}),
    yaw: moving ? Math.atan2(dx * sign, dz * sign) : a.yaw };
}
