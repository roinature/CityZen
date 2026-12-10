import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { COPPER, CULTURE_ACCENT, STONE, WOOD, block, colonnade, door, exhibit, item, painting, room, stack } from './kit.js';

const E = 1.3, M = 0.4, N = -0.85, BK = -0.65, F = 0.45, S = 0.7;
const WALL = 0xece3d0;
const BONE = 0xe7dcc0;

// A tall central hall with an enfilade of galleries in each side wing.
const wings: PlanWing[] = [
  { id: 'great-hall', x0: -M, z0: N, x1: M, z1: S, height: 1.15, style: 'shop', wall: WALL, bareRoof: true },
  { id: 'west-galleries', x0: -E, z0: BK, x1: -M, z1: F, height: 0.8, style: 'tower', wall: WALL, seedOffset: 0.14 },
  { id: 'east-galleries', x0: M, z0: BK, x1: E, z1: F, height: 0.8, style: 'tower', wall: WALL, seedOffset: 0.28 },
];

export const MUSEUM_PLAN: FloorPlan = {
  accent: CULTURE_ACCENT,
  wings,
  details: [
    ...colonnade(0.82, [-0.36, -0.22, 0.22, 0.36], 0.82),
    { x: 0, z: 0.8, w: 0.84, d: 0.16, y: 0.82, h: 0.09, color: STONE },
    { x: 0, z: 0.8, w: 0.6, d: 0.14, y: 0.91, h: 0.07, color: STONE },
    { x: 0, z: 0.8, w: 0.32, d: 0.14, y: 0.98, h: 0.07, color: STONE },
    // Dome; the hall's wall tops out at 1.5.
    { x: 0, z: -0.1, w: 0.66, d: 0.66, y: 1.53, h: 0.14, color: STONE, shape: 'drum' },
    { x: 0, z: -0.1, w: 0.62, d: 0.62, y: 1.67, h: 0.3, color: COPPER, shape: 'cone' },
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: 0, z: S, width: 0.2 },
  lift: { x: 0.275, z: 0.23 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Entrance hall', -M, 0.25, M, S),
        room('gallery', 'Great hall', -M, N, M, 0.25),
        room('gallery', 'Antiquities', -E, -0.1, -M, F),
        room('gallery', 'Egyptian room', -E, BK, -M, -0.1),
        room('gallery', 'Natural history', M, BK, E, -0.1),
        room('lobby', 'Museum shop', M, -0.1, E, F),
      ],
      doors: [
        door(0, 0.25, 0.3), door(-M, 0.35), door(-M, 0.07), door(-0.85, -0.1), door(-M, -0.4),
        door(M, -0.4), door(0.85, -0.1), door(M, 0.07), door(M, 0.35),
      ],
      props: [
        block(-0.3, 0.6, 0.12, 0.08, 0.12, WOOD), item('pottedPlant', 0.32, 0.62, 0.08, 0.08, 0.16),
        // A long-necked skeleton on its plinth.
        block(0, -0.34, 0.2, 0.56, 0.05, STONE),
        block(0, -0.34, 0.035, 0.34, 0.035, BONE, 0.17, false),
        ...[-0.46, -0.24].flatMap(z => [-0.05, 0.05].map(x => block(x, z, 0.022, 0.022, 0.13, BONE, 0.05, false))),
        ...[-0.42, -0.37, -0.32, -0.27].map(z => block(0, z, 0.13, 0.012, 0.08, BONE, 0.11, false)),
        block(0, -0.15, 0.028, 0.028, 0.11, BONE, 0.17, false), block(0, -0.11, 0.05, 0.09, 0.045, BONE, 0.27, false),
        block(0, -0.56, 0.02, 0.11, 0.02, BONE, 0.17, false),
        ...exhibit(-1.14, 0.3, 0xb5651d), ...exhibit(-0.86, 0.3, 0x4f7a8c), ...exhibit(-1.14, 0.07, 0xc9a227),
        block(-1.0, -0.38, 0.38, 0.13, 0.08, 0xc9a227), block(-1.15, -0.38, 0.08, 0.09, 0.05, 0x2d5d8a, 0.08, false),
        ...exhibit(-1.18, -0.57, 0xc9a227, 0.16), ...exhibit(-0.55, -0.57, 0xc9a227, 0.16),
        ...exhibit(0.72, -0.45, 0x7a5b3a, 0.12), ...exhibit(1.08, -0.45, 0x8c8c84), ...exhibit(1.08, -0.22, 0x5d8a4c),
        block(1.18, 0.18, 0.09, 0.3, 0.12, WOOD), ...stack(0.8, 0.41, 0.3, 0.05),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('lobby', 'Upper hall', -M, 0.25, M, S),
        room('gallery', 'Picture gallery', -M, N, M, 0.25),
        room('gallery', 'Sculpture gallery', -E, BK, -M, F),
        room('gallery', 'Modern wing', M, BK, E, F),
      ],
      doors: [door(0, 0.25, 0.3), door(-M, 0.07), door(-M, 0.35), door(M, 0.07), door(M, 0.35)],
      props: [
        ...[-0.2, 0.2].flatMap(x => painting(x, -0.835, 'x', x < 0 ? 0x3f6f8f : 0x9c5b3c)),
        ...[-0.6, -0.35].flatMap(z => [...painting(-0.385, z, 'z', 0x597a4a), ...painting(0.385, z, 'z', 0x86466b)]),
        block(0, -0.4, 0.22, 0.08, 0.05, WOOD),
        ...[-1.1, -0.72].flatMap(x => [...exhibit(x, -0.4, 0xdad4c6, 0.18), ...exhibit(x, 0.2, 0xdad4c6, 0.13)]),
        ...[0.65, 1.05].flatMap(x => painting(x, -0.635, 'x', 0xd9662f, 0.24)),
        block(0.85, -0.2, 0.14, 0.14, 0.14, 0x2e7dd1), block(0.85, -0.2, 0.07, 0.07, 0.12, 0xf2c14e, 0.14, false),
        block(1.12, 0.22, 0.07, 0.07, 0.24, 0xd9534f),
      ],
    },
  ],
};
