import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const {
  BuildingType,
  DEFAULT_CULTURE_ID,
  formatCalendarYear,
  getCultureBuildingLabel,
  isBuildingAllowedInCulture,
} = await import('@cityzen/shared');

const { exportCultureAsDLCCart } = await import('../src/cart/dlcCart.ts');
const { readCartFile } = await import('../src/cart/cartFile.ts');
const { DLCManager } = await import('../src/cart/dlcManager.ts');
const {
  getActiveCulture,
  getCulture,
  listCultures,
  setActiveCulture,
} = await import('../src/cart/cultureRegistry.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { floraFor } = await import('../src/world/Flora.ts');
const {
  getDLCResidentialModelIds,
  isExclusiveCultureResidentialMode,
} = await import('../src/world/ResidentialModels.ts');

const TINY_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
  0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54,
  0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00,
  0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

describe('Year & Culture DLC support', () => {
  it('formats historical years across BC, AD, modern, and default calendars', () => {
    assert.equal(formatCalendarYear(1), 'Year 1');
    assert.equal(formatCalendarYear(5), 'Year 5');
    assert.equal(formatCalendarYear(1, -2560), '2560 BC');
    assert.equal(formatCalendarYear(11, -2560), '2550 BC');
    // Crossing from 1 BC to 1 AD skips year 0
    assert.equal(formatCalendarYear(1, -1), '1 BC');
    assert.equal(formatCalendarYear(2, -1), '1 AD');
    assert.equal(formatCalendarYear(1, 117), '117 AD');
    assert.equal(formatCalendarYear(1, 1603), '1603');
  });

  it('evaluates culture building allowlists and label overrides', () => {
    const rome = {
      disabledBuildings: [BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.ROAD_HIGHWAY],
      buildingOverrides: {
        [BuildingType.WATER_TOWER]: { label: 'Roman Aqueduct' },
        [BuildingType.RAIL_ELECTRIFIED]: { disabled: true },
      },
    };
    assert.equal(isBuildingAllowedInCulture(BuildingType.ENERGY_NUCLEAR_PLANT, rome), false);
    assert.equal(isBuildingAllowedInCulture(BuildingType.RAIL_ELECTRIFIED, rome), false);
    assert.equal(isBuildingAllowedInCulture(BuildingType.WATER_TOWER, rome), true);
    assert.equal(getCultureBuildingLabel(BuildingType.WATER_TOWER, 'Water Tower', rome), 'Roman Aqueduct');
    assert.equal(getCultureBuildingLabel(BuildingType.PARK, 'Park', rome), 'Park');
  });

  it('packs a scenario-only Culture DLC cart and hot-mounts/unmounts it via DLCManager', async () => {
    const fakeGlb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    const cart = await exportCultureAsDLCCart({
      title: 'Ancient Rome',
      culture: {
        id: 'ancient-rome',
        name: 'Ancient Rome',
        eraLabel: 'Pax Romana',
        startYear: 117,
        baseStyle: 'mediterranean',
        palette: {
          asphalt: '#8b7d6b',
          houseRoofs: ['#b85c3c', '#a95035'],
        },
        rules: {
          requiresPower: false,
          airTraffic: false,
          railTraffic: false,
          roadVehicles: false,
          boats: true,
        },
        disabledBuildings: [BuildingType.ENERGY_NUCLEAR_PLANT, BuildingType.ROAD_HIGHWAY],
        buildingOverrides: {
          [BuildingType.WATER_TOWER]: { label: 'Aqueduct Cistern' },
        },
        exclusiveResidentialModels: true,
        buildings: [
          { id: 'insula', name: 'Roman Insula', file: 'models/insula.glb', footprint: { w: 3, d: 3 } },
        ],
      },
      assets: {
        'models/insula.glb': fakeGlb,
      },
      coverPng: TINY_PNG,
    });

    assert.equal(cart.id, 'cityzen-culture-ancient-rome');
    const packBytes = await readCartFile(cart.bytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json should exist in culture DLC cart');
    const glbBytes = await readCartFile(cart.bytes, 'models/insula.glb', 1 << 20);
    assert.deepEqual(glbBytes, fakeGlb);

    const galleryAdded: string[] = [];
    let galleryRemovedDlc = '';
    const manager = new DLCManager({
      addGalleryModels: models => galleryAdded.push(...models.map(m => m.id)),
      removeGalleryModels: dlcId => { galleryRemovedDlc = dlcId; },
      fetchFn: (async () => new Response(packBytes, { status: 200 })) as unknown as typeof fetch,
    });

    await manager.mount({
      id: cart.id,
      title: 'Ancient Rome',
      base: `/__dlc/${cart.id}/`,
      files: ['pack.json', 'models/insula.glb', '__dlc_info.html'],
    });

    const fullCultureId = `${cart.id}:ancient-rome`;
    const registered = getCulture(fullCultureId);
    assert.ok(registered, 'culture should be registered on mount');
    assert.equal(registered.startYear, 117);
    assert.ok(registered.styleId && registered.styleId in CITY_STYLES, 'custom CityStyle should be registered');
    assert.equal(CITY_STYLES[registered.styleId!].asphalt, 0x8b7d6b);
    // Flora inherits from baseStyle ('mediterranean') cleanly
    assert.ok(floraFor('tree', registered.styleId!).length > 0);
    assert.ok(galleryAdded.includes(`dlc/${fullCultureId}:insula`));

    // Modern city should NOT see Rome-scoped residential models
    setActiveCulture(DEFAULT_CULTURE_ID);
    assert.equal(getDLCResidentialModelIds().includes(`${fullCultureId}:insula`), false);
    assert.equal(isExclusiveCultureResidentialMode(), false);

    // Switching to Ancient Rome activates its exclusive residential pool
    setActiveCulture(fullCultureId);
    assert.equal(getActiveCulture().id, fullCultureId);
    assert.deepEqual(getDLCResidentialModelIds(), [`${fullCultureId}:insula`]);
    assert.equal(isExclusiveCultureResidentialMode(), true);

    // Unmounting cleans up culture, style, residential models, and resets active culture to modern
    await manager.unmount(cart.id);
    assert.equal(getCulture(fullCultureId), undefined);
    assert.equal(registered.styleId! in CITY_STYLES, false);
    assert.equal(getActiveCulture().id, DEFAULT_CULTURE_ID);
    assert.equal(getDLCResidentialModelIds().length, 0);
    assert.equal(galleryRemovedDlc, cart.id);
    assert.ok(listCultures().some(c => c.id === DEFAULT_CULTURE_ID));
  });
});
