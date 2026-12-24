import type { GunShape } from './PlayerWallet.js';

/** How each gun shoots. Distances in cells (about 5 m), times in seconds, angles in radians. */
export interface GunSpec {
  /** Seconds between shots while the trigger is held. */
  interval: number;
  /** How far a shot carries. */
  range: number;
  /** Bullets per shot: a shotgun's pellets. */
  pellets: number;
  /** Half-angle of the cone the bullets scatter in. */
  spread: number;
  /** How hard it knocks what it hits, 0 to 1. */
  power: number;
}

export const GUN_SPECS: Record<GunShape, GunSpec> = {
  bat: { interval: 0.52, range: 0.34, pellets: 1, spread: 0.08, power: 0.75 },
  pistol: { interval: 0.28, range: 12, pellets: 1, spread: 0.012, power: 0.35 },
  revolver: { interval: 0.5, range: 14, pellets: 1, spread: 0.008, power: 0.6 },
  smg: { interval: 0.085, range: 10, pellets: 1, spread: 0.03, power: 0.3 },
  shotgun: { interval: 0.9, range: 6, pellets: 8, spread: 0.07, power: 0.5 },
  rifle: { interval: 0.13, range: 24, pellets: 1, spread: 0.01, power: 0.7 },
  // Bolt-action: slow between shots, but it reaches furthest and shoots straightest and hardest.
  sniper: { interval: 1.5, range: 48, pellets: 1, spread: 0.002, power: 1 },
  hk416: { interval: 0.11, range: 26, pellets: 1, spread: 0.007, power: 0.68 },
};

export interface Vec3 { x: number; y: number; z: number }

/** A vehicle as a bullet meets it: a box on the ground, turned to its heading. */
export interface ShotCar {
  x: number;
  z: number;
  yaw: number;
  halfLength: number;
  halfWidth: number;
  /** Height of the ground it stands on, and of its roof above that. */
  base: number;
  height: number;
}

/** Someone on foot: an upright cylinder. */
export interface ShotPerson {
  x: number;
  z: number;
  base: number;
  height: number;
  radius: number;
}

export interface ShotScene {
  /** Height of the ground at a point. */
  ground(x: number, z: number): number;
  /** Whether a building or other fixed thing fills this point. */
  solid(x: number, y: number, z: number): boolean;
  cars: readonly ShotCar[];
  people: readonly ShotPerson[];
}

export interface ShotHit {
  kind: 'none' | 'ground' | 'wall' | 'car' | 'person';
  /** How far along the ray, from its origin. */
  distance: number;
  /** Index into the scene's cars or people, for those kinds. */
  index: number;
}

/** Length of each step along the ray when feeling for walls and ground. */
const STEP = 0.02;

/** Where along the ray it enters a car's box; Infinity if it misses. */
function carEntry(o: Vec3, d: Vec3, car: ShotCar, from: number, to: number): number {
  const ax = Math.cos(car.yaw), az = -Math.sin(car.yaw);
  const rx = o.x - car.x, rz = o.z - car.z;
  // The ray in the car's own frame: along its length, up, and across it.
  const origin = [rx * ax + rz * az, o.y - car.base, rz * ax - rx * az];
  const way = [d.x * ax + d.z * az, d.y, d.z * ax - d.x * az];
  const low = [-car.halfLength, 0, -car.halfWidth], high = [car.halfLength, car.height, car.halfWidth];
  let enter = from, leave = to;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(way[i]) < 1e-9) {
      if (origin[i] < low[i] || origin[i] > high[i]) return Infinity;
      continue;
    }
    let a = (low[i] - origin[i]) / way[i], b = (high[i] - origin[i]) / way[i];
    if (a > b) [a, b] = [b, a];
    enter = Math.max(enter, a);
    leave = Math.min(leave, b);
    if (enter > leave) return Infinity;
  }
  return enter;
}

/** Where along the ray it enters a standing person; Infinity if it misses. */
function personEntry(o: Vec3, d: Vec3, p: ShotPerson, from: number, to: number): number {
  const rx = o.x - p.x, rz = o.z - p.z;
  const a = d.x * d.x + d.z * d.z;
  let enter = from, leave = to;
  if (a < 1e-9) {
    if (rx * rx + rz * rz > p.radius * p.radius) return Infinity;
  } else {
    const b = rx * d.x + rz * d.z;
    const disc = b * b - a * (rx * rx + rz * rz - p.radius * p.radius);
    if (disc < 0) return Infinity;
    const root = Math.sqrt(disc);
    enter = Math.max(enter, (-b - root) / a);
    leave = Math.min(leave, (-b + root) / a);
  }
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < p.base || o.y > p.base + p.height) return Infinity;
  } else {
    let lo = (p.base - o.y) / d.y, hi = (p.base + p.height - o.y) / d.y;
    if (lo > hi) [lo, hi] = [hi, lo];
    enter = Math.max(enter, lo);
    leave = Math.min(leave, hi);
  }
  return enter <= leave ? enter : Infinity;
}

/**
 * What a bullet meets first along a ray. `direction` is a unit vector; the
 * ray is only looked at between `from` and `range` from its origin, so a
 * camera's ray can start past the one who fires.
 */
export function traceShot(origin: Vec3, direction: Vec3, from: number, range: number, scene: ShotScene): ShotHit {
  let best: ShotHit = { kind: 'none', distance: range, index: -1 };
  scene.cars.forEach((car, index) => {
    const t = carEntry(origin, direction, car, from, best.distance);
    if (t < best.distance) best = { kind: 'car', distance: t, index };
  });
  scene.people.forEach((person, index) => {
    const t = personEntry(origin, direction, person, from, best.distance);
    if (t < best.distance) best = { kind: 'person', distance: t, index };
  });
  for (let t = from; t < best.distance; t += STEP) {
    const x = origin.x + direction.x * t, y = origin.y + direction.y * t, z = origin.z + direction.z * t;
    if (y <= scene.ground(x, z)) return { kind: 'ground', distance: t, index: -1 };
    if (scene.solid(x, y, z)) return { kind: 'wall', distance: t, index: -1 };
  }
  return best;
}

/** `direction` turned a little, anywhere within `spread` radians of it. `random` gives [0, 1). */
export function scatter(direction: Vec3, spread: number, random: () => number): Vec3 {
  if (spread <= 0) return { ...direction };
  // Two unit vectors square to the direction.
  const flat = Math.hypot(direction.x, direction.z);
  const side = flat > 1e-6 ? { x: -direction.z / flat, y: 0, z: direction.x / flat } : { x: 1, y: 0, z: 0 };
  const up = {
    x: side.y * direction.z - side.z * direction.y,
    y: side.z * direction.x - side.x * direction.z,
    z: side.x * direction.y - side.y * direction.x,
  };
  const turn = random() * Math.PI * 2, off = Math.tan(spread * Math.sqrt(random()));
  const s = Math.cos(turn) * off, u = Math.sin(turn) * off;
  const x = direction.x + side.x * s + up.x * u, y = direction.y + side.y * s + up.y * u, z = direction.z + side.z * s + up.z * u;
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
}
