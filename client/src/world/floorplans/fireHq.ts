import type { FloorPlan, PlanRect, PlanWing } from './FloorPlan.js';
import { CHROME, FIRE_ACCENT, WOOD, block, door, fireEngine, item, lockers, room, tableSet, workstation } from './kit.js';

const HOSE = 0xd9b44a, RED = 0xb7322c;
// Shared wall lines, from the street-facing +z side back.
const W = -1.2096, E = 1.2096, N = -1.2096, S = 0.9072;
/** West and east faces of the bay, the tower's west face, the back of the bay and of the tower. */
const BW = -0.4536, BE = 0.4536, TW = 0.5544, BN = -0.1512, TS = -0.4032;

const wings: PlanWing[] = [
  { id: 'house', x0: W, z0: N, x1: TW, z1: BN, height: 1.02, style: 'tower' },
  { id: 'drill-tower', x0: TW, z0: N, x1: E, z1: TS, height: 1.54, style: 'tower', seedOffset: 0.21 },
  { id: 'west-wing', x0: W, z0: BN, x1: BW, z1: S, height: 0.64, style: 'shop' },
  { id: 'east-wing', x0: BE, z0: TS, x1: E, z1: S, height: 0.64, style: 'shop', seedOffset: 0.14 },
];
const bay: PlanRect = { x0: BW, z0: BN, x1: BE, z1: S };

export const FIRE_HQ_PLAN: FloorPlan = {
  accent: FIRE_ACCENT,
  wings,
  annexes: [bay],
  keepClear: [{ x0: -0.28, z0: -0.1, x1: 0.28, z1: 1.5 }],
  streetDoor: { x: -0.8316, z: S, width: 0.17 },
  lift: { x: 0.98, z: -0.4232 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Lobby', W, 0.4, BW, S),
        room('office', 'Watch office', W, BN, BW, 0.4),
        room('mess', 'Kitchen and mess', W, N, BW, BN),
        room('gear', 'Turnout gear', BW, N, TW, TS),
        room('dayroom', 'Ready room', BW, TS, BE, BN),
        room('tower', 'Hose tower', TW, N, E, TS),
        room('vehicle-bay', 'Apparatus bay', bay.x0, bay.z0, bay.x1, bay.z1),
        room('gym', 'Fitness room', BE, TS, E, 0.25),
        room('workshop', 'Workshop', BE, 0.25, E, S),
      ],
      doors: [
        door(-0.83, 0.4), door(-0.83, BN), door(BW, -0.8), door(BW, -0.28, 0.14),
        door(0, TS, 0.2), door(-0.1, BN, 0.2), door(BW, 0.65), door(BE, 0.05),
        door(0.83, 0.25), door(BE, 0.6), door(TW, -0.8), door(0.64, TS, 0.14),
      ],
      props: [
        item('loungeSofa', -1.15, 0.65, 0.1, 0.28, 0.11, Math.PI / 2),
        item('pottedPlant', -0.52, 0.84, 0.08, 0.08, 0.16),
        ...workstation(-1.13, 0.12, 1),
        item('bookcaseOpenLow', -0.5, 0.2, 0.07, 0.22, 0.17, -Math.PI / 2),
        item('kitchenFridge', -1.15, -1.16, 0.09, 0.09, 0.24),
        item('kitchenSink', -1.04, -1.165, 0.11, 0.08, 0.13),
        item('kitchenStove', -0.92, -1.165, 0.11, 0.08, 0.13),
        ...tableSet(-0.88, -0.62), ...tableSet(-0.88, -0.38),
        ...lockers(-1.165, [-0.34, -0.245, -0.15, 0.15, 0.245, 0.34, 0.435]),
        block(-0.05, -0.8, 0.4, 0.09, 0.07, WOOD),
        item('loungeSofa', 0.28, -0.28, 0.09, 0.18, 0.1, -Math.PI / 2),
        fireEngine(-0.2, 0.38), fireEngine(0.2, 0.38),
        block(1.12, -1.06, 0.1, 0.18, 0.22, HOSE), block(1.12, -0.82, 0.1, 0.18, 0.22, HOSE),
        block(1.08, -0.15, 0.2, 0.07, 0.07, 0x3b4248), block(1.08, 0.08, 0.2, 0.07, 0.07, 0x3b4248),
        block(1.14, 0.62, 0.11, 0.34, 0.12, WOOD), block(0.62, 0.84, 0.16, 0.09, 0.1, RED),
        block(1.13, 0.35, 0.1, 0.12, 0.2, CHROME),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('washroom', 'Washroom', W, N, BW, BN),
        room('dorm', 'Bunk room', W, BN, BW, S),
        room('dayroom', 'Day room', BW, N, TW, TS),
        room('office', 'Officers’ office', BW, TS, BE, BN),
        room('tower', 'Tower landing', TW, N, E, TS),
        room('dorm', 'East bunk room', BE, TS, E, S),
      ],
      doors: [door(-0.83, BN), door(BW, -0.8), door(0, TS, 0.2), door(TW, -0.8), door(0.64, TS, 0.14)],
      props: [
        item('shower', -1.13, -1.13, 0.13, 0.13, 0.27), item('shower', -0.98, -1.13, 0.13, 0.13, 0.27),
        item('toilet', -0.78, -1.16, 0.08, 0.09, 0.13), item('toilet', -0.62, -1.16, 0.08, 0.09, 0.13),
        item('bathroomSink', -1.15, -0.5, 0.08, 0.11, 0.13, Math.PI / 2),
        ...[0.02, 0.27, 0.52, 0.77].map(z => item('bedSingle', -1.11, z, 0.18, 0.14, 0.09, Math.PI / 2)),
        ...[0.14, 0.39, 0.64].map(z => item('cabinetBed', -1.16, z, 0.07, 0.07, 0.09, Math.PI / 2)),
        ...[0.14, 0.44, 0.74].map(z => item('bedSingle', 1.11, z, 0.18, 0.14, 0.09, -Math.PI / 2)),
        ...lockers(0.86, [0.52, 0.62, 0.72]),
        ...tableSet(-0.12, -0.85), item('loungeDesignSofa', 0.2, -1.15, 0.28, 0.1, 0.11),
        item('cabinetTelevision', -0.3, -1.16, 0.18, 0.07, 0.08),
        item('desk', -0.34, -0.28, 0.09, 0.16, 0.12, Math.PI / 2),
      ],
    },
    {
      id: 'second',
      name: 'Second floor',
      rooms: [
        room('briefing', 'Briefing room', W, N, BW, BN),
        room('control', 'Incident control', BW, N, TW, TS),
        room('office', 'Radio room', BW, TS, BE, BN),
        room('tower', 'Tower landing', TW, N, E, TS),
      ],
      doors: [door(BW, -0.8), door(0, TS, 0.2), door(TW, -0.8)],
      props: [
        block(-0.84, -0.66, 0.24, 0.46, 0.1, WOOD),
        ...[-0.82, -0.66, -0.5].flatMap(z => [
          item('chair', -1.04, z, 0.07, 0.07, 0.15, Math.PI / 2), item('chair', -0.64, z, 0.07, 0.07, 0.15, -Math.PI / 2),
        ]),
        block(0.05, -0.82, 0.34, 0.22, 0.11, 0x2f3b45), block(0.05, -1.18, 0.5, 0.02, 0.14, 0x3a7ca8, 0.1, false),
        item('desk', -0.34, -0.28, 0.09, 0.16, 0.12, Math.PI / 2),
      ],
    },
    {
      id: 'watch',
      name: 'Tower watch room',
      rooms: [room('tower', 'Watch room', TW, N, E, TS)],
      doors: [],
      props: [...workstation(0.62, -0.95, 1), item('bookcaseOpenLow', 1.16, -0.9, 0.07, 0.24, 0.17, -Math.PI / 2)],
    },
  ],
};
