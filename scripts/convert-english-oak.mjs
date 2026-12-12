// Convert the supplied English Oak GLB (about 216,000 triangles) into
// client/public/models/tree/english-oak.glb, small enough to instance along every street:
// - bark: simplified with meshoptimizer to BARK_TRIANGLES, keeping its ambient-occlusion vertex colors;
// - leaves: a spatially even subset of the leaf cards, each flattened to a two-triangle quad and
//   enlarged so the canopy keeps roughly the same leaf area.
// Textures are written by scripts/prepare-english-oak-textures.py and referenced from textures/.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const source = process.argv[2] ?? '/Users/roibenhaim/Downloads/english-oak-334.glb';
const output = new URL('../client/public/models/tree/english-oak.glb', import.meta.url);

const BARK_TRIANGLES = 3_000;
const TWIG_MIN = 0.1; // branch pieces shorter than this share of the tree's height are left out
const LEAF_CARDS = 2_500; // two triangles each
const MAX_LEAF_GROWTH = 4; // linear enlargement of a kept leaf
const OUTWARD_NORMALS = 0.7; // share of each leaf normal that points away from the canopy's centre

const data = readFileSync(source);
const jsonLength = data.readUInt32LE(12);
const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
const binary = data.subarray(28 + jsonLength);
const read = index => {
  const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
  const Type = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[accessor.componentType];
  const start = binary.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return new Type(binary.buffer.slice(start, start + accessor.count * width * Type.BYTES_PER_ELEMENT));
};
const primitiveOf = name => {
  const node = gltf.nodes.find(n => n.name === name && n.mesh !== undefined);
  if (!node) throw new Error(`No "${name}" mesh in ${source}`);
  const primitive = gltf.meshes[node.mesh].primitives[0];
  const attributes = Object.fromEntries(Object.entries(primitive.attributes).map(([key, index]) => [key, read(index)]));
  return { ...attributes, indices: read(primitive.indices) };
};

// ---- Bark --------------------------------------------------------------------------------------
await MeshoptSimplifier.ready;
const bark = primitiveOf('bark');
const barkBefore = bark.indices.length / 3;
// The bark is ~1,700 separate branch pieces. Their open ends stop the simplifier, so the small twigs,
// hidden inside the canopy, are left out first.
const parent = Array.from({ length: bark.POSITION.length / 3 }, (_, i) => i);
const find = x => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
for (let t = 0; t < bark.indices.length; t += 3) {
  parent[find(bark.indices[t + 1])] = find(bark.indices[t]);
  parent[find(bark.indices[t + 2])] = find(bark.indices[t]);
}
const pieceBounds = new Map();
for (let v = 0; v < parent.length; v++) {
  const root = find(v);
  const box = pieceBounds.get(root) ?? { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  for (let k = 0; k < 3; k++) {
    box.lo[k] = Math.min(box.lo[k], bark.POSITION[v * 3 + k]);
    box.hi[k] = Math.max(box.hi[k], bark.POSITION[v * 3 + k]);
  }
  pieceBounds.set(root, box);
}
const treeHeight = Math.max(...[...pieceBounds.values()].map(box => box.hi[1]));
const kept = [];
for (let t = 0; t < bark.indices.length; t += 3) {
  const box = pieceBounds.get(find(bark.indices[t]));
  if (Math.hypot(...box.hi.map((h, k) => h - box.lo[k])) >= TWIG_MIN * treeHeight) kept.push(bark.indices[t], bark.indices[t + 1], bark.indices[t + 2]);
}
const [simplified, barkError] = MeshoptSimplifier.simplify(
  new Uint32Array(kept), bark.POSITION, 3, BARK_TRIANGLES * 3, 0.05,
);
// Drop the vertices the simplified mesh no longer uses.
const remap = new Int32Array(bark.POSITION.length / 3).fill(-1);
const used = [];
const barkIndices = new Uint32Array(simplified.length);
simplified.forEach((v, i) => {
  if (remap[v] < 0) { remap[v] = used.length; used.push(v); }
  barkIndices[i] = remap[v];
});
const pick = (array, width) => {
  const out = new Float32Array(used.length * width);
  used.forEach((v, i) => out.set(array.subarray(v * width, v * width + width), i * width));
  return out;
};
const barkOut = {
  POSITION: pick(bark.POSITION, 3), NORMAL: pick(bark.NORMAL, 3),
  COLOR_0: pick(bark.COLOR_0, 3), TEXCOORD_0: pick(bark.TEXCOORD_0, 2), indices: barkIndices,
};

// ---- Leaves ------------------------------------------------------------------------------------
// Each leaf is six vertices in two rows of three (0 1 2 / 3 4 5) and four triangles.
const leaf = primitiveOf('leaf');
const leafCount = leaf.POSITION.length / 18;
if (!Number.isInteger(leafCount) || leaf.indices.length !== leafCount * 12) throw new Error('Unexpected leaf layout');
for (let l = 0; l < Math.min(leafCount, 50); l++) {
  for (let k = 0; k < 12; k++) if (Math.floor(leaf.indices[l * 12 + k] / 6) !== l) throw new Error('Leaf vertices are not grouped by six');
}
const centre = l => [0, 1, 2].map(k => {
  let sum = 0;
  for (let v = 0; v < 6; v++) sum += leaf.POSITION[(l * 6 + v) * 3 + k];
  return sum / 6;
});
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < leaf.POSITION.length; i++) { lo[i % 3] = Math.min(lo[i % 3], leaf.POSITION[i]); hi[i % 3] = Math.max(hi[i % 3], leaf.POSITION[i]); }
const extent = Math.max(...hi.map((v, k) => v - lo[k]));
function morton(point) {
  let code = 0;
  const q = point.map((p, k) => Math.min(1023, Math.max(0, Math.floor((p - lo[k]) / extent * 1024))));
  for (let bit = 9; bit >= 0; bit--) for (let k = 0; k < 3; k++) code = code * 2 + ((q[k] >> bit) & 1);
  return code;
}
const ordered = Array.from({ length: leafCount }, (_, l) => ({ l, c: centre(l) }))
  .map(entry => ({ ...entry, order: morton(entry.c) }))
  .sort((a, b) => a.order - b.order);
const keep = Math.min(LEAF_CARDS, leafCount);
const growth = Math.min(MAX_LEAF_GROWTH, Math.sqrt(leafCount / keep));
const corners = [0, 2, 5, 3];
const leafOut = {
  POSITION: new Float32Array(keep * 12), NORMAL: new Float32Array(keep * 12),
  COLOR_0: new Float32Array(keep * 12), TEXCOORD_0: new Float32Array(keep * 8), indices: new Uint32Array(keep * 6),
};
for (let i = 0; i < keep; i++) {
  const { l, c } = ordered[Math.floor((i + 0.5) * leafCount / keep)];
  corners.forEach((corner, j) => {
    const v = l * 6 + corner, o = i * 4 + j;
    for (let k = 0; k < 3; k++) {
      leafOut.POSITION[o * 3 + k] = c[k] + (leaf.POSITION[v * 3 + k] - c[k]) * growth;
      leafOut.NORMAL[o * 3 + k] = leaf.NORMAL[v * 3 + k];
      leafOut.COLOR_0[o * 3 + k] = leaf.COLOR_0[v * 3 + k];
    }
    leafOut.TEXCOORD_0[o * 2] = leaf.TEXCOORD_0[v * 2];
    leafOut.TEXCOORD_0[o * 2 + 1] = leaf.TEXCOORD_0[v * 2 + 1];
  });
  leafOut.indices.set([0, 1, 2, 0, 2, 3].map(k => i * 4 + k), i * 6);
}

// The source darkens its leaves with vertex colors (mean about 0.47) and lights them by their own
// facing, which leaves half the canopy black at city scale. Keep the per-leaf variation but bring its
// mean to 1, and bend each normal toward the outward direction from the canopy's centre.
const canopy = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2);
canopy[1] = lo[1] + (hi[1] - lo[1]) * 0.4;
let colorSum = 0;
for (const value of leafOut.COLOR_0) colorSum += value;
const colorScale = leafOut.COLOR_0.length / colorSum;
for (let v = 0; v < leafOut.POSITION.length / 3; v++) {
  const out = [0, 1, 2].map(k => leafOut.POSITION[v * 3 + k] - canopy[k]);
  const outLength = Math.hypot(...out) || 1;
  const bent = [0, 1, 2].map(k => leafOut.NORMAL[v * 3 + k] * (1 - OUTWARD_NORMALS) + out[k] / outLength * OUTWARD_NORMALS);
  const length = Math.hypot(...bent) || 1;
  for (let k = 0; k < 3; k++) {
    leafOut.NORMAL[v * 3 + k] = bent[k] / length;
    leafOut.COLOR_0[v * 3 + k] = Math.min(1.6, leafOut.COLOR_0[v * 3 + k] * colorScale);
  }
}

// ---- Write -------------------------------------------------------------------------------------
const chunks = [], views = [], accessors = [];
let offset = 0;
const add = (array, type, target, bounds) => {
  views.push({ buffer: 0, byteOffset: offset, byteLength: array.byteLength, target });
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const pad = (4 - bytes.length % 4) % 4;
  chunks.push(bytes, Buffer.alloc(pad)); offset += bytes.length + pad;
  const width = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
  const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint32Array ? 5125 : 5123;
  const accessor = { bufferView: views.length - 1, componentType, count: array.length / width, type };
  if (bounds) {
    accessor.min = [Infinity, Infinity, Infinity]; accessor.max = [-Infinity, -Infinity, -Infinity];
    array.forEach((v, i) => { accessor.min[i % 3] = Math.min(accessor.min[i % 3], v); accessor.max[i % 3] = Math.max(accessor.max[i % 3], v); });
  }
  return accessors.push(accessor) - 1;
};
const primitive = (mesh, material) => {
  const indices = mesh.POSITION.length / 3 <= 65535 ? new Uint16Array(mesh.indices) : mesh.indices;
  return {
    attributes: {
      POSITION: add(mesh.POSITION, 'VEC3', 34962, true), NORMAL: add(mesh.NORMAL, 'VEC3', 34962),
      COLOR_0: add(mesh.COLOR_0, 'VEC3', 34962), TEXCOORD_0: add(mesh.TEXCOORD_0, 'VEC2', 34962),
    },
    indices: add(indices, 'SCALAR', 34963), material,
  };
};
const out = {
  asset: { version: '2.0', generator: 'CityZen convert-english-oak.mjs' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'English Oak', children: [1, 2] }, { name: 'bark', mesh: 0 }, { name: 'leaf', mesh: 1 }],
  meshes: [{ name: 'bark', primitives: [primitive(barkOut, 0)] }, { name: 'leaf', primitives: [primitive(leafOut, 1)] }],
  materials: [
    {
      name: 'bark', doubleSided: false,
      pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.95, baseColorTexture: { index: 0 } },
      normalTexture: { index: 1 },
    },
    {
      name: 'leaf', doubleSided: true, alphaMode: 'MASK', alphaCutoff: 0.43,
      pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.82, baseColorTexture: { index: 2 } },
    },
  ],
  images: [{ uri: 'textures/OakBark.png' }, { uri: 'textures/OakBarkNormal.png' }, { uri: 'textures/OakLeaf.png' }],
  samplers: [
    { magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 },
    { magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 },
  ],
  textures: [{ sampler: 0, source: 0 }, { sampler: 0, source: 1 }, { sampler: 1, source: 2 }],
  accessors, bufferViews: views, buffers: [{ byteLength: offset }],
};
let json = Buffer.from(JSON.stringify(out));
json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + offset, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
binHeader.writeUInt32LE(offset, 0); binHeader.writeUInt32LE(0x004e4942, 4);
const glb = Buffer.concat([header, json, binHeader, ...chunks]);
writeFileSync(output, glb);
console.log(`english-oak: bark ${barkBefore} → ${barkIndices.length / 3} triangles (error ${barkError.toFixed(4)}), `
  + `leaves ${leafCount} → ${keep} cards ×${growth.toFixed(2)}, ${(data.length / 1e6).toFixed(1)} → ${(glb.length / 1e6).toFixed(2)} MB`);
