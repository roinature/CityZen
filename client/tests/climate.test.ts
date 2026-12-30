import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  BuildingType, CLIMATE_SEASONS, CityRoom, TEMPERATE_CLIMATE, TRUE_TERRAIN_SCALE, WEATHER_KINDS, buildHeightField, loadSiteRegion,
  resolveClimate, setSiteRegionLoader, validateCultureConfig, type CultureConfig,
} from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const { landPixels } = await import('../src/world/LandMap.ts');
const { scatterTrees } = await import('../src/world/countryTrees.ts');
const { setLandClimate } = await import('../src/world/landClimate.ts');
const { WeatherSystem, pickSeasonalWeather } = await import('../src/scene/WeatherSystem.ts');

setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`../public/terrain/${id}.bin`, import.meta.url))));
const EGYPT = JSON.parse(readFileSync(new URL('../../dlc/age-of-pyramids/pack.json', import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const MODERN: CultureConfig = { id: 'modern', name: 'Modern' };
const DESERT = resolveClimate('desert');
const SITE = 'jezreel-valley';
const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };
const emptyHost = () => new LocalCityHost('w', 'owner', null as never, sink);
/** A road off the east edge, for a town to expand along. */
function roadEast(host: InstanceType<typeof LocalCityHost>, cityId: string): void {
  const { state } = (host as unknown as { rooms: Map<string, CityRoom> }).rooms.get(cityId)!;
  const z = state.grid[63].findIndex(cell => !cell.terrain && !cell.buildingId);
  const id = 'edge-road';
  state.buildings.push({ id, type: BuildingType.ROAD_STREET, position: { x: 63, z }, placedBy: 'owner', placedAt: 0 } as never);
  state.grid[63][z].buildingId = id;
}

test('a climate is a preset with changes, and unusable parts fall back to it', () => {
  assert.deepEqual(resolveClimate(undefined), TEMPERATE_CLIMATE);
  assert.deepEqual(resolveClimate({ preset: 'lava' }), TEMPERATE_CLIMATE);
  const custom = resolveClimate({
    preset: 'desert', woodland: 7, ground: { sand: '#FF0000', rock: 'url(x)' }, weather: { summer: { rain: -1 }, winter: { snow: 1 } },
  });
  assert.equal(custom.ground.sand, '#ff0000');
  assert.equal(custom.ground.rock, DESERT.ground.rock);
  assert.equal(custom.woodland, DESERT.woodland);
  assert.deepEqual(custom.weather.summer, DESERT.weather.summer);
  assert.deepEqual(custom.weather.winter, { snow: 1 });
  assert.deepEqual(resolveClimate(JSON.parse(JSON.stringify(custom))), custom, 'saved and loaded unchanged');
});

test("a DLC's climate is validated", () => {
  const errors = (climate: unknown) => validateCultureConfig({ ...MODERN, climate } as never);
  assert.deepEqual(errors('desert'), []);
  assert.deepEqual(validateCultureConfig(EGYPT), []);
  assert.equal(errors('lava').length, 1);
  assert.equal(errors(null).length, 1);
  assert.equal(errors({ preset: 'desert', woodland: 2, ground: { mud: '#000000', sand: 'red' }, weather: { summer: { hail: 1 }, monsoon: {} } }).length, 6);
});

test('a town keeps the climate it was founded with, and its region shares it', async () => {
  const host = emptyHost();
  const founded = String(host.claimSite(SITE, 'Giza', 'owner', 'Mayor', EGYPT).cityId);
  assert.deepEqual(host.getCityState(founded)?.climate, DESERT);

  roadEast(host, founded);
  const grown = await host.expandTerritory(founded, 'east', 'Saqqara', 'Mayor');
  assert.ok(grown.success, grown.error);
  const second = String(grown.cityId);
  assert.deepEqual(host.getCityState(second)?.climate, DESERT);

  // The later town may change era, but not its region's climate.
  await new Promise(resolve => setTimeout(resolve, 5));
  host.setCulture(MODERN, second);
  assert.equal(host.getCityState(second)?.cultureId, 'modern');
  assert.deepEqual(host.getCityState(second)?.climate, DESERT);

  // Saved with the town, so it needs no DLC.
  const again = new LocalCityHost('w', 'owner', host.toOwnedWorldRecord(), sink);
  again.setCulture(MODERN);
  assert.deepEqual(again.getCityState(founded)?.climate, DESERT);

  // The founding town takes the whole region along.
  again.setCulture(MODERN, founded);
  assert.equal(again.getCityState(founded)?.climate?.preset, 'temperate');
  assert.equal(again.getCityState(second)?.climate?.preset, 'temperate');
  host.stop();
  again.stop();
});

test("towns from before climates were saved take their era's once its DLC is mounted", () => {
  const state = new CityRoom('old', 'Old', 'owner', 'Mayor').state;
  state.cultureId = EGYPT.id;
  const record = { version: 2 as const, worldId: 'w', clock: state.clock, population: [], cities: [{ city: state, createdAt: 1, savedAt: 1 }], savedAt: 1 };
  const host = new LocalCityHost('w', 'owner', record, sink);
  host.setCulture(MODERN);
  host.setCulture({ ...EGYPT, climate: undefined });
  assert.equal(host.getCityState('old')?.climate, undefined, 'nothing is settled before the DLC says');
  host.setCulture(EGYPT);
  assert.deepEqual(host.getCityState('old')?.climate, DESERT);
  host.stop();
});

test('desert land is sand rather than meadow, with few trees', async () => {
  await loadSiteRegion(SITE);
  const tile = { dx: 0, dz: 0, field: buildHeightField(SITE, { tx: 0, tz: 0 }, { scale: TRUE_TERRAIN_SCALE }), lift: 0 };
  const survey = () => {
    const pixels = landPixels(SITE);
    let green = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 1] > pixels[i]) green++;
    return { green: green / (pixels.length / 4), trees: scatterTrees(SITE, { tx: 0, tz: 0 }, [tile]).length };
  };
  const meadow = survey();
  assert.equal(setLandClimate(DESERT), true);
  assert.equal(setLandClimate(resolveClimate('desert')), false, 'the same climate needs no redraw');
  const desert = survey();
  setLandClimate(TEMPERATE_CLIMATE);
  assert.ok(meadow.green > 0.8, `meadow is ${meadow.green} green`);
  assert.equal(desert.green, 0);
  assert.ok(desert.trees > 0 && desert.trees < meadow.trees / 4, `${desert.trees} trees against ${meadow.trees}`);
  assert.deepEqual(survey(), meadow, 'and back again');
});

test('sandstorms blow in deserts and it never snows there', () => {
  const seen = (climate = TEMPERATE_CLIMATE) => new Set(CLIMATE_SEASONS.flatMap(season =>
    Array.from({ length: 400 }, (_, i) => pickSeasonalWeather(season, () => (i + 0.5) / 400, climate))));
  assert.deepEqual([...seen(DESERT)].filter(kind => kind === 'snow'), []);
  assert.ok(seen(DESERT).has('sandstorm'));
  assert.ok(!seen().has('sandstorm'));
  assert.equal(seen().size, WEATHER_KINDS.length - 1);

  const weather = new WeatherSystem(undefined, 'snow', () => 0.1);
  weather.setClimate(DESERT, 'winter');
  assert.notEqual(weather.getKind(), 'snow', 'snow gives way on arriving in a desert');
  weather.setWeather('snow');
  weather.setClimate(DESERT, 'winter');
  assert.equal(weather.getKind(), 'snow', "but the player's own choice stands");
  weather.setWeather('sandstorm', true);
  assert.equal(weather.getParams().dustIntensity, 1);
  weather.setWeather('clear', true);
  assert.equal(weather.getParams().dustIntensity, 0);
});
