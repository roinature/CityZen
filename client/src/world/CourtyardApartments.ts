import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FLOOR = 0.28;
const GLASS = 0x426979;
const METAL = 0x323d45;
const PLASTER = [0xd8d4c8, 0xc7b8a1, 0xaab7b7, 0xd1baac];

export function planCourtyard(draw: (channel: number) => number) {
  const choose = <T>(channel: number, options: readonly T[]) => options[Math.floor(draw(channel) * options.length)];
  return {
    bays: choose(0, [4, 5, 6]),
    side: choose(1, [-1, 1]),
    layout: choose(2, ['balanced', 'staggered', 'wide-garden'] as const),
    balcony: choose(3, ['glass', 'screen', 'ribbon'] as const),
    wall: choose(4, PLASTER),
    accent: choose(5, [0xa17053, 0x506e69, 0x717f91, 0x7b6256]),
    alternating: draw(6) > 0.5,
    lobby: choose(7, [-1, 0, 1]),
  };
}
export type CourtyardPlan = ReturnType<typeof planCourtyard>;
type Module = 'solid' | 'window' | 'lobby' | 'glass' | 'screen' | 'ribbon' | 'hedge' | 'tree' | 'bench' | 'pergola';
export const COURTYARD_FLOOR_HEIGHT = FLOOR;
export const COURTYARD_FRONT = 0.414;
/** How far below the building's foot the garden lawn lies. */
export const COURTYARD_LAWN_DROP = 0.015;
export function courtyardDoor(plan: CourtyardPlan) {
  return ((Math.floor(plan.bays / 2) + plan.lobby + 0.5) / plan.bays - 0.5) * 0.94;
}

export function courtyardWings(plan: CourtyardPlan, stage: number) {
  const sideWidth = plan.layout === 'wide-garden' ? 0.175 : 0.218;
  const wing = (side: number, length: number, floors: number) => ({
    x: side * (0.47 - sideWidth / 2), z: 0.12 - length / 2, w: sideWidth, d: length, floors,
  });
  const wings = [{ x: 0, z: 0.267, w: 0.94, d: 0.294, floors: 3 }];
  if (stage >= 2) wings.push(wing(plan.side, 0.555, 3));
  if (stage >= 3) {
    wings.push(wing(-plan.side, plan.layout === 'staggered' ? 0.35 : 0.555, plan.layout === 'balanced' ? 3 : 2));
    wings.push({ x: plan.side * 0.14, z: 0.253, w: 0.50, d: 0.178, floors: 1 });
  }
  return wings;
}

export function layoutCourtyard(plan: CourtyardPlan, stage: number) {
  const parts: { module: Module; x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number; yaw: number }[] = [];
  const place = (module: Module, x: number, y: number, z: number, sx: number, sy = 1, sz = 1, color = 0xffffff, yaw = 0) =>
    parts.push({ module, x, y, z, sx, sy, sz, color, yaw });
  const door = courtyardDoor(plan);
  // The garden and path are in place from the first stage. The rear stays open to pedestrians.
  place('solid', 0, -0.028, -0.155, 0.91, 0.013, 0.644, 0x788a59);
  place('solid', 0, -0.015, -0.156, 0.107, 0.013, 0.644, 0xb2aea1);
  place('solid', 0, -0.014, -0.212, 0.41, 0.014, 0.162, 0xc4bdab);
  for (const side of [-1, 1]) {
    place('tree', side * 0.157, 0, -0.35, 0.10, 0.25, 0.115);
    place('hedge', side * 0.165, -0.012, -0.445, 0.212, 0.075, 0.049, 0x68814e);
    place('bench', side * 0.152, 0, -0.188, 0.13, 0.071, 0.053, 0xffffff, Math.PI / 2);
  }
  place('pergola', 0, 0, -0.26, 0.151, 0.16, 0.16);

  place('solid', door, FLOOR * 0.89, COURTYARD_FRONT + 0.032, 0.15, 0.023, 0.079, plan.accent);
  place('solid', door, -0.017, 0.451, 0.108, 0.018, 0.096, 0xc4bdab);

  for (const [index, wing] of courtyardWings(plan, stage).entries()) {
    const { x, z, w, d, floors } = wing;
    const base = index === 3 ? 3 * FLOOR : 0;
    const top = base + floors * FLOOR;
    const wall = index === 3 ? plan.accent : plan.wall;
    place('solid', x, base, z, w - 0.014, floors * FLOOR, d - 0.014, 0x697373);
    for (const [face, [dx, dz]] of [[0, 1], [1, 0], [0, -1], [-1, 0]].entries()) {
      const side = dx !== 0;
      const span = side ? d : w;
      const count = index === 0 && !side ? plan.bays : Math.max(1, Math.round(span * plan.bays / 0.94));
      const width = span / count;
      const yaw = Math.atan2(dx, dz);
      const fx = x + dx * w / 2, fz = z + dz * d / 2;
      for (let i = 0; i < count; i++) {
        const across = width * (i + 0.5) - span / 2;
        const bx = fx + dz * across, bz = fz - dx * across;
        for (let floor = 0; floor < floors; floor++) {
          const y = base + floor * FLOOR;
          const entry = index === 0 && face === 0 && Math.abs(bx - door) < 1e-6 && floor === 0;
          // Spandrel and jambs project past the recessed glass.
          place('solid', bx, y, bz, width, FLOOR * (entry ? 0.10 : 0.22), 0.011, wall, yaw);
          place('solid', bx, y + FLOOR * 0.85, bz, width, FLOOR * 0.15, 0.013, wall, yaw);
          place('solid', bx - dz * width * 0.455, y, bz + dx * width * 0.455, width * 0.09, FLOOR, 0.024,
            i % 3 === 0 ? plan.accent : wall, yaw);
          place('solid', bx + dz * width * 0.455, y, bz - dx * width * 0.455, width * 0.09, FLOOR, 0.021, wall, yaw);
          place(entry ? 'lobby' : 'window', bx, y + FLOOR * (entry ? 0.06 : 0.18), bz,
            width * 0.84, FLOOR * (entry ? 0.82 : 0.68), 1, 0xffffff, yaw);
          const courtyardSide = index === 0 ? face === 2 : dx === -Math.sign(x);
          if (floor > 0 && (courtyardSide || (index === 0 && face === 0)) && (plan.balcony === 'ribbon' || !plan.alternating || (floor + i) % 2 === 0)) {
            const depth = face === 0 ? 0.066 : 0.055;
            place(plan.balcony, bx, y + FLOOR * 0.18, bz, width * (plan.balcony === 'ribbon' ? 1 : 0.82), 0.084, depth, 0xffffff, yaw);
          }
        }
      }
      place('solid', fx, top, fz, span + 0.008, 0.043, 0.012, wall, yaw);
    }
    place('solid', x, top - 0.013, z, w, 0.016, d, 0x666e69);
    if (index > 0) place('solid', x, top + 0.006, z, w * 0.38, 0.043, d * 0.26, 0x9caba5);
    if (index === 3) {
      // Two planting beds flank the open terrace beside the new penthouse.
      const terraceX = -plan.side * 0.264;
      for (const terraceZ of [0.168, 0.355]) {
        place('solid', terraceX, base + 0.004, terraceZ, 0.18, 0.031, 0.041, 0xa89c85);
        place('hedge', terraceX, base + 0.034, terraceZ, 0.168, 0.065, 0.039, 0x829452);
      }
      place('bench', terraceX, base + 0.005, 0.256, 0.128, 0.062, 0.052);
    }
  }
  return parts;
}

const geometries = new Map<Module, THREE.BufferGeometry>();
export function courtyardGeometry(module: Module) {
  const cached = geometries.get(module);
  if (cached) return cached.clone();
  const parts: THREE.BufferGeometry[] = [];
  function add(geometry: THREE.BufferGeometry, tint: number) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    const color = new THREE.Color(tint);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, tint = 0xffffff) {
    add(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), tint);
  }
  switch (module) {
    case 'solid': box(0, 0, 0, 1, 1, 1); break;
    case 'window': case 'lobby':
      box(0, 0, -0.007, 0.99, 1, 0.01, GLASS);
      box(0, 0.47, -0.001, 0.92, 0.46, 0.004, 0x698c95);
      for (const x of [-0.475, 0, 0.475]) box(x, 0, 0.004, 0.040, 1, 0.009, METAL);
      for (const y of [0, 0.76, 0.97]) box(0, y, 0.006, 1, 0.032, 0.008, METAL);
      if (module === 'lobby') for (const x of [-0.105, 0.105]) box(x, 0.41, 0.012, 0.032, 0.15, 0.012, 0xd4aa6c);
      break;
    case 'glass': case 'screen': case 'ribbon': {
      box(0, -0.12, 0.49, 1, 0.16, 1, 0xd9d5c8);
      if (module === 'glass') box(0, 0.05, 0.93, 0.95, 0.78, 0.029, 0x6e9096);
      if (module === 'ribbon') box(0, 0.02, 0.91, 1, 0.65, 0.085, 0xd1ccc0);
      if (module === 'screen') for (let i = -4; i <= 4; i++) box(i / 9, 0.02, 0.93, 0.035, 0.86, 0.053, 0xa97954);
      for (const x of [-0.48, 0.48]) {
        box(x, 0, 0.93, 0.029, 0.92, 0.054, METAL);
        box(x, 0.87, 0.48, 0.031, 0.063, 0.94, METAL);
      }
      box(0, 0.87, 0.93, 1, 0.063, 0.068, METAL);
      break;
    }
    case 'hedge':
      for (let i = -2; i <= 2; i++)
        add(new THREE.IcosahedronGeometry(1, 1).scale(0.12, 0.46, 0.49).translate(i * 0.19, 0.50, 0), i % 2 ? 0xb6caa2 : 0xe1ecd0);
      break;
    case 'tree':
      box(0, 0, 0, 0.095, 0.79, 0.086, 0x74624c);
      for (const [x, y] of [[0, 0.76], [-0.24, 0.53], [0.19, 0.64]])
        add(new THREE.IcosahedronGeometry(1, 1).scale(0.35, 0.23, 0.42).translate(x, y, 0), x < 0 ? 0x7e9553 : 0x698149);
      break;
    case 'bench':
      for (const x of [-0.35, 0.35]) box(x, 0, 0, 0.10, 0.49, 0.61, METAL);
      for (const z of [-0.27, 0, 0.27]) box(0, 0.46, z, 1, 0.11, 0.22, 0xa77551);
      box(0, 0.73, -0.36, 1, 0.21, 0.12, 0xa77551);
      break;
    case 'pergola':
      for (const x of [-0.43, 0.43]) for (const z of [-0.43, 0.43]) box(x, 0, z, 0.07, 1, 0.07, METAL);
      for (const z of [-0.43, 0.43]) box(0, 0.93, z, 1, 0.07, 0.077, METAL);
      for (let i = -4; i <= 4; i++) box(i * 0.10, 1, 0, 0.044, 0.042, 1.12, 0xae8060);
      break;
  }
  const result = mergeGeometries(parts)!;
  parts.forEach(g => g.dispose());
  geometries.set(module, result);
  return result.clone();
}
