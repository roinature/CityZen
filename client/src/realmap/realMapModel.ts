/**
 * Pure helpers for the optional real-world map (no MapLibre, no DOM), so the World Map can
 * use them without loading the lazy map module, and tests can check them directly.
 */
import { normalizeGeoAnchor, type GeoAnchor, type WorldCityEntry } from '@cityzen/shared';

/** Base map style: free, no API key. Change this one constant to switch tile providers. */
export const REAL_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

/** Free OSM geocoder. Usage policy: at most 1 request per second, no autocomplete spam. */
export const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const NOMINATIM_MIN_INTERVAL_MS = 1100;
export const SEARCH_DEBOUNCE_MS = 700;

export interface RealMapCity {
  cityId: string;
  name: string;
  ownerId: string;
  population?: number;
  cultureId?: string;
  geo?: GeoAnchor;
  /** True when this device owns the town, so it can be placed or moved. */
  owned: boolean;
}

export interface EraLookup {
  (cultureId: string | undefined): { label: string; accent: string };
}

export interface CityFeatureProperties {
  cityId: string;
  name: string;
  eraLabel: string;
  eraAccent: string;
  population: number | null;
  populationLabel: string;
  owned: boolean;
  yours: boolean;
}

export interface CityFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: CityFeatureProperties;
  }>;
}

/** Splits the world's towns into those anchored on the real map and those not placed yet. */
export function splitPlacedCities(
  cities: readonly WorldCityEntry[],
  ownedIds: ReadonlySet<string>,
  playerId?: string,
): { placed: RealMapCity[]; unplaced: RealMapCity[] } {
  const placed: RealMapCity[] = [];
  const unplaced: RealMapCity[] = [];
  for (const city of cities) {
    const geo = normalizeGeoAnchor(city.geo);
    const item: RealMapCity = {
      cityId: city.cityId,
      name: city.name,
      ownerId: city.ownerId,
      population: city.population,
      cultureId: city.cultureId,
      owned: ownedIds.has(city.cityId) || (!!playerId && city.ownerId === playerId),
      ...(geo ? { geo } : {}),
    };
    (geo ? placed : unplaced).push(item);
  }
  return { placed, unplaced };
}

export function formatPopulation(population: number | undefined): string {
  if (population === undefined || !Number.isFinite(population)) return '';
  return `${Math.max(0, Math.round(population)).toLocaleString('en-US')} residents`;
}

/** Placed towns as GeoJSON points (lon, lat order) with name, era badge colour and population. */
export function citiesToGeoJSON(placed: readonly RealMapCity[], era: EraLookup, playerId?: string): CityFeatureCollection {
  const features: CityFeatureCollection['features'] = [];
  for (const city of placed) {
    const geo = normalizeGeoAnchor(city.geo);
    if (!geo) continue;
    const badge = era(city.cultureId);
    const population = typeof city.population === 'number' && Number.isFinite(city.population) ? city.population : null;
    features.push({
      type: 'Feature',
      id: city.cityId,
      geometry: { type: 'Point', coordinates: [geo.lon, geo.lat] },
      properties: {
        cityId: city.cityId,
        name: city.name,
        eraLabel: badge.label,
        eraAccent: badge.accent,
        population,
        populationLabel: formatPopulation(population ?? undefined),
        owned: city.owned,
        yours: city.owned || (!!playerId && city.ownerId === playerId),
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export interface PlaceSearchResult {
  name: string;
  lat: number;
  lon: number;
}

/** Parses a Nominatim jsonv2 response, dropping malformed rows. */
export function parseNominatimResults(data: unknown): PlaceSearchResult[] {
  if (!Array.isArray(data)) return [];
  const out: PlaceSearchResult[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const r = row as { display_name?: unknown; lat?: unknown; lon?: unknown };
    const lat = Number(r.lat), lon = Number(r.lon);
    if (typeof r.display_name !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (!normalizeGeoAnchor({ lat, lon })) continue;
    out.push({ name: r.display_name, lat, lon });
  }
  return out;
}

export function nominatimUrl(query: string): string {
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '6', 'accept-language': 'en' });
  return `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
}

/**
 * Step 2 extension point: importing a real OpenStreetMap area as a playable town.
 * A plugin receives the real-map view and can offer "Import this area" once implemented.
 * Step 1 ships {@link comingSoonImportPlugin}, which only shows a disabled button.
 */
export interface GeoBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface RealMapHost {
  /** The area currently in view (or selected with a future box-select tool). */
  getSelectedBounds(): GeoBounds | null;
  /** Fly the map to a location. */
  flyTo(lat: number, lon: number, zoom?: number): void;
  /** Optional: subscribe to map pan/zoom changes. Returns an unsubscribe function. */
  onViewportChange?(listener: () => void): () => void;
  /** Optional: draw or hide the import target frame on the map. */
  setImportFrame?(bounds: GeoBounds | null, valid: boolean, rotationDeg?: number): void;
  /** Optional: last place name selected in search, used as a default town name. */
  getSuggestedPlaceName?(): string;
}

export interface RealMapPlugin {
  id: string;
  label: string;
  /** Step 1: false, so the action renders disabled. */
  enabled: boolean;
  /** Adds the plugin's controls to the side panel. Returns a cleanup function. */
  mount?(panel: HTMLElement, host: RealMapHost): (() => void) | void;
  /** Called when the player asks to import the selected area (step 2). */
  onImportArea?(bounds: GeoBounds): void | Promise<void>;
}

export const comingSoonImportPlugin: RealMapPlugin = {
  id: 'osm-area-import',
  label: 'Import this area (coming soon)',
  enabled: false,
};
