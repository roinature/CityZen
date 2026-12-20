import type { Person } from '../types/person.js';
import { MASLOW_NEEDS_ORDERED, createDefaultMaslow } from '../types/person.js';

/**
 * Everyone in a world as a few arrays of numbers, for saving. A database copies these in
 * an instant, where a million separate records would hold up the page for a second.
 */
export interface PackedPopulation {
  format: 'packed-1';
  count: number;
  /** 16 bytes each; all zero for an id that is not a UUID, which is in `otherIds` instead. */
  ids: Uint8Array;
  otherIds: Array<[index: number, id: string]>;
  ages: Uint16Array;
  birthTicks: Float64Array;
  /** One more than the index in `cities` or `zones`; 0 for none. */
  cityOf: Uint32Array;
  zoneOf: Uint32Array;
  cities: string[];
  zones: string[];
  /** Hundredths, for each need in order, one person after another. */
  maslow: Uint16Array;
}

const NEEDS = MASLOW_NEEDS_ORDERED.length;
/** People packed before stopping for the game to draw a frame. */
const PEOPLE_PER_PART = 20_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL = '00000000-0000-0000-0000-000000000000';
/** Where each byte of a UUID starts in its text. */
const BYTE_AT = [0, 2, 4, 6, 9, 11, 14, 16, 19, 21, 24, 26, 28, 30, 32, 34];
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const digit = (code: number) => code < 58 ? code - 48 : code - 87;

export function isPackedPopulation(data: unknown): data is PackedPopulation {
  return (data as PackedPopulation | null)?.format === 'packed-1';
}

/** Numbers each different string from 1, in the order they come. */
class Names {
  readonly list: string[] = [];
  private numbers = new Map<string, number>();

  number(name: string | null | undefined): number {
    if (!name) return 0;
    let number = this.numbers.get(name);
    if (!number) this.numbers.set(name, number = this.list.push(name));
    return number;
  }
}

/** Pack `people`, stopping now and then. Those added to it meanwhile are packed too. */
export function* packPopulation(people: ReadonlyMap<string, Person>): Generator<void, PackedPopulation> {
  let room = people.size;
  let ids = new Uint8Array(room * 16), ages = new Uint16Array(room), birthTicks = new Float64Array(room);
  let cityOf = new Uint32Array(room), zoneOf = new Uint32Array(room), maslow = new Uint16Array(room * NEEDS);
  const resize = (to: number) => {
    const fit = <T extends Uint8Array | Uint16Array | Uint32Array | Float64Array>(from: T, each: number): T => {
      const copy = new (from.constructor as new (length: number) => T)(to * each);
      copy.set(from.subarray(0, Math.min(from.length, copy.length)));
      return copy;
    };
    ids = fit(ids, 16); ages = fit(ages, 1); birthTicks = fit(birthTicks, 1);
    cityOf = fit(cityOf, 1); zoneOf = fit(zoneOf, 1); maslow = fit(maslow, NEEDS);
    room = to;
  };
  const otherIds: Array<[number, string]> = [];
  const cities = new Names(), zones = new Names();

  let i = 0;
  for (const person of people.values()) {
    if (i === room) resize(room + PEOPLE_PER_PART);
    const { id } = person;
    if (UUID.test(id) && id !== NIL) {
      for (let b = 0; b < 16; b++) ids[i * 16 + b] = digit(id.charCodeAt(BYTE_AT[b])) << 4 | digit(id.charCodeAt(BYTE_AT[b] + 1));
    } else {
      otherIds.push([i, id]);
    }
    ages[i] = person.age;
    birthTicks[i] = person.birthTick;
    cityOf[i] = cities.number(person.cityId);
    zoneOf[i] = zones.number(person.residenceZoneId);
    for (let n = 0; n < NEEDS; n++) maslow[i * NEEDS + n] = Math.round(person.maslow[MASLOW_NEEDS_ORDERED[n]] * 100);
    if (++i % PEOPLE_PER_PART === 0) yield;
  }
  // Some may have died meanwhile.
  if (i < room) resize(i);
  return { format: 'packed-1', count: i, ids, otherIds, ages, birthTicks, cityOf, zoneOf, cities: cities.list, zones: zones.list, maslow };
}

export function* unpackPopulation(packed: PackedPopulation): Generator<Person> {
  const { ids, ages, birthTicks, cityOf, zoneOf, cities, zones } = packed;
  const otherIds = new Map(packed.otherIds);
  for (let i = 0; i < packed.count; i++) {
    let id = otherIds.get(i);
    if (id === undefined) {
      id = '';
      for (let b = 0; b < 16; b++) {
        if (b === 4 || b === 6 || b === 8 || b === 10) id += '-';
        id += HEX[ids[i * 16 + b]];
      }
    }
    const maslow = createDefaultMaslow();
    for (let n = 0; n < NEEDS; n++) maslow[MASLOW_NEEDS_ORDERED[n]] = packed.maslow[i * NEEDS + n] / 100;
    yield {
      id, age: ages[i], cityId: cities[cityOf[i] - 1] ?? null, residenceZoneId: zones[zoneOf[i] - 1] ?? null,
      maslow, birthTick: birthTicks[i],
    };
  }
}
