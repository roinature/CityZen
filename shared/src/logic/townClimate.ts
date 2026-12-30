import { getSite } from '../terrain/sites.js';
import { resolveClimate, type Climate } from '../types/climate.js';
import type { CultureConfig } from '../types/culture.js';

/** The climate a town founded at a site has: its era's or, when the era doesn't ask for one, the site's own. */
export function climateAt(culture: Pick<CultureConfig, 'climate'> | null | undefined, siteId?: string | null): Climate {
  return resolveClimate(culture?.climate ?? getSite(siteId)?.climate);
}
