import { newId as uuid } from './id.js';
import type { PopulationSummary, ZonePopulationEntry } from '../types/resources.js';
import type { PlacedBuilding, ZoneType } from '../types/building.js';
import { BuildingType, isZone } from '../types/building.js';
import {
  type MaslowState,
  type Person,
  LifeStage,
  MaslowNeed,
  MASLOW_NEEDS_ORDERED,
  getLifeStage,
  getPersonHappiness,
  createDefaultMaslow,
} from '../types/person.js';
import { MASLOW_LERP_RATE } from '../constants/simulation.js';
import { getBuildingZoneLevelDef } from '../constants/buildings.js';
import { getDeathProbability } from '../logic/death.js';
import { isPackedPopulation, packPopulation, unpackPopulation, type PackedPopulation } from './packedPopulation.js';
import { adjustTargetsForLifeStage } from '../logic/maslow.js';

// ── Age distribution for generating initial population ──────
const AGE_DISTRIBUTION: Array<{ min: number; max: number; weight: number }> = [
  { min: 0, max: 12, weight: 0.15 },   // children
  { min: 13, max: 17, weight: 0.10 },   // teens
  { min: 18, max: 25, weight: 0.20 },   // young adults
  { min: 26, max: 59, weight: 0.45 },   // adults
  { min: 60, max: 75, weight: 0.10 },   // elders
];

function randomAge(): number {
  const roll = Math.random();
  let cumulative = 0;
  for (const bucket of AGE_DISTRIBUTION) {
    cumulative += bucket.weight;
    if (roll < cumulative) {
      return bucket.min + Math.floor(Math.random() * (bucket.max - bucket.min + 1));
    }
  }
  return 30; // fallback
}

// ── Compact serialization format ────────────────────────────
// [id, age, cityId, p, s, l, e, c, a, sa, birthTick, residenceZoneId?]
export type SerializedPerson = [string, number, string | null, number, number, number, number, number, number, number, number, string | null | undefined];

// Two decimals is plenty for 0–100 satisfaction scores and keeps the saved
// JSON small (full-precision floats, and especially tiny ones, bloat it).
const round2 = (n: number) => Math.round(n * 100) / 100;

function serializePerson(p: Person): SerializedPerson {
  return [
    p.id,
    p.age,
    p.cityId,
    round2(p.maslow[MaslowNeed.PHYSIOLOGICAL]),
    round2(p.maslow[MaslowNeed.SAFETY]),
    round2(p.maslow[MaslowNeed.LOVE_BELONGING]),
    round2(p.maslow[MaslowNeed.ESTEEM]),
    round2(p.maslow[MaslowNeed.COGNITIVE]),
    round2(p.maslow[MaslowNeed.AESTHETIC]),
    round2(p.maslow[MaslowNeed.SELF_ACTUALIZATION]),
    p.birthTick,
    p.residenceZoneId ?? null,
  ];
}

function deserializePerson(t: SerializedPerson): Person {
  return {
    id: t[0],
    age: t[1],
    cityId: t[2],
    residenceZoneId: t[11] ?? null,
    maslow: {
      [MaslowNeed.PHYSIOLOGICAL]: t[3],
      [MaslowNeed.SAFETY]: t[4],
      [MaslowNeed.LOVE_BELONGING]: t[5],
      [MaslowNeed.ESTEEM]: t[6],
      [MaslowNeed.COGNITIVE]: t[7],
      [MaslowNeed.AESTHETIC]: t[8],
      [MaslowNeed.SELF_ACTUALIZATION]: t[9],
    },
    birthTick: t[10],
  };
}

// ── PopulationManager ───────────────────────────────────────

/** Who lives in a city, and what has been counted about them since anyone last moved or changed. */
interface Residents {
  people: Map<string, Person>;
  /** How many live in each residential zone, and who has no home; null until counted, then kept up to date. */
  byZone: Map<string, number> | null;
  homeless: Set<Person>;
  /** How many are at each stage of life; null until counted, then kept up to date. */
  stages: Record<LifeStage, number> | null;
  /** How satisfied they are; in a large town, as of the last time everyone had been updated. */
  averages: Averages | null;
  summary: PopulationSummary | null;
  /** In a large town, whose turn it is to be updated, and the averages of those updated on this round. */
  round: { next: Iterator<Person>; sums: Sums } | null;
}

interface Averages {
  happiness: number;
  /** The happiness of the least happy. */
  lowest: number;
  maslow: MaslowState;
}

interface Sums extends Averages {
  count: number;
}

/**
 * How many residents of a town have their needs updated in one tick. A larger town takes
 * several ticks to get round to everyone, each moving as far as they would have in that
 * time: updating every one of a million people every second would leave no time to draw.
 */
export const MASLOW_UPDATES_PER_TICK = 8_000;

const newStages = (): Record<LifeStage, number> => ({
  [LifeStage.CHILD]: 0, [LifeStage.TEEN]: 0, [LifeStage.YOUNG_ADULT]: 0, [LifeStage.ADULT]: 0, [LifeStage.ELDER]: 0,
});

function newSums(): Sums {
  const maslow = createDefaultMaslow();
  for (const need of MASLOW_NEEDS_ORDERED) maslow[need] = 0;
  return { count: 0, happiness: 0, lowest: Infinity, maslow };
}

function addTo(sums: Sums, person: Person): void {
  const happiness = getPersonHappiness(person.maslow);
  sums.count++;
  sums.happiness += happiness;
  if (happiness < sums.lowest) sums.lowest = happiness;
  for (const need of MASLOW_NEEDS_ORDERED) sums.maslow[need] += person.maslow[need];
}

/** Null if nobody was counted. */
function toAverages({ count, happiness, lowest, maslow }: Sums): Averages | null {
  if (!count) return null;
  const average = createDefaultMaslow();
  for (const need of MASLOW_NEEDS_ORDERED) average[need] = maslow[need] / count;
  return { happiness: happiness / count, lowest, maslow: average };
}

function averagesOf(people: Iterable<Person>): Averages | null {
  const sums = newSums();
  for (const person of people) addTo(sums, person);
  return toAverages(sums);
}

export class PopulationManager {
  private persons: Map<string, Person> = new Map();
  private cityIndex: Map<string, Residents> = new Map();
  private unassigned: Set<string> = new Set();

  /** Generate the initial world population (unassigned to any city). */
  initWorldPopulation(count: number, tick: number): void {
    for (let i = 0; i < count; i++) {
      const person = this.createPerson(null, randomAge(), tick);
      this.persons.set(person.id, person);
      this.unassigned.add(person.id);
    }
  }

  /** Seed a city with people from the unassigned world pool. */
  seedCity(cityId: string, count: number): Person[] {
    const seeded: Person[] = [];
    const iter = this.unassigned.values();

    for (let i = 0; i < count; i++) {
      const next = iter.next();
      if (next.done) break;

      const personId = next.value;
      const person = this.persons.get(personId)!;
      person.cityId = cityId;
      this.unassigned.delete(personId);
      this.addToCityIndex(cityId, personId);
      seeded.push(person);
    }

    return seeded;
  }

  /** Give a new city its first residents, adding people to the world pool if it has too few. */
  foundCity(cityId: string, count: number, tick: number): Person[] {
    this.growWorldPool(count - this.unassigned.size, tick);
    return this.seedCity(cityId, count);
  }

  /**
   * Add newcomers to the unassigned world pool (the countryside growing by itself).
   * Returns how many were added.
   */
  growWorldPool(count: number, tick: number): number {
    for (let i = 0; i < count; i++) {
      const person = this.createPerson(null, randomAge(), tick);
      this.persons.set(person.id, person);
      this.unassigned.add(person.id);
    }
    return Math.max(0, count);
  }

  /**
   * Move the unhappiest residents of a city back to the unassigned world pool.
   * They start over with neutral needs. Returns how many left.
   */
  leaveCity(cityId: string, count: number): number {
    const residents = this.cityIndex.get(cityId);
    if (!residents || count <= 0) return 0;

    const leavers = Array.from(residents.people.values(), person => ({ person, happiness: getPersonHappiness(person.maslow) }))
      .sort((a, b) => a.happiness - b.happiness)
      .slice(0, count)
      .map(({ person }) => person);

    for (const person of leavers) {
      this.removeFromCityIndex(cityId, person.id);
      person.cityId = null;
      person.residenceZoneId = null;
      person.maslow = createDefaultMaslow();
      this.unassigned.add(person.id);
    }
    return leavers.length;
  }

  /**
   * Move unhoused residents back to the unassigned world pool (unhappiest first),
   * falling back to general residents only if fewer unhoused people remain than `count`.
   */
  leaveUnhoused(cityId: string, count: number): number {
    const residents = this.cityIndex.get(cityId);
    if (!residents || count <= 0) return 0;

    this.countByZone(residents);
    const unhoused = Array.from(residents.homeless, person => ({ person, happiness: getPersonHappiness(person.maslow) }))
      .sort((a, b) => a.happiness - b.happiness)
      .slice(0, count)
      .map(({ person }) => person);

    for (const person of unhoused) {
      this.removeFromCityIndex(cityId, person.id);
      person.cityId = null;
      person.residenceZoneId = null;
      person.maslow = createDefaultMaslow();
      this.unassigned.add(person.id);
    }

    const remaining = count - unhoused.length;
    return unhoused.length + (remaining > 0 ? this.leaveCity(cityId, remaining) : 0);
  }

  /** Create a new person born in a city. */
  birth(cityId: string, tick: number): Person {
    const person = this.createPerson(cityId, 0, tick);
    this.persons.set(person.id, person);
    this.addToCityIndex(cityId, person.id);
    return person;
  }

  /** Remove a person (death). */
  death(personId: string): void {
    const person = this.persons.get(personId);
    if (!person) return;

    if (person.cityId) {
      this.removeFromCityIndex(person.cityId, personId);
    } else {
      this.unassigned.delete(personId);
    }
    this.persons.delete(personId);
  }

  /** Age all persons by 1 year. */
  ageAll(): void {
    for (const person of this.persons.values()) {
      person.age += 1;
    }
    for (const residents of this.cityIndex.values()) residents.stages = residents.summary = null;
  }

  /** Process deaths for a specific city. Returns removed persons. */
  processCityDeaths(cityId: string): Person[] {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return [];

    const deceased: Person[] = [];
    for (const person of Array.from(residents.people.values())) {
      const prob = getDeathProbability(person);
      if (prob >= 1 || Math.random() < prob) {
        deceased.push(person);
        this.death(person.id);
      }
    }
    return deceased;
  }

  /** Process deaths for unassigned population. Returns removed persons. */
  processUnassignedDeaths(): Person[] {
    const deceased: Person[] = [];
    for (const pid of Array.from(this.unassigned)) {
      const person = this.persons.get(pid)!;
      const prob = getDeathProbability(person);
      if (prob >= 1 || Math.random() < prob) {
        deceased.push(person);
        this.death(pid);
      }
    }
    return deceased;
  }

  /** Move a person from one city to another. Clears zone assignment (re-assigned on next tick). */
  migrate(personId: string, fromCityId: string, toCityId: string): void {
    const person = this.persons.get(personId);
    if (!person || person.cityId !== fromCityId) return;

    this.removeFromCityIndex(fromCityId, personId);
    person.cityId = toCityId;
    person.residenceZoneId = null; // Will be re-assigned in next zone assignment pass
    this.addToCityIndex(toCityId, personId);
  }

  /**
   * Remove a set of residents from a local city and return them serialized for
   * peer-to-peer transfer to another city's owner.
   */
  extractCityPersons(cityId: string, personIds: string[]): SerializedPerson[] {
    const extracted: SerializedPerson[] = [];
    for (const personId of personIds) {
      const person = this.persons.get(personId);
      if (!person || person.cityId !== cityId) continue;
      this.removeFromCityIndex(cityId, personId);
      this.persons.delete(personId);
      extracted.push(serializePerson({ ...person, residenceZoneId: null }));
    }
    return extracted;
  }

  /**
   * Admit serialized persons transferred from another peer into a local city.
   * Clears their previous zone assignment so they settle into local housing, unless
   * `keepHomes` says that the town came with them.
   */
  admitPersons(cityId: string, data: unknown[], keepHomes = false): number {
    let admitted = 0;
    for (const tuple of data) {
      if (!Array.isArray(tuple) || tuple.length < 11) continue;
      const person = deserializePerson(tuple as SerializedPerson);
      if (this.persons.has(person.id)) continue;
      person.cityId = cityId;
      if (!keepHomes) person.residenceZoneId = null;
      this.persons.set(person.id, person);
      this.addToCityIndex(cityId, person.id);
      admitted++;
    }
    return admitted;
  }

  /** Everyone in a city, serialized, homes included. */
  serializeCity(cityId: string): SerializedPerson[] {
    return this.viewCityPopulation(cityId).map(serializePerson);
  }

  /** Get all persons in a city. Callers may change how satisfied they are, but not where they live. */
  getCityPopulation(cityId: string): Person[] {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return [];
    residents.averages = residents.summary = null;
    return Array.from(residents.people.values());
  }

  /** Everyone in a city, only to look at. */
  viewCityPopulation(cityId: string): readonly Person[] {
    return Array.from(this.cityIndex.get(cityId)?.people.values() ?? []);
  }

  /** How happy the least happy resident is, as of the last update; Infinity where nobody lives. */
  getLowestHappiness(cityId: string): number {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return Infinity;
    return (residents.averages ??= averagesOf(residents.people.values()))?.lowest ?? Infinity;
  }

  /** Get population count for a city. */
  getCityPopulationCount(cityId: string): number {
    return this.cityIndex.get(cityId)?.people.size ?? 0;
  }

  /** Demographic summary for a city. Shared until something changes: don't modify it. */
  getCityPopulationSummary(cityId: string): PopulationSummary {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return this.summarize(undefined);
    return residents.summary ??= this.summarize(residents);
  }

  private summarize(residents: Residents | undefined): PopulationSummary {
    const total = residents?.people.size ?? 0;
    const stages = residents ? residents.stages ?? this.countStages(residents) : newStages();
    const { happiness, maslow } = (residents && total > 0 ? residents.averages ??= averagesOf(residents.people.values()) : null)
      ?? { happiness: 50, maslow: createDefaultMaslow() };
    const averageMaslow = createDefaultMaslow();
    for (const need of MASLOW_NEEDS_ORDERED) averageMaslow[need] = Math.round(maslow[need]);
    return {
      total,
      children: stages[LifeStage.CHILD],
      teens: stages[LifeStage.TEEN],
      youngAdults: stages[LifeStage.YOUNG_ADULT],
      adults: stages[LifeStage.ADULT],
      elders: stages[LifeStage.ELDER],
      averageHappiness: Math.round(happiness),
      averageMaslow,
    };
  }

  private countStages(residents: Residents): Record<LifeStage, number> {
    const stages = newStages();
    for (const person of residents.people.values()) stages[getLifeStage(person.age)]++;
    return residents.stages = stages;
  }

  /** Total persons in the world (all cities + unassigned). */
  getTotalPopulation(): number {
    return this.persons.size;
  }

  /** Number of unassigned persons in the world pool. */
  getUnassignedCount(): number {
    return this.unassigned.size;
  }

  /** Get fertile count (young adults + adults) for a city. */
  getCityFertileCount(cityId: string): number {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return 0;
    const stages = residents.stages ?? this.countStages(residents);
    return stages[LifeStage.YOUNG_ADULT] + stages[LifeStage.ADULT];
  }

  /** Get average Maslow need value for a city's population. */
  getCityAverageMaslowNeed(cityId: string, need: MaslowNeed): number {
    const people = this.cityIndex.get(cityId)?.people;
    if (!people?.size) return 50;
    let total = 0;
    for (const person of people.values()) {
      total += person.maslow[need];
    }
    return total / people.size;
  }

  /**
   * Move each resident's Maslow levels toward their targets. `zoneTargets`
   * gives per-residential-zone targets (neighbourhood service coverage);
   * residents without a zone, or in a zone not listed, use `baseTargets`.
   * Call once per tick; see MASLOW_UPDATES_PER_TICK for what it does in a large town.
   */
  updateCityMaslow(
    cityId: string,
    baseTargets: Record<MaslowNeed, number>,
    zoneTargets?: ReadonlyMap<string, Record<MaslowNeed, number>>,
  ): void {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return;
    residents.summary = null;
    const { size } = residents.people;
    const inTurns = size > MASLOW_UPDATES_PER_TICK;
    if (!inTurns) residents.averages = residents.round = null;
    const round = inTurns ? residents.round ??= { next: residents.people.values(), sums: newSums() } : null;
    const people = round?.next ?? residents.people.values();
    const rate = round ? 1 - (1 - MASLOW_LERP_RATE) ** Math.ceil(size / MASLOW_UPDATES_PER_TICK) : MASLOW_LERP_RATE;

    // Neighbours at the same stage of life share their targets.
    const adjusted = new Map<Record<MaslowNeed, number>, Partial<Record<LifeStage, Record<MaslowNeed, number>>>>();
    for (let updated = 0; !round || updated < MASLOW_UPDATES_PER_TICK; updated++) {
      const turn = people.next();
      if (turn.done) {
        if (round) {
          residents.averages = toAverages(round.sums);
          residents.round = null;
        }
        break;
      }
      const person = turn.value;
      const lifeStage = getLifeStage(person.age);
      const base = (person.residenceZoneId ? zoneTargets?.get(person.residenceZoneId) : undefined) ?? baseTargets;
      let byStage = adjusted.get(base);
      if (!byStage) adjusted.set(base, byStage = {});
      const targets = byStage[lifeStage] ??= adjustTargetsForLifeStage(base, lifeStage);

      for (const need of MASLOW_NEEDS_ORDERED) {
        const current = person.maslow[need];
        const target = targets[need];
        // Lerp toward target, snapping once close. Without the snap, needs whose
        // target is 0 decay into subnormal floats (e.g. 5e-324) that Postgres
        // JSONB stores as ~1,000-digit decimals, bloating the saved population.
        const next = current + (target - current) * rate;
        person.maslow[need] = Math.abs(target - next) < 0.01 ? target : next;
      }
      if (round) addTo(round.sums, person);
    }
  }

  // ── Zone Population Tracking ─────────────────────────────────

  /**
   * Assign city residents to residential zones based on capacity.
   * Clears invalid assignments (demolished zones) and fills unassigned people
   * into zones with available capacity.
   */
  assignPeopleToZones(cityId: string, buildings: PlacedBuilding[]): void {
    const residents = this.cityIndex.get(cityId);
    if (!residents) return;

    // Build lookup of residential zones with their capacities
    const residentialZones: Array<{ id: string; capacity: number }> = [];
    for (const b of buildings) {
      if (isZone(b.type) && b.type === BuildingType.ZONE_RESIDENTIAL && b.developmentLevel && b.developmentLevel > 0) {
        const levelDef = getBuildingZoneLevelDef(b);
        residentialZones.push({ id: b.id, capacity: levelDef.populationCapacity });
      }
    }

    const capacityByZone = new Map(residentialZones.map(z => [z.id, z.capacity] as const));
    let zoneCounts = this.countByZone(residents);

    // First pass: empty demolished homes and evict any overflow from downsized zones
    let needsRecount = false;
    for (const [id, count] of zoneCounts) {
      const cap = capacityByZone.get(id);
      if (cap === undefined || count > cap) {
        needsRecount = true;
        break;
      }
    }
    if (needsRecount) {
      const keptByZone = new Map<string, number>();
      for (const person of residents.people.values()) {
        if (!person.residenceZoneId) continue;
        const cap = capacityByZone.get(person.residenceZoneId);
        const kept = keptByZone.get(person.residenceZoneId) ?? 0;
        if (cap === undefined || kept >= cap) {
          person.residenceZoneId = null;
        } else {
          keptByZone.set(person.residenceZoneId, kept + 1);
        }
      }
      residents.byZone = null;
      zoneCounts = this.countByZone(residents);
    }

    // Second pass: fill the zones with room to spare, in order. One that is full stays full.
    let next = 0;
    for (const person of residents.homeless) {
      while (next < residentialZones.length
        && (zoneCounts.get(residentialZones[next].id) || 0) >= residentialZones[next].capacity) next++;
      if (next === residentialZones.length) break;
      const { id } = residentialZones[next];
      person.residenceZoneId = id;
      residents.homeless.delete(person);
      zoneCounts.set(id, (zoneCounts.get(id) || 0) + 1);
    }
  }

  /**
   * Get zone population entries for all zones in a city (residential, commercial, industrial).
   * For residential: actual person count. For commercial/industrial: derived from development level.
   */
  getZonePopulations(cityId: string, buildings: PlacedBuilding[]): ZonePopulationEntry[] {
    const entries: ZonePopulationEntry[] = [];
    const residents = this.cityIndex.get(cityId);
    const zoneCounts: ReadonlyMap<string, number> = residents ? this.countByZone(residents) : new Map();

    for (const b of buildings) {
      if (!isZone(b.type) || !b.developmentLevel || b.developmentLevel <= 0) continue;

      const levelDef = getBuildingZoneLevelDef(b);

      if (b.type === BuildingType.ZONE_RESIDENTIAL) {
        entries.push({
          buildingId: b.id,
          population: zoneCounts.get(b.id) || 0,
          capacity: levelDef.populationCapacity,
        });
      } else {
        // Commercial/industrial: report job capacity and fill based on development level
        const maxLevel = 3;
        const fillRatio = b.developmentLevel / maxLevel;
        entries.push({
          buildingId: b.id,
          population: Math.round(fillRatio * levelDef.jobs),
          capacity: levelDef.jobs,
        });
      }
    }

    return entries;
  }

  // ── Serialization ──────────────────────────────────────────

  serialize(): SerializedPerson[] {
    return Array.from(this.persons.values()).map(serializePerson);
  }

  /** Everyone in the form they are saved in, packed a part at a time. */
  packing(): Generator<void, PackedPopulation> {
    return packPopulation(this.persons);
  }

  /** Accepts a packed population, or one person after another as `serialize` gives them. */
  static deserialize(data: unknown[] | PackedPopulation): PopulationManager {
    const pm = new PopulationManager();
    for (const item of isPackedPopulation(data) ? unpackPopulation(data) : data) {
      const person = Array.isArray(item) ? deserializePerson(item as SerializedPerson) : item as Person;
      pm.persons.set(person.id, person);
      if (person.cityId) {
        pm.addToCityIndex(person.cityId, person.id);
      } else {
        pm.unassigned.add(person.id);
      }
    }
    return pm;
  }

  // ── Private helpers ────────────────────────────────────────

  private countByZone(residents: Residents): Map<string, number> {
    if (residents.byZone) return residents.byZone;
    const counts = new Map<string, number>();
    residents.homeless.clear();
    for (const person of residents.people.values()) {
      const { residenceZoneId } = person;
      if (residenceZoneId) counts.set(residenceZoneId, (counts.get(residenceZoneId) || 0) + 1);
      else residents.homeless.add(person);
    }
    return residents.byZone = counts;
  }

  private createPerson(cityId: string | null, age: number, tick: number): Person {
    return {
      id: uuid(),
      age,
      cityId,
      maslow: createDefaultMaslow(),
      birthTick: tick,
    };
  }

  private addToCityIndex(cityId: string, personId: string): void {
    let residents = this.cityIndex.get(cityId);
    if (!residents) {
      residents = { people: new Map(), byZone: null, homeless: new Set(), stages: null, averages: null, summary: null, round: null };
      this.cityIndex.set(cityId, residents);
    }
    const person = this.persons.get(personId)!;
    residents.people.set(personId, person);
    this.recount(residents, person, 1);
  }

  private removeFromCityIndex(cityId: string, personId: string): void {
    const residents = this.cityIndex.get(cityId);
    const person = residents?.people.get(personId);
    if (residents && person) {
      residents.people.delete(personId);
      this.recount(residents, person, -1);
      if (residents.people.size === 0) this.cityIndex.delete(cityId);
    }
  }

  /** Keep the counts right as someone moves in (1) or out (-1), still with the home they have or had here. */
  private recount(residents: Residents, person: Person, change: 1 | -1): void {
    residents.summary = null;
    // One person among thousands hardly changes the averages, which the next round works out anyway.
    if (residents.people.size <= MASLOW_UPDATES_PER_TICK) residents.averages = null;
    if (residents.stages) residents.stages[getLifeStage(person.age)] += change;
    if (!residents.byZone) return;
    const home = person.residenceZoneId;
    if (!home) {
      if (change > 0) residents.homeless.add(person);
      else residents.homeless.delete(person);
      return;
    }
    const left = (residents.byZone.get(home) ?? 0) + change;
    if (left > 0) residents.byZone.set(home, left);
    else residents.byZone.delete(home);
  }
}
