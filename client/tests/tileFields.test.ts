import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRUE_TERRAIN_SCALE, buildHeightField, loadSiteRegion, setSiteRegionLoader } from '@cityzen/shared';
import { tileField } from '../src/world/tileFields.ts';

const SITE = 'judean-hills';
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`../public/terrain/${id}.bin`, import.meta.url))));
await loadSiteRegion(SITE);

test('a tile’s ground is built once and shared', () => {
  const tile = { tx: 1, tz: -1 };
  const field = tileField(SITE, tile, TRUE_TERRAIN_SCALE);
  assert.equal(tileField(SITE, { ...tile }, TRUE_TERRAIN_SCALE), field);
  assert.deepEqual(field.cornerY, buildHeightField(SITE, tile, { scale: TRUE_TERRAIN_SCALE }).cornerY);
  // Another height setting is another ground.
  const taller = tileField(SITE, tile, TRUE_TERRAIN_SCALE * 2);
  assert.notEqual(taller, field);
  assert.ok(Math.abs(taller.heightAt(10, 10) - 2 * field.heightAt(10, 10)) < 1e-5);
});

test('the cache keeps the most recently used tiles', () => {
  const first = tileField(SITE, { tx: 0, tz: 0 }, TRUE_TERRAIN_SCALE);
  for (let i = 0; i < 100; i++) tileField(SITE, { tx: i % 5 - 2, tz: 2 }, TRUE_TERRAIN_SCALE * (1 + i));
  assert.notEqual(tileField(SITE, { tx: 0, tz: 0 }, TRUE_TERRAIN_SCALE), first, 'an old tile should have been let go');
  const recent = tileField(SITE, { tx: 2, tz: 2 }, TRUE_TERRAIN_SCALE * 3);
  assert.equal(tileField(SITE, { tx: 2, tz: 2 }, TRUE_TERRAIN_SCALE * 3), recent);
});
