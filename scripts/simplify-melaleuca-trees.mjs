// Thin the Melaleuca foliage to a per-tree triangle budget. Edge collapse cannot reduce thousands of
// disconnected leaves, so keep a spatially even subset, rebuild each as an enlarged two-triangle card
// and reuse its UV mapping. Safe to rerun: trees already within budget are left untouched.
import { readFileSync, writeFileSync } from 'node:fs';

const BUDGET = 6_000; // triangles per tree
const MAX_LEAF_GROWTH = 5; // linear enlargement, enough to keep the canopy's leaf area
const MAX_BLOOM_GROWTH = 2; // flowers and fruit look blotchy when enlarged further

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Leaves of a non-indexed primitive: triangles sharing an edge with matching position and UV. */
function components(position, uv) {
  const parent = Array.from({ length: position.length / 9 }, (_, i) => i);
  const find = x => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  const edges = new Map();
  const key = i => `${position[i * 3]},${position[i * 3 + 1]},${position[i * 3 + 2]},${uv[i * 2]},${uv[i * 2 + 1]}`;
  for (let triangle = 0; triangle < parent.length; triangle++) {
    const corners = [0, 1, 2].map(k => key(triangle * 3 + k));
    for (let k = 0; k < 3; k++) {
      const a = corners[k], b = corners[(k + 1) % 3], edge = a < b ? `${a}|${b}` : `${b}|${a}`;
      const other = edges.get(edge);
      if (other === undefined) edges.set(edge, triangle);
      else parent[find(triangle)] = find(other);
    }
  }
  const groups = new Map();
  for (let triangle = 0; triangle < parent.length; triangle++) {
    const root = find(triangle);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(triangle * 3, triangle * 3 + 1, triangle * 3 + 2);
  }
  return [...groups.values()];
}

/** Least-squares affine map from UV to position, evaluated on the corners of the UV bounds. */
function card(vertices, position, uv) {
  const n = vertices.length;
  const mean = [0, 0, 0, 0, 0];
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const v of vertices) {
    for (let k = 0; k < 3; k++) mean[k] += position[v * 3 + k] / n;
    for (let k = 0; k < 2; k++) {
      mean[3 + k] += uv[v * 2 + k] / n;
      lo[k] = Math.min(lo[k], uv[v * 2 + k]); hi[k] = Math.max(hi[k], uv[v * 2 + k]);
    }
  }
  let uu = 0, uw = 0, ww = 0;
  const pu = [0, 0, 0], pw = [0, 0, 0];
  for (const v of vertices) {
    const u = uv[v * 2] - mean[3], w = uv[v * 2 + 1] - mean[4];
    uu += u * u; uw += u * w; ww += w * w;
    for (let k = 0; k < 3; k++) { const p = position[v * 3 + k] - mean[k]; pu[k] += p * u; pw[k] += p * w; }
  }
  const det = uu * ww - uw * uw;
  if (!(det > 1e-12 * (uu + ww) ** 2)) return undefined;
  const du = pu.map((p, k) => (p * ww - pw[k] * uw) / det);
  const dw = pw.map((p, k) => (p * uu - pu[k] * uw) / det);
  let error = 0, spread = 0;
  for (const v of vertices) for (let k = 0; k < 3; k++) {
    const p = position[v * 3 + k] - mean[k];
    error += (p - du[k] * (uv[v * 2] - mean[3]) - dw[k] * (uv[v * 2 + 1] - mean[4])) ** 2;
    spread += p * p;
  }
  const corners = [[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]].map(([u, w]) => ({
    uv: [u, w], position: [0, 1, 2].map(k => mean[k] + du[k] * (u - mean[3]) + dw[k] * (w - mean[4])),
  }));
  return { corners, centre: mean.slice(0, 3), residual: Math.sqrt(error / spread) };
}

const centroid = (vertices, position) => [0, 1, 2].map(k => vertices.reduce((sum, v) => sum + position[v * 3 + k], 0) / vertices.length);

function area(position, vertices) {
  let total = 0;
  for (let i = 0; i < vertices.length; i += 3) {
    const edge = j => [0, 1, 2].map(k => position[vertices[i + j] * 3 + k] - position[vertices[i] * 3 + k]);
    total += Math.hypot(...cross(edge(1), edge(2))) / 2;
  }
  return total;
}

const quadArea = corners => {
  const edge = i => corners[i].position.map((p, k) => p - corners[0].position[k]);
  return Math.hypot(...cross(edge(1), edge(3)));
};

function morton(point, min, size) {
  let code = 0;
  const q = point.map((p, k) => Math.min(1023, Math.max(0, Math.floor((p - min[k]) / size * 1024))));
  for (let bit = 9; bit >= 0; bit--) for (let k = 0; k < 3; k++) code = code * 2 + ((q[k] >> bit) & 1);
  return code;
}

for (let variant = 1; variant <= 6; variant++) {
  const file = new URL(`../client/public/models/tree/melaleuca-${variant}.glb`, import.meta.url);
  const data = readFileSync(file);
  const jsonLength = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
  if (gltf.extensionsUsed?.includes('EXT_meshopt_compression')) { console.log(`melaleuca-${variant}: already thinned and compressed`); continue; }
  const binary = data.subarray(28 + jsonLength);
  const read = index => {
    const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
    const width = { VEC2: 2, VEC3: 3 }[accessor.type];
    const start = binary.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    return new Float32Array(binary.buffer.slice(start, start + accessor.count * width * 4));
  };
  const primitives = gltf.meshes.flatMap(mesh => mesh.primitives).map(primitive => {
    if (primitive.indices !== undefined) throw new Error('Expected non-indexed Melaleuca geometry');
    const position = read(primitive.attributes.POSITION), uv = read(primitive.attributes.TEXCOORD_0);
    return { primitive, position, uv, normal: read(primitive.attributes.NORMAL), groups: components(position, uv) };
  });
  const before = primitives.reduce((sum, p) => sum + p.position.length / 9, 0);
  if (before <= BUDGET * 1.05) { console.log(`melaleuca-${variant}: ${before} triangles, within budget`); continue; }
  const total = primitives.reduce((sum, p) => sum + p.groups.length, 0);
  // A tree with only a few large curved pieces keeps whole originals instead of flattening them.
  const whole = total * 2 < BUDGET;
  const keep = Math.min(1, whole ? BUDGET / before : BUDGET / 2 / total);

  const chunks = [], views = [], accessors = [];
  let offset = 0, after = 0, worst = 0, unfitted = 0;
  const add = (values, type, bounds) => {
    const array = new Float32Array(values);
    views.push({ buffer: 0, byteOffset: offset, byteLength: array.byteLength, target: 34962 });
    chunks.push(Buffer.from(array.buffer)); offset += array.byteLength;
    const accessor = { bufferView: views.length - 1, componentType: 5126, count: array.length / (type === 'VEC2' ? 2 : 3), type };
    if (bounds) {
      accessor.min = [Infinity, Infinity, Infinity]; accessor.max = [-Infinity, -Infinity, -Infinity];
      array.forEach((v, i) => { accessor.min[i % 3] = Math.min(accessor.min[i % 3], v); accessor.max[i % 3] = Math.max(accessor.max[i % 3], v); });
    }
    return accessors.push(accessor) - 1;
  };

  for (const { primitive, position, uv, normal, groups } of primitives) {
    const bounds = gltf.accessors[primitive.attributes.POSITION];
    const size = Math.max(...bounds.max.map((v, k) => v - bounds.min[k]));
    const cards = groups.map(vertices => ({ vertices, fit: whole ? { centre: centroid(vertices, position), residual: 0 } : card(vertices, position, uv) }));
    unfitted += cards.filter(c => !c.fit).length;
    const usable = cards.filter(c => c.fit)
      .map(c => ({ ...c, order: morton(c.fit.centre, bounds.min, size) }))
      .sort((a, b) => a.order - b.order);
    const count = Math.max(1, Math.round(usable.length * keep));
    const chosen = Array.from({ length: count }, (_, i) => usable[Math.floor((i + 0.5) * usable.length / count)]);
    // Enlarge the survivors until they cover the same surface as the original foliage.
    const original = area(position, Array.from({ length: position.length / 3 }, (_, i) => i));
    const kept = chosen.reduce((sum, c) => sum + (whole ? area(position, c.vertices) : quadArea(c.fit.corners)), 0);
    const limit = /leaf/i.test(gltf.materials[primitive.material].name) ? MAX_LEAF_GROWTH : MAX_BLOOM_GROWTH;
    const growth = Math.min(limit, Math.sqrt(original / kept));
    const out = { position: [], normal: [], uv: [] };
    for (let i = 0; i < count; i++) {
      const { vertices, fit } = chosen[i];
      worst = Math.max(worst, fit.residual);
      if (whole) {
        for (const v of vertices) {
          out.position.push(...fit.centre.map((c, k) => c + (position[v * 3 + k] - c) * growth));
          out.uv.push(uv[v * 2], uv[v * 2 + 1]);
          out.normal.push(...normal.subarray(v * 3, v * 3 + 3));
        }
        after += vertices.length / 3;
        continue;
      }
      const corners = fit.corners.map(c => ({ uv: c.uv, position: c.position.map((p, k) => fit.centre[k] + (p - fit.centre[k]) * growth) }));
      const edge = i => corners[i].position.map((p, k) => p - corners[0].position[k]);
      let face = cross(edge(1), edge(3));
      const average = [0, 1, 2].map(k => vertices.reduce((sum, v) => sum + normal[v * 3 + k], 0));
      const flip = face.reduce((sum, v, k) => sum + v * average[k], 0) < 0;
      if (flip) face = face.map(v => -v);
      const length = Math.hypot(...face) || 1;
      for (const index of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
        out.position.push(...corners[index].position);
        out.uv.push(...corners[index].uv);
        out.normal.push(...face.map(v => v / length));
      }
    }
    if (!whole) after += count * 2;
    primitive.attributes = { POSITION: add(out.position, 'VEC3', true), NORMAL: add(out.normal, 'VEC3'), TEXCOORD_0: add(out.uv, 'VEC2') };
  }

  gltf.accessors = accessors; gltf.bufferViews = views; gltf.buffers = [{ byteLength: offset }];
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + offset, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  binHeader.writeUInt32LE(offset, 0); binHeader.writeUInt32LE(0x004e4942, 4);
  const output = Buffer.concat([header, json, binHeader, ...chunks]);
  writeFileSync(file, output);
  console.log(`melaleuca-${variant}: ${before} → ${after} triangles, ${(data.length / 1e6).toFixed(1)} → ${(output.length / 1e6).toFixed(2)} MB (worst card fit ${worst.toFixed(2)}, unfitted ${unfitted}/${total})`);
}
