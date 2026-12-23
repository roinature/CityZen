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
  /** On a round: the spot being walked to or worked at, and the one before it. */
  stop?: number;
  from?: { x: number; z: number };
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

/** The spot of a round this worker is at or bound for; undefined off a round. */
function spotOf(motion: WorkerMotion): { x: number; z: number; yaw: number } | undefined {
  const rounds = motion.assignment.rounds;
  return rounds?.length ? rounds[(motion.stop ?? 0) % rounds.length] : undefined;
}

function routeOf(a: WorkerAssignment, motion?: WorkerMotion): { x: number; z: number; lift?: number }[] {
  const spot = motion && spotOf(motion);
  if (spot) return [motion.from ?? { x: a.startX, z: a.startZ }, spot];
  return a.route ?? [{ x: a.startX, z: a.startZ }, { x: a.x, z: a.z }];
}

/** Length of the walk to the work point; on a round, of the leg `motion` is on. */
export function workerRouteLength(a: WorkerAssignment, motion?: WorkerMotion): number {
  const route = routeOf(a, motion);
  return route.slice(1).reduce((sum, point, i) => sum + Math.hypot(point.x - route[i].x, point.z - route[i].z), 0);
}

/** How long a spell at this spot of a round lasts: the spots differ, so the hands of a farm drift apart. */
function shiftAt(a: WorkerAssignment, stop: number): number {
  return (a.shift ?? 12) * (0.7 + 0.6 * (stop * 0.618 % 1));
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
  const a = motion.assignment;
  if (motion.phase === 'working') {
    motion.workTime += dt;
    const spot = spotOf(motion);
    if (spot && a.rounds!.length > 1 && motion.workTime >= shiftAt(a, motion.stop ?? 0)) {
      motion.from = { x: spot.x, z: spot.z };
      motion.stop = ((motion.stop ?? 0) + 1) % a.rounds!.length;
      motion.phase = 'approaching';
      motion.distance = motion.workTime = 0;
    }
    return 0;
  }
  const length = workerRouteLength(a, motion);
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
  const route = routeOf(a, motion);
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
    ...(a.route ? { lift: (from.lift ?? 0) + ((to.lift ?? 0) - (from.lift ?? 0)) * p }
      : a.lift !== undefined ? { lift: a.lift } : {}),
    yaw: moving ? Math.atan2(dx * sign, dz * sign) : spotOf(motion)?.yaw ?? a.yaw };
}
