import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BuildingType, CityRoom, formatMoney, type CultureConfig } from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const { getHappinessAdvice } = await import('../src/ui/happinessAdvice.ts');

const ROME = JSON.parse(readFileSync(new URL('../../dlc/roman-times/pack.json', import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const { registerCulture, setActiveCulture, unregisterCulture, onActiveCultureChanged } = await import('../src/cart/cultureRegistry.ts');
const SITE = 'jezreel-valley';
const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };

test('the host sets era per town without converting other owned towns, and saves it with them', () => {
  const cities = ['one', 'two'].map(id => ({ city: new CityRoom(id, id, 'owner', 'Mayor').state, createdAt: 1, savedAt: 1 }));
  const record = { version: 2 as const, worldId: 'w', clock: cities[0].city.clock, population: [], cities, savedAt: 1 };
  const host = new LocalCityHost('w', 'owner', record, sink);
  assert.equal(host.getCityState('two')?.eraRules, undefined);
  host.setCulture(ROME, 'one');
  assert.equal(host.getCityState('one')?.eraRules?.requiresPower, false);
  assert.ok(host.getCityState('one')?.disabledBuildings?.includes(BuildingType.ENERGY_NUCLEAR_PLANT));
  // Town "two" stays in its own era!
  assert.equal(host.getCityState('two')?.eraRules, undefined);
  assert.equal(host.getCityState('two')?.cultureId, undefined);

  // Founding a new town with an explicit era only applies to that new town.
  const claimed = host.claimSite(SITE, 'Nova Roma', 'owner', 'Mayor', ROME);
  assert.equal(host.getCityState(String(claimed.cityId))?.cultureId, ROME.id);
  assert.equal(host.getCityState('two')?.cultureId, undefined);

  // Loaded again before the cart is: town "one" is Roman still, "two" stays modern.
  const again = new LocalCityHost('w', 'owner', host.toOwnedWorldRecord(), sink);
  assert.equal(again.getCityState('one')?.eraRules?.requiresPower, false);
  assert.equal(again.getCityState('two')?.eraRules, undefined);
  again.setCulture({ id: 'modern', name: 'Modern' }, 'one');
  assert.equal(again.getCityState('one')?.disabledBuildings, undefined);
  host.stop();
  again.stop();
});

test('prices change with the active era, before anything redraws', () => {
  registerCulture(ROME);
  const seen: string[] = [];
  const off = onActiveCultureChanged(() => seen.push(formatMoney(5)));
  setActiveCulture(ROME.id);
  setActiveCulture('modern');
  setActiveCulture(ROME.id);
  unregisterCulture(ROME.id);
  off();
  assert.deepEqual(seen, ['Æ5', '$5', 'Æ5', '$5']);
});

test('the city advisor does not suggest what the era lacks', () => {
  const room = new CityRoom('c', 'C', 'owner', 'Mayor');
  room.state.resources.population = 500;
  room.state.resources.happiness = 10;
  room.state.resources.money = 5e9;
  const suggested = () => getHappinessAdvice(room.state).flatMap(a => a.action.kind === 'build' ? [a.action.building] : []);
  const first = suggested();
  assert.ok(first.length, 'something is suggested');
  room.state.disabledBuildings = first;
  assert.ok(suggested().every(type => !first.includes(type)));
});
