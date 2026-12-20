// Converts "Airplane" by Poly by Google (see client/public/models/airliner/ATTRIBUTION.txt) for the airport's traffic:
// metres, nose to -Z, wheels on Y = 0, and two meshes: the body, and the landing gear, hung from its top so it can fold.
//   node scripts/build-airliner.mjs <source.glb>
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

/** Nose to tail, sized to the stands of scripts/build-airport.mjs. */
const LENGTH = 16;

const data = readFileSync(process.argv[2]);
const jsonLength = data.readUInt32LE(12);
const gltf = JSON.parse(data.subarray(20, 20 + jsonLength));
const binary = data.subarray(28 + jsonLength);
const TYPES = { 5123: [Uint16Array, 2, 'readUInt16LE'], 5125: [Uint32Array, 4, 'readUInt32LE'], 5126: [Float32Array, 4, 'readFloatLE'] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3 };
function read(index) {
  const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
  const [, size, reader] = TYPES[accessor.componentType], width = WIDTH[accessor.type];
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), stride = view.byteStride ?? width * size;
  return Array.from({ length: accessor.count }, (_, i) =>
    Array.from({ length: width }, (_, k) => binary[reader](start + i * stride + k * size)));
}

// In the source's own units: the nose leg with its doors, but not the belly panel they hang from...
const isNoseGear = corners => corners.every(([x, y, z]) => Math.abs(x) < 35 && z > 380 && z < 460 && y < -105)
  && !(corners.every(([, y]) => y > -120) && corners.some(([x]) => Math.abs(x) > 32.5));
// ...and the two main legs with their axles.
const isMainGear = corners => corners.every(([x, , z]) => Math.abs(x) > 95 && Math.abs(x) < 146 && z > -115 && z < -45)
  && corners.some(([, y]) => y < -170);
const isGear = corners => isNoseGear(corners) || isMainGear(corners);

const parts = { body: [], gear: [] };
for (const { name, mesh } of gltf.nodes) {
  const { attributes, indices } = gltf.meshes[mesh].primitives[0];
  const position = read(attributes.POSITION), normal = read(attributes.NORMAL), uv = read(attributes.TEXCOORD_0);
  const index = read(indices).flat();
  for (let i = 0; i < index.length; i += 3) {
    const corners = index.slice(i, i + 3);
    const part = name.startsWith('Wheel') || isGear(corners.map(c => position[c])) ? parts.gear : parts.body;
    for (const c of corners) part.push({ position: position[c], normal: normal[c], uv: uv[c] });
  }
}
const all = [...parts.body, ...parts.gear].map(v => v.position);
const low = [0, 1, 2].map(k => Math.min(...all.map(p => p[k]))), high = [0, 1, 2].map(k => Math.max(...all.map(p => p[k])));
const scale = LENGTH / (high[2] - low[2]), middle = low.map((v, k) => (v + high[k]) / 2);
for (const vertex of [...parts.body, ...parts.gear]) {
  const [x, y, z] = vertex.position, [nx, ny, nz] = vertex.normal;
  // Half a turn about Y: the source's nose is at +Z.
  vertex.position = [-(x - middle[0]) * scale, (y - low[1]) * scale, -(z - middle[2]) * scale];
  vertex.normal = [-nx, ny, -nz];
}
const gearTop = Math.max(...parts.gear.map(v => v.position[1]));
for (const vertex of parts.gear) vertex.position[1] -= gearTop;

const chunks = [], bufferViews = [], accessors = [];
let offset = 0;
function view(bytes, target) {
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target && { target }) });
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
  padded.set(bytes);
  chunks.push(padded);
  offset += padded.length;
  return bufferViews.length - 1;
}
function accessor(values, type, Type, componentType, target, bounds) {
  const array = new Type(values.flat());
  accessors.push({
    bufferView: view(Buffer.from(array.buffer), target), componentType, type, count: array.length / WIDTH[type],
    ...(bounds && { min: [0, 1, 2].map(k => Math.min(...values.map(v => Math.fround(v[k])))), max: [0, 1, 2].map(k => Math.max(...values.map(v => Math.fround(v[k])))) }),
  });
  return accessors.length - 1;
}
let triangles = 0;
const meshes = Object.entries(parts).map(([name, corners]) => {
  const unique = new Map(), vertices = [];
  const index = corners.map(v => {
    const key = JSON.stringify(v);
    if (!unique.has(key)) { unique.set(key, vertices.length); vertices.push(v); }
    return unique.get(key);
  });
  assert.ok(index.length, name);
  triangles += index.length / 3;
  return { name, primitives: [{ material: 0, attributes: {
    POSITION: accessor(vertices.map(v => v.position), 'VEC3', Float32Array, 5126, 34962, true),
    NORMAL: accessor(vertices.map(v => v.normal), 'VEC3', Float32Array, 5126, 34962),
    TEXCOORD_0: accessor(vertices.map(v => v.uv), 'VEC2', Float32Array, 5126, 34962),
  }, indices: accessor(index.map(i => [i]), 'SCALAR', Uint16Array, 5123, 34963) }] };
});
const source = gltf.bufferViews[gltf.images[0].bufferView];
const image = view(binary.subarray(source.byteOffset ?? 0, (source.byteOffset ?? 0) + source.byteLength));
const out = {
  asset: { version: '2.0', generator: 'CityZen build-airliner.mjs', copyright: '"Airplane" by Poly by Google, CC BY 3.0, modified' },
  scene: 0, scenes: [{ nodes: [0, 1] }],
  nodes: [{ name: 'body', mesh: 0 }, { name: 'gear', mesh: 1, translation: [0, gearTop, 0] }], meshes,
  materials: [{ name: 'airliner', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.45 } }],
  textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987 }],
  images: [{ bufferView: image, mimeType: gltf.images[0].mimeType }],
  accessors, bufferViews, buffers: [{ byteLength: offset }],
};
const text = Buffer.from(JSON.stringify(out));
const json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)]);
const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + offset, 8);
header.writeUInt32LE(json.length, 12); header.write('JSON', 16);
binHeader.writeUInt32LE(offset, 0); binHeader.write('BIN\0', 4);
const glb = Buffer.concat([header, json, binHeader, ...chunks]);
const directory = new URL('../client/public/models/airliner/', import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL('airliner.glb', directory), glb);
const manifest = { triangles, bytes: glb.length, dimensionsMetres: high.map((v, k) => +((v - low[k]) * scale).toFixed(3)), axis: 'Y-up, -Z nose, wheels at Y = 0' };
writeFileSync(new URL('manifest.json', directory), JSON.stringify(manifest, null, 2) + '\n');
console.log(manifest, { gearTop, gearTriangles: parts.gear.length / 3 });
