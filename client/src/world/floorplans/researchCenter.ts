import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { HEALTH_ACCENT, CHROME, STEEL, WOOD, block, door, item, longTable, room, stack, tableSet, workstation } from './kit.js';

const W = 1.65, I = 0.85, L = 0.6, T = 0.45;
const N = -1.5, TN = -1.2, F = -0.2, S = 0.9;
const WALL = 0xe3ebf0, BLUE = 0xb9cdda;

// A central tower with its lobby, linked to a long laboratory block on either side.
const wings: PlanWing[] = [
  { id: 'tower', x0: -T, z0: TN, x1: T, z1: F, height: 1.38, style: 'tower', wall: BLUE, bareRoof: true },
  { id: 'lobby', x0: -L, z0: F, x1: L, z1: S, height: 0.5, style: 'shop', wall: WALL },
  { id: 'west-labs', x0: -W, z0: N, x1: -I, z1: S, height: 0.68, style: 'tower', wall: WALL, seedOffset: 0.13 },
  { id: 'east-labs', x0: I, z0: N, x1: W, z1: S, height: 0.68, style: 'tower', wall: WALL, seedOffset: 0.27 },
  { id: 'west-link', x0: -I, z0: -0.8, x1: -T, z1: -0.5, height: 0.4, style: 'shop', wall: BLUE, seedOffset: 0.05 },
  { id: 'east-link', x0: T, z0: -0.8, x1: I, z1: -0.5, height: 0.4, style: 'shop', wall: BLUE, seedOffset: 0.09 },
];

export const RESEARCH_CENTER_PLAN: FloorPlan = {
  accent: HEALTH_ACCENT,
  wings,
  details: [
    // Dish and mast over the tower, whose wall tops out at 2.35.
    { x: 0.1, z: -0.65, w: 0.06, d: 0.06, y: 2.37, h: 0.18, color: STEEL, shape: 'drum' },
    { x: 0.1, z: -0.65, w: 0.44, d: 0.44, y: 2.55, h: 0.05, color: 0xf5f7f8, shape: 'drum' },
    { x: -0.25, z: -0.95, w: 0.025, d: 0.025, y: 2.37, h: 0.6, color: STEEL, shape: 'drum' },
    // Storage tanks by the front of the lab blocks.
    ...[1.2, 1.55].map(x => ({ x, z: 1.35, w: 0.28, d: 0.28, y: 0, h: 0.45, color: CHROME, shape: 'drum' as const })),
    { x: -1.25, z: 1.4, w: 0.7, d: 0.5, y: 0, h: 0.05, color: 0x4fa3c8 },
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: 0, z: S, width: 0.2 },
  lift: { x: 0.27, z: -0.22 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Reception', -L, F, L, S),
        room('lab', 'Core laboratory', -T, TN, T, F),
        room('corridor', 'West link', -I, -0.8, -T, -0.5),
        room('corridor', 'East link', T, -0.8, I, -0.5),
        room('lab', 'Chemistry lab', -W, N, -I, -0.7),
        room('lab', 'Biology lab', -W, -0.7, -I, 0.1),
        room('mess', 'Canteen', -W, 0.1, -I, S),
        room('control', 'Computing centre', I, N, W, -0.7),
        room('workshop', 'Engineering shop', I, -0.7, W, 0.1),
        room('library', 'Science library', I, 0.1, W, S),
      ],
      doors: [
        door(0, F, 0.2), door(-T, -0.65, 0.14), door(T, -0.65, 0.14), door(-I, -0.6, 0.14), door(I, -0.6, 0.14),
        door(-1.25, -0.7), door(-1.25, 0.1), door(1.25, -0.7), door(1.25, 0.1),
      ],
      props: [
        block(-0.3, 0.3, 0.2, 0.1, 0.13, WOOD), item('loungeDesignSofa', 0.4, 0.79, 0.28, 0.1, 0.11, Math.PI),
        item('pottedPlant', -0.5, 0.8, 0.09, 0.09, 0.18),
        block(0, -0.75, 0.22, 0.22, 0.06, STEEL), block(0, -0.75, 0.13, 0.13, 0.22, 0x5fd0c5, 0.06, false),
        ...[-0.25, 0.25].map(x => block(x, -1.15, 0.2, 0.08, 0.12, CHROME)),
        ...[-1.45, -1.05].flatMap(x => [block(x, -1.43, 0.24, 0.1, 0.11, 0xdfe4e6), block(x, -1.43, 0.05, 0.05, 0.07, 0x7fb8c9, 0.11, false)]),
        ...[-1.45, -1.05].flatMap(x => [block(x, -0.3, 0.1, 0.26, 0.11, 0xdfe4e6), block(x, -0.3, 0.05, 0.05, 0.06, 0x8cc56b, 0.11, false)]),
        ...tableSet(-1.4, 0.4), ...tableSet(-1.05, 0.65), item('kitchenFridge', -1.58, 0.82, 0.09, 0.09, 0.24),
        ...[1.0, 1.2, 1.4].map(x => block(x, -1.42, 0.12, 0.1, 0.24, 0x2f3b45)), ...workstation(1.5, -1.0, -1),
        block(1.46, -0.3, 0.22, 0.34, 0.11, WOOD), block(1.02, -0.15, 0.1, 0.1, 0.18, 0xd9662f),
        ...stack(1.5, 0.35, 0.22, 0.07), ...stack(1.5, 0.55, 0.22, 0.07), ...stack(1.5, 0.75, 0.22, 0.07), ...longTable(1.05, 0.5, 0.3, 'z', 2),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('office', 'Director’s office', -L, F, L, S),
        room('lab', 'Clean room', -T, TN, T, F),
        room('corridor', 'West link', -I, -0.8, -T, -0.5),
        room('corridor', 'East link', T, -0.8, I, -0.5),
        room('lab', 'Physics lab', -W, N, -I, -0.3),
        room('office', 'Researchers’ offices', -W, -0.3, -I, S),
        room('lab', 'Robotics lab', I, N, W, -0.3),
        room('briefing', 'Seminar room', I, -0.3, W, S),
      ],
      doors: [door(0, F, 0.2), door(-T, -0.65, 0.14), door(T, -0.65, 0.14), door(-I, -0.6, 0.14), door(I, -0.6, 0.14), door(-1.25, -0.3), door(1.25, -0.3)],
      props: [
        ...workstation(-0.3, 0.55, 1),
        ...[-0.25, 0.25].map(x => block(x, -1.1, 0.2, 0.12, 0.14, 0xf5f7f8)),
        block(-1.25, -1.1, 0.34, 0.34, 0.1, STEEL), block(-1.25, -1.1, 0.12, 0.12, 0.12, 0x86466b, 0.1, false),
        ...[0.05, 0.4, 0.7].flatMap(z => workstation(-1.52, z, 1)),
        block(1.45, -1.25, 0.18, 0.18, 0.12, STEEL), block(1.45, -1.25, 0.05, 0.05, 0.16, 0xd9662f, 0.12, false),
        block(1.05, -0.95, 0.12, 0.12, 0.14, 0xf2c14e),
        ...longTable(1.25, 0.35, 0.5, 'z', 4),
      ],
    },
    {
      id: 'second',
      name: 'Tower laboratory',
      rooms: [room('control', 'Mission control', -T, TN, T, F)],
      doors: [],
      props: [
        block(0, -1.15, 0.5, 0.03, 0.17, 0x1d3b55, 0.07, false),
        ...[-0.22, 0.22].flatMap(x => [block(x, -0.9, 0.22, 0.08, 0.11, 0x2f3b45), item('chairDesk', x, -0.8, 0.07, 0.07, 0.14, Math.PI)]),
      ],
    },
  ],
};
