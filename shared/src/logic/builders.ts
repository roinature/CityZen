import { BUILDER_SHARE, BUILDERS_PER_CREW, MAX_BUILDING_CREWS, MIN_BUILDING_CREWS } from '../constants/simulation.js';
import { isRailTrack, isRoad, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import { isUnderConstruction } from './construction.js';
import { countWorkers } from './labor.js';

export interface BuilderStats {
  /** Building crews the town's workers make up: the most buildings it can work on at once. */
  crews: number;
  /** Crews at work, or on their way to it. Can exceed `crews` if the town has lost workers since they began. */
  busy: number;
  /** Buildings waiting for a crew, the next to start first. */
  queue: PlacedBuilding[];
}

export function countBuildingCrews(state: CityState): number {
  const crews = Math.floor(countWorkers(state) * BUILDER_SHARE / BUILDERS_PER_CREW + 1e-9);
  return Math.min(MAX_BUILDING_CREWS, Math.max(MIN_BUILDING_CREWS, crews));
}

/** Roads and railways have contractors of their own, and take none of the town's crews. */
export function getBuilderStats(state: CityState): BuilderStats {
  const now = state.clock?.gameTimeMs ?? 0;
  let busy = 0;
  const queue: PlacedBuilding[] = [];
  for (const b of state.buildings) {
    if (!b.construction || isRoad(b.type) || isRailTrack(b.type)) continue;
    if (b.construction.queued) queue.push(b);
    else if (isUnderConstruction(b, now)) busy++;
  }
  return { crews: countBuildingCrews(state), busy, queue };
}

/** Crews that new work can have: none while earlier work is still waiting for one. */
export function countFreeCrews(state: CityState): number {
  const { crews, busy, queue } = getBuilderStats(state);
  return Math.max(0, crews - busy - queue.length);
}

/** Gives free crews to the buildings waiting for one, in the order they were placed. Changes them in place. */
export function startQueuedConstruction(state: CityState): PlacedBuilding[] {
  const { crews, busy, queue } = getBuilderStats(state);
  const started = queue.slice(0, Math.max(0, crews - busy));
  const now = state.clock.gameTimeMs;
  for (const b of started) {
    const { queued: _, ...work } = b.construction!;
    b.construction = { ...work, start: now, end: now + work.end - work.start };
  }
  return started;
}
