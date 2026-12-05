import type { FloorPlan, PlanRect, PlanRoom, PlanWing } from './FloorPlan.js';
import { JAIL_ACCENT, STEEL, WOOD, block, cellRow, door, item, lockers, room, tableSet, workstation } from './kit.js';

const W = -0.7296, E = 0.7296, N = -1.2096, S = 1.2096;
/** Courtyard faces, the watchtower's faces, and the back and front of the yard. */
const YW = -0.3344, YE = 0.3344, TW = 0.3648, TE = 0.76, TN = -1.26, YN = -0.6048, YS = 0.6552;
/** Barred fronts of the west and north cells. */
const FRONT = -0.54, NORTH_FRONT = -0.8;
const CONCRETE = 0xb5bcc2;

const wings: PlanWing[] = [
  { id: 'north', x0: W, z0: N, x1: TW, z1: YN, height: 0.84, style: 'works', wall: CONCRETE },
  { id: 'south', x0: -0.5168, z0: YS, x1: 0.5168, z1: S, height: 0.66, style: 'works', wall: CONCRETE },
  { id: 'west', x0: W, z0: YN, x1: YW, z1: YS, height: 0.84, style: 'works', wall: CONCRETE },
  { id: 'east', x0: YE, z0: YN, x1: E, z1: YS, height: 0.84, style: 'works', wall: CONCRETE },
  { id: 'watchtower', x0: TW, z0: TN, x1: TE, z1: YN, height: 1.32, style: 'tower', wall: 0x9ea7ae },
];
const yard: PlanRect = { x0: YW, z0: YN, x1: YE, z1: YS };
const west = cellRow('Cell', W, FRONT, YN, YS, 4);
const upper = cellRow('Upper cell', W, FRONT, YN, YS, 4);

const northWidth = (TW - W) / 4;
const northCells: PlanRoom[] = [0, 1, 2, 3].map(i =>
  room('cell', `North cell ${i + 1}`, W + i * northWidth, N, i === 3 ? TW : W + (i + 1) * northWidth, NORTH_FRONT));

export const JAIL_PLAN: FloorPlan = {
  accent: JAIL_ACCENT,
  wings,
  annexes: [yard],
  keepClear: [],
  streetDoor: { x: -0.2, z: S, width: 0.17 },
  lift: { x: 0.6375, z: -0.6248 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Reception', -0.5168, YS, 0.06, S),
        room('interview', 'Visiting room', 0.06, YS, 0.5168, S),
        room('cellblock', 'Cell block', FRONT, YN, YW, YS),
        ...west.rooms,
        room('yard', 'Exercise yard', yard.x0, yard.z0, yard.x1, yard.z1),
        room('mess', 'Mess hall', W, N, TW, YN),
        room('tower', 'Guard tower', TW, TN, TE, YN),
        room('office', 'Guard room', YE, YN, E, 0.05),
        room('washroom', 'Laundry', YE, 0.05, E, YS),
      ],
      doors: [
        door(0.06, 0.93), door(-0.43, YS, 0.14), door(0.43, YS, 0.14), door(YW, 0),
        door(-0.44, YN, 0.14), door(0, YN, 0.2), door(TW, -0.9), door(YE, -0.3),
        door(0.53, 0.05), door(0.43, YN, 0.12), ...west.doors,
      ],
      props: [
        block(-0.42, 1.0, 0.1, 0.24, 0.13, WOOD),
        item('pottedPlant', 0.0, 1.15, 0.07, 0.07, 0.15),
        block(0.34, 0.93, 0.04, 0.36, 0.13, STEEL),
        item('chair', 0.27, 0.93, 0.07, 0.07, 0.15, Math.PI / 2), item('chair', 0.42, 0.93, 0.07, 0.07, 0.15, -Math.PI / 2),
        ...west.bunks,
        block(0.16, 0.3, 0.1, 0.24, 0.07, WOOD), block(0.16, -0.3, 0.1, 0.1, 0.05, 0x44494d),
        ...tableSet(-0.45, -0.95), ...tableSet(-0.02, -0.95),
        item('kitchenStove', 0.25, -1.15, 0.11, 0.08, 0.13), item('kitchenSink', 0.13, -1.15, 0.11, 0.08, 0.13),
        ...workstation(0.64, -0.2, -1), ...lockers(-0.56, [0.62, 0.68], [STEEL, 0x687379]),
        block(0.66, 0.25, 0.11, 0.11, 0.12, 0xdfe4e6), block(0.66, 0.4, 0.11, 0.11, 0.12, 0xdfe4e6),
      ],
    },
    {
      id: 'first',
      name: 'Upper tier',
      rooms: [
        room('cellblock', 'Upper cell block', FRONT, YN, YW, YS),
        ...upper.rooms,
        room('cellblock', 'North gallery', W, NORTH_FRONT, TW, YN),
        ...northCells,
        room('tower', 'Tower landing', TW, TN, TE, YN),
        room('office', 'Guard gallery', YE, YN, E, YS),
      ],
      doors: [
        door(-0.44, YN, 0.14), door(TW, -0.7, 0.13), door(0.43, YN, 0.12), ...upper.doors,
        ...northCells.map(cell => door((cell.x0 + cell.x1) / 2, NORTH_FRONT, 0.13)),
      ],
      props: [
        ...upper.bunks,
        ...northCells.map(cell => item('bedSingle', cell.x0 + 0.065, N + 0.12, 0.09, 0.18, 0.08, 0)),
        ...workstation(0.64, -0.15, -1), ...tableSet(0.53, 0.3),
      ],
    },
    {
      id: 'lookout',
      name: 'Watchtower lookout',
      rooms: [room('tower', 'Lookout', TW, TN, TE, YN)],
      doors: [],
      props: [...workstation(0.43, -1.05, 1)],
    },
  ],
};
