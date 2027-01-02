/**
 * Gate for the optional real-world map. Nothing here imports MapLibre: the map module is only
 * fetched through a dynamic import() when the "Real-world maps" option is on and the player
 * opens the real-map view.
 */

export const DEFAULT_REAL_WORLD_MAPS = false;
const OPTIONS_KEY = 'cityzen_options';

/** Reads the saved "Real-world maps" option; off unless explicitly enabled. */
export function readRealWorldMapsEnabled(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): boolean {
  try {
    const raw = storage?.getItem(OPTIONS_KEY);
    if (!raw) return DEFAULT_REAL_WORLD_MAPS;
    return (JSON.parse(raw) as { realWorldMaps?: unknown }).realWorldMaps === true;
  } catch {
    return DEFAULT_REAL_WORLD_MAPS;
  }
}

function safeStorage(): Pick<Storage, 'getItem'> | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export type RealMapModule = typeof import('./RealWorldMap.js');

/** The lazy loader. Vite puts this module, MapLibre and its CSS in their own chunks. */
export function loadRealMapModule(): Promise<RealMapModule> {
  return import('./RealWorldMap.js');
}

export interface OpenRealMapOptions<M> {
  enabled: boolean;
  load: () => Promise<M>;
  /** Shows the existing World Map again with a small, non-blocking notice. */
  onFallback: (message: string) => void;
}

export const REAL_MAP_FALLBACK_MESSAGE = 'Real-world map unavailable (offline or blocked). Showing the usual World Map.';

/**
 * Loads the real-map module if the option is on. Returns null without calling the loader when
 * it is off, and null after reporting a fallback when loading fails.
 */
export async function openRealMap<M>(opts: OpenRealMapOptions<M>): Promise<M | null> {
  if (!opts.enabled) return null;
  try {
    return await opts.load();
  } catch (error) {
    console.warn('Real-world map failed to load', error);
    opts.onFallback(REAL_MAP_FALLBACK_MESSAGE);
    return null;
  }
}
