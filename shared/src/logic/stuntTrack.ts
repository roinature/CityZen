import { BuildingType, HEADINGS, type Heading, type PlacedBuilding } from '../types/building.js';
import type { Position } from '../types/grid.js';

/**
 * Stunt-track pieces. Each stands on a one-cell lot and is driven through
 * from the middle of one edge (its entry, behind the way it heads) to the
 * middle of another (its exit). A piece whose entry meets the exit of the
 * piece behind it carries on from that piece's height, so a run of pieces is
 * one continuous track that climbs as it goes.
 */
export const STUNT_TRACK_TYPES = [
  BuildingType.STUNT_STRAIGHT,
  BuildingType.STUNT_CLIMB,
  BuildingType.STUNT_LANDING,
  BuildingType.STUNT_TURN_LEFT,
  BuildingType.STUNT_TURN_RIGHT,
  BuildingType.STUNT_LOOP,
  BuildingType.STUNT_CORKSCREW,
  BuildingType.STUNT_WALL_RIDE,
  BuildingType.STUNT_RAMP,
] as const;
export type StuntType = typeof STUNT_TRACK_TYPES[number];

/** The kicker ramp and every track piece: lots the player points with R. */
export function isStuntPiece(type: BuildingType): type is StuntType {
  return (STUNT_TRACK_TYPES as readonly BuildingType[]).includes(type);
}

export interface StuntPieceShape {
  /** Quarter turns clockwise from the way it is entered to the way it is left. */
  turn: -1 | 0 | 1;
  /** Levels it rises (or falls) from entry to exit. */
  rise: number;
  /** It ends in a lip to fly off: nothing carries on from it. */
  launch?: boolean;
}

export const STUNT_PIECES: Record<StuntType, StuntPieceShape> = {
  [BuildingType.STUNT_STRAIGHT]: { turn: 0, rise: 0 },
  [BuildingType.STUNT_CLIMB]: { turn: 0, rise: 1 },
  [BuildingType.STUNT_LANDING]: { turn: 0, rise: -1 },
  [BuildingType.STUNT_TURN_LEFT]: { turn: -1, rise: 0 },
  [BuildingType.STUNT_TURN_RIGHT]: { turn: 1, rise: 0 },
  [BuildingType.STUNT_LOOP]: { turn: 0, rise: 0 },
  [BuildingType.STUNT_CORKSCREW]: { turn: 0, rise: 0 },
  [BuildingType.STUNT_WALL_RIDE]: { turn: 0, rise: 0 },
  [BuildingType.STUNT_RAMP]: { turn: 0, rise: 0, launch: true },
};

/** Highest level a track climbs to. */
export const MAX_STUNT_LEVEL = 8;

/** One cell's step towards each heading: north is -z, east +x. */
export const HEADING_STEP: Record<Heading, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

/** The way a piece entered heading `heading` is left. */
export function stuntExitHeading(type: StuntType, heading: Heading): Heading {
  return HEADINGS[(HEADINGS.indexOf(heading) + STUNT_PIECES[type].turn + 4) % 4];
}

/** Where a piece stands in its track. */
export interface StuntTrackSlot {
  /** Level of its entry; its exit is `exitLevel`. */
  level: number;
  exitLevel: number;
  /** The way it is entered and the way it is left. */
  heading: Heading;
  exit: Heading;
  /** Ids of the pieces it carries on from and into, if any. */
  prev?: string;
  next?: string;
}

const key = (x: number, z: number) => `${x},${z}`;

/**
 * Every stunt piece's place in its track: which piece feeds it, which it
 * feeds, and the levels it starts and ends at. A piece fed by nothing starts
 * on the ground, except a landing ramp, which starts a level up so it has
 * somewhere to come down from. `headingOf` gives the way a piece the player
 * never turned is entered (a kicker's depends on the road beside it).
 */
export function layoutStuntTrack(
  buildings: readonly PlacedBuilding[],
  headingOf: (b: PlacedBuilding) => Heading = b => b.heading ?? 'N',
): Map<string, StuntTrackSlot> {
  const pieces = buildings.filter(b => isStuntPiece(b.type));
  const at = new Map<string, PlacedBuilding>();
  for (const b of pieces) at.set(key(b.position.x, b.position.z), b);
  const slots = new Map<string, StuntTrackSlot>();
  const headings = new Map<string, Heading>();
  for (const b of pieces) headings.set(b.id, headingOf(b));
  const exitOf = (b: PlacedBuilding) => stuntExitHeading(b.type as StuntType, headings.get(b.id)!);

  // Feeder of each piece: the one behind its entry whose exit points into it.
  const feeder = new Map<string, PlacedBuilding>();
  for (const b of pieces) {
    const heading = headings.get(b.id)!;
    const [dx, dz] = HEADING_STEP[heading];
    const behind = at.get(key(b.position.x - dx, b.position.z - dz));
    if (behind && behind.id !== b.id && !STUNT_PIECES[behind.type as StuntType].launch && exitOf(behind) === heading) {
      feeder.set(b.id, behind);
    }
  }

  const resolving = new Set<string>();
  const place = (b: PlacedBuilding): StuntTrackSlot => {
    const known = slots.get(b.id);
    if (known) return known;
    const shape = STUNT_PIECES[b.type as StuntType];
    const from = feeder.get(b.id);
    resolving.add(b.id);
    // A ring of pieces feeding each other starts where we came in.
    const prev = from && !resolving.has(from.id) ? place(from) : null;
    resolving.delete(b.id);
    const level = prev ? prev.exitLevel : Math.max(0, -shape.rise);
    const slot: StuntTrackSlot = {
      level,
      exitLevel: Math.max(0, Math.min(MAX_STUNT_LEVEL, level + shape.rise)),
      heading: headings.get(b.id)!,
      exit: exitOf(b),
      ...(from ? { prev: from.id } : {}),
    };
    slots.set(b.id, slot);
    return slot;
  };
  for (const b of pieces) place(b);
  for (const [id, from] of feeder) {
    const slot = slots.get(from.id);
    if (slot) slot.next = id;
  }
  return slots;
}

/**
 * The way a piece put at `pos` should head to carry on a track: the exit of
 * an open track end pointing into that cell, or null where none does.
 */
export function stuntSnapHeading(
  buildings: readonly PlacedBuilding[],
  pos: Position,
  headingOf?: (b: PlacedBuilding) => Heading,
  ignoreId?: string,
): Heading | null {
  const others = ignoreId ? buildings.filter(b => b.id !== ignoreId) : buildings;
  const slots = layoutStuntTrack(others, headingOf);
  for (const b of others) {
    const slot = slots.get(b.id);
    if (!slot || slot.next || STUNT_PIECES[b.type as StuntType].launch) continue;
    const [dx, dz] = HEADING_STEP[slot.exit];
    if (b.position.x + dx === pos.x && b.position.z + dz === pos.z) return slot.exit;
  }
  return null;
}
