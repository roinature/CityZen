import { BuildingType, getEffectiveSize, isRoad, isRoundabout, type PlacedBuilding, type Position } from '@cityzen/shared';
import { projectOnFreeform, clipLine } from './FreeformNetwork.js';

export interface RoadTransition {
  tileId: string;
  curveId: string;
  direction: number;
  points: Position[];
  startHalf: number;
  endHalf: number;
  end: Position;
  endpoint: boolean;
}
const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);

/** One geometric join plan is shared by the road mesh and the vehicle paths. */
export function planRoadTransitions(buildings: readonly PlacedBuilding[]): RoadTransition[] {
  const cells = new Map<string, PlacedBuilding>();
  for (const b of buildings) if (isRoad(b.type)) {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) for (let z = b.position.z; z < b.position.z + d; z++) cells.set(`${x},${z}`, b);
  }
  const degree = new Map<string, { p: Position; count: number }>(), seenSegments = new Set<string>();
  const key = (p: Position) => `${Math.round(p.x * 1e6)},${Math.round(p.z * 1e6)}`;
  for (const b of buildings) for (const s of b.freeformSegments ?? []) {
    const a = key(s.a), c = key(s.b), edge = a < c ? a + ':' + c : c + ':' + a;
    if (seenSegments.has(edge)) continue; seenSegments.add(edge);
    for (const p of [s.a, s.b]) { const k = key(p), old = degree.get(k); degree.set(k, { p, count: (old?.count ?? 0) + 1 }); }
  }
  const endpoints = [...degree.values()].filter(v => v.count === 1).map(v => v.p);
  const out: RoadTransition[] = [];
  for (const tile of buildings) {
    if (!isRoad(tile.type) || tile.freeformSegments || isRoundabout(tile.type)) continue;
    const { w, d } = getEffectiveSize(tile.type, tile.orientation);
    const centre = { x: tile.position.x + w / 2, z: tile.position.z + d / 2 };
    const candidates = new Map<string, PlacedBuilding>();
    const regular = new Set<number>();
    for (let x = tile.position.x; x < tile.position.x + w; x++) for (let z = tile.position.z; z < tile.position.z + d; z++) {
      dirs.forEach(([dx, dz], dir) => {
        const b = cells.get(`${x + dx},${z + dz}`);
        if (!b || b.id === tile.id) return;
        if (b.freeformSegments) candidates.set(b.id, b);
        else regular.add(dir);
      });
    }
    // A tile junction keeps its usual surface; only the approach at the curve is reshaped.
    if (!candidates.size || regular.size > 1) continue;
    let best: { curve: PlacedBuilding; q: NonNullable<ReturnType<typeof projectOnFreeform>> } | undefined;
    for (const curve of candidates.values()) {
      const size = getEffectiveSize(curve.type, curve.orientation);
      const live = curve.freeformSegments!.flatMap(s => {
        const clipped = clipLine(s.a, s.b, curve.position.x, curve.position.z, size.w, size.d);
        return clipped ? [{ ...s, a: clipped[0], b: clipped[1] }] : [];
      });
      const q = projectOnFreeform(centre, live);
      if (!q || q.distance > Math.max(w, d) / 2 + .95 || (best && q.distance >= best.q.distance)) continue;
      // The centreline must really be beside this tile, not merely somewhere on a wide ribbon's source segment.
      if (q.x < curve.position.x - .001 || q.x > curve.position.x + size.w + .001 || q.z < curve.position.z - .001 || q.z > curve.position.z + size.d + .001) continue;
      best = { curve, q };
    }
    if (!best) continue;
    const { q, curve } = best, vx = q.x - centre.x, vz = q.z - centre.z;
    const toward = Math.abs(vx) >= Math.abs(vz) ? vx >= 0 ? 0 : 2 : vz >= 0 ? 1 : 3;
    const dir = regular.size === 1 ? ([...regular][0] + 2) & 3 : toward;
    const [dx, dz] = dirs[dir];
    if (dx * vx + dz * vz <= .05) continue;
    const endpoint = endpoints.some(p => distance(p, q) < .3) || Math.abs(vx * q.tx + vz * q.tz) > Math.abs(vx * q.nx + vz * q.nz) * 1.1;
    const length = Math.hypot(vx, vz);
    const start = { x: centre.x - dx * (dx ? w : d) / 2, z: centre.z - dz * (dz ? d : w) / 2 };
    const sign = q.tx * dx + q.tz * dz >= 0 ? 1 : -1;
    // End-on joins meet the curve's tangent. Side streets open normally into a T-junction.
    const ex = endpoint ? q.tx * sign : vx / length, ez = endpoint ? q.tz * sign : vz / length;
    const reach = Math.max(.2, Math.min(1.05, distance(start, q) * .42));
    const p1 = { x: start.x + dx * reach, z: start.z + dz * reach };
    const p2 = { x: q.x - ex * reach, z: q.z - ez * reach };
    const points: Position[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, u = 1 - t;
      points.push({ x: u ** 3 * start.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t ** 3 * q.x,
        z: u ** 3 * start.z + 3 * u * u * t * p1.z + 3 * u * t * t * p2.z + t ** 3 * q.z });
    }
    const roadHalf = getEffectiveSize(curve.type, 'EW').d * .43;
    out.push({ tileId: tile.id, curveId: curve.id, direction: dir, points, startHalf: (dx ? d : w) / 2,
      endHalf: Math.max(.22, roadHalf - (curve.type === BuildingType.ROAD_DIRT ? 0 : .095)), end: { x: q.x, z: q.z }, endpoint });
  }
  return out;
}

export function transitionTangent(plan: RoadTransition, atEnd = true): Position {
  const a = atEnd ? plan.points.at(-2)! : plan.points[0], b = atEnd ? plan.points.at(-1)! : plan.points[1];
  const length = distance(a, b) || 1;
  return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
}
