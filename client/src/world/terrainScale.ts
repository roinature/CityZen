import { DEFAULT_TERRAIN_SCALE, TRUE_TERRAIN_SCALE } from '@cityzen/shared';

/**
 * World units per metre of elevation for this session.
 *
 * Until roads, vehicles and props follow the ground, towns draw flat
 * (DEFAULT_TERRAIN_SCALE). For development, `?terrain` raises the ground at
 * true scale and `?terrain=2` at twice true scale. Read once at startup,
 * because the app rewrites the URL as players move between towns.
 */
const scale = (() => {
  if (typeof location === 'undefined') return DEFAULT_TERRAIN_SCALE;
  const raw = new URLSearchParams(location.search).get('terrain');
  if (raw === null) return DEFAULT_TERRAIN_SCALE;
  const factor = raw === '' ? 1 : Number(raw);
  return Number.isFinite(factor) && factor > 0 ? factor * TRUE_TERRAIN_SCALE : DEFAULT_TERRAIN_SCALE;
})();

export function terrainScale(): number {
  return scale;
}
