import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { COPPER, SCHOOL_ACCENT, STONE, WOOD, benches, block, classroom, colonnade, door, item, longTable, room, stack, tableSet, workstation } from './kit.js';

/** Outer walls and the faces of the quadrangle. */
const O = 1.7, Q = 1.1, T = 0.3, G = 0.4;
const WALL = 0xe3cdb0, TRIM = 0xd9c4a4;

// A closed quadrangle with a bell tower in the middle of the back range.
const wings: PlanWing[] = [
  { id: 'bell-tower', x0: -T, z0: -O, x1: T, z1: -Q, height: 1.62, style: 'tower', wall: TRIM, bareRoof: true },
  { id: 'back-west', x0: -O, z0: -O, x1: -T, z1: -Q, height: 0.9, style: 'shop', wall: WALL },
  { id: 'back-east', x0: T, z0: -O, x1: O, z1: -Q, height: 0.9, style: 'shop', wall: WALL, seedOffset: 0.2 },
  { id: 'west-range', x0: -O, z0: -Q, x1: -Q, z1: Q, height: 0.74, style: 'shop', wall: WALL, seedOffset: 0.15 },
  { id: 'east-range', x0: Q, z0: -Q, x1: O, z1: Q, height: 0.74, style: 'shop', wall: WALL, seedOffset: 0.29 },
  { id: 'gate-range', x0: -O, z0: Q, x1: O, z1: O, height: 0.66, style: 'shop', wall: WALL, seedOffset: 0.07 },
];

export const UNIVERSITY_PLAN: FloorPlan = {
  accent: SCHOOL_ACCENT,
  wings,
  details: [
    // The tower's belfry and spire; its wall tops out at 2.43.
    { x: 0, z: -1.4, w: 0.64, d: 0.64, y: 2.45, h: 0.07, color: STONE },
    { x: 0, z: -1.4, w: 0.36, d: 0.36, y: 2.52, h: 0.2, color: TRIM },
    { x: 0, z: -1.4, w: 0.48, d: 0.48, y: 2.72, h: 0.55, color: COPPER, shape: 'cone' },
    ...colonnade(1.77, [-0.45, -0.27, 0.27, 0.45], 0.5),
    { x: 0, z: 1.76, w: 1.0, d: 0.12, y: 0.5, h: 0.07, color: STONE },
  ],
  annexes: [{ x0: -Q, z0: -Q, x1: Q, z1: Q }],
  keepClear: [],
  streetDoor: { x: 0, z: O, width: 0.2 },
  lift: { x: 0.13, z: -1.12 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Gatehouse', -G, Q, G, O),
        room('office', 'Registry', -O, Q, -G, O),
        room('dayroom', 'Common room', G, Q, O, O),
        room('lecture', 'Great lecture hall', -O, -Q, -Q, Q),
        room('library', 'University library', Q, -Q, O, Q),
        room('lab', 'Research lab', -O, -O, -T, -Q),
        room('lobby', 'Tower hall', -T, -O, T, -Q),
        room('mess', 'Refectory', T, -O, O, -Q),
        room('yard', 'Quadrangle', -Q, -Q, Q, Q),
      ],
      doors: [
        door(-G, 1.4), door(G, 1.4), door(0, Q, 0.25), door(-1.4, Q), door(1.4, Q), door(-1.4, -Q), door(1.4, -Q),
        door(-T, -1.4), door(T, -1.4), door(-0.18, -Q), door(-Q, 0, 0.2), door(Q, 0, 0.2),
      ],
      props: [
        ...workstation(-1.2, 1.4, 1), ...workstation(-0.8, 1.4, 1),
        item('loungeDesignSofa', 0.9, 1.62, 0.34, 0.11, 0.11, Math.PI), ...tableSet(1.15, 1.35),
        block(-1.4, -0.98, 0.34, 0.02, 0.16, 0x2f5143, 0.08, false), block(-1.4, -0.82, 0.18, 0.07, 0.12, WOOD),
        ...benches(-1.4, [-0.55, -0.35, -0.15, 0.2, 0.4, 0.6, 0.8], 0.18, 0.1),
        ...[-0.75, -0.45, -0.15, 0.25, 0.55, 0.85].flatMap(z => stack(1.54, z, 0.24, 0.07)),
        ...longTable(1.28, -0.45, 0.4, 'z', 3), ...longTable(1.28, 0.5, 0.4, 'z', 3),
        ...[-1.45, -1.05, -0.65].flatMap(x => [block(x, -1.5, 0.24, 0.1, 0.11, 0xdfe4e6), block(x, -1.5, 0.05, 0.05, 0.06, 0x7fb8c9, 0.11, false)]),
        ...longTable(0.75, -1.4, 0.5, 'x', 4), ...longTable(1.35, -1.4, 0.42, 'x', 3),
        // The quad: a fountain, lawns and benches.
        block(0, 0, 0.34, 0.34, 0.06, STONE), block(0, 0, 0.28, 0.28, 0.065, 0x6fb4d8, 0, false), block(0, 0, 0.06, 0.06, 0.18, STONE),
        ...[-0.62, 0.62].flatMap(x => [-0.62, 0.62].map(z => block(x, z, 0.42, 0.42, 0.012, 0x5d8a4c, 0, false))),
        block(-0.4, 0, 0.05, 0.26, 0.06, WOOD), block(0.4, 0, 0.05, 0.26, 0.06, WOOD),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('office', 'Bursar’s office', -O, Q, -G, O),
        room('briefing', 'Seminar room', -G, Q, G, O),
        room('office', 'Faculty offices', G, Q, O, O),
        room('lecture', 'Lecture theatre', -O, -Q, -Q, Q),
        room('library', 'Reading room', Q, -Q, O, Q),
        room('classroom', 'Tutorial room', -O, -O, -T, -Q),
        room('lobby', 'Tower landing', -T, -O, T, -Q),
        room('lab', 'Computer lab', T, -O, O, -Q),
      ],
      doors: [
        door(-G, 1.4), door(G, 1.4), door(-1.4, Q), door(1.4, Q), door(-1.4, -Q), door(1.4, -Q), door(-T, -1.4), door(T, -1.4),
      ],
      props: [
        ...workstation(-1.3, 1.4, 1), ...longTable(0, 1.38, 0.4, 'x', 3),
        ...workstation(0.8, 1.4, 1), ...workstation(1.35, 1.4, -1),
        block(-1.4, -0.98, 0.34, 0.02, 0.16, 0x2f5143, 0.08, false),
        ...benches(-1.4, [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8], 0.18, 0.1),
        ...[-0.7, -0.3, 0.3, 0.7].flatMap(z => stack(1.56, z, 0.2, 0.07)),
        ...longTable(1.28, 0, 0.5, 'z', 4),
        ...classroom(-1.0, -O, [-0.3, -0.1, 0.1, 0.3], 2),
        ...[0.65, 0.95, 1.25, 1.55].flatMap(x => [block(x, -1.62, 0.16, 0.07, 0.11, WOOD), block(x, -1.64, 0.09, 0.02, 0.07, 0x2f3b45, 0.11, false),
          item('chairDesk', x, -1.5, 0.07, 0.07, 0.14, Math.PI)]),
      ],
    },
    {
      id: 'tower',
      name: 'Observatory',
      rooms: [room('tower', 'Observatory', -T, -O, T, -Q)],
      doors: [],
      props: [
        block(-0.08, -1.48, 0.1, 0.1, 0.1, 0x56616b), block(-0.08, -1.52, 0.05, 0.22, 0.05, 0xb08d3f, 0.12, false),
        ...stack(0.19, -1.64, 0.18, 0.06),
      ],
    },
  ],
};
