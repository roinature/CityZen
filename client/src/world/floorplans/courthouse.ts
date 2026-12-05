import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { CIVIC_ACCENT, SLATE, STEEL, STONE, WOOD, benches, block, colonnade, door, item, longTable, room, stack, workstation } from './kit.js';

const E = 0.8512, N = -0.8512;
/** Courtroom faces, its front and back, the wing ends, and the portico block. */
const C = 0.45, F = 0.35, B = -0.55, WB = -0.5, WF = 0.2, P = 0.55, S = 0.65;
const WALL = 0xece7dc;

// A cross: the tall courtroom block, low side wings, and a portico hall in front.
const wings: PlanWing[] = [
  { id: 'courtroom-block', x0: -C, z0: N, x1: C, z1: F, height: 1.2, style: 'tower', wall: WALL, bareRoof: true },
  { id: 'portico-hall', x0: -P, z0: F, x1: P, z1: S, height: 0.64, style: 'shop', wall: 0xf4f0e6, bareRoof: true },
  { id: 'west-wing', x0: -E, z0: WB, x1: -C, z1: WF, height: 0.76, style: 'tower', wall: WALL, seedOffset: 0.14 },
  { id: 'east-wing', x0: C, z0: WB, x1: E, z1: WF, height: 0.76, style: 'tower', wall: WALL, seedOffset: 0.28 },
];

export const COURTHOUSE_PLAN: FloorPlan = {
  accent: CIVIC_ACCENT,
  wings,
  details: [
    // Portico columns, entablature and a stepped pediment.
    ...colonnade(0.72, [-0.5, -0.34, -0.18, 0.18, 0.34, 0.5], 0.76),
    { x: 0, z: 0.69, w: 1.12, d: 0.14, y: 0.76, h: 0.09, color: STONE },
    { x: 0, z: 0.69, w: 0.84, d: 0.12, y: 0.85, h: 0.07, color: STONE },
    { x: 0, z: 0.69, w: 0.54, d: 0.12, y: 0.92, h: 0.07, color: STONE },
    { x: 0, z: 0.69, w: 0.24, d: 0.12, y: 0.99, h: 0.07, color: STONE },
    // Flat dome over the courtroom; its wall tops out at 1.56.
    { x: 0, z: -0.25, w: 0.66, d: 0.66, y: 1.6, h: 0.1, color: STONE, shape: 'drum' },
    { x: 0, z: -0.25, w: 0.6, d: 0.6, y: 1.7, h: 0.22, color: SLATE, shape: 'cone' },
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: 0, z: S, width: 0.17 },
  lift: { x: 0.28, z: -0.57 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Public hall', -P, F, P, S),
        room('courtroom', 'Courtroom 1', -C, B, C, F),
        room('office', 'Judge’s chambers', -C, N, C, B),
        room('office', 'Clerk of court', -E, WB, -C, WF),
        room('briefing', 'Jury room', C, WB, E, WF),
      ],
      doors: [door(0, F, 0.2), door(-C, -0.15), door(C, -0.15), door(-0.3, B, 0.15)],
      props: [
        ...[-0.4, 0.4].map(x => block(x, 0.57, 0.2, 0.05, 0.05, WOOD)),
        // Bench, witness box, counsel tables, jury box and the public seats.
        block(0, -0.47, 0.34, 0.08, 0.16, WOOD), item('chair', 0.0, -0.535, 0.07, 0.03, 0.2),
        block(0.3, -0.36, 0.09, 0.09, 0.1, 0x6b4730),
        block(-0.2, -0.19, 0.17, 0.06, 0.09, WOOD), block(0.2, -0.19, 0.17, 0.06, 0.09, WOOD),
        ...benches(0, [0.04, 0.15, 0.26], 0.26, 0.16),
        ...workstation(-0.76, -0.3, 1), ...stack(-0.65, 0.14, 0.3, 0.06),
        ...longTable(0.69, -0.15, 0.34, 'z', 3),
        block(0.04, -0.8, 0.2, 0.07, 0.12, WOOD), item('chairDesk', 0.04, -0.72, 0.07, 0.07, 0.15, Math.PI),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('courtroom', 'Courtroom 2', -C, B, C, F),
        room('library', 'Law library', -C, N, C, B),
        room('evidence', 'Court records', -E, WB, -C, WF),
        room('interview', 'Consultation room', C, WB, E, WF),
      ],
      doors: [door(-C, -0.15), door(C, -0.15), door(-0.3, B, 0.15)],
      props: [
        block(0, -0.47, 0.34, 0.08, 0.16, WOOD), block(0.3, -0.36, 0.09, 0.09, 0.1, 0x6b4730),
        block(-0.2, -0.19, 0.17, 0.06, 0.09, WOOD), block(0.2, -0.19, 0.17, 0.06, 0.09, WOOD),
        ...benches(0, [0.04, 0.15, 0.26], 0.26, 0.16),
        ...stack(-0.3, -0.81, 0.24, 0.06),
        ...[-0.38, -0.12, 0.12].flatMap(z => [block(-0.79, z, 0.08, 0.16, 0.2, STEEL)]),
        ...longTable(0.69, -0.15, 0.22, 'z', 2),
      ],
    },
  ],
};
