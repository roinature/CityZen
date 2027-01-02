import { DEFAULT_CULTURE_ID, formatCalendarYear, type CultureConfig } from '@cityzen/shared';

export interface DlcCatalogEntry {
  /** Base culture id (matches either exact `c.id` or suffix `:<id>` when mounted from a cart). */
  id: string;
  name: string;
  eraLabel: string;
  /** Unknown for a registry pack that says nothing of its era until it is installed. */
  startYear?: number;
  currencySymbol: string;
  tagline: string;
  description: string;
  badge?: 'NEW' | 'FEATURED';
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

/** The base game, shown at the head of the DLC page. Not a DLC, so it is neither listed nor counted with them. */
export const MODERN_ENTRY: DlcCatalogEntry = {
  id: DEFAULT_CULTURE_ID,
  name: 'Modern City',
  eraLabel: 'Present Day',
  currencySymbol: '$',
  tagline: 'Build the City of Today',
  description:
    'Grow a contemporary city from its first street to a glass skyline, with zoned neighbourhoods, full utilities and public services, and every modern way to get around. Included with CityZen, with nothing to install.',
  cartFilename: '',
  accent: '#3e708a',
  swatches: ['#3e708a', '#79bee0', '#6da35b', '#f0ede1'],
  stats: ['Base Game', 'Every Site on Earth', '$ Dollars'],
  highlights: [
    'Residential, commercial and industrial zones that grow from low to high density',
    'Solar, wind, coal and nuclear power, with water, sewage, police, fire, health and education',
    'Highways, buses, electrified rail, ferries, harbors and airports',
  ],
  previewImage: 'dlc-previews/modern.jpg',
  emblem: 'custom',
};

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
    stats: ['25 3D Models', '7 Chariots & Carts', '2 Nile Vessels', 'Db Deben'],
    highlights: [
      'Great Pyramid of Giza, Step Pyramid of Djoser, Great Sphinx & Sun Temple of Ra',
      'Nile irrigation canals and Sakia water wheels replace modern power grids and sewers',
      'Royal Solar Barques, Papyrus Freighters, Pharaoh Chariots & Medjay Patrols',
      'Camels to ride from the horse farms, and a camel-drawn caravan wagon to drive',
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
  {
    id: 'cyberpunk-2099',
    name: 'Cyberpunk 2099',
    eraLabel: 'Neon Megalopolis',
    startYear: 2099,
    currencySymbol: '₵',
    tagline: 'Rule the Rain-Slicked Neon Skyline',
    description:
      'Raise a rain-slicked 2099 neon megalopolis of obsidian megacorp monoliths, holographic nexus spires, capsule-stack arcologies, maglev shuttles, and hydrofoil ferries.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-cyberpunk-2099.cart.png',
    accent: '#27476e',
    swatches: ['#1a1e26', '#27476e', '#3df0ff', '#e048b8'],
    stats: ['26 3D Models', '7 Cyber Vehicles', '2 High-Tech Vessels', '₵ Credits'],
    highlights: [
      'Megacorp HQ, Holo Nexus Tower, Skybridge Hab Towers, Hover Arena & Neon Zen Plaza',
      'Neon Spinner, Cyber Coupe, Auto Cab, Mag Shuttle, Enforcer Cruiser & Plasma Fire Rig',
      'Hydrofoil Ferries & Stealth Yachts cruising a neon-lit futuristic waterfront',
    ],
    previewImage: 'dlc-previews/cyberpunk-2099.jpg',
    emblem: 'custom',
  },
  {
    id: 'art-deco-1920s',
    name: '1920s Art Deco Metropolis',
    eraLabel: 'Roaring Twenties',
    startYear: 1925,
    currencySymbol: '$',
    tagline: 'Jazz, Brass & Skyscraping Ambition',
    description:
      'Build a soaring 1925 Art Deco metropolis of stepped limestone and brass skyscrapers, glowing jazz palaces, vintage touring sedans, yellow Checker cabs, and transatlantic liners.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-art-deco-1920s.cart.png',
    accent: '#9a7b45',
    swatches: ['#e4d9c3', '#c8a352', '#34373d', '#4c7852'],
    stats: ['26 3D Models', '7 Vintage Vehicles', '2 Ocean Vessels', '$ Dollars'],
    highlights: [
      'Art Deco Crowned Spire, Municipal Building, Jazz Palace & Cinema, Fine Arts Museum & Ballpark',
      '1920s Checker Taxicabs, Gatsby Roadsters, Touring Sedans, Coach Buses & Brass Fire Engines',
      'Four-Funnel Transatlantic Ocean Liners & Mahogany Luxury Runabouts',
    ],
    previewImage: 'dlc-previews/art-deco-1920s.jpg',
    emblem: 'custom',
  },
  {
    id: 'wild-west',
    name: 'Wild West Frontier',
    eraLabel: 'Wild West',
    startYear: 1875,
    currencySymbol: '$',
    tagline: 'Stake a Boomtown on the Frontier',
    description:
      'Stake a boomtown on the 1870s American Frontier with false-front main streets, steam railroads, stagecoaches, wooden water towers, gold mines, and sternwheel riverboats.',
    cartFilename: 'cityzen-culture-wild-west.cart.png',
    accent: '#9e6c44',
    swatches: ['#a88762', '#9e6c44', '#8f4934', '#d6bd98'],
    stats: ['24 3D Models', '5 Wagons & Coaches', '2 Riverboats', '$ Dollars'],
    highlights: [
      'Grand Saloon & Hotel, Frontier Bank, Sheriff’s Office, Gold Mine & Stamp Mill & Little Red Schoolhouse',
      'Conestoga Covered Wagons, Concord Stagecoaches, Buckboards & Sheriff Patrol Buggies',
      'Mississippi Sternwheel Paddle Steamers & Frontier River Flatboats',
      'A Steam Dynamo House to bring electric light to Main Street',
    ],
    previewImage: 'dlc-previews/wild-west.jpg',
    emblem: 'custom',
  },
  {
    id: 'edo-japan',
    name: 'Edo Japan (1603)',
    eraLabel: 'Edo Period',
    startYear: 1603,
    currencySymbol: '両',
    tagline: 'Shape a Tokugawa Castle Town',
    description:
      'Build Tokugawa-era castle towns with cedar machiya townhouses, multi-tiered Tenshukaku keeps, vermilion Torii shrines, sakura gardens, palanquins, and wooden river sampans.',
    cartFilename: 'cityzen-culture-edo-japan.cart.png',
    accent: '#a83c32',
    swatches: ['#efe7d6', '#a83c32', '#6e8651', '#3b3530'],
    stats: ['23 3D Models', '4 Traditional Vehicles', '2 Wooden Vessels', '両 Ryō'],
    highlights: [
      'Edo Castle (Tenshukaku), Five-Story Pagoda, Shinto Shrine, Kabuki-za Theater & Sakura Bamboo Garden',
      'Kago Palanquins, Daihachiguruma Handcarts, Gissha Ox Carriages & Jinrikisha',
      'Wasen River Sampans & Sengokubune Wooden Merchant Ships',
    ],
    previewImage: 'dlc-previews/edo-japan.jpg',
    emblem: 'custom',
  },
  {
    id: 'polynesian-island',
    name: 'Polynesian Island',
    eraLabel: 'Wayfinder Age',
    startYear: 1350,
    currencySymbol: '◈',
    tagline: 'Voyage Across Turquoise Lagoons',
    description:
      'Found a Wayfinder Age island village of thatched palm hales on stilts, a basalt marae council hall, a moai sanctuary, luau pavilions, and double-hulled voyaging catamarans.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-polynesian-island.cart.png',
    accent: '#238a8d',
    swatches: ['#238a8d', '#4f9a45', '#d9c49a', '#8a5a34'],
    stats: ['24 3D Models', '5 Island Carts', '2 Voyaging Canoes', '◈ Cowrie'],
    highlights: [
      'Marae Council Hall, Moai Sanctuary, Luau Pavilion, Lagoon Stilt Houses & Palm & Tiki Groves',
      'Bamboo Handcarts, Coconut Ox Carts, Tapa Trade Wagons & Water-Gourd Carts',
      'Double-Hulled Voyaging Catamarans & Outrigger Canoes across reef lagoons',
    ],
    previewImage: 'dlc-previews/polynesian-island.jpg',
    emblem: 'custom',
  },
  {
    id: 'medieval-europe',
    name: 'Medieval Europe',
    eraLabel: 'High Middle Ages',
    startYear: 1200,
    currencySymbol: '£',
    tagline: 'Raise Keeps & Gothic Cathedrals',
    description:
      'Raise a fortified High Middle Ages realm of crenellated stone keeps, soaring Gothic cathedrals, half-timbered guildhouses, bustling market crosses, and Hanseatic cogs.',
    cartFilename: 'cityzen-culture-medieval-europe.cart.png',
    accent: '#6b5e4c',
    swatches: ['#9e9788', '#6b5e4c', '#6e8a52', '#8c3b32'],
    stats: ['61 3D Models', '5 Carts & Carriages', '2 Medieval Ships', '£ Pounds'],
    highlights: [
      'Stone Keep & Curtain Castle, Gothic Cathedral, Cloistered Abbey, Guild Market Cross & Jousting Tilt-Yard',
      'Gilded Noble Carriages, Medieval Ox Carts, Hay Wagons & Town Watch Patrol Carts',
      'Hanseatic Medieval Cogs & Wooden River Cargo Barges',
    ],
    previewImage: 'dlc-previews/medieval-europe.jpg',
    emblem: 'custom',
  },
  {
    id: 'viking-norse',
    name: 'Viking Norse Coast',
    eraLabel: 'Viking Age',
    startYear: 900,
    currencySymbol: 'kr',
    tagline: 'Chart the Fjord & Launch the Longships',
    description:
      'Found a Viking Age fjord settlement of turf-roofed timber longhouses, a jarl’s great hall, a tiered stave church, runestone groves, and dragon-prowed longships on the fjord.',
    cartFilename: 'cityzen-culture-viking-norse.cart.png',
    accent: '#4a6274',
    swatches: ['#4a6274', '#5a4632', '#5f7a45', '#a6382e'],
    stats: ['24 3D Models', '5 Carts & Sledges', '2 Norse Ships', 'kr Krónur'],
    highlights: [
      'Jarl’s Great Hall, Tiered Stave Church, Mead Hall, Thing Assembly, Huskarl Watchtower & Runestone Grove',
      'Norse Ox Carts, Timber Sledges, Merchant Wagons & Huskarl Patrol Carts',
      'Dragon-Prowed Viking Longships & Norse Knarr Trading Vessels',
    ],
    previewImage: 'dlc-previews/viking-norse.jpg',
    emblem: 'custom',
  },
  {
    id: 'tibetan-plateau',
    name: 'Tibetan Plateau (1645)',
    eraLabel: 'Ganden Phodrang Era',
    startYear: 1645,
    currencySymbol: 'Tk',
    tagline: 'Raise a Palace Below the Snow Line',
    description:
      'Grow a high-valley town of whitewashed stone, gilded temple roofs and prayer flags. The streets have no wheels: pack yaks, ponies, porters and hide boats do the carrying, and snow lies on the peaks above.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-tibetan-plateau.cart.png',
    accent: '#7d2622',
    swatches: ['#f2ece0', '#7d2622', '#e3ab35', '#2f66b0'],
    stats: ['49 3D Models', '11 Yaks, Ponies & Porters', '2 River Boats', 'Tk Tangka'],
    highlights: [
      'Potala Palace, Dzong Fortress, Golden-Roofed Temple, Great Chorten, Monastic University & Horse-Racing Ground',
      'Walking yak caravans, riding ponies, sedan chairs and tea porters',
      'Alpine climate with a snow line, 18 sourced history facts and the scenario “Lhasa, 1645”',
    ],
    previewImage: 'dlc-previews/tibetan-plateau.jpg',
    emblem: 'custom',
  },
  {
    id: 'ming-china',
    name: 'Ming China (1405)',
    eraLabel: 'Ming Dynasty',
    startYear: 1405,
    currencySymbol: '文',
    tagline: 'Launch the Greatest Fleet of Its Age',
    description:
      'Build a canal town of white walls and black tiles under the Yongle emperor. Raise golden palace roofs and a tower of porcelain, fire the dragon kilns, and send the treasure fleet out to sea.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-ming-china.cart.png',
    accent: '#b3261e',
    swatches: ['#f1ece0', '#b3261e', '#e0ab36', '#2f63a8'],
    stats: ['52 3D Models', '12 Carts, Sedans & Riders', '3 Boats & Ships', '文 Cash Coins'],
    highlights: [
      'Imperial palace, porcelain tower, examination school, opera stage, canal quays and treasure-ship harbor',
      'Mule carts, sedan chairs, porters, river sampans and an ocean-going treasure ship',
      '15 sourced history facts and a scenario that starts in the year of the first treasure voyage',
    ],
    previewImage: 'dlc-previews/ming-china.jpg',
    emblem: 'custom',
  },
  {
    id: 'ancient-india',
    name: 'Ancient India (415)',
    eraLabel: 'Age of the Guptas',
    startYear: 415,
    currencySymbol: 'Dn',
    tagline: 'Trade, Temples and a Zero',
    description:
      'Grow a trading city of the Deccan in the golden age of ancient India, with temple towers and white stupas, painted caves, a great university, royal elephants, and ships that carry pepper and cotton across the ocean.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-ancient-india.cart.png',
    accent: '#b5482a',
    swatches: ['#f3e6cc', '#b5482a', '#e39a2b', '#1f7a78'],
    stats: ['50 3D Models', '11 Bullock Carts, Riders & Elephants', '3 Boats & Ships', 'Dn Dinara'],
    highlights: [
      'Great stupa, painted caves, stepwell, great monastery university and House of Healing',
      'Zebu bullock carts, a horse chariot, palanquins and a painted royal elephant',
      'Tropical climate, 16 sourced history facts and a scenario set in the Gupta age',
    ],
    previewImage: 'dlc-previews/ancient-india.jpg',
    emblem: 'custom',
  },
  {
    id: 'maya-aztec-inca',
    name: 'Maya, Aztec & Inca (1450)',
    eraLabel: 'Ancient Americas',
    startYear: 1450,
    currencySymbol: 'Cc',
    tagline: 'Three Worlds Without a Wheel',
    description:
      'Three great civilisations of the Americas in one pack: Maya pyramids and painted books, Aztec garden islands and markets, Inca stonework and rope bridges. Porters, litters, llamas and canoes do the carrying.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-maya-aztec-inca.cart.png',
    accent: '#a63a28',
    swatches: ['#eee4cf', '#a63a28', '#ef8f1e', '#3b93a6'],
    stats: ['50 3D Models', '11 Llamas, Litters & Porters', '3 Canoes & Reed Boats', 'Cc Cacao Beans'],
    highlights: [
      'Great Twin Temple, Pyramid of the Feathered Serpent, ball court, Golden Enclosure and grass-rope bridge',
      'Llama trains, a golden royal litter, chasqui runners and eagle warriors',
      '18 sourced history facts and two scenarios: “The Island City, 1450” in Mexico and “Pachacuti’s Valley, 1450” in Peru',
    ],
    previewImage: 'dlc-previews/maya-aztec-inca.jpg',
    emblem: 'custom',
  },
  {
    id: 'imperial-ethiopia',
    name: 'Imperial Ethiopia (1889)',
    eraLabel: 'Ethiopian Empire',
    startYear: 1889,
    currencySymbol: 'Br',
    tagline: 'A New Flower in the Hills',
    description:
      'Build Menelik II’s new capital in the highlands, with coffee caravans, papyrus boats and Saturday markets, beside the stelae of Aksum, the rock churches of Lalibela and the castles of Gondar.',
    badge: 'NEW',
    cartFilename: 'cityzen-culture-imperial-ethiopia.cart.png',
    accent: '#2f6b3c',
    swatches: ['#f1e9d8', '#2f8a45', '#f2c230', '#c8322a'],
    stats: ['48 3D Models', '11 Mules, Donkeys, Horses & Oxen', '2 Papyrus Boats & a Dhow', 'Br Birr'],
    highlights: [
      'Menelik’s Gebbi, Rock-Hewn Church, Fasil’s Castle, Aksum Stele, Harar’s walls and Jan Meda field',
      'Coffee and salt caravans, the emperor’s mule and long-horned oxen',
      '18 sourced history facts and the scenario “New Flower, 1889”, through famine to the victory at Adwa',
    ],
    previewImage: 'dlc-previews/imperial-ethiopia.jpg',
    emblem: 'custom',
  },
];

/** Models that join the modern city rather than start an era, so it is offered with the base game instead of among the eras. */
export const MODERN_EXTRAS_ID = 'modern-extras';
export function modernExtrasItem(registryCarts: readonly RegistryCartEntry[]): ResolvedDlcCatalogItem {
  return {
    entry: { ...MODERN_ENTRY, id: MODERN_EXTRAS_ID, name: 'Modern Extras', cartFilename: `dlc/cityzen/cityzen-culture-${MODERN_EXTRAS_ID}.cart.png` },
    registryCart: registryCarts.find(cart => registryBaseId(cart) === MODERN_EXTRAS_ID),
  };
}

export interface RegistryCartEntry {
  id: string;
  title: string;
  version?: string;
  kind?: string;
  extends?: string;
  description?: string;
  tags?: readonly string[];
  path: string;
  size?: number;
}

export interface ResolvedDlcCatalogItem {
  entry: DlcCatalogEntry;
  /** The mounted CultureConfig when this DLC is currently loaded in cultureRegistry. */
  mounted?: CultureConfig;
  /** Matching entry from the live CityZen Carts registry index, when loaded. */
  registryCart?: RegistryCartEntry;
}

/** Preview artwork for DLCs discovered through installed cultures or the carts registry. */
const DISCOVERED_DLC_PREVIEWS: readonly string[] = [
  'ancient-greece',
  'before-the-kings',
  'early-israel-1933-1950',
  'hasmonean-crossroads',
  'islamic-golden-age',
  'kingdom-of-israel',
  'occupied-europe',
  'second-temple-days',
];

/** Matches a catalog base id (e.g. "ww2-times") against a mounted culture id (e.g. "dev-ww2-times:ww2-times"). */
export function matchesCultureBaseId(cultureId: string, baseId: string): boolean {
  return cultureId === baseId || cultureId.endsWith(`:${baseId}`);
}

function registryBaseId(cart: RegistryCartEntry): string {
  return cart.id.replace(/^cityzen-culture-/, '');
}

/**
 * Combines the official promoted Era DLC catalog with all currently mounted cultures
 * and optional live entries from the CityZen Carts registry (`index.json`),
 * attaching live mount status and appending any extra registry/community DLCs.
 */
export function resolveDlcCatalog(
  mountedCultures: readonly CultureConfig[],
  registryCarts: readonly RegistryCartEntry[] = [],
): ResolvedDlcCatalogItem[] {
  const nonModern = mountedCultures.filter(c => c.id !== DEFAULT_CULTURE_ID);
  const cityzenRegistryDlcs = registryCarts.filter(
    c => c.kind === 'dlc' && (!c.extends || c.extends === 'cityzen') && registryBaseId(c) !== MODERN_EXTRAS_ID,
  );
  const matchedIds = new Set<string>();
  const matchedRegistryIds = new Set<string>();

  const items: ResolvedDlcCatalogItem[] = OFFICIAL_DLC_CATALOG.map(entry => {
    const mounted = nonModern.find(c => matchesCultureBaseId(c.id, entry.id));
    if (mounted) matchedIds.add(mounted.id);
    const registryCart = cityzenRegistryDlcs.find(
      rc => registryBaseId(rc) === entry.id || rc.path.endsWith(`/${entry.cartFilename}`),
    );
    if (registryCart) matchedRegistryIds.add(registryCart.id);
    return { entry, mounted, registryCart };
  });

  for (const rc of cityzenRegistryDlcs) {
    if (matchedRegistryIds.has(rc.id)) continue;
    const baseId = registryBaseId(rc);
    const mounted = nonModern.find(c => matchesCultureBaseId(c.id, baseId));
    if (mounted) matchedIds.add(mounted.id);
    const filename = rc.path.split('/').pop() || `${rc.id}.cart.png`;
    const stats: string[] = [];
    if (rc.version) stats.push(`v${rc.version}`);
    if (rc.size) stats.push(`${(rc.size / (1024 * 1024)).toFixed(1)} MB`);
    if (!stats.length) stats.push('Era DLC Cart');

    items.push({
      mounted,
      registryCart: rc,
      entry: {
        id: baseId,
        name: mounted?.name ?? rc.title,
        eraLabel: mounted?.eraLabel ?? 'Era DLC',
        startYear: mounted?.startYear,
        currencySymbol: mounted?.currencySymbol ?? '$',
        tagline: mounted?.eraLabel ? `${mounted.eraLabel} Expansion` : 'CityZen Carts Registry DLC',
        description: mounted?.description ?? rc.description ?? 'Era DLC pack available in the CityZen Carts registry.',
        cartFilename: filename,
        accent: '#3b6e8c',
        swatches: ['#3b6e8c', '#6cb899', '#d8cdb8', '#2c3e50'],
        stats,
        highlights: [
          rc.tags?.length ? `Tags: ${rc.tags.join(', ')}` : 'Available on CityZen Carts Registry',
        ],
        emblem: 'custom',
      },
    });
  }

  for (const c of nonModern) {
    if (matchedIds.has(c.id)) continue;
    const modelCount = (c.buildings?.length ?? 0) + (c.vehicles?.length ?? 0) + (c.boats?.length ?? 0);
    const stats: string[] = [];
    if (modelCount > 0) stats.push(`${modelCount} 3D Models`);
    if (c.vehicles?.length) stats.push(`${c.vehicles.length} Vehicles`);
    if (c.boats?.length) stats.push(`${c.boats.length} Vessels`);
    if (c.trains?.length) stats.push(`${c.trains.length} Trains`);
    if (c.currencySymbol) stats.push(`${c.currencySymbol} Currency`);
    if (!stats.length) stats.push('Custom Era DLC');

    items.push({
      mounted: c,
      entry: {
        id: c.id,
        name: c.name,
        eraLabel: c.eraLabel ?? 'Custom Era',
        startYear: c.startYear,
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

  for (const item of items) {
    if (item.entry.previewImage) continue;
    const id = DISCOVERED_DLC_PREVIEWS.find(base =>
      matchesCultureBaseId(item.entry.id, base)
      || (item.mounted !== undefined && matchesCultureBaseId(item.mounted.id, base))
    );
    if (id) item.entry.previewImage = `dlc-previews/${id}.jpg`;
  }

  return items;
}

/** "Edo Japan (1603)" without its year, for use where the year is already shown. */
export function nameWithoutYear(name: string): string {
  return name.replace(/\s*\(\d+\)$/, '');
}

/** Oldest era first; packs with no known year come last. */
export function timelineOrder(items: readonly ResolvedDlcCatalogItem[]): ResolvedDlcCatalogItem[] {
  const year = (item: ResolvedDlcCatalogItem) => item.entry.startYear ?? Number.MAX_SAFE_INTEGER;
  return [...items].sort((a, b) => year(a) - year(b));
}
