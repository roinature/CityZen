import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { TRANSIT_ACCENT, STEEL, WOOD, benches, block, bus, door, item, lockers, room, tableSet, workstation, BLUE_LOCKERS } from './kit.js';

const E = 0.9, B = 0.4, N = -0.92, BK = -0.52, F = 0.46;

// A dispatch block across the back and a low wing either side of the bus bay.
const wings: PlanWing[] = [
  { id: 'dispatch', x0: -E, z0: N, x1: E, z1: BK, height: 0.52, style: 'shop' },
  { id: 'waiting-wing', x0: -E, z0: BK, x1: -B, z1: F, height: 0.42, style: 'shop' },
  { id: 'maintenance-wing', x0: B, z0: BK, x1: E, z1: F, height: 0.42, style: 'works' },
];

export const BUS_DEPOT_PLAN: FloorPlan = {
  accent: TRANSIT_ACCENT,
  wings,
  annexes: [{ x0: -B, z0: BK, x1: B, z1: F }],
  keepClear: [{ x0: -0.28, z0: -0.5, x1: 0.28, z1: 1 }],
  streetDoor: { x: -0.65, z: F, width: 0.16 },
  lift: { x: 0.24, z: -0.54 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('lobby', 'Waiting hall', -E, -0.02, -B, F),
        room('mess', 'Drivers’ canteen', -E, BK, -B, -0.02),
        room('office', 'Depot office', -E, N, -B, BK),
        room('control', 'Dispatch', -B, N, B, BK),
        room('gear', 'Drivers’ lockers', B, N, E, BK),
        room('workshop', 'Maintenance shop', B, BK, E, F),
        room('vehicle-bay', 'Bus bay', -B, BK, B, F),
      ],
      doors: [
        door(-0.65, -0.02), door(-0.65, BK), door(-B, 0.25), door(-B, -0.72), door(B, -0.72),
        door(0.65, BK), door(B, 0), door(0, BK, 0.2),
      ],
      props: [
        ...benches(-0.65, [0.16, 0.3], 0.1, 0.18),
        ...tableSet(-0.68, -0.27), item('kitchenSink', -0.84, -0.47, 0.08, 0.08, 0.13),
        ...workstation(-0.78, -0.76, 1),
        block(-0.2, -0.87, 0.2, 0.07, 0.11, 0x2f3b45), block(0.2, -0.87, 0.2, 0.07, 0.11, 0x2f3b45),
        ...lockers(-0.875, [0.52, 0.65, 0.78], BLUE_LOCKERS),
        bus(0.02, -0.08),
        block(0.84, -0.3, 0.09, 0.28, 0.12, WOOD), block(0.82, 0.28, 0.12, 0.12, 0.08, 0x2b2b2e), block(0.52, 0.4, 0.14, 0.07, 0.17, STEEL),
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      rooms: [
        room('office', 'Route planning', -E, N, -B, BK),
        room('control', 'Control room', -B, N, B, BK),
        room('dayroom', 'Rest room', B, N, E, BK),
      ],
      doors: [door(-B, -0.72), door(B, -0.72)],
      props: [
        ...workstation(-0.75, -0.75, 1),
        block(-0.18, -0.9, 0.34, 0.012, 0.13, 0x1d3b55, 0.1, false), block(-0.18, -0.84, 0.26, 0.07, 0.11, 0x2f3b45),
        item('loungeSofa', 0.66, -0.87, 0.24, 0.09, 0.1),
      ],
    },
  ],
};
