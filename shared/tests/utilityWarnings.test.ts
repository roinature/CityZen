import test from 'node:test';
import assert from 'node:assert/strict';
import type { UtilitySummary } from '../src/types/resources.js';
import { getUtilityWarnings } from '../src/logic/utilities.js';
import { CityRoom } from '../src/sim/CityRoom.js';

const summary = (over: Partial<UtilitySummary>) => ({
  unpoweredBuildings: 0, brownoutBuildings: 0, powerLoadPct: 50,
  unwateredBuildings: 0, waterLoadPct: 50, backedUpBuildings: 0, sewageLoadPct: 50, ...over,
}) as UtilitySummary;

test('a utility warns when nearly full and alerts when buildings go without', () => {
  assert.deepEqual(getUtilityWarnings(summary({ powerLoadPct: 90 })), {});
  assert.deepEqual(getUtilityWarnings(summary({ brownoutBuildings: 1, waterLoadPct: 91, sewageLoadPct: 120 })),
    { power: 'warn', water: 'warn', sewage: 'warn' });
  assert.deepEqual(getUtilityWarnings(summary({ unpoweredBuildings: 1, unwateredBuildings: 2, backedUpBuildings: 3, powerLoadPct: 120 })),
    { power: 'alert', water: 'alert', sewage: 'alert' });
});

test('a room shares its warnings from the first tick', () => {
  const room = new CityRoom('a', 'A', 'me', 'Me');
  room.worldTick(room.state.clock);
  assert.deepEqual(room.getUtilityWarnings(), { utilityWarnings: getUtilityWarnings(room.state.resources.utilities!) });
});
