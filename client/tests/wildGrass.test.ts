import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Grid } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { scatterGrass } = await import('../src/world/WildGrass.ts');

function land(size: number): Grid {
  return Array.from({ length: size }, () => Array.from({ length: size }, () => ({ buildingId: null })));
}
const noRoads = () => false;

test('wild grass grows on open land, thick in places and bare in others', () => {
  const tufts = scatterGrass(land(32), noRoads);
  assert.ok(tufts.length > 32 * 32 * 2, `enough to see: ${tufts.length}`);
  const perCell = new Map<string, number>();
  for (const { x, z, vary } of tufts) {
    assert.ok(x >= 0 && x < 32 && z >= 0 && z < 32 && vary >= 0 && vary < 1);
    const cell = `${Math.floor(x)},${Math.floor(z)}`;
    perCell.set(cell, (perCell.get(cell) ?? 0) + 1);
  }
  assert.ok(perCell.size < 32 * 32, 'some cells are bare');
  assert.ok(Math.max(...perCell.values()) >= 10, 'some cells are thick with it');
  assert.deepEqual(scatterGrass(land(32), noRoads), tufts, 'the same town grows the same grass');
});

test('wild grass keeps off buildings, track, water and steep land', () => {
  const grid = land(24);
  for (let z = 0; z < 24; z++) {
    grid[3][z].buildingId = 'house';
    grid[7][z].railId = 'track';
    grid[11][z].terrain = 'water';
    grid[15][z].terrain = 'steep';
  }
  const tufts = scatterGrass(grid, noRoads);
  assert.ok(tufts.length > 0);
  for (const { x } of tufts) {
    for (const taken of [3, 7, 11, 15]) assert.ok(x < taken - 0.05 || x > taken + 1.05, `clear of column ${taken}: ${x}`);
  }
});

test('wild grass leaves a road its sidewalk, corners included', () => {
  const grid = land(24);
  for (let z = 0; z < 12; z++) grid[10][z].buildingId = 'road';
  const tufts = scatterGrass(grid, (x, z) => grid[x]?.[z]?.buildingId === 'road');
  for (const { x, z } of tufts) {
    const besideRoad = z < 12.3 && x > 10 - 0.3 && x < 11 + 0.3;
    assert.ok(!besideRoad, `off the sidewalk: ${x}, ${z}`);
  }
  assert.ok(tufts.some(({ x, z }) => x > 9 && x < 12 && z > 12.4), 'and grows past the road\'s end');
});

test('a town that is all open land is capped', () => {
  const all = scatterGrass(land(64), noRoads, Infinity);
  assert.ok(all.length > 9000);
  const capped = scatterGrass(land(64), noRoads, 9000);
  assert.equal(capped.length, 9000);
  assert.ok(capped.some(({ x }) => x > 60) && capped.some(({ x }) => x < 4), 'thinned evenly, not cut off');
});
