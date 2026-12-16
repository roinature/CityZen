import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom } from '@cityzen/shared';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const { LocalCityHost, createEmptyWorldRecord } = await import('../src/network/p2p/LocalCityHost.ts');
const { watchForUpdates } = await import('../src/ui/UpdateNotice.ts');

const town = () => new CityRoom('old-town', 'Old Town', 'me', 'Me').state;
function sink() {
  const saved: any[] = [];
  return { saved, onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async (r: unknown) => { saved.push(structuredClone(r)); } };
}

test('a reset world has no towns, a new clock, and remembers which towns were deleted', async () => {
  const s = sink();
  const host = new LocalCityHost('w', 'me', createEmptyWorldRecord('w', ['old-town']), s);
  try {
    assert.deepEqual(host.getOwnedCityIds(), []);
    assert.deepEqual(host.world.cities, []);
    assert.equal(host.world.clock.gameTimeMs, 0);
    await host.flushSave();
    assert.deepEqual(s.saved[0].removedCityIds, ['old-town']);
    assert.deepEqual(s.saved[0].cities, []);
    assert.ok(s.saved[0].population.length > 0, 'new citizens wait to move in');
  } finally { host.discard(); }
});

test('a discarded host never saves its towns again', async () => {
  const s = sink();
  const record = { version: 2 as const, worldId: 'w', clock: town().clock, population: [], cities: [{ city: town(), createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const host = new LocalCityHost('w', 'me', record, s);
  host.start();
  host.discard();
  await host.flushSave();
  host.stop();
  assert.equal(s.saved.length, 0);
});

test('a new version is announced when it replaces another, not on a first visit', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  Object.assign(globalThis, { document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) });
  let checks = 0;
  const worker = (controller: object | null) => Object.assign(new EventTarget(), {
    controller, getRegistration: async () => { checks++; return undefined; },
  }) as unknown as ServiceWorkerContainer;
  let ready = 0;
  const first = worker(null);
  watchForUpdates(first, () => ready++);
  first.dispatchEvent(new Event('controllerchange'));
  assert.equal(ready, 0);
  first.dispatchEvent(new Event('controllerchange'));
  assert.equal(ready, 1);
  const returning = worker({});
  watchForUpdates(returning, () => ready++);
  returning.dispatchEvent(new Event('controllerchange'));
  assert.equal(ready, 2);
  assert.equal(checks, 0);
  t.mock.timers.tick(15 * 60_000);
  assert.equal(checks, 2, 'a game left open keeps checking');
});
