import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { CULTURE_ACCENT, STONE, VELVET, WOOD, benches, block, door, item, lockers, room, tableSet, workstation } from './kit.js';

const E = 1.25, A = 0.95, D = 1.1, T = 0.6, L = 0.55;
const N = -0.86, P = -0.42, F = 0.34, S = 0.76;
const WALL = 0xe9ddd2, BRICK = 0xb5776a;

// A stepped T: foyer, then a narrower auditorium, then the tall fly tower.
const wings: PlanWing[] = [
  { id: 'fly-tower', x0: -T, z0: N, x1: T, z1: P, height: 1.45, style: 'works', wall: BRICK },
  { id: 'west-dressing', x0: -D, z0: N, x1: -T, z1: P, height: 0.6, style: 'shop', wall: BRICK, seedOffset: 0.1 },
  { id: 'east-dressing', x0: T, z0: N, x1: D, z1: P, height: 0.6, style: 'shop', wall: BRICK, seedOffset: 0.2 },
  { id: 'auditorium', x0: -A, z0: P, x1: A, z1: F, height: 1, style: 'works', wall: WALL },
  { id: 'foyer', x0: -E, z0: F, x1: E, z1: S, height: 0.62, style: 'shop', wall: WALL, seedOffset: 0.31 },
];

export const THEATER_PLAN: FloorPlan = {
  accent: CULTURE_ACCENT,
  wings,
  details: [
    // Marquee over the doors, with its lit sign.
    { x: 0, z: 0.83, w: 0.9, d: 0.14, y: 0.42, h: 0.07, color: VELVET },
    { x: 0, z: 0.9, w: 0.7, d: 0.02, y: 0.49, h: 0.12, color: 0xffd966 },
    ...[-0.42, 0.42].map(x => ({ x, z: 0.88, w: 0.03, d: 0.03, y: 0, h: 0.42, color: STONE, shape: 'drum' as const })),
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: 0, z: S, width: 0.22 },
  lift: { x: 0.77, z: 0.32 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Foyer', -L, F, L, S),
        room('office', 'Box office', -E, F, -L, S),
        room('mess', 'Theatre bar', L, F, E, S),
        room('auditorium', 'Auditorium', -A, P, A, F),
        room('stage', 'Stage', -T, N, T, P),
        room('dayroom', 'Dressing room', -D, N, -T, P),
        room('dayroom', 'Green room', T, N, D, P),
      ],
      doors: [door(-L, 0.55), door(L, 0.55), door(-0.4, F, 0.17), door(0.4, F, 0.17), door(0, P, 0.7), door(-T, -0.64), door(T, -0.64)],
      props: [
        ...[-0.2, 0.2].map(x => block(x, F + 0.02, 0.1, 0.008, 0.14, VELVET, 0.07, false)),
        ...workstation(-1.05, 0.55, 1),
        block(1.16, 0.55, 0.08, 0.28, 0.13, WOOD), ...tableSet(0.84, 0.64),
        ...benches(0, [-0.22, -0.09, 0.04, 0.17], 0.3, 0.14, VELVET),
        ...[-0.55, 0.55].map(x => block(x, -0.82, 0.07, 0.07, 0.3, VELVET)),
        block(0, -0.78, 0.2, 0.08, 0.09, WOOD), item('chair', -0.2, -0.65, 0.07, 0.07, 0.15),
        ...[-1.0, -0.8].map(x => block(x, -0.82, 0.12, 0.06, 0.11, 0xdfd3c0)),
        ...lockers(-0.475, [-1.02, -0.92]),
        item('loungeSofa', 0.86, -0.81, 0.24, 0.09, 0.1),
      ],
    },
    {
      id: 'first',
      name: 'Balcony floor',
      rooms: [
        room('lobby', 'Upper foyer', -L, F, L, S),
        room('office', 'Director’s office', -E, F, -L, S),
        room('briefing', 'Rehearsal room', L, F, E, S),
        room('auditorium', 'Balcony', -A, P, A, F),
        room('tower', 'Fly floor', -T, N, T, P),
        room('workshop', 'Wardrobe', -D, N, -T, P),
        room('workshop', 'Scenery store', T, N, D, P),
      ],
      doors: [door(-L, 0.55), door(L, 0.55), door(-0.4, F, 0.17), door(0.4, F, 0.17), door(0, P, 0.3), door(-T, -0.64), door(T, -0.64)],
      props: [
        item('loungeDesignSofa', -0.34, 0.69, 0.28, 0.1, 0.11, Math.PI),
        ...workstation(-1.0, 0.55, 1),
        ...benches(0, [-0.18, -0.03, 0.12], 0.3, 0.14, VELVET),
        ...[-0.35, 0.35].map(x => block(x, -0.8, 0.12, 0.07, 0.07, WOOD)),
        ...[-1.0, -0.8].map(x => block(x, -0.82, 0.12, 0.06, 0.2, 0x86466b)),
        block(0.9, -0.81, 0.26, 0.07, 0.22, WOOD),
      ],
    },
  ],
};
