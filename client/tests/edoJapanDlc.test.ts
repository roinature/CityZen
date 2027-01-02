import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  BuildingType,
  CityRoom,
  applyCultureToCity,
  collectStreets,
  formatCalendarYear,
  generatedStreetName,
  hasRoadMarkings,
  hasTrafficSignals,
  isBuildingAllowedInEra,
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

const { DLCManager, validateDLCPack } = await import('../src/cart/dlcManager.ts');
const { getCulture, setActiveCulture } = await import('../src/cart/cultureRegistry.ts');
const { getActiveDLCBuildingModel } = await import('../src/world/DLCBuildingModels.ts');
const { getActiveDLCVehicleSpecs } = await import('../src/world/DLCVehicleModels.ts');
const { getCultureBuildingIcon, buildCategories, serviceCategories } = await import('../src/ui/cultureToolbar.ts');
const { readCartFile } = await import('../src/cart/cartFile.ts');

const EDO_DIR = path.resolve(new URL('../../dlc/edo-japan', import.meta.url).pathname);
const EDO_PACK = JSON.parse(readFileSync(path.join(EDO_DIR, 'pack.json'), 'utf8'));
const EDO: CultureConfig = EDO_PACK.cultures[0];
const VALID_TYPES = new Set<string>(Object.values(BuildingType));

describe('Edo Japan (1603) DLC Pack', () => {
  it('validates pack.json cleanly and every referenced model and toolbar icon exists on disk', () => {
    assert.equal(EDO.id, 'edo-japan');
    assert.equal(EDO.startYear, 1603);
    assert.equal(EDO.currencySymbol, '両');
    assert.equal(formatCalendarYear(1, EDO.startYear), '1603');
    assert.equal(formatCalendarYear(10, EDO.startYear), '1612');

    // Collect every file referenced by pack.json and check it exists
    const files: string[] = [];
    const checkExists = (rel?: string) => {
      if (!rel) return;
      assert.ok(existsSync(path.join(EDO_DIR, rel)), `Missing Edo asset: ${rel}`);
      files.push(rel);
    };
    for (const b of EDO.buildings ?? []) checkExists(b.file);
    for (const v of EDO.vehicles ?? []) checkExists(v.file);
    for (const b of EDO.boats ?? []) checkExists(b.file);
    for (const g of EDO.shopProducts?.guns ?? []) checkExists(g.model);
    const sf = resolveStreetFurniture(EDO.rules);
    checkExists(sf.lampModel);
    checkExists(sf.benchModel);
    checkExists(EDO.wallModel);
    checkExists(EDO.waterworksModels?.pump);
    checkExists(EDO.waterworksModels?.tower);
    checkExists(EDO.waterworksModels?.treatment);
    for (const ov of Object.values(EDO.buildingOverrides ?? {})) {
      if (ov?.icon) checkExists(ov.icon);
    }
    for (const g of Object.values(EDO.toolbar?.categories ?? {})) {
      if (g?.icon) checkExists(g.icon);
    }
    for (const g of EDO.toolbar?.services ?? []) {
      if (g.icon) checkExists(g.icon);
    }

    assert.deepEqual(validateCultureConfig(EDO, VALID_TYPES, files), []);
    assert.deepEqual(validateDLCPack(EDO_PACK, ['pack.json', ...files]), []);
  });

  it('configures authentic Edo era rules, lantern street furniture, and non-headlight vehicles', () => {
    assert.equal(EDO.rules?.requiresPower, false);
    assert.equal(EDO.rules?.requiresWater, true);
    assert.equal(EDO.rules?.requiresSewage, false);
    assert.equal(EDO.rules?.maxBuildingHeight, 0.7);
    assert.equal(EDO.rules?.pitchedRoofs, true);
    assert.equal(hasRoadMarkings(EDO.rules), false);
    assert.equal(hasTrafficSignals(EDO.rules), false);
    assert.equal(resolveStreetFurniture(EDO.rules).style, 'lantern');
    assert.equal(resolveStreetFurniture(EDO.rules).hideModernProps, true);
    assert.equal(resolveStreetFurniture(EDO.rules).lampModel, 'models/toro-lantern.glb');

    assert.equal(EDO.vehicles?.length, 12);
    for (const v of EDO.vehicles ?? []) {
      assert.equal(v.hasLights, false, `Edo vehicle ${v.id} should have hasLights: false`);
    }
    assert.equal(EDO.boats?.length, 2);
  });

  it('has two playable campaigns, and never asks for the castle tower after the 1657 fire', () => {
    const [capital, fire] = EDO.scenarios!;
    assert.equal(capital.startYear, 1603);
    assert.equal(fire.startYear, 1657);
    const shared = capital.missionIds.filter(id => fire.missionIds.includes(id));
    assert.deepEqual(shared, []);
    const fireMissions = EDO.missions!.filter(m => fire.missionIds.includes(m.id));
    assert.equal(fireMissions.length, fire.missionIds.length);
    assert.ok(fireMissions.every(m => m.scenarioId === fire.id));
    assert.ok(fireMissions.every(m => m.objectives.every(o => o.kind !== 'build' || o.buildingType !== BuildingType.GOV_CITY_HALL)));
    assert.ok(EDO.facts!.every(f => f.sourceUrl?.startsWith('https://')));
  });

  it('generates authentic Edo street names from pack.json without core hardcoding', () => {
    assert.ok(EDO.streetNames?.roots.length);
    const xName = generatedStreetName('x:3:1', 'heritage', 1, EDO.streetNames);
    const zName = generatedStreetName('z:3:1', 'heritage', 1, EDO.streetNames);
    assert.match(xName, /-(dōri|machi|bashi)$/);
    assert.match(zName, /-(chō|zaka|kōji)$/);

    const room = new CityRoom('edo', 'Edo', 'owner', 'Shogun');
    applyCultureToCity(room.state, EDO);
    room.placeBuilding('owner', { x: 8, z: 8 }, BuildingType.ROAD_STREET);
    room.placeBuilding('owner', { x: 9, z: 8 }, BuildingType.ROAD_STREET);
    const streets = collectStreets(room.state.buildings, { theme: 'heritage', seed: 1, names: {}, custom: EDO.streetNames });
    assert.ok(streets.some(s => /-(dōri|machi|bashi)$/.test(s.name)));

    // Modern disabled buildings are blocked in Edo towns
    assert.equal(isBuildingAllowedInEra(BuildingType.ENERGY_NUCLEAR_PLANT, room.state), false);
    const denied = room.placeBuilding('owner', { x: 12, z: 12 }, BuildingType.ENERGY_NUCLEAR_PLANT);
    assert.equal(denied.success, false);
  });

  it('mounts cleanly via DLCManager with canonical ID, toolbar icons, waterworks, and packed .cart.png', async () => {
    const cartPath = path.join(EDO_DIR, 'cityzen-culture-edo-japan.cart.png');
    assert.ok(existsSync(cartPath), 'Packed Edo .cart.png must exist');
    const cartBytes = new Uint8Array(readFileSync(cartPath));
    assert.ok(await readCartFile(cartBytes, 'pack.json', 1_000_000), 'Cart must contain pack.json');
    assert.ok(await readCartFile(cartBytes, 'models/edo-castle.glb', 2_000_000), 'Cart must contain edo-castle.glb');
    assert.ok(await readCartFile(cartBytes, 'icons/castle.webp', 100_000), 'Cart must contain castle.webp');
    assert.ok(await readCartFile(cartBytes, 'icons/fire-tower.webp', 100_000), 'Cart must contain fire-tower.webp');

    const fakeFetch = (async (url: string | URL | Request) => {
      const rel = String(url).replace('/__dlc/edo/', '');
      const filePath = path.join(EDO_DIR, rel);
      if (!existsSync(filePath)) return new Response('not found', { status: 404 });
      return new Response(readFileSync(filePath, 'utf8'), { status: 200 });
    }) as typeof fetch;

    const mgr = new DLCManager({ fetchFn: fakeFetch });
    const files = readdirSync(EDO_DIR, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile())
      .map(entry => path.relative(EDO_DIR, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
    await mgr.mount({
      id: 'edo',
      title: 'Edo Japan',
      base: '/__dlc/edo/',
      files,
    });

    try {
      const mounted = getCulture('edo-japan');
      assert.ok(mounted, 'edo-japan should register under canonical ID');
      assert.equal(mounted.lampModelUrl, '/__dlc/edo/models/toro-lantern.glb');
      setActiveCulture('edo-japan');

      assert.equal(getActiveDLCBuildingModel(BuildingType.GOV_CITY_HALL, 'edo-japan')?.id, 'edo-japan:edo-castle');
      assert.equal(getActiveDLCBuildingModel(BuildingType.WATER_PUMP_STATION, 'edo-japan')?.id, 'edo-japan:waterworks-pump');
      assert.equal(getActiveDLCVehicleSpecs('edo-japan').length, 5);

      const castleIcon = getCultureBuildingIcon(BuildingType.GOV_CITY_HALL, mounted);
      assert.equal(castleIcon, '/__dlc/edo/icons/castle.webp');

      const cats = buildCategories([{ label: 'Roads', types: [BuildingType.ROAD_STREET, BuildingType.ROAD_HIGHWAY] }], mounted);
      assert.equal(cats[0].label, 'Kaidō Roads');
      assert.deepEqual(cats[0].types, [BuildingType.ROAD_STREET]);
      assert.equal(cats[0].icon, '/__dlc/edo/icons/lantern.webp');

      const services = serviceCategories(mounted);
      assert.equal(services.find(s => s.id === 'edo-castle-gov')?.icon, '/__dlc/edo/icons/castle.webp');
      assert.equal(services.find(s => s.id === 'edo-watch')?.icon, '/__dlc/edo/icons/fire-tower.webp');
    } finally {
      await mgr.unmount('edo');
      setActiveCulture('modern');
    }
  });
});
