/**
 * The ground of the partisan mission: a real CityZen tile, with the railway, road and
 * clearings built on it as in any town. The mission counts in metres from the middle of its
 * playing field (x along the railway, z from the tracks south to the camp); the engine counts
 * in cells of the tile. The trees are the ones CityZen grows there, so what blocks sight and
 * movement is what is drawn.
 */
import {
  BuildingType, CELL_METRES, buildHeightField, isNativeTreeCleared, rebuildCityGrid, TRUE_TERRAIN_SCALE,
  type CityState, type ClearedTreeZone, type PlacedBuilding, type SiteId,
} from '@cityzen/shared';
import { countryTreeObstacle } from '../../../client/src/world/Woods.js';
import { scatterTrees, unbuilt } from '../../../client/src/world/countryTrees.js';

/** A wooded, nearly level tile; its shape stands in for the Rudniki forest, which CityZen has no terrain for. */
export const SITE: SiteId = 'loire-valley';
export const TILE = { tx: 2, tz: -2 };
const RAIL_ROW = 24, ROAD_ROW = 33, TILE_CELLS = 64;
/** Cell of the tile at the mission's (0, 0): the trains keep to the southern of the two tracks. */
const ORIGIN = { x: 32.5, z: RAIL_ROW + 0.7 + 90 / CELL_METRES };
export const cellX = (x: number): number => ORIGIN.x + x / CELL_METRES;
export const cellZ = (z: number): number => ORIGIN.z + z / CELL_METRES;

export interface Point { x: number; z: number }
export interface Circle extends Point { r: number }

export const RAIL_Z = -90;
export const CAMP: Point = { x: 0, z: 125 };
export const CAMP_RADIUS = 17;
/** Where the explosives wait, beside the fire. */
export const CHARGE_CRATE: Point = { x: 4.2, z: 120 };
/** Where the charge goes under the rail. */
export const CHARGE_SPOT: Point = { x: 0, z: RAIL_Z };
/** The fallen trunk the firing wire runs back to. */
export const FIRING_SPOT: Point = { x: -14, z: -62 };
export const GUARD_HUT: Circle = { x: 40, z: -74, r: 3.4 };
export const LAMP: Point = { x: 34, z: -80 };
export const BOUNDS = { x: 108, north: -104, south: 142 };
export const TRAIL: readonly Point[] = [
  { x: 0, z: 114 }, { x: -14, z: 80 }, { x: 6, z: 45 }, { x: 2, z: 20 },
  { x: -20, z: -10 }, { x: -8, z: -45 }, { x: -14, z: -60 },
];
export const HUTS: readonly Circle[] = [{ x: -10, z: 132, r: 4.2 }, { x: 11, z: 132, r: 4.2 }];

/** The dirt road between camp and railway. */
const ROAD_Z = (ROAD_ROW + 0.5 - ORIGIN.z) * CELL_METRES;
export const roadZ = (_x: number): number => ROAD_Z;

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

/** Where the woods are cleared beyond what building on the land clears by itself. */
function clearings(): ClearedTreeZone[] {
  const zones: ClearedTreeZone[] = [];
  const clear = (p: Point, metres: number) => zones.push({ x: cellX(p.x), z: cellZ(p.z), radius: metres / CELL_METRES });
  for (let x = 0; x <= TILE_CELLS; x++) zones.push({ x, z: RAIL_ROW + 0.5, radius: 1.25 });
  for (let i = 1; i < TRAIL.length; i++) {
    const a = TRAIL[i - 1], b = TRAIL[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2);
    for (let k = 0; k <= steps; k++) clear({ x: a.x + (b.x - a.x) * k / steps, z: a.z + (b.z - a.z) * k / steps }, 2.8);
  }
  clear(CAMP, CAMP_RADIUS); clear(FIRING_SPOT, 5); clear(GUARD_HUT, 8);
  for (const hut of HUTS) clear(hut, 7);
  return zones;
}

/** The land as a CityZen town: one railway, one dirt road, and clearings in the woods. */
export function buildTown(): CityState {
  const buildings: PlacedBuilding[] = [];
  for (let x = 0; x < TILE_CELLS; x++) for (const [type, z] of [[BuildingType.RAIL_TRACK, RAIL_ROW], [BuildingType.ROAD_DIRT, ROAD_ROW]] as const)
    buildings.push({ id: `${type}-${x}`, type, position: { x, z }, placedBy: 'mission', placedAt: 0, orientation: 'EW' });
  return {
    id: 'rudniki', name: 'Rudniki forest', ownerId: 'mission', siteId: SITE, tile: TILE, buildings,
    grid: rebuildCityGrid(buildings, SITE, TILE), resources: {}, tick: 0, createdAt: 0, updatedAt: 0,
    clock: { gameTimeMs: 0, gameDay: 1, speed: 1 }, terrainEdits: { clearedTreeZones: clearings() },
  } as unknown as CityState;
}

/** The trees CityZen grows on the town's land, as RegionView plants them. Needs the site's region terrain. */
function growTrees(town: CityState): Circle[] {
  const field = buildHeightField(SITE, TILE, { scale: TRUE_TERRAIN_SCALE });
  return scatterTrees(SITE, TILE, [{ dx: 0, dz: 0, field, lift: 0 }])
    .filter(tree => unbuilt(town.grid, tree.x, tree.z) && !isNativeTreeCleared(town.terrainEdits?.clearedTreeZones, tree.x, tree.z))
    .map(tree => {
      const trunk = countryTreeObstacle(tree);
      return { x: (tree.x - ORIGIN.x) * CELL_METRES, z: (tree.z - ORIGIN.z) * CELL_METRES, r: (trunk.x1 - trunk.x0) / 2 * CELL_METRES };
    });
}

function plantBushes(): Circle[] {
  const random = seeded(77);
  // Cover where it matters: either side of the road, and along the edge of the railway clearing.
  const bushes: Circle[] = [
    { x: -3, z: 31, r: 1.7 }, { x: 6, z: 30, r: 1.6 }, { x: -5, z: 10, r: 1.7 }, { x: 3, z: 9, r: 1.5 },
    { x: -10, z: -76, r: 1.7 }, { x: -4, z: -80, r: 1.6 }, { x: 4, z: -78, r: 1.7 }, { x: -18, z: -78, r: 1.6 },
    { x: -9, z: -66, r: 1.6 }, { x: -20, z: -64, r: 1.7 },
  ];
  for (let i = 0; i < 330; i++) {
    const p = { x: (random() * 2 - 1) * 105, z: -78 + random() * 185, r: 1.1 + random() * 0.8 };
    if (Math.abs(p.z - roadZ(p.x)) < 5.5 || trailDistance(p) < 2.4 || Math.hypot(p.x - CAMP.x, p.z - CAMP.z) < CAMP_RADIUS + 2) continue;
    bushes.push(p);
  }
  return bushes;
}

export let TREES: readonly Circle[] = [];
export const BUSHES: readonly Circle[] = plantBushes();
let solids = new CircleIndex<Circle>([]);
/** Grows the woods; call once the site's region terrain is registered and before a mission starts. */
export function prepareLand(town: CityState): void {
  TREES = growTrees(town);
  solids = new CircleIndex<Circle>([...TREES, ...HUTS, GUARD_HUT, { ...CHARGE_CRATE, r: 0.7 }, { ...CAMP, r: 0.9 }]);
}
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
