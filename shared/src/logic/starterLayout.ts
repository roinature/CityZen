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
}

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
 * Where on `edge` a starter street fits: the first of `preferred` (such as a
 * neighbour's border roads) whose street would be on dry land, otherwise the
 * dry position nearest the usual entrance. Null if the whole edge is water.
 */
export function chooseStarterEntrance(grid: Grid, edge: EdgeDirection, preferred: readonly number[] = []): StarterEntrance | null {
  const size = grid.length;
  const usual = getStarterEntranceX(size);
  const dry = (position: number) => position >= 0 && position < size
    && starterStreetCells({ edge, position }, size).every(({ x, z }) => grid[x][z].terrain !== 'water');
  const byDistance = Array.from({ length: size }, (_, i) => i).sort((a, b) => Math.abs(a - usual) - Math.abs(b - usual));
  const position = [...preferred, ...byDistance].find(dry);
  return position === undefined ? null : { edge, position };
}

/**
 * A new town's grid and buildings: its terrain and a short street to extend.
 * The home town's street comes in from the south as it always has; other
 * towns' from `entrance`, or from the edge facing home.
 */
export function createStarterLayout(cityId: string, ownerId: string, siteId?: string, tile?: TilePosition, entrance?: StarterEntrance) {
  const grid = createEmptyGrid();
  applySiteTerrain(grid, siteId, tile);
  const buildings: PlacedBuilding[] = [];
  const start = entrance
    ?? (isHomeTile(tile)
      ? { edge: 'south' as const, position: getStarterEntranceX(DEFAULT_GRID_SIZE) }
      : chooseStarterEntrance(grid, edgeTowardHome(tile!)));
  if (!start) return { grid, buildings };

  // Give the player a short street to extend into the open plot.
  const orientation = start.edge === 'north' || start.edge === 'south' ? 'NS' : 'EW';
  // Lay it from the inner end out, the order the home town's street has always had.
  for (const { x, z } of starterStreetCells(start, DEFAULT_GRID_SIZE).reverse()) {
    const id = start.edge === 'south' ? `${cityId}:starter-street:${z}` : `${cityId}:starter-street:${x}:${z}`;
    buildings.push({
      id,
      type: BuildingType.ROAD_STREET,
      position: { x, z },
      placedBy: ownerId,
      placedAt: 0,
      orientation,
    });
    levelRoadTerrain(grid, { x, z }, BuildingType.ROAD_STREET, orientation);
    grid[x][z].buildingId = id;
  }

  return { grid, buildings };
}
