import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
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
const { ERA_ICONS } = await import('../src/ui/EraIcons.ts');
const { getBuildingSvgIcon } = await import('../src/ui/ToolbarIcons.ts');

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
  assert.deepEqual(serviceCategories(null).map(c => [c.id, c.label, c.types]), services.map(c => [c.id, c.label, [...c.types]]));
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
    assert.ok(own.icon && Object.hasOwn(ERA_ICONS, own.icon), `${type} needs a period icon, not "${own.icon}"`);
  }
  const named = [...Object.values(rome.toolbar!.categories!), ...rome.toolbar!.services!].map(g => g!.icon);
  for (const icon of named) assert.ok(icon && Object.hasOwn(ERA_ICONS, icon), `unknown icon "${icon}"`);
});

test('an era that arranges nothing, or names an unknown icon, falls back to the usual', () => {
  const plain = { id: 'x', name: 'X', disabledBuildings: [BuildingType.UTILITY_POWER_LINE],
    buildingOverrides: { [BuildingType.PARK]: { icon: 'constructor' } } } as unknown as CultureConfig;
  assert.equal(getCultureBuildingIcon(BuildingType.PARK, plain), getBuildingSvgIcon(BuildingType.PARK));
  assert.ok(!serviceCategories(plain)[0].types.includes(BuildingType.UTILITY_POWER_LINE));
  assert.equal(serviceCategories(plain).length, services.length);
});
