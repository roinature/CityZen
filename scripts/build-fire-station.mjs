// Builds client/src/world/FireStationModules.ts from fire-station.pipe with Bob: the triangles of each
// part of the station, grouped by colour. Positions are packed as 16-bit integers in base64.
// Run from the repository root: node scripts/build-fire-station.mjs  (BOB=path to override)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const source = 'client/public/models/fire-station/fire-station.pipe';
const output = 'client/src/world/FireStationModules.ts';
const UNIT = 10000;

/** Which module each part of the model belongs to. The ground slab is the gallery's and the city's own. */
const MODULES = {
  walls: ['walls', 'plinth', 'trim', 'joinery', 'watch_frame', 'tower_hatch', 'ironwork'],
  windows: ['windows', 'watch_glass'],
  roofs: ['roofs', 'skylights', 'lantern', 'lantern_roof'],
  'service-entries': ['service_entries', 'service_entries_frame', 'canopy'],
  'roof-kit': ['roof_kit', 'mast'],
  'roof-drums': ['roof_drums'],
  // The engine bay and yard, drawn with the driveway rather than with the building.
  bay: ['bay_walls', 'bay_trim', 'bay_inside', 'bay_door', 'bay_red', 'sign', 'lettering', 'badge', 'beacons',
    'bollards', 'flagpole', 'flag', 'paint_yellow'],
  lamps: ['lamps'],
  // Road surfaces take the city style's colours.
  asphalt: ['drive'],
  kerb: ['kerbs'],
  paint: ['paint'],
};
const TINTED = ['asphalt', 'kerb', 'paint'];
/** Thin panes and lettering: only the face away from the wall behind is ever seen. */
const FRONT_ONLY = ['windows', 'watch_glass', 'joinery', 'lettering'];
/** The model's solid blocks (x0, x1, z0, z1, y0, y1): faces buried in them are dropped. */
const SOLIDS = [
  [-0.8512, 0.395, -0.8816, -0.5472, 0.028, 1.108], [0.395, 0.8512, -0.8816, -0.3648, 0.028, 1.702],
  [-0.8512, -0.395, -0.5472, 0.4864, 0.028, 0.734], [0.395, 0.8512, -0.3648, 0.4864, 0.028, 0.734],
  [-0.395, -0.28, -0.52, 0.48, 0.028, 0.66], [0.28, 0.395, -0.52, 0.48, 0.028, 0.66], [-0.28, 0.28, -0.52, 0.48, 0.47, 0.66],
  [-0.25, 0.25, 0.43, 0.48, 0.66, 0.745], [-0.13, 0.13, 0.43, 0.48, 0.745, 0.8],
  [-0.29, 0.29, 0.475, 0.49, 0.522, 0.612],
];

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-station-'));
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

const EPS = 0.0002;
const inside = ([x, y, z]) => SOLIDS.some(([x0, x1, z0, z1, y0, y1]) =>
  x > x0 + EPS && x < x1 - EPS && y > y0 + EPS && y < y1 - EPS && z > z0 + EPS && z < z1 - EPS);

/** Faces no view can reach: buried in a block all over, or lying on the ground. */
function hidden(part, points, normal) {
  const centre = [0, 1, 2].map(k => (points[0][k] + points[1][k] + points[2][k]) / 3);
  if (normal[1] < -0.99 && centre[1] < 0.04) return true;
  if (FRONT_ONLY.includes(part) && !inside(centre.map((c, k) => c - normal[k] * 0.025))) return true;
  const STEPS = 12;
  for (let u = 0; u <= STEPS; u++) for (let v = 0; v <= STEPS - u; v++) {
    const weights = [u / STEPS, v / STEPS, 1 - (u + v) / STEPS];
    // Drawn a little towards the middle and lifted off the face.
    const sample = [0, 1, 2].map(k => {
      const at = weights.reduce((sum, weight, i) => sum + weight * points[i][k], 0);
      return at + (centre[k] - at) * 0.03 + normal[k] * 0.0015;
    });
    if (!inside(sample)) return false;
  }
  return true;
}

const moduleOf = Object.fromEntries(Object.entries(MODULES).flatMap(([module, parts]) => parts.map(part => [part, module])));
const modules = Object.fromEntries(Object.keys(MODULES).map(name => [name, new Map()]));
for (const node of gltf.nodes) {
  if (node.mesh === undefined) continue; // lights and the camera
  if (node.matrix || node.translation || node.rotation || node.scale) throw new Error(`${node.name} is transformed`);
  const part = node.name.split('__')[0];
  if (part === 'ground') continue;
  const module = moduleOf[part];
  if (!module) throw new Error(`${part} has no module`);
  for (const primitive of gltf.meshes[node.mesh].primitives) {
    const color = TINTED.includes(module) ? [1, 1, 1]
      : gltf.materials[primitive.material].pbrMetallicRoughness.baseColorFactor.slice(0, 3);
    const key = color.map(x => Number(x.toFixed(4))).join();
    const positions = read(primitive.attributes.POSITION);
    const indices = read(primitive.indices).flat();
    for (let i = 0; i < indices.length; i += 3) {
      const points = [0, 1, 2].map(k => positions[indices[i + k]]);
      const [a, b, c] = points;
      const u = [0, 1, 2].map(k => b[k] - a[k]), v = [0, 1, 2].map(k => c[k] - a[k]);
      let normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const length = Math.hypot(...normal);
      if (length < 1e-12) continue;
      normal = normal.map(x => x / length);
      if (hidden(part, points, normal)) continue;
      if (!modules[module].has(key)) modules[module].set(key, []);
      modules[module].get(key).push(...points.flat().map(x => Math.round(x * UNIT)));
    }
  }
}
const lines = Object.entries(modules).map(([name, colors]) => {
  const groups = [...colors].map(([color, values]) =>
    `[[${color}], '${Buffer.from(Int16Array.from(values).buffer).toString('base64')}']`);
  return `  '${name}': [\n    ${groups.join(',\n    ')},\n  ],`;
});
fs.writeFileSync(output, `// Generated by scripts/build-fire-station.mjs from fire-station.pipe. Do not edit.
/** Units of a packed position in one game unit. */
export const PACKED_UNIT = ${UNIT};
/** Each module's triangles by linear vertex colour: little-endian int16 x, y, z per corner. */
export const STATION_MODULES = {
${lines.join('\n')}
} satisfies Record<string, [number[], string][]>;
`);
for (const [name, colors] of Object.entries(modules)) {
  console.log(name.padEnd(16), [...colors.values()].reduce((sum, values) => sum + values.length / 9, 0));
}
