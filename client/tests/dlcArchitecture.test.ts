import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BuildingType,
  CityRoom,
  canPlaceBuilding,
  collectStreets,
  generatedStreetName,
  hasRoadMarkings,
  hasTrafficSignals,
  normalizeCultureId,
  resolveStreetFurniture,
  validateCultureConfig,
  type CultureConfig,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  getCulture,
  registerCulture,
  resolveTownCulture,
  setActiveCulture,
  unregisterCulture,
} = await import('../src/cart/cultureRegistry.ts');
const { DLCManager, validateDLCPack } = await import('../src/cart/dlcManager.ts');
const { eraIcon, getCultureBuildingIcon } = await import('../src/ui/cultureToolbar.ts');
const { packTownCart, readTownCart } = await import('../src/cart/townCart.ts');
const { LocalCityHost } = await import('../src/network/p2p/LocalCityHost.ts');
const { registerDLCBuildingModel, unregisterDLCBuildingModel } = await import('../src/world/DLCBuildingModels.ts');
const {
  getAllDLCZoneModelIds,
  getDLCResidentialModelIds,
  registerDLCResidentialModel,
  unregisterDLCResidentialModel,
} = await import('../src/world/ResidentialModels.ts');
const { hasServiceModel } = await import('../src/world/ServiceModels.ts');

const ROME = JSON.parse(readFileSync(new URL('../../dlc/roman-times/pack.json', import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const EGYPT = JSON.parse(readFileSync(new URL('../../dlc/age-of-pyramids/pack.json', import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const WW2 = JSON.parse(readFileSync(new URL('../../dlc/ww2-times/pack.json', import.meta.url), 'utf8')).cultures[0] as CultureConfig;
const VALID_TYPES = new Set<string>(Object.values(BuildingType));

describe('DLC Architecture Refactor', () => {
  it('normalizes legacy mount-prefixed culture IDs to canonical IDs', () => {
    assert.equal(normalizeCultureId('dev-roman-times:imperial-rome'), 'imperial-rome');
    assert.equal(normalizeCultureId('cityzen-culture-imperial-rome:imperial-rome'), 'imperial-rome');
    assert.equal(normalizeCultureId('imperial-rome'), 'imperial-rome');
    assert.equal(normalizeCultureId(undefined), 'modern');

    registerCulture(ROME);
    try {
      assert.equal(getCulture('imperial-rome')?.id, 'imperial-rome');
      assert.equal(getCulture('dev-roman-times:imperial-rome')?.id, 'imperial-rome');
      assert.equal(getCulture('cityzen-culture-imperial-rome:imperial-rome')?.id, 'imperial-rome');
      // resolveTownCulture falls back to Modern when pack is missing without throwing
      assert.equal(resolveTownCulture('unmounted-era').id, 'modern');
    } finally {
      unregisterCulture('imperial-rome');
      setActiveCulture('modern');
    }
  });

  it('resolves neutral street furniture, road markings, and traffic signal rules cleanly', () => {
    assert.equal(hasRoadMarkings(undefined), true);
    assert.equal(hasTrafficSignals(undefined), true);
    assert.deepEqual(resolveStreetFurniture(undefined), { style: 'modern', hideModernProps: false });

    assert.equal(hasRoadMarkings(ROME.rules), false);
    assert.equal(hasTrafficSignals(ROME.rules), false);
    assert.equal(resolveStreetFurniture(ROME.rules).style, 'roman');
    assert.equal(resolveStreetFurniture(ROME.rules).hideModernProps, true);

    // Egypt uses neutral 'none' street furniture instead of inheriting Roman braziers
    assert.equal(hasRoadMarkings(EGYPT.rules), false);
    assert.equal(hasTrafficSignals(EGYPT.rules), false);
    assert.equal(resolveStreetFurniture(EGYPT.rules).style, 'none');

    // Lantern style supports custom lamp/bench/sign GLB models
    const lanternRules = {
      roadMarkings: false,
      trafficSignals: false,
      streetFurniture: {
        style: 'lantern' as const,
        lampModel: 'models/toro.glb',
        signModel: 'models/edo-sign.glb',
        signLabelColor: '#1a120b',
      },
    };
    assert.equal(hasRoadMarkings(lanternRules), false);
    assert.equal(hasTrafficSignals(lanternRules), false);
    assert.deepEqual(resolveStreetFurniture(lanternRules), {
      style: 'lantern',
      hideModernProps: true,
      lampModel: 'models/toro.glb',
      benchModel: undefined,
      signModel: 'models/edo-sign.glb',
      signLabelColor: '#1a120b',
    });

    // WW2 motorized vehicles have working headlights
    assert.ok((WW2.vehicles?.length ?? 0) > 0);
    for (const v of WW2.vehicles ?? []) {
      assert.equal(v.hasLights, true, `WW2 vehicle ${v.id} should have hasLights: true`);
    }
  });

  it('generates pack-defined street names without core hardcoding', () => {
    const custom = {
      roots: ['Sakura', 'Nihon', 'Ueno'],
      xSuffixes: ['-dōri', '-machi'],
      zSuffixes: ['-chō', '-zaka'],
      separator: '',
    };
    const xName = generatedStreetName('x:4:2', 'heritage', 1, custom);
    const zName = generatedStreetName('z:4:2', 'heritage', 1, custom);
    assert.match(xName, /^(Sakura|Nihon|Ueno)-(dōri|machi)$/);
    assert.match(zName, /^(Sakura|Nihon|Ueno)-(chō|zaka)$/);

    // Rome, Egypt, WW2 all ship pack-defined streetNames now
    assert.ok(ROME.streetNames?.roots.length);
    assert.ok(EGYPT.streetNames?.roots.length);
    assert.ok(WW2.streetNames?.roots.length);
    const romeName = generatedStreetName('x:5:1', 'heritage', 1, ROME.streetNames);
    assert.match(romeName, /^(Via|Decumanus|Vicus) /);

    // collectStreets uses naming.custom
    const room = new CityRoom('c', 'Edo', 'owner', 'Mayor');
    room.placeBuilding('owner', { x: 4, z: 4 }, BuildingType.ROAD_STREET);
    room.placeBuilding('owner', { x: 5, z: 4 }, BuildingType.ROAD_STREET);
    const streets = collectStreets(room.state.buildings, { theme: 'heritage', seed: 1, names: {}, custom });
    assert.ok(streets.length >= 1);
    assert.ok(streets.some(s => /^(Sakura|Nihon|Ueno)-(dōri|machi)$/.test(s.name)));
  });

  it('supports inline SVG icons and pack-relative .svg files with sanitization', async () => {
    const inline = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><script>alert(1)</script></svg>';
    const sanitized = eraIcon(inline, '');
    assert.ok(sanitized.startsWith('<svg'));
    assert.ok(!sanitized.includes('<script'));

    const svgFile = '<svg viewBox="0 0 24 24"><path d="M4 20h16" onclick="evil()"/></svg>';
    const pack = {
      cultures: [{
        id: 'test-svg-era',
        name: 'SVG Era',
        buildingOverrides: {
          [BuildingType.GOV_CITY_HALL]: { label: 'Castle', icon: 'icons/castle.svg' },
        },
      }],
    };
    const fakeFetch = (async (url: string | URL | Request) => {
      const s = String(url);
      if (s.endsWith('pack.json')) return new Response(JSON.stringify(pack), { status: 200 });
      if (s.endsWith('icons/castle.svg')) return new Response(svgFile, { status: 200 });
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const mgr = new DLCManager({ fetchFn: fakeFetch });
    await mgr.mount({
      id: 'dlc-svg-test',
      title: 'SVG Test',
      base: '/__dlc/dlc-svg-test/',
      files: ['pack.json', 'icons/castle.svg'],
    });
    try {
      const mounted = getCulture('test-svg-era');
      assert.ok(mounted);
      const icon = getCultureBuildingIcon(BuildingType.GOV_CITY_HALL, mounted);
      assert.ok(icon?.startsWith('<svg'));
      assert.ok(!icon?.includes('onclick'));
    } finally {
      await mgr.unmount('dlc-svg-test');
    }
  });

  it('enforces disabledBuildings in canPlaceBuilding and CityRoom.placeBuilding', () => {
    const room = new CityRoom('era-test', 'Roma', 'owner', 'Mayor');
    room.state.resources.money = 1_000_000;
    room.state.disabledBuildings = [BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.ROAD_HIGHWAY];

    const check = canPlaceBuilding(
      room.state.grid,
      { x: 10, z: 10 },
      BuildingType.ENERGY_NUCLEAR_PLANT,
      room.state.resources,
      true,
      room.state.buildings,
      undefined,
      undefined,
      undefined,
      room.state,
    );
    assert.equal(check.valid, false);
    assert.match(check.reason ?? '', /era/i);

    const placed = room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ENERGY_NUCLEAR_PLANT);
    assert.equal(placed.success, false);
    assert.match(placed.error ?? '', /era/i);

    // Allowed building still places cleanly
    const ok = room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ROAD_STREET);
    assert.equal(ok.success, true);
  });

  it('validates pack.json manifests and catches bad BuildingTypes and missing files', () => {
    assert.deepEqual(validateCultureConfig(ROME, VALID_TYPES), []);
    assert.deepEqual(validateCultureConfig(EGYPT, VALID_TYPES), []);
    assert.deepEqual(validateCultureConfig(WW2, VALID_TYPES), []);

    const badErrors = validateDLCPack(
      {
        cultures: [{
          id: 'broken-era',
          name: 'Broken Era',
          rules: { maxBuildingHeight: -2 },
          disabledBuildings: ['not_a_real_building' as BuildingType],
          buildings: [{ id: 'b1', file: 'models/missing.glb', kind: 'building', buildingType: 'bad_type' as BuildingType }],
        }],
      },
      ['pack.json'],
    );
    assert.ok(badErrors.some(e => e.includes('maxBuildingHeight')));
    assert.ok(badErrors.some(e => e.includes('not_a_real_building')));
    assert.ok(badErrors.some(e => e.includes('bad_type')));
    assert.ok(badErrors.some(e => e.includes('models/missing.glb')));
  });

  it('round-trips eraRules and disabledBuildings through town carts', async () => {
    const room = new CityRoom('c1', 'Ostia', 'owner', 'Mayor');
    room.state.cultureId = ROME.id;
    room.state.startYear = ROME.startYear;
    room.state.eraRules = ROME.rules;
    room.state.disabledBuildings = [BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.TRANS_AIRPORT];

    const pixel = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    const bytes = await packTownCart([{ city: room.state, residents: [] }], async () => ({ png: pixel }));
    const loaded = await readTownCart(bytes);
    assert.equal(loaded.length, 1);
    const imported = loaded[0].city;
    assert.equal(imported.cultureId, ROME.id);
    assert.equal(imported.startYear, ROME.startYear);
    assert.equal(imported.eraRules?.requiresPower, false);
    assert.equal(imported.eraRules?.streetFurniture, 'roman');
    assert.deepEqual(imported.disabledBuildings, [BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.TRANS_AIRPORT]);
  });

  it('preserves existing towns eras when importing or claiming another town in a different era', () => {
    const sink = { onCityEvent() {}, onOwnedSummariesChanged() {}, onRemoteMigration() {}, persist: async () => {} };
    const modernCity = new CityRoom('mod', 'Modernia', 'owner', 'Mayor').state;
    const romanCity = new CityRoom('rom', 'Roma', 'owner', 'Mayor').state;
    romanCity.cultureId = ROME.id;
    romanCity.startYear = ROME.startYear;
    romanCity.eraRules = ROME.rules;
    romanCity.disabledBuildings = ROME.disabledBuildings;

    const record = {
      version: 2 as const,
      worldId: 'w',
      clock: modernCity.clock,
      population: [],
      cities: [
        { city: modernCity, createdAt: 1, savedAt: 1 },
        { city: romanCity, createdAt: 2, savedAt: 2 },
      ],
      savedAt: 2,
    };
    const host = new LocalCityHost('w', 'owner', record, sink);
    // Setting global default culture does NOT clobber existing towns
    host.setCulture(EGYPT);
    assert.equal(host.getCityState('mod')?.cultureId, undefined);
    assert.equal(host.getCityState('rom')?.cultureId, ROME.id);
    assert.equal(host.getCityState('rom')?.eraRules?.requiresPower, false);

    // Founding a new town gets Egypt without touching mod or rom
    const res = host.claimSite('nile-valley', 'Memphis', 'owner', 'Mayor', EGYPT);
    assert.equal(res.success, true);
    assert.equal(host.getCityState(String(res.cityId))?.cultureId, EGYPT.id);
    assert.equal(host.getCityState('rom')?.cultureId, ROME.id);
    assert.equal(host.getCityState('mod')?.cultureId, undefined);
    host.stop();
  });

  it('routes all DLC kind=building overrides through hasServiceModel for that culture', () => {
    const id = 'test-roman-city-hall';
    assert.equal(hasServiceModel(BuildingType.GOV_CITY_HALL, 'modern'), false);
    assert.equal(hasServiceModel(BuildingType.PARK, 'modern'), false);
    registerDLCBuildingModel(id, BuildingType.GOV_CITY_HALL, '/fake/senate.glb', 'imperial-rome');
    registerDLCBuildingModel('test-roman-park', BuildingType.PARK, '/fake/piazza.glb', 'imperial-rome');
    try {
      assert.equal(hasServiceModel(BuildingType.GOV_CITY_HALL, 'imperial-rome'), true);
      assert.equal(hasServiceModel(BuildingType.PARK, 'imperial-rome'), true);
      assert.equal(hasServiceModel(BuildingType.GOV_CITY_HALL, 'modern'), false);
      assert.equal(hasServiceModel(BuildingType.PARK, 'modern'), false);
    } finally {
      unregisterDLCBuildingModel(id);
      unregisterDLCBuildingModel('test-roman-park');
    }
  });

  it('registers and filters DLC zone models across residential, commercial, and industrial zones', () => {
    registerDLCResidentialModel('test-rome-shop', '/fake/taberna.glb', { w: 2, d: 2 }, 'imperial-rome', 'commercial', ['low', 'medium']);
    registerDLCResidentialModel('test-rome-forge', '/fake/fabrica.glb', { w: 2, d: 2 }, 'imperial-rome', 'industrial');
    try {
      assert.deepEqual(getDLCResidentialModelIds('imperial-rome', 'commercial', 'low'), ['test-rome-shop']);
      assert.deepEqual(getDLCResidentialModelIds('imperial-rome', 'commercial', 'high'), []);
      assert.deepEqual(getDLCResidentialModelIds('imperial-rome', 'industrial', 'high'), ['test-rome-forge']);
      assert.deepEqual(getDLCResidentialModelIds('modern', 'commercial', 'low'), []);
      assert.ok(getAllDLCZoneModelIds('imperial-rome').includes('test-rome-shop'));
      assert.ok(getAllDLCZoneModelIds('imperial-rome').includes('test-rome-forge'));
    } finally {
      unregisterDLCResidentialModel('test-rome-shop');
      unregisterDLCResidentialModel('test-rome-forge');
    }
  });
});
