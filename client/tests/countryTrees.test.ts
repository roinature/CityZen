import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRUE_TERRAIN_SCALE, buildHeightField, loadSiteRegion, setSiteRegionLoader, terrainCell } from '@cityzen/shared';
import { scatterTrees } from '../src/world/countryTrees.ts';
import { REGION_GROUND_LIFT, type GroundTile } from '../src/world/regionGround.ts';

setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`../public/terrain/${id}.bin`, import.meta.url))));
const N = 64;

/** The region's outer ring of tiles as seen from the town at `home`. */
async function ring(site: string, home = { tx: 0, tz: 0 }): Promise<GroundTile[]> {
  await loadSiteRegion(site as never);
  const tiles: GroundTile[] = [];
  for (let tz = -2; tz <= 2; tz++) {
    for (let tx = -2; tx <= 2; tx++) {
      if (Math.max(Math.abs(tx), Math.abs(tz)) < 2) continue;
      tiles.push({ dx: tx - home.tx, dz: tz - home.tz, field: buildHeightField(site, { tx, tz }, { scale: TRUE_TERRAIN_SCALE }), lift: REGION_GROUND_LIFT });
    }
  }
  return tiles;
}

test('woods stand on their ground and grow in hills, not water', async () => {
  const site = 'tel-aviv-coast';
  const tiles = await ring(site);
  const trees = scatterTrees(site, { tx: 0, tz: 0 }, tiles);
  assert.ok(trees.length > 500, `only ${trees.length} trees`);
  for (const tree of trees) {
    const dx = Math.floor(tree.x / N);
    const dz = Math.floor(tree.z / N);
    const tile = tiles.find(t => t.dx === dx && t.dz === dz)!;
    assert.ok(tile, `tree at ${tree.x}, ${tree.z} is off the ring`);
    assert.ok(Math.abs(tree.y - (tile.field.heightAt(tree.x - dx * N, tree.z - dz * N) + REGION_GROUND_LIFT)) < 1e-6);
    assert.equal(terrainCell(site, Math.floor(tree.x), Math.floor(tree.z)).water, false, 'a tree in the sea');
  }
});

test('the same land grows the same woods whichever town is on screen', async () => {
  const site = 'judean-hills';
  const fromHome = scatterTrees(site, { tx: 0, tz: 0 }, await ring(site));
  const fromEast = scatterTrees(site, { tx: 1, tz: 0 }, await ring(site, { tx: 1, tz: 0 }));
  assert.equal(fromEast.length, fromHome.length);
  const key = (x: number, z: number) => `${x.toFixed(4)},${z.toFixed(4)}`;
  const home = new Set(fromHome.map(tree => key(tree.x, tree.z)));
  // Seen from one tile east, every tree is one tile further west.
  for (const tree of fromEast) assert.ok(home.has(key(tree.x + N, tree.z)));
});

test('land kept clear grows no trees, and the rest stay where they were', async () => {
  const site = 'judean-hills';
  const tiles = await ring(site);
  const all = scatterTrees(site, { tx: 0, tz: 0 }, tiles);
  const clear = (x: number, z: number) => z > N && Math.abs(x - 32) < 3;
  const kept = scatterTrees(site, { tx: 0, tz: 0 }, tiles, clear);
  assert.ok(kept.length < all.length);
  assert.ok(kept.every(tree => !clear(tree.x, tree.z)));
  assert.deepEqual(kept, all.filter(tree => !clear(tree.x, tree.z)));
});
