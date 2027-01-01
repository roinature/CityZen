// Import local Tripo exports without interpolating their texture UVs.
// node scripts/import-tripo-vehicles.mjs /path/to/icons-tripo
// node --max-old-space-size=8192 scripts/import-tripo-vehicles.mjs /path/to/military.glb --ww2-military
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';
import { rigWw2Military } from './lib/rigWw2Military.mjs';
const source = process.argv[2];
if (!source) throw new Error('Provide the directory containing the seven source GLBs');
const ww2Military = process.argv[3] === '--ww2-military';
const models = ww2Military ? [['military-vehicle', 'military vehicle', Math.PI / 2]] : [
  ['adventure-motorcycle', 'adventure motorcycle', 0],
  ['ducati-motorcycle', 'ducati motorcycle', 0],
  ['race-car', 'race car', Math.PI / 2],
  ['sports-car', 'sports car', Math.PI / 2],
  ['police-station-wagon', 'realistic police station wagon', Math.PI / 2],
  ['haunted-carriage', 'haunted carriage', Math.PI],
  ['steampunk-airship', 'steampunk airship', Math.PI],
];
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const out = resolve(ww2Military ? 'dlc/ww2-times/models' : 'client/public/models/tripo-vehicles');
mkdirSync(out, { recursive: true });
await MeshoptSimplifier.ready;
for (const [id, sourceName, angle] of models) {
  if (!ww2Military && process.argv[3] && process.argv[3] !== id) continue;
  const file = ww2Military ? source : join(source, sourceName + ' 3d model.glb');
  const data = readFileSync(file);
  const jsonLength = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
  const binary = data.subarray(28 + jsonLength);
function read(index) {
  const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
  const Type = TYPES[accessor.componentType], width = WIDTH[accessor.type];
  if (!Type || !width || accessor.sparse) throw new Error('Unsupported Tripo vehicle accessor');
  const size = width * Type.BYTES_PER_ELEMENT;
  const bytes = new Uint8Array(accessor.count * size);
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  for (let i = 0; i < accessor.count; i++) {
    const from = start + i * (view.byteStride ?? size);
    bytes.set(binary.subarray(from, from + size), i * size);
  }
  return { array: new Type(bytes.buffer), width, accessor };
}

const chunks = [], views = [], accessors = [];
let offset = 0;
function addView(bytes, target) {
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
  padded.set(bytes);
  views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target && { target }) });
  chunks.push(padded); offset += padded.length;
  return views.length - 1;
}
function addAccessor(array, source, target, bounds) {
  const width = WIDTH[source.type];
  const accessor = { bufferView: addView(Buffer.from(array.buffer), target), componentType: array instanceof Float32Array ? 5126 : 5125,
    count: array.length / width, type: source.type, ...(source.normalized && { normalized: true }) };
  if (bounds) {
    accessor.min = Array(width).fill(Infinity); accessor.max = Array(width).fill(-Infinity);
    array.forEach((v, i) => { accessor.min[i % width] = Math.min(accessor.min[i % width], v); accessor.max[i % width] = Math.max(accessor.max[i % width], v); });
  }
  return accessors.push(accessor) - 1;
}

let before = 0, after = 0;
const rotation = (x, y, z) => [Math.cos(angle) * x + Math.sin(angle) * z, y, -Math.sin(angle) * x + Math.cos(angle) * z];
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
  const positions = read(primitive.attributes.POSITION).array;
  for (let i = 0; i < positions.length; i += 3) rotation(...positions.subarray(i, i + 3)).forEach((v, k) => { min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v); });
}
const length = max[0] - min[0];
const origin = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
  const sourceIndices = read(primitive.indices);
  const position = read(primitive.attributes.POSITION);
  let indices = Uint32Array.from(sourceIndices.array);
  const count = indices.length / 3;
  if (count > 40000) {
    // Tripo's subdivided exports contain duplicate vertices along tiny patches.
    // Weld matching position/UV pairs before simplification; keep actual atlas seams.
    const uv = read(primitive.attributes.TEXCOORD_0).array;
    const welded = new Uint32Array(position.array.length / 3);
    const vertices = new Map();
    for (let i = 0; i < welded.length; i++) {
      const key = [position.array[i * 3], position.array[i * 3 + 1], position.array[i * 3 + 2], uv[i * 2], uv[i * 2 + 1]].map(v => Math.round(v * 10000)).join(',');
      const existing = vertices.get(key);
      if (existing === undefined) { vertices.set(key, i); welded[i] = i; }
      else welded[i] = existing;
    }
    indices = indices.map(index => welded[index]);
  }
  before += count;
  // meshoptimizer retains the original UV coordinates at surviving vertices.
  // The seam topology preserves the texture atlas and disconnected details.
  if (count > 40000) [indices] = MeshoptSimplifier.simplify(indices, position.array, 3, 120000, .01);
  after += indices.length / 3;
  const remap = new Map();
  const compact = Uint32Array.from(indices, index => {
    if (!remap.has(index)) remap.set(index, remap.size);
    return remap.get(index);
  });
  for (const [name, index] of Object.entries(primitive.attributes)) {
    const { array, width, accessor } = read(index);
    const values = new array.constructor(remap.size * width);
    for (const [from, to] of remap) {
      const value = array.subarray(from * width, (from + 1) * width);
      if (name === 'POSITION' || name === 'NORMAL' || name === 'TANGENT') {
        const turned = rotation(value[0], value[1], value[2]);
        for (let k = 0; k < 3; k++) values[to * width + k] = name === 'POSITION' ? (turned[k] - origin[k]) / length : turned[k];
        if (width === 4) values[to * width + 3] = value[3];
      } else values.set(value, to * width);
    }
    primitive.attributes[name] = addAccessor(values, accessor, 34962, name === 'POSITION');
  }
  primitive.indices = addAccessor(compact, sourceIndices.accessor, 34963);
}
// Reground and normalize the surviving mesh, including simplified extremities.
const boundsMin = [Infinity, Infinity, Infinity], boundsMax = [-Infinity, -Infinity, -Infinity];
const positions = gltf.meshes.flatMap(mesh => mesh.primitives.map(primitive => accessors[primitive.attributes.POSITION]));
for (const a of positions) for (let k = 0; k < 3; k++) {
  boundsMin[k] = Math.min(boundsMin[k], a.min[k]); boundsMax[k] = Math.max(boundsMax[k], a.max[k]);
}
const finalLength = boundsMax[0] - boundsMin[0];
const finalOrigin = [(boundsMin[0] + boundsMax[0]) / 2, boundsMin[1], (boundsMin[2] + boundsMax[2]) / 2];
for (const a of positions) {
  const bytes = chunks[a.bufferView];
  const values = new Float32Array(bytes.buffer, bytes.byteOffset, a.count * 3);
  for (let i = 0; i < values.length; i++) values[i] = (values[i] - finalOrigin[i % 3]) / finalLength;
  for (let k = 0; k < 3; k++) { a.min[k] = (a.min[k] - finalOrigin[k]) / finalLength; a.max[k] = (a.max[k] - finalOrigin[k]) / finalLength; }
}
for (const image of gltf.images ?? []) {
  const view = gltf.bufferViews[image.bufferView];
  image.bufferView = addView(binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
}
for (const node of gltf.nodes) { delete node.translation; delete node.rotation; delete node.scale; delete node.matrix; node.name = id; }
gltf.accessors = accessors; gltf.bufferViews = views; gltf.buffers = [{ byteLength: offset }];
let json = Buffer.from(JSON.stringify(gltf));
json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + json.length + offset, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
binHeader.writeUInt32LE(offset, 0); binHeader.writeUInt32LE(0x004e4942, 4);
const output = Buffer.concat([header, json, binHeader, ...chunks]);
writeFileSync(join(out, id + '.glb'), output);
const rig = ww2Military ? rigWw2Military(join(out, id + '.glb')) : undefined;
writeFileSync(join(out, id + '.json'), JSON.stringify({ source: sourceName + ' 3d model.glb', sourceBytes: data.length, sourceTriangles: before, triangles: rig?.totalTriangles ?? after, fileBytes: ww2Military ? readFileSync(join(out, id + '.glb')).length : output.length, ...(ww2Military ? { animatedWheels: 14, trackBelts: 2, linksPerBelt: 108 } : {}), forward: '+X', up: '+Y', length: 1, size: [1, (boundsMax[1] - boundsMin[1]) / finalLength, (boundsMax[2] - boundsMin[2]) / finalLength] }, null, 2) + '\n');
console.log(id + ': ' + before + ' -> ' + after + ' triangles; ' + (output.length / 1e6).toFixed(2) + ' MB');
}
