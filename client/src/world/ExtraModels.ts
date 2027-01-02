/**
 * Where the modern city's imported Tripo models come from. A few everyday ones ship with the game. The rest are in
 * the Modern Extras pack (dlc/modern-extras), and are only met while a pack that lists them under `extras` is mounted.
 * Any pack can list them, so a model moves between packs by moving its GLB and its entry.
 */
const IN_BASE_GAME: ReadonlySet<string> = new Set([
  'eighties-hatchback', 'seventies-station-wagon', 'white-pickup', 'blue-bus', 'city-bus', 'transit-bus',
]);

/** Files that the game's own code draws with but only one pack's towns need. That pack lists them under `extras.parts`. */
export const PACK_PARTS = [
  'festival-elephant', 'festival.json', 'festival.bin', 'river.json', 'river.bin', 'field-ballista', 'knightly-longsword', 'infantry-spear',
] as const;
export type PackPart = typeof PACK_PARTS[number];

/** For each model, its URL in every mounted pack that has it, by pack id. */
const supplied = new Map<string, Map<string, string>>();
const listeners = new Set<(event: { type: 'added' | 'removed'; id: string }) => void>();

export const isInBaseGame = (id: string): boolean => IN_BASE_GAME.has(id);
/** Whether the model can be loaded now. */
export const hasExtraModel = (id: string): boolean => IN_BASE_GAME.has(id) || supplied.has(id);
/** Whether any mounted pack, or the one whose id ends in `pack`, brings extras. */
export const isExtrasPackMounted = (pack: string): boolean => [...supplied.values()].some(urls => [...urls.keys()].some(id => id.endsWith(pack)));

export function registerExtraModel(id: string, packId: string, url: string): void {
  const urls = supplied.get(id) ?? new Map<string, string>();
  supplied.set(id, urls.set(packId, url));
  for (const fn of listeners) fn({ type: 'added', id });
}

export function unregisterExtraModel(id: string, packId: string): void {
  const urls = supplied.get(id);
  if (!urls?.delete(packId) || urls.size) return;
  supplied.delete(id);
  for (const fn of listeners) fn({ type: 'removed', id });
}

/** The model's URL: a pack's, or else its file in the game's own `folder`. */
export function extraModelUrl(id: string, folder: string): string {
  return supplied.get(id)?.values().next().value ?? `${import.meta.env.BASE_URL}${folder}/${id}.glb`;
}

/** A part's URL, or undefined while no mounted pack brings it. */
export const packPartUrl = (id: PackPart): string | undefined => supplied.get(id)?.values().next().value;

export function onExtraModelsChanged(fn: (event: { type: 'added' | 'removed'; id: string }) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
