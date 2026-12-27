import * as THREE from 'three';

/** One distant town's tile, as an offset in tiles from the town on screen, whose ground the countryside makes way for. */
export interface GroundCutout {
  dx: number;
  dz: number;
}

let cutouts: GroundCutout[] = [];
let key = '';
const listeners = new Set<() => void>();

/**
 * The distant town tiles drawn beyond the region window, so the countryside
 * beyond the region (RegionCountryside) can leave their ground open. RegionView
 * sets them; Terrain listens and draws the countryside again.
 */
export function setDistantTownCutouts(next: readonly GroundCutout[]): void {
  const sorted = [...next].sort((a, b) => a.dx - b.dx || a.dz - b.dz);
  const nextKey = sorted.map(c => `${c.dx},${c.dz}`).join(';');
  if (nextKey === key) return;
  key = nextKey;
  cutouts = sorted;
  for (const listener of listeners) listener();
}

export function distantTownCutouts(): readonly GroundCutout[] {
  return cutouts;
}

export function onDistantTownCutouts(listener: () => void): void {
  listeners.add(listener);
}

type Vertex = number[]; // x, y, z, r, g, b

const EPS = 1e-6;

function lerp(a: Vertex, b: Vertex, t: number): Vertex {
  return a.map((v, i) => v + (b[i] - v) * t);
}

/** The part of a convex polygon on the side `side(v) >= 0`. */
function clipHalf(poly: Vertex[], side: (v: Vertex) => number): Vertex[] {
  const out: Vertex[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = side(a), db = side(b);
    if (da >= -EPS) out.push(a);
    if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) out.push(lerp(a, b, da / (da - db)));
  }
  return out;
}

/** The parts of a convex polygon outside the rectangle [x0, x1] × [z0, z1], as convex polygons. */
function outsideRect(poly: Vertex[], x0: number, x1: number, z0: number, z1: number): Vertex[][] {
  const pieces: Vertex[][] = [];
  let rest = poly;
  const split = (side: (v: Vertex) => number) => {
    const outside = clipHalf(rest, side);
    if (outside.length >= 3) pieces.push(outside);
    rest = clipHalf(rest, v => -side(v));
  };
  split(v => x0 - v[0]);
  if (rest.length >= 3) split(v => v[0] - x1);
  if (rest.length >= 3) split(v => z0 - v[2]);
  if (rest.length >= 3) split(v => v[2] - z1);
  return pieces;
}

/**
 * The countryside geometry with the ground under each cut-out tile taken out,
 * so a distant town's own terrain shows there instead of being buried under
 * (or floating over) the smoothed countryside. `size` is a tile's width.
 */
export function cutOutTiles(geometry: THREE.BufferGeometry, cutouts: readonly GroundCutout[], size: number): THREE.BufferGeometry {
  if (!cutouts.length) return geometry;
  const position = geometry.attributes.position;
  const colour = geometry.attributes.color;
  const index = geometry.index;
  const vertex = (i: number): Vertex => [
    position.getX(i), position.getY(i), position.getZ(i),
    colour ? colour.getX(i) : 1, colour ? colour.getY(i) : 1, colour ? colour.getZ(i) : 1,
  ];
  const count = index ? index.count : position.count;
  const out: Vertex[] = [];
  for (let t = 0; t < count; t += 3) {
    let pieces: Vertex[][] = [[0, 1, 2].map(k => vertex(index ? index.getX(t + k) : t + k))];
    const xs = pieces[0].map(v => v[0]), zs = pieces[0].map(v => v[2]);
    const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (const { dx, dz } of cutouts) {
      const x0 = dx * size, x1 = x0 + size, z0 = dz * size, z1 = z0 + size;
      if (maxX <= x0 || minX >= x1 || maxZ <= z0 || minZ >= z1) continue;
      pieces = pieces.flatMap(piece => outsideRect(piece, x0, x1, z0, z1));
      if (!pieces.length) break;
    }
    for (const piece of pieces) {
      for (let k = 1; k + 1 < piece.length; k++) out.push(piece[0], piece[k], piece[k + 1]);
    }
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(out.flatMap(v => v.slice(0, 3)), 3));
  if (colour) result.setAttribute('color', new THREE.Float32BufferAttribute(out.flatMap(v => v.slice(3, 6)), 3));
  result.computeVertexNormals();
  result.computeBoundingSphere();
  geometry.dispose();
  return result;
}
