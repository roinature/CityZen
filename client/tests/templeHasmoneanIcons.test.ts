import { registerHooks } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, INFRA_WATERFRONT_TYPES, ROAD_TYPES, ZONE_TYPES, RAIL_CATALOG_TYPES,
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

const { buildCategories, getCultureBuildingIcon, serviceCategories } = await import('../src/ui/cultureToolbar.ts');
const { readCartBundle } = await import('../src/cart/cartFile.ts');

const DEFAULTS = [
  { label: 'Roads', types: ROAD_TYPES }, { label: 'Rail', types: RAIL_CATALOG_TYPES }, { label: 'Zones', types: ZONE_TYPES },
  { label: 'Parks', types: [BuildingType.PARK, BuildingType.PARKING, BuildingType.AUTO_GARAGE, BuildingType.GAS_STATION] },
  { label: 'Stunts', types: [BuildingType.STUNT_RAMP, BuildingType.STUNT_LOOP] },
  { label: 'Waterfront', types: INFRA_WATERFRONT_TYPES }, { label: 'Services', types: [] },
];

for (const id of ['second-temple-days', 'hasmonean-crossroads']) {
  const dir = new URL(`../../dlc/${id}/`, import.meta.url);

  test(`${id} gives every offered toolbar category and building a packed WebP icon`, async () => {
    const raw = await readFile(new URL('pack.json', dir));
    const culture: CultureConfig = JSON.parse(raw.toString()).cultures[0];
    const icons = (await readdir(new URL('icons/', dir))).sort();
    assert.equal(icons.length, 10);
    const cartName = (await readdir(dir)).find(f => f.endsWith('.cart.png'))!;
    const cart: any = await readCartBundle(new Uint8Array(await readFile(new URL(cartName, dir))), 1 << 28);
    assert.deepEqual(JSON.parse(Buffer.from(cart.files['pack.json']).toString()), JSON.parse(raw.toString()));
    for (const name of icons) {
      assert.match(name, /\.webp$/);
      const bytes = await readFile(new URL(`icons/${name}`, dir));
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', name);
      assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', name);
      if (bytes.subarray(12, 16).toString('ascii') === 'VP8 ') {
        assert.equal(bytes.readUInt16LE(26) & 0x3fff, 160, name);
        assert.equal(bytes.readUInt16LE(28) & 0x3fff, 160, name);
      } else {
        assert.fail(`${name} is not a lossy WebP image`);
      }
      assert.deepEqual(Buffer.from(cart.files[`icons/${name}`]), bytes, name);
    }
    assert.deepEqual(Object.keys(cart.files).filter(f => /^icons\/.*\.svg$/.test(f)), []);

    const main = buildCategories(DEFAULTS, culture);
    const services = serviceCategories(culture);
    const visible = [...main.filter(g => g.id === 'Services' || g.types.length), ...services];
    const used = new Set<string>();
    for (const group of visible) {
      assert.ok(icons.includes(group.icon.replace(/^icons\//, '')), `${group.label}: ${group.icon}`);
      for (const type of group.types) {
        const icon = getCultureBuildingIcon(type, culture) ?? '';
        assert.match(icon, /^icons\/[^/]+\.webp$/, type);
        assert.ok(icons.includes(icon.slice('icons/'.length)), `${type}: ${icon}`);
        used.add(icon.slice('icons/'.length));
      }
    }
    assert.deepEqual([...used].sort(), icons, 'every icon is used by a building');
    const offered = [...main, ...services].flatMap(g => g.types);
    const original = { ...culture, toolbar: undefined };
    const expected = [...buildCategories(DEFAULTS, original), ...serviceCategories(original)].flatMap(g => g.types);
    assert.deepEqual([...offered].sort(), [...expected].sort());
    assert.equal(new Set(offered).size, offered.length);
    assert.deepEqual(services.map(g => g.id), culture.toolbar!.services!.map(g => g.id));
  });
}
