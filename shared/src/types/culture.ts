import { validateClimate, type ClimatePreset, type CultureClimateConfig } from './climate.js';
import { BuildingType, isCityWall, isMilitaryBuilding } from './building.js';
import { EARTH_SITES, getSite, type EarthSite, type SiteId } from '../terrain/sites.js';
import type { CultureWarfareConfig } from './warfare.js';
import type {
  HistoricalFact,
  HistoricalMission,
  HistoricalScenario,
  HistoricalStoryEvent,
} from './history.js';

export const DEFAULT_CULTURE_ID = 'modern';

export type BuiltinStyleBase = 'classic' | 'mediterranean' | 'nordic' | 'autumn';

/** Hex color number (0xd6c9b0) or CSS hex string ("#d6c9b0"). */
export type CultureColorValue = number | string;

export interface CulturePalette {
  asphalt?: CultureColorValue;
  dirt?: CultureColorValue;
  walk?: CultureColorValue;
  kerb?: CultureColorValue;
  concrete?: CultureColorValue;
  lawn?: CultureColorValue;
  paint?: CultureColorValue;
  centreLine?: CultureColorValue;
  downtown?: CultureColorValue[];
  apartments?: CultureColorValue[];
  shops?: CultureColorValue[];
  houses?: CultureColorValue[];
  industry?: CultureColorValue[];
  flatRoof?: CultureColorValue;
  houseRoofs?: CultureColorValue[];
  leaves?: CultureColorValue[];
  pines?: CultureColorValue[];
}

export type CultureStreetFurnitureStyle = 'modern' | 'roman' | 'lantern' | 'none';

export interface CultureStreetFurnitureConfig {
  style?: CultureStreetFurnitureStyle;
  /** Optional pack-relative .glb/.gltf model for street lamps/lanterns. */
  lampModel?: string;
  /** Optional pack-relative .glb/.gltf model for street benches. */
  benchModel?: string;
  /**
   * Optional pack-relative .glb/.gltf model for street signs (metres, Y-up, bottom at Y=0, centred on X/Z).
   * Name label panel meshes `upper_panel`/`lower_panel` (or `label_upper`/`label_lower`) to auto-fit live
   * street names, or match the default 3.0 m blade layout.
   */
  signModel?: string;
  /** Optional CSS colour for live street-name lettering on street signs (default: '#f0e0b0'). */
  signLabelColor?: string;
  /** When true, omits modern street props (hydrants, bins, bus shelters, newsboxes, etc.). */
  hideModernProps?: boolean;
}

export interface CultureStreetNamesConfig {
  /** Word roots for generated street names (e.g. ["Sakura", "Nihon", ...]). */
  roots: string[];
  /** Prefixes placed before the root (e.g. ["Via", "Cardo"]). */
  prefixes?: string[];
  /** Optional X-axis (east-west) prefixes overriding prefixes. */
  xPrefixes?: string[];
  /** Optional Z-axis (north-south) prefixes overriding prefixes. */
  zPrefixes?: string[];
  /** Suffixes placed after the root (e.g. ["Road", "Lane"] or ["-dōri", "-chō"]). */
  suffixes?: string[];
  /** Optional X-axis (east-west) suffixes overriding suffixes. */
  xSuffixes?: string[];
  /** Optional Z-axis (north-south) suffixes overriding suffixes. */
  zSuffixes?: string[];
  /** Separator between parts (defaults to " "; use "" when suffixes include a hyphen like "-dōri"). */
  separator?: string;
}

export interface CultureWaterworksModels {
  /** Optional pack-relative .glb/.gltf model replacing WATER_PUMP_STATION. */
  pump?: string;
  /** Optional pack-relative .glb/.gltf model replacing WATER_TOWER. */
  tower?: string;
  /** Optional pack-relative .glb/.gltf model replacing WATER_TREATMENT. */
  treatment?: string;
}

export const CITY_WALL_STYLES = ['stone', 'mudbrick', 'timber'] as const;
export type CityWallStyle = typeof CITY_WALL_STYLES[number];

export interface CultureEraRules {
  /** Whether zones require electrical power (default true). */
  requiresPower?: boolean;
  /**
   * With `requiresPower: false`, lets a town have electric light all the same: buildings on a dynamo's grid use
   * it and their people are happier, and the rest get by without (default false).
   */
  optionalPower?: boolean;
  /** Whether zones require piped water (default true). */
  requiresWater?: boolean;
  /** Whether zones require sewage (default true). */
  requiresSewage?: boolean;
  /** Whether modern road vehicles spawn (default true). */
  roadVehicles?: boolean;
  /** Whether boats spawn (default true). */
  boats?: boolean;
  /** Whether rail traffic spawns (default true). */
  railTraffic?: boolean;
  /** Whether air traffic spawns (default true). */
  airTraffic?: boolean;
  /** Whether commercial/downtown building billboards are shown (default true). */
  billboards?: boolean;
  /** Whether water conduits & cisterns render as above-ground Roman stone aqueducts (default false). */
  aqueducts?: boolean;
  /** What this era builds town walls of; without it they cannot be built. */
  cityWalls?: CityWallStyle;
  /** Whether water pump stations render as animated timber & stone water wheels (default false). */
  waterWheels?: boolean;
  /** Whether roads display modern painted lane markings & crosswalks (defaults to true for modern streetFurniture, false for historical styles). */
  roadMarkings?: boolean;
  /** Whether intersections display modern traffic signals (defaults to true for modern streetFurniture, false for historical styles). */
  trafficSignals?: boolean;
  /** Street furniture style ("modern", "roman", "lantern", "none") or detailed config with optional custom lamp/bench GLBs. */
  streetFurniture?: CultureStreetFurnitureStyle | CultureStreetFurnitureConfig;
  /** Optional maximum height (in cell units) for procedural towers & shops (e.g. 1.45 for Roman Lex Julia cap). */
  maxBuildingHeight?: number;
  /** When true, procedural commercial & tower blocks receive pitched roofs from style.houseRoofs instead of flat roofs. */
  pitchedRoofs?: boolean;
  /** Optional C&C-style army, resource gathering, fortifications, and AI raids config. */
  warfare?: CultureWarfareConfig;
}

export interface CultureBuildingOverride {
  label?: string;
  description?: string;
  /** Name of a toolbar icon drawn for historical eras (see client/src/ui/EraIcons.ts). */
  icon?: string;
  disabled?: boolean;
  /** Names of the building's upgrade tiers, in order. Tiers left out keep their usual name; costs and effects never change. */
  upgrades?: Array<{ name: string; description: string }>;
  /** For a dock: 'steps' lets boats run their bows up to it side by side, instead of lying along a pier. */
  landing?: 'steps';
  /** Emoji that marks the building on the explore map, in place of its category's. */
  mapIcon?: string;
}

/** A group of the build toolbar as an era has it. */
export interface CultureToolbarGroup {
  label: string;
  /** Name of a toolbar icon, as in CultureBuildingOverride. */
  icon?: string;
  types: BuildingType[];
}

/** How an era arranges the build toolbar. Buildings it does not place stay in their usual group. */
export interface CultureToolbar {
  /** Groups of the main rail by their usual name: Roads, Rail, Zones, Parks, Stunts, Waterfront or Services. */
  categories?: Partial<Record<string, Partial<CultureToolbarGroup>>>;
  /** Groups under Services, in order, ahead of the usual ones. */
  services?: Array<CultureToolbarGroup & { id: string }>;
  /** Names of the utility layers. */
  layers?: Partial<Record<'power' | 'water' | 'sewage', string>>;
  /** Custom icons for the utility layer tabs and warfare toggle. */
  layerIcons?: Partial<Record<'surface' | 'power' | 'water' | 'sewage' | 'services' | 'transport' | 'warfare', string>>;
  /** Custom icons for the core build tools (pointer, bulldoze, terrain). */
  tools?: Partial<Record<'pointer' | 'bulldoze' | 'terrain', string>>;
}

/** Animals an era can keep on its pastures; the game ships their models. */
export const CULTURE_FARM_ANIMALS = ['dairy-cow', 'brown-cow', 'sheep', 'pig', 'horse', 'donkey', 'camel'] as const;
export type CultureFarmAnimal = typeof CULTURE_FARM_ANIMALS[number];

/** Buildings an era can put on its cattle and horse farms in place of the red barn; the game ships their models. */
export const CULTURE_FARM_BARNS = ['stone-stable'] as const;
export type CultureFarmBarn = typeof CULTURE_FARM_BARNS[number];

/** Shop categories available in Explore mode. */
export const CULTURE_SHOP_KINDS = ['clothes', 'barber', 'laundry', 'tattoo', 'cars', 'guns', 'saddles'] as const;
export type CultureShopKind = typeof CULTURE_SHOP_KINDS[number];

/** Visual frame & typography styles for street shop signs over shop doors. */
export const CULTURE_SHOP_SIGN_STYLES = [
  'modern',
  'papyrus',
  'marble',
  'terracotta',
  'noren',
  'timber',
  'wood-carved',
  'saloon',
  'art-deco',
  'wartime',
  'neon',
  'coral',
] as const;
export type CultureShopSignStyle = typeof CULTURE_SHOP_SIGN_STYLES[number];

/** Era-wide shop sign visual styling. */
export interface CultureShopSignConfig {
  style?: CultureShopSignStyle;
  /** Optional default sign background hex color (used when a shop doesn't specify its own color). */
  background?: string;
  /** Optional sign border/trim hex color. */
  borderColor?: string;
  /** Optional sign lettering hex color. */
  textColor?: string;
}

/** Era-specific store branding, availability, hours, sign style, and spawn weight overrides. */
export interface CultureShopOverride {
  /** When false, this shop type does not spawn in commercial zones for this culture. */
  enabled?: boolean;
  /** Optional relative spawn weight when assigning commercial lots to shop types (must be > 0). */
  weight?: number;
  name?: string;
  icon?: string;
  color?: string;
  tagline?: string;
  keeper?: string;
  /** Opening and closing hour (0..24), or null for 24-hour shops. */
  hours?: readonly [number, number] | null;
  /** Accessible label for the shop's product list (e.g. "Chariots & Carts"). */
  listLabel?: string;
  /** Optional per-shop sign visual style override. */
  signStyle?: CultureShopSignStyle;
  /** Optional pack-relative image file (.png/.jpg/.webp/.svg) used as the shop sign banner. */
  signImage?: string;
}

/** Era/culture-specific barber service item. */
export interface CultureBarberItemSpec {
  id: string;
  name: string;
  price: number;
  note: string;
  hair: {
    shade?: CultureColorValue;
    crop?: number;
  };
}

/** Era/culture-specific washhouse/laundry service item. */
export interface CultureLaundryItemSpec {
  id: string;
  name: string;
  price: number;
  note: string;
}

/** Era/culture-specific tattoo or body-art item. */
export interface CultureTattooItemSpec {
  id: string;
  name: string;
  price: number;
  note: string;
  /** Built-in skin tattoo pattern id ('anchor' | 'star' | 'bands' | 'tear' | 'rose'). */
  tattoo: string;
  /** Optional glyph/icon shown in the shop list swatch. */
  mark?: string;
}

/** Era/culture-specific vehicle sold in the vehicle yard / dealership. */
export interface CultureVehicleShopItemSpec {
  id: string;
  name: string;
  price: number;
  note: string;
  /** Vehicle id from this culture's `vehicles` list (or a built-in player car id). */
  vehicleId: string;
  /** Swatch & fallback paint color. */
  paint?: CultureColorValue;
  /** Optional glyph/icon shown in the shop list swatch. */
  mark?: string;
  /** When true, this is the culture's free default vehicle. */
  default?: boolean;
}

export const CULTURE_WEAPON_SHAPES = ['bat', 'pistol', 'revolver', 'smg', 'shotgun', 'rifle', 'hk416', 'sniper'] as const;
export type CultureWeaponShape = typeof CULTURE_WEAPON_SHAPES[number];

export const CULTURE_USABLE_ITEM_IDS = ['item-medkit', 'item-bandage', 'item-energy', 'item-armor'] as const;
export type CultureUsableItemId = typeof CULTURE_USABLE_ITEM_IDS[number];

/** Era/culture-specific weapon, ammo, or provision item sold in the armoury / gun shop. */
export interface CultureWeaponShopItemSpec {
  id: string;
  name: string;
  price: number;
  note: string;
  gun?: CultureWeaponShape;
  /** Optional pack-relative .glb/.gltf weapon model replacing the base weapon mesh (grip at origin, blade/barrel along +X, up along +Y); on an ammo pack, what the shop shows for it. */
  model?: string;
  ammoPack?: true;
  laserUpgrade?: true;
  consumable?: CultureUsableItemId;
  quantity?: number;
  mark?: string;
}

/** Era/culture-specific catalogs for non-clothing shops (replaces built-in modern items when provided). */
export interface CultureShopProducts {
  barber?: CultureBarberItemSpec[];
  laundry?: CultureLaundryItemSpec[];
  tattoo?: CultureTattooItemSpec[];
  cars?: CultureVehicleShopItemSpec[];
  guns?: CultureWeaponShopItemSpec[];
}

/** Built-in procedural 3D bone-mounted wearable accessories for era outfits. */
export const CULTURE_ACCESSORY_IDS = [
  'laurel',
  'galea',
  'corinthian-helm',
  'nemes',
  'khat',
  'shendyt',
  'kasa',
  'stetson',
  'fedora',
  'viking-helm',
  'medieval-hood',
  'medieval-helm',
  'ww2-helmet',
  'garrison-cap',
  'lei-crown',
  'cyber-visor',
  'dive-helmet',
  'toga-drape',
  'cloak',
  'poncho',
  'haori-sash',
  'lei',
  'usekh',
  'field-pack',
  'cyber-collar',
] as const;
export type CultureAccessoryId = typeof CULTURE_ACCESSORY_IDS[number];

/** Optional pack-relative GLB wearable mounted to a Bip01 skeleton bone. */
export interface CultureCustomAccessorySpec {
  bone: string;
  /** Relative path to a .glb/.gltf inside the DLC cart. */
  file: string;
  /** Optional offset in avatar metres (+X forward, +Y up, +Z right). */
  offset?: [number, number, number];
  /** Optional uniform scale multiplier. */
  scale?: number;
}

export type CultureAccessorySpec = CultureAccessoryId | CultureCustomAccessorySpec;

/** An era/culture-specific outfit sold in the clothing store and wearable by the explorer. */
export interface CultureOutfitSpec {
  id: string;
  name: string;
  price: number;
  note: string;
  /** Garment colors for the explorer's body texture; null keeps the base explorer texture. */
  outfit: {
    jacket: CultureColorValue;
    shirt: CultureColorValue;
    trousers: CultureColorValue;
  } | null;
  /** Optional bone-mounted 3D wearables (procedural ids or pack-relative GLB specs). */
  accessories?: CultureAccessorySpec[];
  /** Optional accent color for procedural wearables (e.g. cloak, hat, or visor glow). */
  accessoryColor?: CultureColorValue;
  /** Optional pack-relative rigged Bip01 GLB replacing the base modern explorer body mesh. */
  model?: string;
  /** When true, this is the culture's free starter outfit worn automatically upon entering the era. */
  default?: boolean;
  /** When true, equips the 3D scuba kit and grants underwater breathing & swim speed bonuses. */
  scuba?: boolean;
  /** When true, clothing store shopkeepers in this culture wear this outfit. */
  keeper?: boolean;
}

/**
 * Who grazes on an era's pastures, by the kind of farm. Animals take turns along the list, so naming one twice
 * makes it twice as common. A farm left out keeps its usual animals.
 */
export type CultureFarmAnimals = Partial<Record<'cattle' | 'horse', CultureFarmAnimal[]>>;

export type CultureZoneKind = 'residential' | 'commercial' | 'industrial';

export interface CultureModelSpec {
  id: string;
  name?: string;
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart. */
  file: string;
  /** Lot footprint in CityZen grid cells (defaults to 3x3 for residential). */
  footprint?: { w: number; d: number };
  /**
   * "residential" (default) or "zone" spawns in zoned lots;
   * "building" replaces a specific BuildingType.
   */
  kind?: 'residential' | 'zone' | 'building';
  /** Zone category when kind is "residential" or "zone" (defaults to "residential"). */
  zoneType?: CultureZoneKind;
  /** Optional zone densities this model spawns in (defaults to all densities for that zone). */
  densities?: Array<'low' | 'medium' | 'high'>;
  /** When kind is "building", the BuildingType this model replaces (e.g. "tour_stadium"). */
  buildingType?: BuildingType;
}

export interface CultureVehicleSpec {
  /** Optional player-operated vehicle weapon. */
  weapon?: 'cannon' | 'machine-gun';
  id: string;
  name?: string;
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart (nose +X, wheels on Y=0, units in metres). */
  file: string;
  /** Target real-world length in metres (defaults to the model's native X extent). */
  lengthMeters?: number;
  /** Speed multiplier relative to modern road cars (e.g. 0.55 for horse carts, default 0.7). */
  speedFactor?: number;
  /** When set, replaces this emergency/service fleet vehicle instead of spawning as ambient traffic. */
  serviceRole?: 'police' | 'fire' | 'ambulance' | 'garbage' | 'bus' | 'taxi' | 'construction';
  /** Whether this DLC vehicle has working headlights/taillights at night (defaults to false for historical carts/chariots; set true for motorized vehicles). */
  hasLights?: boolean;
  /**
   * Animal that draws this vehicle: 'horse' (carriages, chariots, buggies), 'ox' (ox carts, heavy wagons) or 'camel'.
   * Animal-drawn vehicles drive with gaits, slow speeds and wide turns instead of car handling.
   * 'none' marks a motor vehicle, 'human' a hand cart, palanquin or rickshaw. When omitted, the known
   * pack vehicles are recognised by id (see KNOWN_DRAFT_VEHICLES).
   */
  drawnBy?: 'horse' | 'ox' | 'camel' | 'human' | 'none';
  /** Build of an animal-drawn vehicle: 'light' chariots/buggies can gallop, 'coach' carriages, 'heavy' wagons and carts. */
  draftBuild?: 'light' | 'coach' | 'heavy';
}

export interface CultureBoatSpec {
  id: string;
  name?: string;
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart (bow +X, lowest point at the waterline unless `draft` is given). */
  file: string;
  /** Optional vessel roles this boat replaces (e.g. "cargo", "ferry", "sailboat", "yacht", "fishing", "superyacht"). */
  roles?: Array<'cargo' | 'ferry' | 'sailboat' | 'yacht' | 'fishing' | 'superyacht'>;
  /** Length in cells. Without it the boat is as long as the vessel whose role it takes. */
  length?: number;
  /** How deep the keel is below the waterline, as a share of the length (default 0, at most 0.5). */
  draft?: number;
  /** Where the game's own people are aboard, for a model without painted ones. */
  crew?: CultureBoatCrew[];
}

export const BOAT_CREW_POSES = ['sit', 'talk', 'stand', 'pole'] as const;
export interface CultureBoatCrew {
  /** Between their feet, in the model's own units. */
  at: [number, number, number];
  /** Degrees they are turned from facing the bow, anticlockwise from above (default 0). */
  turn?: number;
  pose: typeof BOAT_CREW_POSES[number];
}

/** One car of a pack's train. */
export interface CultureTrainCar {
  /**
   * Relative path to a .glb/.gltf inside the DLC cart (nose +X, rail top at Y=0). Materials named "lit" are windows,
   * which glow at night, and "lamp" the lamps, white at the head of the train and red at its tail.
   */
  file: string;
  /** Length over the couplers in cells; the built-in coaches are 0.66 long. The model is scaled to it. */
  length: number;
  /** Where a steam engine's smoke comes out: ahead of the car's middle, and above the rail, in cells. */
  stack?: [number, number];
}

export interface CultureTrainSpec {
  id: string;
  name?: string;
  description?: string;
  /** Services this train runs in the era's towns, in place of the built-in trains. */
  kinds: Array<'commuter' | 'express' | 'freight'>;
  /** How many cars at the front are the engine and its tender (default 1). They run round to the front at a terminus. */
  engineCars?: number;
  /** The cars, from the engine back. */
  cars: CultureTrainCar[];
}

/** A billboard ad image entry in a DLC cart: either a relative image path or an explicit spec. */
export type BillboardAdEntry =
  | string
  | {
      id?: string;
      /** Relative path to a PNG/JPG/WebP image inside the DLC cart. */
      file: string;
    };

/**
 * A Year & Culture scenario configuration, typically delivered by a CityZen DLC cart
 * carrying only the 3D models and rules relevant to that era/culture.
 */

/** Environment rendering mode for a culture (opt-in underwater atmosphere). */
export type CultureEnvironmentMode = 'surface' | 'underwater';

/** Geographic restriction limiting which Earth sites a DLC era can be founded on. */
export interface CultureLocationRestriction {
  /** Optional human-readable region label shown in UI hints (e.g. "Land of Israel", "Roman Empire"). */
  label?: string;
  /** Specific EarthSite IDs where this culture can be founded. */
  siteIds?: readonly SiteId[];
  /** Country names (matching EarthSite.country) where this culture can be founded. */
  countries?: readonly string[];
  /** Continent names (matching EarthSite.continent) where this culture can be founded. */
  continents?: readonly string[];
  /** When true, only coastal sites (`site.coast === true`) are allowed. */
  coastOnly?: boolean;
}

/** Optional environment atmosphere configuration for a culture. */
export interface CultureEnvironmentConfig {
  mode: CultureEnvironmentMode;
  /** Deep-water sky/background hex color (default '#06263a'). */
  waterColor?: string;
  /** Exponential underwater fog hex color (default '#08354f'). */
  fogColor?: string;
  /** Exponential fog density (default 0.0045). */
  fogDensity?: number;
  /** World-Y height of the translucent ocean surface ceiling above the city (default 54). */
  ceilingHeight?: number;
  /** Ambient overhead schooling fish/marine-life enabled (default true). */
  ambientMarineLife?: boolean;
}

/** Normalized culture environment configuration with all defaults resolved. */
export interface ResolvedCultureEnvironmentConfig {
  mode: CultureEnvironmentMode;
  waterColor: string;
  fogColor: string;
  fogDensity: number;
  ceilingHeight: number;
  ambientMarineLife: boolean;
}

const DEFAULT_UNDERWATER_ENV: Omit<ResolvedCultureEnvironmentConfig, 'mode'> = {
  waterColor: '#06263a',
  fogColor: '#08354f',
  fogDensity: 0.0045,
  ceilingHeight: 54,
  ambientMarineLife: true,
};

/** Resolves a culture's optional environment config into a normalized structure. */
export function resolveCultureEnvironment(
  culture?: Pick<CultureConfig, 'environment'> | null,
): ResolvedCultureEnvironmentConfig {
  const env = culture?.environment;
  if (!env) {
    return { mode: 'surface', ...DEFAULT_UNDERWATER_ENV };
  }
  if (typeof env === 'string') {
    return {
      mode: env === 'underwater' ? 'underwater' : 'surface',
      ...DEFAULT_UNDERWATER_ENV,
    };
  }
  return {
    mode: env.mode === 'underwater' ? 'underwater' : 'surface',
    waterColor: typeof env.waterColor === 'string' && env.waterColor.trim() ? env.waterColor.trim() : DEFAULT_UNDERWATER_ENV.waterColor,
    fogColor: typeof env.fogColor === 'string' && env.fogColor.trim() ? env.fogColor.trim() : DEFAULT_UNDERWATER_ENV.fogColor,
    fogDensity: typeof env.fogDensity === 'number' && Number.isFinite(env.fogDensity) && env.fogDensity >= 0 ? env.fogDensity : DEFAULT_UNDERWATER_ENV.fogDensity,
    ceilingHeight: typeof env.ceilingHeight === 'number' && Number.isFinite(env.ceilingHeight) && env.ceilingHeight > 0 ? env.ceilingHeight : DEFAULT_UNDERWATER_ENV.ceilingHeight,
    ambientMarineLife: typeof env.ambientMarineLife === 'boolean' ? env.ambientMarineLife : DEFAULT_UNDERWATER_ENV.ambientMarineLife,
  };
}

/** Worship animation & ritual styles performed by believers at temples and sacred sites. */
export const WORSHIP_STYLES = [
  'shuckling',
  'bowing',
  'prostration',
  'prayer-wheel',
  'kneeling',
  'orans',
  'chanting',
  'contemplation',
] as const;
export type WorshipStyle = typeof WORSHIP_STYLES[number];

/** Declares a building type that draws believers and defines how they worship there. */
export interface CultureWorshipSite {
  buildingType: BuildingType;
  /** Worship animation & prop style (defaults to the culture's defaultStyle). */
  style?: WorshipStyle;
  /** Display label for a gathering at this site (e.g. "Mass", "Shinto Prayer", "Kora"). */
  gatheringLabel?: string;
  /** Relative believer draw weight (default 1; major temples/cathedrals can be > 1). */
  draw?: number;
}

/** Optional culture-level worship configuration for temples, shrines, churches, mosques, and sacred sites. */
export interface CultureWorshipConfig {
  /** Default worship style for this culture's sacred sites. */
  defaultStyle: WorshipStyle;
  /** Optional default label for worship gatherings (e.g. "Temple Service"). */
  gatheringLabel?: string;
  /** Explicit sacred sites in this culture. */
  sites?: CultureWorshipSite[];
}

/** Construction scaffolding method / structural geometry for an era's building sites. */
export const SCAFFOLDING_METHODS = [
  'tubular-steel',
  'mudbrick-ramp',
  'ashlar-putlog',
  'wattle-timber',
  'log-cribbing',
  'edo-ashiba',
  'bamboo-lattice',
  'arch-centering',
  'rammed-earth',
  'balloon-frame',
  'riveted-steel',
  'concrete-shuttering',
  'holo-grid',
  'reef-dome',
] as const;
export type ScaffoldingMethod = typeof SCAFFOLDING_METHODS[number];

/** Lifting or assembly mechanism placed beside or atop active building sites. */
export const SCAFFOLDING_HOISTS = [
  'none',
  'sledge-ramp',
  'treadwheel',
  'sheerlegs',
  'gin-pole',
  'stiffleg-derrick',
  'tower-crane',
  'drone-gantry',
  'rov-arm',
] as const;
export type ScaffoldingHoist = typeof SCAFFOLDING_HOISTS[number];

/** Ground-level perimeter enclosure around an active building construction site. */
export const SCAFFOLDING_PERIMETERS = [
  'barriers',
  'hoarding',
  'wattle',
  'stone-blocks',
  'sandbags',
  'cloth-drape',
  'laser-fence',
  'buoy-ring',
] as const;
export type ScaffoldingPerimeter = typeof SCAFFOLDING_PERIMETERS[number];

export interface CultureScaffoldingColors {
  /** Primary upright poles, columns, or ribs. */
  pole?: CultureColorValue;
  /** Working platform / floor deck / ramp surface. */
  deck?: CultureColorValue;
  /** Secondary lashings, cloth drapes, formwork trim, or energy glow. */
  accent?: CultureColorValue;
  /** Ground-level perimeter fence, barriers, or stacked stone/sandbags. */
  perimeter?: CultureColorValue;
  /** Optional crane / hoist material color. */
  crane?: CultureColorValue;
}

/** Per-DLC building construction scaffolding and site equipment specification. */
export interface CultureScaffoldingConfig {
  /** Structural scaffolding method (default derived from era). */
  method?: ScaffoldingMethod;
  /** Hoist, crane, or assembly rig beside/atop the site. */
  hoist?: ScaffoldingHoist;
  /** Ground-level perimeter enclosure around the site. */
  perimeter?: ScaffoldingPerimeter;
  /** Custom palette overrides for poles, decks, accents, perimeter, and crane. */
  colors?: CultureScaffoldingColors;
  /** Whether accent parts emit light (e.g. holographic beams or underwater beacons). */
  emissive?: boolean;
  /** Optional pack-relative .glb/.gltf model for a custom crane or construction prop placed beside sites. */
  propModel?: string;
  /** Optional scale in cells for `propModel` (default 0.45). */
  propScale?: number;
}

export interface CultureConfig {
  id: string;
  name: string;
  description?: string;
  /**
   * Historical calendar year corresponding to gameYear 1.
   * Negative values represent BC (e.g. -2560 for 2560 BC, 117 for 117 AD, 1603 for 1603).
   * When omitted, CityZen displays the default "Year 1, Year 2, ...".
   */
  startYear?: number;
  /** Optional short era subtitle, e.g. "Imperial Rome" or "Edo Period". */
  eraLabel?: string;
  /** Optional currency symbol override (e.g. "Æ", "両"). */
  currencySymbol?: string;
  /** Built-in palette and flora base to inherit from (defaults to "classic"). */
  baseStyle?: BuiltinStyleBase;
  /** Optional color overrides merged onto baseStyle to register a custom CityStyle. */
  palette?: CulturePalette;
  /** Era simulation and ambient traffic rules. */
  rules?: CultureEraRules;
  /** Building types hidden/disabled in this era (e.g. nuclear plants, highways, airports). */
  disabledBuildings?: BuildingType[];
  /** Per-building display name / description / disable overrides. */
  buildingOverrides?: Partial<Record<BuildingType, CultureBuildingOverride>>;
  /** The build toolbar as this era has it. */
  toolbar?: CultureToolbar;
  /**
   * When true, medium-density residential complexes draw exclusively from this culture's
   * registered models rather than mixing in built-in modern complexes.
   */
  exclusiveResidentialModels?: boolean;
  /** Culture-scoped 3D building models bundled in the DLC cart. */
  buildings?: CultureModelSpec[];
  /**
   * When true, ambient road traffic spawns exclusively from this culture's registered
   * vehicles rather than built-in modern cars, motorcycles, and trucks.
   */
  exclusiveVehicles?: boolean;
  /** Culture-scoped 3D road vehicle models bundled in the DLC cart. */
  vehicles?: CultureVehicleSpec[];
  /**
   * When true, maritime traffic spawns exclusively from this culture's registered boats
   * rather than built-in modern cargo ships, ferries, yachts, and fishing boats.
   */
  exclusiveBoats?: boolean;
  /** Culture-scoped 3D boat/ship models bundled in the DLC cart. */
  boats?: CultureBoatSpec[];
  /** Culture-scoped trains bundled in the DLC cart. A service none of them runs keeps the built-in trains. */
  trains?: CultureTrainSpec[];
  /** Animals on this era's pastures, in place of the usual dairy cows and horses. An empty list leaves a pasture empty. */
  farmAnimals?: CultureFarmAnimals;
  /** The building on this era's cattle and horse farms, in place of the red barn. */
  farmBarn?: CultureFarmBarn;
  /** Optional default street naming theme for cities founded in this culture (e.g. "roman"). */
  streetTheme?: import('../logic/streetNames.js').StreetTheme;
  /** Optional random town name suggestions when founding a city in this culture. */
  townNames?: string[];
  /** Optional pedestrian clothing color palette (e.g. Roman togas & tunics). */
  citizenColors?: {
    tops?: CultureColorValue[];
    bottoms?: CultureColorValue[];
  };
  /**
   * When true, the clothing store sells exclusively this culture's outfits
   * rather than mixing in the built-in modern outfits.
   */
  exclusiveOutfits?: boolean;
  /** Culture-scoped player outfits sold in the clothing store (and starter/shopkeeper attire). */
  outfits?: CultureOutfitSpec[];
  /** Era-wide shop sign visual styling (frame, trim, typography). */
  shopSign?: CultureShopSignConfig;
  /** Era-specific store name, icon, colour, tagline, hours, sign style, availability, and shopkeeper overrides. */
  shopOverrides?: Partial<Record<CultureShopKind, CultureShopOverride>>;
  /** Era-specific product catalogs for barber, laundry, tattoo, vehicle, and armoury/gun shops. */
  shopProducts?: CultureShopProducts;
  /**
   * Relative path to a .glb inside the DLC cart with the aqueduct used when `rules.aqueducts` is on:
   * meshes pier_* (one per tile) and arm_* (a half arch towards +x), in cells; *_water is tinted by pressure.
   */
  aqueductModel?: string;
  /**
   * Relative path to a .glb inside the DLC cart with the town walls drawn where `rules.cityWalls` allows them: meshes
   * wall-0 to wall-7, deck-0 to deck-7, tower and gate, in cells (see scripts/build-wall-kits.mjs).
   */
  wallModel?: string;
  /**
   * When true, building billboards draw exclusively from this culture's ads
   * rather than mixing in the built-in modern ads.
   */
  exclusiveBillboardAds?: boolean;
  /** Culture-scoped billboard ad images (PNG/JPG/WebP) bundled in the DLC cart. */
  billboardAds?: BillboardAdEntry[];
  /** Runtime metadata: the DLC cart id that provided this culture, if any. */
  dlcId?: string;
  /** Optional pack-defined street naming lists & pattern (overrides built-in street themes). */
  streetNames?: CultureStreetNamesConfig;
  /** Optional pack-relative GLB models for era waterworks (pump, tower, treatment). */
  waterworksModels?: CultureWaterworksModels;
  /** Optional pack-defined building scaffolding style, hoist, perimeter, colors, and custom prop model. */
  scaffolding?: CultureScaffoldingConfig;
  /** Runtime metadata: where `scaffolding.propModel` is served, while its cart is mounted. */
  scaffoldingPropModelUrl?: string;
  /** Runtime metadata: where `aqueductModel` is served, while its cart is mounted. */
  aqueductModelUrl?: string;
  /** Runtime metadata: where `wallModel` is served, while its cart is mounted. */
  wallModelUrl?: string;
  /** Runtime metadata: where `rules.streetFurniture.lampModel` is served, while its cart is mounted. */
  lampModelUrl?: string;
  /** Runtime metadata: where `rules.streetFurniture.benchModel` is served, while its cart is mounted. */
  benchModelUrl?: string;
  /** Runtime metadata: where `rules.streetFurniture.signModel` is served, while its cart is mounted. */
  signModelUrl?: string;
  /** Optional environment atmosphere hook (default: 'surface'). */
  environment?: CultureEnvironmentMode | CultureEnvironmentConfig;
  /** The climate of regions founded in this era: a preset's name, or a preset with changes (default: the site's own). */
  climate?: ClimatePreset | CultureClimateConfig;
  /** Optional geographic restriction limiting which Earth sites this era can be founded on. */
  allowedLocations?: CultureLocationRestriction;
  /** Historical facts / codex lessons bundled with this era, correlated to buildings & missions. */
  facts?: HistoricalFact[];
  /** Era-scoped missions teaching historical urbanism and guiding the player through the era. */
  missions?: HistoricalMission[];
  /** Curated historical scenarios playable from the world map / lobby. */
  scenarios?: HistoricalScenario[];
  /** Narrative story events triggered by year, buildings, population, or mission completion. */
  storyEvents?: HistoricalStoryEvent[];
  /** Optional worship styles and sacred sites that draw believers in this culture. */
  worship?: CultureWorshipConfig;
  /** Runtime metadata: registered CityStyle id for this culture. */
  styleId?: string;
}

/**
 * Formats a simulation gameYear (1-based) using an optional historical startYear.
 * Handles BCE/CE transitions cleanly (there is no year 0 in the historical calendar).
 */
export function formatCalendarYear(gameYear: number, startYear?: number): string {
  const normalizedGameYear = Math.max(1, Math.floor(gameYear));
  if (startYear === undefined || !Number.isFinite(startYear)) {
    return `Year ${normalizedGameYear}`;
  }
  const base = Math.trunc(startYear);
  let year = base + (normalizedGameYear - 1);
  if (base < 0 && year >= 0) {
    year += 1;
  }
  if (year < 0) return `${Math.abs(year)} BC`;
  if (year < 1000) return `${year} AD`;
  return String(year);
}

/** Landmarks of today's city. A culture pack has landmarks of its own, so its towns do without these. */
function isModernOnlyLandmark(type: BuildingType, cultureId?: string): boolean {
  return type === BuildingType.TOUR_REICHSTAG && normalizeCultureId(cultureId) !== DEFAULT_CULTURE_ID;
}

/** Whether a culture restricts which Earth sites it can be founded on. */
export function hasLocationRestriction(
  culture?: Pick<CultureConfig, 'allowedLocations'> | null,
): boolean {
  const loc = culture?.allowedLocations;
  if (!loc) return false;
  return Boolean(
    loc.coastOnly ||
    (loc.siteIds && loc.siteIds.length > 0) ||
    (loc.countries && loc.countries.length > 0) ||
    (loc.continents && loc.continents.length > 0),
  );
}

/** Whether an Earth site is allowed for founding a town in the given culture. */
export function isSiteAllowedForCulture(
  site: Pick<EarthSite, 'id' | 'country' | 'continent' | 'coast'> | undefined | null,
  culture?: Pick<CultureConfig, 'allowedLocations'> | null,
): boolean {
  if (!site) return false;
  const loc = culture?.allowedLocations;
  if (!loc || !hasLocationRestriction(culture)) return true;
  if (loc.coastOnly && !site.coast) return false;
  const hasAreaList = Boolean(
    (loc.siteIds && loc.siteIds.length > 0) ||
    (loc.countries && loc.countries.length > 0) ||
    (loc.continents && loc.continents.length > 0),
  );
  if (!hasAreaList) return true;
  return Boolean(
    loc.siteIds?.includes(site.id) ||
    loc.countries?.includes(site.country) ||
    loc.continents?.includes(site.continent),
  );
}

/** Filters a list of Earth sites to those allowed for the given culture. */
export function filterSitesForCulture<T extends Pick<EarthSite, 'id' | 'country' | 'continent' | 'coast'>>(
  sites: readonly T[],
  culture?: Pick<CultureConfig, 'allowedLocations'> | null,
): T[] {
  if (!hasLocationRestriction(culture)) return [...sites];
  return sites.filter(site => isSiteAllowedForCulture(site, culture));
}

/** Returns a concise human-readable label for a culture's geographic restriction (empty if unrestricted). */
export function formatLocationRestriction(
  restriction?: CultureLocationRestriction | null,
): string {
  if (!restriction) return '';
  if (restriction.label?.trim()) return restriction.label.trim();
  const parts: string[] = [];
  if (restriction.countries?.length) parts.push(...restriction.countries);
  if (restriction.continents?.length) parts.push(...restriction.continents);
  if (restriction.siteIds?.length) {
    parts.push(...restriction.siteIds.map(id => getSite(id)?.name ?? id));
  }
  const unique = [...new Set(parts)];
  if (!unique.length) return restriction.coastOnly ? 'Coastal sites' : '';
  const area = unique.length <= 3 ? unique.join(', ') : `${unique.slice(0, 2).join(', ')} +${unique.length - 2} more`;
  return restriction.coastOnly ? `${area} (coastal)` : area;
}

/** Diesel engines came after coal stations and go with them: an era without coal power has no diesel either. */
const needsCoalEra = (type: BuildingType): boolean => type === BuildingType.ENERGY_DIESEL_GENERATOR;

/** Returns whether a BuildingType is enabled under the given culture config. */
export function isBuildingAllowedInCulture(
  type: BuildingType,
  culture?: Pick<CultureConfig, 'disabledBuildings' | 'buildingOverrides' | 'rules'> & { id?: string } | null,
): boolean {
  if (type === BuildingType.UTILITY_WATER_CANAL && !culture?.rules?.aqueducts) return false;
  if (isCityWall(type) && !culture?.rules?.cityWalls) return false;
  if (type === BuildingType.ENERGY_STEAM_DYNAMO && !culture?.rules?.optionalPower) return false;
  if (!culture) return true;
  if (isModernOnlyLandmark(type, culture.id)) return false;
  if (culture.disabledBuildings?.includes(type)) return false;
  if (culture.buildingOverrides?.[type]?.disabled) return false;
  if (needsCoalEra(type)) return isBuildingAllowedInCulture(BuildingType.ENERGY_COAL_PLANT, culture);
  return true;
}

/** Returns the culture-overridden display label for a BuildingType, or fallbackLabel. */
export function getCultureBuildingLabel(
  type: BuildingType,
  fallbackLabel: string,
  culture?: Pick<CultureConfig, 'buildingOverrides'> | null,
): string {
  return culture?.buildingOverrides?.[type]?.label || fallbackLabel;
}

/** The part of a town that says which era it lives in. */
export interface CityEra {
  cultureId?: string;
  startYear?: number;
  eraRules?: CultureEraRules;
  disabledBuildings?: BuildingType[];
}

/** Moves a town to a culture's era. The simulation and everything that builds by itself go by what this sets. */
export function applyCultureToCity(city: CityEra, culture: CultureConfig): void {
  const overridden = Object.entries(culture.buildingOverrides ?? {}).flatMap(([type, o]) => o?.disabled ? [type as BuildingType] : []);
  const disabled = [...new Set([...culture.disabledBuildings ?? [], ...overridden])];
  city.cultureId = culture.id;
  city.startYear = culture.startYear;
  city.eraRules = culture.rules;
  city.disabledBuildings = disabled.length ? disabled : undefined;
}

/** Whether a town's era has this building. */
export function isBuildingAllowedInEra(type: BuildingType, era?: Pick<CityEra, 'cultureId' | 'disabledBuildings' | 'eraRules'> | null): boolean {
  if (type === BuildingType.UTILITY_WATER_CANAL && !era?.eraRules?.aqueducts) return false;
  if (isCityWall(type) && !era?.eraRules?.cityWalls) return false;
  if (type === BuildingType.ENERGY_STEAM_DYNAMO && !era?.eraRules?.optionalPower) return false;
  if (isMilitaryBuilding(type) && !era?.eraRules?.warfare?.enabled) return false;
  if (isModernOnlyLandmark(type, era?.cultureId)) return false;
  if (era?.disabledBuildings?.includes(type)) return false;
  return !needsCoalEra(type) || isBuildingAllowedInEra(BuildingType.ENERGY_COAL_PLANT, era);
}

/**
 * Normalizes a culture ID to its canonical form by stripping legacy mount prefixes
 * (e.g. "dev-roman-times:imperial-rome" or "cityzen-culture-imperial-rome:imperial-rome" -> "imperial-rome").
 */
export function normalizeCultureId(id?: string | null): string {
  if (!id || typeof id !== 'string') return DEFAULT_CULTURE_ID;
  const trimmed = id.trim();
  if (!trimmed) return DEFAULT_CULTURE_ID;
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx >= 0 && colonIdx < trimmed.length - 1) {
    return trimmed.slice(colonIdx + 1);
  }
  return trimmed;
}

/** Resolves neutral street furniture configuration from era rules (backwards-compatible with 'roman'). */
export function resolveStreetFurniture(rules?: CultureEraRules | null): {
  style: CultureStreetFurnitureStyle;
  hideModernProps: boolean;
  lampModel?: string;
  benchModel?: string;
  signModel?: string;
  signLabelColor?: string;
} {
  const sf = rules?.streetFurniture;
  if (!sf) return { style: 'modern', hideModernProps: false };
  if (typeof sf === 'string') {
    return {
      style: sf,
      hideModernProps: sf !== 'modern',
    };
  }
  const style: CultureStreetFurnitureStyle = sf.style ?? 'modern';
  return {
    style,
    hideModernProps: sf.hideModernProps ?? style !== 'modern',
    lampModel: sf.lampModel,
    benchModel: sf.benchModel,
    ...(sf.signModel !== undefined ? { signModel: sf.signModel } : {}),
    ...(sf.signLabelColor !== undefined ? { signLabelColor: sf.signLabelColor } : {}),
  };
}

/** Whether roads in this era show modern painted lane markings, crosswalks, and turn arrows. */
export function hasRoadMarkings(rules?: CultureEraRules | null): boolean {
  if (rules?.roadMarkings !== undefined) return rules.roadMarkings;
  return resolveStreetFurniture(rules).style === 'modern';
}

/** Whether intersections in this era show modern traffic light signals. */
export function hasTrafficSignals(rules?: CultureEraRules | null): boolean {
  if (rules?.trafficSignals !== undefined) return rules.trafficSignals;
  return resolveStreetFurniture(rules).style === 'modern';
}

/**
 * Validates a CultureConfig (from pack.json) for missing fields, unknown BuildingTypes,
 * invalid numbers, and (when files are supplied) missing asset files.
 */
export function validateCultureConfig(
  culture: Partial<CultureConfig> | null | undefined,
  validBuildingTypes?: ReadonlySet<string>,
  files?: readonly string[],
): string[] {
  const errors: string[] = [];
  if (!culture || typeof culture !== 'object') {
    return ['Culture entry must be an object'];
  }
  if (!culture.id || typeof culture.id !== 'string' || !culture.id.trim()) {
    errors.push('Culture is missing a non-empty string "id"');
  }
  if (!culture.name || typeof culture.name !== 'string' || !culture.name.trim()) {
    errors.push(`Culture "${culture.id ?? '?'}" is missing a non-empty string "name"`);
  }
  const tag = culture.id || '?';
  if (culture.startYear !== undefined && (typeof culture.startYear !== 'number' || !Number.isFinite(culture.startYear))) {
    errors.push(`Culture "${tag}": startYear must be a finite number`);
  }
  if (culture.rules?.maxBuildingHeight !== undefined && (typeof culture.rules.maxBuildingHeight !== 'number' || !Number.isFinite(culture.rules.maxBuildingHeight) || culture.rules.maxBuildingHeight <= 0)) {
    errors.push(`Culture "${tag}": rules.maxBuildingHeight must be a positive number`);
  }
  if (culture.rules?.cityWalls !== undefined && !CITY_WALL_STYLES.includes(culture.rules.cityWalls)) {
    errors.push(`Culture "${tag}": rules.cityWalls must be one of ${CITY_WALL_STYLES.join(', ')}`);
  }
  if (culture.environment !== undefined) {
    const env = culture.environment;
    const isHexColor = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
    if (typeof env === 'string') {
      if (env !== 'surface' && env !== 'underwater') {
        errors.push(`Culture "${tag}": environment must be "surface" or "underwater"`);
      }
    } else if (env && typeof env === 'object') {
      if (env.mode !== 'surface' && env.mode !== 'underwater') {
        errors.push(`Culture "${tag}": environment.mode must be "surface" or "underwater"`);
      }
      if (env.waterColor !== undefined && !isHexColor(env.waterColor)) {
        errors.push(`Culture "${tag}": environment.waterColor must be a 6-digit hex color string`);
      }
      if (env.fogColor !== undefined && !isHexColor(env.fogColor)) {
        errors.push(`Culture "${tag}": environment.fogColor must be a 6-digit hex color string`);
      }
      if (env.fogDensity !== undefined && (typeof env.fogDensity !== 'number' || !Number.isFinite(env.fogDensity) || env.fogDensity < 0)) {
        errors.push(`Culture "${tag}": environment.fogDensity must be a non-negative finite number`);
      }
      if (env.ceilingHeight !== undefined && (typeof env.ceilingHeight !== 'number' || !Number.isFinite(env.ceilingHeight) || env.ceilingHeight <= 0)) {
        errors.push(`Culture "${tag}": environment.ceilingHeight must be a positive finite number`);
      }
      if (env.ambientMarineLife !== undefined && typeof env.ambientMarineLife !== 'boolean') {
        errors.push(`Culture "${tag}": environment.ambientMarineLife must be a boolean`);
      }
    } else {
      errors.push(`Culture "${tag}": environment must be "surface", "underwater", or a CultureEnvironmentConfig object`);
    }
  }
  if (culture.climate !== undefined) {
    errors.push(...validateClimate(culture.climate).map(error => `Culture "${tag}": ${error}`));
  }
  if (culture.allowedLocations !== undefined) {
    const loc = culture.allowedLocations;
    if (!loc || typeof loc !== 'object' || Array.isArray(loc)) {
      errors.push(`Culture "${tag}": allowedLocations must be an object`);
    } else {
      const validSiteIds = new Set<string>(EARTH_SITES.map(s => s.id));
      const validCountries = new Set<string>(EARTH_SITES.map(s => s.country));
      const validContinents = new Set<string>(EARTH_SITES.map(s => s.continent));
      if (loc.label !== undefined && (typeof loc.label !== 'string' || !loc.label.trim())) {
        errors.push(`Culture "${tag}": allowedLocations.label must be a non-empty string`);
      }
      if (loc.coastOnly !== undefined && typeof loc.coastOnly !== 'boolean') {
        errors.push(`Culture "${tag}": allowedLocations.coastOnly must be a boolean`);
      }
      if (loc.siteIds !== undefined) {
        if (!Array.isArray(loc.siteIds)) {
          errors.push(`Culture "${tag}": allowedLocations.siteIds must be an array`);
        } else {
          for (const sid of loc.siteIds) {
            if (!validSiteIds.has(sid)) {
              errors.push(`Culture "${tag}": allowedLocations.siteIds references unknown site "${sid}"`);
            }
          }
        }
      }
      if (loc.countries !== undefined) {
        if (!Array.isArray(loc.countries)) {
          errors.push(`Culture "${tag}": allowedLocations.countries must be an array`);
        } else {
          for (const country of loc.countries) {
            if (!validCountries.has(country)) {
              errors.push(`Culture "${tag}": allowedLocations.countries references unknown country "${country}"`);
            }
          }
        }
      }
      if (loc.continents !== undefined) {
        if (!Array.isArray(loc.continents)) {
          errors.push(`Culture "${tag}": allowedLocations.continents must be an array`);
        } else {
          for (const continent of loc.continents) {
            if (!validContinents.has(continent)) {
              errors.push(`Culture "${tag}": allowedLocations.continents references unknown continent "${continent}"`);
            }
          }
        }
      }
      if (hasLocationRestriction({ allowedLocations: loc }) && filterSitesForCulture(EARTH_SITES, { allowedLocations: loc }).length === 0) {
        errors.push(`Culture "${tag}": allowedLocations matches no Earth sites`);
      }
    }
  }

  const fileSet = files ? new Set(files.map(f => f.replace(/^\/+/, ''))) : null;
  const checkFile = (rel: string | undefined, context: string) => {
    if (!rel) return;
    if (fileSet && !fileSet.has(rel.replace(/^\/+/, ''))) {
      errors.push(`Culture "${tag}": ${context} references missing file "${rel}"`);
    }
  };
  const checkBuildingType = (bt: string | undefined, context: string) => {
    if (!bt || !validBuildingTypes) return;
    if (!validBuildingTypes.has(bt)) {
      errors.push(`Culture "${tag}": ${context} references unknown BuildingType "${bt}"`);
    }
  };

  const validZoneTypes = new Set(['residential', 'commercial', 'industrial']);
  const validDensities = new Set(['low', 'medium', 'high']);
  for (const b of culture.buildings ?? []) {
    if (!b.id || !b.file) errors.push(`Culture "${tag}": building entry missing id or file`);
    if (b.kind === 'building') {
      if (!b.buildingType) errors.push(`Culture "${tag}": building "${b.id}" with kind="building" is missing buildingType`);
      else checkBuildingType(b.buildingType, `building "${b.id}"`);
    }
    if (b.zoneType !== undefined && !validZoneTypes.has(b.zoneType)) {
      errors.push(`Culture "${tag}": building "${b.id}" has invalid zoneType "${b.zoneType}"`);
    }
    if (b.densities !== undefined) {
      if (!Array.isArray(b.densities) || b.densities.some(d => !validDensities.has(d))) {
        errors.push(`Culture "${tag}": building "${b.id}" has invalid densities`);
      }
    }
    checkFile(b.file, `building "${b.id}"`);
  }
  for (const v of culture.vehicles ?? []) {
    if (v.weapon !== undefined && !['cannon', 'machine-gun'].includes(v.weapon)) errors.push(`Culture "${tag}": vehicle "${v.id}" has invalid weapon`);
    if (!v.id || !v.file) errors.push(`Culture "${tag}": vehicle entry missing id or file`);
    if (v.drawnBy !== undefined && !['horse', 'ox', 'camel', 'human', 'none'].includes(v.drawnBy)) {
      errors.push(`Culture "${tag}": vehicle "${v.id ?? '?'}" has invalid drawnBy "${v.drawnBy}"`);
    }
    if (v.draftBuild !== undefined && !['light', 'coach', 'heavy'].includes(v.draftBuild)) {
      errors.push(`Culture "${tag}": vehicle "${v.id ?? '?'}" has invalid draftBuild "${v.draftBuild}"`);
    }
    checkFile(v.file, `vehicle "${v.id}"`);
  }
  for (const b of culture.boats ?? []) {
    if (!b.id || !b.file) errors.push(`Culture "${tag}": boat entry missing id or file`);
    checkFile(b.file, `boat "${b.id}"`);
    if (b.length !== undefined && !(b.length > 0)) errors.push(`Culture "${tag}": boat "${b.id}" has invalid length`);
    if (b.draft !== undefined && !(b.draft >= 0 && b.draft <= 0.5)) errors.push(`Culture "${tag}": boat "${b.id}" has invalid draft`);
    if (b.crew !== undefined && !(Array.isArray(b.crew) && b.crew.every(c => Array.isArray(c?.at) && c.at.length === 3 && c.at.every(Number.isFinite)
      && (c.turn === undefined || Number.isFinite(c.turn)) && BOAT_CREW_POSES.includes(c.pose)))) {
      errors.push(`Culture "${tag}": boat "${b.id}" has invalid crew`);
    }
  }
  for (const t of culture.trains ?? []) {
    const context = `train "${t.id ?? '?'}"`;
    if (!t.id || !t.cars?.length) {
      errors.push(`Culture "${tag}": ${context} is missing id or cars`);
      continue;
    }
    if (!t.kinds?.length || t.kinds.some(kind => !['commuter', 'express', 'freight'].includes(kind))) {
      errors.push(`Culture "${tag}": ${context} has invalid kinds`);
    }
    const engines = t.engineCars ?? 1;
    if (!Number.isInteger(engines) || engines < 0 || engines > t.cars.length) {
      errors.push(`Culture "${tag}": ${context} has invalid engineCars`);
    }
    for (const car of t.cars) {
      if (!car.file) errors.push(`Culture "${tag}": ${context} has a car without a file`);
      if (!(car.length > 0 && car.length <= 2)) errors.push(`Culture "${tag}": ${context} has a car with an invalid length`);
      if (car.stack !== undefined && !(Array.isArray(car.stack) && car.stack.length === 2 && car.stack.every(Number.isFinite))) {
        errors.push(`Culture "${tag}": ${context} has a car with an invalid stack`);
      }
      checkFile(car.file, context);
    }
  }
  for (const [use, herd] of Object.entries(culture.farmAnimals ?? {})) {
    if (use !== 'cattle' && use !== 'horse') errors.push(`Culture "${tag}": farmAnimals has unknown farm "${use}"`);
    if (!Array.isArray(herd)) {
      errors.push(`Culture "${tag}": farmAnimals.${use} must be a list`);
      continue;
    }
    for (const animal of herd) {
      if (!CULTURE_FARM_ANIMALS.includes(animal)) errors.push(`Culture "${tag}": farmAnimals.${use} references unknown animal "${animal}"`);
    }
  }
  if (culture.farmBarn !== undefined && !CULTURE_FARM_BARNS.includes(culture.farmBarn)) {
    errors.push(`Culture "${tag}": farmBarn references unknown building "${culture.farmBarn}"`);
  }
  for (const ad of culture.billboardAds ?? []) {
    const file = typeof ad === 'string' ? ad : ad?.file;
    checkFile(file, 'billboardAd');
  }
  const outfitIds = new Set<string>();
  const validAccessories: ReadonlySet<string> = new Set(CULTURE_ACCESSORY_IDS);
  for (const o of culture.outfits ?? []) {
    if (!o.id || !o.name) {
      errors.push(`Culture "${tag}": outfit entry missing id or name`);
    } else if (outfitIds.has(o.id)) {
      errors.push(`Culture "${tag}": duplicate outfit id "${o.id}"`);
    } else {
      outfitIds.add(o.id);
    }
    if (typeof o.price !== 'number' || !Number.isFinite(o.price) || o.price < 0) {
      errors.push(`Culture "${tag}": outfit "${o.id ?? '?'}" has invalid price`);
    }
    checkFile(o.model, `outfit "${o.id ?? '?'}" model`);
    for (const acc of o.accessories ?? []) {
      if (typeof acc === 'string') {
        if (!validAccessories.has(acc)) {
          errors.push(`Culture "${tag}": outfit "${o.id ?? '?'}" references unknown accessory "${acc}"`);
        }
      } else if (acc && typeof acc === 'object') {
        if (!acc.bone || !acc.file) {
          errors.push(`Culture "${tag}": outfit "${o.id ?? '?'}" custom accessory missing bone or file`);
        } else {
          checkFile(acc.file, `outfit "${o.id ?? '?'}" accessory`);
        }
      }
    }
  }
  const validSignStyles: ReadonlySet<string> = new Set(CULTURE_SHOP_SIGN_STYLES);
  if (culture.shopSign?.style !== undefined && !validSignStyles.has(culture.shopSign.style)) {
    errors.push(`Culture "${tag}": shopSign.style "${culture.shopSign.style}" is not a valid sign style`);
  }
  const validShopKinds: ReadonlySet<string> = new Set(CULTURE_SHOP_KINDS);
  for (const [kind, ov] of Object.entries(culture.shopOverrides ?? {})) {
    if (!validShopKinds.has(kind)) {
      errors.push(`Culture "${tag}": shopOverrides references unknown shop kind "${kind}"`);
      continue;
    }
    if (!ov) continue;
    if (ov.weight !== undefined && (typeof ov.weight !== 'number' || !Number.isFinite(ov.weight) || ov.weight <= 0)) {
      errors.push(`Culture "${tag}": shopOverrides["${kind}"].weight must be a positive finite number`);
    }
    if (ov.hours !== undefined && ov.hours !== null) {
      if (
        !Array.isArray(ov.hours) ||
        ov.hours.length !== 2 ||
        typeof ov.hours[0] !== 'number' ||
        typeof ov.hours[1] !== 'number' ||
        ov.hours[0] < 0 || ov.hours[0] > 24 ||
        ov.hours[1] < 0 || ov.hours[1] > 24
      ) {
        errors.push(`Culture "${tag}": shopOverrides["${kind}"].hours must be null or [open, close] within 0..24`);
      }
    }
    if (ov.signStyle !== undefined && !validSignStyles.has(ov.signStyle)) {
      errors.push(`Culture "${tag}": shopOverrides["${kind}"].signStyle "${ov.signStyle}" is not a valid sign style`);
    }
    checkFile(ov.signImage, `shopOverrides["${kind}"].signImage`);
  }
  if (culture.shopProducts) {
    const productIds = new Set<string>();
    const checkProductBase = (p: { id?: string; name?: string; price?: number }, ctx: string) => {
      if (!p.id || !p.name) {
        errors.push(`Culture "${tag}": ${ctx} entry missing id or name`);
      } else if (productIds.has(p.id)) {
        errors.push(`Culture "${tag}": duplicate shop product id "${p.id}"`);
      } else {
        productIds.add(p.id);
      }
      if (typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0) {
        errors.push(`Culture "${tag}": ${ctx} "${p.id ?? '?'}" has invalid price`);
      }
    };
    const knownVehicleIds = new Set((culture.vehicles ?? []).map(v => v.id));
    const builtinCarIds = new Set(['civic', 'fiesta', 'mini', 'kansai', 'cheetah', 'kawasaki', 'ridgeback', 'longhaul', 'gigant']);
    const validWeapons: ReadonlySet<string> = new Set(CULTURE_WEAPON_SHAPES);
    const validUsables: ReadonlySet<string> = new Set(CULTURE_USABLE_ITEM_IDS);

    for (const b of culture.shopProducts.barber ?? []) {
      checkProductBase(b, 'shopProducts.barber');
    }
    for (const l of culture.shopProducts.laundry ?? []) {
      checkProductBase(l, 'shopProducts.laundry');
    }
    for (const t of culture.shopProducts.tattoo ?? []) {
      checkProductBase(t, 'shopProducts.tattoo');
      if (!t.tattoo) errors.push(`Culture "${tag}": shopProducts.tattoo "${t.id ?? '?'}" missing tattoo pattern`);
    }
    for (const c of culture.shopProducts.cars ?? []) {
      checkProductBase(c, 'shopProducts.cars');
      if (!c.vehicleId) {
        errors.push(`Culture "${tag}": shopProducts.cars "${c.id ?? '?'}" missing vehicleId`);
      } else if (!knownVehicleIds.has(c.vehicleId) && !builtinCarIds.has(c.vehicleId)) {
        errors.push(`Culture "${tag}": shopProducts.cars "${c.id ?? '?'}" references unknown vehicleId "${c.vehicleId}"`);
      }
    }
    for (const g of culture.shopProducts.guns ?? []) {
      checkProductBase(g, 'shopProducts.guns');
      if (g.gun !== undefined && !validWeapons.has(g.gun)) {
        errors.push(`Culture "${tag}": shopProducts.guns "${g.id ?? '?'}" references unknown gun "${g.gun}"`);
      }
      if (g.consumable !== undefined && !validUsables.has(g.consumable)) {
        errors.push(`Culture "${tag}": shopProducts.guns "${g.id ?? '?'}" references unknown consumable "${g.consumable}"`);
      }
      if (!g.gun && !g.ammoPack && !g.laserUpgrade && !g.consumable) {
        errors.push(`Culture "${tag}": shopProducts.guns "${g.id ?? '?'}" must define gun, ammoPack, laserUpgrade, or consumable`);
      }
      if (g.model) {
        checkFile(g.model, `shopProducts.guns[${g.id ?? '?'}].model`);
      }
    }
  }
  checkFile(culture.aqueductModel, 'aqueductModel');
  checkFile(culture.wallModel, 'wallModel');
  if (culture.scaffolding !== undefined) {
    const sc = culture.scaffolding;
    if (!sc || typeof sc !== 'object') {
      errors.push(`Culture "${tag}": scaffolding must be an object`);
    } else {
      if (sc.method !== undefined && !(SCAFFOLDING_METHODS as readonly string[]).includes(sc.method)) {
        errors.push(`Culture "${tag}": scaffolding.method must be one of ${SCAFFOLDING_METHODS.join(', ')}`);
      }
      if (sc.hoist !== undefined && !(SCAFFOLDING_HOISTS as readonly string[]).includes(sc.hoist)) {
        errors.push(`Culture "${tag}": scaffolding.hoist must be one of ${SCAFFOLDING_HOISTS.join(', ')}`);
      }
      if (sc.perimeter !== undefined && !(SCAFFOLDING_PERIMETERS as readonly string[]).includes(sc.perimeter)) {
        errors.push(`Culture "${tag}": scaffolding.perimeter must be one of ${SCAFFOLDING_PERIMETERS.join(', ')}`);
      }
      if (sc.propScale !== undefined && (typeof sc.propScale !== 'number' || !Number.isFinite(sc.propScale) || sc.propScale <= 0)) {
        errors.push(`Culture "${tag}": scaffolding.propScale must be a positive number`);
      }
      checkFile(sc.propModel, 'scaffolding.propModel');
    }
  }
  const sf = resolveStreetFurniture(culture.rules);
  checkFile(sf.lampModel, 'rules.streetFurniture.lampModel');
  checkFile(sf.benchModel, 'rules.streetFurniture.benchModel');
  checkFile(sf.signModel, 'rules.streetFurniture.signModel');
  if (culture.streetNames !== undefined) {
    const sn = culture.streetNames;
    if (!sn || typeof sn !== 'object' || !Array.isArray(sn.roots) || sn.roots.length === 0 || !sn.roots.every(r => typeof r === 'string' && r.trim().length > 0)) {
      errors.push(`Culture "${tag}": streetNames.roots must be a non-empty array of strings`);
    }
    for (const field of ['prefixes', 'xPrefixes', 'zPrefixes', 'suffixes', 'xSuffixes', 'zSuffixes'] as const) {
      const list = sn?.[field];
      if (list !== undefined && (!Array.isArray(list) || !list.every(s => typeof s === 'string' && s.trim().length > 0))) {
        errors.push(`Culture "${tag}": streetNames.${field} must be an array of non-empty strings`);
      }
    }
    if (sn?.separator !== undefined && typeof sn.separator !== 'string') {
      errors.push(`Culture "${tag}": streetNames.separator must be a string`);
    }
  }
  checkFile(culture.waterworksModels?.pump, 'waterworksModels.pump');
  checkFile(culture.waterworksModels?.tower, 'waterworksModels.tower');
  checkFile(culture.waterworksModels?.treatment, 'waterworksModels.treatment');

  for (const dt of culture.disabledBuildings ?? []) {
    checkBuildingType(dt, 'disabledBuildings');
  }
  const isIconAssetFile = (icon: string | undefined): icon is string =>
    Boolean(icon && /\.(svg|png|webp|jpe?g)$/i.test(icon.trim()));

  for (const [bt, ov] of Object.entries(culture.buildingOverrides ?? {})) {
    checkBuildingType(bt, 'buildingOverrides');
    if (ov?.upgrades !== undefined && !(Array.isArray(ov.upgrades)
      && ov.upgrades.every(u => typeof u?.name === 'string' && typeof u.description === 'string'))) {
      errors.push(`Culture "${tag}": buildingOverrides["${bt}"].upgrades must be a list of { name, description }`);
    }
    if (ov?.landing !== undefined && ov.landing !== 'steps') errors.push(`Culture "${tag}": buildingOverrides["${bt}"].landing must be "steps"`);
    if (ov?.mapIcon !== undefined && typeof ov.mapIcon !== 'string') errors.push(`Culture "${tag}": buildingOverrides["${bt}"].mapIcon must be text`);
    if (isIconAssetFile(ov?.icon)) {
      checkFile(ov.icon, `buildingOverrides["${bt}"].icon`);
    }
  }
  for (const [cat, group] of Object.entries(culture.toolbar?.categories ?? {})) {
    if (isIconAssetFile(group?.icon)) checkFile(group.icon, `toolbar.categories["${cat}"].icon`);
    for (const bt of group?.types ?? []) checkBuildingType(bt, `toolbar.categories["${cat}"]`);
  }
  for (const group of culture.toolbar?.services ?? []) {
    if (isIconAssetFile(group.icon)) checkFile(group.icon, `toolbar.services["${group.id}"].icon`);
    for (const bt of group.types ?? []) checkBuildingType(bt, `toolbar.services["${group.id}"]`);
  }
  for (const [tool, icon] of Object.entries(culture.toolbar?.tools ?? {})) {
    if (isIconAssetFile(icon)) checkFile(icon, `toolbar.tools["${tool}"]`);
  }
  for (const [layer, icon] of Object.entries(culture.toolbar?.layerIcons ?? {})) {
    if (isIconAssetFile(icon)) checkFile(icon, `toolbar.layerIcons["${layer}"]`);
  }

  // Validate historical facts, missions, scenarios, and story events cross-references.
  const factIds = new Set<string>();
  for (const f of culture.facts ?? []) {
    if (!f.id || !f.title || !f.summary || !f.body) {
      errors.push(`Culture "${tag}": fact "${f.id ?? '?'}" is missing required id/title/summary/body`);
    } else if (factIds.has(f.id)) {
      errors.push(`Culture "${tag}": duplicate fact id "${f.id}"`);
    } else {
      factIds.add(f.id);
    }
    for (const bt of f.relatedBuildings ?? []) checkBuildingType(bt, `fact "${f.id}"`);
  }

  const missionIds = new Set<string>();
  for (const m of culture.missions ?? []) {
    if (!m.id || !m.title || !Array.isArray(m.objectives) || m.objectives.length === 0) {
      errors.push(`Culture "${tag}": mission "${m.id ?? '?'}" must have id, title, and at least one objective`);
    } else if (missionIds.has(m.id)) {
      errors.push(`Culture "${tag}": duplicate mission id "${m.id}"`);
    } else {
      missionIds.add(m.id);
    }
    for (const obj of m.objectives ?? []) {
      if (obj.kind === 'story_choice') {
        const source = culture.storyEvents?.find(e => e.id === obj.eventId);
        if (!source?.choices?.length) {
          errors.push('Culture "' + tag + '": mission "' + m.id + '" objective "' + obj.id + '" references storyEvent "' + obj.eventId + '" without choices');
        } else {
          for (const cid of obj.choiceIds ?? []) {
            if (!source.choices.some(ch => ch.id === cid)) {
              errors.push('Culture "' + tag + '": mission "' + m.id + '" objective "' + obj.id + '" references unknown choice "' + obj.eventId + '/' + cid + '"');
            }
          }
        }
      }
      if (obj.kind === 'build') checkBuildingType(obj.buildingType, `mission "${m.id}" objective "${obj.id}"`);
    }
    for (const fid of [...(m.factIds ?? []), ...(m.reward?.unlockFactIds ?? [])]) {
      if (!factIds.has(fid)) errors.push(`Culture "${tag}": mission "${m.id}" references unknown fact "${fid}"`);
    }
  }
  for (const m of culture.missions ?? []) {
    for (const pid of m.prerequisiteMissionIds ?? []) {
      if (!missionIds.has(pid)) errors.push(`Culture "${tag}": mission "${m.id}" references unknown prerequisite mission "${pid}"`);
    }
  }
  for (const f of culture.facts ?? []) {
    for (const mid of f.relatedMissionIds ?? []) {
      if (!missionIds.has(mid)) errors.push(`Culture "${tag}": fact "${f.id}" references unknown mission "${mid}"`);
    }
  }

  const eventIds = new Set<string>();
  for (const ev of culture.storyEvents ?? []) {
    if (!ev.id || !ev.title || !ev.narrative || !ev.trigger) {
      errors.push(`Culture "${tag}": storyEvent "${ev.id ?? '?'}" is missing required id/title/narrative/trigger`);
    } else if (eventIds.has(ev.id)) {
      errors.push(`Culture "${tag}": duplicate storyEvent id "${ev.id}"`);
    } else {
      eventIds.add(ev.id);
    }
    if (ev.trigger?.kind === 'building_built') {
      checkBuildingType(ev.trigger.buildingType, `storyEvent "${ev.id}" trigger`);
    }
    if (ev.trigger?.kind === 'mission_completed' && !missionIds.has(ev.trigger.missionId)) {
      errors.push(`Culture "${tag}": storyEvent "${ev.id}" references unknown mission "${ev.trigger.missionId}"`);
    }
    if (ev.trigger?.kind === 'choice_made') {
      const { eventId, choiceId } = ev.trigger;
      const source = culture.storyEvents?.find(e => e.id === eventId);
      if (!source?.choices?.some(c => choiceId === undefined || c.id === choiceId)) {
        errors.push(`Culture "${tag}": storyEvent "${ev.id}" references unknown choice "${eventId}/${choiceId}"`);
      }
    }
    if (ev.cue?.focusBuildingType) {
      checkBuildingType(ev.cue.focusBuildingType, `storyEvent "${ev.id}" cue`);
    }
    for (const fid of ev.factIds ?? []) {
      if (!factIds.has(fid)) errors.push(`Culture "${tag}": storyEvent "${ev.id}" references unknown fact "${fid}"`);
    }
    for (const ch of ev.choices ?? []) {
      if (ch.cue?.focusBuildingType) checkBuildingType(ch.cue.focusBuildingType, `storyEvent "${ev.id}" choice "${ch.id}"`);
      for (const fid of ch.unlockFactIds ?? []) {
        if (!factIds.has(fid)) errors.push(`Culture "${tag}": storyEvent "${ev.id}" choice "${ch.id}" references unknown fact "${fid}"`);
      }
    }
  }
  for (const m of culture.missions ?? []) {
    if (m.reward?.triggerEventId && !eventIds.has(m.reward.triggerEventId)) {
      errors.push(`Culture "${tag}": mission "${m.id}" reward references unknown storyEvent "${m.reward.triggerEventId}"`);
    }
  }

  const scenarioIds = new Set<string>();
  for (const sc of culture.scenarios ?? []) {
    if (!sc.id || !sc.title || !sc.description) {
      errors.push(`Culture "${tag}": scenario "${sc.id ?? '?'}" is missing required id/title/description`);
    } else if (scenarioIds.has(sc.id)) {
      errors.push(`Culture "${tag}": duplicate scenario id "${sc.id}"`);
    } else {
      scenarioIds.add(sc.id);
    }
    for (const mid of sc.missionIds ?? []) {
      if (!missionIds.has(mid)) errors.push(`Culture "${tag}": scenario "${sc.id}" references unknown mission "${mid}"`);
    }
    for (const eid of sc.eventIds ?? []) {
      if (!eventIds.has(eid)) errors.push(`Culture "${tag}": scenario "${sc.id}" references unknown storyEvent "${eid}"`);
    }
    for (const fid of sc.factIds ?? []) {
      if (!factIds.has(fid)) errors.push(`Culture "${tag}": scenario "${sc.id}" references unknown fact "${fid}"`);
    }
    if (sc.siteId) {
      const scenarioSite = getSite(sc.siteId);
      if (scenarioSite && !isSiteAllowedForCulture(scenarioSite, culture)) {
        errors.push(`Culture "${tag}": scenario "${sc.id}" siteId "${sc.siteId}" is not allowed by allowedLocations`);
      }
    }
  }

  if (culture.worship) {
    const validStyles = new Set<string>(WORSHIP_STYLES);
    if (!validStyles.has(culture.worship.defaultStyle)) {
      errors.push(`Culture "${tag}": worship.defaultStyle "${String(culture.worship.defaultStyle)}" is not a valid WorshipStyle`);
    }
    for (const site of culture.worship.sites ?? []) {
      checkBuildingType(site.buildingType, 'worship.sites');
      if (site.style && !validStyles.has(site.style)) {
        errors.push(`Culture "${tag}": worship site "${site.buildingType}" has invalid style "${String(site.style)}"`);
      }
      if (site.draw !== undefined && (!Number.isFinite(site.draw) || site.draw <= 0)) {
        errors.push(`Culture "${tag}": worship site "${site.buildingType}" draw must be a positive finite number`);
      }
    }
  }
  return errors;
}
