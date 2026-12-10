import { DEFAULT_GRID_SIZE, hasSiteRegion, isHomeTile, terrainCell, type Grid, type SiteId, type TilePosition } from '@cityzen/shared';

/**
 * A 64×64 picture of one tile's land: green buildable, blue sea, ochre steep,
 * shaded by slope. With `grid`, its terrain (levelled by roads) decides the
 * colours. A tile whose region hasn't loaded yet is drawn flat from `grid`.
 */
export function drawSiteMap(siteId: SiteId, grid?: Grid, tile?: TilePosition) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = DEFAULT_GRID_SIZE;
  const ctx = canvas.getContext('2d')!;
  const x0 = (tile?.tx ?? 0) * DEFAULT_GRID_SIZE;
  const z0 = (tile?.tz ?? 0) * DEFAULT_GRID_SIZE;
  const known = isHomeTile(tile) || hasSiteRegion(siteId);
  let max = 0;
  let min = Infinity;
  let buildable = 0;
  for (let z = 0; z < canvas.height; z++) {
    for (let x = 0; x < canvas.width; x++) {
      const { elevation, east, south, water, steep } = known
        ? terrainCell(siteId, x0 + x, z0 + z)
        : { elevation: 0, east: 0, south: 0, water: false, steep: false };
      const cellTerrain = grid ? grid[x]?.[z]?.terrain : (water ? 'water' : steep ? 'steep' : undefined);
      const isWater = cellTerrain === 'water';
      const isSteep = cellTerrain === 'steep';
      min = Math.min(min, elevation);
      max = Math.max(max, elevation);
      if (!isWater && !isSteep) buildable++;
      const light = Math.max(24, Math.min(73, 51 + (east + south) * 36 + (elevation % 20) / 8));
      ctx.fillStyle = isWater ? '#447f99' : `hsl(${isSteep ? 37 : 91} 27% ${light}%)`;
      ctx.fillRect(x, z, 1, 1);
    }
  }
  return { canvas, min, max, buildable: Math.round(100 * buildable / DEFAULT_GRID_SIZE ** 2) };
}
