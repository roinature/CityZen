// Lighten the two residential complexes: share duplicate vertices, simplify the architecture only
// where the surface barely moves, store normals in 16 bits and apply EXT_meshopt_compression.
// The generated tree and vending props keep their shape: their per-triangle UV atlas cannot survive
// simplification without re-baking. Run last, after prepare-residential-models and models:textures.
// Safe to rerun.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const PROPS = /^M_Meshy_/;
const ARCHITECTURE_ERROR = 0.001; // fraction of each part's size
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

for (const id of ['canal-ward', 'crimson-relay']) {
  const file = new URL(`../client/public/models/${id}/${id}.glb`, import.meta.url);
  const data = readFileSync(file);
  const jsonLength = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
  if (gltf.extensionsUsed?.includes('EXT_meshopt_compression')) { console.log(`${id}: already optimized`); continue; }
  const binary = data.subarray(28 + jsonLength);

  const read = index => {
    const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
    const Type = TYPES[accessor.componentType], width = WIDTH[accessor.type], size = width * Type?.BYTES_PER_ELEMENT;
    if (!Type || accessor.sparse) throw new Error(`${id}: unsupported accessor`);
    const bytes = new Uint8Array(accessor.count * size);
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    for (let i = 0; i < accessor.count; i++) {
      const from = start + i * (view.byteStride ?? size);
      bytes.set(binary.subarray(from, from + size), i * size);
    }
    return { array: new Type(bytes.buffer), width };
  };

  const chunks = [], views = [], accessors = [];
  let offset = 0, fallback = 0;
  const store = bytes => {
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    const at = offset;
    chunks.push(padded); offset += padded.length;
    return at;
  };
  /** Compressed view; the uncompressed layout lives in a data-less fallback buffer. */
  const addView = (array, count, stride, mode, target) => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode);
    views.push({ buffer: 1, byteOffset: fallback, byteLength: bytes.length, target, ...(mode === 'ATTRIBUTES' && { byteStride: stride }),
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: store(packed), byteLength: packed.length, byteStride: stride, count, mode } } });
    fallback += Math.ceil(bytes.length / 4) * 4;
    return views.length - 1;
  };
  const addAttribute = (array, type, name) => {
    const width = WIDTH[type], count = array.length / width;
    if (name === 'NORMAL') {
      const short = new Int16Array(count * 4);
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) short[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, array[i * 3 + k])) * 32767);
      return accessors.push({ bufferView: addView(short, count, 8, 'ATTRIBUTES', 34962), componentType: 5122, normalized: true, type, count }) - 1;
    }
    const accessor = { bufferView: addView(array, count, width * array.BYTES_PER_ELEMENT, 'ATTRIBUTES', 34962), componentType: 5126, type, count };
    if (name === 'POSITION') {
      accessor.min = Array(width).fill(Infinity); accessor.max = Array(width).fill(-Infinity);
      array.forEach((v, i) => { accessor.min[i % width] = Math.min(accessor.min[i % width], v); accessor.max[i % width] = Math.max(accessor.max[i % width], v); });
    }
    return accessors.push(accessor) - 1;
  };
  const addIndices = array => accessors.push({ bufferView: addView(array, array.length, array.BYTES_PER_ELEMENT, 'TRIANGLES', 34963),
    componentType: array instanceof Uint16Array ? 5123 : 5125, type: 'SCALAR', count: array.length }) - 1;

  let before = 0, after = 0;
  const report = {};
  for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
    const material = gltf.materials[primitive.material].name;
    const attributes = Object.entries(primitive.attributes).map(([name, index]) => ({ name, type: gltf.accessors[index].type, ...read(index) }));
    const position = attributes.find(a => a.name === 'POSITION');
    const count = position.array.length / 3;
    const source = primitive.indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : Uint32Array.from(read(primitive.indices).array);
    const seen = new Map();
    const weld = Array.from({ length: count }, (_, i) => {
      const key = attributes.map(a => a.array.subarray(i * a.width, (i + 1) * a.width).join()).join('|');
      if (!seen.has(key)) seen.set(key, i);
      return seen.get(key);
    });
    let indices = source.map(i => weld[i]);
    const triangles = indices.length / 3;
    if (!PROPS.test(material) && triangles > 12) [indices] = MeshoptSimplifier.simplify(indices, position.array, 3, 3, ARCHITECTURE_ERROR);
    if (!indices.length) throw new Error(`${id}: simplification emptied ${mesh.name}`);
    before += triangles; after += indices.length / 3;
    const total = report[material] ??= [0, 0];
    total[0] += triangles; total[1] += indices.length / 3;

    // Reorder for the GPU cache and the codec, dropping unreferenced vertices.
    const compact = Uint32Array.from(indices);
    const [remap, unique] = MeshoptEncoder.reorderMesh(compact, true, false);
    for (const { name, type, array, width } of attributes) {
      const out = new array.constructor(unique * width);
      remap.forEach((to, from) => { if (to !== 0xffffffff) out.set(array.subarray(from * width, (from + 1) * width), to * width); });
      primitive.attributes[name] = addAttribute(out, type, name);
    }
    primitive.indices = addIndices(unique <= 65535 ? Uint16Array.from(compact) : compact);
  }

  for (const image of gltf.images ?? []) {
    const view = gltf.bufferViews[image.bufferView];
    const bytes = binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    views.push({ buffer: 0, byteOffset: store(bytes), byteLength: bytes.length });
    image.bufferView = views.length - 1;
  }
  gltf.accessors = accessors; gltf.bufferViews = views;
  gltf.buffers = [{ byteLength: offset }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  const required = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
  gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed ?? []), ...required])];
  gltf.extensionsRequired = [...new Set([...(gltf.extensionsRequired ?? []), ...required])];
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + json.length + offset, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  binHeader.writeUInt32LE(offset, 0); binHeader.writeUInt32LE(0x004e4942, 4);
  const output = Buffer.concat([header, json, binHeader, ...chunks]);
  writeFileSync(file, output);
  console.log(`${id}: ${before} → ${after} triangles, ${(data.length / 1e6).toFixed(1)} → ${(output.length / 1e6).toFixed(2)} MB`);
  console.log(Object.entries(report).filter(([, v]) => v[0] > 1000).map(([k, v]) => `  ${k} ${v[0]} → ${v[1]}`).join('\n'));
}
