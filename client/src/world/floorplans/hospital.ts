import type { FloorPlan, PlanRect, PlanWing } from './FloorPlan.js';
import { HEALTH_ACCENT, STEEL, WOOD, ambulance, block, door, drip, hospitalBed, item, lockers, operatingTable, redCross, room, tableSet, workstation } from './kit.js';

const W = -1.26, E = 1.26, N = -1.2096, S = 0.9072;
/** Bay faces, the back of the bay, and the back of the crossbar that joins the two wards. */
const BW = -0.4536, BE = 0.4536, BN = -0.1512, SN = -0.75;
const WHITE = 0xf0f4f5, CABINET = 0xdfe4e6, SCREEN = 0x2f3b45, GREEN = 0x5d8a4c;

// An H: two long ward wings and a tall crossbar, with a garden court behind and the bay in front.
const wings: PlanWing[] = [
  { id: 'west-ward', x0: W, z0: N, x1: BW, z1: S, height: 0.82, style: 'tower', wall: WHITE, seedOffset: 0.11 },
  { id: 'east-ward', x0: BE, z0: N, x1: E, z1: S, height: 0.82, style: 'tower', wall: WHITE, seedOffset: 0.23 },
  { id: 'crossbar', x0: BW, z0: SN, x1: BE, z1: BN, height: 1.24, style: 'tower', wall: WHITE },
];
const bay: PlanRect = { x0: BW, z0: BN, x1: BE, z1: S };
const garden: PlanRect = { x0: BW, z0: N, x1: BE, z1: SN };

/** Beds down the outside wall of a ward wing. */
const ward = (side: -1 | 1, zs: number[]) =>
  zs.flatMap(z => [...hospitalBed(side * 1.15, z, side), ...drip(side * 1.21, z + 0.085)]);

export const HOSPITAL_PLAN: FloorPlan = {
  accent: HEALTH_ACCENT,
  wings,
  annexes: [bay, garden],
  keepClear: [{ x0: -0.28, z0: -0.1, x1: 0.28, z1: 1.5 }],
  streetDoor: { x: -0.857, z: S, width: 0.17 },
  lift: { x: 0.2, z: -0.1712 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Main entrance', W, 0.35, BW, S),
        room('office', 'Reception', W, BN, BW, 0.35),
        room('emergency', 'Emergency room', W, SN, BW, BN),
        room('exam', 'Triage', W, N, -0.857, SN),
        room('exam', 'Exam room', -0.857, N, BW, SN),
        room('lobby', 'Central hall', BW, SN, BE, BN),
        room('yard', 'Garden court', garden.x0, garden.z0, garden.x1, garden.z1),
        room('vehicle-bay', 'Ambulance bay', bay.x0, bay.z0, bay.x1, bay.z1),
        room('lab', 'Radiology', BE, SN, E, BN),
        room('lab', 'Laboratory', BE, N, E, SN),
        room('pharmacy', 'Pharmacy', BE, BN, E, 0.35),
        room('mess', 'Cafeteria', BE, 0.35, E, S),
      ],
      doors: [
        door(-0.85, 0.35), door(-0.85, BN), door(-1.06, SN), door(-0.65, SN),
        door(BW, -0.45), door(0, SN, 0.2), door(-0.2, BN), door(BE, -0.45),
        door(0.85, SN), door(0.85, BN), door(0.85, 0.35), door(BW, 0.65), door(BE, 0.1),
      ],
      props: [
        ...[0.5, 0.6, 0.7, 0.8].map(z => item('chair', -1.21, z, 0.07, 0.07, 0.15, Math.PI / 2)),
        item('pottedPlant', -0.52, 0.84, 0.08, 0.08, 0.16),
        block(-1.06, 0.08, 0.1, 0.28, 0.13, WOOD), item('chairDesk', -1.17, 0.08, 0.08, 0.08, 0.16, Math.PI / 2),
        ...redCross(-0.62, 0.362),
        ...ward(-1, [-0.62, -0.3]),
        ...operatingTable(-0.66, -0.45),
        ...hospitalBed(-1.15, -1.12, -1),
        ...workstation(-0.6, -1.1, -1),
        block(-0.3, -1.0, 0.14, 0.14, 0.07, GREEN), block(0.3, -1.0, 0.14, 0.14, 0.07, GREEN),
        block(0.3, -0.84, 0.2, 0.05, 0.06, WOOD),
        ambulance(-0.2, 0.4), ambulance(0.2, 0.4),
        block(1.0, -0.45, 0.24, 0.2, 0.12, CABINET), block(1.0, -0.45, 0.06, 0.22, 0.2, SCREEN, 0, false),
        block(0.86, -1.16, 0.6, 0.08, 0.1, CABINET), block(0.7, -1.16, 0.05, 0.05, 0.05, STEEL, 0.1, false),
        block(1.21, 0.1, 0.08, 0.36, 0.23, CABINET), block(0.9, 0.12, 0.08, 0.24, 0.12, WOOD),
        ...tableSet(0.9, 0.62), ...tableSet(0.9, 0.8),
        item('kitchenFridge', 1.2, 0.44, 0.09, 0.09, 0.24, -Math.PI / 2),
      ],
    },
    {
      id: 'first',
      name: 'Wards and surgery',
      rooms: [
        room('ward', 'Ward A', W, BN, BW, S),
        room('office', 'Nurses’ station', W, SN, BW, BN),
        room('ward', 'Isolation room', W, N, BW, SN),
        room('lobby', 'Ward hall', BW, SN, BE, BN),
        room('washroom', 'Scrub room', BE, SN, E, BN),
        room('theatre', 'Operating theatre', BE, N, E, SN),
        room('ward', 'Ward B', BE, BN, E, S),
      ],
      doors: [door(-0.85, BN), door(-0.85, SN), door(BW, -0.45), door(BE, -0.45), door(0.85, SN), door(0.85, BN)],
      props: [
        ...ward(-1, [0.05, 0.35, 0.65]), ...ward(1, [0.05, 0.35, 0.65]),
        ...[0.2, 0.5].flatMap(z => [block(-1.13, z, 0.2, 0.008, 0.16, 0x9fd0c8), block(1.13, z, 0.2, 0.008, 0.16, 0x9fd0c8)]),
        ...workstation(-1.12, -0.45, 1), item('bookcaseOpenLow', -0.62, -0.7, 0.2, 0.06, 0.17),
        ...hospitalBed(-1.12, -1.02, -1),
        item('bathroomSink', 1.2, -0.58, 0.09, 0.1, 0.13, -Math.PI / 2), item('bathroomSink', 1.2, -0.34, 0.09, 0.1, 0.13, -Math.PI / 2),
        ...operatingTable(0.86, -0.97), ...drip(1.04, -0.97),
        block(1.2, -1.1, 0.07, 0.14, 0.17, SCREEN),
      ],
    },
    {
      id: 'second',
      name: 'Intensive care and maternity',
      rooms: [
        room('ward', 'Intensive care', W, BN, BW, S),
        room('ward', 'Recovery', W, N, BW, BN),
        room('lobby', 'Ward hall', BW, SN, BE, BN),
        room('ward', 'Nursery', BE, N, E, BN),
        room('ward', 'Maternity ward', BE, BN, E, S),
      ],
      doors: [door(-0.85, BN), door(BW, -0.45), door(BE, -0.45), door(0.85, BN)],
      props: [
        ...ward(-1, [0.1, 0.5]), ...[0.1, 0.5].map(z => block(-0.97, z - 0.03, 0.05, 0.08, 0.17, SCREEN)),
        ...ward(-1, [-1.08, -0.82, -0.45]),
        ...[-1.08, -0.9, -0.72].flatMap(z => [1.0, 1.16].map(x => block(x, z, 0.09, 0.07, 0.08, 0xf2d7e0))),
        ...ward(1, [0.05, 0.35, 0.65]),
        item('loungeSofa', 0.52, 0.65, 0.1, 0.28, 0.11, Math.PI / 2),
      ],
    },
    {
      id: 'third',
      name: 'Administration',
      rooms: [
        room('office', 'Director’s office', BW, SN, -0.05, BN),
        room('office', 'Administration', -0.05, SN, BE, BN),
      ],
      doors: [door(-0.05, -0.45)],
      props: [
        ...workstation(-0.34, -0.55, 1), item('pottedPlant', -0.4, -0.2, 0.07, 0.07, 0.15),
        item('desk', 0.24, -0.7, 0.2, 0.08, 0.12), item('chairDesk', 0.24, -0.6, 0.08, 0.08, 0.16, Math.PI),
        ...lockers(-0.7, [0.02], [STEEL, STEEL]),
      ],
    },
  ],
};
