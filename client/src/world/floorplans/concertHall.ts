import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { COPPER, CULTURE_ACCENT, STONE, VELVET, WOOD, benches, block, colonnade, door, item, longTable, room, stack, tableSet, workstation } from './kit.js';

const E = 1.75, W = 1.65, M = 0.85;
const N = -1.25, BK = -0.85, P = -0.7, F = 0.5, S = 1.15;
const WALL = 0xe8e2da, WING = 0xd9d0c6;
const BRASS = 0xb08d3f, BLACK = 0x23262b;

// A tall hall with low side wings, wrapped at the front by a broad foyer.
const wings: PlanWing[] = [
  { id: 'hall', x0: -M, z0: N, x1: M, z1: F, height: 1.15, style: 'works', wall: WALL, bareRoof: true },
  { id: 'west-wing', x0: -W, z0: BK, x1: -M, z1: F, height: 0.65, style: 'shop', wall: WING, seedOffset: 0.14 },
  { id: 'east-wing', x0: M, z0: BK, x1: W, z1: F, height: 0.65, style: 'shop', wall: WING, seedOffset: 0.28 },
  { id: 'foyer', x0: -E, z0: F, x1: E, z1: S, height: 0.55, style: 'shop', wall: WALL, seedOffset: 0.07 },
];

export const CONCERT_HALL_PLAN: FloorPlan = {
  accent: CULTURE_ACCENT,
  wings,
  details: [
    // Stepped copper shells over the hall, whose wall tops out at 1.73.
    { x: 0, z: -0.38, w: 1.6, d: 1.55, y: 1.76, h: 0.14, color: COPPER },
    { x: 0, z: -0.55, w: 1.22, d: 1.15, y: 1.9, h: 0.17, color: COPPER },
    { x: 0, z: -0.72, w: 0.84, d: 0.75, y: 2.07, h: 0.2, color: COPPER },
    ...colonnade(1.3, [-1.6, -1.08, -0.56, 0.56, 1.08, 1.6], 0.86, 0.045),
    { x: 0, z: 1.26, w: 3.4, d: 0.2, y: 0.86, h: 0.06, color: STONE },
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: 0, z: S, width: 0.24 },
  lift: { x: 0.7, z: 0.48 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Grand foyer', -M, F, M, S),
        room('mess', 'Interval bar', -E, F, -M, S),
        room('lobby', 'Ticket hall', M, F, E, S),
        room('auditorium', 'Concert hall', -M, P, M, F),
        room('stage', 'Orchestra stage', -M, N, M, P),
        room('workshop', 'Instrument store', -W, BK, -M, -0.15),
        room('dayroom', 'Green room', -W, -0.15, -M, F),
        room('briefing', 'Rehearsal room', M, BK, W, F),
      ],
      doors: [
        door(-M, 0.82, 0.2), door(M, 0.82, 0.2), door(-0.45, F, 0.2), door(0.45, F, 0.2), door(0, P, 0.9),
        door(-M, -0.775, 0.13), door(M, -0.775, 0.13), door(-M, 0.2), door(M, 0.2), door(-1.25, -0.15),
        door(-1.25, F), door(1.25, F),
      ],
      props: [
        item('pottedPlant', -0.76, 1.06, 0.09, 0.09, 0.18), item('pottedPlant', 0.76, 1.06, 0.09, 0.09, 0.18),
        block(0, 0.7, 0.14, 0.14, 0.06, STONE), block(0, 0.7, 0.06, 0.06, 0.2, BRASS, 0.06, false),
        block(-1.65, 0.82, 0.09, 0.34, 0.13, WOOD), ...tableSet(-1.3, 0.72), ...tableSet(-1.3, 0.98),
        ...workstation(1.5, 0.82, -1),
        ...benches(0, [-0.45, -0.3, -0.15, 0, 0.15, 0.3], 0.4, 0.16, VELVET),
        // Piano, conductor's podium and the orchestra's chairs.
        block(-0.58, -1.08, 0.22, 0.18, 0.1, BLACK), block(0, -0.82, 0.1, 0.08, 0.04, WOOD),
        ...[-0.3, -0.15, 0.15, 0.3].flatMap(x => [item('chair', x, -1.04, 0.06, 0.06, 0.13), block(x, -0.95, 0.04, 0.012, 0.13, BRASS)]),
        block(0.6, -1.12, 0.12, 0.12, 0.12, 0x9c5b3c),
        ...[-1.52, -1.3, -1.08].map(x => block(x, -0.8, 0.14, 0.08, 0.2, 0x4a3527)),
        item('loungeSofa', -1.59, 0.2, 0.1, 0.3, 0.1, Math.PI / 2), ...tableSet(-1.2, 0.3),
        ...[-0.55, -0.3, -0.05].flatMap(z => [item('chair', 1.4, z, 0.07, 0.07, 0.15, -Math.PI / 2), block(1.24, z, 0.012, 0.05, 0.13, BRASS)]),
        block(1.52, -0.72, 0.16, 0.2, 0.1, BLACK),
      ],
    },
    {
      id: 'first',
      name: 'Balcony floor',
      rooms: [
        room('lobby', 'Upper foyer', -M, F, M, S),
        room('office', 'Hall offices', -E, F, -M, S),
        room('mess', 'Members’ lounge', M, F, E, S),
        room('auditorium', 'Balcony', -M, P, M, F),
        room('tower', 'Organ loft', -M, N, M, P),
        room('briefing', 'Practice rooms', -W, BK, -M, F),
        room('control', 'Recording studio', M, BK, W, F),
      ],
      doors: [door(-M, 0.82, 0.2), door(M, 0.82, 0.2), door(-0.45, F, 0.2), door(0.45, F, 0.2), door(0, P, 0.3), door(-M, 0.2), door(M, 0.2)],
      props: [
        item('loungeDesignSofa', 0, 1.07, 0.36, 0.11, 0.11, Math.PI),
        ...workstation(-1.5, 0.82, 1), ...workstation(-1.15, 0.82, 1), ...tableSet(1.35, 0.82),
        ...benches(0, [-0.35, -0.15, 0.05, 0.25], 0.4, 0.16, VELVET),
        ...Array.from({ length: 9 }, (_, i) => block((i - 4) * 0.09, -1.21, 0.045, 0.045, 0.32 - Math.abs(i - 4) * 0.035, BRASS)),
        block(0, -1.08, 0.24, 0.08, 0.11, WOOD),
        ...[-0.6, -0.2, 0.2].map(z => block(-1.55, z, 0.1, 0.16, 0.12, BLACK)),
        ...longTable(1.4, -0.35, 0.4, 'z', 3), ...stack(1.25, -0.82, 0.3, 0.05),
      ],
    },
  ],
};
