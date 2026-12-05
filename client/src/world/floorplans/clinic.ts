import type { FloorPlan, PlanRect, PlanWing } from './FloorPlan.js';
import { HEALTH_ACCENT, STEEL, WOOD, ambulance, block, door, drip, hospitalBed, item, lockers, operatingTable, redCross, room, tableSet, workstation } from './kit.js';

const W = -0.8512, E = 0.8512, N = -0.8816, S = 0.4864;
/** Bay faces, the back of the bay and the street end of the short pharmacy wing. */
const BW = -0.3952, BE = 0.3952, BN = -0.5472, PF = 0;
const WHITE = 0xf0f4f5;

// An L: the long ward wing and the rear range, with only a short pharmacy to the east.
const wings: PlanWing[] = [
  { id: 'spine', x0: W, z0: N, x1: E, z1: BN, height: 1.15, style: 'tower', wall: WHITE },
  { id: 'ward-wing', x0: W, z0: BN, x1: BW, z1: S, height: 0.78, style: 'shop', wall: WHITE, seedOffset: 0.11 },
  { id: 'pharmacy', x0: BE, z0: BN, x1: E, z1: PF, height: 0.6, style: 'shop', wall: WHITE, seedOffset: 0.23 },
];
const bay: PlanRect = { x0: BW, z0: BN, x1: BE, z1: S };

export const CLINIC_PLAN: FloorPlan = {
  accent: HEALTH_ACCENT,
  wings,
  annexes: [bay],
  keepClear: [{ x0: -0.28, z0: -0.52, x1: 0.28, z1: 1 }],
  streetDoor: { x: -0.623, z: S, width: 0.17 },
  lift: { x: 0.2, z: -0.5672 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Waiting room', W, PF, BW, S),
        room('office', 'Reception', W, BN, BW, PF),
        room('exam', 'Exam room', W, N, BW, BN),
        room('emergency', 'Treatment room', BW, N, BE, BN),
        room('lab', 'Laboratory', BE, N, E, BN),
        room('vehicle-bay', 'Ambulance bay', bay.x0, bay.z0, bay.x1, bay.z1),
        room('pharmacy', 'Pharmacy', BE, BN, E, PF),
      ],
      doors: [
        door(-0.623, PF), door(-0.623, BN), door(BW, -0.715), door(-0.2, BN),
        door(BE, -0.715), door(BW, 0.28), door(0.623, BN), door(BE, -0.3),
      ],
      props: [
        ...[0.1, 0.19, 0.28].map(z => item('chair', -0.81, z, 0.07, 0.07, 0.15, Math.PI / 2)),
        item('pottedPlant', -0.45, 0.43, 0.07, 0.07, 0.15),
        block(-0.76, -0.27, 0.09, 0.22, 0.13, WOOD), item('chairDesk', -0.82, -0.27, 0.05, 0.07, 0.16, Math.PI / 2),
        ...redCross(-0.47, 0.012),
        ...hospitalBed(-0.75, -0.82, -1), ...drip(-0.62, -0.84),
        ...operatingTable(-0.04, -0.8), item('bathroomSink', 0.28, -0.845, 0.09, 0.065, 0.13),
        block(0.62, -0.83, 0.4, 0.08, 0.1, 0xdfe4e6), block(0.54, -0.83, 0.05, 0.05, 0.05, STEEL, 0.1, false),
        ambulance(0.12, -0.02),
        block(0.81, -0.28, 0.07, 0.4, 0.22, 0xdfe4e6),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('washroom', 'Washroom', W, N, BW, BN),
        room('ward', 'Recovery ward', W, BN, BW, S),
        room('office', 'Nurses’ station', BW, N, BE, BN),
        room('exam', 'Consulting room', BE, N, E, BN),
        room('dayroom', 'Staff room', BE, BN, E, PF),
      ],
      doors: [door(-0.623, BN), door(BW, -0.715), door(BE, -0.715), door(0.623, BN)],
      props: [
        item('shower', -0.79, -0.82, 0.11, 0.11, 0.26), item('toilet', -0.65, -0.84, 0.07, 0.08, 0.12),
        item('bathroomSink', -0.5, -0.845, 0.09, 0.065, 0.13),
        ...[-0.36, -0.1, 0.16, 0.4].flatMap(z => hospitalBed(-0.75, z, -1)),
        ...[-0.23, 0.29].flatMap(z => drip(-0.81, z)),
        ...workstation(-0.1, -0.82, 1),
        ...lockers(-0.84, [0.5, 0.6], [STEEL, 0x687379]),
        ...tableSet(0.63, -0.2), item('kitchenFridge', 0.8, -0.45, 0.08, 0.08, 0.24, -Math.PI / 2),
      ],
    },
  ],
};
