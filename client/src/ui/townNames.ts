import type { EdgeDirection } from '@cityzen/shared';

const LABEL: Record<EdgeDirection, string> = { north: 'North', east: 'East', south: 'South', west: 'West' };
const HAS_DIRECTION = /\s(north|east|south|west)$/i;

/** Names that stand on their own. */
const WHOLE = [
  'Amberley', 'Arden', 'Bellhaven', 'Calder', 'Clementine', 'Corvale', 'Elmira', 'Fairhaven', 'Halcyon', 'Harrow',
  'Juniper', 'Kestrel', 'Larkspur', 'Linden', 'Lorne', 'Marlow', 'Meridian', 'Solace', 'Tamarind', 'Wren',
  'New Horizon', 'Port Alder', 'Saint Orla', 'Three Rivers', 'High Meadow', 'Old Orchard', 'Little Harbour', 'Silver Bay',
];
const STARTS = [
  'Alder', 'Ash', 'Birch', 'Bram', 'Bright', 'Cedar', 'Clover', 'Copper', 'Elder', 'Fern', 'Glen', 'Hazel',
  'Heather', 'Iron', 'Lake', 'Maple', 'Mill', 'Moss', 'Oak', 'Raven', 'River', 'Rose', 'Stone', 'Thorn', 'Willow', 'Winter',
];
const ENDS = ['bourne', 'bridge', 'brook', 'bury', 'crest', 'dale', 'field', 'ford', 'gate', 'ham', 'haven', 'mere', 'mouth', 'port', 'stead', 'ton', 'vale', 'wick', 'wood', 'worth'];

const NAMES = [...WHOLE, ...STARTS.flatMap(start => ENDS.map(end => start + end))];
const key = (name: string) => name.trim().toLowerCase();

/** A random town name that is not in `taken`, unless every name is. */
export function randomTownName(taken: Iterable<string> = [], random: () => number = Math.random): string {
  const used = new Set([...taken].map(key));
  // Half the time one of the whole names, which the many built ones would otherwise drown out.
  const free = (names: string[]) => names.filter(name => !used.has(key(name)));
  const whole = free(WHOLE);
  const all = free(NAMES);
  const pool = whole.length && random() < 0.5 ? whole : all.length ? all : NAMES;
  return pool[Math.floor(random() * pool.length)];
}

/**
 * The name offered for a town founded across an edge of `from`. A town lends its
 * name and the direction once ("Ashford East"); after that, and when expanding
 * from a town already named that way, the new town gets a name of its own.
 */
export function suggestTownName(from: string, direction: EdgeDirection, taken: Iterable<string>, random: () => number = Math.random): string {
  const names = [...taken];
  const used = new Set(names.map(key));
  const base = from.trim();
  const directional = `${base} ${LABEL[direction]}`;
  const lent = Object.values(LABEL).some(label => used.has(key(`${base} ${label}`)));
  if (base && !lent && !HAS_DIRECTION.test(base) && directional.length <= 40) return directional;
  return randomTownName(names, random);
}
