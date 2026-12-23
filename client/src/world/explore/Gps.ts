/**
 * The GPS navigator of explore mode: a route along the roads to a waypoint,
 * kept up as the player goes, and the next instruction on it.
 *
 * Everything is in cells of the town on screen: x grows east, z grows south.
 */

export interface Point {
  x: number;
  z: number;
}

/** What the route finder needs to know of the roads. */
export interface RoadNetwork {
  /** Whether the cell with this corner (integer x, z) carries a road. */
  isRoad(cx: number, cz: number): boolean;
  /** What crossing this road cell costs, 1 on an ordinary street; faster roads cost less. */
  cost(cx: number, cz: number): number;
  /** The least `cost` can be anywhere, so the search's estimate never overshoots. */
  minCost: number;
  /** Cells the search may enter, inclusive of x0/z0 and exclusive of x1/z1. */
  bounds: { x0: number; z0: number; x1: number; z1: number };
}

/** How far, in cells, a waypoint or the player may be from the nearest road and still be routed along roads. */
export const SNAP_CELLS = 8;
/** Give up a search past this many cells looked at; the bounds already keep it far smaller in practice. */
const MAX_EXPANDED = 400_000;

/** The road cell nearest to a point, searched ring by ring; null with none within `reach`. */
export function nearestRoad(roads: RoadNetwork, at: Point, reach = SNAP_CELLS): Point | null {
  const cx = Math.floor(at.x), cz = Math.floor(at.z);
  const { x0, z0, x1, z1 } = roads.bounds;
  let best: Point | null = null, bestDistance = Infinity;
  for (let r = 0; r <= reach; r++) {
    // A ring further out cannot beat a cell already found closer than its inner edge.
    if (best && r - 1 > bestDistance) break;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (x < x0 || z < z0 || x >= x1 || z >= z1 || !roads.isRoad(x, z)) continue;
        const distance = Math.hypot(x + 0.5 - at.x, z + 0.5 - at.z);
        if (distance < bestDistance) {
          best = { x, z };
          bestDistance = distance;
        }
      }
    }
  }
  return best;
}

/** A min-heap of cell indices by priority. */
class Heap {
  private ids: number[] = [];
  private keys: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, key: number): void {
    const ids = this.ids, keys = this.keys;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      ids[i] = ids[parent];
      keys[i] = keys[parent];
      i = parent;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop(): number {
    const ids = this.ids, keys = this.keys;
    const top = ids[0];
    const lastId = ids.pop()!, lastKey = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= lastKey) break;
        ids[i] = ids[child];
        keys[i] = keys[child];
        i = child;
      }
      ids[i] = lastId;
      keys[i] = lastKey;
    }
    return top;
  }
}

const STEPS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * The quickest way along the roads from one point to another: the points
 * themselves at either end, and a corner wherever the way turns. Null when
 * either end is too far from a road, or no road joins them.
 */
export function findRoute(roads: RoadNetwork, from: Point, to: Point): Point[] | null {
  const start = nearestRoad(roads, from);
  const goal = nearestRoad(roads, to);
  if (!start || !goal) return null;
  const { x0, z0, x1, z1 } = roads.bounds;
  const width = x1 - x0;
  const index = (x: number, z: number) => (z - z0) * width + (x - x0);
  const startId = index(start.x, start.z), goalId = index(goal.x, goal.z);
  const cost = new Map<number, number>([[startId, 0]]);
  const came = new Map<number, number>();
  const closed = new Set<number>();
  const estimate = (x: number, z: number) => (Math.abs(x - goal.x) + Math.abs(z - goal.z)) * roads.minCost;
  const open = new Heap();
  open.push(startId, estimate(start.x, start.z));
  let found = startId === goalId;
  while (open.size && !found && closed.size < MAX_EXPANDED) {
    const id = open.pop();
    if (closed.has(id)) continue;
    closed.add(id);
    if (id === goalId) {
      found = true;
      break;
    }
    const x = x0 + (id % width), z = z0 + Math.floor(id / width);
    const here = cost.get(id)!;
    for (const [dx, dz] of STEPS) {
      const nx = x + dx, nz = z + dz;
      if (nx < x0 || nz < z0 || nx >= x1 || nz >= z1) continue;
      const next = index(nx, nz);
      if (closed.has(next) || !roads.isRoad(nx, nz)) continue;
      // Half of each cell's cost: leaving this one and entering the next.
      const g = here + (roads.cost(x, z) + roads.cost(nx, nz)) / 2;
      if (g >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, g);
      came.set(next, id);
      open.push(next, g + estimate(nx, nz));
    }
  }
  if (!found) return null;
  const cells: Point[] = [];
  for (let id: number | undefined = goalId; id !== undefined; id = came.get(id)) {
    cells.push({ x: x0 + (id % width) + 0.5, z: z0 + Math.floor(id / width) + 0.5 });
    if (id === startId) break;
  }
  cells.reverse();
  return simplify([{ x: from.x, z: from.z }, ...cells, { x: to.x, z: to.z }]);
}

/** Drops the points a route runs straight through, and any that repeat. */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) < 1e-6) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const cross = (last.x - a.x) * (p.z - last.z) - (last.z - a.z) * (p.x - last.x);
      const dot = (last.x - a.x) * (p.x - last.x) + (last.z - a.z) * (p.z - last.z);
      if (Math.abs(cross) < 1e-6 && dot > 0) out.pop();
    }
    out.push(p);
  }
  return out;
}

export type Turn = 'left' | 'right' | 'straight' | 'uturn' | 'arrive' | 'direct';

/** Where the player stands with the route, refreshed every frame. */
export interface Guidance {
  /** What to do next, and in how many cells along the way. */
  turn: Turn;
  turnIn: number;
  /** Cells still to go, along the route (or as the crow flies with no route). */
  remaining: number;
  /** World angle (radians, as a traveller's yaw) from the player towards the next point of the way. */
  bearing: number;
  /** Along the roads, or straight there. */
  onRoads: boolean;
}

/** The nearest point of a route to `at`: which leg it falls on, and the point. */
export function project(route: readonly Point[], at: Point, fromLeg = 0): { leg: number; point: Point; distance: number } {
  let best = { leg: fromLeg, point: route[fromLeg] ?? at, distance: Infinity };
  for (let i = fromLeg; i < route.length - 1; i++) {
    const a = route[i], b = route[i + 1];
    const ex = b.x - a.x, ez = b.z - a.z;
    const length2 = ex * ex + ez * ez;
    const t = length2 ? Math.max(0, Math.min(1, ((at.x - a.x) * ex + (at.z - a.z) * ez) / length2)) : 0;
    const point = { x: a.x + ex * t, z: a.z + ez * t };
    const distance = Math.hypot(at.x - point.x, at.z - point.z);
    if (distance < best.distance) best = { leg: i, point, distance };
  }
  if (route.length === 1) best = { leg: 0, point: route[0], distance: Math.hypot(at.x - route[0].x, at.z - route[0].z) };
  return best;
}

/** A turn of less than this (radians) between two legs is going straight on. */
const STRAIGHT = 0.45;
/** Heading this far (radians) from the way to go means turning round. */
const BACKWARDS = 2.2;

/** The yaw that faces from `a` to `b`: a traveller heading `yaw` moves (cos, -sin). */
export const yawTowards = (a: Point, b: Point) => Math.atan2(-(b.z - a.z), b.x - a.x);

/** Which way to go from leg `a→b` onto leg `b→c`. */
export function turnAt(a: Point, b: Point, c: Point): Turn {
  const ix = b.x - a.x, iz = b.z - a.z, ox = c.x - b.x, oz = c.z - b.z;
  // North is up (-z), so a clockwise turn, seen from above, is to the right.
  const angle = Math.atan2(ix * oz - iz * ox, ix * ox + iz * oz);
  if (Math.abs(angle) < STRAIGHT) return 'straight';
  if (Math.abs(angle) > BACKWARDS + 0.5) return 'uturn';
  return angle > 0 ? 'right' : 'left';
}

/** The smallest signed difference between two angles, in -π..π. */
export const angleBetween = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * What the GPS says from where the player is on the route: the next turn
 * that matters and how far it is, and how far there is still to go.
 */
export function guide(route: readonly Point[], at: Point, heading: number | null, fromLeg = 0): Guidance & { leg: number; off: number } {
  const { leg, point, distance } = project(route, at, fromLeg);
  let remaining = distance;
  let along = Math.hypot(route[leg + 1]?.x - point.x, route[leg + 1]?.z - point.z) || 0;
  remaining += along;
  for (let i = leg + 1; i < route.length - 1; i++) remaining += Math.hypot(route[i + 1].x - route[i].x, route[i + 1].z - route[i].z);
  const next = route[leg + 1] ?? route[route.length - 1];
  const bearing = yawTowards(at, distance > 0.6 ? point : next);
  let turn: Turn = 'arrive';
  let turnIn = remaining;
  for (let i = leg + 1; i < route.length - 1; i++) {
    const t = turnAt(route[i - 1], route[i], route[i + 1]);
    if (t !== 'straight') {
      turn = t;
      turnIn = along + distance;
      break;
    }
    along += Math.hypot(route[i + 1].x - route[i].x, route[i + 1].z - route[i].z);
  }
  // Facing away from the way to go, on a stretch long enough to matter: turn round first.
  const legYaw = yawTowards(route[leg], next);
  if (heading !== null && along > 2 && Math.abs(angleBetween(heading, legYaw)) > BACKWARDS) {
    turn = 'uturn';
    turnIn = distance;
  }
  return { turn, turnIn, remaining, bearing, onRoads: true, leg, off: distance };
}

/** The player is there within this many cells of the waypoint. */
export const ARRIVED_CELLS = 1.2;
/** Further than this many cells from the route, the GPS finds a new one. */
const OFF_ROUTE_CELLS = 2;
/** Seconds between attempts at a new route. */
const REROUTE_SECONDS = 1;

/**
 * Keeps a route to the waypoint up to date as the player goes: along the
 * roads when they travel by road, straight there otherwise.
 */
export class GpsNavigator {
  private route: Point[] | null = null;
  private target: Point | null = null;
  private leg = 0;
  /** Seconds until the next try at a route; a failed search is not repeated each frame. */
  private wait = 0;
  private roadsWanted = false;

  /** The way the GPS would have the player go, from the start; null with no route along roads. */
  getRoute(): readonly Point[] | null {
    return this.route;
  }

  /** How far along the route the player has come: the leg they are on. */
  getLeg(): number {
    return this.leg;
  }

  /** Forgets the route, so the next update finds a new one at once. */
  reset(): void {
    this.route = null;
    this.target = null;
    this.leg = 0;
    this.wait = 0;
  }

  /**
   * Guidance to `target` from `at`; `roads` routes along roads, or null to go
   * straight there. Null once the player has arrived.
   */
  update(dt: number, at: Point, heading: number | null, target: Point, roads: RoadNetwork | null): Guidance | null {
    if (Math.hypot(target.x - at.x, target.z - at.z) <= ARRIVED_CELLS) return null;
    const moved = !this.target || this.target.x !== target.x || this.target.z !== target.z;
    if (moved || this.roadsWanted !== !!roads) {
      this.reset();
      this.target = { ...target };
      this.roadsWanted = !!roads;
    }
    this.wait -= dt;
    if (roads) {
      const off = this.route ? project(this.route, at, Math.max(0, this.leg - 1)).distance : Infinity;
      if (off > OFF_ROUTE_CELLS && this.wait <= 0) {
        this.route = findRoute(roads, at, target);
        // No road joins them: wait longer before searching the whole region again.
        this.wait = this.route ? REROUTE_SECONDS : REROUTE_SECONDS * 3;
        this.leg = 0;
      }
    }
    if (roads && this.route) {
      const g = guide(this.route, at, heading, Math.max(0, this.leg - 1));
      this.leg = g.leg;
      return g;
    }
    const remaining = Math.hypot(target.x - at.x, target.z - at.z);
    return { turn: 'direct', turnIn: remaining, remaining, bearing: yawTowards(at, target), onRoads: false };
  }
}

/** A distance in cells as the GPS reads it out: "80 m", "450 m", "1.2 km". */
export function formatDistance(cells: number, metresPerCell: number): string {
  const m = Math.max(0, cells * metresPerCell);
  if (m < 100) return `${Math.round(m / 5) * 5} m`;
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
