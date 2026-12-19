import {
  COMMUTE_EXCHANGE_FULL_LINKS, COMMUTE_EXCHANGE_SHARE, RAIL_COMMUTE_SHARE,
} from '../constants/economy.js';
import { isRailTrack } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { CommuteLink } from '../types/resources.js';
import type { EdgeDirection, WorldCityEntry } from '../types/world.js';
import { findAdjacentCity, getNeighborDirection, getOppositeDirection } from './edgeConnections.js';
import { findConnectedCities } from './migration.js';
import { evaluateRailNetwork } from './rail.js';
import { calculateLaborStats } from './labor.js';

interface Town {
  workers: number;
  jobs: number;
  links: Map<string, CommuteLink>;
}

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
 * neighbouring towns whose roads meet at the border, and take the train between
 * any towns with stations on the same line.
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
    towns.set(state.id, { workers: Math.floor(workers), jobs: Math.floor(jobs), links: new Map() });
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
  const offers: Array<{ from: string; to: string; count: number }> = [];
  const offered = new Map<string, number>();
  for (const [from, { links }] of towns) {
    const open = [...links.keys()].reduce((sum, to) => sum + vacancies.get(to)!, 0);
    if (!open || !jobless.get(from)) continue;
    for (const to of links.keys()) {
      const count = jobless.get(from)! * vacancies.get(to)! / open;
      offers.push({ from, to, count });
      offered.set(to, (offered.get(to) ?? 0) + count);
    }
  }
  const accepted = offers.map(({ from, to, count }) => ({
    from, to, count: count > 0 ? Math.floor(count * Math.min(1, vacancies.get(to)! / offered.get(to)!)) : 0,
  }));
  for (const { from, to, count } of accepted) send(from, to, count);
  for (const { from, to } of offers) send(from, to, Math.min(jobless.get(from)!, vacancies.get(to)!));

  for (const { links } of towns.values()) {
    for (const link of links.values()) {
      if (!link.railDirection) continue;
      const share = link.roadDirection ? RAIL_COMMUTE_SHARE : 1;
      link.incomingByRail = Math.round(link.incoming * share);
      link.outgoingByRail = Math.round(link.outgoing * share);
    }
  }

  // Whoever is still jobless would go where jobs open up. Each is promised to one town only,
  // so that the towns around don't all build workplaces for the same people.
  for (const [from, { links }] of towns) {
    const share = Math.floor(jobless.get(from)! / links.size);
    if (!(share > 0)) continue;
    for (const to of links.keys()) towns.get(to)!.links.get(from)!.available = share;
  }

  return new Map([...towns].map(([id, { links }]) =>
    [id, [...links.values()].filter(link => link.incoming > 0 || link.outgoing > 0 || link.available)]));
}
