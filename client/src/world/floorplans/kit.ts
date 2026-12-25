import type { PlanAccent, PlanDetail, PlanDoor, PlanProp, PlanRoom, RoomKind } from './FloorPlan.js';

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

export const SCHOOL_ACCENT: PlanAccent = { dado: 0xc99a4a, dadoShade: 0xb58a42, door: 0x7a4a2a };
export const CIVIC_ACCENT: PlanAccent = { dado: 0x8b6f52, dadoShade: 0x7b6248, door: 0x5b4530 };
export const CULTURE_ACCENT: PlanAccent = { dado: 0x8e4a52, dadoShade: 0x7e4148, door: 0x6b2f38 };
export const TRANSIT_ACCENT: PlanAccent = { dado: 0x4f7380, dadoShade: 0x466671, door: 0x2f4b55 };
export const VELVET = 0x9d3b45;
export const STONE = 0xf1ede3, SLATE = 0x56616b, COPPER = 0x6fa393;

export const CHROME = 0xc9d2d6, WOOD = 0x7b6049, STEEL = 0x77828a;

/** Fleet vehicles at their road size, nose (+X in the model) turned to the +z doors. */
/**
 * Indoor fire engines are shown larger than the stylised street model (2.2 m tall): 1.28x puts the
 * roof at about 2.84 m, so the cab towers over a 1.87 m explorer the way a real engine does.
 */
export const INDOOR_FIRE_ENGINE_SCALE = 1.28;
export const fireEngine = (x: number, z: number): PlanProp =>
  ({ ...item('fire-truck', x, z, 0.22 * INDOOR_FIRE_ENGINE_SCALE, 0.66 * INDOOR_FIRE_ENGINE_SCALE,
    0.185 * INDOOR_FIRE_ENGINE_SCALE, -Math.PI / 2), color: 0xb7322c });
export const policeCar = (x: number, z: number): PlanProp =>
  ({ ...item('police-car', x, z, 0.2, 0.54, 0.14, -Math.PI / 2), color: 0x2f4a6d });

export const ambulance = (x: number, z: number): PlanProp =>
  ({ ...item('ambulance', x, z, 0.253, 0.49, 0.29, -Math.PI / 2), color: 0xf4f4f4 });

export const bus = (x: number, z: number): PlanProp =>
  ({ ...item('bus', x, z, 0.243, 0.63, 0.25, -Math.PI / 2), color: 0x1e88e5 });

/** A plinth with a work or artefact on it. */
export const exhibit = (x: number, z: number, color: number, tall = 0.08): PlanProp[] => [
  block(x, z, 0.09, 0.09, 0.09, 0xf1ede3),
  block(x, z, 0.045, 0.045, tall, color, 0.09, false),
];

/** A framed picture hung on a wall running along x or z, a hair in front of it. */
export const painting = (x: number, z: number, along: 'x' | 'z', color: number, width = 0.16): PlanProp[] => {
  const size = (length: number, thick: number) => along === 'x' ? [length, thick] as const : [thick, length] as const;
  const [fw, fd] = size(width, 0.006), [cw, cd] = size(width - 0.03, 0.009);
  return [block(x, z, fw, fd, 0.11, 0xb08d3f, 0.11, false), block(x, z, cw, cd, 0.08, color, 0.125, false)];
};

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

/** A board on the wall at -z, a teacher's desk, then rows of pupils' desks facing them. */
export const classroom = (x: number, wall: number, columns: number[], rows = 2): PlanProp[] => [
  block(x, wall + 0.02, 0.24, 0.01, 0.12, 0x2f5143, 0.09, false),
  block(x, wall + 0.085, 0.13, 0.055, 0.11, WOOD),
  ...Array.from({ length: rows }, (_, row) => wall + 0.2 + row * 0.12).flatMap(z => columns.flatMap(dx => [
    block(x + dx, z, 0.075, 0.035, 0.085, 0xc9a06b),
    item('chair', x + dx, z + 0.048, 0.05, 0.05, 0.11, Math.PI),
  ])),
];

/** A free-standing bookcase running along x or z. */
export const stack = (x: number, z: number, w: number, d: number): PlanProp[] => [
  block(x, z, w, d, 0.2, 0x6e4f35),
  ...[0.05, 0.11, 0.17].map((y, i) => block(x, z, w + 0.004, d + 0.004, 0.028, [0x8c3b33, 0x35607a, 0x4f7a45][i], y, false)),
];

/** Rows of benches facing -z, split by a central aisle. */
export const benches = (x: number, zs: number[], width: number, aisle: number, color = 0x7b5539): PlanProp[] =>
  zs.flatMap(z => [-1, 1].flatMap(side => {
    const centre = x + side * (aisle + width) / 2;
    return [block(centre, z, width, 0.04, 0.05, color), block(centre, z + 0.025, width, 0.012, 0.11, color)];
  }));

/** A long table running along x or z with chairs down both sides. */
export const longTable = (x: number, z: number, length: number, along: 'x' | 'z', seats: number): PlanProp[] => {
  const across = along === 'x' ? [length, 0.12] : [0.12, length];
  return [
    block(x, z, across[0], across[1], 0.1, WOOD),
    ...Array.from({ length: seats }, (_, i) => ((i + 0.5) / seats - 0.5) * length).flatMap(offset => [-1, 1].map(side =>
      along === 'x' ? item('chair', x + offset, z + side * 0.105, 0.06, 0.06, 0.13, side > 0 ? Math.PI : 0)
        : item('chair', x + side * 0.105, z + offset, 0.06, 0.06, 0.13, -side * Math.PI / 2))),
  ];
};

/** A row of exterior columns standing on the plot. */
export const colonnade = (z: number, xs: number[], height: number, width = 0.05): PlanDetail[] =>
  xs.map(x => ({ x, z, w: width, d: width, y: 0, h: height, color: STONE, shape: 'drum' as const }));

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
