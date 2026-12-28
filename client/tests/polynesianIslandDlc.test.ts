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

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/polynesian-island');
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

describe('Polynesian Island (1350) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all referenced GLBs and SVGs on disk', async () => {
    const raw = await loadCulture();
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'polynesian-island');
    assert.equal(culture.name, 'Polynesian Island');
    assert.equal(culture.eraLabel, 'Wayfinder Age');
    assert.equal(culture.startYear, 1350);
    assert.equal(culture.currencySymbol, '◈');
    assert.equal(formatCalendarYear(1, culture.startYear), '1350');
    assert.equal(culture.townNames.length, 12);
    assert.equal(new Set(culture.townNames).size, 12);
    for (const name of ['Hawaiki', 'Raiatea', 'Bora Lagoon', 'Te Moana', 'Kororareka', "Nuku'alofa", 'Rapa Nui', "Savai'i", 'Huahine', 'Tahiti Nui', 'Aitutaki', 'Mangareva']) {
      assert.ok(culture.townNames.includes(name), `missing town name ${name}`);
    }

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `unexpected validation errors: ${errors.join('; ')}`);

    const glbs = files.filter(f => f.startsWith('models/') && f.endsWith('.glb'));
    const svgs = files.filter(f => f.startsWith('icons/') && f.endsWith('.svg'));
    assert.equal(glbs.length, 24, 'expected 24 Polynesian Island GLB models');
    assert.equal(svgs.length, 10, 'expected 10 custom Polynesian Island SVG icons');
    assert.equal(files.some(f => f.startsWith('billboards/')), false, 'pre-industrial pack ships no billboards');

    for (const f of glbs) {
      const bytes = await readFile(path.join(PACK_DIR, f));
      assert.ok(bytes.byteLength > 500, `${f} unexpectedly small`);
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${f} is not a binary glTF`);
    }

    const expectedModels = [
      'palm-hale', 'lagoon-stilt-house', 'chief-long-hale', 'terraced-island-villa',
      'marae-council-hall', 'moai-sanctuary', 'luau-pavilion', 'wayfinder-house', 'canoe-festival-arena', 'elders-court',
      'warrior-watch-post', 'bucket-fire-hut', 'herbal-healer-hale', 'navigator-school', 'rainwater-cistern', 'palm-tiki-grove',
      'bamboo-handcart', 'coconut-ox-cart', 'tapa-trade-wagon', 'guardian-patrol-cart', 'water-gourd-cart',
      'voyaging-catamaran', 'outrigger-canoe', 'tiki-torch-lamp',
    ].map(n => `models/${n}.glb`);
    for (const m of expectedModels) assert.ok(glbs.includes(m), `missing model ${m}`);
  });

  it('ships 10 crisp geometric SVG icons with viewBox 0 0 24 24 and currentColor strokes', async () => {
    const files = (await listRelativeFiles(PACK_DIR)).filter(f => f.startsWith('icons/') && f.endsWith('.svg'));
    assert.equal(files.length, 10);
    for (const f of files) {
      const svg = (await readFile(path.join(PACK_DIR, f), 'utf8')).trim();
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), `${f} invalid SVG markup`);
      assert.match(svg, /viewBox="0 0 24 24"/, `${f} viewBox`);
      assert.match(svg, /stroke="currentColor"/, `${f} stroke`);
      assert.match(svg, /stroke-width="1.8"/, `${f} stroke width`);
    }
    const raw = await loadCulture();
    assert.equal(raw.cultures[0].toolbar.categories.Services.label, 'Atoll & Lagoon');
  });

  it('enforces pre-industrial Wayfinder Age rules, tiki torch street furniture, and keeps the harbor open', async () => {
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
    assert.equal(sf.lampModel, 'models/tiki-torch-lamp.glb');
    assert.equal(sf.hideModernProps, true);

    assert.equal(culture.waterworksModels.tower, 'models/rainwater-cistern.glb');
    assert.equal(culture.waterworksModels.pump, 'models/rainwater-cistern.glb');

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
      assert.equal(isBuildingAllowedInEra(bt, townStub), true, `${bt} should be allowed in the Wayfinder Age`);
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
      assert.equal(isBuildingAllowedInEra(bt, townStub), false, `${bt} should be disabled in the Wayfinder Age`);
    }

    const residential = culture.buildings.filter((b: { kind?: string }) => b.kind === 'residential');
    assert.equal(residential.length, 4);
    assert.equal(culture.exclusiveResidentialModels, true);

    const byType = new Map<string, string>();
    for (const b of culture.buildings) if (b.buildingType) byType.set(b.buildingType, b.file);
    assert.equal(byType.get('gov_city_hall'), 'models/marae-council-hall.glb');
    assert.equal(byType.get('tour_landmark'), 'models/moai-sanctuary.glb');
    assert.equal(byType.get('tour_stadium'), 'models/canoe-festival-arena.glb');
    assert.equal(byType.get('park'), 'models/palm-tiki-grove.glb');
  });

  it('registers the culture and resolves it per town without affecting other towns', async () => {
    const culture = (await loadCulture()).cultures[0];
    assert.equal(getCulture('polynesian-island'), undefined);
    try {
      registerCulture(culture);
      assert.equal(getCulture('polynesian-island')?.name, 'Polynesian Island');
      assert.equal(resolveTownCulture('polynesian-island').id, 'polynesian-island');
      assert.equal(resolveTownCulture('polynesian-island').startYear, 1350);
      assert.equal(resolveTownCulture(undefined).id, 'modern');
      assert.equal(resolveTownCulture('some-unmounted-era').id, 'modern');

      setActiveCulture('polynesian-island');
      assert.equal(getActiveCulture().id, 'polynesian-island');
      setActiveCulture('modern');
      assert.equal(resolveTownCulture('polynesian-island').id, 'polynesian-island');
    } finally {
      setActiveCulture('modern');
      unregisterCulture('polynesian-island');
    }
    assert.equal(getCulture('polynesian-island'), undefined);
    assert.equal(resolveTownCulture('polynesian-island').id, 'modern');
  });

  it('ships 5 period vehicles with hasLights: false, police/fire roles, and voyaging catamaran & outrigger canoe', async () => {
    const raw = await loadCulture();
    const vehicles = raw.cultures[0].vehicles;
    assert.equal(vehicles.length, 5);
    assert.deepEqual(
      vehicles.map((v: { id: string }) => v.id).sort(),
      ['bamboo-handcart', 'coconut-ox-cart', 'guardian-patrol-cart', 'tapa-trade-wagon', 'water-gourd-cart'],
    );
    for (const v of vehicles) {
      assert.equal(v.hasLights, false, `expected vehicle "${v.id}" to have hasLights: false`);
      assert.ok(v.lengthMeters > 3 && v.lengthMeters < 6, `unexpected lengthMeters for "${v.id}"`);
    }
    const roleOf = (id: string) => vehicles.find((v: { id: string }) => v.id === id)?.serviceRole;
    assert.equal(roleOf('guardian-patrol-cart'), 'police');
    assert.equal(roleOf('water-gourd-cart'), 'fire');
    assert.equal(raw.cultures[0].exclusiveVehicles, true);

    const boats = raw.cultures[0].boats;
    assert.deepEqual(boats.map((b: { id: string }) => b.id).sort(), ['outrigger-canoe', 'voyaging-catamaran']);
    assert.equal(raw.cultures[0].exclusiveBoats, true);
  });

  it('generates Polynesian island street names from pack.json streetNames config', async () => {
    const custom = (await loadCulture()).cultures[0].streetNames;
    assert.ok(custom && Array.isArray(custom.roots) && custom.roots.length >= 15);

    const xName = generatedStreetName('x:12:0', 'garden', 1350, custom);
    const zName = generatedStreetName('z:7:0', 'garden', 1350, custom);
    assert.ok(
      custom.xSuffixes.some((s: string) => xName.endsWith(` ${s}`)),
      `expected X street "${xName}" to use island xSuffixes`,
    );
    assert.ok(
      custom.zSuffixes.some((s: string) => zName.endsWith(` ${s}`)),
      `expected Z street "${zName}" to use island zSuffixes`,
    );
    assert.ok(
      custom.roots.some((r: string) => xName.startsWith(r)),
      `expected X street "${xName}" to start with an island root`,
    );
  });

  it('packs cleanly into cityzen-culture-polynesian-island.cart.png with pack.json, GLBs, and SVGs', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-polynesian-island.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Polynesian Island cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'polynesian-island');

    for (const rel of [
      'models/marae-council-hall.glb',
      'models/moai-sanctuary.glb',
      'models/palm-hale.glb',
      'models/lagoon-stilt-house.glb',
      'models/palm-tiki-grove.glb',
      'models/rainwater-cistern.glb',
      'models/canoe-festival-arena.glb',
      'models/bamboo-handcart.glb',
      'models/water-gourd-cart.glb',
      'models/voyaging-catamaran.glb',
      'models/outrigger-canoe.glb',
      'models/tiki-torch-lamp.glb',
      'icons/thatched-hale.svg',
      'icons/moai-tiki.svg',
      'icons/voyaging-canoe.svg',
      'icons/palm-tree.svg',
    ]) {
      const asset = await readCartFile(cartBytes, rel, 2 << 20);
      assert.ok(asset && asset.byteLength > 100, `packed cart missing ${rel}`);
    }
  });
});
