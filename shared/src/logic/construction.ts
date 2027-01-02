import { parcelCells } from './roadParcels.js';
import { GAME_MS_PER_TICK } from '../constants/simulation.js';
import { getEffectiveSize } from './placement.js';
import { isRoad, isRailTrack, isUpgradableBuilding, isZone, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';

/**
 * How long a new road or railway stays marked out before its work starts by itself, so that
 * a contractor's crew can take it on from the start rather than stop it once it is under way.
 */
export const SEGMENT_LEAD_MS = GAME_MS_PER_TICK;
const BUILDING_SETUP_MS = 3 * GAME_MS_PER_TICK;
const BUILDING_WORK_MS = 15 * GAME_MS_PER_TICK;
const EXPANSION_WORK_MS = 21 * GAME_MS_PER_TICK;

const isSegment = (b: PlacedBuilding) => isRoad(b.type) || isRailTrack(b.type);

/**
 * Schedule accepted segments in stroke order, using the host's game clock. Buildings beyond the
 * town's `freeCrews` wait for one (see builders.ts).
 */
export function scheduleConstruction(buildings: PlacedBuilding[], now: number, freeCrews = Infinity): void {
  const segments = buildings.filter(isSegment);
  const first = segments[0]?.position;
  const last = segments.at(-1)?.position;
  let nextSegment = now + SEGMENT_LEAD_MS;
  for (const b of buildings) {
    if (isRoad(b.type) || isRailTrack(b.type)) {
      const dx = first && last ? Math.sign(last.x - first.x) : 0;
      const dz = first && last ? Math.sign(last.z - first.z) : 0;
      const direction = dx || dz ? { dx, dz } : { dx: b.orientation === 'NS' ? 0 : 1, dz: b.orientation === 'NS' ? 1 : 0 };
      const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
      const duration = GAME_MS_PER_TICK * (direction.dx ? w : d);
      b.construction = { start: nextSegment, end: nextSegment + duration, ...direction };
      nextSegment += duration;
    } else if (isUpgradableBuilding(b.type) || (isZone(b.type) && b.developmentLevel)) {
      b.construction = { start: now, end: now + BUILDING_WORK_MS, ...(freeCrews-- > 0 ? {} : { queued: true }) };
    }
  }
}

/** Record the new design immediately, with its previous capacity available during construction. */
export function developZone(b: PlacedBuilding, developmentLevel: number, density: PlacedBuilding['density'], state: CityState): void {
  const previousLevel = b.developmentLevel ?? 0;
  const start = state.clock.gameTimeMs;
  b.construction = {
    start,
    end: start + (previousLevel ? EXPANSION_WORK_MS : BUILDING_WORK_MS),
    ...(previousLevel ? { previousZone: { developmentLevel: previousLevel, density: b.density } } : {}),
  };
  b.developmentLevel = developmentLevel;
  b.density = density;
  b.developedAt = state.tick;
}

/**
 * Whether a contractor's crew can still take on a job, for the town's `buildings`. A road or
 * railway is taken on only at the start of its stroke and before work there has begun: a
 * stroke already being built goes on by itself to the end, instead of stopping half way to
 * wait for a truck to come across town.
 */
export function crewClaimCheck(buildings: readonly PlacedBuilding[]): (b: PlacedBuilding, now: number) => boolean {
  let byEnd: Map<number, PlacedBuilding[]> | null = null;
  /** Whether `b` carries on a stroke: the segment before it ends as it starts, beside it, of its kind. */
  const continues = (b: PlacedBuilding): boolean => {
    if (!byEnd) {
      byEnd = new Map();
      for (const other of buildings) if (other.construction && isSegment(other)) {
        const list = byEnd.get(other.construction.end) ?? [];
        list.push(other);
        byEnd.set(other.construction.end, list);
      }
    }
    return (byEnd.get(b.construction!.start) ?? []).some(previous => {
      if (previous === b || isRoad(previous.type) !== isRoad(b.type)) return false;
      const { w, d } = getEffectiveSize(previous.type, previous.orientation);
      const dx = Math.abs(b.position.x - previous.position.x), dz = Math.abs(b.position.z - previous.position.z);
      return (dx === w && dz === 0) || (dz === d && dx === 0);
    });
  };
  return (b, now) => {
    const c = b.construction;
    if (!c || c.crewStarted || c.queued) return false;
    if (c.crewPending) return true;
    if (!isSegment(b)) return now < Math.min(c.start + BUILDING_SETUP_MS, c.end);
    return now < c.start && !continues(b);
  };
}

export function isUnderConstruction(b: PlacedBuilding, now: number): boolean {
  return !!b.construction && (!!b.construction.crewPending || !!b.construction.queued || now < b.construction.end);
}

/** Simulation view. The full layout continues to reserve every occupied site for placement. */
export function operatingCity(state: CityState, now = state.clock?.gameTimeMs ?? 0): CityState {
  if (state.clock && state.clock.gameTimeMs !== now) state = { ...state, clock: { ...state.clock, gameTimeMs: now } };
  const pending = state.buildings.filter(b => isUnderConstruction(b, now));
  if (!pending.length) return state;
  const changes = new Map<string, PlacedBuilding | null>();
  let grid = state.grid;
  for (const b of pending) {
    const previous = b.construction?.previousZone;
    if (previous) {
      changes.set(b.id, { ...b, developmentLevel: previous.developmentLevel, density: previous.density, construction: undefined });
      continue;
    }
    changes.set(b.id, null);
    if (grid === state.grid) grid = state.grid.slice();
    if (b.parcel) {
      for (const p of parcelCells(b.parcel.boundary, grid.length)) {
        if (grid[p.x] === state.grid[p.x]) grid[p.x] = grid[p.x].slice();
        grid[p.x][p.z] = { ...grid[p.x][p.z], parcelIds: grid[p.x][p.z].parcelIds?.filter(id => id !== b.id) };
      }
      continue;
    }
    const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        const slot = isRailTrack(b.type) ? 'railId' : 'buildingId';
        if (grid[x]?.[z]?.[slot] !== b.id) continue;
        if (grid[x] === state.grid[x]) grid[x] = grid[x].slice();
        grid[x][z] = { ...grid[x][z], [slot]: null };
      }
    }
  }
  const buildings: PlacedBuilding[] = [];
  for (const b of state.buildings) {
    const change = changes.get(b.id);
    if (change !== null) buildings.push(change ?? b);
  }
  return { ...state, grid, buildings };
}
