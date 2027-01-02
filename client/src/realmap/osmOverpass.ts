/**
 * Polite OpenStreetMap Overpass API client for real-city import.
 * Lazy-loaded only when the player imports an area from the optional Real map tab.
 */
import type { GeoBounds } from './realMapModel.js';
import type { OverpassResponse } from './osmToCity.js';

export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
] as const;

export const OVERPASS_TIMEOUT_SEC = 25;
export const OVERPASS_FETCH_TIMEOUT_MS = 32_000;
export const OVERPASS_MIN_INTERVAL_MS = 5_000;

let lastRequestAt = 0;

export function buildOverpassQuery(bounds: GeoBounds, timeoutSec = OVERPASS_TIMEOUT_SEC): string {
  const s = bounds.south.toFixed(6);
  const w = bounds.west.toFixed(6);
  const n = bounds.north.toFixed(6);
  const e = bounds.east.toFixed(6);
  const bbox = `${s},${w},${n},${e}`;
  return [
    `/* CityZen real-city import (https://roinature.github.io/CityZen/) */`,
    `[out:json][timeout:${timeoutSec}];`,
    `(`,
    `  way["highway"](${bbox});`,
    `  way["railway"~"^(rail|light_rail|tram|station)$"](${bbox});`,
    `  way["building"](${bbox});`,
    `  way["waterway"~"^(river|canal|stream|drain|riverbank|dock)$"](${bbox});`,
    `  way["natural"~"^(water|bay|wetland|wood|grassland)$"](${bbox});`,
    `  way["leisure"~"^(park|garden|nature_reserve|playground|pitch|recreation_ground)$"](${bbox});`,
    `  way["landuse"~"^(reservoir|basin|forest|meadow|grass|village_green|recreation_ground|residential|commercial|retail|industrial|farmland|farmyard|orchard|vineyard|cemetery)$"](${bbox});`,
    `  way["amenity"~"^(hospital|clinic|doctors|police|fire_station|school|kindergarten|college|university|library|townhall|courthouse|theatre|parking|fuel|bus_station|grave_yard)$"](${bbox});`,
    `  node["amenity"~"^(hospital|clinic|doctors|police|fire_station|school|kindergarten|college|university|library|townhall|courthouse|theatre|parking|fuel|bus_station)$"](${bbox});`,
    `  node["railway"="station"](${bbox});`,
    `  node["tourism"~"^(museum|gallery)$"](${bbox});`,
    `  node["historic"~"^(monument|memorial)$"](${bbox});`,
    `);`,
    `out body;`,
    `>;`,
    `out skel qt;`,
  ].join('\n');
}

export interface FetchOverpassOptions {
  endpoints?: readonly string[];
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Skip cooldown wait (used in tests). */
  skipCooldown?: boolean;
}

export async function fetchOverpassArea(
  bounds: GeoBounds,
  opts: FetchOverpassOptions = {},
): Promise<OverpassResponse> {
  const fetchFn = opts.fetchImpl ?? fetch;
  const endpoints = opts.endpoints ?? OVERPASS_ENDPOINTS;
  const timeoutMs = opts.timeoutMs ?? OVERPASS_FETCH_TIMEOUT_MS;

  if (!opts.skipCooldown) {
    const wait = OVERPASS_MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) {
      await new Promise(resolve => setTimeout(resolve, wait));
    }
    lastRequestAt = Date.now();
  }

  const query = buildOverpassQuery(bounds);
  const body = new URLSearchParams({ data: query }).toString();
  let lastError: Error | null = null;

  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json',
        },
        body,
        signal: controller.signal,
      });

      if (response.status === 429) {
        lastError = new Error('OpenStreetMap Overpass is busy right now (rate limit). Please wait a few seconds and try again.');
        continue;
      }
      if (response.status === 504 || response.status === 408) {
        lastError = new Error('OpenStreetMap Overpass timed out. Try a slightly smaller area or try again shortly.');
        continue;
      }
      if (!response.ok) {
        lastError = new Error(`OpenStreetMap Overpass returned HTTP ${response.status}.`);
        continue;
      }

      const data = (await response.json()) as Partial<OverpassResponse>;
      if (!data || !Array.isArray(data.elements)) {
        lastError = new Error('OpenStreetMap Overpass returned an unexpected response.');
        continue;
      }
      return { elements: data.elements };
    } catch (error) {
      if (opts.signal?.aborted) {
        throw new Error('Import cancelled.');
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        lastError = new Error('OpenStreetMap Overpass timed out. Try a slightly smaller area or check your connection.');
      } else {
        lastError = new Error(
          error instanceof Error && error.message
            ? `Could not reach OpenStreetMap Overpass (${error.message}).`
            : 'Could not reach OpenStreetMap Overpass. Check your internet connection.',
        );
      }
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastError ?? new Error('Could not reach OpenStreetMap Overpass.');
}
