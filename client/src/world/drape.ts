import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';

/**
 * Lay geometry built for flat ground onto raised ground, raising every vertex
 * by the ground height under it.
 *
 * The ground is flat triangles: each cell is split by the lines x = k, z = k
 * and x + z = k (its diagonal; see HeightField.heightAt). A road triangle that
 * crossed one of those lines would cut straight through the fold, so triangles
 * are first cut along every such line they cross. Each piece then lies inside
 * one ground triangle and, raised, sits exactly on it. Vertical faces (kerbs,
 * walls) stay vertical, because their top and bottom share an x and z.
 *
 * Returns a new non-indexed geometry with the same attributes, normals
 * recomputed; the input is left alone. Flat ground returns the input itself.
 */
export function drapeGeometry(geometry: THREE.BufferGeometry, field: HeightField | null | undefined): THREE.BufferGeometry {
  if (!field || field.scale === 0) return geometry;
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const names = Object.keys(source.attributes);
  const sizes = names.map(name => source.attributes[name].itemSize);
  const stride = sizes.reduce((sum, size) => sum + size, 0);
  const positionOffset = sizes.slice(0, names.indexOf('position')).reduce((sum, size) => sum + size, 0);
  const vertexCount = source.attributes.position.count;

  // Every attribute of a vertex, packed, so cutting can interpolate all of them at once.
  const packed = new Float32Array(vertexCount * stride);
  names.forEach((name, a) => {
    const attribute = source.attributes[name];
    const offset = sizes.slice(0, a).reduce((sum, size) => sum + size, 0);
    for (let v = 0; v < vertexCount; v++) {
      for (let c = 0; c < sizes[a]; c++) packed[v * stride + offset + c] = attribute.getComponent(v, c);
    }
  });

  const out: number[] = [];
  const x = (vertex: Float32Array) => vertex[positionOffset] / CELL_SIZE;
  const z = (vertex: Float32Array) => vertex[positionOffset + 2] / CELL_SIZE;
  const lines: Array<(vertex: Float32Array) => number> = [x, z, vertex => x(vertex) + z(vertex)];

  for (let t = 0; t < vertexCount; t += 3) {
    let pieces: Float32Array[][] = [[0, 1, 2].map(i => packed.slice((t + i) * stride, (t + i + 1) * stride))];
    for (const measure of lines) {
      const next: Float32Array[][] = [];
      for (const polygon of pieces) next.push(...cutAlong(polygon, measure, stride));
      pieces = next;
    }
    for (const polygon of pieces) {
      // Each piece is convex: fan it into triangles.
      for (let i = 1; i + 1 < polygon.length; i++) {
        for (const vertex of [polygon[0], polygon[i], polygon[i + 1]]) {
          for (let c = 0; c < stride; c++) out.push(vertex[c]);
        }
      }
    }
  }

  const count = out.length / stride;
  const result = new THREE.BufferGeometry();
  names.forEach((name, a) => {
    const offset = sizes.slice(0, a).reduce((sum, size) => sum + size, 0);
    const values = new Float32Array(count * sizes[a]);
    for (let v = 0; v < count; v++) {
      for (let c = 0; c < sizes[a]; c++) values[v * sizes[a] + c] = out[v * stride + offset + c];
    }
    if (name === 'position') {
      for (let v = 0; v < count; v++) {
        values[v * 3 + 1] += field.heightAt(values[v * 3] / CELL_SIZE, values[v * 3 + 2] / CELL_SIZE) * CELL_SIZE;
      }
    }
    result.setAttribute(name, new THREE.BufferAttribute(values, sizes[a], source.attributes[name].normalized));
  });
  if (result.attributes.normal) result.computeVertexNormals();
  result.computeBoundingBox();
  result.computeBoundingSphere();
  if (source !== geometry) source.dispose();
  return result;
}

/**
 * Cut a convex polygon along every line `measure = k` (k a whole number) that
 * passes through its inside. Polygons touching a line only at an edge or a
 * corner are not cut.
 */
function cutAlong(polygon: Float32Array[], measure: (vertex: Float32Array) => number, stride: number): Float32Array[][] {
  const values = polygon.map(measure);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const first = Math.floor(low) + 1;
  if (first >= high) return [polygon];
  const pieces: Float32Array[][] = [];
  let rest = polygon;
  for (let k = first; k < high; k++) {
    const [below, above] = split(rest, measure, k, stride);
    if (below.length >= 3) pieces.push(below);
    rest = above;
    if (rest.length < 3) break;
  }
  if (rest.length >= 3) pieces.push(rest);
  return pieces;
}

/** The parts of a convex polygon on either side of `measure = k`. */
function split(polygon: Float32Array[], measure: (vertex: Float32Array) => number, k: number, stride: number): [Float32Array[], Float32Array[]] {
  const below: Float32Array[] = [];
  const above: Float32Array[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const da = measure(a) - k;
    const db = measure(b) - k;
    if (da <= 0) below.push(a);
    if (da >= 0) above.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      const crossing = new Float32Array(stride);
      for (let c = 0; c < stride; c++) crossing[c] = a[c] + (b[c] - a[c]) * t;
      below.push(crossing);
      above.push(crossing);
    }
  }
  return [below, above];
}

/**
 * drapeGeometry for a piece that belongs to an object standing at (x, baseY, z)
 * in world units: the geometry is moved into place, draped, and moved back, so
 * it stays in the object's own coordinates while its vertices sit on the ground.
 * Flat ground returns the input itself.
 */
export function drapeAt(
  geometry: THREE.BufferGeometry,
  field: HeightField | null | undefined,
  x: number,
  z: number,
  baseY = 0,
): THREE.BufferGeometry {
  if (!field || field.scale === 0) return geometry;
  const draped = drapeGeometry(geometry.clone().translate(x, 0, z), field);
  return draped.translate(-x, -baseY, -z);
}
