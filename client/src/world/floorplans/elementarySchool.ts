import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { SCHOOL_ACCENT, STONE, block, classroom, door, item, longTable, room, stack, tableSet, workstation } from './kit.js';

const W = -0.8512, E = 0.8512, N = -0.8512, S = 0.76;
/** The wing's yard face, the back of the playground and the library's far wall. */
const WF = -0.2, PB = -0.25, LB = 0.35;
const WALL = 0xe8d9c3;

// An L around the playground.
const wings: PlanWing[] = [
  { id: 'classrooms', x0: W, z0: N, x1: E, z1: PB, height: 0.95, style: 'shop', wall: WALL },
  { id: 'entrance-wing', x0: W, z0: PB, x1: WF, z1: S, height: 0.78, style: 'shop', wall: WALL, seedOffset: 0.15 },
];

export const ELEMENTARY_SCHOOL_PLAN: FloorPlan = {
  accent: SCHOOL_ACCENT,
  wings,
  details: [
    // Playground railings, a slide and a flagpole.
    { x: 0.35, z: 0.82, w: 1.0, d: 0.02, y: 0, h: 0.09, color: 0xd9534f },
    { x: 0.84, z: 0.285, w: 0.02, d: 1.07, y: 0, h: 0.09, color: 0xd9534f },
    { x: 0.55, z: 0.2, w: 0.1, d: 0.1, y: 0, h: 0.2, color: 0x3f8fd2 },
    { x: 0.55, z: 0.36, w: 0.07, d: 0.22, y: 0, h: 0.09, color: 0xf2c14e },
    { x: 0.2, z: 0.62, w: 0.015, d: 0.015, y: 0, h: 0.9, color: STONE, shape: 'drum' },
    { x: 0.27, z: 0.62, w: 0.13, d: 0.008, y: 0.75, h: 0.1, color: 0x2e7dd1 },
  ],
  annexes: [{ x0: WF, z0: PB, x1: E, z1: S }],
  keepClear: [],
  streetDoor: { x: -0.52, z: S, width: 0.17 },
  lift: { x: -0.325, z: 0.33 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Entrance hall', W, 0.35, WF, S),
        room('office', 'Principal’s office', W, PB, WF, 0.35),
        room('classroom', 'Classroom A', W, N, WF, PB),
        room('library', 'Library', WF, N, LB, PB),
        room('classroom', 'Classroom B', LB, N, E, PB),
        room('yard', 'Playground', WF, PB, E, S),
      ],
      doors: [
        door(-0.52, 0.35), door(-0.52, PB), door(WF, -0.55), door(LB, -0.55), door(0.07, PB), door(WF, 0.55),
      ],
      props: [
        item('pottedPlant', -0.8, 0.7, 0.07, 0.07, 0.15), item('loungeSofa', -0.8, 0.52, 0.09, 0.2, 0.1, Math.PI / 2),
        ...workstation(-0.77, 0.05, 1),
        ...classroom(-0.62, N, [-0.14, 0.14]), ...classroom(0.65, N, [-0.12, 0.12]),
        ...stack(-0.05, -0.8, 0.22, 0.06), ...stack(0.22, -0.8, 0.2, 0.06), ...tableSet(0.1, -0.5),
        block(0.55, 0.2, 0.1, 0.1, 0.12, 0x3f8fd2), block(0.55, 0.36, 0.07, 0.22, 0.05, 0xf2c14e),
        block(0.1, 0.45, 0.14, 0.14, 0.03, 0xd9b44a), block(0.72, -0.1, 0.16, 0.05, 0.06, 0x7b6049),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('classroom', 'Classroom C', W, 0.35, WF, S),
        room('lobby', 'Art room', W, PB, WF, 0.35),
        room('classroom', 'Classroom D', W, N, WF, PB),
        room('classroom', 'Classroom E', WF, N, LB, PB),
        room('dayroom', 'Staff room', LB, N, E, PB),
      ],
      doors: [door(-0.52, 0.35), door(-0.52, PB), door(WF, -0.55), door(LB, -0.55)],
      props: [
        block(-0.52, 0.72, 0.22, 0.01, 0.12, 0x2f5143, 0.09, false),
        ...[0.5, 0.62].flatMap(z => [-0.7, -0.36].flatMap(x => [block(x, z, 0.075, 0.035, 0.085, 0xc9a06b)])),
        ...longTable(-0.66, 0.02, 0.26, 'z', 2),
        ...classroom(-0.62, N, [-0.14, 0.14]), ...classroom(0.07, N, [-0.13, 0.13]),
        ...tableSet(0.62, -0.5), item('kitchenSink', 0.78, -0.81, 0.1, 0.075, 0.13), item('kitchenFridge', 0.65, -0.81, 0.08, 0.08, 0.24),
      ],
    },
  ],
};
