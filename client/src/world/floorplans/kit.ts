import type { PlanAccent, PlanDoor, PlanProp, PlanRoom, RoomKind } from './FloorPlan.js';

export const room = (kind: RoomKind, name: string, x0: number, z0: number, x1: number, z1: number): PlanRoom =>
  ({ kind, name, x0, z0, x1, z1 });
export const door = (x: number, z: number, width = 0.15): PlanDoor => ({ x, z, width });
/** A furniture model fitted into the given box. */
export const item = (model: string, x: number, z: number, w: number, d: number, h: number, yaw = 0): PlanProp =>
  ({ model, x, z, w, d, h, yaw });
/** A plain coloured box. */
export const block = (x: number, z: number, w: number, d: number, h: number, color: number, y = 0, solid = true): PlanProp =>
  ({ x, z, w, d, h, y, color, solid });

export const FIRE_ACCENT: PlanAccent = { dado: 0xa4453b, dadoShade: 0x933c34, door: 0x8d3b32 };
export const POLICE_ACCENT: PlanAccent = { dado: 0x3f5f86, dadoShade: 0x37537a, door: 0x2f4a6d };
export const JAIL_ACCENT: PlanAccent = { dado: 0x7a848c, dadoShade: 0x6c757d, door: 0x4d5961 };

export const HEALTH_ACCENT: PlanAccent = { dado: 0x6aab9f, dadoShade: 0x5c978d, door: 0xb23a38 };

export const CHROME = 0xc9d2d6, WOOD = 0x7b6049, STEEL = 0x77828a;

/** Fleet vehicles at their road size, nose (+X in the model) turned to the +z doors. */
export const fireEngine = (x: number, z: number): PlanProp =>
  ({ ...item('fire-truck', x, z, 0.22, 0.66, 0.185, -Math.PI / 2), color: 0xb7322c });
export const policeCar = (x: number, z: number): PlanProp =>
  ({ ...item('police-car', x, z, 0.2, 0.54, 0.14, -Math.PI / 2), color: 0x2f4a6d });

export const ambulance = (x: number, z: number): PlanProp =>
  ({ ...item('ambulance', x, z, 0.253, 0.49, 0.29, -Math.PI / 2), color: 0xf4f4f4 });

/** A ward bed lying along x, its head towards -x (-1) or +x (1). */
export const hospitalBed = (x: number, z: number, head: -1 | 1): PlanProp[] => [
  block(x, z, 0.18, 0.095, 0.035, CHROME, 0.025),
  block(x, z, 0.175, 0.09, 0.02, 0xf7f9fa, 0.06, false),
  block(x - head * 0.03, z, 0.11, 0.092, 0.008, 0x7fb8c9, 0.08, false),
  block(x + head * 0.062, z, 0.04, 0.065, 0.015, 0xffffff, 0.08, false),
  block(x + head * 0.093, z, 0.008, 0.1, 0.13, STEEL, 0, false),
  ...[-0.065, 0.065].flatMap(dx => [-0.035, 0.035].map(dz => block(x + dx, z + dz, 0.012, 0.012, 0.025, STEEL, 0, false))),
];

/** An operating or examination table with a lamp over it. */
export const operatingTable = (x: number, z: number): PlanProp[] => [
  block(x, z, 0.05, 0.05, 0.08, STEEL),
  block(x, z, 0.2, 0.09, 0.022, 0x5c978d, 0.08),
  block(x, z, 0.09, 0.09, 0.018, 0xfff6c8, 0.28, false),
  block(x, z, 0.012, 0.012, 0.04, STEEL, 0.298, false),
];

/** A drip stand. */
export const drip = (x: number, z: number): PlanProp[] => [
  block(x, z, 0.008, 0.008, 0.2, STEEL),
  block(x, z, 0.028, 0.012, 0.04, 0xbfe4ee, 0.17, false),
];

/** A red cross on a wall running along x. */
export const redCross = (x: number, z: number): PlanProp[] => [
  block(x, z, 0.1, 0.006, 0.03, 0xd32f2f, 0.185, false),
  block(x, z, 0.03, 0.006, 0.1, 0xd32f2f, 0.15, false),
];

/** A row of lockers along a back wall. */
export const lockers = (z: number, xs: number[], colors: readonly [number, number] = [0xa6473b, 0x8d3b32]): PlanProp[] =>
  xs.map((x, i) => block(x, z, 0.09, 0.07, 0.22, colors[i % 2]));
export const BLUE_LOCKERS = [0x5a7290, 0x4a6180] as const;

/** A desk with its chair on the side the sitter faces it from: -1 is -x of the desk, 1 is +x. */
export const workstation = (x: number, z: number, side: -1 | 1): PlanProp[] => [
  item('desk', x, z, 0.11, 0.18, 0.12, -side * Math.PI / 2),
  item('chairDesk', x + side * 0.11, z, 0.08, 0.08, 0.16, side * Math.PI / 2),
];

/** A table with a chair either side along x. */
export const tableSet = (x: number, z: number): PlanProp[] => [
  item('tableRound', x, z, 0.12, 0.12, 0.12),
  item('chair', x - 0.11, z, 0.07, 0.07, 0.15, Math.PI / 2),
  item('chair', x + 0.11, z, 0.07, 0.07, 0.15, -Math.PI / 2),
];

/** Cells stacked along z between `z0` and `z1`, each opening through a barred front at `frontX`. */
export function cellRow(prefix: string, x0: number, frontX: number, z0: number, z1: number, count: number) {
  const depth = (z1 - z0) / count;
  const each = <T>(make: (from: number, index: number) => T) =>
    Array.from({ length: count }, (_, i) => make(z0 + i * depth, i));
  const outer = x0 < frontX ? x0 : frontX, inner = x0 < frontX ? frontX : x0;
  return {
    rooms: each((from, i) => room('cell', `${prefix} ${i + 1}`, outer, from, inner, i === count - 1 ? z1 : from + depth)),
    doors: each(from => door(frontX, from + depth / 2, 0.13)),
    // A bunk against the near end of each cell, clear of the doorway.
    bunks: each(from => item('bedSingle', (x0 + frontX) / 2, from + 0.055, Math.abs(frontX - x0) - 0.03, 0.08, 0.08, -Math.PI / 2)),
  };
}
