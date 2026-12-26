// Builds client/src/world/DirtRoadModule.ts from dirt-road.pipe with Bob: one mesh with a colour at each
// vertex. The bands of ground are welded, their colours blended where they meet, and faces nobody can see dropped.
// Run from the repository root: node scripts/build-dirt-road.mjs  (BOB=path to override)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const source = 'client/public/models/dirt-road/dirt-road.pipe';
const output = 'client/src/world/DirtRoadModule.ts';
const UNIT = 10000;
/** Underside of the road, and its length, in packed units. */
const BASE = 0.025 * UNIT;
const LENGTH = 0.96 * UNIT;
const GROUND = ['crown_gravel', 'ridges', 'ruts', 'berms', 'verges'];
const PARTS = [...GROUND, 'puddles', 'stones', 'tufts'];

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'dirt-road-'));
const raw = path.join(folder, 'raw.glb');
execFileSync(process.env.BOB ?? 'bob', ['eval', source, '-q', '--scene', '--out', raw], { stdio: ['ignore', 'ignore', 'inherit'] });
const file = fs.readFileSync(raw);
fs.rmSync(folder, { recursive: true });
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonLength));
const binary = file.subarray(28 + jsonLength);

function read(index) {
  const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView];
  const size = accessor.type === 'VEC3' ? 3 : 1;
  const [bytes, get] = { 5126: [4, 'readFloatLE'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'] }[accessor.componentType];
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), stride = view.byteStride ?? bytes * size;
  return Array.from({ length: accessor.count }, (_, i) =>
    Array.from({ length: size }, (_, j) => binary[get](start + i * stride + j * bytes)));
}

const partColor = {};
const triangles = [];
const puddleRim = new Set();
for (const node of gltf.nodes) {
  if (node.mesh === undefined) continue; // lights and the camera
  if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${node.name} is transformed`);
  const part = node.name;
  if (!PARTS.includes(part)) throw new Error(`Unknown part ${part}`);
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    partColor[part] = gltf.materials[primitive.material].pbrMetallicRoughness.baseColorFactor.slice(0, 3);
    const positions = read(primitive.attributes.POSITION);
    const indices = read(primitive.indices).flat();
    for (let i = 0; i < indices.length; i += 3) {
      const points = [0, 1, 2].map(k => positions[indices[i + k]].map(x => Math.round(x * UNIT)));
      const [a, b, c] = points;
      const u = [0, 1, 2].map(k => b[k] - a[k]), v = [0, 1, 2].map(k => c[k] - a[k]);
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const length = Math.hypot(...normal);
      if (!length) continue;
      const up = normal[1] / length;
      if (part === 'puddles' && up < 0.5) { // sunk in the rut; its top edge is the shoreline
        points.forEach(p => puddleRim.add(p.join()));
        continue;
      }
      if (up < -0.5) continue; // undersides
      const ground = GROUND.includes(part);
      const end = ground && Math.abs(normal[0] / length) > 0.99;
      triangles.push({ part, points, ground, end, wall: ground && !end && Math.abs(up) < 0.02 });
    }
  }
}
const missing = PARTS.filter(part => !partColor[part]);
if (missing.length) throw new Error(`Missing from the model: ${missing}`);

// A wall whose top edge two bands share stands between them, out of sight.
const bandsAt = new Map();
for (const t of triangles) {
  if (!t.ground || t.end || t.wall) continue;
  for (const p of t.points) {
    if (!bandsAt.has(p.join())) bandsAt.set(p.join(), new Set());
    bandsAt.get(p.join()).add(t.part);
  }
}
const shown = triangles.filter(t => !t.wall
  || !t.points.filter(p => p[1] > BASE + 1).every(p => (bandsAt.get(p.join())?.size ?? 0) > 1));

const toByte = x => Math.max(0, Math.min(255, Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055))));
function colorAt({ part, ground, end }, p) {
  const key = p.join();
  if (puddleRim.has(key) && part === 'puddles') return partColor.puddles.map((x, i) => x * 0.1 + partColor.ruts[i]); // damp fading into the rut
  if (!ground) return partColor[part];
  const bands = [...bandsAt.get(key) ?? [part]].map(band => partColor[band]);
  // A slow mottle that repeats once per tile; the cut ends are darker, most at the foot.
  const turn = Math.PI * 2 * p[0] / LENGTH, z = p[2] / UNIT;
  let tone = 1 + 0.07 * Math.sin(turn * 2 + z * 23) + 0.05 * Math.sin(turn * 3 - z * 41);
  if (end) tone *= p[1] <= BASE + 1 ? 0.5 : 0.8;
  return [0, 1, 2].map(i => tone * bands.reduce((sum, c) => sum + c[i], 0) / bands.length);
}

const vertices = new Map(), positions = [], colors = [], indices = [];
for (const t of shown) {
  for (const p of t.points) {
    const color = colorAt(t, p).map(toByte);
    const key = [...p, ...color].join();
    if (!vertices.has(key)) {
      vertices.set(key, vertices.size);
      positions.push(...p);
      colors.push(...color);
    }
    indices.push(vertices.get(key));
  }
}
const pack = array => Buffer.from(array.buffer).toString('base64');
fs.writeFileSync(output, `// Generated by scripts/build-dirt-road.mjs from dirt-road.pipe. Do not edit.
/** Units of a packed position in one city cell. */
export const PACKED_UNIT = ${UNIT};
/** Little-endian int16 x, y, z and sRGB bytes r, g, b per vertex; uint16 indices. */
export const DIRT_ROAD = {
  positions: '${pack(Int16Array.from(positions))}',
  colors: '${pack(Uint8Array.from(colors))}',
  indices: '${pack(Uint16Array.from(indices))}',
};
`);
for (const part of PARTS) console.log(part.padEnd(14), shown.filter(t => t.part === part).length);
console.log('total'.padEnd(14), shown.length);
