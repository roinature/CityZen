/**
 * The ground of the partisan mission, in metres: x runs along the railway, z from the
 * tracks (north, negative) back to the forest camp (south, positive). Fixed by a seed, so
 * the simulation, the renderer and the tests all see the same trees.
 */
export interface Point { x: number; z: number }
export interface Circle extends Point { r: number }
export interface Tree extends Circle { height: number; turn: number; bare: boolean }

export const RAIL_Z = -90;
export const RAIL_TOP = 0.75;
export const CAMP: Point = { x: 0, z: 125 };
export const CAMP_RADIUS = 13;
/** Where the explosives wait, beside the fire. */
export const CHARGE_CRATE: Point = { x: 4.2, z: 120 };
/** Where the charge goes under the rail. */
export const CHARGE_SPOT: Point = { x: 0, z: RAIL_Z };
/** The fallen trunk the firing wire runs back to. */
export const FIRING_SPOT: Point = { x: -14, z: -62 };
export const GUARD_HUT: Circle = { x: 40, z: -80, r: 2.6 };
export const LAMP: Point = { x: 35.5, z: -83 };
export const BOUNDS = { x: 108, north: -104, south: 142 };
export const TRAIL: readonly Point[] = [
  { x: 0, z: 114 }, { x: -14, z: 80 }, { x: 6, z: 45 }, { x: 2, z: 20 },
  { x: -20, z: -10 }, { x: -8, z: -45 }, { x: -14, z: -60 },
];
export const HUTS: readonly Circle[] = [{ x: -8, z: 131, r: 3.1 }, { x: 8.5, z: 131, r: 3.1 }];

/** The dirt road between camp and railway. */
export const roadZ = (x: number): number => 20 + Math.sin(x * 0.035) * 5;

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

export function trailDistance(p: Point): number {
  let best = Infinity;
  for (let i = 1; i < TRAIL.length; i++) best = Math.min(best, distanceToSegment(p, TRAIL[i - 1], TRAIL[i]));
  return best;
}

const smooth = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export function heightAt(x: number, z: number): number {
  const hills = Math.sin(x * 0.041 + 1) * Math.cos(z * 0.037) * 1.7 + Math.sin(x * 0.093 + z * 0.071) * 0.5;
  const rail = smooth((Math.abs(z - RAIL_Z) - 5) / 18);
  const road = 0.25 + 0.75 * smooth((Math.abs(z - roadZ(x)) - 3) / 8);
  const camp = smooth((Math.hypot(x - CAMP.x, z - CAMP.z) - 11) / 12);
  // The railway stands on a low bank.
  const bank = 0.5 * (1 - smooth((Math.abs(z - RAIL_Z) - 2) / 2.5));
  return hills * rail * road * camp + bank;
}

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Circles by grid square, for quick collision and sight checks. */
class CircleIndex<T extends Circle> {
  private cells = new Map<string, T[]>();
  constructor(items: readonly T[], private size = 6) {
    for (const item of items) {
      const key = this.key(item.x, item.z);
      const cell = this.cells.get(key);
      if (cell) cell.push(item); else this.cells.set(key, [item]);
    }
  }
  private key(x: number, z: number): string { return `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`; }
  /** Everything whose centre is within one grid square of (x, z). */
  *near(x: number, z: number): Generator<T> {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const cell = this.cells.get(this.key(x + i * this.size, z + j * this.size));
      if (cell) yield* cell;
    }
  }
}

function plantTrees(): Tree[] {
  const random = seeded(1943);
  const trees: Tree[] = [];
  const cells = new Map<string, Tree[]>();
  for (let i = 0; i < 5200 && trees.length < 2300; i++) {
    const p = { x: (random() * 2 - 1) * 155, z: -155 + random() * 330 };
    const height = 8 + random() * 8, r = 0.22 + random() * 0.2, turn = random() * Math.PI * 2, bare = random() < 0.16;
    if (Math.abs(p.z - RAIL_Z) < 13 || Math.abs(p.z - roadZ(p.x)) < 5) continue;
    if (Math.hypot(p.x - CAMP.x, p.z - CAMP.z) < CAMP_RADIUS || trailDistance(p) < 2.6) continue;
    if (Math.hypot(p.x - FIRING_SPOT.x, p.z - FIRING_SPOT.z) < 5) continue;
    if (Math.hypot(p.x - GUARD_HUT.x, p.z - GUARD_HUT.z) < 7) continue;
    const cx = Math.floor(p.x / 4), cz = Math.floor(p.z / 4);
    let crowded = false;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const t of cells.get(`${cx + a},${cz + b}`) ?? []) if (Math.hypot(t.x - p.x, t.z - p.z) < 3) crowded = true;
    if (crowded) continue;
    const tree = { ...p, r, height, turn, bare };
    trees.push(tree);
    const key = `${cx},${cz}`;
    cells.set(key, [...cells.get(key) ?? [], tree]);
  }
  return trees;
}

function plantBushes(): Circle[] {
  const random = seeded(77);
  // Cover where it matters: either side of the road, and along the edge of the railway clearing.
  const bushes: Circle[] = [
    { x: -3, z: 31, r: 1.7 }, { x: 6, z: 30, r: 1.6 }, { x: -5, z: 10, r: 1.7 }, { x: 3, z: 9, r: 1.5 },
    { x: -10, z: -76, r: 1.7 }, { x: -4, z: -80, r: 1.6 }, { x: 4, z: -78, r: 1.7 }, { x: -18, z: -78, r: 1.6 },
    { x: -9, z: -66, r: 1.6 }, { x: -20, z: -64, r: 1.7 },
  ];
  for (let i = 0; i < 230; i++) {
    const p = { x: (random() * 2 - 1) * 105, z: -78 + random() * 185, r: 1.1 + random() * 0.8 };
    if (Math.abs(p.z - roadZ(p.x)) < 5.5 || trailDistance(p) < 2.4) continue;
    bushes.push(p);
  }
  return bushes;
}

export const TREES: readonly Tree[] = plantTrees();
export const BUSHES: readonly Circle[] = plantBushes();
const solids = new CircleIndex<Circle>([...TREES, ...HUTS, GUARD_HUT, { ...CHARGE_CRATE, r: 0.7 }, { ...CAMP, r: 0.9 }]);
const cover = new CircleIndex(BUSHES);

export const inBush = (p: Point): boolean => {
  for (const b of cover.near(p.x, p.z)) if (Math.hypot(b.x - p.x, b.z - p.z) < b.r) return true;
  return false;
};

/** Moves `p` by (dx, dz), sliding round trunks and huts and stopping at the edge of the map. */
export function moveBy(p: Point, dx: number, dz: number, radius = 0.35): void {
  p.x += dx; p.z += dz;
  for (const s of solids.near(p.x, p.z)) {
    const ox = p.x - s.x, oz = p.z - s.z, gap = Math.hypot(ox, oz), min = s.r + radius;
    if (gap >= min) continue;
    if (gap < 1e-4) { p.x += min; continue; }
    p.x = s.x + ox / gap * min; p.z = s.z + oz / gap * min;
    // Walked straight at it: step to one side instead of standing there.
    const step = Math.hypot(dx, dz), head = -(dx * ox + dz * oz) / (gap * (step || 1));
    if (head > 0.9) { p.x += -oz / gap * step * 0.7; p.z += ox / gap * step * 0.7; }
  }
  p.x = Math.max(-BOUNDS.x, Math.min(BOUNDS.x, p.x));
  p.z = Math.max(BOUNDS.north, Math.min(BOUNDS.south, p.z));
}

/** Whether nothing solid stands between two points. */
export function clearLine(a: Point, b: Point): boolean {
  const length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(length / 5));
  for (let i = 0; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
    for (const s of solids.near(x, z)) {
      if (Math.hypot(s.x - a.x, s.z - a.z) < s.r + 0.4 || Math.hypot(s.x - b.x, s.z - b.z) < s.r + 0.4) continue;
      if (distanceToSegment(s, a, b) < s.r) return false;
    }
  }
  return true;
}
