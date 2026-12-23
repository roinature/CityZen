import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, EARTH_SITES, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const { AgentController } = await import('../src/agent/AgentController.ts');
const { TownHalls } = await import('../src/agent/townHall.ts');

function host() {
  const room = new CityRoom('a', 'A', 'owner', 'Mayor');
  Object.assign(room.state, { grid: createEmptyGrid(), buildings: [], siteId: EARTH_SITES[0].id });
  const h = new LocalCityHost('w', 'owner', {
    version: 2, worldId: 'w', clock: { ...room.state.clock, speed: 1 }, population: [], savedAt: 1,
    cities: [{ city: room.state, createdAt: 1, savedAt: 1 }],
  }, { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} });
  const ticking = () => (h as unknown as { engine: { interval: unknown } }).engine.interval !== null;
  return { h, ticking };
}

test('a suspended host stops ticking and picks up again where it was', () => {
  const { h, ticking } = host();
  try {
    h.start();
    assert.equal(ticking(), true);
    h.setSuspended(true);
    assert.equal(ticking(), false);
    h.setSuspended(false);
    assert.equal(ticking(), true);
  } finally { h.stop(); }
});

test('a host suspended before it starts stays still until let go, and a stopped one stays stopped', () => {
  const { h, ticking } = host();
  try {
    h.setSuspended(true);
    h.start();
    assert.equal(ticking(), false);
    h.stop();
    h.setSuspended(false);
    assert.equal(ticking(), false, 'letting go does not restart a stopped host');
  } finally { h.stop(); }
});

test('autopilot waits while the towns are suspended', async () => {
  let suspended = true;
  let asked = 0;
  let looked = 0;
  const controller = new AgentController({
    ids: () => ['a'], state: () => { looked++; return null; }, command: () => ({ success: true }), unlimitedMoney: () => true,
    suspended: () => suspended,
  }, { onLog() {}, onBusy() {} }, new TownHalls());
  const internals = controller as unknown as {
    engine: unknown; autopilot: unknown; autopilotTurn(): Promise<void>; autopilotTimer: ReturnType<typeof setTimeout> | null;
  };
  internals.engine = { complete: async () => { asked++; return '{}'; }, dispose() {} };
  internals.autopilot = { instructions: '', limits: {}, restMs: 1000 };
  try {
    await internals.autopilotTurn();
    assert.deepEqual([asked, looked], [0, 0], 'not even a look at the towns');
    assert.ok(internals.autopilotTimer, 'checks again later');
    clearTimeout(internals.autopilotTimer!);
    suspended = false;
    await internals.autopilotTurn();
    assert.ok(looked > 0, 'goes round the towns once let go');
  } finally {
    internals.autopilot = null;
    if (internals.autopilotTimer) clearTimeout(internals.autopilotTimer);
  }
});
