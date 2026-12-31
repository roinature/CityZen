import type { CityState, WorldCityEntry, WorldState } from '@cityzen/shared';

/**
 * The towns that share a map with the town on screen: those on the same Earth site, or
 * only itself if it has none. The player can own towns on other sites, which aren't drawn.
 */
export function townsOnMap(
  city: Pick<CityState, 'id' | 'siteId'> | null | undefined,
  world: Pick<WorldState, 'cities'> | null | undefined,
): WorldCityEntry[] {
  if (!city) return [];
  return (world?.cities ?? []).filter(town => city.siteId ? town.siteId === city.siteId : town.cityId === city.id);
}
