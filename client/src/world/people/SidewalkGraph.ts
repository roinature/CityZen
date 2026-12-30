import {
  BuildingType, getEffectiveSize, isRailTrack, isRoad, isCityWall, isUtilityConduit, isZone,
  type PlacedBuilding,
} from '@cityzen/shared';
import { SIDES, SIDEWALK, isPaved, type RoadMap } from '../RoadSurface.js';

/** Pedestrians walk a little nearer the kerb than the middle of the sidewalk, clear of tree pits and benches. */
export const WALK_LINE = SIDEWALK * 0.42;
const H = WALK_LINE;
/** How far past the sidewalk a door sits, inside the lot. */
const DOORSTEP = 0.12;
/** Widest road a crossing spans, in cells. */
const MAX_CROSSING = 4;
const ARC_STEPS = 6;

export interface WalkPoint { x: number; z: number }

export interface WalkEdge {
  to: number;
  length: number;
  /** Points between the two nodes, in travel order (round a bend). */
  via?: WalkPoint[];
  /** Road cells ("x,z") a crossing leads over. */
  crossing?: string[];
}

export interface WalkNode { x: number; z: number; key: string; edges: WalkEdge[] }

/** Where a building meets its sidewalk. */
export interface WalkDoor {
  node: number;
  /** Doorstep, a little inside the lot. */
  x: number;
  z: number;
  building: PlacedBuilding;
  /** The road cell the door fronts, and which way (0 east, 1 south, 2 west, 3 north) the door lies from it. */
  road: { x: number; z: number };
  side: number;
}

/** Whether a building is somewhere people walk to. */
export function isWalkDestination(b: PlacedBuilding): boolean {
  if (isRoad(b.type) || isRailTrack(b.type) || isCityWall(b.type) || isUtilityConduit(b.type)) return false;
  if (isZone(b.type)) return (b.developmentLevel ?? 0) > 0;
  return true;
}

const pointKey = (x: number, z: number) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`;

/**
 * The town's sidewalks as a graph: a line down the middle of each sidewalk
 * strip, round the outside of bends, zebra crossings over the roads at
 * junctions, and a door for every building that fronts a paved street.
 * It follows the same rules RoadSurface uses to draw the sidewalks.
 */
export class SidewalkGraph {
  readonly nodes: WalkNode[] = [];
  readonly doors: WalkDoor[] = [];
  /** The sidewalks beside each road cell ("x,z"): the middle node of each, and which way it lies from the road. */
  readonly kerbs = new Map<string, Array<{ node: number; dx: number; dz: number }>>();
  private byKey = new Map<string, number>();

  static build(
    buildings: readonly PlacedBuilding[],
    roads: RoadMap,
    gridSize: number,
    isWater: (x: number, z: number) => boolean = () => false,
  ): SidewalkGraph {
    const g = new SidewalkGraph();
    const cells = new Map<string, PlacedBuilding>();
    const rail = new Set<string>();
    for (const b of buildings) {
      if (isRoad(b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          const key = `${b.position.x + dx},${b.position.z + dz}`;
          if (isRailTrack(b.type)) rail.add(key);
          else cells.set(key, b);
        }
      }
    }
    const road = (x: number, z: number) => roads.get(`${x},${z}`);
    const walkable = (x: number, z: number) => x >= 0 && z >= 0 && x < gridSize && z < gridSize
      && !road(x, z) && !isWater(x, z) && !rail.has(`${x},${z}`);
    const isBend = (x: number, z: number): number[] | null => {
      const tile = road(x, z);
      if (tile?.type !== BuildingType.ROAD_STREET) return null;
      const links = [0, 1, 2, 3].filter(d => road(x + SIDES[d][0], z + SIDES[d][1]));
      return links.length === 2 && (links[0] + links[1]) % 2 === 1 ? links : null;
    };

    /** Ends of strips that stop short of a road, to cross from once every node exists. */
    const crossFrom: Array<{ node: number; x: number; z: number; dx: number; dz: number; dist: number; cells: string[] }> = [];

    for (const tile of roads.values()) {
      if (!isPaved(tile.type)) continue;
      const { x, z } = tile;
      const cx = x + 0.5, cz = z + 0.5;
      const bend = isBend(x, z);
      if (bend) {
        // The sidewalk runs round the outside of the curve, about its inner corner.
        const [a, b] = bend.map(d => SIDES[d]);
        const px = x + (a[0] + b[0] > 0 ? 1 : 0), pz = z + (a[1] + b[1] > 0 ? 1 : 0);
        const r = 1 + H;
        const from = Math.atan2(-a[1], -a[0]);
        let to = Math.atan2(-b[1], -b[0]);
        if (to - from > Math.PI) to -= Math.PI * 2;
        if (from - to > Math.PI) to += Math.PI * 2;
        const at = (t: number) => ({ x: px + Math.cos(from + (to - from) * t) * r, z: pz + Math.sin(from + (to - from) * t) * r });
        const start = at(0), end = at(1);
        // Only where both lots outside the bend can carry a sidewalk.
        const outsideA = [x - a[0], z - a[1]], outsideB = [x - b[0], z - b[1]];
        if (walkable(outsideA[0], outsideA[1]) && walkable(outsideB[0], outsideB[1])) {
          const via = Array.from({ length: ARC_STEPS - 1 }, (_, i) => at((i + 1) / ARC_STEPS));
          g.link(g.node(start.x, start.z), g.node(end.x, end.z), via);
        }
        continue;
      }
      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDES[d];
        const [ex, ez] = SIDES[(d + 1) & 3];
        const lx = x + dx, lz = z + dz;
        if (!walkable(lx, lz)) continue;
        const ends: number[] = [];
        for (const k of [-1, 1]) {
          const bx = lx + ex * k, bz = lz + ez * k;
          const beyond = road(bx, bz);
          const along = beyond ? k * (0.5 - H) : k * 0.5;
          const node = g.node(cx + dx * (0.5 + H) + ex * along, cz + dz * (0.5 + H) + ez * along);
          ends.push(node);
          if (!beyond) continue;
          // Over the road that cuts this sidewalk short, to the corner across it.
          const crossed: string[] = [];
          let n = 1;
          let ok = true;
          for (; n <= MAX_CROSSING + 1; n++) {
            const t = road(lx + ex * k * n, lz + ez * k * n);
            if (!t) break;
            if (!isPaved(t.type) || isBend(t.x, t.z)) { ok = false; break; }
            crossed.push(`${t.x},${t.z}`);
          }
          if (!ok || !crossed.length || crossed.length > MAX_CROSSING || !walkable(lx + ex * k * n, lz + ez * k * n)) continue;
          const nx = g.nodes[node];
          crossFrom.push({ node, x: nx.x, z: nx.z, dx: ex * k, dz: ez * k, dist: crossed.length + 2 * H, cells: crossed });
        }
        const mx = cx + dx * (0.5 + H), mz = cz + dz * (0.5 + H);
        const mid = g.node(mx, mz);
        const kerbs = g.kerbs.get(`${x},${z}`) ?? [];
        kerbs.push({ node: mid, dx, dz });
        g.kerbs.set(`${x},${z}`, kerbs);
        g.link(ends[0], mid);
        g.link(mid, ends[1]);
        const lot = cells.get(`${lx},${lz}`);
        if (lot && isWalkDestination(lot)) {
          g.doors.push({ node: mid, x: mx + dx * (H + DOORSTEP), z: mz + dz * (H + DOORSTEP), building: lot, road: { x, z }, side: d });
        }
        // Round the outside corner of a dead end: on to the next side's sidewalk.
        const e = (d + 1) & 3;
        const [fx, fz] = SIDES[e];
        if (walkable(x + fx, z + fz) && walkable(x + dx + fx, z + dz + fz)) {
          const corner = g.node(cx + (dx + fx) * (0.5 + H), cz + (dz + fz) * (0.5 + H));
          g.link(ends[1], corner);
          // The next side's strip starts at its own end towards this corner.
          g.link(corner, g.node(cx + fx * (0.5 + H) + dx * 0.5, cz + fz * (0.5 + H) + dz * 0.5));
        }
      }
    }

    const linked = new Set<string>();
    for (const c of crossFrom) {
      const target = g.byKey.get(pointKey(c.x + c.dx * c.dist, c.z + c.dz * c.dist));
      if (target === undefined) continue;
      const pair = c.node < target ? `${c.node}:${target}` : `${target}:${c.node}`;
      if (linked.has(pair)) continue;
      linked.add(pair);
      g.link(c.node, target, undefined, c.cells);
    }
    return g;
  }

  private node(x: number, z: number): number {
    const key = pointKey(x, z);
    let id = this.byKey.get(key);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodes.push({ x, z, key, edges: [] });
      this.byKey.set(key, id);
    }
    return id;
  }

  private link(a: number, b: number, via?: WalkPoint[], crossing?: string[]): void {
    if (a === b || this.nodes[a].edges.some(e => e.to === b)) return;
    const A = this.nodes[a], B = this.nodes[b];
    let length = 0;
    let px = A.x, pz = A.z;
    for (const p of [...(via ?? []), B]) {
      length += Math.hypot(p.x - px, p.z - pz);
      px = p.x;
      pz = p.z;
    }
    A.edges.push({ to: b, length, via, crossing });
    B.edges.push({ to: a, length, via: via && [...via].reverse(), crossing });
  }

  hasNode(key: string): boolean {
    return this.byKey.has(key);
  }

  /** Shortest walk between two nodes (A*), as node ids; null when they are not connected. */
  route(from: number, to: number, maxLength = Infinity): number[] | null {
    if (from === to) return [from];
    const n = this.nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const goal = this.nodes[to];
    const h = (i: number) => Math.hypot(this.nodes[i].x - goal.x, this.nodes[i].z - goal.z);
    // Binary heap of [f, node].
    const heap: number[] = [];
    const push = (f: number, i: number) => {
      heap.push(f, i);
      let c = heap.length / 2 - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p * 2] <= heap[c * 2]) break;
        [heap[p * 2], heap[c * 2]] = [heap[c * 2], heap[p * 2]];
        [heap[p * 2 + 1], heap[c * 2 + 1]] = [heap[c * 2 + 1], heap[p * 2 + 1]];
        c = p;
      }
    };
    const pop = (): number => {
      const top = heap[1];
      const lastF = heap[heap.length - 2], lastI = heap[heap.length - 1];
      heap.length -= 2;
      if (heap.length) {
        heap[0] = lastF;
        heap[1] = lastI;
        let c = 0;
        const size = heap.length / 2;
        for (;;) {
          const l = c * 2 + 1, r = l + 1;
          let m = c;
          if (l < size && heap[l * 2] < heap[m * 2]) m = l;
          if (r < size && heap[r * 2] < heap[m * 2]) m = r;
          if (m === c) break;
          [heap[m * 2], heap[c * 2]] = [heap[c * 2], heap[m * 2]];
          [heap[m * 2 + 1], heap[c * 2 + 1]] = [heap[c * 2 + 1], heap[m * 2 + 1]];
          c = m;
        }
      }
      return top;
    };
    g[from] = 0;
    push(h(from), from);
    while (heap.length) {
      const i = pop();
      if (closed[i]) continue;
      if (i === to) break;
      closed[i] = 1;
      for (const e of this.nodes[i].edges) {
        const ng = g[i] + e.length;
        if (ng >= g[e.to] || ng > maxLength) continue;
        g[e.to] = ng;
        prev[e.to] = i;
        push(ng + h(e.to), e.to);
      }
    }
    if (prev[to] < 0) return null;
    const path = [to];
    for (let i = to; prev[i] >= 0; i = prev[i]) path.push(prev[i]);
    return path.reverse();
  }

  edge(a: number, b: number): WalkEdge | undefined {
    return this.nodes[a].edges.find(e => e.to === b);
  }
}
