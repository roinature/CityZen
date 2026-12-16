import type { CityState } from '@cityzen/shared';
import { METRES_TO_WORLD } from './PipeLayout.js';
import { SIDEWALK, indexRoads } from './RoadSurface.js';

/**
 * Overhead distribution poles, sized in real metres on the same scale as the
 * underground pipes (see PipeLayout): an 11 m pole about 30 cm across at the foot.
 */
export const POLE_HEIGHT = 11 * METRES_TO_WORLD;
export const POLE_RADIUS_BASE = 0.16 * METRES_TO_WORLD;
export const POLE_RADIUS_TOP = 0.11 * METRES_TO_WORLD;
export const POLE_ARM_LENGTH = 2.4 * METRES_TO_WORLD;
export const POLE_ARM_SECTION = 0.12 * METRES_TO_WORLD;
/** Height of the conductors above the pole's foot. */
export const POLE_WIRE_Y = 10.5 * METRES_TO_WORLD;
/** Half the spacing between the two conductors on the crossarm. */
export const POLE_WIRE_OFFSET = 0.9 * METRES_TO_WORLD;

/** South, east, north, west: south and east come first so a pole line keeps to one kerb. */
const SIDES: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** Set back from the kerb, behind the streetlights, so even the inner conductor hangs over the sidewalk. */
const KERB_INSET = SIDEWALK * 0.35;
/** Slid along the kerb, clear of the lamp (0), hydrant (+0.3) and bin (-0.26) spots. */
const ALONG_SHIFT = -0.42;
/** How far to look across a wide road for a kerb. */
const MAX_REACH = 4;

/** Centre line of a road bridge's parapet, from the middle of its tile (see BridgeStructures). */
const PARAPET = 0.468;

/** Name of the pole node in a power line's ghost, which placement moves onto the sidewalk. */
export const POWER_POLE_NODE = 'power-pole';

export type PoleSiter = (x: number, z: number) => { x: number; z: number };

/**
 * Returns where the pole for a power line on tile (x, z) stands, in tile coordinates.
 * Off the road it stands in the middle of its tile; on a road it moves to the
 * nearest sidewalk instead of the carriageway, and on a road bridge to its parapet.
 */
export function createPoleSiter(state: CityState): PoleSiter {
  const roads = indexRoads(state.buildings);
  const size = state.grid.length;
  const road = (cx: number, cz: number) => roads.has(`${cx},${cz}`);
  const water = (cx: number, cz: number) => state.grid[cx]?.[cz]?.terrain === 'water';
  const beside = (cx: number, cz: number) =>
    cx >= 0 && cz >= 0 && cx < size && cz < size && !road(cx, cz);
  const kerbside = (cx: number, cz: number) => beside(cx, cz) && !water(cx, cz);
  return (x, z) => road(x, z) && water(x, z) ? bridgePoleSite(x, z, beside) : poleSite(x, z, road, kerbside);
}

function bridgePoleSite(
  x: number,
  z: number,
  beside: (x: number, z: number) => boolean,
): { x: number; z: number } {
  const cx = x + 0.5;
  const cz = z + 0.5;
  const onParapet = (dx: number, dz: number, reach: number) => {
    const out = reach - 1 + PARAPET;
    return { x: cx + dx * out + Math.abs(dz) * ALONG_SHIFT, z: cz + dz * out + Math.abs(dx) * ALONG_SHIFT };
  };

  for (const [dx, dz] of SIDES) {
    if (beside(x + dx, z + dz)) return onParapet(dx, dz, 1);
  }
  // A junction: the corner where the parapets of two arms meet.
  for (const dx of [1, -1]) {
    for (const dz of [1, -1]) {
      if (beside(x + dx, z + dz)) return { x: cx + dx * PARAPET, z: cz + dz * PARAPET };
    }
  }
  // Inside a wide bridge: the nearest parapet across it.
  for (let reach = 2; reach <= MAX_REACH; reach++) {
    for (const [dx, dz] of SIDES) {
      if (beside(x + dx * reach, z + dz * reach)) return onParapet(dx, dz, reach);
    }
  }
  return { x: cx, z: cz };
}

function poleSite(
  x: number,
  z: number,
  road: (x: number, z: number) => boolean,
  kerbside: (x: number, z: number) => boolean,
): { x: number; z: number } {
  const cx = x + 0.5;
  const cz = z + 0.5;
  if (!road(x, z)) return { x: cx, z: cz };

  const onSide = (dx: number, dz: number, reach: number) => {
    const ax = Math.abs(dz), az = Math.abs(dx);
    const out = reach - 0.5 + KERB_INSET;
    return { x: cx + dx * out + ax * ALONG_SHIFT, z: cz + dz * out + az * ALONG_SHIFT };
  };

  // The kerb right beside the road.
  for (const [dx, dz] of SIDES) {
    if (kerbside(x + dx, z + dz)) return onSide(dx, dz, 1);
  }
  // A junction: the sidewalk on one of its corners.
  for (let d = SIDES.length - 1; d >= 0; d--) {
    const [dx, dz] = SIDES[d];
    const [ax, az] = SIDES[(d + 1) % SIDES.length];
    if (!kerbside(x + dx + ax, z + dz + az)) continue;
    const inset = 0.5 + SIDEWALK * 0.45;
    return { x: cx + (dx + ax) * inset, z: cz + (dz + az) * inset };
  }
  // Inside a wide road: the nearest kerb across it.
  for (let reach = 2; reach <= MAX_REACH; reach++) {
    for (const [dx, dz] of SIDES) {
      if (kerbside(x + dx * reach, z + dz * reach)) return onSide(dx, dz, reach);
    }
  }
  return { x: cx, z: cz };
}
