import { isRoundabout, BuildingType, isRoadDrivable, type PlacedBuilding } from '../types/building.js';
import type { CultureStreetNamesConfig } from '../types/culture.js';
import { getEffectiveSize } from './placement.js';

export const STREET_THEMES = {
  garden: { title: 'Garden city', hint: 'Leafy lanes & quiet corners', roots: ['Willow', 'Juniper', 'Magnolia', 'Cedar', 'Fern', 'Orchard', 'Clover', 'Maple', 'Rosewood', 'Laurel', 'Birch', 'Hazel', 'Meadow', 'Ivy', 'Linden', 'Sage'] },
  coastal: { title: 'Coastal light', hint: 'Salt air & golden horizons', roots: ['Harbor', 'Coral', 'Seabreeze', 'Mariner', 'Lighthouse', 'Pearl', 'Driftwood', 'Tidewater', 'Cove', 'Sundown', 'Pelican', 'Lagoon', 'Sandstone', 'Azure', 'Dune', 'Anchor'] },
  heritage: { title: 'Old quarter', hint: 'Stories written in stone', roots: ['Foundry', 'Crown', 'Guild', 'Clocktower', 'Lantern', 'Copper', 'Market', 'Regent', 'Abbey', 'Bastion', 'Chapel', 'Sovereign', 'Millstone', 'Garrison', 'Artisan', 'Hearth'] },
  cosmic: { title: 'After the stars', hint: 'A little wonder, on every block', roots: ['Aurora', 'Lyra', 'Orion', 'Solstice', 'Nova', 'Celeste', 'Equinox', 'Vega', 'Stardust', 'Lunar', 'Andromeda', 'Polaris', 'Nebula', 'Aster', 'Comet', 'Zenith'] },
  roman: { title: 'Imperial Rome', hint: 'Viae, cardines & fora', roots: ['Appia', 'Sacra', 'Flaminia', 'Aurelia', 'Latina', 'Salaria', 'Cassia', 'Nomentana', 'Tiburtina', 'Ostiensis', 'Praenestina', 'Triumphalis', 'Capitolina', 'Palatina', 'Aventina', 'Quirinalis'] },
  egyptian: { title: 'Age of Pyramids', hint: 'Causeways, avenues of gods & Nile paths', roots: ['Ra', 'Horus', 'Isis', 'Osiris', 'Anubis', 'Amun', 'Ptah', 'Thoth', 'Hathor', 'Sobek', 'Khufu', 'Imhotep', 'Memphis', 'Saqqara', 'Nile', 'Lotus'] },
  ww2: { title: 'WW2 Home Front', hint: 'Wartime avenues, victory lanes & airfield ways', roots: ['Victory', 'Churchill', 'Spitfire', 'Dover', 'Allied', 'Liberty', 'Normandy', 'Bletchley', 'Coventry', 'Lancaster', 'Cromwell', 'Trafalgar', 'Ration', 'Blackout', 'Garrison', 'Armistice'] },
} as const;
export type StreetTheme = keyof typeof STREET_THEMES;
export interface StreetNaming { theme: StreetTheme; seed: number; names: Record<string, string>; custom?: CultureStreetNamesConfig }
export interface NamedStreet { id: string; axis: 'x' | 'z'; fixed: number; start: number; end: number; cells: string[]; name: string }

/** Validates and clones a pack-defined CultureStreetNamesConfig, or returns undefined if malformed. */
export function sanitizeCustomStreetNames(raw: unknown): CultureStreetNamesConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const cleanList = (val: unknown): string[] | undefined => {
    if (val === undefined) return undefined;
    if (!Array.isArray(val)) return null as unknown as undefined;
    const out: string[] = [];
    for (const item of val) {
      if (typeof item !== 'string') return null as unknown as undefined;
      const trimmed = item.trim();
      if (!trimmed || trimmed.length > 32 || /[\x00-\x1f\x7f]/.test(trimmed)) return null as unknown as undefined;
      out.push(trimmed);
    }
    return out;
  };
  const roots = cleanList(obj.roots);
  if (!roots || roots.length === 0) return undefined;
  const prefixes = cleanList(obj.prefixes);
  const xPrefixes = cleanList(obj.xPrefixes);
  const zPrefixes = cleanList(obj.zPrefixes);
  const suffixes = cleanList(obj.suffixes);
  const xSuffixes = cleanList(obj.xSuffixes);
  const zSuffixes = cleanList(obj.zSuffixes);
  if ([prefixes, xPrefixes, zPrefixes, suffixes, xSuffixes, zSuffixes].some(v => v === null)) return undefined;
  if (obj.separator !== undefined && (typeof obj.separator !== 'string' || obj.separator.length > 8 || /[\x00-\x1f\x7f]/.test(obj.separator))) {
    return undefined;
  }
  return {
    roots,
    ...(prefixes?.length ? { prefixes } : {}),
    ...(xPrefixes?.length ? { xPrefixes } : {}),
    ...(zPrefixes?.length ? { zPrefixes } : {}),
    ...(suffixes?.length ? { suffixes } : {}),
    ...(xSuffixes?.length ? { xSuffixes } : {}),
    ...(zSuffixes?.length ? { zSuffixes } : {}),
    ...(obj.separator !== undefined ? { separator: obj.separator } : {}),
  };
}

/** Resolves effective street naming for rendering/collection, falling back to the town culture's streetNames/streetTheme. */
export function resolveCultureStreetNaming(
  naming: StreetNaming | undefined,
  culture?: { streetTheme?: StreetTheme; streetNames?: CultureStreetNamesConfig } | null,
): StreetNaming | undefined {
  if (naming) return naming;
  if (!culture?.streetNames && !culture?.streetTheme) return undefined;
  return {
    theme: culture.streetTheme ?? 'heritage',
    seed: 1,
    names: {},
    ...(culture.streetNames ? { custom: culture.streetNames } : {}),
  };
}

/** Updates a town's streetNaming when its culture changes, unless the player has already saved custom street names. */
export function applyCultureStreetNaming(
  current: StreetNaming | undefined,
  culture?: { streetTheme?: StreetTheme; streetNames?: CultureStreetNamesConfig } | null,
): StreetNaming | undefined {
  if (current && Object.keys(current.names).length > 0) return current;
  if (!culture?.streetNames && !culture?.streetTheme) return undefined;
  return {
    theme: culture.streetTheme ?? 'heritage',
    seed: current?.seed ?? 1,
    names: {},
    ...(culture.streetNames ? { custom: culture.streetNames } : {}),
  };
}
export function streetHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export function generatedStreetName(id: string, theme: StreetTheme, seed: number, custom?: CultureStreetNamesConfig): string {
  const hash = streetHash(`${seed}:${id}`);
  if (custom?.roots?.length) {
    const root = custom.roots[hash % custom.roots.length];
    const isX = id.startsWith('x:');
    const prefixes = isX ? (custom.xPrefixes ?? custom.prefixes) : (custom.zPrefixes ?? custom.prefixes);
    const suffixes = isX ? (custom.xSuffixes ?? custom.suffixes) : (custom.zSuffixes ?? custom.suffixes);
    const sep = custom.separator ?? ' ';
    if (prefixes?.length) {
      const prefix = prefixes[Math.floor(hash / custom.roots.length) % prefixes.length];
      return `${prefix}${sep}${root}`;
    }
    if (suffixes?.length) {
      const suffix = suffixes[Math.floor(hash / custom.roots.length) % suffixes.length];
      return `${root}${sep}${suffix}`;
    }
    return root;
  }
  const themeDef = STREET_THEMES[theme] ?? STREET_THEMES.garden;
  const roots = themeDef.roots;
  if (theme === 'roman') {
    const prefixes = id.startsWith('x:') ? ['Via', 'Decumanus', 'Vicus'] : ['Via', 'Cardo', 'Clivus'];
    return `${prefixes[Math.floor(hash / roots.length) % prefixes.length]} ${roots[hash % roots.length]}`;
  }
  if (theme === 'egyptian') {
    const prefixes = id.startsWith('x:') ? ['Causeway of', 'Way of', 'Path of'] : ['Avenue of', 'Processional of', 'Walk of'];
    return `${prefixes[Math.floor(hash / roots.length) % prefixes.length]} ${roots[hash % roots.length]}`;
  }
  if (theme === 'ww2') {
    const endings = id.startsWith('x:') ? ['Road', 'Street', 'Lane', 'Row'] : ['Avenue', 'Way', 'Parade', 'Terrace'];
    return `${roots[hash % roots.length]} ${endings[Math.floor(hash / roots.length) % endings.length]}`;
  }
  const endings = id.startsWith('x:') ? ['Street', 'Way', 'Lane', 'Walk'] : ['Avenue', 'Road', 'Drive', 'Boulevard'];
  return `${roots[hash % roots.length]} ${endings[Math.floor(hash / roots.length) % endings.length]}`;
}
/** Straight connected runs keep their identity through intersections. Named cells carry names into extensions/splits. */
export function collectStreets(buildings: readonly PlacedBuilding[], naming?: StreetNaming): NamedStreet[] {
  const cells = new Set<string>();
  const wide = new Map<string, { id: string; axis: 'x' | 'z' }>();
  for (const b of buildings) {
    if (!isRoadDrivable(b.type) || isRoundabout(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < d; dz++) {
      const key = `${b.position.x + dx},${b.position.z + dz}`; cells.add(key);
      if (w > 1 || d > 1) wide.set(key, { id: b.id, axis: b.orientation === 'NS' ? 'z' : 'x' });
    }
  }
  const streets: NamedStreet[] = [];
  for (const axis of ['x', 'z'] as const) {
    const lines = new Map<number, number[]>();
    for (const key of cells) {
      const [x, z] = key.split(',').map(Number);
      const fixed = axis === 'x' ? z : x, value = axis === 'x' ? x : z;
      const line = lines.get(fixed) ?? []; line.push(value); lines.set(fixed, line);
    }
    for (const [fixed, line] of [...lines].sort((a, b) => a[0] - b[0])) {
      line.sort((a, b) => a - b);
      for (let i = 0; i < line.length;) {
        const start = line[i]; let end = start; i++;
        while (i < line.length && line[i] === end + 1) end = line[i++];
        if (end === start) continue; // A crossing's one-cell transverse slice is not a street.
        const keys = Array.from({ length: end - start + 1 }, (_, j) => `${axis}:${axis === 'x' ? `${start + j},${fixed}` : `${fixed},${start + j}`}`);
        if (keys.every(key => { const owner = wide.get(key.slice(2)); return owner && owner.axis !== axis; })) continue;
        const id = `${axis}:${fixed}:${start}`;
        const votes = new Map<string, number>();
        for (const key of keys) { const n = naming?.names[key]; if (n) votes.set(n, (votes.get(n) ?? 0) + 1); }
        const name = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
          ?? generatedStreetName(id, naming?.theme ?? 'garden', naming?.seed ?? 1, naming?.custom);
        streets.push({ id, axis, fixed, start, end, cells: keys, name });
      }
    }
  }
  // Parallel cells belonging to one avenue/highway are lanes of one named street.
  const parent = streets.map((_, i) => i);
  const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
  const owners = new Map<string, number>();
  streets.forEach((street, i) => {
    for (const cell of street.cells) {
      const owner = wide.get(cell.slice(2));
      if (!owner || owner.axis !== street.axis) continue;
      const key = `${street.axis}:${owner.id}`, other = owners.get(key);
      if (other !== undefined) parent[find(i)] = find(other); else owners.set(key, i);
    }
  });
  const groups = new Map<number, NamedStreet>();
  streets.forEach((street, i) => {
    const root = find(i), group = groups.get(root);
    if (!group) groups.set(root, { ...street, cells: [...street.cells] });
    else { group.cells.push(...street.cells); group.start = Math.min(group.start, street.start); group.end = Math.max(group.end, street.end); }
  });
  for (const street of groups.values()) {
    const votes = new Map<string, number>();
    for (const cell of street.cells) { const name = naming?.names[cell]; if (name) votes.set(name, (votes.get(name) ?? 0) + 1); }
    street.name = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? street.name;
  }
  return [...groups.values()];
}
export function streetNamesAt(streets: readonly NamedStreet[], x: number, z: number): [string, string] {
  return ['x', 'z'].map(axis => streets.find(s => s.axis === axis && s.cells.includes(`${axis}:${x},${z}`))?.name ?? '') as [string, string];
}
