import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { CIVIC_ACCENT, COPPER, STONE, WOOD, benches, block, colonnade, door, item, longTable, room, stack, tableSet, workstation } from './kit.js';

/** Outer walls, the backs of the two courts, the central block and the court sides. */
const O = 1.7, BK = -1.6, FR = 1.3, CB = -1.05, CF = 0.75, M = 0.5, I = 1.15;
const WALL = 0xece7dc, CREAM = 0xf4f0e6;
const GREEN = 0x3f6b4a;

// Two courts either side of a domed central chamber, framed by four ranges.
const wings: PlanWing[] = [
  { id: 'chamber', x0: -M, z0: CB, x1: M, z1: CF, height: 1.0, style: 'tower', wall: CREAM, bareRoof: true },
  { id: 'front-range', x0: -O, z0: CF, x1: O, z1: FR, height: 0.68, style: 'shop', wall: WALL },
  { id: 'back-range', x0: -O, z0: BK, x1: O, z1: CB, height: 0.68, style: 'shop', wall: WALL, seedOffset: 0.2 },
  { id: 'west-range', x0: -O, z0: CB, x1: -I, z1: CF, height: 0.62, style: 'tower', wall: WALL, seedOffset: 0.14 },
  { id: 'east-range', x0: I, z0: CB, x1: O, z1: CF, height: 0.62, style: 'tower', wall: WALL, seedOffset: 0.28 },
];

export const PARLIAMENT_PLAN: FloorPlan = {
  accent: CIVIC_ACCENT,
  wings,
  details: [
    // The dome over the chamber, whose wall tops out at 1.9.
    { x: 0, z: -0.15, w: 0.98, d: 0.98, y: 1.95, h: 0.12, color: STONE, shape: 'drum' },
    { x: 0, z: -0.15, w: 0.76, d: 0.76, y: 2.07, h: 0.34, color: CREAM, shape: 'drum' },
    { x: 0, z: -0.15, w: 0.84, d: 0.84, y: 2.41, h: 0.5, color: COPPER, shape: 'cone' },
    { x: 0, z: -0.15, w: 0.05, d: 0.05, y: 2.85, h: 0.3, color: 0xd4af37, shape: 'drum' },
    // A long colonnade across the front, with a pediment over the door.
    ...colonnade(1.4, [-1.65, -1.35, -1.05, -0.75, -0.45, -0.21, 0.21, 0.45, 0.75, 1.05, 1.35, 1.65], 0.94, 0.07),
    { x: 0, z: 1.37, w: 3.44, d: 0.17, y: 0.94, h: 0.1, color: STONE },
    { x: 0, z: 1.37, w: 0.9, d: 0.15, y: 1.46, h: 0.09, color: STONE },
    { x: 0, z: 1.37, w: 0.5, d: 0.15, y: 1.55, h: 0.09, color: STONE },
  ],
  annexes: [{ x0: -I, z0: CB, x1: -M, z1: CF }, { x0: M, z0: CB, x1: I, z1: CF }],
  keepClear: [],
  streetDoor: { x: 0, z: FR, width: 0.2 },
  lift: { x: 0.3, z: -0.62 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Grand hall', -M, CF, M, FR),
        room('office', 'Press office', -O, CF, -M, FR),
        room('lobby', 'Visitors’ centre', M, CF, O, FR),
        room('chamber', 'Debating chamber', -M, -0.6, M, CF),
        room('lobby', 'Members’ lobby', -M, CB, M, -0.6),
        room('office', 'Members’ offices', -O, CB, -I, CF),
        room('library', 'Parliamentary library', I, CB, O, CF),
        room('mess', 'Members’ dining room', -O, BK, -M, CB),
        room('briefing', 'Committee room', -M, BK, M, CB),
        room('briefing', 'Cabinet room', M, BK, O, CB),
        room('yard', 'West court', -I, CB, -M, CF),
        room('yard', 'East court', M, CB, I, CF),
      ],
      doors: [
        door(-M, 1.0), door(M, 1.0), door(0, CF, 0.25), door(0, -0.6, 0.25), door(-0.18, CB), door(-1.42, CF), door(1.42, CF),
        door(-1.42, CB), door(1.42, CB), door(-M, -1.32), door(M, -1.32), door(-M, -0.82), door(M, -0.82),
        door(-I, 0), door(I, 0), door(-M, 0), door(M, 0),
      ],
      props: [
        item('pottedPlant', -0.42, 1.22, 0.08, 0.08, 0.16), item('pottedPlant', 0.42, 1.22, 0.08, 0.08, 0.16),
        ...workstation(-1.3, 1.02, 1), ...workstation(-0.85, 1.02, 1),
        block(1.05, 1.02, 0.36, 0.16, 0.12, 0xdfe4e6), item('loungeSofa', 1.62, 1.02, 0.1, 0.26, 0.11, -Math.PI / 2),
        // Government and opposition benches face each other across the floor.
        ...[-1, 1].flatMap(side => [0.17, 0.27, 0.37].flatMap((offset, tier) => [-0.31, 0.3].flatMap(z => [
          block(side * offset, z, 0.045, 0.34, 0.05 + tier * 0.025, GREEN),
        ]))),
        block(0, 0.05, 0.1, 0.18, 0.09, WOOD),
        ...[-0.8, -0.4].flatMap(z => workstation(-1.55, z, 1)), ...workstation(-1.55, 0.4, 1),
        ...[-0.75, -0.4, 0.35, 0.6].flatMap(z => stack(1.56, z, 0.22, 0.07)), ...longTable(1.32, -0.35, 0.34, 'z', 2),
        ...longTable(-1.3, -1.33, 0.42, 'x', 3), ...longTable(-0.84, -1.33, 0.3, 'x', 2),
        ...longTable(0.05, -1.42, 0.6, 'x', 4), ...longTable(1.1, -1.33, 0.8, 'x', 6),
        ...[-0.82, 0.82].flatMap(x => [
          block(x, 0.35, 0.28, 0.4, 0.012, 0x5d8a4c, 0, false), block(x, -0.4, 0.1, 0.1, 0.22, STONE), block(x, 0.35, 0.06, 0.06, 0.16, 0x4c7a3c),
        ]),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('office', 'Broadcasting room', -O, CF, -M, FR),
        room('lobby', 'State gallery', -M, CF, M, FR),
        room('office', 'Clerks’ office', M, CF, O, FR),
        room('chamber', 'Public gallery', -M, -0.6, M, CF),
        room('lobby', 'Upper lobby', -M, CB, M, -0.6),
        room('office', 'West offices', -O, CB, -I, CF),
        room('library', 'Archive library', I, CB, O, CF),
        room('office', 'Whips’ office', -O, BK, -M, CB),
        room('briefing', 'Select committee', -M, BK, M, CB),
        room('office', 'Prime minister’s office', M, BK, O, CB),
      ],
      doors: [
        door(-M, 1.0), door(M, 1.0), door(0, CF, 0.25), door(0, -0.6, 0.25), door(-0.18, CB), door(-1.42, CF), door(1.42, CF),
        door(-1.42, CB), door(1.42, CB), door(-M, -1.32), door(M, -1.32),
      ],
      props: [
        block(-1.1, 1.02, 0.4, 0.16, 0.12, 0x2f3b45), ...workstation(1.1, 1.02, 1),
        ...benches(0, [-0.2, 0.05, 0.3, 0.55], 0.28, 0.16),
        ...[-0.8, -0.3, 0.3].flatMap(z => workstation(-1.55, z, 1)),
        ...[-0.7, -0.3, 0.3, 0.6].flatMap(z => stack(1.56, z, 0.22, 0.07)),
        ...workstation(-1.2, -1.35, 1), ...workstation(-0.8, -1.35, 1),
        ...longTable(0.05, -1.4, 0.6, 'x', 4),
        block(1.3, -1.42, 0.3, 0.12, 0.12, WOOD), item('chairDesk', 1.3, -1.54, 0.09, 0.09, 0.17), ...tableSet(0.85, -1.3),
      ],
    },
    {
      id: 'second',
      name: 'Speaker’s floor',
      rooms: [
        room('office', 'Speaker’s apartments', -M, -0.6, M, CF),
        room('lobby', 'Dome landing', -M, CB, M, -0.6),
      ],
      doors: [door(0, -0.6, 0.25)],
      props: [
        item('bedDouble', -0.28, 0.55, 0.26, 0.28, 0.1, Math.PI), item('loungeDesignSofa', 0.4, 0.2, 0.11, 0.34, 0.11, -Math.PI / 2),
        ...longTable(0, -0.15, 0.4, 'x', 3), item('pottedPlant', -0.42, -0.96, 0.08, 0.08, 0.16),
      ],
    },
  ],
};
