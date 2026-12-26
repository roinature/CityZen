import * as THREE from 'three';
import { COTTAGE_MODULES, PACKED_UNIT } from './GardenCottageModules.js';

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

type Module = keyof typeof COTTAGE_MODULES;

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

/** Unpacks a module modelled in garden-cottages.pipe: flat-shaded, coloured by vertex. */
function buildModule(module: Module) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [color, packed] of COTTAGE_MODULES[module]) {
    const bytes = Uint8Array.from(atob(packed as string), c => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < bytes.length; i += 2) positions.push(view.getInt16(i, true) / PACKED_UNIT);
    for (let i = 0; i < bytes.length; i += 6) colors.push(...color as number[]);
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Unshared corners, so every face gets its own normal.
  geometry.computeVertexNormals();
  return geometry;
}
