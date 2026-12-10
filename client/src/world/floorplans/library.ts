import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { CULTURE_ACCENT, STONE, WOOD, block, colonnade, door, item, longTable, room, stack } from './kit.js';

// A single reading hall behind a small columned portico.
const wings: PlanWing[] = [
  { id: 'reading-hall', x0: -0.34, z0: -0.36, x1: 0.34, z1: 0.14, height: 1, style: 'shop', wall: 0xeadbc5 },
  { id: 'portico', x0: -0.22, z0: 0.14, x1: 0.22, z1: 0.34, height: 0.56, style: 'shop', wall: 0xf2e8d8, seedOffset: 0.2 },
];

export const LIBRARY_PLAN: FloorPlan = {
  accent: CULTURE_ACCENT,
  wings,
  details: [
    ...colonnade(0.39, [-0.18, -0.1, 0.1, 0.18], 0.6, 0.03),
    { x: 0, z: 0.375, w: 0.46, d: 0.08, y: 0.6, h: 0.05, color: STONE },
    { x: 0, z: 0.375, w: 0.26, d: 0.07, y: 0.65, h: 0.05, color: STONE },
  ],
  annexes: [],
  keepClear: [],
  streetDoor: { x: 0, z: 0.34, width: 0.14 },
  lift: { x: 0.2, z: 0.12 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [room('lobby', 'Lobby', -0.22, 0.14, 0.22, 0.34), room('library', 'Reading hall', -0.34, -0.36, 0.34, 0.14)],
      doors: [door(0, 0.14)],
      props: [
        item('pottedPlant', -0.17, 0.29, 0.06, 0.06, 0.13),
        ...stack(-0.18, -0.325, 0.22, 0.06), ...stack(0.14, -0.325, 0.22, 0.06),
        block(-0.18, -0.1, 0.12, 0.16, 0.1, WOOD), item('chair', -0.065, -0.1, 0.06, 0.06, 0.13, -Math.PI / 2),
        block(0.29, -0.15, 0.09, 0.18, 0.12, WOOD),
      ],
    },
    {
      id: 'first',
      name: 'Study floor',
      rooms: [room('library', 'Study room', -0.34, -0.36, 0.34, 0.14)],
      doors: [],
      props: [...stack(-0.31, -0.2, 0.05, 0.24), ...stack(0.31, -0.2, 0.05, 0.24), ...longTable(0, -0.21, 0.22, 'x', 2)],
    },
  ],
};
