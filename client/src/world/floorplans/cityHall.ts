import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { CIVIC_ACCENT, COPPER, SLATE, STONE, WOOD, benches, block, colonnade, door, item, longTable, room, stack, tableSet, workstation } from './kit.js';

const W = -1.26, E = 1.26, N = -1.2096, S = 0.9072;
/** Clock tower faces, stem faces, and the back of the front hall. */
const T = 0.28, C = 0.55, B = 0.15;
const WALL = 0xece7dc, CREAM = 0xf4f0e6;

// A T: a broad front hall under a central clock tower, with the council chamber behind.
const wings: PlanWing[] = [
  { id: 'clock-tower', x0: -T, z0: B, x1: T, z1: S, height: 1.7, style: 'shop', wall: CREAM, bareRoof: true },
  { id: 'west-hall', x0: W, z0: B, x1: -T, z1: S, height: 0.8, style: 'tower', wall: WALL, seedOffset: 0.14 },
  { id: 'east-hall', x0: T, z0: B, x1: E, z1: S, height: 0.8, style: 'tower', wall: WALL, seedOffset: 0.28 },
  { id: 'council-wing', x0: -C, z0: N, x1: C, z1: B, height: 0.92, style: 'shop', wall: WALL, seedOffset: 0.07 },
];

export const CITY_HALL_PLAN: FloorPlan = {
  accent: CIVIC_ACCENT,
  wings,
  details: [
    // Clock face and hands, then a copper spire; the tower wall tops out at 2.55.
    { x: 0, z: 0.915, w: 0.3, d: 0.012, y: 2.05, h: 0.3, color: 0xffffff },
    { x: 0, z: 0.924, w: 0.022, d: 0.008, y: 2.19, h: 0.12, color: SLATE },
    { x: 0.04, z: 0.924, w: 0.09, d: 0.008, y: 2.19, h: 0.022, color: SLATE },
    { x: 0, z: 0.53, w: 0.62, d: 0.8, y: 2.57, h: 0.06, color: STONE },
    { x: 0, z: 0.53, w: 0.44, d: 0.44, y: 2.63, h: 0.6, color: COPPER, shape: 'cone' },
    ...colonnade(0.99, [-1.18, -0.92, -0.66, -0.4, 0.4, 0.66, 0.92, 1.18], 0.52),
    { x: -0.79, z: 0.97, w: 0.9, d: 0.13, y: 0.52, h: 0.07, color: STONE },
    { x: 0.79, z: 0.97, w: 0.9, d: 0.13, y: 0.52, h: 0.07, color: STONE },
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: -0.14, z: S, width: 0.15 },
  lift: { x: 0.12, z: 0.8872 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Atrium', -T, B, T, S),
        room('office', 'Public services', W, B, -T, S),
        room('office', 'Registry', T, B, E, S),
        room('lobby', 'Council foyer', -C, -0.3, C, B),
        room('chamber', 'Council chamber', -C, N, C, -0.3),
      ],
      doors: [door(-T, 0.55), door(T, 0.55), door(0, B, 0.2), door(0, -0.3, 0.2), door(-0.42, B, 0.14)],
      props: [
        ...[-0.95, -0.65].flatMap(x => [block(x, 0.45, 0.2, 0.06, 0.13, WOOD), item('chairDesk', x, 0.34, 0.07, 0.07, 0.14)]),
        ...benches(-0.8, [0.72], 0.24, 0.1),
        item('pottedPlant', -1.18, 0.82, 0.08, 0.08, 0.16), item('pottedPlant', 1.18, 0.82, 0.08, 0.08, 0.16),
        ...[0.55, 0.85, 1.15].flatMap(x => stack(x, 0.21, 0.2, 0.06)), ...workstation(0.9, 0.6, -1),
        item('loungeSofa', 0.5, -0.12, 0.09, 0.2, 0.1, -Math.PI / 2),
        block(0, -1.13, 0.46, 0.09, 0.13, WOOD), item('chair', 0, -1.18, 0.07, 0.06, 0.18),
        ...[-0.36, 0.36].flatMap(x => [-0.9, -0.74, -0.58].flatMap(z => [
          block(x, z, 0.2, 0.045, 0.08, WOOD), item('chair', x, z + 0.06, 0.06, 0.06, 0.12, Math.PI),
        ])),
        ...[-0.3, 0.3].map(x => block(x, -1.2, 0.09, 0.008, 0.17, 0xb23a38, 0.1, false)),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('lobby', 'Tower landing', -T, B, T, S),
        room('office', 'Mayor’s office', W, B, -T, S),
        room('office', 'Planning department', T, B, E, S),
        room('lobby', 'Gallery', -C, -0.3, C, B),
        room('briefing', 'Committee room', -C, N, C, -0.3),
      ],
      doors: [door(-T, 0.55), door(T, 0.55), door(0, B, 0.2), door(0, -0.3, 0.2)],
      props: [
        block(-0.95, 0.5, 0.26, 0.13, 0.12, WOOD), item('chairDesk', -0.95, 0.36, 0.09, 0.09, 0.17),
        ...tableSet(-0.55, 0.74), ...stack(-1.18, 0.5, 0.07, 0.3),
        ...workstation(0.6, 0.35, 1), ...workstation(1.05, 0.35, 1), block(0.8, 0.7, 0.34, 0.2, 0.09, 0x2f3b45),
        item('pottedPlant', -0.48, -0.22, 0.07, 0.07, 0.15),
        ...longTable(0, -0.77, 0.6, 'x', 5),
      ],
    },
    {
      id: 'second',
      name: 'Archive',
      rooms: [room('evidence', 'Archive', -T, B, T, S)],
      doors: [],
      props: [...stack(-0.2, 0.4, 0.07, 0.3), ...stack(0.2, 0.4, 0.07, 0.3), item('desk', 0, 0.23, 0.18, 0.08, 0.12)],
    },
    {
      id: 'clock',
      name: 'Clock room',
      rooms: [room('tower', 'Clock room', -T, B, T, S)],
      doors: [],
      props: [block(0, 0.35, 0.24, 0.18, 0.12, 0xb08d3f), block(0, 0.35, 0.12, 0.12, 0.08, SLATE, 0.12, false)],
    },
  ],
};
