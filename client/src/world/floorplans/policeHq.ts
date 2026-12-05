import type { FloorPlan, PlanRect, PlanWing } from './FloorPlan.js';
import { BLUE_LOCKERS, POLICE_ACCENT, STEEL, WOOD, block, cellRow, door, item, lockers, policeCar, room, tableSet, workstation } from './kit.js';

const W = -1.26, E = 1.26, N = -1.2096, S = 0.9072;
/** Bay faces, tower faces, wing backs, bay back and the tower's inner wall line. */
const BW = -0.4536, BE = 0.4536, TW = -0.756, TE = 0.756, WN = -0.9072, BN = -0.1512, MID = -0.65;
const SCREEN = 0x3a7ca8, CONSOLE = 0x2f3b45;

const wings: PlanWing[] = [
  { id: 'tower', x0: TW, z0: N, x1: TE, z1: BN, height: 1.38, style: 'tower' },
  { id: 'west', x0: W, z0: WN, x1: BW, z1: S, height: 0.72, style: 'tower', seedOffset: 0.13 },
  { id: 'east', x0: BE, z0: WN, x1: E, z1: S, height: 0.72, style: 'tower', seedOffset: 0.27 },
];
const bay: PlanRect = { x0: BW, z0: BN, x1: BE, z1: S };
const cells = cellRow('Cell', E, 0.85, BN, S, 4);

export const POLICE_HQ_PLAN: FloorPlan = {
  accent: POLICE_ACCENT,
  wings,
  annexes: [bay],
  keepClear: [{ x0: -0.28, z0: -0.1, x1: 0.28, z1: 1.5 }],
  streetDoor: { x: -0.857, z: S, width: 0.17 },
  lift: { x: 0.2, z: -0.1712 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Public lobby', W, 0.35, BW, S),
        room('office', 'Front desk', W, BN, BW, 0.35),
        room('evidence', 'Records', W, WN, TW, BN),
        room('interview', 'Interview room', TW, MID, BW, BN),
        room('control', 'Dispatch', TW, N, TE, MID),
        room('office', 'Booking', BW, MID, BE, BN),
        room('evidence', 'Evidence store', BE, MID, TE, BN),
        room('gear', 'Armory', TE, WN, E, BN),
        room('vehicle-bay', 'Vehicle bay', bay.x0, bay.z0, bay.x1, bay.z1),
        room('cellblock', 'Custody corridor', BE, BN, 0.85, S),
        ...cells.rooms,
      ],
      doors: [
        door(-0.85, 0.35), door(-1.0, BN), door(TW, -0.4), door(-0.6, MID, 0.14),
        door(-0.2, MID), door(-0.2, BN), door(BW, -0.4), door(BE, -0.4),
        door(TE, -0.4), door(0.6, BN), door(BW, 0.65), door(BE, 0.45),
        ...cells.doors,
      ],
      props: [
        item('loungeSofa', -1.2, 0.62, 0.1, 0.3, 0.11, Math.PI / 2),
        item('pottedPlant', -0.52, 0.84, 0.08, 0.08, 0.16),
        block(-1.08, 0.08, 0.1, 0.3, 0.13, WOOD), item('chairDesk', -1.18, 0.08, 0.08, 0.08, 0.16, Math.PI / 2),
        ...lockers(-0.86, [-1.19, -1.09, -0.99, -0.89], [WOOD, 0x6b5240]),
        item('desk', -0.68, -0.3, 0.09, 0.18, 0.12, Math.PI / 2),
        ...[-0.45, -0.15, 0.15, 0.45].map(x => block(x, -1.15, 0.2, 0.08, 0.11, CONSOLE)),
        block(0, -1.2, 0.8, 0.01, 0.13, SCREEN, 0.14, false),
        ...[-0.45, -0.15, 0.15, 0.45].map(x => item('chairDesk', x, -1.03, 0.08, 0.08, 0.16, Math.PI)),
        ...lockers(-0.86, [0.86, 0.96, 1.06, 1.16], [STEEL, 0x687379]),
        policeCar(-0.2, 0.45), policeCar(0.2, 0.45),
        ...cells.bunks,
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('office', 'Open office', W, BN, BW, S),
        room('washroom', 'West locker room', W, WN, TW, BN),
        room('briefing', 'Meeting room', TW, MID, BW, BN),
        room('control', 'Command centre', TW, N, TE, MID),
        room('briefing', 'Briefing room', BW, MID, BE, BN),
        room('office', 'Analysts', BE, MID, TE, BN),
        room('washroom', 'East locker room', TE, WN, E, BN),
        room('office', 'Detectives', BE, BN, E, S),
      ],
      doors: [
        door(-1.0, BN), door(TW, -0.4), door(-0.6, MID, 0.14), door(-0.2, MID),
        door(BE, -0.4), door(TE, -0.4), door(0.6, BN),
      ],
      props: [
        ...[0.08, 0.38, 0.68].flatMap(z => [...workstation(-1.14, z, 1), ...workstation(-0.6, z, -1)]),
        ...lockers(-0.86, [-1.19, -1.09, -0.99, -0.89], BLUE_LOCKERS),
        item('tableRound', -0.61, -0.34, 0.12, 0.12, 0.12),
        block(0, -0.93, 0.5, 0.26, 0.11, CONSOLE), block(0, -1.2, 0.9, 0.01, 0.15, SCREEN, 0.12, false),
        item('chair', -0.34, -0.93, 0.07, 0.07, 0.15, Math.PI / 2), item('chair', 0.34, -0.93, 0.07, 0.07, 0.15, -Math.PI / 2),
        item('bookcaseOpenLow', 0.72, -0.28, 0.06, 0.18, 0.17, -Math.PI / 2),
        ...lockers(-0.86, [0.86, 0.96, 1.06, 1.16], BLUE_LOCKERS),
        ...[0.1, 0.45, 0.75].flatMap(z => workstation(1.16, z, -1)),
      ],
    },
    {
      id: 'second',
      name: 'Second floor',
      rooms: [
        room('briefing', 'Situation room', TW, N, TE, MID),
        room('office', 'Chief’s office', TW, MID, BW, BN),
        room('lobby', 'Executive reception', BW, MID, BE, BN),
        room('office', 'Internal affairs', BE, MID, TE, BN),
      ],
      doors: [door(BW, -0.4), door(-0.2, MID), door(BE, -0.4)],
      props: [
        block(0.05, -0.98, 0.7, 0.2, 0.1, WOOD),
        ...[-0.2, 0.05, 0.3].flatMap(x => [
          item('chair', x, -1.14, 0.07, 0.07, 0.15), item('chair', x, -0.82, 0.07, 0.07, 0.15, Math.PI),
        ]),
        item('desk', -0.68, -0.3, 0.09, 0.2, 0.12, Math.PI / 2),
        item('pottedPlant', -0.38, -0.58, 0.07, 0.07, 0.15),
        item('bookcaseOpenLow', 0.72, -0.28, 0.06, 0.18, 0.17, -Math.PI / 2),
      ],
    },
  ],
};
