import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Color } from 'three';
import {
  BuildingType, CLIMATE_SEASONS, CityRoom, TEMPERATE_CLIMATE, TRUE_TERRAIN_SCALE, WEATHER_KINDS, applySiteTerrain, buildHeightField, createEmptyGrid,
  loadSiteRegion, siteDatum, terrainCell,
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
const ALPINE = resolveClimate('alpine');
const LHASA = 'lhasa-valley';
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
  const founded = String(host.claimSite('nile-valley', 'Giza', 'owner', 'Mayor', EGYPT).cityId);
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

test('a snow line and the wind are checked, and a town saved before them has none', () => {
  const errors = (climate: unknown) => validateCultureConfig({ ...MODERN, climate } as never).length;
  assert.equal(errors({ preset: 'alpine', snowLine: 900, wind: 2 }), 0);
  assert.equal(errors({ preset: 'alpine', snowLine: -5, wind: 40 }), 2);
  assert.equal(resolveClimate({ preset: 'alpine', snowLine: 900 }).snowLine, 900);
  const { snowLine: _line, wind: _wind, ...old } = DESERT;
  assert.deepEqual(resolveClimate(old), DESERT);
});

test('Lhasa is alpine by itself, unless the era brings its own climate', () => {
  const host = emptyHost();
  const lhasa = String(host.claimSite(LHASA, 'Lhasa', 'owner', 'Mayor', MODERN).cityId);
  const plain = String(host.claimSite(SITE, 'Plain', 'owner', 'Mayor', MODERN).cityId);
  assert.deepEqual(host.getCityState(lhasa)?.climate, ALPINE);
  assert.equal(host.getCityState(plain)?.climate?.preset, 'temperate');
  host.setCulture(EGYPT, lhasa);
  assert.equal(host.getCityState(lhasa)?.climate?.preset, 'desert');
  host.setCulture(MODERN, lhasa);
  assert.equal(host.getCityState(lhasa)?.climate?.preset, 'alpine');
  host.stop();
});

test('Lhasa has a wide floor to build on, and mountains around it', async () => {
  await loadSiteRegion(LHASA);
  const grid = createEmptyGrid();
  applySiteTerrain(grid, LHASA);
  const open = grid.flat().filter(cell => !cell.terrain).length / 4096;
  assert.ok(open > 0.75, `${open} of it is open`);
  let peak = 0;
  for (let x = -128; x < 192; x += 2) for (let z = -128; z < 192; z += 2) peak = Math.max(peak, terrainCell(LHASA, x, z).elevation);
  assert.ok(peak > siteDatum(LHASA) + 1500, `peaks reach only ${peak} m`);
});

test('snow lies above the snow line only, and no tree grows there', async () => {
  await loadSiteRegion(LHASA);
  setLandClimate(ALPINE);
  const line = siteDatum(LHASA) + ALPINE.snowLine!;
  const count = { high: 0, highWhite: 0, low: 0, lowWhite: 0 };
  let trees = 0;
  for (const tile of [{ tx: 0, tz: 0 }, { tx: 0, tz: -2 }, { tx: 1, tz: -1 }]) {
    const pixels = landPixels(LHASA, undefined, tile);
    for (let z = 0; z < 64; z++) for (let x = 0; x < 64; x++) {
      const above = terrainCell(LHASA, tile.tx * 64 + x, tile.tz * 64 + z).elevation - line;
      const at = ((z * 4 + 2) * 256 + x * 4 + 2) * 4;
      const white = pixels[at + 2] >= pixels[at] - 12;
      if (above > 250) { count.high++; if (white) count.highWhite++; }
      if (above < -200) { count.low++; if (white) count.lowWhite++; }
    }
    const ground = { dx: 0, dz: 0, field: buildHeightField(LHASA, tile, { scale: TRUE_TERRAIN_SCALE }), lift: 0 };
    for (const tree of scatterTrees(LHASA, tile, [ground])) {
      trees++;
      assert.ok(terrainCell(LHASA, tile.tx * 64 + Math.floor(tree.x), tile.tz * 64 + Math.floor(tree.z)).elevation < line, 'a tree in the snow');
    }
  }
  setLandClimate(TEMPERATE_CLIMATE);
  assert.ok(count.high > 500 && count.highWhite / count.high > 0.6, JSON.stringify(count));
  assert.ok(count.low > 1000 && count.lowWhite === 0, JSON.stringify(count));
  assert.ok(trees > 20, `${trees} trees`);
});

test('snow at the region edge does not run on down to the plain beyond', async () => {
  const { regionApron } = await import('../src/world/regionGround.ts');
  const scale = TRUE_TERRAIN_SCALE;
  await loadSiteRegion(LHASA);
  const tiles = [];
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
    tiles.push({ dx, dz, field: buildHeightField(LHASA, { tx: dx, tz: dz }, { scale }), lift: 0 });
  }
  const from = ALPINE.snowLine! * scale;
  const apron = regionApron(tiles);
  const brown = new Color(0.4, 0.3, 0.15), white = new Color(0.85, 0.87, 0.9);
  const edge = (x: number, z: number) => {
    const tile = tiles.find(t => x >= t.dx * 64 && x <= t.dx * 64 + 64 && z >= t.dz * 64 && z <= t.dz * 64 + 64)!;
    return tile.field.heightAt(x - tile.dx * 64, z - tile.dz * 64) > from ? white : brown;
  };
  const geometry = apron.geometry(edge, undefined, { from, colour: white });
  const { position, color } = geometry.attributes;
  let snowy = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const out = Math.max(-128 - x, x - 192, -128 - z, z - 192);
    if (out < 12) continue;
    if (position.getY(i) < from - 2) assert.ok(color.getZ(i) < 0.3, `white at ${position.getY(i)}, below ${from}`);
    if (out > 60) assert.ok(color.getZ(i) < 0.3, `white ${out} cells out`);
    if (position.getY(i) > from + 2 && color.getZ(i) > 0.5) snowy++;
  }
  assert.ok(snowy > 0, 'and high land just outside is still white');
});

const TROPICAL = resolveClimate('tropical');
const ISLAND = 'mahe-island';

test('tropical settings are checked, and a town saved before them has no lagoon', () => {
  const errors = (climate: unknown) => validateCultureConfig({ ...MODERN, climate } as never).length;
  assert.equal(errors({ preset: 'tropical', woodland: 1.5, lagoon: 0 }), 0);
  assert.equal(errors({ preset: 'tropical', woodland: 1.6, lagoon: 2 }), 2);
  assert.equal(resolveClimate({ preset: 'tropical', lagoon: 0.2 }).lagoon, 0.2);
  for (const preset of ['temperate', 'desert', 'alpine', 'polar']) {
    const { lagoon, ...old } = resolveClimate(preset);
    assert.equal(lagoon, 0);
    assert.deepEqual(resolveClimate(old), resolveClimate(preset));
  }
  for (const season of CLIMATE_SEASONS) assert.ok(!TROPICAL.weather[season].snow && !TROPICAL.weather[season].sandstorm);
  const wet = (season: 'summer' | 'winter') => (TROPICAL.weather[season].rain ?? 0) + (TROPICAL.weather[season].storm ?? 0);
  assert.ok(wet('summer') > 3 * wet('winter'), 'a rainy season and a dry one');
});

test('Mahé is a tropical island, with sea and room to build', async () => {
  const host = emptyHost();
  assert.deepEqual(host.getCityState(String(host.claimSite(ISLAND, 'Isle', 'owner', 'Mayor', MODERN).cityId))?.climate, TROPICAL);
  host.stop();
  const grid = createEmptyGrid();
  applySiteTerrain(grid, ISLAND);
  assert.ok(grid.flat().filter(cell => !cell.terrain).length / 4096 > 0.5);
  assert.ok(grid.flat().filter(cell => cell.terrain === 'water').length / 4096 > 0.2);
});

test('jungle covers a tropical island, palms line its shore and a pale lagoon rings it', async () => {
  await loadSiteRegion(ISLAND);
  const ground = { dx: 0, dz: 0, field: buildHeightField(ISLAND, { tx: 0, tz: 0 }, { scale: TRUE_TERRAIN_SCALE }), lift: 0 };
  const grow = () => scatterTrees(ISLAND, { tx: 0, tz: 0 }, [ground]);
  const height = (tree: { x: number; z: number }) => terrainCell(ISLAND, Math.floor(tree.x), Math.floor(tree.z)).elevation;
  const palms = (trees: ReturnType<typeof grow>) => trees.filter(tree => tree.pine).length / trees.length;
  /** Mean brightness of the sea, near the shore and well away from it. */
  const sea = () => {
    const sum = { near: 0, nears: 0, far: 0, fars: 0 };
    for (const tx of [0, 1, 2]) {
      const pixels = landPixels(ISLAND, undefined, { tx, tz: 0 });
      for (let z = 2; z < 62; z++) for (let x = 2; x < 62; x++) {
        const water = (reach: number) => [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach], [reach, reach], [-reach, -reach], [reach, -reach], [-reach, reach]]
          .every(([dx, dz]) => terrainCell(ISLAND, tx * 64 + x + dx, z + dz).water);
        if (!water(1)) continue;
        const at = ((z * 4 + 2) * 256 + x * 4 + 2) * 4;
        const light = (pixels[at] + pixels[at + 1] + pixels[at + 2]) / 3;
        if (!water(3)) { sum.near += light; sum.nears++; } else if ([8, 16, 24].every(water)) { sum.far += light; sum.fars++; }
      }
    }
    return { near: sum.near / sum.nears, far: sum.far / sum.fars, fars: sum.fars };
  };
  const temperate = { trees: grow().length, sea: sea() };
  setLandClimate(TROPICAL);
  const trees = grow(), tropical = sea();
  setLandClimate(TEMPERATE_CLIMATE);
  // This tile is well wooded to begin with, and the sea leaves little room for more.
  assert.ok(trees.length > temperate.trees * 1.15, `${trees.length} trees against ${temperate.trees}`);
  const low = trees.filter(tree => height(tree) < 4), high = trees.filter(tree => height(tree) > 30);
  assert.ok(palms(low) > palms(high) + 0.2, `${palms(low)} palms by the shore, ${palms(high)} above`);
  assert.ok(tropical.fars > 50 && tropical.near > tropical.far + 25, JSON.stringify(tropical));
  assert.ok(Math.abs(temperate.sea.near - temperate.sea.far) < 6, JSON.stringify(temperate.sea));
});

const POLAR = resolveClimate('polar');
const ARCTIC = 'longyearbyen';

test('polar settings are checked, and a town saved before them has no snow on its roofs or ice on its sea', () => {
  const errors = (climate: unknown) => validateCultureConfig({ ...MODERN, climate } as never).length;
  assert.equal(errors({ preset: 'polar', snowCover: 0.5, seaIce: 0 }), 0);
  assert.equal(errors({ preset: 'polar', snowCover: 2, seaIce: 'much' }), 2);
  assert.equal(resolveClimate({ preset: 'polar', seaIce: 0.1 }).seaIce, 0.1);
  for (const climate of [TEMPERATE_CLIMATE, DESERT, ALPINE]) {
    const { snowCover, seaIce, ...old } = climate;
    assert.deepEqual([snowCover, seaIce], [0, 0]);
    assert.deepEqual(resolveClimate(old), climate);
  }
  assert.ok(POLAR.snowCover > 0 && POLAR.seaIce > 0);
});

test('Longyearbyen is polar by itself, with sea and room to build', async () => {
  const host = emptyHost();
  assert.deepEqual(host.getCityState(String(host.claimSite(ARCTIC, 'North', 'owner', 'Mayor', MODERN).cityId))?.climate, POLAR);
  host.stop();
  const cells = (() => { const grid = createEmptyGrid(); applySiteTerrain(grid, ARCTIC); return grid.flat(); })();
  assert.ok(cells.filter(cell => !cell.terrain).length / 4096 > 0.5);
  assert.ok(cells.filter(cell => cell.terrain === 'water').length / 4096 > 0.1);
});

test('no false towers stand in the Arctic sea', async () => {
  await loadSiteRegion(ARCTIC);
  const high = (x: number, z: number) => x >= -128 && x < 192 && z >= -128 && z < 192 && terrainCell(ARCTIC, x, z).elevation > 0;
  const seen = new Set<string>();
  for (let z = -128; z < 192; z++) for (let x = -128; x < 192; x++) {
    if (seen.has(`${x},${z}`) || !high(x, z)) continue;
    const island = [[x, z]];
    seen.add(`${x},${z}`);
    let peak = 0;
    for (const [ix, iz] of island) {
      peak = Math.max(peak, terrainCell(ARCTIC, ix, iz).elevation);
      for (const [nx, nz] of [[ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]) {
        if (!seen.has(`${nx},${nz}`) && high(nx, nz)) { seen.add(`${nx},${nz}`); island.push([nx, nz]); }
      }
    }
    assert.ok(island.length > 300 || peak < 100, `${peak} m on ${island.length} cells at ${x},${z}`);
  }
});

test('polar land is white with a few trees, and ice drifts on its sea', async () => {
  await loadSiteRegion(ARCTIC);
  const survey = () => {
    const pixels = landPixels(ARCTIC);
    const count = { land: 0, white: 0, sea: 0, ice: 0 };
    for (let z = 0; z < 64; z++) for (let x = 0; x < 64; x++) {
      // Clear of the shore, where land and sea blend.
      const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => terrainCell(ARCTIC, x + dx, z + dz).elevation);
      const at = ((z * 4 + 2) * 256 + x * 4 + 2) * 4;
      const white = pixels[at] > 150 && pixels[at + 2] >= pixels[at] - 12;
      if (near.every(e => e > 0)) { count.land++; if (white) count.white++; }
      if (near.every(e => e <= 0)) { count.sea++; if (white) count.ice++; }
    }
    const ground = { dx: 0, dz: 0, field: buildHeightField(ARCTIC, { tx: 0, tz: 0 }, { scale: TRUE_TERRAIN_SCALE }), lift: 0 };
    return { ...count, trees: scatterTrees(ARCTIC, { tx: 0, tz: 0 }, [ground]).length };
  };
  setLandClimate(POLAR);
  const polar = survey();
  setLandClimate(resolveClimate({ preset: 'polar', seaIce: 0 }));
  const open = survey();
  setLandClimate(TEMPERATE_CLIMATE);
  const green = survey();
  assert.ok(polar.white / polar.land > 0.75, JSON.stringify(polar));
  assert.ok(polar.ice / polar.sea > 0.15 && polar.ice / polar.sea < 0.6, JSON.stringify(polar));
  assert.equal(open.ice, 0);
  assert.equal(green.ice + green.white, 0);
  assert.ok(polar.trees > 0 && polar.trees < green.trees / 4, `${polar.trees} trees against ${green.trees}`);
});

test('snow settles on a building once, keeps its own shader, and stays out of rooms and off glass', async () => {
  const { settleSnow, setSnowCover, snowCover } = await import('../src/world/snowCover.ts');
  const { Group, Mesh, MeshStandardMaterial, ShaderLib } = await import('three');
  const wall = new MeshStandardMaterial(), glass = new MeshStandardMaterial({ transparent: true }), room = new MeshStandardMaterial();
  let own = 0;
  wall.onBeforeCompile = () => { own++; };
  wall.customProgramCacheKey = () => 'brick';
  const root = new Group(), interior = new Group();
  interior.name = 'interior';
  interior.add(new Mesh(undefined, room));
  root.add(new Mesh(undefined, wall), new Mesh(undefined, glass), new Mesh(undefined, wall), interior);
  settleSnow(root);
  settleSnow(root);
  assert.equal(wall.customProgramCacheKey(), 'brick|snow');
  const shader = { ...ShaderLib.standard, uniforms: {} as Record<string, unknown> };
  wall.onBeforeCompile(shader as never, null as never);
  assert.equal(own, 1);
  assert.equal(shader.uniforms.snowCover, snowCover);
  assert.equal(shader.fragmentShader.split('float snowLies').length, 3, 'one for solid things, one for leaves');
  wall.onBeforeCompile = () => {};
  wall.customProgramCacheKey = () => 'brick';
  settleSnow(root);
  assert.equal(wall.customProgramCacheKey(), 'brick|snow', 'snow is back after construction puts the old shader back');
  wall.onBeforeCompile(shader as never, null as never);
  assert.equal(shader.fragmentShader.split('float snowLies').length, 3, 'and never twice in one shader');
  for (const bare of [glass, room]) assert.ok(!bare.customProgramCacheKey().includes('|snow'));
  setSnowCover(7);
  assert.equal(snowCover.value, 1);
  setSnowCover(0);
});
