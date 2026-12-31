import {
  DEFAULT_CULTURE_ID,
  formatCalendarYear,
  formatLocationRestriction,
  isSiteAllowedForCulture,
  type CultureConfig,
  type EarthSite,
} from '@cityzen/shared';
import { resolveDlcCatalog, type DlcCatalogEntry } from './dlcCatalogData.js';

export interface EraOption {
  id: string;
  name: string;
  /** Year and era, e.g. "140 BC · Before Roman Rule". */
  era: string;
  description: string;
  /** Set when the era cannot be founded at the chosen site, e.g. "Ethiopia only". */
  lockedReason?: string;
  /** Catalog entry holding the artwork; absent for Modern. */
  art?: DlcCatalogEntry;
}

/** The eras to offer at a site: those that can be founded there first, then the locked ones. */
export function eraOptions(cultures: readonly CultureConfig[], site?: EarthSite): EraOption[] {
  const art = new Map(resolveDlcCatalog(cultures).map(item => [item.mounted?.id, item.entry]));
  const options = cultures.map((c): EraOption => {
    const dated = c.startYear !== undefined;
    return {
      id: c.id,
      // The era line already gives the year, so "Edo Japan (1603)" need not repeat it.
      name: dated ? c.name.replace(/\s*\(\d+\)$/, '') : c.name,
      era: [dated ? formatCalendarYear(1, c.startYear) : '', c.eraLabel].filter(Boolean).join(' · '),
      description: c.description ?? '',
      lockedReason: !site || isSiteAllowedForCulture(site, c)
        ? undefined
        : `${formatLocationRestriction(c.allowedLocations)} only`,
      art: c.id === DEFAULT_CULTURE_ID ? undefined : art.get(c.id),
    };
  });
  return [...options.filter(o => !o.lockedReason), ...options.filter(o => o.lockedReason)];
}
