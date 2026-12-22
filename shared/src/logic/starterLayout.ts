import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import { BuildingType, type PlacedBuilding } from '../types/building.js';
import type { Grid } from '../types/grid.js';
import { createEmptyGrid, levelRoadTerrain } from './placement.js';

import { applySiteTerrain } from '../terrain/sites.js';
import { isHomeTile } from '../terrain/regions.js';
import type { EdgeDirection, TilePosition } from '../types/world.js';

/** Cells of road a new town starts with, running in from its entrance edge. */
const STARTER_STREET_LENGTH = 9;

/** Where a new town's starter street meets the edge of its grid. */
export interface StarterEntrance {
  edge: EdgeDirection;
  /** Cell along the edge: x on the north and south edges, z on the east and west. */
  position: number;
  /**
   * The road to start with, a plain street when absent. An avenue or highway takes
   * the cells from `position` on, as many as it is wide.
   */
  type?: BuildingType;
}

/** Cells across each starter road. */
const STARTER_WIDTH: Partial<Record<BuildingType, number>> = {
  [BuildingType.ROAD_DIRT]: 1,
  [BuildingType.ROAD_STREET]: 1,
  [BuildingType.ROAD_AVENUE]: 2,
  [BuildingType.ROAD_HIGHWAY]: 3,
};

export function getStarterEntranceX(gridSize: number): number {
  return Math.floor(gridSize * 0.56);
}

export function isStarterEntranceRoad(building: PlacedBuilding, gridSize: number): boolean {
  return building.type === BuildingType.ROAD_STREET
    && building.position.x === getStarterEntranceX(gridSize)
    && building.position.z === gridSize - 1;
}

/** The cells of a starter street, from the edge inwards. */
function starterStreetCells({ edge, position }: StarterEntrance, size: number): Array<{ x: number; z: number }> {
  return Array.from({ length: STARTER_STREET_LENGTH }, (_, i) => {
    switch (edge) {
      case 'north': return { x: position, z: i };
      case 'south': return { x: position, z: size - 1 - i };
      case 'west': return { x: i, z: position };
      case 'east': return { x: size - 1 - i, z: position };
    }
  });
}

/**
 * The edge of a town beyond the home tile that faces home, so a town that is
 * reset still opens towards the rest of its region.
 */
function edgeTowardHome(tile: TilePosition): EdgeDirection {
  if (Math.abs(tile.tx) >= Math.abs(tile.tz)) return tile.tx > 0 ? 'west' : 'east';
  return tile.tz > 0 ? 'north' : 'south';
}

/**
 * The starter roads that would carry on a neighbour's border roads at `positions`,
 * as `types` (plain streets where absent): one for each road, its own type and width.
 */
export function starterEntrancesFor(edge: EdgeDirection, positions: readonly number[], types?: readonly BuildingType[]): StarterEntrance[] {
  const typeAt = new Map<number, BuildingType>();
  positions.forEach((p, i) => {
    if (!typeAt.has(p)) typeAt.set(p, STARTER_WIDTH[types?.[i] as BuildingType] ? types![i] : BuildingType.ROAD_STREET);
  });
  const sorted = [...typeAt.keys()].sort((a, b) => a - b);
  const entrances: StarterEntrance[] = [];
  for (let i = 0; i < sorted.length;) {
    const position = sorted[i];
    const type = typeAt.get(position)!;
    const width = STARTER_WIDTH[type]!;
    let run = 1;
    while (run < width && sorted[i + run] === position + run && typeAt.get(sorted[i + run]) === type) run++;
    // A wide road cut short at the edge carries on as a street.
    entrances.push({ edge, position, ...(run === width && type !== BuildingType.ROAD_STREET ? { type } : {}) });
    i += run === width ? run : 1;
  }
  return entrances;
}

/** Starter track carrying on a neighbour's border track at `rails`, each as its own type. */
export function starterTracksFor(edge: EdgeDirection, rails: readonly number[] = [], types?: readonly BuildingType[]): StarterEntrance[] {
  const seen = new Set<number>();
  return rails.flatMap((position, i) => {
    if (seen.has(position)) return [];
    seen.add(position);
    return [{ edge, position, type: types?.[i] === BuildingType.RAIL_ELECTRIFIED ? BuildingType.RAIL_ELECTRIFIED : BuildingType.RAIL_TRACK }];
  });
}

/**
 * Where on `edge` a starter street fits: the first of `preferred` (such as the roads
 * carrying on a neighbour's border roads) that would be on dry land, otherwise, unless
 * `strict`, the dry position nearest the usual entrance. Null if none fits.
 */
export function chooseStarterEntrance(
  grid: Grid, edge: EdgeDirection, preferred: ReadonlyArray<number | StarterEntrance> = [], strict = false,
): StarterEntrance | null {
  const size = grid.length;
  const usual = getStarterEntranceX(size);
  const dry = (entrance: StarterEntrance) => fits(grid, entrance);
  const wanted = preferred.map(p => typeof p === 'number' ? { edge, position: p } : { ...p, edge });
  const byDistance = strict ? [] : Array.from({ length: size }, (_, i) => i)
    .sort((a, b) => Math.abs(a - usual) - Math.abs(b - usual))
    .map(position => ({ edge, position }));
  return [...wanted, ...byDistance].find(dry) ?? null;
}

/** Whether a starter road or track would be on the grid, on dry land, and off `taken` cells. */
function fits(grid: Grid, entrance: StarterEntrance, taken?: ReadonlySet<string>): boolean {
  const size = grid.length;
  return entrance.position >= 0
    && entrance.position + starterWidth(entrance) <= size
    && starterCells(entrance, size).flat().every(({ x, z }) => grid[x][z].terrain !== 'water' && !taken?.has(`${x},${z}`));
}

function starterWidth(entrance: StarterEntrance): number {
  return STARTER_WIDTH[entrance.type ?? BuildingType.ROAD_STREET] ?? 1;
}

/** Each row of a starter road, from the edge inwards: the cells across it, first the one at `position`. */
function starterCells(entrance: StarterEntrance, size: number): Array<Array<{ x: number; z: number }>> {
  const across = Array.from({ length: starterWidth(entrance) }, (_, i) => starterStreetCells({ edge: entrance.edge, position: entrance.position + i }, size));
  return across[0].map((_, row) => across.map(cells => cells[row]));
}

/**
 * A new town's grid and buildings: its terrain and a short street to extend.
 * The home town's street comes in from the south as it always has; other
 * towns' from `entrance`, or from the edge facing home. `tracks` lay short
 * starter track too, where they fit beside the road; with track and no
 * `entrance`, the town starts with track alone.
 */
export function createStarterLayout(
  cityId: string, ownerId: string, siteId?: string, tile?: TilePosition, entrance?: StarterEntrance,
  tracks: readonly StarterEntrance[] = [],
) {
  const grid = createEmptyGrid();
  applySiteTerrain(grid, siteId, tile);
  const buildings: PlacedBuilding[] = [];
  const start = entrance
    ?? (tracks.length ? null
      : isHomeTile(tile)
        ? { edge: 'south' as const, position: getStarterEntranceX(DEFAULT_GRID_SIZE) }
        : chooseStarterEntrance(grid, edgeTowardHome(tile!)));
  if (start) layStarterRoad(grid, buildings, cityId, ownerId, start);
  // Track goes only where the road is not.
  const taken = new Set(start ? starterCells(start, grid.length).flat().map(({ x, z }) => `${x},${z}`) : []);
  for (const track of tracks) {
    if (fits(grid, track, taken)) layStarterRoad(grid, buildings, cityId, ownerId, track, 'starter-track');
  }
  return { grid, buildings };
}

/** Lay a starter road or track from `start`, from its inner end out. */
function layStarterRoad(
  grid: Grid, buildings: PlacedBuilding[], cityId: string, ownerId: string, start: StarterEntrance, name = 'starter-street',
): void {
  // Give the player a short road to extend into the open plot, the same road as any it carries on.
  const type = start.type ?? BuildingType.ROAD_STREET;
  const orientation = start.edge === 'north' || start.edge === 'south' ? 'NS' : 'EW';
  // Lay it from the inner end out, the order the home town's street has always had.
  for (const row of starterCells(start, DEFAULT_GRID_SIZE).reverse()) {
    const { x, z } = row[0];
    const id = start.edge === 'south' && !start.type ? `${cityId}:${name}:${z}` : `${cityId}:${name}:${x}:${z}`;
    buildings.push({
      id,
      type,
      position: { x, z },
      placedBy: ownerId,
      placedAt: 0,
      orientation,
    });
    levelRoadTerrain(grid, { x, z }, type, orientation);
    for (const cell of row) grid[cell.x][cell.z].buildingId = id;
  }
}
