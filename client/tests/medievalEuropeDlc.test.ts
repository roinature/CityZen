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

const PACK_DIR = path.resolve(import.meta.dirname, '../../dlc/medieval-europe');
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

describe('Medieval Europe (1200) DLC Pack', () => {
  it('passes validateCultureConfig with zero errors and all referenced assets on disk', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    assert.equal(Array.isArray(raw.cultures), true);
    assert.equal(raw.cultures.length, 1);

    const culture = raw.cultures[0];
    assert.equal(culture.id, 'medieval-europe');
    assert.equal(culture.eraLabel, 'High Middle Ages');
    assert.equal(culture.startYear, 1200);
    assert.equal(culture.currencySymbol, '£');
    assert.equal(formatCalendarYear(1, culture.startYear), '1200');
    assert.equal(culture.townNames.length, 12);

    const files = await listRelativeFiles(PACK_DIR);
    const errors = validateCultureConfig(culture, VALID_TYPES, files);
    assert.deepEqual(errors, [], `pack.json validation failed: ${errors.join('; ')}`);
  });

  it('ships valid GLB models (63) and custom WebP toolbar icons (33)', async () => {
    const models = (await readdir(path.join(PACK_DIR, 'models'))).filter(f => f.endsWith('.glb'));
    assert.equal(models.length, 63, 'expected 63 Medieval Europe GLB models');
    for (const file of models) {
      const bytes = await readFile(path.join(PACK_DIR, 'models', file));
      assert.ok(bytes.byteLength > 500, `${file} unexpectedly small`);
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${file} missing glTF header`);
    }

    const icons = (await readdir(path.join(PACK_DIR, 'icons'))).filter(f => f.endsWith('.webp'));
    assert.equal(icons.length, 33, 'expected 33 custom Medieval Europe WebP icons');
    for (const file of icons) {
      const bytes = await readFile(path.join(PACK_DIR, 'icons', file));
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', `${file} RIFF signature`);
      assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', `${file} WebP signature`);
    }
  });

  it('enforces High Middle Ages era rules, torch street furniture, and placement restrictions', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    const culture = raw.cultures[0];
    const rules = culture.rules;

    assert.equal(rules.requiresPower, false);
    assert.equal(rules.requiresWater, true);
    assert.equal(rules.requiresSewage, false);
    assert.equal(rules.roadVehicles, true);
    assert.equal(rules.boats, true);
    assert.equal(rules.railTraffic, false);
    assert.equal(rules.airTraffic, false);
    assert.equal(rules.billboards, false);
    assert.equal(rules.maxBuildingHeight, 1);
    assert.equal(rules.pitchedRoofs, true);

    assert.equal(hasRoadMarkings(rules), false);
    assert.equal(hasTrafficSignals(rules), false);
    const sf = resolveStreetFurniture(rules);
    assert.equal(sf.style, 'lantern');
    assert.equal(sf.lampModel, 'models/medieval-torch-lamp.glb');
    assert.equal(sf.hideModernProps, true);

    assert.equal(culture.waterworksModels.tower, 'models/stone-well-tower.glb');
    assert.equal(culture.waterworksModels.pump, 'models/stone-well-tower.glb');

    assert.equal(isBuildingAllowedInEra(BuildingType.GOV_CITY_HALL, culture), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.TOUR_LANDMARK, culture), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.WATER_TOWER, culture), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.WATERFRONT_DOCK, culture), true);
    assert.equal(isBuildingAllowedInEra(BuildingType.ROAD_HIGHWAY, culture), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.RAIL_TRACK, culture), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.ENERGY_COAL_PLANT, culture), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.TRANS_AIRPORT, culture), false);
    assert.equal(isBuildingAllowedInEra(BuildingType.WATER_SEWAGE_PLANT, culture), false);
  });

  it('generates authentic Medieval street names from pack.json streetNames config', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    const custom = raw.cultures[0].streetNames;
    assert.ok(custom && Array.isArray(custom.roots) && custom.roots.length >= 12);

    const xName = generatedStreetName('x:10:0', 'garden', 42, custom);
    const zName = generatedStreetName('z:5:0', 'garden', 42, custom);
    assert.ok(
      custom.xSuffixes.some((s: string) => xName.endsWith(` ${s}`)),
      `expected X street "${xName}" to use medieval xSuffixes`,
    );
    assert.ok(
      custom.zSuffixes.some((s: string) => zName.endsWith(` ${s}`)),
      `expected Z street "${zName}" to use medieval zSuffixes`,
    );
    assert.ok(
      custom.roots.some((r: string) => xName.startsWith(r)),
      `expected X street "${xName}" to start with a medieval root`,
    );
  });

  it('packs cleanly into cityzen-culture-medieval-europe.cart.png with pack.json, GLBs, and WebPs', async () => {
    const cartBytes = await readFile(path.join(PACK_DIR, 'cityzen-culture-medieval-europe.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Medieval Europe cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes));
    assert.equal(packed.cultures[0].id, 'medieval-europe');

    for (const rel of [
      'models/stone-keep-castle.glb',
      'models/royal-hill-castle.glb',
      'models/aldermens-guildhall.glb',
      'models/jettied-townhouse.glb',
      'models/gothic-cathedral.glb',
      'models/guild-market-hall.glb',
      'models/stone-well-tower.glb',
      'models/medieval-cog.glb',
      'models/noble-carriage.glb',
      'models/medieval-torch-lamp.glb',
      'models/field-ballista.glb',
      'models/infantry-spear.glb',
      'models/knightly-longsword.glb',
      'models/medieval-falchion.glb',
      'models/medieval-battle-axe.glb',
      'models/medieval-war-hammer.glb',
      'models/medieval-hex-shield.glb',
      'icons/castle-keep.webp',
      'icons/gothic-cathedral.webp',
      'icons/wooden-cog.webp',
    ]) {
      const asset = await readCartFile(cartBytes, rel, 2 << 20);
      assert.ok(asset && asset.byteLength > 100, `packed cart missing ${rel}`);
    }
  });

  it('configures Blacksmith Armoury with 6 custom 3D medieval melee weapons', async () => {
    const raw = JSON.parse(await readFile(path.join(PACK_DIR, 'pack.json'), 'utf8'));
    const culture = raw.cultures[0];
    assert.equal(culture.shopOverrides.guns.name, 'Blacksmith Armoury');
    const weapons = culture.shopProducts.guns.filter((g: { gun?: string }) => g.gun);
    assert.equal(weapons.length, 6);
    assert.deepEqual(
      weapons.map((w: { model?: string }) => w.model),
      [
        'models/infantry-spear.glb',
        'models/medieval-falchion.glb',
        'models/knightly-longsword.glb',
        'models/medieval-battle-axe.glb',
        'models/medieval-war-hammer.glb',
        'models/medieval-hex-shield.glb',
      ],
    );
  });
});
