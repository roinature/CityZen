import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CityState, CultureConfig } from '@cityzen/shared';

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
  evaluateCityUtilities,
  formatCalendarYear,
  generatedStreetName,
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
const { buildServiceModelMesh } = await import('../src/world/ServiceModels.ts');
const { getActiveDLCBuildingModel } = await import('../src/world/DLCBuildingModels.ts');
const {
  getActiveDLCServiceVehicleSpec,
  getActiveDLCVehicleSpecs,
  isExclusiveCultureVehicleMode,
} = await import('../src/world/DLCVehicleModels.ts');
const {
  getActiveDLCBoatSpecs,
  isExclusiveCultureBoatMode,
  pickDLCBoatSpecForRole,
} = await import('../src/world/DLCBoatModels.ts');
const {
  getDLCResidentialModelIds,
  isExclusiveCultureResidentialMode,
} = await import('../src/world/ResidentialModels.ts');

async function checkCartToolbarIcons(culture: CultureConfig): Promise<string[]> {
  const dir = new URL(`../../dlc/${culture.id}/`, import.meta.url);
  const cart = new Uint8Array(await readFile(new URL(`cityzen-culture-${culture.id}.cart.png`, dir)));
  const packBytes = await readCartFile(cart, 'pack.json', 1_000_000);
  assert.ok(packBytes);
  const packedCulture: CultureConfig = JSON.parse(new TextDecoder().decode(packBytes)).cultures[0];
  assert.deepEqual(packedCulture.toolbar, culture.toolbar);
  assert.deepEqual(packedCulture.buildingOverrides, culture.buildingOverrides);

  const icons = [...new Set([
    ...Object.values(culture.toolbar?.tools ?? {}).map(icon => ({ icon })),
    ...Object.values(culture.buildingOverrides ?? {}),
    ...Object.values(culture.toolbar?.categories ?? {}),
    ...(culture.toolbar?.services ?? []),
  ].map(entry => entry?.icon).filter((icon): icon is string => Boolean(icon)))];
  for (const icon of icons) {
    const bytes = await readFile(new URL(icon, dir));
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', icon);
    const packedIcon = await readCartFile(cart, icon, 100_000);
    assert.ok(packedIcon, icon);
    assert.deepEqual(Buffer.from(packedIcon), bytes, icon);
  }
  return icons;
}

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

    const fullCultureId = 'ancient-rome';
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

  it('runs Roman water wheels, aqueducts, and zones without electricity when requiresPower is false', () => {
    const size = 12;
    const grid = Array.from({ length: size }, (_, x) =>
      Array.from({ length: size }, (_, z) => ({
        x,
        z,
        terrain: x === 0 ? 'water' as const : 'grass' as const,
        buildingId: null,
        zone: null,
        elevation: 0,
      })),
    );

    const city: CityState = {
      id: 'rome-test',
      name: 'Roma',
      ownerId: 'p1',
      grid,
      buildings: [
        { id: 'wheel', type: BuildingType.WATER_PUMP_STATION, position: { x: 1, z: 2 }, ownerId: 'p1', builtAt: 0 },
        { id: 'aq1', type: BuildingType.UTILITY_WATER_PIPE, position: { x: 3, z: 2 }, ownerId: 'p1', builtAt: 0 },
        { id: 'aq2', type: BuildingType.UTILITY_WATER_PIPE, position: { x: 4, z: 2 }, ownerId: 'p1', builtAt: 0 },
        { id: 'res', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 5, z: 2 }, ownerId: 'p1', builtAt: 0, developmentLevel: 1 },
        { id: 'cloaca', type: BuildingType.WATER_SEWAGE_PLANT, position: { x: 6, z: 2 }, ownerId: 'p1', builtAt: 0 },
      ],
      resources: { money: 1000, population: 10, happiness: 80, taxRate: 10, lastTaxTick: 0 },
      clock: { gameTimeMs: 0, gameDay: 1, gameYear: 1, speed: 1, paused: false },
      tick: 1,
      createdAt: 0,
      updatedAt: 0,
      eraRules: { requiresPower: false, requiresWater: true, requiresSewage: true, aqueducts: true, waterWheels: true },
    };

    const romanReport = evaluateCityUtilities(city);
    assert.equal(romanReport.summary.unpoweredBuildings, 0);
    assert.equal(romanReport.buildings.get('wheel')?.powered, true);
    assert.equal(romanReport.buildings.get('wheel')?.powerState, 'not_needed');
    assert.equal(romanReport.facilityNotes.has('wheel'), false, 'Water wheel should not report Unpowered');
    assert.equal(romanReport.waterPipeState.get('aq1'), 'pressurized');
    assert.equal(romanReport.buildings.get('res')?.watered, true);
    assert.equal(romanReport.buildings.get('res')?.drained, true);
    assert.equal(romanReport.buildings.get('res')?.efficiency, 1);

    // Switching back to modern era invalidates the utility cache and requires power again
    city.eraRules = { requiresPower: true, requiresWater: true, requiresSewage: true };
    const modernReport = evaluateCityUtilities(city);
    assert.ok(modernReport.summary.unpoweredBuildings > 0);
    assert.equal(modernReport.buildings.get('wheel')?.powered, false);
    assert.equal(modernReport.waterPipeState.get('aq1'), 'dry');
  });

  it('builds animated Roman water wheel and aqueduct cistern 3D models and validates dlc/roman-times/pack.json', async () => {
    const romanRules = { aqueducts: true, waterWheels: true };
    const wheelMesh = buildServiceModelMesh(
      BuildingType.WATER_PUMP_STATION,
      CITY_STYLES.mediterranean,
      undefined,
      undefined,
      undefined,
      0,
      false,
      true,
      romanRules,
    );
    assert.ok(wheelMesh.getObjectByName('rotor'), 'Roman water wheel should include an animated rotor group');

    const cisternMesh = buildServiceModelMesh(
      BuildingType.WATER_TOWER,
      CITY_STYLES.mediterranean,
      undefined,
      undefined,
      undefined,
      0,
      false,
      true,
      romanRules,
    );
    assert.ok(cisternMesh.children.length > 8, 'Roman Castellum Aquae should build arched stone cistern parts');

    const packRaw = await readFile(new URL('../../dlc/roman-times/pack.json', import.meta.url), 'utf8');
    const pack = JSON.parse(packRaw);
    const rome: CultureConfig = pack.cultures?.[0];
    assert.equal(rome?.id, 'imperial-rome');
    assert.equal(rome?.rules?.requiresPower, false);
    assert.equal(rome?.rules?.aqueducts, true);
    assert.equal(rome?.rules?.waterWheels, true);
    assert.equal(rome?.aqueductModel, 'models/aqueduct/aqueduct.glb');
    assert.equal(getCultureBuildingLabel(BuildingType.UTILITY_WATER_PIPE, 'Water Pipe', rome), 'Main Aqueduct');
    assert.equal(getCultureBuildingLabel(BuildingType.WATER_PUMP_STATION, 'Water Pump Station', rome), 'Water Wheel (Noria)');

    // Verify all bundled Roman GLB models & vehicles exist and have valid glTF binary headers
    assert.ok(Array.isArray(rome.buildings) && rome.buildings.length >= 6);
    for (const spec of rome.buildings) {
      const glbBytes = await readFile(new URL(`../../dlc/roman-times/${spec.file}`, import.meta.url));
      assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', `${spec.file} should be a valid binary GLB`);
    }
    assert.equal(rome.rules?.roadVehicles, true);
    assert.equal(rome.exclusiveVehicles, true);
    assert.ok(Array.isArray(rome.vehicles) && rome.vehicles.length >= 3);
    for (const spec of rome.vehicles) {
      const glbBytes = await readFile(new URL(`../../dlc/roman-times/${spec.file}`, import.meta.url));
      assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', `${spec.file} should be a valid binary GLB`);
    }
    assert.equal(rome.exclusiveBoats, true);
    assert.ok(Array.isArray(rome.boats) && rome.boats.length >= 2);
    for (const spec of rome.boats) {
      const glbBytes = await readFile(new URL(`../../dlc/roman-times/${spec.file}`, import.meta.url));
      assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', `${spec.file} should be a valid binary GLB`);
    }
    assert.equal(rome.streetTheme, 'roman');
    assert.equal(rome.rules?.streetFurniture, 'roman');
    assert.equal(rome.rules?.maxBuildingHeight, 1.45);
    assert.equal(rome.rules?.pitchedRoofs, true);
    assert.ok(Array.isArray(rome.townNames) && rome.townNames.includes('Ostia'));
    assert.ok(Array.isArray(rome.citizenColors?.tops) && rome.citizenColors.tops.length >= 4);
    const latinStreet = generatedStreetName('x:4:2', 'roman', 1);
    assert.match(latinStreet, /^(Via|Decumanus|Vicus) /);

    const iconPaths = [...new Set([
      ...Object.values(rome.buildingOverrides ?? {}).map(override => override?.icon),
      ...Object.values(rome.toolbar?.categories ?? {}).map(category => category?.icon),
      ...(rome.toolbar?.services ?? []).map(service => service.icon),
    ].filter((icon): icon is string => Boolean(icon)))];
    assert.equal(iconPaths.length, 51);
    for (const iconPath of iconPaths) {
      assert.match(iconPath, /^icons\/.*\.webp$/);
      const bytes = await readFile(new URL(`../../dlc/roman-times/${iconPath}`, import.meta.url));
      assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', iconPath);
    }

    // Verify culture-scoped BuildingType, Vehicle & Boat overrides mount, filter by active culture, and unmount cleanly
    const manager = new DLCManager({
      fetchFn: (async () => new Response(packRaw, { status: 200 })) as unknown as typeof fetch,
    });
    await manager.mount({
      id: 'dev-roman-times',
      title: 'Imperial Rome',
      base: '/__dev_dlc/roman-times/',
      files: [
        'pack.json',
        ...rome.buildings.map((b: { file: string }) => b.file),
        ...rome.vehicles.map((v: { file: string }) => v.file),
        ...rome.boats.map((b: { file: string }) => b.file),
        ...iconPaths,
      ],
    });
    const fullCultureId = 'imperial-rome';

    setActiveCulture(DEFAULT_CULTURE_ID);
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_STADIUM), undefined);
    assert.equal(isExclusiveCultureVehicleMode(), false);
    assert.equal(getActiveDLCVehicleSpecs().length, 0);
    assert.equal(isExclusiveCultureBoatMode(), false);
    assert.equal(getActiveDLCBoatSpecs().length, 0);

    setActiveCulture(fullCultureId);
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_STADIUM)?.id, `${fullCultureId}:colosseum`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_LANDMARK)?.id, `${fullCultureId}:temple-of-jupiter`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_CITY_HALL)?.id, `${fullCultureId}:curia-forum`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_MONUMENT)?.id, `${fullCultureId}:triumphal-arch`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.ART_THEATER)?.id, `${fullCultureId}:roman-theater`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_COURTHOUSE)?.id, `${fullCultureId}:basilica`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.HEALTH_HOSPITAL)?.id, `${fullCultureId}:thermae`);
    assert.equal(getDLCResidentialModelIds().length, 3);
    assert.equal(isExclusiveCultureVehicleMode(), true);
    assert.equal(getActiveDLCVehicleSpecs().length, 3);
    assert.equal(getActiveDLCServiceVehicleSpec('fire')?.id, `${fullCultureId}:vigiles-wagon`);
    assert.equal(getActiveDLCServiceVehicleSpec('police')?.id, `${fullCultureId}:praetorian-chariot`);
    assert.equal(getActiveDLCServiceVehicleSpec('ambulance')?.id, `${fullCultureId}:medicus-cart`);
    assert.equal(getActiveDLCServiceVehicleSpec('garbage')?.id, `${fullCultureId}:cloaca-cart`);
    assert.equal(isExclusiveCultureBoatMode(), true);
    assert.equal(getActiveDLCBoatSpecs().length, 2);
    assert.equal(pickDLCBoatSpecForRole('cargo')?.id, `${fullCultureId}:corbita`);
    assert.equal(pickDLCBoatSpecForRole('ferry')?.id, `${fullCultureId}:trireme`);

    await manager.unmount('dev-roman-times');
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_STADIUM), undefined);
    assert.equal(isExclusiveCultureVehicleMode(), false);
    assert.equal(getActiveDLCVehicleSpecs().length, 0);
    assert.equal(isExclusiveCultureBoatMode(), false);
    assert.equal(getActiveDLCBoatSpecs().length, 0);
  });

  it('validates and mounts the Age of Pyramids DLC (2560 BC, Nile canals, pyramids, boats, Egyptian streets)', async () => {
    const packRaw = await readFile(new URL('../../dlc/age-of-pyramids/pack.json', import.meta.url), 'utf8');
    const pack = JSON.parse(packRaw);
    const egypt = pack.cultures?.[0];
    assert.equal(egypt?.id, 'age-of-pyramids');
    assert.equal(formatCalendarYear(1, egypt?.startYear), '2560 BC');
    assert.equal(egypt?.rules?.requiresPower, false);
    assert.equal(egypt?.rules?.requiresSewage, false);
    assert.equal(egypt?.rules?.requiresWater, true);
    assert.equal(egypt?.streetTheme, 'egyptian');
    assert.match(generatedStreetName('x:3:1', 'egyptian', 1), /^(Causeway of|Way of|Path of) /);
    const iconFiles = await checkCartToolbarIcons(egypt);

    for (const spec of [...egypt.buildings, ...egypt.vehicles, ...egypt.boats]) {
      const glbBytes = await readFile(new URL(`../../dlc/age-of-pyramids/${spec.file}`, import.meta.url));
      assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', `${spec.file} should be a valid binary GLB`);
    }

    const manager = new DLCManager({
      fetchFn: (async () => new Response(packRaw, { status: 200 })) as unknown as typeof fetch,
    });
    await manager.mount({
      id: 'dev-age-of-pyramids',
      title: 'Age of Pyramids',
      base: '/__dev_dlc/age-of-pyramids/',
      files: [
        'pack.json',
        ...egypt.buildings.map((b: { file: string }) => b.file),
        ...egypt.vehicles.map((v: { file: string }) => v.file),
        ...egypt.boats.map((b: { file: string }) => b.file),
        ...iconFiles,
      ],
    });
    const fullId = 'age-of-pyramids';
    setActiveCulture(fullId);
    assert.equal(getCulture(fullId)?.buildingOverrides?.[BuildingType.TOUR_LANDMARK]?.icon,
      '/__dev_dlc/age-of-pyramids/icons/great-pyramid.webp');
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_LANDMARK)?.id, `${fullId}:great-pyramid`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_STADIUM)?.id, `${fullId}:step-pyramid`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_MONUMENT)?.id, `${fullId}:great-sphinx`);
    assert.equal(getDLCResidentialModelIds().length, 3);
    assert.equal(getActiveDLCVehicleSpecs().length, 4);
    assert.deepEqual(getActiveDLCVehicleSpecs().find(spec => spec.id === `${fullId}:camel-wagon`)?.draft, { drawnBy: 'camel', build: 'heavy' });
    assert.equal(getActiveDLCServiceVehicleSpec('police')?.id, `${fullId}:medjay-chariot`);
    assert.equal(pickDLCBoatSpecForRole('ferry')?.id, `${fullId}:solar-barque`);
    assert.equal(pickDLCBoatSpecForRole('cargo')?.id, `${fullId}:papyrus-felucca`);

    await manager.unmount('dev-age-of-pyramids');
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_LANDMARK), undefined);
  });

  it('validates and mounts the WW2 Times DLC (1939, wartime rules, 31 models, vehicles, boats, WW2 streets)', async () => {
    const packRaw = await readFile(new URL('../../dlc/ww2-times/pack.json', import.meta.url), 'utf8');
    const pack = JSON.parse(packRaw);
    const ww2 = pack.cultures?.[0];
    assert.equal(ww2?.id, 'ww2-times');
    assert.equal(formatCalendarYear(1, ww2?.startYear), '1939');
    assert.equal(ww2?.currencySymbol, '£');
    assert.equal(ww2?.rules?.requiresPower, true);
    assert.equal(ww2?.rules?.requiresWater, true);
    assert.equal(ww2?.rules?.requiresSewage, true);
    assert.equal(ww2?.rules?.railTraffic, true);
    assert.equal(ww2?.rules?.airTraffic, true);
    assert.equal(ww2?.rules?.pitchedRoofs, true);
    assert.equal(ww2?.streetTheme, 'ww2');
    assert.match(generatedStreetName('x:3:1', 'ww2', 1), / (Road|Street|Lane|Row)$/);
    assert.match(generatedStreetName('z:3:1', 'ww2', 1), / (Avenue|Way|Parade|Terrace)$/);
    const iconFiles = await checkCartToolbarIcons(ww2);

    for (const spec of [...ww2.buildings, ...ww2.vehicles, ...ww2.boats]) {
      const glbBytes = await readFile(new URL(`../../dlc/ww2-times/${spec.file}`, import.meta.url));
      assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', `${spec.file} should be a valid binary GLB`);
    }

    const manager = new DLCManager({
      fetchFn: (async () => new Response(packRaw, { status: 200 })) as unknown as typeof fetch,
    });
    await manager.mount({
      id: 'dev-ww2-times',
      title: 'WW2 Times',
      base: '/__dev_dlc/ww2-times/',
      files: [
        'pack.json',
        ...ww2.buildings.map((b: { file: string }) => b.file),
        ...ww2.vehicles.map((v: { file: string }) => v.file),
        ...ww2.boats.map((b: { file: string }) => b.file),
        ...iconFiles,
      ],
    });
    const fullId = 'ww2-times';
    setActiveCulture(fullId);
    assert.equal(getCulture(fullId)?.buildingOverrides?.[BuildingType.TOUR_LANDMARK]?.icon,
      '/__dev_dlc/ww2-times/icons/radar-mast.webp');
    assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_CITY_HALL)?.id, `${fullId}:war-cabinet-hall`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_PARLIAMENT)?.id, `${fullId}:allied-war-room`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_LANDMARK)?.id, `${fullId}:radar-station`);
    assert.equal(getActiveDLCBuildingModel(BuildingType.PARK)?.id, `${fullId}:victory-garden`);
    assert.equal(getDLCResidentialModelIds().length, 3);
    assert.equal(isExclusiveCultureVehicleMode(), true);
    assert.equal(getActiveDLCVehicleSpecs().length, 7);
    const militaryVehicle = getActiveDLCVehicleSpecs().find(spec => spec.id === `${fullId}:military-vehicle`);
    assert.equal(militaryVehicle?.lengthMeters, 6.2);
    assert.equal(militaryVehicle?.url, '/__dev_dlc/ww2-times/models/military-vehicle.glb');
    assert.ok(ww2.shopProducts.cars.some((car: { vehicleId: string }) => car.vehicleId === 'military-vehicle'));
    assert.equal(getActiveDLCServiceVehicleSpec('police')?.id, `${fullId}:mp-armored-car`);
    assert.equal(getActiveDLCServiceVehicleSpec('fire')?.id, `${fullId}:afs-fire-engine`);
    assert.equal(getActiveDLCServiceVehicleSpec('ambulance')?.id, `${fullId}:field-ambulance`);
    assert.equal(getActiveDLCServiceVehicleSpec('garbage')?.id, `${fullId}:salvage-lorry`);
    assert.equal(getActiveDLCServiceVehicleSpec('bus')?.id, `${fullId}:wartime-bus`);
    assert.equal(getActiveDLCServiceVehicleSpec('taxi')?.id, `${fullId}:black-cab`);
    assert.equal(isExclusiveCultureBoatMode(), true);
    assert.equal(pickDLCBoatSpecForRole('cargo')?.id, `${fullId}:liberty-ship`);
    assert.equal(pickDLCBoatSpecForRole('ferry')?.id, `${fullId}:patrol-corvette`);

    await manager.unmount('dev-ww2-times');
    assert.equal(getActiveDLCBuildingModel(BuildingType.TOUR_LANDMARK), undefined);
    assert.equal(isExclusiveCultureVehicleMode(), false);
    assert.equal(isExclusiveCultureBoatMode(), false);
  });

  it('enables above-ground Roman stone aqueducts only for Imperial Rome across all DLC packs', async () => {
    const { readdir } = await import('node:fs/promises');
    const dlcRoot = new URL('../../dlc/', import.meta.url);
    const dirs = await readdir(dlcRoot, { withFileTypes: true });
    const withAqueducts: string[] = [];
    for (const d of dirs) {
      if (!d.isDirectory() || d.name.startsWith('.')) continue;
      const raw = await readFile(new URL(`../../dlc/${d.name}/pack.json`, import.meta.url), 'utf8');
      const culture = JSON.parse(raw).cultures?.[0];
      if (culture?.rules?.aqueducts) withAqueducts.push(culture.id);
    }
    assert.deepEqual(withAqueducts, ['imperial-rome']);
  });
});
