import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const sidingColors = [0x8d9f83, 0xc49a65, 0x8299a6, 0xc0b39c, 0x995b4b, 0x789b98];
const roofColors = [0x454f54, 0x63544b, 0x515c69, 0x71524c];
const doors = [0x34584a, 0x324d60, 0x813e39, 0x9a713b];
const trim = 0xe4d9be;
const storey = 0.29;
export const COTTAGE_HEIGHT = 0.65;

export function planCottage(draw: (channel: number) => number) {
  const choose = <T>(channel: number, values: readonly T[]) => values[Math.floor(draw(channel) * values.length)];
  return {
    siding: choose(0, sidingColors), roof: choose(1, roofColors), door: choose(2, doors),
    porch: choose(3, ['entry', 'veranda', 'pergola'] as const),
    gable: choose(4, ['front', 'side', 'cross'] as const),
    wing: choose(5, ['sunroom', 'utility', 'studio'] as const),
    side: choose(6, [-1, 1] as const),
    dormer: choose(7, ['gable', 'shed'] as const),
    doorX: choose(8, [-0.12, 0.12] as const),
    shutters: draw(9) < 0.65,
  };
}
export type CottagePlan = ReturnType<typeof planCottage>;

type Module = 'siding' | 'block' | 'roof' | 'gable' | 'lean-to' | 'shed-fill' | 'vent' | 'window' | 'shutters' | 'door'
  | 'steps' | 'posts' | 'rail' | 'pergola' | 'chimney' | 'flowers';

export function layoutCottage(plan: CottagePlan, stage: number) {
  const parts: { module: Module; x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number; yaw: number }[] = [];
  const place = (module: Module, x: number, y: number, z: number, sx: number, sy = 1, sz = 1, color = 0xffffff, yaw = 0) =>
    parts.push({ module, x, y, z, sx, sy, sz, color, yaw });
  const center = -0.08;
  const front = 0.25;
  const base = 0.043;
  const eaves = base + storey;
  const sideGable = plan.gable !== 'front';
  place('block', 0, 0, center, 0.617, base, 0.666, 0x867c6c);
  place('siding', 0, base, center, 0.61, storey, 0.66, plan.siding);
  for (const x of [-0.30, 0.30]) for (const z of [-0.405, 0.245])
    place('block', x, base, z, 0.018, storey, 0.018, trim);
  const ridge = sideGable ? Math.PI / 2 : 0;
  place('gable', 0, eaves, center, sideGable ? 0.66 : 0.61, 0.198, sideGable ? 0.61 : 0.66, plan.siding, ridge);
  place('roof', 0, eaves, center, sideGable ? 0.71 : 0.66, 0.215, sideGable ? 0.66 : 0.71, plan.roof, ridge);
  if (plan.gable === 'cross') {
    place('gable', -plan.doorX, eaves - 0.008, 0.147, 0.318, 0.141, 0.22, plan.siding);
    place('roof', -plan.doorX, eaves - 0.008, 0.153, 0.367, 0.153, 0.265, plan.roof);
    place('vent', -plan.doorX, eaves + 0.013, 0.258, 0.11, 0.065);
  }
  if (!sideGable) place('vent', 0, eaves + 0.028, 0.25, 0.137, 0.092);
  place('door', plan.doorX, base, front, 0.132, 0.224, 1, plan.door);
  const window = plan.shutters ? 'shutters' : 'window';
  place(window, -plan.doorX, 0.115, front, 0.15, 0.155, 1);
  place('flowers', -plan.doorX, 0.088, front + 0.020, 0.16);
  for (const x of [-0.15, 0.15]) place(window, x, 0.115, -0.41, 0.122, 0.151, 1, 0xffffff, Math.PI);
  for (const side of [-1, 1])
    place(window, 0.305 * side, 0.115, 0.066, 0.152, 0.151, 1, 0xffffff, side * Math.PI / 2);
  place('chimney', plan.doorX < 0 ? 0.17 : -0.17, 0.404, -0.27, 0.073, 0.23, 0.085);

  const entryPorch = plan.porch === 'entry';
  const px = entryPorch ? plan.doorX : 0;
  const span = entryPorch ? 0.27 : 0.674;
  place('block', px, 0.016, 0.325, span, 0.028, 0.148, 0xb1a08a);
  place('steps', plan.doorX, 0, 0.440, 0.166);
  for (const side of [-1, 1]) place('posts', px + side * (span / 2 - 0.02), base, 0.383, 1);
  if (plan.porch === 'pergola') place('pergola', px, 0.283, 0.331, span);
  else if (entryPorch) place('roof', px, 0.273, 0.323, span + 0.027, 0.084, 0.177, plan.roof);
  else {
    place('lean-to', px, 0.257, 0.326, span + 0.026, 0.073, 0.193, plan.roof);
    const railX = -Math.sign(plan.doorX) * 0.15;
    place('rail', railX, base, 0.383, 0.30);
  }

  if (stage >= 2) {
    // The wing joins the rear half of the wall and leaves the original porch and roof in place.
    const wx = 0.375 * plan.side, wy = plan.wing === 'sunroom' ? 0.207 : 0.231;
    const wz = plan.wing === 'studio' ? -0.12 : -0.235;
    place('block', wx, 0, wz, 0.219, base, 0.327, 0x867c6c);
    place('siding', wx, base, wz, 0.215, wy - base, 0.319, plan.siding);
    const studio = plan.wing === 'studio';
    if (studio) place('gable', wx, wy, wz, 0.215, 0.067, 0.320, plan.siding);
    else place('shed-fill', wx, wy, wz, 0.319, 0.070, 0.215, plan.siding, plan.side * Math.PI / 2);
    place(studio ? 'roof' : 'lean-to', wx, wy, wz, studio ? 0.238 : 0.352, 0.074, studio ? 0.352 : 0.238, plan.roof, studio ? 0 : plan.side * Math.PI / 2);
    place(plan.wing === 'utility' ? 'vent' : 'window', wx, 0.081, wz + 0.16, 0.134, 0.116, 1);
    for (const dz of plan.wing === 'sunroom' ? [-0.074, 0.074] : [0])
      place(window, 0.483 * plan.side, 0.073, wz + dz, 0.128, 0.126, 0.55, 0xffffff, plan.side * Math.PI / 2);
  }
  if (stage >= 3) {
    // A front gable takes a side dormer, while a side gable takes a street-facing dormer.
    const yaw = sideGable ? 0 : plan.side * Math.PI / 2;
    const x = sideGable ? plan.doorX : 0.165 * plan.side;
    const z = sideGable ? 0.122 : 0.072;
    const dormerY = 0.414;
    place('siding', x, dormerY, z, 0.207, 0.101, 0.19, plan.siding, yaw);
    if (plan.dormer === 'gable') place('gable', x, 0.513, z, 0.211, 0.064, 0.193, plan.siding, yaw);
    else place('shed-fill', x, 0.513, z, 0.207, 0.069, 0.191, plan.siding, yaw);
    place(plan.dormer === 'gable' ? 'roof' : 'lean-to', x, 0.513, z, 0.239, 0.073, 0.213, plan.roof, yaw);
    place('window', x + (sideGable ? 0 : 0.095 * plan.side), 0.431, z + (sideGable ? 0.095 : 0), 0.131, 0.082, 0.65, 0xffffff, yaw);
  }
  return parts;
}

const modules = new Map<Module, THREE.BufferGeometry>();
export function cottageGeometry(module: Module) {
  let geometry = modules.get(module);
  if (!geometry) {
    geometry = buildModule(module);
    modules.set(module, geometry);
  }
  return geometry.clone();
}

function buildModule(module: Module) {
  const parts: THREE.BufferGeometry[] = [];
  const white = 0xffffff;
  function add(g: THREE.BufferGeometry, color: number) {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    const c = new THREE.Color(color);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geo);
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color = white, angle = 0) {
    add(new THREE.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y + h / 2, z), color);
  }
  function profile(points: [number, number][], depth: number, color = white) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2), color);
  }
  switch (module) {
    case 'block':
      box(0, 0, 0, 1, 1, 1);
      break;
    case 'siding':
      box(0, 0, 0, 0.984, 1, 0.984);
      for (let i = 0; i < 13; i++) box(0, i / 13, 0, 1, 0.071, 1, i % 3 === 0 ? 0xe6e0d9 : white);
      break;
    case 'gable':
      profile([[-0.5, 0], [0, 1], [0.5, 0]], 1);
      break;
    case 'roof':
      profile([[-0.5, 0], [0, 1], [0.5, 0], [0.45, 0], [0, 0.88], [-0.45, 0]], 1);
      for (const side of [-1, 1]) {
        // Layer the roof in shingle courses, with alternating seams and a raised ridge.
        for (let row = 0; row < 11; row++) {
          const t = (row + 0.5) / 11;
          for (let tile = 0; tile < 3; tile++) {
            const z = (tile - 1) / 3 + (row % 2 ? 0.008 : -0.008);
            box(side * (0.5 - t * 0.5), t - 0.016, z, 0.101, 0.017, 0.314,
              (tile * 3 + row) % 5 < 2 ? 0xcccdd0 : 0xe1e0db, -side * Math.atan(2));
          }
        }
      }
      box(0, 0.985, 0, 0.04, 0.045, 1, 0xccc8c0);
      break;
    case 'vent':
      box(0, 0, 0.009, 1, 1, 0.025, trim);
      box(0, 0.08, 0.024, 0.79, 0.84, 0.008, 0x535d4f);
      for (let i = 0; i < 5; i++) box(0, 0.15 + i * 0.15, 0.031, 0.75, 0.046, 0.008, 0x9c9a80);
      break;
    case 'shed-fill':
      profile([[-0.5, 0], [-0.5, 0.88], [0.5, 0]], 1);
      parts[0].rotateY(-Math.PI / 2);
      break;
    case 'lean-to':
      profile([[-0.5, 0.84], [0.5, 0], [0.5, 0.20], [-0.5, 1]], 1);
      // The profile slopes along X. Turn it to fall toward the porch front.
      parts[0].rotateY(-Math.PI / 2);
      for (let i = -4; i <= 4; i++)
        add(new THREE.BoxGeometry(0.012, 0.025, 1.27).rotateX(Math.atan(0.8)).translate(i * 0.11, 0.61, 0), 0xc8c5bc);
      break;
    case 'window': case 'shutters':
      box(0, 0, 0.015, 1, 1, 0.022, trim);
      box(0, 0.068, 0.028, 0.78, 0.84, 0.009, 0x456679);
      box(0, 0.5, 0.035, 0.81, 0.06, 0.006, trim);
      box(0, 0.065, 0.035, 0.057, 0.86, 0.006, trim);
      box(0, -0.025, 0.022, 1.18, 0.091, 0.047, trim);
      box(0, 0.96, 0.017, 1.1, 0.065, 0.038, trim);
      if (module === 'shutters') for (const side of [-1, 1]) {
        box(side * 0.66, 0.09, 0.012, 0.30, 0.83, 0.022, 0x516755);
        for (let i = 0; i < 8; i++) box(side * 0.66, 0.15 + i * 0.088, 0.025, 0.27, 0.034, 0.01, 0x6c7c64);
      }
      break;
    case 'door':
      box(0, 0, 0.019, 1.17, 1.03, 0.028, trim);
      box(0, 0.015, 0.035, 0.87, 0.96, 0.014);
      box(0, 0.55, 0.045, 0.65, 0.36, 0.008, 0x70858b);
      box(0, 0.55, 0.05, 0.055, 0.36, 0.008, trim);
      for (const x of [-0.21, 0.21]) box(x, 0.10, 0.045, 0.32, 0.30, 0.008, 0xbcb3a8);
      box(0.30, 0.43, 0.056, 0.09, 0.060, 0.014, 0xe3bd6b);
      break;
    case 'steps':
      for (let i = 0; i < 3; i++) box(0, i * 0.013, -i * 0.02, 1, 0.014, 0.095 - i * 0.016, 0xb5a28c);
      break;
    case 'posts':
      box(0, 0, 0, 0.034, 0.039, 0.033, 0x9c9281);
      box(0, 0.039, 0, 0.021, 0.202, 0.023, trim);
      box(0, 0.215, 0, 0.037, 0.027, 0.036, trim);
      break;
    case 'rail':
      for (let i = -4; i <= 4; i++) box(i / 9, 0.003, 0, 0.037, 0.074, 0.01, trim);
      box(0, 0.074, 0, 1, 0.013, 0.017, trim);
      break;
    case 'pergola':
      for (const z of [-0.058, 0.050]) box(0, 0, z, 1.04, 0.024, 0.026, 0xab8b62);
      for (let i = -4; i <= 4; i++) box(i / 9, 0.020, 0, 0.037, 0.016, 0.168, trim);
      break;
    case 'chimney':
      for (let i = 0; i < 8; i++) box(0, i * 0.11, 0, i % 2 ? 0.94 : 1, 0.107, 0.94, i % 2 ? 0x835447 : 0x986455);
      box(0, 0.88, 0, 1.11, 0.051, 1.10, trim);
      box(0, 0.931, 0, 0.60, 0.069, 0.63, 0x62433b);
      break;
    case 'flowers':
      box(0, 0, 0, 1, 0.033, 0.032, 0x8c6348);
      for (let i = 0; i < 7; i++) {
        const x = (i - 3) / 7, y = 0.033 + (i % 3) * 0.007;
        add(new THREE.IcosahedronGeometry(1).scale(0.10, 0.022, 0.017).translate(x, y, 0), 0x668345);
        add(new THREE.IcosahedronGeometry(1).scale(0.048, 0.011, 0.011).translate(x, y + 0.018, 0.008),
          i % 2 ? 0xe0b05f : 0xbe6159);
      }
      break;
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach(part => part.dispose());
  return geometry;
}
