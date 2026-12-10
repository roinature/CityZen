import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { CULTURE_ACCENT, WOOD, block, door, exhibit, item, painting, room, workstation } from './kit.js';

const E = 0.85, N = -0.85, BK = -0.25, S = 0.76;
const WHITE = 0xf5f3ee, CHARCOAL = 0x5c6166;

// A tall white cube beside a sculpture court, in front of a long low gallery.
const wings: PlanWing[] = [
  { id: 'long-gallery', x0: -E, z0: N, x1: E, z1: BK, height: 0.72, style: 'shop', wall: CHARCOAL },
  { id: 'cube', x0: 0, z0: BK, x1: E, z1: S, height: 1.08, style: 'shop', wall: WHITE, seedOffset: 0.21 },
];

export const ART_GALLERY_PLAN: FloorPlan = {
  accent: CULTURE_ACCENT,
  wings,
  details: [
    // The court's low front wall and its sculptures.
    { x: -0.62, z: 0.75, w: 0.46, d: 0.025, y: 0, h: 0.1, color: CHARCOAL },
    { x: -0.58, z: 0.15, w: 0.14, d: 0.14, y: 0, h: 0.07, color: WHITE },
    { x: -0.58, z: 0.15, w: 0.08, d: 0.08, y: 0.07, h: 0.3, color: 0xd9534f },
    { x: -0.3, z: 0.52, w: 0.18, d: 0.18, y: 0, h: 0.24, color: 0xf2c14e, shape: 'cone' },
    { x: -0.7, z: 0.52, w: 0.1, d: 0.1, y: 0, h: 0.16, color: 0x2e7dd1, shape: 'drum' },
  ],
  annexes: [{ x0: -E, z0: BK, x1: 0, z1: S }],
  keepClear: [],
  streetDoor: { x: 0.34, z: S, width: 0.17 },
  lift: { x: 0.69, z: 0.74 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Foyer', 0, 0.3, E, S),
        room('gallery', 'Print room', 0, BK, E, 0.3),
        room('gallery', 'White gallery', -E, N, 0, BK),
        room('gallery', 'Long gallery', 0, N, E, BK),
        room('yard', 'Sculpture court', -E, BK, 0, S),
      ],
      doors: [door(0.34, 0.3, 0.2), door(0.34, BK, 0.18), door(0, -0.55), door(-0.42, BK, 0.2), door(0, 0.52), door(0, 0)],
      props: [
        block(0.76, 0.46, 0.1, 0.18, 0.12, WOOD), item('loungeSofa', 0.1, 0.68, 0.1, 0.14, 0.1, Math.PI / 2),
        ...painting(0.835, 0.02, 'z', 0x3f6f8f, 0.24), ...exhibit(0.6, 0.02, 0xdad4c6),
        ...[-0.62, -0.22].flatMap(x => painting(x, -0.835, 'x', 0x9c5b3c, 0.24)), ...exhibit(-0.62, -0.5, 0x2e7dd1, 0.14),
        ...[0.24, 0.62].flatMap(x => painting(x, -0.835, 'x', 0x597a4a, 0.24)), block(0.5, -0.55, 0.26, 0.08, 0.05, WOOD),
        block(-0.58, 0.15, 0.14, 0.14, 0.07, WHITE), block(-0.58, 0.15, 0.08, 0.08, 0.28, 0xd9534f, 0.07, false),
        block(-0.3, 0.52, 0.14, 0.14, 0.14, 0xf2c14e), block(-0.7, 0.52, 0.1, 0.1, 0.16, 0x2e7dd1),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('gallery', 'Photography', 0, 0.3, E, S),
        room('gallery', 'Installation', 0, BK, E, 0.3),
        room('office', 'Curator’s office', -E, N, 0, BK),
        room('gallery', 'Collection', 0, N, E, BK),
      ],
      doors: [door(0.34, 0.3, 0.2), door(0.34, BK, 0.18), door(0, -0.55)],
      props: [
        ...painting(0.835, 0.52, 'z', 0x2f3b45, 0.24), ...painting(0.015, 0.52, 'z', 0x77828a, 0.24),
        block(0.62, 0.02, 0.18, 0.18, 0.012, 0xd9662f, 0, false), block(0.62, 0.02, 0.05, 0.05, 0.22, 0x86466b),
        ...workstation(-0.6, -0.6, 1),
        ...exhibit(0.62, -0.62, 0xc9a227), ...painting(0.62, -0.835, 'x', 0x3f6f8f, 0.24),
      ],
    },
    {
      id: 'studio',
      name: 'Studio',
      rooms: [room('workshop', 'Artists’ studio', 0, BK, E, S)],
      doors: [],
      props: [
        ...[0.2, 0.55].flatMap(x => [block(x, 0, 0.012, 0.012, 0.2, WOOD), block(x, 0.012, 0.13, 0.012, 0.12, 0xf5f3ee, 0.1, false)]),
        block(0.74, 0.25, 0.14, 0.3, 0.11, WOOD),
      ],
    },
  ],
};
