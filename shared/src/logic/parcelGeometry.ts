import type { Position } from '../types/grid.js';
const EPS = 1e-8;
export interface PolygonBounds { x: number; z: number; w: number; d: number }
export function polygonArea(points: readonly Position[]): number {
  let sum = 0; for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; sum += a.x * b.z - a.z * b.x; }
  return Math.abs(sum) / 2;
}
export function polygonBounds(points: readonly Position[]): PolygonBounds {
  const x = Math.min(...points.map(p => p.x)), z = Math.min(...points.map(p => p.z));
  return { x, z, w: Math.max(...points.map(p => p.x)) - x, d: Math.max(...points.map(p => p.z)) - z };
}
export function polygonCentroid(points: readonly Position[]): Position {
  let area = 0, x = 0, z = 0;
  for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length], k = a.x * b.z - b.x * a.z; area += k; x += (a.x + b.x) * k; z += (a.z + b.z) * k; }
  return Math.abs(area) > EPS ? { x: x / (area * 3), z: z / (area * 3) } : { x: points[0]?.x ?? 0, z: points[0]?.z ?? 0 };
}
export function pointSegmentDistance(p: Position, a: Position, b: Position): number {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}
export function pointInPolygon(p: Position, polygon: readonly Position[], boundary = true): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j], b = polygon[i];
    if (pointSegmentDistance(p, a, b) < EPS) return boundary;
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
const cross = (a: Position, b: Position, c: Position) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
function properCross(a: Position, b: Position, c: Position, d: Position): boolean {
  const ac=cross(a,b,c),ad=cross(a,b,d),ca=cross(c,d,a),cb=cross(c,d,b);
  // Test each orientation against the tolerance: multiplying tiny round-off by a
  // long edge otherwise reports a crossing where curved lots share a boundary.
  return ((ac>EPS && ad< -EPS)||(ac< -EPS && ad>EPS))
    && ((ca>EPS && cb< -EPS)||(ca< -EPS && cb>EPS));
}
export function simplePolygon(p: readonly Position[]): boolean {
  if (p.length < 3 || polygonArea(p) < .02) return false;
  for (let i = 0; i < p.length; i++) for (let j = i + 2; j < p.length; j++) {
    if (i === 0 && j === p.length - 1) continue;
    if (properCross(p[i], p[(i + 1) % p.length], p[j], p[(j + 1) % p.length])) return false;
  }
  return true;
}
/** Positive-area overlap. Shared edges and corners do not claim the neighbour's land. */
export function polygonsOverlap(a: readonly Position[], b: readonly Position[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const x = polygonBounds(a), y = polygonBounds(b);
  if (x.x + x.w <= y.x + EPS || y.x + y.w <= x.x + EPS || x.z + x.d <= y.z + EPS || y.z + y.d <= x.z + EPS) return false;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (properCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  if (a.some(p => pointInPolygon(p, b, false)) || b.some(p => pointInPolygon(p, a, false))) return true;
  // Identical/collinear polygons may have no strictly interior vertex.
  for (const [p, q] of [[a, b], [b, a]]) {
    const centre = polygonCentroid(p);
    if (pointInPolygon(centre, p, false) && pointInPolygon(centre, q, false)) return true;
    for (let i = 0; i < p.length; i++) {
      const v = p[i], w = p[(i + 1) % p.length], length = Math.hypot(w.x - v.x, w.z - v.z) || 1;
      for (const side of [-1, 1]) {
        const sample = { x: (v.x + w.x) / 2 - (w.z - v.z) / length * 1e-6 * side, z: (v.z + w.z) / 2 + (w.x - v.x) / length * 1e-6 * side };
        if (pointInPolygon(sample, p, false) && pointInPolygon(sample, q, false)) return true;
      }
    }
  }
  return false;
}
export function rectanglePolygon(x: number, z: number, w: number, d: number): Position[] {
  return [{ x, z }, { x: x + w, z }, { x: x + w, z: z + d }, { x, z: z + d }];
}

/** Exact union area of linear polygon boundaries, by vertical slabs split at every edge crossing. */
export function polygonUnionArea(polygons: readonly (readonly Position[])[]): number {
  const edges = polygons.flatMap(p => p.map((a, i) => [a, p[(i + 1) % p.length]] as const));
  const xs = new Set(polygons.flatMap(p => p.map(v => v.x)));
  for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
    const [a, b] = edges[i], [c, d] = edges[j], ax = b.x - a.x, az = b.z - a.z, bx = d.x - c.x, bz = d.z - c.z;
    const det = ax * bz - az * bx; if (Math.abs(det) < EPS) continue;
    const t = ((c.x - a.x) * bz - (c.z - a.z) * bx) / det, u = ((c.x - a.x) * az - (c.z - a.z) * ax) / det;
    if (t > 0 && t < 1 && u > 0 && u < 1) xs.add(a.x + t * ax);
  }
  const sorted = [...xs].sort((a, b) => a - b); let area = 0;
  for (let i = 1; i < sorted.length; i++) {
    const x = (sorted[i - 1] + sorted[i]) / 2, intervals: Array<[number, number]> = [];
    for (const p of polygons) {
      const cuts: number[] = [];
      for (let k = 0; k < p.length; k++) { const a = p[k], b = p[(k + 1) % p.length]; if ((a.x > x) === (b.x > x)) continue; cuts.push(a.z + (b.z - a.z) * (x - a.x) / (b.x - a.x)); }
      cuts.sort((a, b) => a - b); for (let k = 0; k + 1 < cuts.length; k += 2) intervals.push([cuts[k], cuts[k + 1]]);
    }
    intervals.sort((a, b) => a[0] - b[0]); let length = 0, start = Infinity, end = -Infinity;
    for (const [a, b] of intervals) { if (a > end) { if (end > start) length += end - start; start = a; end = b; } else end = Math.max(end, b); }
    if (end > start) length += end - start;
    area += length * (sorted[i] - sorted[i - 1]);
  }
  return area;
}
