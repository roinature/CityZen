import { AIR_TRAVELLERS_PER_DAY, SMALL_AIRPORT_TRAVELLERS_PER_DAY } from '../constants/capacity.js';
import { getUpgradeOutputMultiplier } from '../constants/upgrades.js';
import {
  AIR_COMMUTE_SHARE, AIR_EXCHANGE_SHARE, AIR_WORKER_SHARE, MAX_TOURIST_APPEAL, TOURIST_SHARE,
  COMMUTE_EXCHANGE_FULL_LINKS, COMMUTE_EXCHANGE_SHARE, RAIL_COMMUTE_SHARE,
} from '../constants/economy.js';
import { BuildingType, INFRA_ART_TYPES, INFRA_TOUR_TYPES, isRailTrack } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { CommuteLink } from '../types/resources.js';
import type { EdgeDirection, WorldCityEntry } from '../types/world.js';
import { findAdjacentCity, getNeighborDirection, getOppositeDirection } from './edgeConnections.js';
import { operatingCity } from './construction.js';
import { findConnectedCities } from './migration.js';
import { evaluateRailNetwork } from './rail.js';
import { calculateLaborStats } from './labor.js';

interface Town {
  workers: number;
  jobs: number;
  links: Map<string, CommuteLink>;
  population: number;
  /** People its airports can fly out and back each day; 0 without one. */
  seats: number;
  /** How many times the usual number of tourists want to see it. */
  appeal: number;
}

const SIGHTS: ReadonlySet<BuildingType> = new Set([...INFRA_TOUR_TYPES, ...INFRA_ART_TYPES]);

/**
 * The towns each town can reach by train: both need a train station, on track that joins
 * up across the borders. The line may run through other towns on the way, with or without
 * a station there. Each comes with the edge the train leaves by.
 */
function findRailConnections(
  states: readonly CityState[], entries: readonly WorldCityEntry[],
): Map<string, Map<string, EdgeDirection>> {
  const lines = entries.flatMap(entry => {
    const state = states.find(s => s.id === entry.cityId);
    return state?.buildings.some(b => isRailTrack(b.type))
      ? evaluateRailNetwork(state).lines.map(line => ({ ...line, entry })) : [];
  });
  const key = (cityId: string, direction: string, along: number): string => `${cityId}|${direction}|${along}`;
  const atBorder = new Map<string, number>();
  lines.forEach((line, i) => {
    for (const b of line.borders) atBorder.set(key(line.entry.cityId, b.direction, b.along), i);
  });

  const reached = new Map<string, Map<string, EdgeDirection>>();
  for (const [start, { entry: home, passengerStations }] of lines.entries()) {
    if (passengerStations === 0) continue;
    const towns = reached.get(home.cityId) ?? new Map<string, EdgeDirection>();
    reached.set(home.cityId, towns);
    const visited = new Set([start]);
    const queue: Array<{ line: number; leaving?: EdgeDirection }> = [{ line: start }];
    for (const { line, leaving } of queue) {
      const { entry, borders } = lines[line];
      if (leaving && lines[line].passengerStations > 0 && entry !== home && !towns.has(entry.cityId)) {
        towns.set(entry.cityId, leaving);
      }
      for (const { direction, along } of borders) {
        const other = findAdjacentCity(entry.position, direction, entries as WorldCityEntry[]);
        const next = other ? atBorder.get(key(other.cityId, getOppositeDirection(direction), along)) : undefined;
        if (next === undefined || visited.has(next)) continue;
        visited.add(next);
        queue.push({ line: next, leaving: leaving ?? direction });
      }
    }
  }
  return reached;
}

/**
 * Who works in which town this tick, for every town given. People drive between
 * neighbouring towns whose roads meet at the border, take the train between any
 * towns with stations on the same line, and fly between any towns with airports,
 * however far apart. Planes carry tourists as well.
 *
 * Some people always work in another town: each pair of towns swaps equally many, which
 * leaves both with as many filled jobs as before. On top of that, workers with no
 * job at home take the jobs those towns cannot fill.
 */
export function calculateCommuting(
  states: readonly CityState[],
  entries: readonly WorldCityEntry[],
): Map<string, CommuteLink[]> {
  const towns = new Map<string, Town>();
  for (const state of states) {
    const { workers, jobs } = calculateLaborStats(state);
    let seats = 0, appeal = 1;
    for (const b of operatingCity(state).buildings) {
      if (b.type === BuildingType.TRANS_AIRPORT) seats += AIR_TRAVELLERS_PER_DAY * getUpgradeOutputMultiplier(b);
      else if (b.type === BuildingType.TRANS_SMALL_AIRPORT) seats += SMALL_AIRPORT_TRAVELLERS_PER_DAY * getUpgradeOutputMultiplier(b);
      else if (SIGHTS.has(b.type)) appeal += getUpgradeOutputMultiplier(b);
    }
    towns.set(state.id, {
      workers: Math.floor(workers), jobs: Math.floor(jobs), links: new Map(),
      population: state.resources.population, seats, appeal: Math.min(MAX_TOURIST_APPEAL, appeal),
    });
  }

  const local = entries.filter(e => towns.has(e.cityId));
  const byRail = findRailConnections(states, local);
  const byRoad = new Map(local.map(e => [e.cityId, new Set(findConnectedCities(e, local).map(c => c.cityId))]));
  for (const { cityId, position } of local) {
    for (const other of local) {
      if (!byRoad.get(cityId)!.has(other.cityId) && !byRail.get(cityId)?.has(other.cityId)) continue;
      const roadDirection = byRoad.get(cityId)!.has(other.cityId) ? getNeighborDirection(position, other.position) : null;
      const railDirection = byRail.get(cityId)?.get(other.cityId);
      towns.get(cityId)!.links.set(other.cityId, {
        cityId: other.cityId, cityName: other.name, incoming: 0, outgoing: 0,
        ...(roadDirection ? { roadDirection } : {}), ...(railDirection ? { railDirection } : {}),
      });
    }
  }
  for (const town of towns.values()) {
    for (const link of town.links.values()) {
      const other = towns.get(link.cityId)!;
      const crowding = Math.max(1, Math.max(town.links.size, other.links.size) / COMMUTE_EXCHANGE_FULL_LINKS);
      link.incoming = link.outgoing = Math.floor(COMMUTE_EXCHANGE_SHARE / crowding
        * Math.min(town.workers, town.jobs, other.workers, other.jobs));
    }
  }

  const jobless = new Map<string, number>();
  const vacancies = new Map<string, number>();
  for (const [id, { workers, jobs }] of towns) {
    jobless.set(id, Math.max(0, workers - jobs));
    vacancies.set(id, Math.max(0, jobs - workers));
  }
  const send = (from: string, to: string, count: number): void => {
    if (count <= 0) return;
    towns.get(from)!.links.get(to)!.outgoing += count;
    towns.get(to)!.links.get(from)!.incoming += count;
    jobless.set(from, jobless.get(from)! - count);
    vacancies.set(to, vacancies.get(to)! - count);
  };

  // Spread the jobless over the vacancies around them in proportion, so that no town is
  // served first; rounding and lopsided regions leave some over, who take what is left.
  // `room` is how many more can make each trip.
  const spread = (reach: ReadonlyMap<string, readonly string[]>, room: (from: string, to: string) => number): void => {
    const offers: Array<{ from: string; to: string; count: number }> = [];
    const offered = new Map<string, number>();
    for (const [from, others] of reach) {
      const open = others.reduce((sum, to) => sum + vacancies.get(to)!, 0);
      if (!open || !jobless.get(from)) continue;
      for (const to of others) {
        const count = Math.min(room(from, to), jobless.get(from)! * vacancies.get(to)! / open);
        offers.push({ from, to, count });
        offered.set(to, (offered.get(to) ?? 0) + count);
      }
    }
    const accepted = offers.map(({ from, to, count }) => ({
      from, to, count: count > 0 ? Math.floor(count * Math.min(1, vacancies.get(to)! / offered.get(to)!)) : 0,
    }));
    for (const { from, to, count } of accepted) send(from, to, count);
    for (const { from, to } of offers) send(from, to, Math.min(jobless.get(from)!, vacancies.get(to)!, room(from, to)));
  };
  spread(new Map([...towns].map(([id, { links }]) => [id, [...links.keys()]])), () => Infinity);

  // Planes. Each airport shares its seats out evenly over the towns it flies to, and a
  // pair of towns gets no more than both ends have for it.
  const airports = local.filter(e => towns.get(e.cityId)!.seats > 0);
  const partners = airports.length - 1;
  const seatsFor = (a: string, b: string, share: number): number =>
    Math.floor(Math.min(towns.get(a)!.seats, towns.get(b)!.seats) * share / partners);
  const onlyByAir = new Map<string, string[]>();
  for (const { cityId } of partners > 0 ? airports : []) {
    const { links, workers, jobs } = towns.get(cityId)!;
    const others = airports.filter(e => e.cityId !== cityId);
    onlyByAir.set(cityId, others.filter(e => !links.has(e.cityId)).map(e => e.cityId));
    for (const { cityId: to, name } of others) {
      if (links.has(to)) continue;
      const other = towns.get(to)!;
      const swap = Math.floor(Math.min(AIR_EXCHANGE_SHARE / partners * Math.min(workers, jobs, other.workers, other.jobs),
        seatsFor(cityId, to, AIR_WORKER_SHARE) / 4));
      links.set(to, { cityId: to, cityName: name, incoming: swap, outgoing: swap });
    }
  }
  spread(onlyByAir, (from, to) => {
    const link = towns.get(from)!.links.get(to)!;
    return Math.max(0, seatsFor(from, to, AIR_WORKER_SHARE) - link.incoming - link.outgoing);
  });
  for (const { cityId } of partners > 0 ? airports : []) {
    const town = towns.get(cityId)!;
    for (const { cityId: to } of airports) {
      if (to === cityId) continue;
      const link = town.links.get(to)!, other = towns.get(to)!;
      const most = Math.floor(seatsFor(cityId, to, AIR_WORKER_SHARE) / 2);
      const flying = (people: number) => link.roadDirection || link.railDirection
        ? Math.min(most, Math.round(people * AIR_COMMUTE_SHARE)) : people;
      link.incomingByAir = flying(link.incoming);
      link.outgoingByAir = flying(link.outgoing);
      const tourists = (from: Town, at: Town) =>
        Math.min(Math.floor(seatsFor(cityId, to, 1 - AIR_WORKER_SHARE) / 2), Math.floor(from.population * TOURIST_SHARE * at.appeal));
      link.touristsIn = tourists(other, town);
      link.touristsOut = tourists(town, other);
    }
  }

  for (const { links } of towns.values()) {
    for (const link of links.values()) {
      if (!link.railDirection) continue;
      const share = link.roadDirection ? RAIL_COMMUTE_SHARE : 1;
      link.incomingByRail = Math.round((link.incoming - (link.incomingByAir ?? 0)) * share);
      link.outgoingByRail = Math.round((link.outgoing - (link.outgoingByAir ?? 0)) * share);
    }
  }

  // Whoever is still jobless would go where jobs open up. Each is promised to one town only,
  // so that the towns around don't all build workplaces for the same people.
  for (const [from, { links }] of towns) {
    const share = Math.floor(jobless.get(from)! / links.size);
    if (!(share > 0)) continue;
    for (const [to, link] of links) {
      const seats = link.roadDirection || link.railDirection ? Infinity
        : seatsFor(from, to, AIR_WORKER_SHARE) - link.incoming - link.outgoing;
      if (seats > 0) towns.get(to)!.links.get(from)!.available = Math.min(share, seats);
    }
  }

  return new Map([...towns].map(([id, { links }]) =>
    [id, [...links.values()].filter(link => link.incoming > 0 || link.outgoing > 0 || link.available || link.touristsIn || link.touristsOut)]));
}
