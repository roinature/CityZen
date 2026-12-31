import {
  DEFAULT_CULTURE_ID,
  formatCalendarYear,
  formatLocationRestriction,
  isSiteAllowedForCulture,
  type CultureConfig,
  type EarthSite,
} from '@cityzen/shared';
import { resolveDlcCatalog } from './dlcCatalogData.js';
import type { PreviewArt } from './dlcPreviewArt.js';

/** Modern is the base game, so it has no catalog entry to take a picture from. */
const MODERN_ART: PreviewArt = {
  name: 'Modern',
  accent: '#3e708a',
  previewImage: 'dlc-previews/modern.jpg',
  emblem: 'custom',
};

export interface EraOption {
  id: string;
  name: string;
  /** Year and era, e.g. "140 BC · Before Roman Rule". */
  era: string;
  description: string;
  /** The era cannot be founded at the chosen site. */
  locked: boolean;
  /** Where the era is limited to, e.g. "Ethiopia only". Always set when locked. */
  note?: string;
  /** The era's picture; absent for "All eras", which shows a globe. */
  art?: PreviewArt;
}

function regionNote(culture: CultureConfig): string | undefined {
  const region = formatLocationRestriction(culture.allowedLocations);
  return region ? `${region} only` : undefined;
}

/** The map filter's choices: any era, then each one with the region it is limited to. */
export function eraFilterOptions(cultures: readonly CultureConfig[], allId: string): EraOption[] {
  const notes = new Map(cultures.map(c => [c.id, regionNote(c)]));
  return [
    { id: allId, name: 'All eras', era: '', description: 'Show every site on Earth.', locked: false },
    ...eraOptions(cultures).map(option => ({ ...option, note: notes.get(option.id) })),
  ];
}

/** The eras to offer at a site: those that can be founded there first, then the locked ones. */
export function eraOptions(cultures: readonly CultureConfig[], site?: EarthSite): EraOption[] {
  const art = new Map(resolveDlcCatalog(cultures).map(item => [item.mounted?.id, item.entry]));
  const options = cultures.map((c): EraOption => {
    const dated = c.startYear !== undefined;
    const locked = site !== undefined && !isSiteAllowedForCulture(site, c);
    return {
      id: c.id,
      // The era line already gives the year, so "Edo Japan (1603)" need not repeat it.
      name: dated ? c.name.replace(/\s*\(\d+\)$/, '') : c.name,
      era: [dated ? formatCalendarYear(1, c.startYear) : '', c.eraLabel].filter(Boolean).join(' · '),
      description: c.description ?? '',
      locked,
      note: locked ? regionNote(c) : undefined,
      art: c.id === DEFAULT_CULTURE_ID ? MODERN_ART : art.get(c.id),
    };
  });
  return [...options.filter(o => !o.locked), ...options.filter(o => o.locked)];
}
