import { registerHooks } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, INFRA_CATEGORIES, INFRA_WATERFRONT_TYPES, ROAD_TYPES, ZONE_TYPES, RAIL_CATALOG_TYPES,
  isBuildingAllowedInCulture, type CultureConfig,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { buildCategories, getCultureBuildingIcon, serviceCategories } = await import('../src/ui/cultureToolbar.ts');

const DEFAULTS = [
  { label: 'Roads', types: ROAD_TYPES }, { label: 'Rail', types: RAIL_CATALOG_TYPES }, { label: 'Zones', types: ZONE_TYPES },
  { label: 'Parks', types: [BuildingType.PARK, BuildingType.PARKING, BuildingType.AUTO_GARAGE, BuildingType.GAS_STATION] },
  { label: 'Stunts', types: [BuildingType.STUNT_RAMP, BuildingType.STUNT_LOOP] },
  { label: 'Waterfront', types: INFRA_WATERFRONT_TYPES }, { label: 'Services', types: [] },
];

function webpSize(bytes: Buffer): [number, number] {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  throw new Error('Unknown WebP chunk: ' + chunk);
}

for (const id of ['islamic-golden-age', 'early-israel-1933-1950']) {
  test(id + ' gives every offered toolbar item a painted pack icon', async () => {
    const dir = new URL('../../dlc/' + id + '/', import.meta.url);
    const culture: CultureConfig = JSON.parse(await readFile(new URL('pack.json', dir), 'utf8')).cultures[0];
    const files = await readdir(new URL('icons/', dir));
    assert.equal(files.length, 10);
    const used = new Set<string>();
    const check = async (icon: string | null | undefined, context: string) => {
      assert.ok(icon, context + ' needs a pack icon');
      assert.ok(icon.startsWith('icons/') && icon.endsWith('.webp'), context + ' uses ' + icon);
      assert.ok(files.includes(icon.slice('icons/'.length)), context + ' references missing ' + icon);
      used.add(icon.slice('icons/'.length));
    };

    const main = buildCategories(DEFAULTS, culture);
    const subgroups = serviceCategories(culture);
    for (const group of [...main.filter(g => g.id === 'Services' || g.types.length), ...subgroups]) {
      await check(group.icon, group.id);
      for (const type of group.types) {
        await check(culture.buildingOverrides?.[type]?.icon, type);
        assert.equal(getCultureBuildingIcon(type, culture), culture.buildingOverrides?.[type]?.icon, type);
      }
    }

    const offered = [...main, ...subgroups].flatMap(g => [...g.types]);
    const expected = [...DEFAULTS, ...INFRA_CATEGORIES.filter(c => c.id !== 'waterfront')]
      .flatMap(c => [...c.types]).filter(t => isBuildingAllowedInCulture(t, culture));
    assert.deepEqual([...offered].sort(), [...new Set(expected)].sort());
    assert.deepEqual(subgroups.map(g => g.id), (culture.toolbar?.services ?? []).map(g => g.id));
    for (const model of culture.buildings ?? []) {
      assert.ok(model.buildingType);
      await check(culture.buildingOverrides?.[model.buildingType]?.icon, model.id);
    }
    for (const [type, override] of Object.entries(culture.buildingOverrides ?? {})) {
      await check(override?.icon, type);
    }
    assert.deepEqual([...used].sort(), [...files].sort());
    for (const file of files) {
      assert.ok(file.endsWith('.webp'), file);
      assert.deepEqual(webpSize(await readFile(new URL('icons/' + file, dir))), [160, 160], file);
    }
  });
}
