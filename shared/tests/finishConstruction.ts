import type { CityState } from '../dist/index.js';

/** Move the fixture clock to opening time before testing an operating facility. */
export function finishConstruction(state: CityState): void {
  for (const b of state.buildings) {
    if (!b.construction) continue;
    delete b.construction.queued; // As if there had been crews enough for all of it.
    state.clock.gameTimeMs = Math.max(state.clock.gameTimeMs, b.construction.end);
  }
}
