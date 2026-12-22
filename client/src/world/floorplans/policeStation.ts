import type { FloorPlan, PlanRect, PlanWing } from './FloorPlan.js';
import { BLUE_LOCKERS, POLICE_ACCENT, STEEL, WOOD, block, cellRow, door, item, lockers, policeCar, room, tableSet, workstation } from './kit.js';

const W = -0.8512, E = 0.8512, N = -0.8816, S = 0.4864;
const BW = -0.3952, BE = 0.3952, BN = -0.5472;
/** Front of the custody wing, which stops short of the street to leave a parking court. */
const P = 0.0608;

/** Open ground beside the vehicle bay where patrol cars stand, reached from the driveway apron. */
export const POLICE_STATION_PARKING: PlanRect = { x0: BE, z0: P, x1: 1, z1: 1 };

const wings: PlanWing[] = [
  { id: 'precinct', x0: W, z0: N, x1: E, z1: BN, height: 1.08, style: 'tower' },
  { id: 'west-wing', x0: W, z0: BN, x1: BW, z1: S, height: 0.78, style: 'shop', seedOffset: 0.19 },
  { id: 'east-wing', x0: BE, z0: BN, x1: E, z1: P, height: 0.62, style: 'shop' },
];
const bay: PlanRect = { x0: BW, z0: BN, x1: BE, z1: S };
const cells = cellRow('Cell', E, 0.6, BN, P, 2);

export const POLICE_STATION_PLAN: FloorPlan = {
  accent: POLICE_ACCENT,
  wings,
  annexes: [bay],
  keepClear: [{ x0: -0.28, z0: -0.52, x1: 0.28, z1: 1 }, POLICE_STATION_PARKING],
  streetDoor: { x: -0.623, z: S, width: 0.17 },
  lift: { x: 0.2, z: -0.5672 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Lobby', W, 0.07, BW, S),
        room('office', 'Front desk', W, BN, BW, 0.07),
        room('interview', 'Interview room', W, N, BW, BN),
        room('office', 'Booking', BW, N, BE, BN),
        room('evidence', 'Evidence store', BE, N, E, BN),
        room('vehicle-bay', 'Vehicle bay', bay.x0, bay.z0, bay.x1, bay.z1),
        room('cellblock', 'Custody corridor', BE, BN, 0.6, P),
        ...cells.rooms,
      ],
      doors: [
        door(-0.623, 0.07), door(-0.623, BN), door(BW, -0.715), door(-0.2, BN),
        door(BE, -0.715), door(BW, 0.28), door(0.4976, BN, 0.14), door(BE, -0.2),
        ...cells.doors,
      ],
      props: [
        item('loungeSofa', -0.8, 0.28, 0.09, 0.24, 0.1, Math.PI / 2),
        item('pottedPlant', -0.45, 0.43, 0.07, 0.07, 0.15),
        block(-0.76, -0.22, 0.09, 0.26, 0.13, WOOD), item('chairDesk', -0.82, -0.22, 0.05, 0.07, 0.16, Math.PI / 2),
        ...tableSet(-0.65, -0.82),
        ...lockers(-0.84, [0.46, 0.56, 0.66, 0.76], [STEEL, 0x687379]),
        item('desk', -0.04, -0.84, 0.18, 0.08, 0.12), item('chairDesk', -0.04, -0.75, 0.08, 0.08, 0.16, Math.PI),
        policeCar(0.13, -0.04),
        ...cells.bunks,
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('washroom', 'Locker room', W, N, BW, BN),
        room('briefing', 'Briefing room', W, BN, BW, S),
        room('office', 'Detectives’ office', BW, N, BE, BN),
        room('office', 'Sergeant’s office', BE, N, E, BN),
        room('dayroom', 'Break room', BE, BN, E, P),
      ],
      doors: [door(-0.623, BN), door(BW, -0.715), door(BE, -0.715), door(0.623, BN)],
      props: [
        ...lockers(-0.84, [-0.8, -0.7, -0.6, -0.5], BLUE_LOCKERS),
        block(-0.62, -0.44, 0.28, 0.03, 0.12, 0xf4f4f0, 0.1, false),
        ...[-0.25, -0.05, 0.15, 0.35].flatMap(z => [
          item('chair', -0.74, z, 0.07, 0.07, 0.15, Math.PI), item('chair', -0.51, z, 0.07, 0.07, 0.15, Math.PI),
        ]),
        item('desk', -0.08, -0.84, 0.18, 0.08, 0.12), item('chairDesk', -0.08, -0.75, 0.08, 0.08, 0.16, Math.PI),
        ...workstation(0.77, -0.76, -1),
        ...tableSet(0.58, -0.3), item('loungeSofa', 0.8, -0.1, 0.09, 0.2, 0.1, -Math.PI / 2),
        item('kitchenFridge', 0.8, -0.47, 0.08, 0.08, 0.24, -Math.PI / 2),
      ],
    },
  ],
};
