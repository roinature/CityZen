import type { FloorPlan, PlanRect } from './FloorPlan.js';
import { CHROME, FIRE_ACCENT, WOOD, block, door, fireEngine, item, lockers, room } from './kit.js';

const RED = 0xb7322c, HOSE = 0xd9b44a;

const wings: FloorPlan['wings'] = [
  { id: 'house', x0: -0.8512, z0: -0.8816, x1: 0.395, z1: -0.5472, height: 0.98, style: 'tower' },
  { id: 'drill-tower', x0: 0.395, z0: -0.8816, x1: 0.8512, z1: -0.3648, height: 1.52, style: 'tower', seedOffset: 0.21 },
  { id: 'west-bay', x0: -0.8512, z0: -0.5472, x1: -0.395, z1: 0.4864, height: 0.64, style: 'shop' },
  { id: 'east-bay', x0: 0.395, z0: -0.3648, x1: 0.8512, z1: 0.4864, height: 0.64, style: 'shop', seedOffset: 0.12 },
];

/** The engine bay between the wings, built as the depot driveway mesh. */
const bay: PlanRect = { x0: -0.395, z0: -0.5472, x1: 0.395, z1: 0.4864 };

export const FIRE_STATION_PLAN: FloorPlan = {
  accent: FIRE_ACCENT,
  wings,
  annexes: [bay],
  keepClear: [{ x0: -0.28, z0: -0.52, x1: 0.28, z1: 1 }],
  streetDoor: { x: -0.623, z: 0.4864, width: 0.17 },
  lift: { x: 0.7, z: -0.3848 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Lobby', -0.8512, 0.07, -0.395, 0.4864),
        room('office', 'Watch office', -0.8512, -0.5472, -0.395, 0.07),
        room('mess', 'Kitchen', -0.8512, -0.8816, -0.395, -0.5472),
        room('gear', 'Turnout gear', -0.395, -0.8816, 0.395, -0.5472),
        room('vehicle-bay', 'Apparatus bay', bay.x0, bay.z0, bay.x1, bay.z1),
        room('tower', 'Hose tower', 0.395, -0.8816, 0.8512, -0.3648),
        room('workshop', 'Workshop', 0.395, -0.3648, 0.8512, 0.4864),
      ],
      doors: [
        door(-0.623, 0.07),
        door(-0.623, -0.5472),
        door(-0.395, -0.715),
        door(-0.17, -0.5472, 0.2),
        door(-0.395, 0.28),
        door(0.395, 0.1),
        door(0.395, -0.456, 0.14),
        door(0.48, -0.3648, 0.14),
      ],
      props: [
        item('loungeSofa', -0.8, 0.28, 0.09, 0.24, 0.1, Math.PI / 2),
        item('pottedPlant', -0.45, 0.43, 0.07, 0.07, 0.15),
        item('desk', -0.77, -0.22, 0.13, 0.24, 0.12, Math.PI / 2),
        item('chairDesk', -0.65, -0.22, 0.09, 0.09, 0.16, -Math.PI / 2),
        item('bookcaseOpenLow', -0.44, -0.2, 0.07, 0.2, 0.17, -Math.PI / 2),
        item('kitchenFridge', -0.805, -0.835, 0.08, 0.08, 0.24),
        item('kitchenSink', -0.71, -0.84, 0.1, 0.075, 0.13),
        item('kitchenStove', -0.6, -0.84, 0.1, 0.075, 0.13),
        ...lockers(-0.84, [-0.15, 0.15, 0.245, 0.34]),
        block(-0.3, -0.84, 0.13, 0.07, 0.07, HOSE),
        fireEngine(0.13, -0.04),
        block(0.8, -0.78, 0.08, 0.14, 0.2, HOSE),
        block(0.79, 0.25, 0.11, 0.32, 0.12, WOOD),
        block(0.79, -0.15, 0.1, 0.16, 0.2, CHROME),
        block(0.5, 0.43, 0.14, 0.08, 0.09, RED),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('washroom', 'Washroom', -0.8512, -0.8816, -0.395, -0.5472),
        room('dorm', 'Bunk room', -0.8512, -0.5472, -0.395, 0.4864),
        room('dayroom', 'Day room', -0.395, -0.8816, 0.395, -0.5472),
        room('tower', 'Tower landing', 0.395, -0.8816, 0.8512, -0.3648),
        room('dorm', 'Officers’ quarters', 0.395, -0.3648, 0.8512, 0.4864),
      ],
      doors: [
        door(-0.623, -0.5472),
        door(-0.395, -0.715),
        door(0.395, -0.715),
        door(0.48, -0.3648, 0.14),
      ],
      props: [
        item('shower', -0.79, -0.82, 0.11, 0.11, 0.26),
        item('toilet', -0.65, -0.84, 0.07, 0.08, 0.12),
        item('bathroomSink', -0.5, -0.845, 0.09, 0.065, 0.13),
        ...[-0.36, -0.12, 0.12, 0.36].map(z => item('bedSingle', -0.76, z, 0.17, 0.13, 0.09, Math.PI / 2)),
        ...[-0.24, 0.0, 0.24].map(z => item('cabinetBed', -0.81, z, 0.07, 0.07, 0.09, Math.PI / 2)),
        item('tableRound', -0.05, -0.78, 0.13, 0.13, 0.12),
        item('chair', -0.18, -0.78, 0.07, 0.07, 0.15, Math.PI / 2),
        item('chair', 0.08, -0.78, 0.07, 0.07, 0.15, -Math.PI / 2),
        item('loungeSofa', 0.25, -0.83, 0.2, 0.09, 0.1),
        item('bedSingle', 0.76, 0.0, 0.17, 0.13, 0.09, -Math.PI / 2),
        item('desk', 0.77, 0.35, 0.13, 0.2, 0.12, -Math.PI / 2),
        item('chairDesk', 0.65, 0.35, 0.09, 0.09, 0.16, Math.PI / 2),
        ...lockers(0.445, [0.46, 0.56]),
      ],
    },
    {
      id: 'watch',
      name: 'Tower watch room',
      rooms: [room('tower', 'Watch room', 0.395, -0.8816, 0.8512, -0.3648)],
      doors: [],
      props: [
        item('desk', 0.56, -0.83, 0.22, 0.09, 0.12),
        item('chairDesk', 0.56, -0.72, 0.09, 0.09, 0.16, Math.PI),
        item('bookcaseOpenLow', 0.81, -0.74, 0.07, 0.18, 0.17, -Math.PI / 2),
      ],
    },
  ],
};
