import type { PlacedBuilding } from '../types/building.js';
import type { Grid } from '../types/grid.js';
import type { TilePosition } from '../types/world.js';
import { applySiteTerrain } from '../terrain/sites.js';
import { createEmptyGrid, levelRoadTerrain, setGridBuilding } from './placement.js';

/**
 * A town's grid rebuilt from its buildings, for a town loaded from storage:
 * its site's land, levelled again under and beside its roads and rail tracks
 * as placing them did, with every building in its slot. Ground levelled by a
 * road since demolished is not stored, so it comes back steep.
 */
export function rebuildCityGrid(
  buildings: readonly PlacedBuilding[],
  siteId?: string | null,
  tile?: TilePosition | null,
): Grid {
  const grid = createEmptyGrid();
  applySiteTerrain(grid, siteId, tile);
  for (const building of buildings) {
    levelRoadTerrain(grid, building.position, building.type, building.orientation);
    setGridBuilding(grid, building);
  }
  return grid;
}
