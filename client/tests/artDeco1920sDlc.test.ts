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

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/art-deco-1920s');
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

describe('1920s Art Deco Metropolis (1925) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all referenced GLBs, WebPs, and billboard PNGs on disk', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'art-deco-1920s');
    assert.equal(culture.eraLabel, 'Roaring Twenties');
    assert.equal(culture.startYear, 1925);
    assert.equal(culture.currencySymbol, '$');
    assert.equal(formatCalendarYear(1, culture.startYear), '1925');
    assert.equal(culture.townNames.length, 12);

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `unexpected validation errors: ${errors.join('; ')}`);

    const glbs = files.filter(f => f.startsWith('models/') && f.endsWith('.glb'));
    const icons = files.filter(f => f.startsWith('icons/') && f.endsWith('.webp'));
    const billboards = files.filter(f => f.startsWith('billboards/') && f.endsWith('.png'));
    assert.equal(glbs.length, 61, 'expected 61 Art Deco GLB models');
    assert.equal(icons.length, 10, 'expected 10 custom Art Deco WebP icons');
    assert.equal(billboards.length, 7, 'expected 7 vintage 1920s billboard PNGs');

    // Verify every billboard ad has a valid PNG header
    assert.equal(culture.exclusiveBillboardAds, true);
    assert.equal(culture.billboardAds.length, 7);
    for (const ad of culture.billboardAds) {
      const bytes = await readFile(path.join(PACK_DIR, ad.file));
      assert.ok(bytes.byteLength > 1000, `billboard ${ad.file} looks unexpectedly small`);
      assert.equal(bytes[0], 0x89);
      assert.equal(bytes[1], 0x50);
      assert.equal(bytes[2], 0x4e);
      assert.equal(bytes[3], 0x47);
    }
  });

  it('configures 1920s metropolis era rules, street furniture, and placement enforcement', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    const culture = raw.cultures[0];

    assert.equal(culture.rules.requiresPower, true);
    assert.equal(culture.rules.requiresWater, true);
    assert.equal(culture.rules.requiresSewage, true);
    assert.equal(culture.rules.roadVehicles, true);
    assert.equal(culture.rules.boats, true);
    assert.equal(culture.rules.railTraffic, true);
    assert.equal(culture.rules.airTraffic, true);
    assert.equal(culture.rules.billboards, true);
    assert.equal(culture.rules.maxBuildingHeight, 12);
    assert.equal(culture.rules.pitchedRoofs, false);
    assert.equal(hasRoadMarkings(culture.rules), true);
    assert.equal(hasTrafficSignals(culture.rules), true);

    const sf = resolveStreetFurniture(culture.rules);
    assert.equal(sf.style, 'lantern');
    assert.equal(sf.lampModel, 'models/deco-globe-lamp.glb');
    assert.equal(sf.hideModernProps, false);

    assert.equal(culture.waterworksModels.tower, 'models/deco-water-tower.glb');
    assert.equal(culture.waterworksModels.pump, 'models/deco-water-tower.glb');

    const townStub = {
      cultureId: culture.id,
      eraRules: culture.rules,
      disabledBuildings: culture.disabledBuildings,
    };
    assert.equal(isBuildingAllowedInEra(BuildingType.ENERGY_COAL_PLANT, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.GOV_CITY_HALL, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.TOUR_LANDMARK, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.ART_THEATER, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.TRANS_TAXI_STATION, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.TRANS_BUS_DEPOT, townStub), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.WATER_TOWER, townStub), true);

    assert.equal(isBuildingAllowedInEra(BuildingType.ENERGY_NUCLEAR_PLANT, townStub), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.ENERGY_SOLAR_FARM, townStub), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.ENERGY_WIND_TURBINE, townStub), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.FIRE_HELICOPTER, townStub), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.STUNT_RAMP, townStub), false);
  });

  it('equips all 7 motorized 1920s vehicles with hasLights: true and covers period service roles', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    const vehicles = raw.cultures[0].vehicles;
    assert.equal(vehicles.length, 10);
    for (const v of vehicles) {
      assert.equal(v.hasLights, true, `expected motorized vehicle "${v.id}" to have hasLights: true`);
      assert.ok(v.lengthMeters > 3 && v.lengthMeters < 10, `unexpected lengthMeters for "${v.id}"`);
    }
    const roles = new Set(vehicles.map((v: { serviceRole?: string }) => v.serviceRole).filter(Boolean));
    assert.equal(roles.has('taxi'), true);
    assert.equal(roles.has('bus'), true);
    assert.equal(roles.has('police'), true);
    assert.equal(roles.has('fire'), true);
  });

  it('generates authentic 1920s metropolis street names from pack.json streetNames config', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    const custom = raw.cultures[0].streetNames;
    assert.ok(custom && Array.isArray(custom.roots) && custom.roots.length >= 15);

    const xName = generatedStreetName('x:12:0', 'garden', 1925, custom);
    const zName = generatedStreetName('z:7:0', 'garden', 1925, custom);
    assert.ok(
      custom.xSuffixes.some((s: string) => xName.endsWith(` ${s}`)),
      `expected X street "${xName}" to use 1920s xSuffixes`,
    );
    assert.ok(
      custom.zSuffixes.some((s: string) => zName.endsWith(` ${s}`)),
      `expected Z street "${zName}" to use 1920s zSuffixes`,
    );
    assert.ok(
      custom.roots.some((r: string) => xName.startsWith(r)),
      `expected X street "${xName}" to start with a 1920s root`,
    );
  });

  it('packs cleanly into cityzen-culture-art-deco-1920s.cart.png with pack.json, GLBs, WebPs, and billboards', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-art-deco-1920s.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Art Deco cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'art-deco-1920s');

    for (const rel of [
      'models/chrysler-spire.glb',
      'models/jazz-palace.glb',
      'models/deco-city-hall.glb',
      'models/stepped-deco-tower.glb',
      'models/deco-water-tower.glb',
      'models/deco-fountain-plaza.glb',
      'models/touring-sedan.glb',
      'models/gatsby-roadster.glb',
      'models/checker-cab.glb',
      'models/brass-fire-engine.glb',
      'models/ocean-liner.glb',
      'models/mahogany-runabout.glb',
      'models/deco-globe-lamp.glb',
      'icons/deco-spire.webp',
      'icons/jazz-marquee.webp',
      'icons/ocean-liner.webp',
      'billboards/jazz-palace.png',
      'billboards/atlantic-liner.png',
      'billboards/sterling-motors.png',
    ]) {
      const asset = await readCartFile(cartBytes, rel, 2 << 20);
      assert.ok(asset && asset.byteLength > 100, `packed cart missing ${rel}`);
    }
  });
});
