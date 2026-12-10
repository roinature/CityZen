import type { FloorPlan, PlanWing } from './FloorPlan.js';
import { TRANSIT_ACCENT, WOOD, benches, block, door, item, room, tableSet, workstation } from './kit.js';

/** Outer walls, the shuttle bay, the platform's edge and its station-side face. */
const E = 1.38, B = 0.42, TR = -0.04, N = 0.18, S = 0.86, M = 0.8;

// A concourse wing either side of the shuttle bay, behind the platform. The track row is the railway's.
const wings: PlanWing[] = [
  { id: 'west-concourse', x0: -E, z0: N, x1: -B, z1: S, height: 0.46, style: 'shop' },
  { id: 'east-concourse', x0: B, z0: N, x1: E, z1: S, height: 0.46, style: 'shop' },
];

export const TRAIN_STATION_PLAN: FloorPlan = {
  accent: TRANSIT_ACCENT,
  wings,
  annexes: [{ x0: -E, z0: TR, x1: E, z1: N }, { x0: -B, z0: N, x1: B, z1: S }],
  keepClear: [{ x0: -0.28, z0: 0.2, x1: 0.28, z1: 1 }],
  streetDoor: { x: -0.98, z: S, width: 0.15 },
  lift: { x: -1.25, z: 0.84 },
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      rooms: [
        room('yard', 'Platform', -E, TR, E, N),
        room('lobby', 'Ticket hall', -E, N, -M, S),
        room('office', 'Station master', -M, N, -B, 0.52),
        room('washroom', 'Washroom', -M, 0.52, -B, S),
        room('vehicle-bay', 'Shuttle bay', -B, N, B, S),
        room('mess', 'Station café', B, N, M, S),
        room('dayroom', 'Waiting room', M, N, E, S),
      ],
      doors: [
        door(-1.09, N, 0.2), door(0, N, 0.2), door(1.09, N, 0.2), door(-M, 0.35), door(-M, 0.69),
        door(-B, 0.35), door(B, 0.52), door(M, 0.52, 0.2),
      ],
      props: [
        ...[-0.6, 0.6].map(x => block(x, 0.01, 0.24, 0.05, 0.05, WOOD)),
        block(-1.33, 0.4, 0.08, 0.22, 0.14, WOOD), block(-1.37, 0.62, 0.008, 0.18, 0.12, 0x1d3b55, 0.12, false),
        ...workstation(-0.55, 0.28, -1).slice(0, 1), item('toilet', -0.49, 0.8, 0.07, 0.08, 0.12), item('bathroomSink', -0.66, 0.82, 0.09, 0.065, 0.13),
        block(0.6, 0.82, 0.24, 0.07, 0.13, WOOD), item('tableRound', 0.62, 0.3, 0.11, 0.11, 0.12),
        ...benches(1.09, [0.4, 0.6], 0.14, 0.12), ...tableSet(1.15, 0.78),
      ],
    },
    {
      id: 'first',
      name: 'Signal floor',
      rooms: [room('control', 'Signal control', -E, N, -M, S), room('office', 'Crew room', -M, N, -B, S)],
      doors: [door(-M, 0.5)],
      props: [
        ...[0.35, 0.6].map(z => block(-1.32, z, 0.09, 0.18, 0.12, 0x2f3b45)),
        block(-1.09, 0.2, 0.34, 0.01, 0.1, 0x1d3b55, 0.11, false),
        item('loungeSofa', -0.47, 0.35, 0.09, 0.22, 0.1, -Math.PI / 2), ...tableSet(-0.6, 0.74),
      ],
    },
  ],
};
