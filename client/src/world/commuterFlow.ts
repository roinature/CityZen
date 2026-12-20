import { calculateLaborStats, type CityState, type CommuteLink, type EdgeDirection } from '@cityzen/shared';

/** Headings as traffic and trains count them: out by the east, south, west and north edge. */
const HEADINGS: readonly EdgeDirection[] = ['east', 'south', 'west', 'north'];
/** Share of trips that cross the town's border whoever commutes: visitors and deliveries. */
const VISITOR_SHARE = 0.08;
const MAX_CROSSING_SHARE = 0.8;

/** Commuters crossing each edge of a town, both ways, with one means of transport. */
export interface CommuterFlow {
  /** By the heading that leaves the map there (0 east, 1 south, 2 west, 3 north). */
  byHeading: readonly number[];
  total: number;
  /** Residents who work in town. */
  local: number;
}

// The commuters of a tick are always a new array, so the array can stand for its numbers.
const cache = new WeakMap<readonly CommuteLink[], Record<'road' | 'rail', CommuterFlow>>();

/** Null for a town whose commuters have not been counted yet. */
export function commuterFlow(state: CityState, by: 'road' | 'rail'): CommuterFlow | null {
  const links = state.resources?.commuting;
  if (!links) return null;
  let flows = cache.get(links);
  if (!flows) {
    const road = [0, 0, 0, 0], rail = [0, 0, 0, 0];
    for (const link of links) {
      const flyers = (link.incomingByAir ?? 0) + (link.outgoingByAir ?? 0);
      const riders = (link.incomingByRail ?? 0) + (link.outgoingByRail ?? 0);
      if (link.railDirection) rail[HEADINGS.indexOf(link.railDirection)] += riders;
      if (link.roadDirection) road[HEADINGS.indexOf(link.roadDirection)] += link.incoming + link.outgoing - riders - flyers;
    }
    const local = calculateLaborStats(state).employedLocally;
    const flow = (byHeading: number[]): CommuterFlow => ({ byHeading, total: byHeading.reduce((a, b) => a + b, 0), local });
    flows = { road: flow(road), rail: flow(rail) };
    cache.set(links, flows);
  }
  return flows[by];
}

/**
 * The chance that a trip starting in town leaves it, going by who works where: commuters
 * head out to work, or home again, while people working in town go both ways inside it.
 */
export function leavingChance(flow: CommuterFlow): number {
  const trips = flow.total + 2 * flow.local;
  return Math.min(MAX_CROSSING_SHARE, VISITOR_SHARE + (trips > 0 ? flow.total / trips : 0));
}

/** The chance that a new trip comes in from off the map, over the headings cars can appear at. */
export function enteringChance(flow: CommuterFlow, headings: ReadonlySet<number>): number {
  const trips = 2 * (flow.total + flow.local);
  const arriving = [...headings].reduce((sum, h) => sum + flow.byHeading[h], 0);
  return Math.min(MAX_CROSSING_SHARE, VISITOR_SHARE + (trips > 0 ? arriving / trips : 0));
}

/** One of `items`, each as likely as its weight. */
export function pickWeighted<T>(items: readonly T[], weight: (item: T) => number): T {
  const weights = items.map(weight);
  let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i];
    if (roll < 0) return items[i];
  }
  return items[items.length - 1];
}
