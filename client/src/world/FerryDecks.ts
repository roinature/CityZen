import * as THREE from 'three';
import { vesselCollision, vesselPoint, type DockedVesselAccess } from './VesselDecks.js';

// Measured from passenger-ferry.pipe, whose constants these mirror. The ferry is double-ended:
// turned half round it is the same ship, so everything here holds from either end.
/** Car deck: open from end to end, three lanes wide. */
export const FERRY_CAR_DECK = .1014;
export const FERRY_LANES = [-.25, 0, .25] as const;
/** Where cars stand in each lane, along the ship. */
export const FERRY_ROWS = [-1.25, -.75, -.25, .25, .75, 1.25] as const;
/** The ramps: hinged at the ends of the car deck and stowed nearly upright. */
export const FERRY_RAMP_HINGE = 1.84;
export const FERRY_RAMP_LENGTH = .34;
export const FERRY_RAMP_STOWED = 72 * Math.PI / 180;
const RAMP_HALF_WIDTH = .39;
const PASSENGER_DECK = .42;
const DECK_BEAMS = .396;
const DECK_END = 1.47;
const RAIL = .53;
const RAIL_THICKNESS = .008;
/** Solid height of rails and side plating: more than a car can climb, whatever their drawn height. */
const GUARD = .11;
const HOUSE_LENGTH = 1;
const HOUSE_WIDTH = .27;
/** The stair by the bow, on the +Z side; the other is the same turned half round. */
const STAIR = { x0: .4, x1: .9, z0: .4, z1: .535 };

/** Where a passenger stands, in the ferry's own frame: along, across, and the deck's height. */
export interface FerryDeckSpot {
  along: number;
  across: number;
  y: number;
}

/** At the rail of the open deck over the bow, to one side of its flagstaff. */
export const FERRY_VIEW_SPOT: FerryDeckSpot = { along: 1.34, across: .22, y: PASSENGER_DECK };

/** A point in the ferry's own frame: along it and across it. */
export function ferryLocal(x: number, z: number, ferry: { x: number; z: number; yaw: number }): [number, number] {
  const fx = Math.cos(ferry.yaw), fz = -Math.sin(ferry.yaw);
  const dx = x - ferry.x, dz = z - ferry.z;
  return [dx * fx + dz * fz, -dx * fz + dz * fx];
}

/** How far a point is from the ferry's side; 0 aboard. */
export function ferryDistance(x: number, z: number, ferry: { x: number; z: number; yaw: number }): number {
  const [along, across] = ferryLocal(x, z, ferry);
  return Math.hypot(Math.max(0, Math.abs(along) - FERRY_RAMP_HINGE), Math.max(0, Math.abs(across) - RAIL));
}

/** Where on the passenger deck someone at (x, z) stands once the ferry sails; null for someone not aboard. */
export function ferryDeckSpot(x: number, z: number, ferry: { x: number; z: number; yaw: number }): FerryDeckSpot | null {
  const [along, across] = ferryLocal(x, z, ferry);
  if (Math.abs(along) > DECK_END || Math.abs(across) > RAIL) return null;
  const end = Math.sign(along) || 1, side = Math.sign(across) || 1;
  if (Math.abs(along) > HOUSE_LENGTH + .05) {
    return { along: end * THREE.MathUtils.clamp(Math.abs(along), 1.16, 1.4), across: THREE.MathUtils.clamp(across, -.46, .46), y: PASSENGER_DECK };
  }
  // Beside the house, clear of it and of the rail round the stair.
  return { along, across: side * .335, y: PASSENGER_DECK };
}

/** A spot on the quay the ramp comes down on. */
export function ferryRampLanding(x: number, z: number, yaw: number): [number, number] {
  return vesselPoint(x, z, yaw, FERRY_RAMP_HINGE + FERRY_RAMP_LENGTH + .06, 0);
}

/** Angle of the lowered bow ramp above the horizontal, for its tip to rest on a quay at `quay` above the ferry's base. */
export function ferryRampAngle(quay: number): number {
  return Math.asin(THREE.MathUtils.clamp((quay + .004 - FERRY_CAR_DECK) / FERRY_RAMP_LENGTH, -.6, .6));
}

/** Height of what a car or walker is on, above the ferry's base: car deck, lowered bow ramp, then the quay. */
export function ferryRoadHeight(along: number, quay: number): number {
  const tip = FERRY_RAMP_HINGE + FERRY_RAMP_LENGTH;
  if (along <= FERRY_RAMP_HINGE) return FERRY_CAR_DECK;
  if (along >= tip) return quay;
  return THREE.MathUtils.lerp(FERRY_CAR_DECK, quay, (along - FERRY_RAMP_HINGE) / FERRY_RAMP_LENGTH);
}

/** The decks and stairs of a moored ferry, with its bow ramp down on the quay. */
export function createDockedFerryAccess(
  x: number, z: number, yaw: number, waterY: number, pierY: number,
): DockedVesselAccess {
  const { base, boxes, add } = vesselCollision(x, z, yaw, waterY);
  const quay = pierY - base;
  /** Everything but the ramp is there twice, the second turned half round. */
  const twice = (x0: number, x1: number, z0: number, z1: number, place: (x0: number, x1: number, z0: number, z1: number, turned: number) => void) => {
    place(x0, x1, z0, z1, 1);
    place(-x1, -x0, -z1, -z0, -1);
  };
  const walls = (x0: number, x1: number, z0: number, z1: number, bottom: number, top: number) =>
    twice(x0, x1, z0, z1, (a, b, c, d) => add(a, b, c, d, top, false, bottom));

  // Car deck. It has no underside, so that cars count it as ground.
  add(-FERRY_RAMP_HINGE, FERRY_RAMP_HINGE, -.55, .55, FERRY_CAR_DECK, true);
  // Side plating, stepping in towards the ends.
  const plating = FERRY_CAR_DECK + GUARD;
  for (const [x0, x1, inner] of [[-1.2, 1.2, .55], [1.2, 1.5, .515], [1.5, 1.7, .465], [1.7, FERRY_RAMP_HINGE, .41]]) {
    walls(x0, x1, inner, inner + .03, FERRY_CAR_DECK - .01, plating);
    if (x0 > 0) walls(-x1, -x0, inner, inner + .03, FERRY_CAR_DECK - .01, plating);
  }
  // The stern ramp stands raised.
  add(-FERRY_RAMP_HINGE - .03, -FERRY_RAMP_HINGE, -.44, .44, .42, false, FERRY_CAR_DECK - .01);

  // Stairs, walled off from the cars on one side and the sea on the other.
  twice(STAIR.x0, STAIR.x1, STAIR.z0, STAIR.z1, (a, b, c, d, turned) =>
    add(a, b, c, d, PASSENGER_DECK, true, FERRY_CAR_DECK - .01, { low: FERRY_CAR_DECK, dirX: -turned, dirZ: 0 }));
  walls(STAIR.x0, STAIR.x1, STAIR.z0 - RAIL_THICKNESS, STAIR.z0, FERRY_CAR_DECK, PASSENGER_DECK + GUARD);
  walls(STAIR.x0, STAIR.x1, STAIR.z1, STAIR.z1 + .015, FERRY_CAR_DECK, PASSENGER_DECK + GUARD);
  walls(STAIR.x1, STAIR.x1 + RAIL_THICKNESS, STAIR.z0 - RAIL_THICKNESS, RAIL, DECK_BEAMS, PASSENGER_DECK + GUARD);

  // Passenger deck, open over the stairs.
  add(-DECK_END, DECK_END, -STAIR.z0, STAIR.z0, PASSENGER_DECK, true, DECK_BEAMS);
  twice(-DECK_END, STAIR.x0, STAIR.z0, .54, (a, b, c, d) => add(a, b, c, d, PASSENGER_DECK, true, DECK_BEAMS));
  twice(STAIR.x1, DECK_END, STAIR.z0, .54, (a, b, c, d) => add(a, b, c, d, PASSENGER_DECK, true, DECK_BEAMS));
  walls(-DECK_END, DECK_END, RAIL, RAIL + RAIL_THICKNESS, DECK_BEAMS, PASSENGER_DECK + GUARD);
  walls(DECK_END, DECK_END + RAIL_THICKNESS, -RAIL, RAIL, DECK_BEAMS, PASSENGER_DECK + GUARD);
  add(-HOUSE_LENGTH, HOUSE_LENGTH, -HOUSE_WIDTH, HOUSE_WIDTH, .62, false, DECK_BEAMS);
  for (const side of [-1, 1]) {
    walls(HOUSE_LENGTH, HOUSE_LENGTH + .085, side * .16 - .085, side * .16 + .085, PASSENGER_DECK, PASSENGER_DECK + .08);
  }

  add(FERRY_RAMP_HINGE, FERRY_RAMP_HINGE + FERRY_RAMP_LENGTH, -RAMP_HALF_WIDTH, RAMP_HALF_WIDTH, Math.max(FERRY_CAR_DECK, quay), true, undefined,
    { low: Math.min(FERRY_CAR_DECK, quay), dirX: quay >= FERRY_CAR_DECK ? 1 : -1, dirZ: 0 });

  // The ramp is the ship's own, so there is nothing more to draw.
  const group = new THREE.Group();
  group.name = 'ferry-access';
  return { group, boxes, pierY, dispose() { group.removeFromParent(); } };
}
