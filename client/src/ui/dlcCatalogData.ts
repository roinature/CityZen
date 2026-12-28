import { DEFAULT_CULTURE_ID, formatCalendarYear, type CultureConfig } from '@cityzen/shared';

export interface DlcCatalogEntry {
  /** Base culture id (matches either exact `c.id` or suffix `:<id>` when mounted from a cart). */
  id: string;
  name: string;
  eraLabel: string;
  startYear: number;
  currencySymbol: string;
  tagline: string;
  description: string;
  badge?: 'NEW' | 'FEATURED';
  featured?: boolean;
  cartFilename: string;
  /** CSS gradient / accent palette for the card artwork. */
  accent: string;
  swatches: readonly string[];
  stats: readonly string[];
  highlights: readonly string[];
  /** Relative path under public/ to a generated preview illustration, when available. */
  previewImage?: string;
  /** Emblem identifier rendered as fallback when no previewImage is set. */
  emblem: 'abyssal' | 'ww2' | 'egypt' | 'rome' | 'custom';
}

export const OFFICIAL_DLC_CATALOG: readonly DlcCatalogEntry[] = [
  {
    id: 'abyssal-reef',
    name: 'Abyssal Reef Colony',
    eraLabel: 'Deep Sea Age',
    startYear: 2085,
    currencySymbol: '≋',
    tagline: 'Build a Metropolis Beneath the Waves',
    description:
      'Establish a thriving 2085 underwater reef metropolis of translucent titanium biodomes, bioluminescent kelp gardens, pressurized seabed causeways, and mini-submersibles beneath a shimmering ocean ceiling.',
    badge: 'NEW',
    featured: true,
    cartFilename: 'cityzen-culture-abyssal-reef.cart.png',
    accent: '#0d6e8a',
    swatches: ['#06263a', '#0d6e8a', '#32e8ff', '#f5b841'],
    stats: ['25 3D Models', '6 Submersibles', '2 Deep-Sea Vessels', '≋ Credits'],
    highlights: [
      'Ocean Command Dome, Abyssal Spire Beacon, Coral Biodomes, Aqua Theater & Bioluminescent Kelp Gardens',
      'Full underwater atmosphere with shimmering ocean ceiling, volumetric light shafts, plankton & manta rays',
      'Mini-Sub Pods, Glass Bathyspheres, Aqua Shuttle Subs, Warden Patrols, Research & Heavy Cargo Submersibles',
    ],
    previewImage: 'dlc-previews/abyssal-reef.jpg',
    emblem: 'abyssal',
  },
  {
    id: 'ww2-times',
    name: 'WW2 Times',
    eraLabel: 'World War II',
    startYear: 1939,
    currencySymbol: '£',
    tagline: 'Command the 1940s Home Front',
    description:
      'Build a resilient wartime city powered by coal stations and steam railways, defended by Chain Home radar, barrage balloons, and military convoys.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-ww2-times.cart.png',
    accent: '#4f5a3c',
    swatches: ['#4f5a3c', '#8f4e3e', '#6c757d', '#c9a042'],
    stats: ['31 3D Models', '12 Vehicles', '2 Naval Ships', '£ Sterling'],
    highlights: [
      'War Cabinet Hall, Allied War Room Bunker, Chain Home Radar & Victory Gardens with barrage balloons',
      'Full 1940s road fleet: Willys Jeep, Sherman Tank, Half-Track, Double-Decker Bus, Black Cab & AFS Fire Engine',
      'Liberty Cargo Ships & Naval Patrol Corvettes with coal power, steam rail & wartime airfields',
    ],
    previewImage: 'dlc-previews/ww2-times.jpg',
    emblem: 'ww2',
  },
  {
    id: 'age-of-pyramids',
    name: 'Age of Pyramids',
    eraLabel: 'Old Kingdom Egypt',
    startYear: -2560,
    currencySymbol: 'Db',
    tagline: 'Raise Monuments Along the Nile',
    description:
      'Carve golden limestone pyramids, obelisks, and shaded palm oases in Old Kingdom Egypt — thriving on Nile canals with no electricity or sewers needed.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-age-of-pyramids.cart.png',
    accent: '#c99b3b',
    swatches: ['#e3d1a7', '#d9b048', '#2d9ca8', '#1e4e79'],
    stats: ['24 3D Models', '6 Chariots & Carts', '2 Nile Vessels', 'Db Deben'],
    highlights: [
      'Great Pyramid of Giza, Step Pyramid of Djoser, Great Sphinx & Sun Temple of Ra',
      'Nile irrigation canals and Sakia water wheels replace modern power grids and sewers',
      'Royal Solar Barques, Papyrus Freighters, Pharaoh Chariots & Medjay Patrols',
    ],
    previewImage: 'dlc-previews/age-of-pyramids.jpg',
    emblem: 'egypt',
  },
  {
    id: 'imperial-rome',
    name: 'Imperial Rome',
    eraLabel: 'Pax Romana',
    startYear: 117,
    currencySymbol: 'Æ',
    tagline: 'Build the Eternal City',
    description:
      'Construct marble forums, soaring stone aqueducts, and the Colosseum at the height of the Roman Empire, complete with Latin streets and Mediterranean villas.',
    cartFilename: 'cityzen-culture-imperial-rome.cart.png',
    accent: '#9c2f31',
    swatches: ['#8e292b', '#d8cdb8', '#c9a666', '#29a8df'],
    stats: ['37 3D Models', '7 Chariots & Wagons', '2 Galleys', 'Æ Sestertii'],
    highlights: [
      'Colosseum, Temple of Jupiter, Curia Senate House, Thermae Baths & Triumphal Arches',
      'Above-ground stone aqueducts, water wheels, Cloaca Maxima drains & Lex Julia skyline rules',
      'Roman Triremes, Corbita merchant ships, Patrician Carriages & Praetorian Chariots',
    ],
    previewImage: 'dlc-previews/imperial-rome.jpg',
    emblem: 'rome',
  },
];

export interface ResolvedDlcCatalogItem {
  entry: DlcCatalogEntry;
  /** The mounted CultureConfig when this DLC is currently loaded in cultureRegistry. */
  mounted?: CultureConfig;
}

/** Matches a catalog base id (e.g. "ww2-times") against a mounted culture id (e.g. "dev-ww2-times:ww2-times"). */
export function matchesCultureBaseId(cultureId: string, baseId: string): boolean {
  return cultureId === baseId || cultureId.endsWith(`:${baseId}`);
}

/**
 * Combines the official promoted Era DLC catalog with all currently mounted cultures,
 * attaching live mount status and appending any extra community/custom DLCs.
 */
export function resolveDlcCatalog(mountedCultures: readonly CultureConfig[]): ResolvedDlcCatalogItem[] {
  const nonModern = mountedCultures.filter(c => c.id !== DEFAULT_CULTURE_ID);
  const matchedIds = new Set<string>();

  const items: ResolvedDlcCatalogItem[] = OFFICIAL_DLC_CATALOG.map(entry => {
    const mounted = nonModern.find(c => matchesCultureBaseId(c.id, entry.id));
    if (mounted) matchedIds.add(mounted.id);
    return { entry, mounted };
  });

  for (const c of nonModern) {
    if (matchedIds.has(c.id)) continue;
    const modelCount = (c.buildings?.length ?? 0) + (c.vehicles?.length ?? 0) + (c.boats?.length ?? 0);
    const stats: string[] = [];
    if (modelCount > 0) stats.push(`${modelCount} 3D Models`);
    if (c.vehicles?.length) stats.push(`${c.vehicles.length} Vehicles`);
    if (c.boats?.length) stats.push(`${c.boats.length} Vessels`);
    if (c.currencySymbol) stats.push(`${c.currencySymbol} Currency`);
    if (!stats.length) stats.push('Custom Era DLC');

    items.push({
      mounted: c,
      entry: {
        id: c.id,
        name: c.name,
        eraLabel: c.eraLabel ?? 'Custom Era',
        startYear: c.startYear ?? 2000,
        currencySymbol: c.currencySymbol ?? '$',
        tagline: c.eraLabel ? `${c.eraLabel} Expansion` : 'Installed Community DLC',
        description: c.description ?? 'Custom Era DLC cart loaded in CityZen.',
        cartFilename: `${c.id}.cart.png`,
        accent: '#3b6e8c',
        swatches: ['#3b6e8c', '#6cb899', '#d8cdb8', '#2c3e50'],
        stats,
        highlights: [
          c.startYear !== undefined
            ? `Starts in ${formatCalendarYear(1, c.startYear)}`
            : 'Custom simulation era',
        ],
        emblem: 'custom',
      },
    });
  }

  return items;
}
