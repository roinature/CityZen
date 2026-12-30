import { isCityWall, isRailTrack, isRoad, type Heading, type PlacedBuilding } from '../types/building.js';
import { getEffectiveSize } from './placement.js';

/** The widest road, in cells, a gate spans. */
export const MAX_GATE_SPAN = 5;

export interface CityWallCell {
  x: number;
  z: number;
  /** The sides on which the wall goes on, into the next cell of it or a gate. */
  arms: Heading[];
  /** Whether a tower stands here: at corners, ends, junctions, gates, and now and then along a straight. */
  tower: boolean;
}

/** An opening for a road or railway: `span` cells from (x, z) along the wall's `axis`. */
export interface CityWallGate {
  x: number;
  z: number;
  axis: 'x' | 'z';
  span: number;
}

/** Cells between towers along a straight wall. */
const TOWER_EVERY = 6;
const key = (x: number, z: number) => `${x},${z}`;

/**
 * How a town's wall cells join up. Where a road or railway runs through the wall, with wall
 * on both sides of it and the way going on in front and behind, there is a gate over it.
 */
export function layoutCityWalls(buildings: readonly PlacedBuilding[]): { cells: CityWallCell[]; gates: CityWallGate[] } {
  const walls = buildings.filter(b => isCityWall(b.type));
  if (!walls.length) return { cells: [], gates: [] };
  const standing = new Set(walls.map(b => key(b.position.x, b.position.z)));
  const ways = new Set<string>();
  for (const b of buildings) {
    if (!isRoad(b.type) && !isRailTrack(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) ways.add(key(b.position.x + x, b.position.z + z));
  }

  const gates: CityWallGate[] = [];
  const gateArms = new Set<string>();
  for (const { position: { x, z } } of walls) {
    for (const [axis, dx, dz] of [['x', 1, 0], ['z', 0, 1]] as const) {
      let span = 0;
      const through = (i: number) => {
        const gx = x + dx * i, gz = z + dz * i;
        return ways.has(key(gx, gz)) && ways.has(key(gx + dz, gz + dx)) && ways.has(key(gx - dz, gz - dx));
      };
      while (span < MAX_GATE_SPAN && through(span + 1)) span++;
      const end = [x + dx * (span + 1), z + dz * (span + 1)] as const;
      if (!span || !standing.has(key(...end))) continue;
      gates.push({ x: x + dx, z: z + dz, axis, span });
      gateArms.add(`${key(x, z)},${axis === 'x' ? 'E' : 'S'}`);
      gateArms.add(`${key(...end)},${axis === 'x' ? 'W' : 'N'}`);
    }
  }

  const cells = walls.map(({ position: { x, z } }): CityWallCell => {
    let atGate = false;
    const arms = ([['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]] as const).flatMap(([side, dx, dz]) => {
      const gate = gateArms.has(`${key(x, z)},${side}`);
      atGate ||= gate;
      return gate || standing.has(key(x + dx, z + dz)) ? [side] : [];
    });
    const straight = arms.length === 2 && (arms.join('') === 'NS' || arms.join('') === 'EW');
    return { x, z, arms, tower: atGate || !straight || (x + z) % TOWER_EVERY === 0 };
  });
  return { cells, gates };
}
