import {
  getEffectiveSize, transportBand, clipTransportPolygon,
  type FreeformSegment, type PlacedBuilding, type Position,
} from '@cityzen/shared';

const EPS = 1e-6;
const key = (p: Position) => `${Math.round(p.x / EPS)},${Math.round(p.z / EPS)}`;
const segmentKey = (a: Position, b: Position) => key(a) < key(b) ? `${key(a)}:${key(b)}` : `${key(b)}:${key(a)}`;
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);
const mix = (a: Position, b: Position, t: number): Position => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
export const curveHeading = (a: Position, b: Position): number => Math.abs(b.x - a.x) >= Math.abs(b.z - a.z) ? b.x >= a.x ? 0 : 2 : b.z >= a.z ? 1 : 3;

export function projectOnSegment(p: Position, a: Position, b: Position) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return { ...mix(a, b, t), t };
}

export function projectOnFreeform(p: Position, segments: readonly FreeformSegment[]) {
  let best: { x: number; z: number; nx: number; nz: number; tx: number; tz: number; distance: number } | null = null;
  for (const s of segments) {
    const q = projectOnSegment(p, s.a, s.b), d = distance(p, q);
    if (best && best.distance <= d) continue;
    const length = distance(s.a, s.b) || 1;
    let nx = s.n0.x * (1 - q.t) + s.n1.x * q.t, nz = s.n0.z * (1 - q.t) + s.n1.z * q.t;
    const norm = Math.hypot(nx, nz) || 1; nx /= norm; nz /= norm;
    best = { x: q.x, z: q.z, nx, nz, tx: (s.b.x - s.a.x) / length, tz: (s.b.z - s.a.z) / length, distance: d };
  }
  return best;
}

/** Clip a centreline to one live footprint. A demolished piece cannot leave an invisible link. */
export function clipLine(a: Position, b: Position, x: number, z: number, w: number, d: number): [Position, Position] | null {
  let lo = 0, hi = 1;
  for (const [start, delta, min, max] of [[a.x, b.x - a.x, x, x + w], [a.z, b.z - a.z, z, z + d]]) {
    if (Math.abs(delta) < EPS) { if (start < min - EPS || start > max + EPS) return null; continue; }
    const t0 = (min - start) / delta, t1 = (max - start) / delta;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
  }
  return hi - lo > EPS ? [mix(a, b, lo), mix(a, b, hi)] : null;
}
interface Edge { a: Position; b: Position; owners: Set<string>; cuts: number[] }
interface Link { to: number; length: number; edge: number }
interface Node extends Position { links: Link[] }
export interface CurveSlice { points: Position[]; start: number; end: number }
export interface CurvedStep<T> { tile: T; dir: number; curve?: CurveSlice }

/** Small binary heap for shortest paths on the actual drawn centreline, including loops and junctions. */
class Queue {
  private items: [number, number][] = [];
  get length() { return this.items.length; }
  push(cost: number, node: number) {
    const value: [number, number] = [cost, node]; let i = this.items.length; this.items.push(value);
    while (i > 0) { const p = (i - 1) >> 1; if (this.items[p][0] <= cost) break; this.items[i] = this.items[p]; i = p; }
    this.items[i] = value;
  }
  pop(): [number, number] {
    const first = this.items[0], last = this.items.pop()!;
    if (this.items.length) {
      let i = 0;
      while (i * 2 + 1 < this.items.length) {
        let c = i * 2 + 1; if (c + 1 < this.items.length && this.items[c + 1][0] < this.items[c][0]) c++;
        if (this.items[c][0] >= last[0]) break; this.items[i] = this.items[c]; i = c;
      }
      this.items[i] = last;
    }
    return first;
  }
}

export class FreeformNetwork {
  private edges: Edge[] = [];
  private nodes: Node[] = [];
  private ends: [number, number][] = [];
  private ownerEdges = new Map<string, number[]>();
  readonly active: boolean;
  private junctionCells = new Set<string>();

  constructor(buildings: readonly PlacedBuilding[]) {
    const unique = new Map<string, Edge>();
    for (const b of buildings) {
      if (!b.freeformSegments) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (const s of b.freeformSegments) {
        const clipped = clipLine(s.a, s.b, b.position.x, b.position.z, w, d);
        if (!clipped) continue;
        const [a, c] = clipped, id = segmentKey(a, c);
        const edge = unique.get(id);
        if (edge) edge.owners.add(b.id);
        else unique.set(id, { a, b: c, owners: new Set([b.id]), cuts: [0, 1] });
      }
    }
    const source = [...unique.values()];
    // Spatial buckets keep intersection splitting local, instead of comparing every pair of segments.
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < source.length; i++) {
      const a = source[i]; const candidates = new Set<number>();
      for (let x = Math.floor(Math.min(a.a.x, a.b.x) - EPS); x <= Math.floor(Math.max(a.a.x, a.b.x) + EPS); x++) {
        for (let z = Math.floor(Math.min(a.a.z, a.b.z) - EPS); z <= Math.floor(Math.max(a.a.z, a.b.z) + EPS); z++) {
          const k = `${x},${z}`, list = buckets.get(k) ?? [];
          for (const j of list) candidates.add(j); list.push(i); buckets.set(k, list);
        }
      }
      for (const j of candidates) {
        const b = source[j], ax = a.b.x - a.a.x, az = a.b.z - a.a.z, bx = b.b.x - b.a.x, bz = b.b.z - b.a.z;
        const cross = ax * bz - az * bx;
        if (Math.abs(cross) > EPS * EPS) {
          const dx = b.a.x - a.a.x, dz = b.a.z - a.a.z;
          const t = (dx * bz - dz * bx) / cross, u = (dx * az - dz * ax) / cross;
          if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) {
            a.cuts.push(Math.max(0, Math.min(1, t))); b.cuts.push(Math.max(0, Math.min(1, u)));
          }
        } else {
          // Collinear overlaps, including a later stroke that joins the middle of an older one.
          for (const p of [b.a, b.b]) { const q = projectOnSegment(p, a.a, a.b); if (distance(p, q) < EPS) a.cuts.push(q.t); }
          for (const p of [a.a, a.b]) { const q = projectOnSegment(p, b.a, b.b); if (distance(p, q) < EPS) b.cuts.push(q.t); }
        }
      }
    }
    const nodeIds = new Map<string, number>(), edges = new Map<string, number>();
    const node = (p: Position) => {
      const k = key(p); let id = nodeIds.get(k);
      if (id === undefined) { id = this.nodes.length; this.nodes.push({ ...p, links: [] }); nodeIds.set(k, id); }
      return id;
    };
    for (const edge of source) {
      edge.cuts.sort((a, b) => a - b);
      for (let i = 1; i < edge.cuts.length; i++) {
        const a = mix(edge.a, edge.b, edge.cuts[i - 1]), b = mix(edge.a, edge.b, edge.cuts[i]);
        if (distance(a, b) < EPS) continue;
        const k = segmentKey(a, b), existing = edges.get(k);
        if (existing !== undefined) { for (const owner of edge.owners) this.edges[existing].owners.add(owner); continue; }
        const id = this.edges.length, na = node(a), nb = node(b), length = distance(a, b);
        this.edges.push({ a, b, owners: new Set(edge.owners), cuts: [] }); this.ends.push([na, nb]); edges.set(k, id);
        this.nodes[na].links.push({ to: nb, length, edge: id }); this.nodes[nb].links.push({ to: na, length, edge: id });
      }
    }
    this.edges.forEach((edge, id) => { for (const owner of edge.owners) { const list = this.ownerEdges.get(owner) ?? []; list.push(id); this.ownerEdges.set(owner, list); } });
    for (const n of this.nodes) if (n.links.length >= 3) this.junctionCells.add(`${Math.floor(n.x)},${Math.floor(n.z)}`);
    this.active = !!this.edges.length;
  }

  hasJunction(x: number, z: number): boolean {
    return this.junctionCells.has(`${x},${z}`);
  }

  private nearest(p: Position, owner: string) {
    let best: { point: Position; edge: number; t: number; distance: number } | null = null;
    for (const id of this.ownerEdges.get(owner) ?? []) {
      const e = this.edges[id], q = projectOnSegment(p, e.a, e.b), d = distance(p, q);
      if (!best || d < best.distance) best = { point: { x: q.x, z: q.z }, edge: id, t: q.t, distance: d };
    }
    return best;
  }

  /** Shortest centreline route between two live pieces. Nearby, disconnected curves never join. */
  route(from: Position, fromOwner: string, to: Position, toOwner: string, heading?: Position): Position[] | null {
    const a = this.nearest(from, fromOwner), b = this.nearest(to, toOwner);
    if (!a || !b) return null;
    if (a.edge === b.edge) {
      if (heading && (b.point.x - a.point.x) * heading.x + (b.point.z - a.point.z) * heading.z < -EPS) return null;
      return distance(a.point, b.point) < EPS ? [a.point] : [a.point, b.point];
    }
    const costs = new Float64Array(this.nodes.length).fill(Infinity), prev = new Int32Array(this.nodes.length).fill(-1);
    const queue = new Queue();
    for (const id of this.ends[a.edge]) {
      const p = this.nodes[id];
      if (heading && (p.x - a.point.x) * heading.x + (p.z - a.point.z) * heading.z < -EPS) continue;
      const cost = distance(a.point, p); costs[id] = cost; queue.push(cost, id);
    }
    let target = -1, total = Infinity;
    const [b0, b1] = this.ends[b.edge];
    while (queue.length) {
      const [cost, id] = queue.pop(); if (cost !== costs[id] || cost >= total) continue;
      if (id === b0 || id === b1) { const c = cost + distance(this.nodes[id], b.point); if (c < total) { total = c; target = id; } }
      for (const link of this.nodes[id].links) {
        // A moving vehicle cannot reverse at an arbitrary sample vertex just beyond its current position.
        if (heading && link.edge === a.edge) continue;
        const next = cost + link.length; if (next >= costs[link.to]) continue;
        costs[link.to] = next; prev[link.to] = id; queue.push(next, link.to);
      }
    }
    if (target < 0) return null;
    const points: Position[] = [b.point];
    for (let i = target; i >= 0; i = prev[i]) points.push({ x: this.nodes[i].x, z: this.nodes[i].z });
    points.push(a.point); points.reverse();
    return points.filter((p, i) => !i || distance(p, points[i - 1]) > EPS);
  }

  /** Replace grid approximations of curved runs with the cells actually visited by their centreline. */
  refine<T extends { x: number; z: number }>(
    steps: readonly CurvedStep<T>[], owner: (t: T) => string, segments: (t: T) => readonly FreeformSegment[] | undefined,
    at: (x: number, z: number) => T | undefined, start?: Position & { yaw?: number },
    join?: (a: T, b: T) => { point: Position; owner: string } | undefined,
  ): CurvedStep<T>[] | null {
    const out: CurvedStep<T>[] = [];
    for (let i = 0; i < steps.length; i++) {
      const first = steps[i];
      if (!segments(first.tile) || first.curve) { out.push(first); continue; }
      let j = i;
      while (j + 1 < steps.length && segments(steps[j + 1].tile)) j++;
      const last = steps[j];
      const centre = (t: T) => ({ x: t.x + .5, z: t.z + .5 });
      const entry = i ? join?.(steps[i - 1].tile, first.tile) : undefined;
      const exit = j + 1 < steps.length ? join?.(last.tile, steps[j + 1].tile) : undefined;
      const from = entry?.point ?? (i ? mix(centre(steps[i - 1].tile), centre(first.tile), .5) : start ?? centre(first.tile));
      const to = exit?.point ?? (j + 1 < steps.length ? mix(centre(last.tile), centre(steps[j + 1].tile), .5) : centre(last.tile));
      const heading = i === 0 && start?.yaw !== undefined ? { x: Math.cos(start.yaw), z: -Math.sin(start.yaw) } : undefined;
      const curve = this.route(from, entry?.owner ?? owner(first.tile), to, exit?.owner ?? owner(last.tile), heading);
      if (!curve || curve.length < 2) return null;
      // Densify for cell bookkeeping and lane tangents at small drawing segments.
      const points = [curve[0]];
      for (let k = 1; k < curve.length; k++) {
        const a = curve[k - 1], b = curve[k], count = Math.max(1, Math.ceil(distance(a, b) / .08));
        for (let n = 1; n <= count; n++) points.push(mix(a, b, n / count));
      }
      const native: CurvedStep<T>[] = [];
      for (let k = 1; k < points.length; k++) {
        const p = mix(points[k - 1], points[k], .5);
        // A line on a cell edge belongs to either of its live footprints.
        const tile = at(Math.floor(p.x), Math.floor(p.z)) ?? at(Math.floor(p.x - EPS), Math.floor(p.z - EPS));
        if (!tile || !segments(tile)) return null;
        const previous = native.at(-1);
        if (previous?.tile === tile) previous.curve!.end = k;
        else native.push({ tile, dir: curveHeading(points[k - 1], points[k]), curve: { points, start: k - 1, end: k } });
      }
      if (!native.length) return null;
      out.push(...native); i = j;
    }
    return out;
  }
}

/** Offset along the right-hand lane/track, preserving actual curve distances in the vehicle paths. */
export function offsetCurve(points: readonly Position[], amount: number): Position[] {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const length = distance(a, b) || 1;
    return { x: p.x - (b.z - a.z) / length * amount, z: p.z + (b.x - a.x) / length * amount };
  });
}

/** A mixed tile/curve connection must visibly touch the neighbour's footprint. */
export function freeformTouches(segments: readonly FreeformSegment[], half: number, x: number, z: number): boolean {
  return segments.some(s => clipTransportPolygon(transportBand(s, -half, half), x, z, 1, 1).length >= 3);
}
