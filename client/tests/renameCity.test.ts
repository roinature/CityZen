import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, S2C } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');

function setup() {
  const room = new CityRoom('home', 'Ashford', 'owner', 'Mayor');
  const record = { version: 2 as const, worldId: 'w', clock: room.state.clock, population: [], cities: [{ city: room.state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const events: Array<{ event: string; data: any }> = [];
  const summaries: string[][] = [];
  const host = new LocalCityHost('w', 'owner', record, {
    onCityEvent: (_id: string, event: string, data: any) => events.push({ event, data: structuredClone(data) }),
    onOwnedSummariesChanged: (entries: any[]) => summaries.push(entries.map(e => e.name)),
    onRemoteMigration() {}, persist: async () => {},
  });
  return { host, events, summaries };
}
const savedName = (host: InstanceType<typeof LocalCityHost>) => host.toOwnedWorldRecord().cities[0].city.name;

test('the owner renames a city for the city, the map and the save', () => {
  const { host, events, summaries } = setup();
  try {
    assert.ok(host.handleCommand('home', 'rename', { name: '  Larkspur ' }, 'owner', 'local').success);
    assert.equal(savedName(host), 'Larkspur');
    assert.ok(events.some(e => e.event === S2C.CITY_STATE && e.data.city.name === 'Larkspur'));
    assert.deepEqual(summaries.at(-1), ['Larkspur']);
    assert.equal(host.world.cities[0].name, 'Larkspur');
  } finally { host.stop(); }
});

test('visitors cannot rename a city, and bad names are refused', () => {
  const { host } = setup();
  try {
    assert.equal(host.handleCommand('home', 'rename', { name: 'Mine' }, 'guest', 'peer-1').code, 'FORBIDDEN');
    for (const name of ['', '   ', 'x'.repeat(41), 'a\nb', undefined, 7]) {
      assert.equal(host.handleCommand('home', 'rename', { name }, 'owner', 'local').success, false);
    }
    assert.equal(savedName(host), 'Ashford');
  } finally { host.stop(); }
});
