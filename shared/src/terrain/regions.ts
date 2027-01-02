import type { EdgeDirection, TilePosition, WorldPosition } from '../types/world.js';

/**
 * A region is the grid of 64×64 tiles around an Earth site that one player
 * can grow into without limit. The site itself is the home tile (0, 0); tx
 * grows east and tz grows south, like grid x and z.
 */
export const HOME_TILE: Readonly<TilePosition> = Object.freeze({ tx: 0, tz: 0 });

/**
 * Radius of the sampled terrain file and the live 5×5 tile window drawn around
 * the active town: 2 gives 5×5 tiles. Expansion itself is not bounded by this.
 */
export const REGION_RADIUS = 2;

export function tileOf(entry: { tile?: TilePosition | null }): TilePosition {
  return entry.tile ?? HOME_TILE;
}

export function isHomeTile(tile?: TilePosition | null): boolean {
  return !tile || (tile.tx === 0 && tile.tz === 0);
}

/** Whether `tile` is a valid region tile coordinate (unbounded integer offsets). */
export function isTileInRegion(tile: TilePosition): boolean {
  return Number.isSafeInteger(tile.tx) && Number.isSafeInteger(tile.tz);
}

/** Identifies one tile of Earth: a town site and its offset. Two towns never share one. */
export function tileKey(siteId: string, tile?: TilePosition | null): string {
  const { tx, tz } = tile ?? HOME_TILE;
  return `${siteId}@${tx},${tz}`;
}

/** Position on the neighbour grid. Sites are 100 apart, so a region never meets another. */
export function tileWorldPosition(site: { position: WorldPosition }, tile?: TilePosition | null): WorldPosition {
  const { tx, tz } = tile ?? HOME_TILE;
  return { wx: site.position.wx + tx, wz: site.position.wz + tz };
}

/** The tile across one edge of another. */
export function neighbourTile(tile: TilePosition | null | undefined, direction: EdgeDirection): TilePosition {
  const { tx, tz } = tile ?? HOME_TILE;
  switch (direction) {
    case 'north': return { tx, tz: tz - 1 };
    case 'south': return { tx, tz: tz + 1 };
    case 'east': return { tx: tx + 1, tz };
    case 'west': return { tx: tx - 1, tz };
  }
}

import { DEFAULT_GRID_SIZE } from '../constants/grid.js';

/**
 * How many 64×64 region tiles a town of `gridSize` cells spans along each axis.
 * Towns up to 64×64 occupy 1×1 tile; 96–128 occupy 2×2; 192 occupies 3×3; 256 occupies 4×4.
 */
export function tileSpanForGridSize(gridSize?: number | null): number {
  const n = typeof gridSize === 'number' && Number.isFinite(gridSize) && gridSize > 0
    ? gridSize
    : DEFAULT_GRID_SIZE;
  return Math.max(1, Math.ceil(n / DEFAULT_GRID_SIZE));
}

/**
 * All region tiles covered by a town anchored at `tile` with side length `gridSize`.
 * The town grows east (+tx) and south (+tz) from its anchor tile.
 */
export function tilesOccupiedByTown(tile?: TilePosition | null, gridSize?: number | null): TilePosition[] {
  const { tx, tz } = tile ?? HOME_TILE;
  const span = tileSpanForGridSize(gridSize);
  const out: TilePosition[] = [];
  for (let dz = 0; dz < span; dz++) {
    for (let dx = 0; dx < span; dx++) {
      out.push({ tx: tx + dx, tz: tz + dz });
    }
  }
  return out;
}

/** True when two towns' occupied region-tile footprints overlap. */
export function townsOverlapTiles(
  aTile: TilePosition | null | undefined,
  aGridSize: number | null | undefined,
  bTile: TilePosition | null | undefined,
  bGridSize: number | null | undefined,
): boolean {
  const a = aTile ?? HOME_TILE;
  const b = bTile ?? HOME_TILE;
  const aSpan = tileSpanForGridSize(aGridSize);
  const bSpan = tileSpanForGridSize(bGridSize);
  return a.tx < b.tx + bSpan && a.tx + aSpan > b.tx && a.tz < b.tz + bSpan && a.tz + aSpan > b.tz;
}

/** True when `targetTile` lies inside an existing town's occupied tile footprint. */
export function isTileOccupiedByCity(
  targetTile: TilePosition | null | undefined,
  cityTile: TilePosition | null | undefined,
  cityGridSize?: number | null,
): boolean {
  return townsOverlapTiles(targetTile, DEFAULT_GRID_SIZE, cityTile, cityGridSize);
}
