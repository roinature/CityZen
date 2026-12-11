import { buildHeightField, hasSiteRegion, type HeightField, type SiteId, type TilePosition } from '@cityzen/shared';

/** Enough for a whole region at two terrain heights, so moving the slider back and forth costs nothing. */
const MAX_FIELDS = 64;
const fields = new Map<string, HeightField>();

/**
 * The ground of one tile of a site, built once and shared by everything that
 * draws or stands on it (Terrain, RegionView, the edge roads). A tile's edges
 * change when its region loads (see tileCornerElevations), so that is part of
 * what it is kept by.
 */
export function tileField(siteId: SiteId, tile: TilePosition, scale: number): HeightField {
  const key = `${siteId}@${tile.tx},${tile.tz}@${scale}@${hasSiteRegion(siteId)}`;
  let field = fields.get(key);
  if (field) {
    // Most recently used last, so the oldest goes first.
    fields.delete(key);
  } else {
    field = buildHeightField(siteId, tile, { scale });
    if (fields.size >= MAX_FIELDS) fields.delete(fields.keys().next().value!);
  }
  fields.set(key, field);
  return field;
}
