import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGeoAnchor, CityRoom, PopulationManager, type WorldCityEntry } from '@cityzen/shared';
import { DEFAULT_REAL_WORLD_MAPS, openRealMap, readRealWorldMapsEnabled } from '../src/realmap/realMapGate.ts';
import { citiesToGeoJSON, splitPlacedCities, parseNominatimResults, comingSoonImportPlugin } from '../src/realmap/realMapModel.ts';
import { LocalStore } from '../src/network/p2p/LocalStore.ts';

function entry(cityId: string, extra: Partial<WorldCityEntry> = {}): WorldCityEntry {
  return {
    cityId, ownerId: 'p1', ownerName: 'You', name: cityId, position: { wx: 0, wz: 0 },
    population: 100, happiness: 50, ...extra,
  };
}

test('Real-world maps is off by default, including for saves without the option', () => {
  assert.equal(DEFAULT_REAL_WORLD_MAPS, false);
  assert.equal(readRealWorldMapsEnabled(undefined), false);
  assert.equal(readRealWorldMapsEnabled({ getItem: () => null }), false);
  assert.equal(readRealWorldMapsEnabled({ getItem: () => JSON.stringify({ shadowsEnabled: true }) }), false);
  assert.equal(readRealWorldMapsEnabled({ getItem: () => JSON.stringify({ realWorldMaps: 'yes' }) }), false);
  assert.equal(readRealWorldMapsEnabled({ getItem: () => '{broken' }), false);
  assert.equal(readRealWorldMapsEnabled({ getItem: () => JSON.stringify({ realWorldMaps: true }) }), true);
});

test('with the setting off the lazy map loader is never called', async () => {
  let calls = 0;
  const result = await openRealMap({
    enabled: readRealWorldMapsEnabled({ getItem: () => null }),
    load: async () => { calls++; return {}; },
    onFallback: () => assert.fail('no fallback when simply off'),
  });
  assert.equal(result, null);
  assert.equal(calls, 0);
});

test('with the setting on the loader runs and returns the module', async () => {
  let calls = 0;
  const result = await openRealMap({ enabled: true, load: async () => { calls++; return { ok: true }; }, onFallback: () => {} });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 1);
});

test('when the lazy loader rejects, the fallback notice path runs', async () => {
  const notices: string[] = [];
  const result = await openRealMap({
    enabled: true,
    load: async () => { throw new Error('offline'); },
    onFallback: message => notices.push(message),
  });
  assert.equal(result, null);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /usual World Map/);
});

test('geo is optional, validated, and round-trips through save/load', async () => {
  const plain = new CityRoom('c0', 'Old Town', 'p1', 'Alice');
  assert.equal(plain.state.geo, undefined);
  assert.equal(normalizeGeoAnchor(undefined), undefined);
  assert.equal(normalizeGeoAnchor({ lat: 95, lon: 0 }), undefined);
  assert.equal(normalizeGeoAnchor({ lat: '1', lon: 2 }), undefined);

  const jerusalem = new CityRoom('c1', 'Jerusalem', 'p1', 'Alice');
  jerusalem.state.geo = { lat: 31.7683, lon: 35.2137 };
  const telAviv = new CityRoom('c2', 'Tel Aviv', 'p1', 'Alice');
  telAviv.state.geo = { lat: 32.0853, lon: 34.7818 };
  const pm = new PopulationManager();
  pm.initWorldPopulation(10, 0);

  const store = new LocalStore();
  await store.saveOwnedWorld({
    version: 2,
    worldId: 'geo-world',
    clock: { gameTimeMs: 0, speed: 1, gameDay: 1, gameYear: 1 },
    population: pm.serialize(),
    cities: [plain, jerusalem, telAviv].map(room => ({ city: room.state, createdAt: 1, savedAt: 1 })),
    savedAt: 1,
  });
  const loaded = await store.loadOwnedWorld('geo-world');
  assert.ok(loaded);
  const byId = new Map(loaded.cities.map(c => [c.city.id, c.city]));
  assert.equal(byId.get('c0')!.geo, undefined);
  assert.deepEqual(byId.get('c1')!.geo, { lat: 31.7683, lon: 35.2137 });
  assert.deepEqual(byId.get('c2')!.geo, { lat: 32.0853, lon: 34.7818 });

  // Backup export/import keeps it too.
  const backup = await store.exportBackup('geo-world');
  await store.importBackup(backup, 'geo-world-2');
  const restored = await store.loadOwnedWorld('geo-world-2');
  assert.deepEqual(restored!.cities.find(c => c.city.id === 'c1')!.city.geo, { lat: 31.7683, lon: 35.2137 });
});

test('cities map to GeoJSON markers with lon/lat, era colour and population; others are unplaced', () => {
  const cities = [
    entry('j', { name: 'Jerusalem', geo: { lat: 31.7683, lon: 35.2137 }, population: 12345, cultureId: 'imperial-rome' }),
    entry('t', { name: 'Tel Aviv', geo: { lat: 32.0853, lon: 34.7818 }, ownerId: 'p2' }),
    entry('u', { name: 'Unplaced' }),
    entry('bad', { geo: { lat: 200, lon: 0 } }),
  ];
  const { placed, unplaced } = splitPlacedCities(cities, new Set(['j', 'u']), 'p1');
  assert.deepEqual(placed.map(c => c.cityId), ['j', 't']);
  assert.deepEqual(unplaced.map(c => c.cityId), ['u', 'bad']);
  assert.equal(placed[0].owned, true);
  assert.equal(placed[1].owned, false);

  const era = (id: string | undefined) => id === 'imperial-rome' ? { label: 'Imperial Rome', accent: '#aa3333' } : { label: 'Modern', accent: '#3366aa' };
  const fc = citiesToGeoJSON(placed, era, 'p1');
  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, 2);
  const [j, t] = fc.features;
  assert.deepEqual(j.geometry, { type: 'Point', coordinates: [35.2137, 31.7683] });
  assert.equal(j.properties.name, 'Jerusalem');
  assert.equal(j.properties.eraLabel, 'Imperial Rome');
  assert.equal(j.properties.eraAccent, '#aa3333');
  assert.equal(j.properties.population, 12345);
  assert.equal(j.properties.populationLabel, '12,345 residents');
  assert.equal(j.properties.yours, true);
  assert.deepEqual(t.geometry.coordinates, [34.7818, 32.0853]);
  assert.equal(t.properties.eraLabel, 'Modern');
  assert.equal(t.properties.yours, false);
});

test('Nominatim results are parsed defensively and the step-2 import action is disabled', () => {
  const results = parseNominatimResults([
    { display_name: 'Jerusalem', lat: '31.77', lon: '35.21' },
    { display_name: 'bad', lat: 'x', lon: '1' },
    null,
  ]);
  assert.deepEqual(results, [{ name: 'Jerusalem', lat: 31.77, lon: 35.21 }]);
  assert.equal(comingSoonImportPlugin.enabled, false);
});
