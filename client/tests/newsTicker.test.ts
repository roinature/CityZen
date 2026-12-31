import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorldCityEntry } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { queueNews } = await import('../src/ui/NewsTicker.ts');
const { townsOnMap } = await import('../src/world/townsOnMap.ts');

const world = { cities: [
  { cityId: 'here', siteId: 'A' }, { cityId: 'beside', siteId: 'A' }, { cityId: 'abroad', siteId: 'B' }, { cityId: 'nowhere' },
] as WorldCityEntry[] };
const ids = (city: { id: string; siteId?: string } | null) => townsOnMap(city, world).map(town => town.cityId);

test('only towns on the same site are on the map', () => {
  assert.deepEqual(ids({ id: 'here', siteId: 'A' }), ['here', 'beside']);
  assert.deepEqual(ids({ id: 'nowhere' }), ['nowhere'], 'a town without a site is alone on its map');
  assert.deepEqual(ids(null), []);
  assert.deepEqual(townsOnMap({ id: 'here', siteId: 'A' }, null), []);
});

test('news of more work in a town joins what is waiting', () => {
  let waiting = queueNews([], { key: 'a', place: 'Alba', cost: 100 });
  waiting = queueNews(waiting, { key: 'b', place: 'Brook', cost: 5 });
  waiting = queueNews(waiting, { key: 'a', place: 'New Alba', cost: 50 });
  assert.deepEqual(waiting, [{ key: 'a', place: 'New Alba', cost: 150 }, { key: 'b', place: 'Brook', cost: 5 }]);
});
