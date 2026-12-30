/**
 * The climate of a region: how its land, woods and weather look. A DLC culture
 * asks for one; the town saves the resolved result, so its land stays the same
 * when the DLC is not mounted. It only affects drawing, never the simulation.
 */

export const CLIMATE_PRESETS = ['temperate', 'desert', 'alpine', 'polar', 'tropical'] as const;
export type ClimatePreset = (typeof CLIMATE_PRESETS)[number];

export const WEATHER_KINDS = [
  'clear', 'partly-cloudy', 'overcast', 'rain', 'storm', 'fog', 'snow', 'sandstorm',
] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

export const CLIMATE_SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type ClimateSeason = (typeof CLIMATE_SEASONS)[number];

/** How likely each weather is, relative to the others; one left out never comes by itself. */
export type WeatherOdds = Partial<Record<WeatherKind, number>>;

/** The colours the land is painted with, as "#rrggbb". */
export const CLIMATE_GROUND_KEYS = ['meadow', 'lush', 'dry', 'forestFloor', 'rock', 'sand', 'sea', 'snow'] as const;
export type ClimateGround = Record<(typeof CLIMATE_GROUND_KEYS)[number], string>;

/** A culture's climate: a preset, with anything in it changed. */
export interface CultureClimateConfig {
  preset: ClimatePreset;
  ground?: Partial<ClimateGround>;
  /** Share of the site's own woods that grow: 0 none, 1 all of them, and up to 1.5 for jungle that spreads over its meadows. */
  woodland?: number;
  /** How damp the ground is in dry weather, 0–1. */
  moisture?: number;
  /** Height, in metres above the valley floor (the sea, on a coast), from which snow lies all year. */
  snowLine?: number;
  /** How windy it is beside a temperate climate's 1, up to 3. */
  wind?: number;
  /** How much snow lies on roofs, lawns and street trees, 0–1. */
  snowCover?: number;
  /** Share of the sea under drifting ice, 0–1. */
  seaIce?: number;
  /** How clear and shallow the sea is along the shore, 0–1: turquoise over sand and reef. */
  lagoon?: number;
  /** Weather odds by season; a season given here replaces the preset's. */
  weather?: Partial<Record<ClimateSeason, WeatherOdds>>;
}

/** A climate with every default filled in, as a town saves it. */
export interface Climate {
  preset: ClimatePreset;
  ground: ClimateGround;
  woodland: number;
  moisture: number;
  /** Null where no snow lies. */
  snowLine: number | null;
  wind: number;
  snowCover: number;
  seaIce: number;
  lagoon: number;
  weather: Record<ClimateSeason, WeatherOdds>;
}

const PRESETS: Record<ClimatePreset, Climate> = {
  temperate: {
    preset: 'temperate',
    ground: {
      meadow: '#7e965c', lush: '#64864e', dry: '#989e6a', forestFloor: '#465834',
      rock: '#867c66', sand: '#ccbc92', sea: '#447f99', snow: '#eceff4',
    },
    woodland: 1,
    moisture: 0.25,
    snowLine: null,
    wind: 1,
    snowCover: 0,
    seaIce: 0,
    lagoon: 0,
    // Snow comes only in winter; summer is the clearest, spring and autumn the wettest.
    weather: {
      spring: { 'clear': 0.22, 'partly-cloudy': 0.30, 'overcast': 0.16, 'rain': 0.20, 'storm': 0.07, 'fog': 0.05 },
      summer: { 'clear': 0.42, 'partly-cloudy': 0.34, 'overcast': 0.08, 'rain': 0.07, 'storm': 0.07, 'fog': 0.02 },
      autumn: { 'clear': 0.16, 'partly-cloudy': 0.24, 'overcast': 0.22, 'rain': 0.18, 'storm': 0.08, 'fog': 0.12 },
      winter: { 'clear': 0.15, 'partly-cloudy': 0.20, 'overcast': 0.22, 'rain': 0.06, 'storm': 0.02, 'fog': 0.10, 'snow': 0.25 },
    },
  },
  desert: {
    preset: 'desert',
    // Redder than they are green throughout, so that no wild grass grows on them.
    ground: {
      meadow: '#d2b27c', lush: '#c2a26c', dry: '#dfc492', forestFloor: '#94804e',
      rock: '#a5815a', sand: '#e6d2a2', sea: '#3f8c9e', snow: '#eceff4',
    },
    woodland: 0.2,
    moisture: 0.04,
    snowLine: null,
    wind: 1,
    snowCover: 0,
    seaIce: 0,
    lagoon: 0,
    weather: {
      spring: { 'clear': 0.56, 'partly-cloudy': 0.22, 'overcast': 0.03, 'rain': 0.02, 'sandstorm': 0.17 },
      summer: { 'clear': 0.78, 'partly-cloudy': 0.12, 'sandstorm': 0.10 },
      autumn: { 'clear': 0.64, 'partly-cloudy': 0.24, 'overcast': 0.04, 'rain': 0.02, 'sandstorm': 0.06 },
      winter: { 'clear': 0.54, 'partly-cloudy': 0.28, 'overcast': 0.08, 'rain': 0.06, 'storm': 0.01, 'fog': 0.03 },
    },
  },
  alpine: {
    preset: 'alpine',
    // High steppe: ochre grass on a brown valley floor, bare rock above it and snow on the peaks.
    ground: {
      meadow: '#a8966a', lush: '#94905f', dry: '#b9a47a', forestFloor: '#6c6444',
      rock: '#857868', sand: '#bfae8c', sea: '#3d8296', snow: '#eceff4',
    },
    woodland: 0.3,
    moisture: 0.12,
    snowLine: 500,
    wind: 1.7,
    snowCover: 0,
    seaIce: 0,
    lagoon: 0,
    weather: {
      spring: { 'clear': 0.44, 'partly-cloudy': 0.30, 'overcast': 0.10, 'rain': 0.05, 'fog': 0.03, 'snow': 0.08 },
      summer: { 'clear': 0.36, 'partly-cloudy': 0.32, 'overcast': 0.12, 'rain': 0.14, 'storm': 0.06 },
      autumn: { 'clear': 0.56, 'partly-cloudy': 0.28, 'overcast': 0.07, 'rain': 0.03, 'snow': 0.06 },
      winter: { 'clear': 0.54, 'partly-cloudy': 0.24, 'overcast': 0.08, 'snow': 0.14 },
    },
  },
  polar: {
    preset: 'polar',
    // Snow from the shore up, blown thin over the tundra in places. It needs no snow line, being everywhere.
    ground: {
      meadow: '#e2e8ee', lush: '#d3dce5', dry: '#c9c7c0', forestFloor: '#bcc6cb',
      rock: '#77757a', sand: '#a3a09b', sea: '#2c5a70', snow: '#eceff4',
    },
    woodland: 0.1,
    moisture: 0.05,
    snowLine: null,
    wind: 1.5,
    snowCover: 1,
    seaIce: 0.45,
    lagoon: 0,
    weather: {
      spring: { 'clear': 0.36, 'partly-cloudy': 0.24, 'overcast': 0.14, 'fog': 0.08, 'snow': 0.18 },
      summer: { 'clear': 0.38, 'partly-cloudy': 0.30, 'overcast': 0.16, 'rain': 0.04, 'fog': 0.12 },
      autumn: { 'clear': 0.24, 'partly-cloudy': 0.24, 'overcast': 0.20, 'fog': 0.08, 'snow': 0.24 },
      winter: { 'clear': 0.34, 'partly-cloudy': 0.16, 'overcast': 0.14, 'fog': 0.04, 'snow': 0.32 },
    },
  },
  tropical: {
    preset: 'tropical',
    // Jungle greens down to beaches of white coral sand.
    ground: {
      meadow: '#6f9648', lush: '#4d7f3a', dry: '#8fa052', forestFloor: '#33501f',
      rock: '#6f6552', sand: '#ecdfbd', sea: '#1f7f95', snow: '#eceff4',
    },
    woodland: 1.25,
    moisture: 0.45,
    snowLine: null,
    wind: 1.1,
    snowCover: 0,
    seaIce: 0,
    lagoon: 1,
    // A wet half of the year, when a downpour comes most days and is soon over, and a dry one.
    weather: {
      spring: { 'clear': 0.34, 'partly-cloudy': 0.36, 'overcast': 0.08, 'rain': 0.16, 'storm': 0.06 },
      summer: { 'clear': 0.18, 'partly-cloudy': 0.28, 'overcast': 0.12, 'rain': 0.25, 'storm': 0.17 },
      autumn: { 'clear': 0.24, 'partly-cloudy': 0.32, 'overcast': 0.10, 'rain': 0.22, 'storm': 0.12 },
      winter: { 'clear': 0.52, 'partly-cloudy': 0.34, 'overcast': 0.06, 'rain': 0.08 },
    },
  },
};

export const TEMPERATE_CLIMATE: Climate = PRESETS.temperate;

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value);
const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
const isWoodland = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1.5;
const isHeight = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 9000;
const isWind = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 3;
const isOdds = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isPreset = (value: unknown): value is ClimatePreset => CLIMATE_PRESETS.includes(value as ClimatePreset);

/** The usable weather odds in `raw`, or null when no weather could come of them. */
function cleanOdds(raw: unknown): WeatherOdds | null {
  if (!isObject(raw)) return null;
  const odds: WeatherOdds = {};
  for (const kind of WEATHER_KINDS) if (isOdds(raw[kind]) && raw[kind] > 0) odds[kind] = raw[kind];
  return Object.keys(odds).length ? odds : null;
}

/**
 * The full climate for a config, a preset's name or a saved climate. Anything
 * unusable falls back to the preset, and an unknown preset to temperate, so
 * this is safe on data from a cart or another player.
 */
export function resolveClimate(raw?: unknown): Climate {
  const config = typeof raw === 'string' ? { preset: raw } : raw;
  if (!isObject(config) || !isPreset(config.preset)) return structuredClone(TEMPERATE_CLIMATE);
  const climate = structuredClone(PRESETS[config.preset]);
  if (isObject(config.ground)) {
    for (const key of CLIMATE_GROUND_KEYS) {
      const color = config.ground[key];
      if (isHexColor(color)) climate.ground[key] = color.toLowerCase();
    }
  }
  if (isWoodland(config.woodland)) climate.woodland = config.woodland;
  if (isShare(config.moisture)) climate.moisture = config.moisture;
  if (isHeight(config.snowLine)) climate.snowLine = config.snowLine;
  if (isWind(config.wind)) climate.wind = config.wind;
  if (isShare(config.snowCover)) climate.snowCover = config.snowCover;
  if (isShare(config.seaIce)) climate.seaIce = config.seaIce;
  if (isShare(config.lagoon)) climate.lagoon = config.lagoon;
  if (isObject(config.weather)) {
    for (const season of CLIMATE_SEASONS) climate.weather[season] = cleanOdds(config.weather[season]) ?? climate.weather[season];
  }
  return climate;
}

/** What is wrong with a culture's `climate`, each line for a DLC's author to read. */
export function validateClimate(raw: unknown): string[] {
  const config = typeof raw === 'string' ? { preset: raw } : raw;
  const presets = CLIMATE_PRESETS.map(name => `"${name}"`).join(', ');
  if (!isObject(config)) return [`climate must be one of ${presets}, or an object with a preset`];
  const errors: string[] = [];
  if (!isPreset(config.preset)) errors.push(`climate.preset must be one of ${presets}`);
  if (config.ground !== undefined) {
    if (!isObject(config.ground)) errors.push('climate.ground must be an object');
    else for (const [key, color] of Object.entries(config.ground)) {
      if (!(CLIMATE_GROUND_KEYS as readonly string[]).includes(key)) errors.push(`climate.ground.${key} is not a ground colour`);
      else if (!isHexColor(color)) errors.push(`climate.ground.${key} must be a 6-digit hex color string`);
    }
  }
  if (config.woodland !== undefined && !isWoodland(config.woodland)) errors.push('climate.woodland must be a number from 0 to 1.5');
  for (const key of ['moisture', 'snowCover', 'seaIce', 'lagoon'] as const) {
    if (config[key] !== undefined && !isShare(config[key])) errors.push(`climate.${key} must be a number from 0 to 1`);
  }
  if (config.snowLine !== undefined && !isHeight(config.snowLine)) errors.push('climate.snowLine must be a height from 0 to 9000 metres');
  if (config.wind !== undefined && !isWind(config.wind)) errors.push('climate.wind must be a number from 0 to 3');
  if (config.weather !== undefined) {
    if (!isObject(config.weather)) errors.push('climate.weather must be an object');
    else for (const [season, odds] of Object.entries(config.weather)) {
      if (!(CLIMATE_SEASONS as readonly string[]).includes(season)) {
        errors.push(`climate.weather.${season} is not a season`);
        continue;
      }
      for (const [kind, value] of isObject(odds) ? Object.entries(odds) : []) {
        if (!(WEATHER_KINDS as readonly string[]).includes(kind)) errors.push(`climate.weather.${season}.${kind} is not a kind of weather`);
        else if (!isOdds(value)) errors.push(`climate.weather.${season}.${kind} must be a non-negative number`);
      }
      if (!cleanOdds(odds)) errors.push(`climate.weather.${season} must make at least one kind of weather possible`);
    }
  }
  return errors;
}
