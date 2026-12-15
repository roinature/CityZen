import * as THREE from 'three';

/**
 * Cheaper copies of detailed models, for drawing them where they cover only a
 * few pixels. They are made from the model itself, once, the first time they
 * are needed, so there are no extra files to keep in step with it.
 */

/** Below this many triangles a model is as cheap as a simpler copy would be. */
const ALREADY_SIMPLE = 64;
/** Fewest leaves a thinned plant keeps. */
const FEWEST_LEAVES = 24;

/**
 * A solid model with its vertices gathered onto a grid of `step`: anything
 * finer than a step disappears. Returns the source itself when that is already
 * simple, and null when nothing is left.
 */
export function simplifySolid(source: THREE.BufferGeometry, step: number): THREE.BufferGeometry | null {
  const position = source.getAttribute('position');
  const count = source.index?.count ?? position.count;
  if (count / 3 <= ALREADY_SIMPLE) return source;
  const clusters = new Map<number, number>();
  const clusterOf = new Int32Array(position.count).fill(-1);
  /** The first vertex of each cluster, which stands for the rest in all but place. */
  const first: number[] = [];
  const sums: number[] = [];
  const cluster = (vertex: number): number => {
    if (clusterOf[vertex] >= 0) return clusterOf[vertex];
    const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex);
    const key = ((Math.round(x / step) + 1024) * 2048 + Math.round(y / step) + 1024) * 2048 + Math.round(z / step) + 1024;
    let id = clusters.get(key);
    if (id === undefined) {
      id = first.length;
      clusters.set(key, id);
      first.push(vertex);
      sums.push(0, 0, 0, 0);
    }
    const at = id * 4;
    sums[at] += x; sums[at + 1] += y; sums[at + 2] += z; sums[at + 3]++;
    return clusterOf[vertex] = id;
  };

  const index: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < count; i += 3) {
    const a = cluster(source.index?.getX(i) ?? i);
    const b = cluster(source.index?.getX(i + 1) ?? i + 1);
    const c = cluster(source.index?.getX(i + 2) ?? i + 2);
    if (a === b || b === c || a === c) continue;
    const low = Math.min(a, b, c), high = Math.max(a, b, c);
    const key = (low * position.count + (a + b + c - low - high)) * position.count + high;
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(a, b, c);
  }
  if (!index.length) return null;
  const out = pick(source, first);
  const places = new Float32Array(first.length * 3);
  for (let i = 0; i < first.length; i++) {
    for (let k = 0; k < 3; k++) places[i * 3 + k] = sums[i * 4 + k] / sums[i * 4 + 3];
  }
  out.setAttribute('position', new THREE.BufferAttribute(places, 3));
  out.setIndex(index);
  if (source.hasAttribute('normal')) {
    out.deleteAttribute('normal');
    out.computeVertexNormals();
  }
  return out;
}

/**
 * Foliage with one leaf (or sprig) in `every`, each grown to cover for the
 * missing ones. Null when the foliage is not made of many like pieces.
 */
export function thinLeaves(source: THREE.BufferGeometry, every: number): THREE.BufferGeometry | null {
  const leaves = loosePieces(source);
  const sizes = leaves.map(leaf => leaf.length).sort((a, b) => a - b);
  if (leaves.length < FEWEST_LEAVES * 2 || sizes[sizes.length - 1] > sizes[sizes.length >> 1] * 4) return null;
  const stride = Math.min(every, leaves.length / FEWEST_LEAVES);
  // Less than the square root, which would make up the whole area: leaves overlap,
  // and larger ones would hide the blossom among them.
  const growth = stride ** 0.35;
  const at = (i: number) => source.index?.getX(i) ?? i;

  const vertices: number[] = [];
  const index: number[] = [];
  /** Each kept vertex's leaf, as the range of vertices it runs to. */
  const ends: number[] = [];
  for (let next = 0; next < leaves.length; next += stride) {
    const renumbered = new Map<number, number>();
    for (const triangle of leaves[Math.floor(next)]) {
      for (let k = 0; k < 3; k++) {
        const vertex = at(triangle * 3 + k);
        let id = renumbered.get(vertex);
        if (id === undefined) {
          renumbered.set(vertex, id = vertices.length);
          vertices.push(vertex);
        }
        index.push(id);
      }
    }
    ends.push(vertices.length);
  }
  const out = pick(source, vertices);
  const from = source.getAttribute('position');
  const places = new Float32Array(vertices.length * 3);
  let start = 0;
  for (const end of ends) {
    const middle = [0, 0, 0];
    for (let i = start; i < end; i++) for (let k = 0; k < 3; k++) middle[k] += from.getComponent(vertices[i], k) / (end - start);
    for (let i = start; i < end; i++) for (let k = 0; k < 3; k++) {
      places[i * 3 + k] = middle[k] + (from.getComponent(vertices[i], k) - middle[k]) * growth;
    }
    start = end;
  }
  out.setAttribute('position', new THREE.BufferAttribute(places, 3));
  out.setIndex(index);
  return out;
}

/** The separate pieces of a model, such as a plant's leaves: the triangles of each, in the model's order. */
function loosePieces(source: THREE.BufferGeometry): number[][] {
  const position = source.getAttribute('position');
  const count = source.index?.count ?? position.count;
  const at = (i: number) => source.index?.getX(i) ?? i;
  const parent = Int32Array.from({ length: position.count }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // A corner may be listed once for each triangle or texture seam it is on.
  const places = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i)},${position.getY(i)},${position.getZ(i)}`;
    const other = places.get(key);
    if (other === undefined) places.set(key, i);
    else parent[find(i)] = find(other);
  }
  for (let i = 0; i < count; i += 3) {
    parent[find(at(i))] = find(at(i + 1));
    parent[find(at(i))] = find(at(i + 2));
  }
  const pieces = new Map<number, number[]>();
  for (let i = 0; i < count; i += 3) {
    const root = find(at(i));
    const piece = pieces.get(root);
    if (piece) piece.push(i / 3);
    else pieces.set(root, [i / 3]);
  }
  return [...pieces.values()];
}

/** The source's attributes for these vertices only, in this order. */
function pick(source: THREE.BufferGeometry, vertices: readonly number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const array = new (attribute.array.constructor as typeof Float32Array)(vertices.length * attribute.itemSize);
    const copy = new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized);
    for (let i = 0; i < vertices.length; i++) {
      for (let k = 0; k < attribute.itemSize; k++) copy.setComponent(i, k, attribute.getComponent(vertices[i], k));
    }
    out.setAttribute(name, copy);
  }
  return out;
}
