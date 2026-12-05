import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { SCHOOL_ACCENT, STEEL, STONE, WOOD, block, classroom, colonnade, door, item, room, stack, tableSet, workstation } from './kit.js';

const W = -1.3, E = 1.3, N = -0.8512, S = 0.76;
/** The back of the courts, then the faces of the three prongs. */
const CB = -0.35, WI = -0.75, ML = -0.25, MR = 0.25, EI = 0.75;
const WALL = 0xe8d9c3, BRICK = 0xd8a98a;

// An E: a long teaching range with three prongs and two courts between them.
const wings: PlanWing[] = [
  { id: 'range', x0: W, z0: N, x1: E, z1: CB, height: 0.95, style: 'shop', wall: WALL },
  { id: 'canteen-wing', x0: W, z0: CB, x1: WI, z1: S, height: 0.7, style: 'shop', wall: WALL, seedOffset: 0.15 },
  { id: 'entrance-wing', x0: ML, z0: CB, x1: MR, z1: S, height: 0.82, style: 'tower', wall: BRICK, seedOffset: 0.29 },
  { id: 'gymnasium', x0: EI, z0: CB, x1: E, z1: S, height: 0.62, style: 'works', wall: BRICK },
];

export const HIGH_SCHOOL_PLAN: FloorPlan = {
  accent: SCHOOL_ACCENT,
  wings,
  details: [
    ...colonnade(0.82, [-0.2, 0.2], 0.34, 0.04),
    { x: 0, z: 0.81, w: 0.5, d: 0.1, y: 0.34, h: 0.04, color: STONE },
    // Court benches and a basketball hoop.
    { x: -0.5, z: 0.6, w: 0.24, d: 0.05, y: 0, h: 0.05, color: 0x7b6049 },
    { x: 0.5, z: 0.64, w: 0.02, d: 0.02, y: 0, h: 0.3, color: 0x56616b },
    { x: 0.5, z: 0.63, w: 0.12, d: 0.012, y: 0.25, h: 0.08, color: 0xf4f4f0 },
  ],
  annexes: [{ x0: WI, z0: CB, x1: ML, z1: S }, { x0: MR, z0: CB, x1: EI, z1: S }],
  keepClear: [],
  streetDoor: { x: 0, z: S, width: 0.17 },
  lift: { x: 0.11, z: 0.18 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Entrance hall', ML, 0.2, MR, S),
        room('office', 'School office', ML, CB, MR, 0.2),
        room('classroom', 'Room 1', W, N, WI, CB),
        room('classroom', 'Room 2', WI, N, ML, CB),
        room('corridor', 'Main corridor', ML, N, MR, CB),
        room('classroom', 'Room 3', MR, N, EI, CB),
        room('lab', 'Science lab', EI, N, E, CB),
        room('mess', 'Cafeteria', W, CB, WI, S),
        room('gym', 'Gymnasium', EI, CB, E, S),
        room('yard', 'West court', WI, CB, ML, S),
        room('yard', 'East court', MR, CB, EI, S),
      ],
      doors: [
        door(-0.15, 0.2, 0.13), door(0, CB), door(ML, -0.6), door(WI, -0.6), door(-1.02, CB),
        door(MR, -0.6), door(EI, -0.6), door(1.02, CB), door(ML, 0.5), door(MR, 0.5),
        door(WI, 0.2), door(EI, 0.2), door(-0.5, CB), door(0.5, CB),
      ],
      props: [
        item('pottedPlant', 0.2, 0.7, 0.07, 0.07, 0.15), block(-0.2, 0.55, 0.06, 0.22, 0.2, 0xd9b44a),
        item('desk', -0.18, -0.12, 0.08, 0.18, 0.12, Math.PI / 2),
        ...classroom(-1.04, N, [-0.125, 0.125]), ...classroom(-0.5, N, [-0.115, 0.115]), ...classroom(0.5, N, [-0.115, 0.115]),
        block(1.0, -0.8, 0.34, 0.06, 0.11, 0xdfe4e6), block(1.17, -0.52, 0.1, 0.16, 0.11, 0x2f3b45),
        ...[-0.1, 0.2, 0.5].flatMap(z => tableSet(-1.12, z)),
        item('kitchenStove', -1.24, 0.69, 0.08, 0.1, 0.13, Math.PI / 2),
        block(1.02, 0.2, 0.3, 0.5, 0.004, 0x3f5f86, 0, false),
        block(1.02, 0.72, 0.025, 0.025, 0.2, STEEL), block(1.02, 0.7, 0.16, 0.012, 0.09, 0xf4f4f0, 0.2, false), block(1.02, 0.67, 0.07, 0.05, 0.012, 0xd9662f, 0.21, false), block(1.22, -0.2, 0.08, 0.14, 0.16, 0x8d3b32),
        block(-0.5, 0.6, 0.24, 0.05, 0.05, WOOD), block(0.5, 0.64, 0.02, 0.02, 0.3, STEEL),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('office', 'Staff room', ML, CB, MR, 0.2),
        room('classroom', 'Music room', ML, 0.2, MR, S),
        room('classroom', 'Room 11', W, N, WI, CB),
        room('classroom', 'Room 12', WI, N, ML, CB),
        room('corridor', 'Upper corridor', ML, N, MR, CB),
        room('classroom', 'Room 13', MR, N, EI, CB),
        room('lab', 'Computer lab', EI, N, E, CB),
        room('library', 'Library', W, CB, WI, S),
      ],
      doors: [
        door(-0.15, 0.2, 0.13), door(0, CB), door(ML, -0.6), door(WI, -0.6), door(-1.02, CB),
        door(MR, -0.6), door(EI, -0.6),
      ],
      props: [
        ...workstation(-0.14, -0.05, 1), block(0, 0.68, 0.24, 0.1, 0.11, 0x1f2226),
        item('chair', -0.12, 0.45, 0.06, 0.06, 0.13), item('chair', 0.12, 0.45, 0.06, 0.06, 0.13),
        ...classroom(-1.04, N, [-0.125, 0.125]), ...classroom(-0.5, N, [-0.115, 0.115]), ...classroom(0.5, N, [-0.115, 0.115]),
        ...[0.9, 1.17].flatMap(x => [block(x, -0.8, 0.14, 0.06, 0.11, WOOD), block(x, -0.81, 0.08, 0.02, 0.07, 0x2f3b45, 0.11, false)]),
        ...[0.05, 0.3, 0.55].flatMap(z => stack(-1.18, z, 0.2, 0.06)),
        ...tableSet(-0.9, 0.2),
      ],
    },
  ],
};
