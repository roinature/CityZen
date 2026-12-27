// Builds client/src/world/SawmillModules.ts from industrial-low-1.pipe with Bob: triangles by module and
// colour, without the faces no view can reach. Positions are packed as 16-bit integers in base64.
// Run from the repository root: node scripts/build-industrial-low.mjs  (BOB=path to override)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const source = 'client/public/models/industrial-low/industrial-low-1.pipe';
const output = 'client/src/world/SawmillModules.ts';
const UNIT = 10000;
const MODULE_OF = {
  walls: 'walls', battens: 'walls', roof: 'roof', accent: 'accent', hub: 'accent', glass: 'windows', rooflights: 'windows',
  cyclone: 'cyclone', steelwork: 'cyclone', bark: 'logs', log_ends: 'logs', log_stakes: 'logs',
};
/** Modules the lot tints are stored as shades of white; the battens a little darker than the boards behind them. */
const SHADE = { walls: 1, battens: 0.8, roof: 1, accent: 1, hub: 1 };
/** The room behind the sliding doors, which no light reaches. */
const ROOM = { x: [0.049, 0.339], y: [0.033, 0.293], z: [0.23, 0.4355], shade: 0.3 };

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'industrial-low-'));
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
const minus = (a, b) => a.map((x, k) => x - b[k]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const triangles = [];
for (const node of gltf.nodes) {
  if (node.mesh === undefined) continue; // lights and the camera
  if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${node.name} is transformed`);
  const part = node.name.split('__')[0];
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    const color = gltf.materials[primitive.material].pbrMetallicRoughness.baseColorFactor.slice(0, 3);
    const positions = read(primitive.attributes.POSITION);
    const indices = read(primitive.indices).flat();
    for (let i = 0; i < indices.length; i += 3) {
      const points = [0, 1, 2].map(k => positions[indices[i + k]]);
      const u = minus(points[1], points[0]), v = minus(points[2], points[0]);
      const normal = cross(u, v), length = Math.hypot(...normal);
      if (length < 1e-12) continue;
      triangles.push({ part, color, points, u, v, normal: normal.map(x => x / length), area: length / 2 });
    }
  }
}

function blocked(from, along) {
  if (along[1] < 0) return true; // the ground
  for (const { points: [a], u, v } of triangles) {
    const p = cross(along, v), det = dot(u, p);
    if (Math.abs(det) < 1e-14) continue;
    const s = minus(from, a), first = dot(s, p) / det;
    if (first < 0 || first > 1) continue;
    const q = cross(s, u), second = dot(along, q) / det;
    if (second < 0 || first + second > 1) continue;
    if (dot(v, q) / det > 1e-6) return true;
  }
  return false;
}
// A fixed sequence, so that the same script always gives the same file.
let state = 1;
const random = () => (state = state * 16807 % 2147483647) / 2147483647;
/** Whether some ray from the face gets out into the open. */
function visible({ points: [a], u, v, normal, area }) {
  for (let i = 0; i < (area > 0.002 ? 24 : 12); i++) {
    let s = random(), t = random();
    if (s + t > 1) [s, t] = [1 - s, 1 - t];
    const from = a.map((x, k) => x + u[k] * s + v[k] * t + normal[k] * 2e-5);
    for (let k = 0; k < 40; k++) {
      const y = 2 * random() - 1, turn = 2 * Math.PI * random(), r = Math.sqrt(1 - y * y);
      const along = [r * Math.cos(turn), y, r * Math.sin(turn)];
      if (!blocked(from, dot(along, normal) < 0 ? along.map(x => -x) : along)) return true;
    }
  }
  return false;
}

const modules = { walls: new Map(), roof: new Map(), accent: new Map(), trim: new Map(), windows: new Map(), cyclone: new Map(), logs: new Map() };
for (const triangle of triangles) {
  if (!visible(triangle)) continue;
  const { part, points } = triangle;
  const centre = [0, 1, 2].map(k => (points[0][k] + points[1][k] + points[2][k]) / 3);
  const inRoom = ['x', 'y', 'z'].every((axis, k) => centre[k] > ROOM[axis][0] && centre[k] < ROOM[axis][1]);
  const shade = inRoom ? ROOM.shade : 1;
  const color = (part in SHADE ? [1, 1, 1].map(() => SHADE[part]) : triangle.color).map(x => x * shade);
  const key = color.map(x => Number(x.toFixed(4))).join();
  const module = modules[MODULE_OF[part] ?? 'trim'];
  if (!module.has(key)) module.set(key, []);
  module.get(key).push(...points.flat().map(x => Math.round(x * UNIT)));
}
const lines = Object.entries(modules).map(([name, colors]) => {
  const groups = [...colors].map(([color, values]) =>
    `[[${color}], '${Buffer.from(Int16Array.from(values).buffer).toString('base64')}']`);
  return `  '${name}': [\n    ${groups.join(',\n    ')},\n  ],`;
});
fs.writeFileSync(output, `// Generated by scripts/build-industrial-low.mjs from industrial-low-1.pipe. Do not edit.
/** Units of a packed position in one game unit. */
export const PACKED_UNIT = ${UNIT};
/** Each module's triangles by linear vertex colour: little-endian int16 x, y, z per corner. */
export const SAWMILL_MODULES = {
${lines.join('\n')}
} satisfies Record<string, [number[], string][]>;
`);
let total = 0;
for (const [name, colors] of Object.entries(modules)) {
  const count = [...colors.values()].reduce((sum, values) => sum + values.length / 9, 0);
  total += count;
  console.log(name.padEnd(10), count);
}
console.log('total'.padEnd(10), total);
