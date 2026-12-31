import { BuildingType, type PlacedBuilding } from '../types/building.js';
import type { Position } from '../types/grid.js';
import { getEffectiveSize } from './placement.js';

export type TransportDrawMode = 'tile' | 'freeform';
/** Cell-space segment, including shared vertex normals so neighbouring pieces meet exactly. */
export interface FreeformSegment {
  a: Position;
  b: Position;
  n0: Position;
  n1: Position;
  distance: number;
}
export interface FreeformPiece { position: Position; segments: FreeformSegment[] }

export function supportsFreeformTransport(type: BuildingType | null): boolean {
  return type === BuildingType.ROAD_DIRT || type === BuildingType.ROAD_STREET
    || type === BuildingType.ROAD_AVENUE || type === BuildingType.ROAD_HIGHWAY
    || type === BuildingType.RAIL_TRACK || type === BuildingType.RAIL_ELECTRIFIED;
}

export function freeformHalfWidth(type: BuildingType): number {
  return getEffectiveSize(type, 'EW').d * 0.43;
}

/** Reject malformed or unbounded network input before doing geometry work. */
export function isValidFreeformPath(points: unknown, size: number): points is Position[] {
  if (!Array.isArray(points) || points.length < 2 || points.length > 2048) return false;
  let length = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)
      || p.x < 0 || p.z < 0 || p.x >= size || p.z >= size) return false;
    if (i) length += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
  }
  return length >= 0.1 && length <= size * 8;
}

/** Two corner-cutting passes preserve the endpoints and soften a hand-drawn stroke. */
export function smoothTransportStroke(points: readonly Position[]): Position[] {
  let result = points.map(p => ({ ...p }));
  for (let pass = 0; pass < 2 && result.length > 2; pass++) {
    const next: Position[] = [result[0]];
    for (let i = 1; i < result.length; i++) {
      const a = result[i - 1], b = result[i];
      next.push({ x: a.x * .75 + b.x * .25, z: a.z * .75 + b.z * .25 },
        { x: a.x * .25 + b.x * .75, z: a.z * .25 + b.z * .75 });
    }
    next.push(result[result.length - 1]);
    result = next;
  }
  return result;
}

export function transportBand(s: FreeformSegment, low: number, high: number): Position[] {
  return [
    { x: s.a.x + s.n0.x * low, z: s.a.z + s.n0.z * low },
    { x: s.b.x + s.n1.x * low, z: s.b.z + s.n1.z * low },
    { x: s.b.x + s.n1.x * high, z: s.b.z + s.n1.z * high },
    { x: s.a.x + s.n0.x * high, z: s.a.z + s.n0.z * high },
  ];
}

/** Clip a ribbon to its reserved footprint; bulldozing a piece only removes that piece. */
export function clipTransportPolygon(points: readonly Position[], x: number, z: number, w: number, d: number): Position[] {
  let out = [...points];
  for (const [axis, edge, sign] of [['x', x, 1], ['x', x + w, -1], ['z', z, 1], ['z', z + d, -1]] as const) {
    const input = out; out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i], b = input[(i + 1) % input.length];
      const da = (a[axis] - edge) * sign, db = (b[axis] - edge) * sign;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    }
  }
  return out;
}

/** The host derives occupied footprints from the ribbon, never from client-supplied cells. */
export function planFreeformTransport(points: readonly Position[], type: BuildingType, size: number): FreeformPiece[] {
  if (!supportsFreeformTransport(type) || !isValidFreeformPath(points, size)) return [];
  const clean: Position[] = [{ ...points[0] }];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 1e-5) continue;
    const steps = Math.ceil(length / .2);
    for (let j = 1; j <= steps; j++) clean.push({ x: a.x + (b.x - a.x) * j / steps, z: a.z + (b.z - a.z) * j / steps });
  }
  if (clean.length < 2) return [];
  const normals = clean.map((p, i) => {
    const a = clean[Math.max(0, i - 1)], b = clean[Math.min(clean.length - 1, i + 1)];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: -(b.z - a.z) / length, z: (b.x - a.x) / length };
  });
  const { w, d } = getEffectiveSize(type, 'EW');
  const half = freeformHalfWidth(type);
  const pieces = new Map<string, FreeformPiece>();
  let distance = 0;
  for (let i = 1; i < clean.length; i++) {
    const a = clean[i - 1], b = clean[i];
    const segment = { a, b, n0: normals[i - 1], n1: normals[i], distance };
    distance += Math.hypot(b.x - a.x, b.z - a.z);
    const band = transportBand(segment, -half, half);
    const minX = Math.max(0, Math.floor(Math.min(...band.map(p => p.x)) / w) * w);
    const minZ = Math.max(0, Math.floor(Math.min(...band.map(p => p.z)) / d) * d);
    const maxX = Math.min(size - w, Math.floor(Math.max(...band.map(p => p.x)) / w) * w);
    const maxZ = Math.min(size - d, Math.floor(Math.max(...band.map(p => p.z)) / d) * d);
    for (let x = minX; x <= maxX; x += w) for (let z = minZ; z <= maxZ; z += d) {
      const clipped = clipTransportPolygon(band, x, z, w, d);
      let area = 0;
      for (let j = 0; j < clipped.length; j++) {
        const p = clipped[j], q = clipped[(j + 1) % clipped.length];
        area += p.x * q.z - p.z * q.x;
      }
      if (Math.abs(area) < 1e-7) continue;
      const key = `${x},${z}`;
      let piece = pieces.get(key);
      if (!piece) { piece = { position: { x, z }, segments: [] }; pieces.set(key, piece); }
      piece.segments.push(segment);
    }
  }
  return [...pieces.values()];
}

/** Read-only geometry signature for renderer caches and saved layouts. */
export function freeformTransportKey(b: PlacedBuilding): string {
  return b.freeformSegments ? JSON.stringify(b.freeformSegments) : '';
}
