import type { BuildingType } from './building.js';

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

export interface CultureEraRules {
  /** Whether zones require electrical power (default true). */
  requiresPower?: boolean;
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
  /** Whether water pump stations render as animated timber & stone water wheels (default false). */
  waterWheels?: boolean;
  /** Street furniture style: "modern" (default) or "roman" (bronze braziers, stone benches, no modern hydrants/bins). */
  streetFurniture?: 'modern' | 'roman';
  /** Optional maximum height (in cell units) for procedural towers & shops (e.g. 1.45 for Roman Lex Julia cap). */
  maxBuildingHeight?: number;
  /** When true, procedural commercial & tower blocks receive pitched roofs from style.houseRoofs instead of flat roofs. */
  pitchedRoofs?: boolean;
}

export interface CultureBuildingOverride {
  label?: string;
  description?: string;
  /** Name of a toolbar icon drawn for historical eras (see client/src/ui/EraIcons.ts). */
  icon?: string;
  disabled?: boolean;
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
}

export interface CultureModelSpec {
  id: string;
  name?: string;
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart. */
  file: string;
  /** Lot footprint in CityZen grid cells (defaults to 3x3 for residential). */
  footprint?: { w: number; d: number };
  /** "residential" (default) spawns in residential zones; "building" replaces a specific BuildingType. */
  kind?: 'residential' | 'building';
  /** When kind is "building", the BuildingType this model replaces (e.g. "tour_stadium"). */
  buildingType?: BuildingType;
}

export interface CultureVehicleSpec {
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
  serviceRole?: 'police' | 'fire' | 'ambulance' | 'garbage' | 'bus' | 'taxi';
}

export interface CultureBoatSpec {
  id: string;
  name?: string;
  description?: string;
  /** Relative path to a .glb/.gltf inside the DLC cart (bow +X, waterline at Y=0). */
  file: string;
  /** Optional vessel roles this boat replaces (e.g. "cargo", "ferry", "sailboat", "yacht", "fishing", "superyacht"). */
  roles?: Array<'cargo' | 'ferry' | 'sailboat' | 'yacht' | 'fishing' | 'superyacht'>;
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
   * Relative path to a .glb inside the DLC cart with the aqueduct used when `rules.aqueducts` is on:
   * meshes pier_* (one per tile) and arm_* (a half arch towards +x), in cells; *_water is tinted by pressure.
   */
  aqueductModel?: string;
  /**
   * When true, building billboards draw exclusively from this culture's ads
   * rather than mixing in the built-in modern ads.
   */
  exclusiveBillboardAds?: boolean;
  /** Culture-scoped billboard ad images (PNG/JPG/WebP) bundled in the DLC cart. */
  billboardAds?: BillboardAdEntry[];
  /** Runtime metadata: the DLC cart id that provided this culture, if any. */
  dlcId?: string;
  /** Runtime metadata: where `aqueductModel` is served, while its cart is mounted. */
  aqueductModelUrl?: string;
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

/** Returns whether a BuildingType is enabled under the given culture config. */
export function isBuildingAllowedInCulture(
  type: BuildingType,
  culture?: Pick<CultureConfig, 'disabledBuildings' | 'buildingOverrides'> | null,
): boolean {
  if (!culture) return true;
  if (culture.disabledBuildings?.includes(type)) return false;
  if (culture.buildingOverrides?.[type]?.disabled) return false;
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
export function isBuildingAllowedInEra(type: BuildingType, era?: Pick<CityEra, 'disabledBuildings'> | null): boolean {
  return !era?.disabledBuildings?.includes(type);
}
