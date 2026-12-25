/**
 * Pure helpers shared by the Pascal editor's agent bridge and unit tests.
 * Must stay free of CityZen/browser imports because pascal-embed compiles it too.
 */

export interface BridgeNode {
  id: string;
  type: string;
  name?: string;
  parentId?: string | null;
  level?: number;
  children?: string[];
}

const UNAVAILABLE_TOOL = /\b(view_scene|verify_scene|add_object|(get|search|list|set)_[a-z_]+)\b/;

/** Strips sentences that point at Pascal tools this assistant is not given. */
export function sanitizePascalMessage(text: string): string {
  const cleaned = text
    .split(/(?<=[.!?])\s+/)
    .filter(sentence => sentence && !UNAVAILABLE_TOOL.test(sentence))
    .join(' ')
    .trim();
  return cleaned || text.trim();
}

const normalize = (value: string) =>
  value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');

function levelLabel(node: BridgeNode): string {
  return node.name ?? (node.level ? `Floor ${node.level}` : 'Ground floor');
}

function isRoofLevel(nodes: Record<string, BridgeNode>, level: BridgeNode): boolean {
  const children = Object.values(nodes).filter(n => n.parentId === level.id);
  const hasWalls = children.some(n => n.type === 'wall');
  return !hasWalls && children.some(n => n.type === 'roof');
}

/**
 * Resolves a level id or human-friendly name/number (e.g. "ground_floor", "Floor 1", "0")
 * to an actual level node id in the scene.
 */
export function resolveLevelId(
  nodes: Record<string, BridgeNode>,
  requested: string,
): { id: string; note?: string } | { error: string } {
  const direct = nodes[requested];
  if (direct?.type === 'level') return { id: direct.id };

  const levels = Object.values(nodes)
    .filter(n => n.type === 'level')
    .sort((a, b) => (a.level ?? 0) - (b.level ?? 0));

  const describeLevels = () =>
    levels.length
      ? levels.map(l => `${l.id} ("${levelLabel(l)}")`).join(', ')
      : 'none';

  const key = normalize(requested);
  const storeys = levels.filter(l => !isRoofLevel(nodes, l));

  // Exact normalized name match across all levels.
  let match = levels.find(l => normalize(levelLabel(l)) === key);

  // Common ground-floor aliases ("ground", "ground floor", "gf", "level 0", "floor 0", "0").
  if (!match && /^(ground(\s+floor|\s+level)?|gf|0|(floor|level)\s*0|bottom(\s+floor)?)$/.test(key)) {
    match = storeys.find(l => (l.level ?? 0) === 0) ?? storeys[0];
  }

  // Common top-floor / roof aliases.
  if (!match && /^(top(\s+floor)?|highest(\s+floor)?)$/.test(key)) {
    match = storeys[storeys.length - 1];
  }
  if (!match && /^roof(\s+level)?$/.test(key)) {
    match = levels.find(l => isRoofLevel(nodes, l));
  }

  // Numbered floor aliases ("floor 2", "level 2", "2nd floor", "2").
  if (!match) {
    const numMatch = /^(?:(?:floor|level)\s*)?(\d+)(?:st|nd|rd|th)?(?:\s*(?:floor|level))?$/.exec(key);
    if (numMatch) {
      const floorNum = Number(numMatch[1]);
      match = storeys.find(l => (l.level ?? 0) === floorNum);
    }
  }

  if (match) {
    return { id: match.id, note: `level "${requested}" → ${match.id} ("${levelLabel(match)}")` };
  }

  return {
    error: `Level not found: "${requested}". Available levels: ${describeLevels()}.`,
  };
}

/**
 * Resolves a zone id or room name (e.g. "Gym", created earlier in the same plan)
 * to an actual zone node id, preferring rooms on the active level.
 */
export function resolveZoneId(
  nodes: Record<string, BridgeNode>,
  requested: string,
  activeLevelId: string | null,
): { id: string; note?: string } | { error: string } {
  const direct = nodes[requested];
  if (direct?.type === 'zone') return { id: direct.id };

  const zones = Object.values(nodes).filter(n => n.type === 'zone');
  const key = normalize(requested);

  const onActive = activeLevelId ? zones.filter(z => z.parentId === activeLevelId) : [];
  const match =
    onActive.find(z => normalize(z.name ?? '') === key)
    ?? zones.find(z => normalize(z.name ?? '') === key);

  if (match) {
    return { id: match.id, note: `room "${requested}" → ${match.id} ("${match.name ?? 'Room'}")` };
  }

  const list = (onActive.length ? onActive : zones)
    .map(z => `${z.id} ("${z.name ?? 'Room'}")`)
    .join(', ');
  return {
    error: list
      ? `Room not found: "${requested}". Available rooms: ${list}.`
      : `Room not found: "${requested}". There are no rooms on this floor yet.`,
  };
}

/**
 * Resolves an item id or item name (e.g. "Dining table", "Cactus") to an actual item node id,
 * preferring items on the active level.
 */
export function resolveItemId(
  nodes: Record<string, BridgeNode>,
  requested: string,
  activeLevelId: string | null,
): { id: string; note?: string } | null {
  const direct = nodes[requested];
  if (direct) return { id: direct.id };

  const items = Object.values(nodes).filter(n => n.type === 'item');
  const key = normalize(requested);
  if (!key) return null;

  const isOnActive = (item: BridgeNode): boolean => {
    if (!activeLevelId) return false;
    let parentId = item.parentId;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      if (parentId === activeLevelId) return true;
      seen.add(parentId);
      parentId = nodes[parentId]?.parentId;
    }
    return false;
  };

  const onActive = items.filter(isOnActive);
  const findIn = (list: BridgeNode[]) =>
    list.find(i => normalize(i.name ?? '') === key)
    ?? list.find(i => normalize(i.name ?? '').includes(key) || key.includes(normalize(i.name ?? '')));

  const match = findIn(onActive) ?? findIn(items);
  if (!match) return null;
  return { id: match.id, note: `item "${requested}" → ${match.id} ("${match.name ?? 'Item'}")` };
}
