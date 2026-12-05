// Reduce the police car to a traffic-scale triangle budget; it is drawn about half a tile long.
// Node names, materials and UVs are kept for the wheel rig and flashers. Safe to rerun.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

// Triangle targets by material; anything unlisted is left untouched.
const BUDGETS = { body: 16_000, wheel: 2_000, roof_light_bar: 1_600, roof_lights: 800, glass: 1_600 };
const MAX_ERROR = 0.02; // fraction of each part's size

const file = new URL('../client/public/models/police-car/police-car.glb', import.meta.url);
await MeshoptSimplifier.ready;
const data = readFileSync(file);
const jsonLength = data.readUInt32LE(12);
const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
const binary = data.subarray(28 + jsonLength);
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** Tightly packed copy of an accessor, whatever the stride of its buffer view. */
function read(index) {
  const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
  const Type = TYPES[accessor.componentType], width = WIDTH[accessor.type], size = width * Type.BYTES_PER_ELEMENT;
  if (!Type || accessor.sparse) throw new Error('Unsupported police car accessor');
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
for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
  const material = gltf.materials[primitive.material].name;
  const source = read(primitive.indices);
  const position = read(primitive.attributes.POSITION);
  let indices = Uint32Array.from(source.array);
  const triangles = indices.length / 3, budget = BUDGETS[material];
  let error = 0;
  if (budget && triangles > budget * 1.1)
    [indices, error] = MeshoptSimplifier.simplify(indices, position.array, 3, budget * 3, MAX_ERROR);
  before += triangles; after += indices.length / 3;
  if (budget) console.log(`${mesh.name}: ${triangles} → ${indices.length / 3} triangles (error ${error.toFixed(4)})`);

  // Drop the vertices no triangle refers to any more.
  const remap = new Map();
  const compact = Uint32Array.from(indices, index => {
    if (!remap.has(index)) remap.set(index, remap.size);
    return remap.get(index);
  });
  for (const [name, index] of Object.entries(primitive.attributes)) {
    const { array, width, accessor } = read(index);
    const out = new array.constructor(remap.size * width);
    for (const [from, to] of remap) out.set(array.subarray(from * width, (from + 1) * width), to * width);
    primitive.attributes[name] = addAccessor(out, accessor, 34962, name === 'POSITION');
  }
  primitive.indices = addAccessor(compact, source.accessor, 34963);
}

if (after === before) {
  console.log(`police-car: ${before} triangles, already within budget`);
} else {
  for (const image of gltf.images ?? []) {
    const view = gltf.bufferViews[image.bufferView];
    image.bufferView = addView(binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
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
  console.log(`police-car: ${before} → ${after} triangles, ${(data.length / 1e6).toFixed(1)} → ${(output.length / 1e6).toFixed(2)} MB`);
}
