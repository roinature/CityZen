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
