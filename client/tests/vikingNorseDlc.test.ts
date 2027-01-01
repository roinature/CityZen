import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const {
  BuildingType,
  validateCultureConfig,
  resolveStreetFurniture,
  hasRoadMarkings,
  hasTrafficSignals,
  isBuildingAllowedInEra,
  generatedStreetName,
  formatCalendarYear,
} = await import('@cityzen/shared');

const { readCartFile } = await import('../src/cart/cartFile.ts');
const { registerCulture, unregisterCulture, getCulture, resolveTownCulture, setActiveCulture, getActiveCulture } =
  await import('../src/cart/cultureRegistry.ts');

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/viking-norse');
const VALID_TYPES = new Set<string>(Object.values(BuildingType));

async function listRelativeFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      out.push(...(await listRelativeFiles(path.join(dir, e.name), rel)));
    } else {
      out.push(rel);
    }
  }
  return out;
}

async function loadCulture() {
  return JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
}

describe('Viking Norse Coast (900) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all referenced GLBs and WebPs on disk', async () => {
    const raw = await loadCulture();
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'viking-norse');
    assert.equal(culture.name, 'Viking Norse Coast');
    assert.equal(culture.eraLabel, 'Viking Age');
    assert.equal(culture.startYear, 900);
    assert.equal(culture.currencySymbol, 'kr');
    assert.equal(formatCalendarYear(1, culture.startYear), '900 AD');
    assert.equal(culture.townNames.length, 12);
    assert.equal(new Set(culture.townNames).size, 12);
    for (const name of ['Kattegat', 'Hedeby', 'Birka', 'Kaupang', 'Jorvik', 'Nidaros', 'Ribe', 'Tønsberg', 'Visby', 'Fjordheim']) {
      assert.ok(culture.townNames.includes(name), `missing town name ${name}`);
    }

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `unexpected validation errors: ${errors.join('; ')}`);

    const glbs = files.filter(f => f.startsWith('models/') && f.endsWith('.glb'));
    const icons = files.filter(f => f.startsWith('icons/') && f.endsWith('.webp'));
    assert.equal(glbs.length, 40, 'expected 40 Viking Norse GLB models');
    assert.equal(icons.length, 19, 'expected 19 custom Viking Norse WebP icons');
    assert.equal(files.some(f => f.startsWith('billboards/')), false, 'pre-industrial pack ships no billboards');

    for (const f of glbs) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.ok(bytes.byteLength > 500, `${f} unexpectedly small`);
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${f} is not a binary glTF`);
    }

    const expectedModels = [
      'turf-cottage', 'timber-longhouse', 'craftsman-hall', 'hersir-stead',
      'jarl-great-hall', 'stave-church', 'mead-hall', 'skald-lodge', 'thing-assembly', 'law-rock-hall',
      'huskarl-watchtower', 'bucket-brigade-shed', 'healer-hut', 'rune-school', 'fjord-water-well', 'runestone-grove',
      'norse-ox-cart', 'timber-sledge', 'merchant-wagon', 'huskarl-patrol-cart', 'water-cask-wagon',
      'viking-longship', 'norse-knarr', 'norse-brazier-lamp',
    ].map(n => `models/${n}.glb`);
    for (const m of expectedModels) assert.ok(glbs.includes(m), `missing model ${m}`);
  });

  it('ships 19 valid WebP toolbar icons', async () => {
    const files = (await listRelativeFiles(PACK_DIR)).filter(f => f.startsWith('icons/') && f.endsWith('.webp'));
    assert.equal(files.length, 19);
    for (const f of files) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', `${f} RIFF signature`);
      assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', `${f} WebP signature`);
    }
    const raw = await loadCulture();
    assert.equal(raw.cultures[0].toolbar.categories.Services.label, 'Fjordhold');
  });

  it('enforces pre-industrial Viking Age rules, brazier street furniture, and keeps the harbor open', async () => {
    const culture = (await loadCulture()).cultures[0];
    const rules = culture.rules;

    assert.equal(rules.requiresPower, false);
    assert.equal(rules.requiresWater, true);
    assert.equal(rules.requiresSewage, false);
    assert.equal(rules.roadVehicles, true);
    assert.equal(rules.boats, true);
    assert.equal(rules.railTraffic, false);
    assert.equal(rules.airTraffic, false);
    assert.equal(rules.billboards, false);
    assert.equal(rules.roadMarkings, false);
    assert.equal(rules.trafficSignals, false);
    assert.equal(rules.pitchedRoofs, true);
    assert.equal(hasRoadMarkings(rules), false);
    assert.equal(hasTrafficSignals(rules), false);

    const sf = resolveStreetFurniture(rules);
    assert.equal(sf.style, 'lantern');
    assert.equal(sf.lampModel, 'models/norse-brazier-lamp.glb');
    assert.equal(sf.hideModernProps, true);

    assert.equal(culture.waterworksModels.tower, 'models/fjord-water-well.glb');
    assert.equal(culture.waterworksModels.pump, 'models/fjord-water-well.glb');

    const townStub = {
      cultureId: culture.id,
      eraRules: rules,
      disabledBuildings: culture.disabledBuildings,
    };
    for (const bt of [
      BuildingType.GOV_CITY_HALL,
      BuildingType.TOUR_LANDMARK,
      BuildingType.ART_THEATER,
      BuildingType.WATER_TOWER,
      BuildingType.WATERFRONT_DOCK,
      BuildingType.TRANS_HARBOR,
      BuildingType.PARK,
    ]) {
      assert.equal(isBuildingAllowedInEra(bt, townStub), true, `${bt} should be allowed in the Viking Age`);
    }
    for (const bt of [
      BuildingType.ROAD_HIGHWAY,
      BuildingType.RAIL_TRACK,
      BuildingType.ENERGY_COAL_PLANT,
      BuildingType.ENERGY_NUCLEAR_PLANT,
      BuildingType.TRANS_AIRPORT,
      BuildingType.TRANS_SMALL_AIRPORT,
      BuildingType.WATER_SEWAGE_PLANT,
    ]) {
      assert.equal(isBuildingAllowedInEra(bt, townStub), false, `${bt} should be disabled in the Viking Age`);
    }

    const residential = culture.buildings.filter((b: { kind?: string }) => b.kind === 'residential');
    assert.equal(residential.length, 4);
    assert.equal(culture.exclusiveResidentialModels, true);

    const byType = new Map<string, string>();
    for (const b of culture.buildings) if (b.buildingType) byType.set(b.buildingType, b.file);
    assert.equal(byType.get('gov_city_hall'), 'models/jarl-great-hall.glb');
    assert.equal(byType.get('tour_landmark'), 'models/stave-church.glb');
    assert.equal(byType.get('tour_stadium'), 'models/thing-assembly.glb');
    assert.equal(byType.get('park'), 'models/runestone-grove.glb');
  });

  it('registers the culture and resolves it per town without affecting other towns', async () => {
    const culture = (await loadCulture()).cultures[0];
    assert.equal(getCulture('viking-norse'), undefined);
    try {
      registerCulture(culture);
      assert.equal(getCulture('viking-norse')?.name, 'Viking Norse Coast');
      assert.equal(resolveTownCulture('viking-norse').id, 'viking-norse');
      assert.equal(resolveTownCulture('viking-norse').startYear, 900);
      assert.equal(resolveTownCulture(undefined).id, 'modern');
      assert.equal(resolveTownCulture('some-unmounted-era').id, 'modern');

      setActiveCulture('viking-norse');
      assert.equal(getActiveCulture().id, 'viking-norse');
      setActiveCulture('modern');
      assert.equal(resolveTownCulture('viking-norse').id, 'viking-norse');
    } finally {
      setActiveCulture('modern');
      unregisterCulture('viking-norse');
    }
    assert.equal(getCulture('viking-norse'), undefined);
    assert.equal(resolveTownCulture('viking-norse').id, 'modern');
  });

  it('ships 5 period vehicles with hasLights: false, police/fire roles, and longship & knarr', async () => {
    const raw = await loadCulture();
    const vehicles = raw.cultures[0].vehicles;
    assert.equal(vehicles.length, 10);
    assert.deepEqual(
      vehicles.map((v: { id: string }) => v.id).sort(),
      ['healer-wagon', 'hired-wagon', 'huskarl-patrol-cart', 'merchant-wagon', 'midden-cart', 'norse-ox-cart', 'passenger-wagon', 'timber-haul-sledge', 'timber-sledge', 'water-cask-wagon'],
    );
    for (const v of vehicles) {
      assert.equal(v.hasLights, false, `expected vehicle "${v.id}" to have hasLights: false`);
      assert.ok(v.lengthMeters > 3 && v.lengthMeters < 9, `unexpected lengthMeters for "${v.id}"`);
    }
    const roleOf = (id: string) => vehicles.find((v: { id: string }) => v.id === id)?.serviceRole;
    assert.equal(roleOf('huskarl-patrol-cart'), 'police');
    assert.equal(roleOf('water-cask-wagon'), 'fire');
    assert.equal(raw.cultures[0].exclusiveVehicles, true);

    const boats = raw.cultures[0].boats;
    assert.deepEqual(boats.map((b: { id: string }) => b.id).sort(), ['clinker-faering', 'norse-knarr', 'viking-longship']);
    assert.equal(raw.cultures[0].exclusiveBoats, true);
  });

  it('generates Old Norse street names from pack.json streetNames config', async () => {
    const custom = (await loadCulture()).cultures[0].streetNames;
    assert.ok(custom && Array.isArray(custom.roots) && custom.roots.length >= 15);

    const xName = generatedStreetName('x:12:0', 'garden', 900, custom);
    const zName = generatedStreetName('z:7:0', 'garden', 900, custom);
    assert.ok(
      custom.xSuffixes.some((s: string) => xName.endsWith(` ${s}`)),
      `expected X street "${xName}" to use Norse xSuffixes`,
    );
    assert.ok(
      custom.zSuffixes.some((s: string) => zName.endsWith(` ${s}`)),
      `expected Z street "${zName}" to use Norse zSuffixes`,
    );
    assert.ok(
      custom.roots.some((r: string) => xName.startsWith(r)),
      `expected X street "${xName}" to start with a Norse root`,
    );
  });

  it('packs cleanly into cityzen-culture-viking-norse.cart.png with pack.json, GLBs, and WebPs', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-viking-norse.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Viking Norse cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'viking-norse');

    for (const rel of [
      'models/jarl-great-hall.glb',
      'models/stave-church.glb',
      'models/timber-longhouse.glb',
      'models/runestone-grove.glb',
      'models/fjord-water-well.glb',
      'models/thing-assembly.glb',
      'models/norse-ox-cart.glb',
      'models/timber-sledge.glb',
      'models/water-cask-wagon.glb',
      'models/viking-longship.glb',
      'models/norse-knarr.glb',
      'models/norse-brazier-lamp.glb',
      'icons/longhouse.webp',
      'icons/stave-church.webp',
      'icons/dragon-longship.webp',
      'icons/runestone.webp',
      'icons/fjord-track.webp',
      'icons/timber-planked-street.webp',
      'icons/jarls-way.webp',
      'icons/trading-tun.webp',
      'icons/smithy-boatyard.webp',
      'icons/fjord-farmstead.webp',
      'icons/wooden-water-trough.webp',
      'icons/timber-wellhead.webp',
    ]) {
      const asset = await readCartFile(cartBytes, rel, 2 << 20);
      assert.ok(asset && asset.byteLength > 100, `packed cart missing ${rel}`);
    }
  });
});
