import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, DEFAULT_CULTURE_ID, INFRA_CATEGORIES, INFRA_WATERFRONT_TYPES, ROAD_TYPES, ZONE_TYPES, RAIL_CATALOG_TYPES,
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

const { buildCategories, getCultureBuildingIcon, getCultureLayerIcon, getCultureToolIcon, serviceCategories } = await import('../src/ui/cultureToolbar.ts');
const { LAYER_ICONS, TOOL_ICONS, getBuildingSvgIcon } = await import('../src/ui/ToolbarIcons.ts');
const { MODERN_DENSITY_ICONS, MODERN_FARM_ICONS, MODERN_LAYER_ICONS, MODERN_TOOL_ICONS } = await import('../src/ui/modernToolbarIcons.ts');

const DEFAULTS = [
  { label: 'Roads', types: ROAD_TYPES }, { label: 'Rail', types: RAIL_CATALOG_TYPES }, { label: 'Zones', types: ZONE_TYPES },
  { label: 'Parks', types: [BuildingType.PARK, BuildingType.PARKING, BuildingType.AUTO_GARAGE, BuildingType.GAS_STATION] },
  { label: 'Stunts', types: [BuildingType.STUNT_RAMP, BuildingType.STUNT_LOOP] },
  { label: 'Waterfront', types: INFRA_WATERFRONT_TYPES }, { label: 'Services', types: [] },
];
const services = INFRA_CATEGORIES.filter(c => c.id !== 'waterfront');
const pack = JSON.parse(await readFile(new URL('../../dlc/roman-times/pack.json', import.meta.url), 'utf8'));
const rome: CultureConfig = pack.cultures[0];

test('the modern toolbar keeps its usual groups', () => {
  assert.deepEqual(buildCategories(DEFAULTS, null).map(c => [c.label, c.types]), DEFAULTS.map(c => [c.label, [...c.types]]));
  assert.deepEqual(serviceCategories(null).map(c => [c.id, c.label, c.types]), services.map(c => [c.id, c.label, c.types.filter(t => isBuildingAllowedInCulture(t, null))]));
});

test('the default and active Modern toolbars resolve to bundled miniature icons', async () => {
  const modern: CultureConfig = { id: DEFAULT_CULTURE_ID, name: 'Modern' };
  const categories = buildCategories(DEFAULTS, modern);
  const subgroups = serviceCategories(modern);
  assert.deepEqual(buildCategories(DEFAULTS, null), categories);
  assert.deepEqual(serviceCategories(null), subgroups);

  const buildingIcons = Object.values(BuildingType).map(type => {
    const icon = getCultureBuildingIcon(type, modern);
    assert.ok(icon, type);
    assert.equal(getCultureBuildingIcon(type, null), icon);
    return icon;
  });
  const icons = new Set([
    ...[...categories, ...subgroups].map(group => group.icon),
    ...buildingIcons,
    ...Object.values(MODERN_TOOL_ICONS),
    ...Object.values(MODERN_LAYER_ICONS),
    ...Object.values(MODERN_DENSITY_ICONS),
    ...Object.values(MODERN_FARM_ICONS),
  ]);
  await Promise.all([...icons].map(async icon => {
    assert.match(icon, /^\/toolbar\/modern\/[^/]+\.webp$/);
    const bytes = await readFile(new URL(`../public${icon}`, import.meta.url));
    assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', icon);
  }));
});

test('Rome offers each building it has exactly once, and nothing modern', () => {
  const main = buildCategories(DEFAULTS, rome);
  const offered = [...main, ...serviceCategories(rome)].flatMap(c => c.types);
  const expected = [...DEFAULTS, ...services].flatMap(c => [...c.types]).filter(t => isBuildingAllowedInCulture(t, rome));
  assert.deepEqual([...offered].sort(), [...new Set(expected)].sort());
  for (const id of ['Rail', 'Stunts']) assert.equal(main.find(c => c.id === id)!.types.length, 0);
  assert.ok(!serviceCategories(rome).some(c => c.id === 'energy' || c.id === 'transport'));
  assert.deepEqual(main.find(c => c.id === 'Waterfront')!.types, [BuildingType.WATERFRONT_DOCK, BuildingType.TRANS_HARBOR]);
});

test('everything Rome offers has its own name, description and period icon', () => {
  const groups = [...buildCategories(DEFAULTS, rome).filter(c => c.types.length), ...serviceCategories(rome)];
  for (const type of groups.flatMap(c => c.types)) {
    const own = rome.buildingOverrides?.[type];
    assert.ok(own?.label && own.description, `${type} needs a Roman name and description`);
    assert.match(own.icon ?? '', /^icons\/[^/]+\.webp$/, `${type} needs a Roman WebP icon`);
    assert.equal(getCultureBuildingIcon(type, rome), own.icon);
  }
  const named = [...Object.values(rome.toolbar!.categories!), ...rome.toolbar!.services!].map(g => g!.icon);
  for (const icon of named) assert.match(icon ?? '', /^icons\/[^/]+\.webp$/);
});

test('an era that arranges nothing, or names an unknown icon, falls back to the usual', () => {
  const plain = { id: 'x', name: 'X', disabledBuildings: [BuildingType.UTILITY_POWER_LINE],
    buildingOverrides: { [BuildingType.PARK]: { icon: 'constructor' } } } as unknown as CultureConfig;
  assert.equal(getCultureBuildingIcon(BuildingType.PARK, plain), getBuildingSvgIcon(BuildingType.PARK));
  assert.ok(!serviceCategories(plain)[0].types.includes(BuildingType.UTILITY_POWER_LINE));
  assert.equal(serviceCategories(plain).length, services.length);
});

for (const packId of ['age-of-pyramids', 'ww2-times']) {
  test(`${packId} uses era icons throughout the build toolbar with its original layout`, async () => {
    const raw = await readFile(new URL(`../../dlc/${packId}/pack.json`, import.meta.url), 'utf8');
    const culture: CultureConfig = JSON.parse(raw).cultures[0];
    const original = { ...culture, toolbar: undefined };
    const main = buildCategories(DEFAULTS, culture);
    const subgroups = serviceCategories(culture);
    const layout = (groups: typeof main) => groups.map(({ id, label, types }) => ({ id, label, types }));
    assert.deepEqual(layout(main), layout(buildCategories(DEFAULTS, original)));
    assert.deepEqual(layout(subgroups), layout(serviceCategories(original)));

    const iconPath = /^icons\/[^/]+\.webp$/;
    const visible = [...main.filter(group => group.id === 'Services' || group.types.length), ...subgroups];
    for (const group of visible) {
      assert.match(group.icon, iconPath, group.label);
      for (const type of group.types) {
        assert.match(getCultureBuildingIcon(type, culture) ?? '', iconPath, type);
      }
    }
  });
}

test('getCultureToolIcon resolves custom DLC bulldoze icons and falls back cleanly', () => {
  const modern: CultureConfig = { id: DEFAULT_CULTURE_ID, name: 'Modern' };
  assert.equal(getCultureToolIcon('bulldoze', null), MODERN_TOOL_ICONS.bulldoze);
  assert.equal(getCultureToolIcon('bulldoze', modern), MODERN_TOOL_ICONS.bulldoze);

  const custom: CultureConfig = {
    id: 'test-era',
    name: 'Test Era',
    toolbar: { tools: { bulldoze: 'icons/bulldoze.webp' } },
  };
  assert.equal(getCultureToolIcon('bulldoze', custom), 'icons/bulldoze.webp');
  assert.equal(getCultureToolIcon('pointer', custom), TOOL_ICONS.pointer);
});

test('getCultureLayerIcon resolves modern layer icons and falls back cleanly for DLCs', () => {
  const modern: CultureConfig = { id: DEFAULT_CULTURE_ID, name: 'Modern' };
  for (const layer of ['surface', 'power', 'water', 'sewage', 'services', 'transport'] as const) {
    assert.equal(getCultureLayerIcon(layer, null, LAYER_ICONS[layer]), MODERN_LAYER_ICONS[layer]);
    assert.equal(getCultureLayerIcon(layer, modern, LAYER_ICONS[layer]), MODERN_LAYER_ICONS[layer]);
  }
  const custom: CultureConfig = {
    id: 'test-era',
    name: 'Test Era',
    toolbar: { layerIcons: { water: 'icons/layer-water.webp' } },
  };
  assert.equal(getCultureLayerIcon('water', custom, LAYER_ICONS.water), 'icons/layer-water.webp');
  assert.equal(getCultureLayerIcon('power', custom, LAYER_ICONS.power), LAYER_ICONS.power);
});
