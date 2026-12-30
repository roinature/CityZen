import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { TRUE_TERRAIN_SCALE, buildHeightField, createEmptyGrid, loadSiteRegion, setSiteRegionLoader, terrainCell } from '@cityzen/shared';
import { REGION_GROUND_LIFT, type GroundTile } from '../src/world/regionGround.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { scatterTrees, unbuilt } = await import('../src/world/countryTrees.ts');
const { LAND_MAP_SIZE, landPixels } = await import('../src/world/LandMap.ts');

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

test('trees make way for what is built, by a crown\'s width', () => {
  const grid = createEmptyGrid(N);
  assert.ok(unbuilt(grid, 10.5, 10.5));
  grid[10][10].buildingId = 'home';
  assert.equal(unbuilt(grid, 10.5, 10.5), false);
  assert.equal(unbuilt(grid, 11.2, 10.5), false, 'its crown would reach into the wall');
  assert.ok(unbuilt(grid, 11.6, 10.5));
  grid[20][20].waterPipeId = 'pipe';
  assert.ok(unbuilt(grid, 20.5, 20.5), 'pipes run under the trees');
});

test('the ground is painted as sea only where there is sea, with no blue on the land', async () => {
  const site = 'tel-aviv-coast';
  await loadSiteRegion(site);
  const pixels = landPixels(site);
  const perCell = LAND_MAP_SIZE / N;
  let sea = 0, land = 0;
  for (let z = 1; z < N - 1; z++) {
    for (let x = 1; x < N - 1; x++) {
      const around = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dz => terrainCell(site, x + dx, z + dz).water));
      if (around.some(water => water !== around[0])) continue; // The shore itself may go either way.
      const at = ((z * perCell + 2) * LAND_MAP_SIZE + x * perCell + 2) * 4;
      const blue = pixels[at + 2] > pixels[at + 1];
      assert.equal(blue, around[0], `cell ${x}, ${z}`);
      if (blue) sea++;
      else land++;
    }
  }
  assert.ok(sea > 100 && land > 1000, `${sea} of sea, ${land} of land`);
});
