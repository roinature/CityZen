import { GAME_MS_PER_TICK } from '../constants/simulation.js';
import { getEffectiveSize } from './placement.js';
import { isRoad, isUpgradableBuilding, isZone, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';

/** Schedule accepted segments in stroke order, using the host's game clock. */
export function scheduleConstruction(buildings: PlacedBuilding[], now: number): void {
  const roads = buildings.filter(b => isRoad(b.type));
  const first = roads[0]?.position;
  const last = roads.at(-1)?.position;
  let nextRoad = now;
  for (const b of buildings) {
    if (isRoad(b.type)) {
      const dx = first && last ? Math.sign(last.x - first.x) : 0;
      const dz = first && last ? Math.sign(last.z - first.z) : 0;
      const direction = dx || dz ? { dx, dz } : { dx: b.orientation === 'NS' ? 0 : 1, dz: b.orientation === 'NS' ? 1 : 0 };
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      const duration = GAME_MS_PER_TICK * (direction.dx ? w : d);
      b.construction = { start: nextRoad, end: nextRoad + duration, ...direction };
      nextRoad += duration;
    } else if (isUpgradableBuilding(b.type) || (isZone(b.type) && b.developmentLevel)) {
      b.construction = { start: now, end: now + 3 * GAME_MS_PER_TICK };
    }
  }
}

export function isUnderConstruction(b: PlacedBuilding, now: number): boolean {
  return !!b.construction && now < b.construction.end;
}

/** Simulation view. The full layout continues to reserve every occupied site for placement. */
export function operatingCity(state: CityState, now = state.clock?.gameTimeMs ?? 0): CityState {
  if (state.clock && state.clock.gameTimeMs !== now) state = { ...state, clock: { ...state.clock, gameTimeMs: now } };
  const pending = state.buildings.filter(b => isUnderConstruction(b, now));
  if (!pending.length) return state;
  const ids = new Set(pending.map(b => b.id));
  const grid = state.grid.slice();
  for (const b of pending) {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (grid[x]?.[z]?.buildingId !== b.id) continue;
        if (grid[x] === state.grid[x]) grid[x] = grid[x].slice();
        grid[x][z] = { ...grid[x][z], buildingId: null };
      }
    }
  }
  return { ...state, grid, buildings: state.buildings.filter(b => !ids.has(b.id)) };
}
