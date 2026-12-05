import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { BLUE_LOCKERS, POLICE_ACCENT, WOOD, block, door, item, lockers, room, tableSet } from './kit.js';

/** Main block faces, drill hall faces, and the front of the main block. */
const L = -0.6992, R = 0.2432, GR = 0.7296, N = -0.6688, F = 0.3952;
/** Corridor faces and the line between front and back rooms. */
const CW = -0.31, CE = -0.09, MID = -0.13;

const wings: PlanWing[] = [
  { id: 'precinct', x0: L, z0: N, x1: R, z1: F, height: 1.08, style: 'tower' },
  { id: 'garage', x0: R, z0: -0.4864, x1: GR, z1: 0.4864, height: 0.52, style: 'shop', seedOffset: 0.19 },
  { id: 'entry', x0: -0.5472, z0: F, x1: 0.1216, z1: 0.6992, height: 0.46, style: 'shop' },
];

/** Rows of chairs facing a board on the room's -z wall. */
const classroom = (z: number) => [
  block(-0.505, z, 0.26, 0.012, 0.12, 0x2f5143, 0.09, false),
  block(-0.505, z + 0.07, 0.14, 0.07, 0.11, WOOD),
  ...[0.18, 0.3].flatMap(back => [-0.6, -0.45].map(x => item('chair', x, z + back, 0.07, 0.07, 0.15, Math.PI))),
];

export const POLICE_ACADEMY_PLAN: FloorPlan = {
  accent: POLICE_ACCENT,
  wings,
  annexes: [],
  keepClear: [],
  streetDoor: { x: -0.2128, z: 0.6992, width: 0.17 },
  lift: { x: 0.08, z: -0.15 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Entrance hall', -0.5472, F, 0.1216, 0.6992),
        room('corridor', 'Corridor', CW, N, CE, F),
        room('classroom', 'Classroom A', L, N, CW, MID),
        room('classroom', 'Classroom B', L, MID, CW, F),
        room('mess', 'Canteen', CE, N, R, MID),
        room('lobby', 'Trophy hall', CE, MID, R, F),
        room('gym', 'Drill hall', R, -0.4864, GR, 0.4864),
      ],
      doors: [
        door(-0.2, F), door(0.02, F, 0.13), door(CW, -0.4), door(CW, 0.13),
        door(CE, -0.4), door(CE, 0.13), door(R, 0.2), door(R, -0.3),
      ],
      props: [
        item('pottedPlant', -0.5, 0.65, 0.07, 0.07, 0.15),
        ...classroom(-0.65), ...classroom(-0.11),
        item('kitchenFridge', 0.19, -0.62, 0.08, 0.08, 0.24), item('kitchenSink', 0.08, -0.625, 0.11, 0.07, 0.13),
        ...tableSet(0.08, -0.47),
        item('bookcaseOpenLow', 0.2, 0.0, 0.06, 0.18, 0.17, -Math.PI / 2),
        block(0.49, 0.02, 0.28, 0.4, 0.012, 0x3f5f86, 0, false),
        block(0.67, -0.38, 0.08, 0.14, 0.2, 0x5c6870), block(0.4, -0.43, 0.18, 0.07, 0.07, 0x3b4248),
        block(0.66, 0.4, 0.09, 0.09, 0.22, 0x8d3b32),
      ],
    },
    {
      id: 'first',
      name: 'Cadet quarters',
      rooms: [
        room('corridor', 'Upper corridor', CW, N, CE, F),
        room('dorm', 'Cadet dorm A', L, N, CW, MID),
        room('dorm', 'Cadet dorm B', L, MID, CW, F),
        room('office', 'Study room', CE, N, R, MID),
        room('washroom', 'Washroom', CE, MID, R, F),
      ],
      doors: [door(CW, -0.4), door(CW, 0.13), door(CE, -0.4), door(CE, 0.13)],
      props: [
        ...[-0.59, -0.23, -0.04, 0.31].map(z => item('bedSingle', -0.605, z, 0.17, 0.11, 0.09, Math.PI / 2)),
        ...lockers(-0.62, [-0.45, -0.36], BLUE_LOCKERS),
        item('desk', 0.08, -0.62, 0.2, 0.08, 0.12), item('chairDesk', 0.08, -0.52, 0.08, 0.08, 0.16, Math.PI),
        item('shower', 0.17, 0.32, 0.12, 0.12, 0.26), item('toilet', 0.19, -0.05, 0.08, 0.08, 0.12, -Math.PI / 2),
        item('bathroomSink', 0.02, 0.35, 0.09, 0.07, 0.13, Math.PI),
      ],
    },
  ],
};
