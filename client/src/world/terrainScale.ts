import { TRUE_TERRAIN_SCALE } from '@cityzen/shared';

/** Terrain height as a percent of true scale: 0 draws towns flat, 100 true, 200 twice as steep. */
export const DEFAULT_TERRAIN_RELIEF = 100;
export const MAX_TERRAIN_RELIEF = 200;

/**
 * For development, `?terrain` forces true scale and `?terrain=2` twice true
 * scale (`?terrain=0` flat), over the player's setting. Read once at startup,
 * because the app rewrites the URL as players move between towns.
 */
const override = (() => {
  if (typeof location === 'undefined') return null;
  const raw = new URLSearchParams(location.search).get('terrain');
  if (raw === null) return null;
  const factor = raw === '' ? 1 : Number(raw);
  return Number.isFinite(factor) && factor >= 0 ? factor : null;
})();

let relief = DEFAULT_TERRAIN_RELIEF;

/** The player's Terrain Height option, in percent. */
export function setTerrainRelief(percent: number): void {
  relief = Number.isFinite(percent) ? Math.min(MAX_TERRAIN_RELIEF, Math.max(0, percent)) : DEFAULT_TERRAIN_RELIEF;
}

/** World units per metre of elevation for the towns drawn now. */
export function terrainScale(): number {
  return (override ?? relief / 100) * TRUE_TERRAIN_SCALE;
}
