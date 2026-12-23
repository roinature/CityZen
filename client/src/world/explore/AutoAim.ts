import type { Vec3 } from './Ballistics.js';

/** A candidate target that auto-aim can lock onto. */
export interface AutoAimCandidate {
  id: number | string;
  /** World-cell coordinates of feet and upright body height. */
  x: number;
  z: number;
  base: number;
  height: number;
  /** Hostile targets (e.g., pursuing police officers) receive lock-on priority. */
  priority?: number;
}

export interface AutoAimLock {
  candidate: AutoAimCandidate;
  /** Target chest point in cell coordinates (x, y in world units, z). */
  aimPoint: Vec3;
  /** Unit direction from origin to aimPoint. */
  direction: Vec3;
  /** Angular offset from current aim ray in radians. */
  angle: number;
  /** Distance from origin in cells. */
  distance: number;
}

export interface AutoAimOptions {
  /** Maximum lock-on distance in cells (usually weapon range). */
  maxRange: number;
  /** Half-angle of the assist cone in radians. */
  maxAngle: number;
  /** Optional line-of-sight check: returns true if the segment from origin to point is clear. */
  hasLineOfSight?: (origin: Vec3, target: Vec3) => boolean;
}

/** Default assist cone half-angles (radians): ~12.5° hip, ~9.2° ADS. */
export const AUTO_AIM_CONE_HIP = 0.22;
export const AUTO_AIM_CONE_ADS = 0.16;

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-8 ? { x: v.x / len, y: v.y / len, z: v.z / len } : { x: 1, y: 0, z: 0 };
}

/**
 * Finds the best valid target within range, forward cone, and optional line of sight.
 * Lower score wins: angular proximity dominates, with a small bonus for closer and higher-priority targets.
 */
export function findAutoAimTarget(
  origin: Vec3,
  aimDirection: Vec3,
  candidates: readonly AutoAimCandidate[],
  options: AutoAimOptions,
): AutoAimLock | null {
  const dir = normalize(aimDirection);
  const cosMax = Math.cos(options.maxAngle);
  let best: AutoAimLock | null = null;
  let bestScore = Infinity;

  for (const c of candidates) {
    const aimPoint: Vec3 = { x: c.x, y: c.base + c.height * 0.68, z: c.z };
    const dx = aimPoint.x - origin.x;
    const dy = aimPoint.y - origin.y;
    const dz = aimPoint.z - origin.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < 0.08 || distance > options.maxRange) continue;

    const inv = 1 / distance;
    const toTarget: Vec3 = { x: dx * inv, y: dy * inv, z: dz * inv };
    const dot = Math.max(-1, Math.min(1, dir.x * toTarget.x + dir.y * toTarget.y + dir.z * toTarget.z));
    if (dot < cosMax) continue;

    if (options.hasLineOfSight && !options.hasLineOfSight(origin, aimPoint)) continue;

    const angle = Math.acos(dot);
    const priorityBonus = (c.priority ?? 0) * 0.04;
    const distancePenalty = (distance / Math.max(1, options.maxRange)) * 0.05;
    const score = angle + distancePenalty - priorityBonus;
    if (score < bestScore) {
      bestScore = score;
      best = { candidate: c, aimPoint, direction: toTarget, angle, distance };
    }
  }

  return best;
}

/**
 * Smoothly blends current aim direction toward the locked target direction.
 * `strength` in 0..1 (e.g., 1 - exp(-rate * dt)).
 */
export function steerAimDirection(current: Vec3, target: Vec3, strength: number): Vec3 {
  const t = Math.max(0, Math.min(1, strength));
  return normalize({
    x: current.x + (target.x - current.x) * t,
    y: current.y + (target.y - current.y) * t,
    z: current.z + (target.z - current.z) * t,
  });
}
