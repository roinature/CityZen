import type { FloorPlan, PlanAccent, PlanFloor, PlanProp, PlanRect, PlanRoom, PlanWing, RoomKind } from './FloorPlan.js';
import { WOOD, block, door, item, longTable, room, workstation } from './kit.js';

/**
 * L and U shaped homes and offices. Their interiors are laid out at walking
 * scale; the city draws the same shape shrunk onto whatever lot it lands on.
 */

export type ZoneUse = 'house' | 'apartment' | 'office';
export type ZoneShapeId = 'L' | 'U';

/** What a room is used for, which decides how it is furnished. */
type BackUse = 'bed' | 'kitchen' | 'bath' | 'living' | 'office' | 'meeting';
type LegUse = 'lobby' | 'living' | 'bed' | 'office';
type Named<T> = readonly [use: T, name: string];

const KINDS: Record<BackUse | LegUse, RoomKind> = {
  bed: 'dorm', kitchen: 'mess', bath: 'washroom', living: 'dayroom', office: 'office', meeting: 'briefing', lobby: 'lobby',
};

const N = -0.95, S = 0.95;

/** Furniture for a room across the back, kept against its rear wall and clear of the side doors. */
function backProps(use: BackUse, r: PlanRect): PlanProp[] {
  const x = (r.x0 + r.x1) / 2;
  switch (use) {
    case 'bed': return [
      item('bedDouble', r.x0 + 0.13, N + 0.115, 0.16, 0.19, 0.052),
      item('cabinetBed', r.x0 + 0.26, N + 0.045, 0.055, 0.046, 0.048),
    ];
    case 'kitchen': return [
      item('kitchenFridge', r.x1 - 0.07, N + 0.05, 0.075, 0.056, 0.158),
      item('kitchenSink', r.x1 - 0.16, N + 0.06, 0.068, 0.076, 0.077),
      item('kitchenStove', r.x1 - 0.25, N + 0.06, 0.072, 0.08, 0.075),
      item('tableRound', x, N + 0.3, 0.114, 0.114, 0.063),
      item('chair', x - 0.09, N + 0.3, 0.036, 0.036, 0.075, Math.PI / 2),
      item('chair', x + 0.09, N + 0.3, 0.036, 0.036, 0.075, -Math.PI / 2),
    ];
    case 'bath': return [
      item('shower', r.x0 + 0.075, N + 0.075, 0.095, 0.095, 0.179),
      item('bathroomSink', x + 0.04, N + 0.045, 0.045, 0.038, 0.072),
      item('toilet', r.x1 - 0.07, N + 0.06, 0.071, 0.056, 0.068),
    ];
    case 'living': return [
      item('loungeSofa', x, N + 0.055, 0.16, 0.066, 0.073),
      item('tableCoffee', x, N + 0.16, 0.105, 0.064, 0.037),
      { ...item('rugRectangle', x, N + 0.15, 0.28, 0.18, 0.003), solid: false },
    ];
    case 'office': return [-0.14, 0.14].flatMap(dx => [
      item('desk', x + dx, N + 0.07, 0.125, 0.095, 0.065),
      item('chairDesk', x + dx, N + 0.16, 0.085, 0.08, 0.078, Math.PI),
    ]);
    case 'meeting': return longTable(x, N + 0.34, 0.32, 'x', 2);
  }
}

/** Furniture for a wing reaching to the street, kept against its outer wall. */
function legProps(use: LegUse, r: PlanRect, outer: -1 | 1): PlanProp[] {
  const wall = outer < 0 ? r.x0 : r.x1;
  const at = (inset: number) => wall - outer * inset;
  const yaw = -outer * Math.PI / 2;
  switch (use) {
    case 'lobby': return [
      item('loungeSofa', at(0.055), 0.34, 0.066, 0.16, 0.073, yaw),
      item('pottedPlant', at(0.055), 0.06, 0.055, 0.058, 0.104),
    ];
    case 'living': return [
      item('loungeDesignSofa', at(0.058), 0.32, 0.074, 0.2, 0.071, yaw),
      item('tableCoffee', at(0.175), 0.32, 0.064, 0.105, 0.037, yaw),
      item('bookcaseOpenLow', at(0.048), 0.62, 0.056, 0.09, 0.088, yaw),
    ];
    case 'bed': return [
      item('bedDouble', at(0.12), 0.34, 0.19, 0.16, 0.052, yaw),
      item('cabinetBed', at(0.048), 0.49, 0.046, 0.055, 0.048, yaw),
    ];
    case 'office': return [0.14, 0.48].flatMap(z => workstation(at(0.08), z, outer < 0 ? 1 : -1));
  }
}

interface LFloor { id: string; name: string; back: readonly [Named<BackUse>, Named<BackUse>, Named<BackUse>]; leg: Named<LegUse> }
interface UFloor { id: string; name: string; back: readonly [Named<BackUse>, Named<BackUse>, Named<BackUse>]; legs: readonly [Named<LegUse>, Named<LegUse>] }

const named = <T extends BackUse | LegUse>([use, name]: Named<T>, r: PlanRect): PlanRoom => room(KINDS[use], name, r.x0, r.z0, r.x1, r.z1);

/** A range across the back with one wing to the street, and a garden or court in the angle. */
function lShape(accent: PlanAccent, hw: number, yard: string, floors: LFloor[]): FloorPlan {
  const zb = -0.1, x1 = -0.1, s1 = -hw / 2.7, s2 = hw / 2.7;
  const back = [[-hw, s1], [s1, s2], [s2, hw]].map(([a, b]) => ({ x0: a, x1: b, z0: N, z1: zb }));
  const leg = { x0: -hw, x1, z0: zb, z1: S };
  const court = { x0: x1, x1: hw, z0: zb, z1: S };
  const wings: PlanWing[] = [
    { id: 'street-wing', ...leg, height: 1, style: 'shop' },
    { id: 'back-range', x0: -hw, x1: hw, z0: N, z1: zb, height: 1, style: 'shop' },
  ];
  return {
    accent, wings, annexes: [court], keepClear: [],
    streetDoor: { x: -0.4, z: S, width: 0.19 },
    lift: { x: -hw + 0.19, z: S - 0.02 },
    floors: floors.map((floor, level): PlanFloor => ({
      id: floor.id,
      name: floor.name,
      rooms: [
        named(floor.leg, leg), ...floor.back.map((use, i) => named(use, back[i])),
        ...(level === 0 ? [room('yard', yard, court.x0, court.z0, court.x1, court.z1)] : []),
      ],
      doors: [
        door((-hw + s1) / 2, zb, 0.2), door((s1 + x1) / 2, zb, 0.18), door(s1, -0.5, 0.18), door(s2, -0.5, 0.18),
        ...(level === 0 ? [door(x1, 0.42, 0.22), door((s2 + hw) / 2, zb, 0.2)] : []),
      ],
      props: [
        ...floor.back.flatMap((use, i) => backProps(use[0], back[i])),
        ...legProps(floor.leg[0], leg, -1),
        ...(level === 0 ? [block(hw - 0.3, 0.8, 0.3, 0.08, 0.07, WOOD), item('pottedPlant', hw - 0.07, 0.06, 0.055, 0.058, 0.104)] : []),
      ],
    })),
  };
}

/** Two wings to the street either side of a court, joined across the back. */
function uShape(accent: PlanAccent, hw: number, a: number, yard: string, floors: UFloor[]): FloorPlan {
  const zb = -0.2;
  const back = [[-hw, -a], [-a, a], [a, hw]].map(([x0, x1]) => ({ x0, x1, z0: N, z1: zb }));
  const legs = [{ x0: -hw, x1: -a, z0: zb, z1: S }, { x0: a, x1: hw, z0: zb, z1: S }];
  const wings: PlanWing[] = [
    { id: 'west-wing', ...legs[0], height: 1, style: 'shop' },
    { id: 'east-wing', ...legs[1], height: 1, style: 'shop' },
    { id: 'back-range', x0: -hw, x1: hw, z0: N, z1: zb, height: 1, style: 'shop' },
  ];
  const side = (hw + a) / 2;
  return {
    accent, wings, annexes: [{ x0: -a, x1: a, z0: zb, z1: S }], keepClear: [],
    streetDoor: { x: -a - 0.22, z: S, width: 0.19 },
    lift: { x: -hw + 0.19, z: S - 0.02 },
    floors: floors.map((floor, level): PlanFloor => ({
      id: floor.id,
      name: floor.name,
      rooms: [
        ...floor.legs.map((use, i) => named(use, legs[i])), ...floor.back.map((use, i) => named(use, back[i])),
        ...(level === 0 ? [room('yard', yard, -a, zb, a, S)] : []),
      ],
      doors: [
        door(-side, zb, 0.2), door(side, zb, 0.2), door(-a, -0.55, 0.18), door(a, -0.55, 0.18),
        ...(level === 0 ? [door(-a, 0.38, 0.2), door(a, 0.38, 0.2), door(0, zb, 0.2)] : []),
      ],
      props: [
        ...floor.back.flatMap((use, i) => backProps(use[0], back[i])),
        ...floor.legs.flatMap((use, i) => legProps(use[0], legs[i], i ? 1 : -1)),
        ...(level === 0 ? [item('pottedPlant', -a + 0.06, 0.84, 0.055, 0.058, 0.104), block(a - 0.07, 0.75, 0.08, 0.26, 0.07, WOOD)] : []),
      ],
    })),
  };
}

const HOME: PlanAccent = { dado: 0x8a9b84, dadoShade: 0x7b8b76, door: 0x527a70 };
const OFFICE: PlanAccent = { dado: 0x657d99, dadoShade: 0x58708a, door: 0x3f5468 };

const flats = (floor: number): LFloor => ({
  id: `floor-${floor}`, name: `Floor ${floor}`,
  back: [['bed', 'Bedroom'], ['living', 'Living room'], ['kitchen', 'Kitchen']], leg: ['bed', 'Second bedroom'],
});
const courtFlats = (floor: number): UFloor => ({
  id: `floor-${floor}`, name: `Floor ${floor}`,
  back: [['bed', 'Bedroom'], ['kitchen', 'Kitchen'], ['bath', 'Bathroom']], legs: [['living', 'Living room'], ['bed', 'Second bedroom']],
});
const desks = (floor: number): LFloor => ({
  id: `floor-${floor}`, name: `Floor ${floor}`,
  back: [['office', 'Team room'], ['meeting', 'Meeting room'], ['office', 'Studio']], leg: ['office', 'Open office'],
});
const courtDesks = (floor: number): UFloor => ({
  id: `floor-${floor}`, name: `Floor ${floor}`,
  back: [['office', 'Team room'], ['meeting', 'Meeting room'], ['office', 'Studio']], legs: [['office', 'West office'], ['office', 'East office']],
});

export interface ZonePlan {
  id: string;
  use: ZoneUse;
  shape: ZoneShapeId;
  /** Shown on the door prompt. */
  name: string;
  plan: FloorPlan;
}

export const ZONE_PLANS: readonly ZonePlan[] = [
  {
    id: 'house-l', use: 'house', shape: 'L', name: 'House',
    plan: lShape(HOME, 1.05, 'Garden', [{
      id: 'ground', name: 'Ground floor', back: [['bed', 'Bedroom'], ['bath', 'Bathroom'], ['kitchen', 'Kitchen']], leg: ['living', 'Living room'],
    }]),
  },
  {
    id: 'house-u', use: 'house', shape: 'U', name: 'House',
    plan: uShape(HOME, 1.05, 0.35, 'Courtyard', [{
      id: 'ground', name: 'Ground floor', back: [['bath', 'Bathroom'], ['kitchen', 'Kitchen'], ['office', 'Study']],
      legs: [['living', 'Living room'], ['bed', 'Bedroom']],
    }]),
  },
  {
    id: 'apartment-l', use: 'apartment', shape: 'L', name: 'Apartment',
    plan: lShape(HOME, 1.2, 'Shared garden', [
      { id: 'ground', name: 'Ground floor', back: [['bed', 'Bedroom'], ['living', 'Garden flat'], ['kitchen', 'Kitchen']], leg: ['lobby', 'Entrance lobby'] },
      flats(1), flats(2),
    ]),
  },
  {
    id: 'apartment-u', use: 'apartment', shape: 'U', name: 'Apartment',
    plan: uShape(HOME, 1.3, 0.5, 'Courtyard', [
      { id: 'ground', name: 'Ground floor', back: [['bed', 'Bedroom'], ['kitchen', 'Kitchen'], ['bath', 'Bathroom']], legs: [['lobby', 'Entrance lobby'], ['living', 'Courtyard flat']] },
      courtFlats(1), courtFlats(2),
    ]),
  },
  {
    id: 'office-l', use: 'office', shape: 'L', name: 'Office building',
    plan: lShape(OFFICE, 1.2, 'Plaza', [
      { id: 'ground', name: 'Ground floor', back: [['office', 'Post room'], ['meeting', 'Meeting room'], ['office', 'Support desk']], leg: ['lobby', 'Reception'] },
      desks(1), desks(2),
    ]),
  },
  {
    id: 'office-u', use: 'office', shape: 'U', name: 'Office building',
    plan: uShape(OFFICE, 1.3, 0.5, 'Atrium court', [
      { id: 'ground', name: 'Ground floor', back: [['office', 'Post room'], ['meeting', 'Meeting room'], ['office', 'Support desk']], legs: [['lobby', 'Reception'], ['office', 'Client services']] },
      courtDesks(1), courtDesks(2),
    ]),
  },
];
