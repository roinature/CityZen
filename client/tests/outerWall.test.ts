import { registerHooks } from 'node:module';
import test from 'node:test';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CELL_SIZE, DEFAULT_GRID_SIZE, TRUE_TERRAIN_SCALE, buildHeightField, loadSiteRegion, setSiteRegionLoader,
} from '@cityzen/shared';
import {
  REGION_GROUND_LIFT, entranceProfile, extendField, lowestPoint, outerWallGeometry, regionApron, type GroundTile,
} from '../src/world/regionGround.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const SITE = 'judean-hills';
const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`../public/terrain/${id}.bin`, import.meta.url))));
await loadSiteRegion(SITE);

/** The town on screen at the home tile and the eight raised tiles around it, as Terrain builds them. */
function region(): GroundTile[] {
  const tiles: GroundTile[] = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const field = buildHeightField(SITE, { tx: dx, tz: dz }, { scale: TRUE_TERRAIN_SCALE });
      tiles.push({ dx, dz, field, lift: dx || dz ? REGION_GROUND_LIFT : 0 });
    }
  }
  return tiles;
}

/** The wall's top edge as [x, y, z] points: every other vertex. */
function wallTop(tiles: GroundTile[], bottom: number) {
  const position = outerWallGeometry(tiles, bottom).getAttribute('position');
  const top: [number, number, number][] = [];
  for (let i = 0; i < position.count; i += 2) {
    top.push([position.getX(i), position.getY(i), position.getZ(i)]);
    assert.equal(position.getY(i + 1), bottom);
  }
  return top;
}

test('the wall runs around the outside of the raised tiles, not between them', () => {
  const top = wallTop(region(), -5);
  // Twelve outer tile edges, one wall vertex per cell corner along each.
  assert.equal(top.length, 12 * (DEFAULT_GRID_SIZE + 1));
  for (const [x, , z] of top) {
    const onOutline = x === -SIZE || x === 2 * SIZE || z === -SIZE || z === 2 * SIZE;
    assert.ok(onOutline, `wall at ${x}, ${z} is inside the 3×3`);
  }
});

test('the wall rises to the ground of the tile it closes', () => {
  const tiles = region();
  const east = tiles.find(tile => tile.dx === 1 && tile.dz === 0)!;
  const top = wallTop(tiles, -5).filter(([x, , z]) => x === 2 * SIZE && z > 0 && z < SIZE);
  assert.equal(top.length, DEFAULT_GRID_SIZE - 1);
  for (const [, y, z] of top) assert.ok(Math.abs(y - (east.field.heightAt(SIZE, z) + REGION_GROUND_LIFT)) < 1e-5);
});

test('with only the town raised, the wall closes the plot on all four sides', () => {
  const home = region().filter(tile => !tile.dx && !tile.dz);
  const top = wallTop(home, -0.25);
  assert.equal(top.length, 4 * (DEFAULT_GRID_SIZE + 1));
  assert.ok(top.every(([x, , z]) => x === 0 || x === SIZE || z === 0 || z === SIZE));
});

test('the countryside can go beneath the lowest raised ground', () => {
  const tiles = region();
  const lowest = lowestPoint(tiles);
  // The Judean Hills fall away below the town: the countryside must drop to stay hidden.
  assert.ok(lowest < -0.3, `lowest point ${lowest}`);
  for (const tile of tiles) {
    for (let i = 0; i <= DEFAULT_GRID_SIZE; i += 8) {
      assert.ok(tile.field.heightAt(i, DEFAULT_GRID_SIZE - i) + tile.lift >= lowest);
    }
  }
});

test('the entrance road lies on the southern tile, then ramps down to the countryside', () => {
  const tiles = region();
  const south = tiles.find(tile => tile.dx === 0 && tile.dz === 1)!;
  const home = tiles.find(tile => !tile.dx && !tile.dz)!;
  const x = 31;
  const base = -2;
  const road = entranceProfile(tiles, x + 0.5, base, 4 * SIZE);
  // It meets the town at the plot edge, and follows the southern tile's hills.
  assert.ok(Math.abs(road(x, SIZE) - home.field.heightAt(x, SIZE)) < 1e-5);
  let rise = 0;
  for (let z = SIZE; z <= 2 * SIZE; z += 0.5) {
    assert.ok(Math.abs(road(x, z) - south.field.heightAt(x, z - SIZE)) < 1e-5, `road off the ground at z ${z}`);
    rise = Math.max(rise, Math.abs(road(x, z) - road(x, SIZE)));
  }
  assert.ok(rise > 0.5, 'the southern tile is too flat to tell');
  // Beyond the raised ground it ramps down, without steps, to the countryside.
  let previous = road(x, 2 * SIZE);
  for (let z = 2 * SIZE + 1; z <= 4 * SIZE; z++) {
    assert.ok(Math.abs(road(x, z) - previous) <= 0.2, `step at z ${z}`);
    previous = road(x, z);
  }
  assert.equal(road(x, 4 * SIZE), base);
});

test('without a raised southern tile the road ramps from the town’s edge', () => {
  const home = region().filter(tile => !tile.dx && !tile.dz);
  const road = entranceProfile(home, 31.5, 0, 4 * SIZE);
  assert.ok(Math.abs(road(31, SIZE) - home[0].field.heightAt(31, SIZE)) < 1e-5);
  assert.equal(road(31, 4 * SIZE), 0);
});

/** The whole region, five tiles across, around the town at the home tile. */
function wholeRegion(): GroundTile[] {
  const tiles: GroundTile[] = [];
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const field = buildHeightField(SITE, { tx: dx, tz: dz }, { scale: TRUE_TERRAIN_SCALE });
      tiles.push({ dx, dz, field, lift: dx || dz ? REGION_GROUND_LIFT : 0 });
    }
  }
  return tiles;
}

test('the ground beyond the region starts on its edge and settles to the horizon', () => {
  const tiles = wholeRegion();
  const apron = regionApron(tiles);
  const geometry = apron.geometry();
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const east = tiles.find(tile => tile.dx === 2 && tile.dz === 0)!;
  let onEdge = 0;
  let far = 0;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    assert.ok(normal.getY(i) > 0, `ground faces down at ${x}, ${z}`);
    if (x === 3 * SIZE && z > 0 && z < SIZE) {
      assert.ok(Math.abs(y - (east.field.heightAt(SIZE, z) + REGION_GROUND_LIFT)) < 1e-5, `gap at the edge, z ${z}`);
      onEdge++;
    }
    if (Math.max(Math.abs(x - SIZE / 2), Math.abs(z - SIZE / 2)) > 2.5 * SIZE + 320) {
      assert.ok(Math.abs(y - apron.horizon) < 1e-5);
      far++;
    }
    // Every vertex is where heightAt says it is.
    if (x > 3 * SIZE && z > -2 * SIZE && z < 3 * SIZE) assert.ok(Math.abs(y - apron.heightAt(x, z)) < 1e-4, `heightAt off at ${x}, ${z}`);
  }
  assert.ok(onEdge > 0 && far > 0);
  const edge = tiles.flatMap(tile => [tile.field.heightAt(0, 0)]);
  assert.ok(apron.horizon > Math.min(...edge) - 5 && apron.horizon < Math.max(...edge) + 5);
});

test('the entrance road runs on, without a step, onto the ground beyond the region', () => {
  const tiles = wholeRegion();
  const apron = regionApron(tiles);
  const road = entranceProfile(tiles, 31.5, apron.horizon, 4 * SIZE, (x, z) => apron.heightAt(x, z) - REGION_GROUND_LIFT);
  const twoSouth = tiles.find(tile => tile.dx === 0 && tile.dz === 2)!;
  assert.ok(Math.abs(road(31, 2.5 * SIZE) - twoSouth.field.heightAt(31, SIZE / 2)) < 1e-5);
  // It leaves the region (z = 3 tiles) without a step, and runs on smoothly.
  assert.ok(Math.abs(road(31, 3 * SIZE - 1e-3) - road(31, 3 * SIZE + 1e-3)) < 0.01);
  let previous = road(31, 3 * SIZE);
  for (let z = 3 * SIZE + 1; z <= 4 * SIZE; z++) {
    assert.ok(Math.abs(road(31, z) - previous) < 0.25, `step at z ${z}`);
    previous = road(31, z);
  }
});

test('the town’s ground reaches over the land around it', () => {
  const tiles = wholeRegion();
  const apron = regionApron(tiles);
  const home = tiles.find(tile => !tile.dx && !tile.dz)!.field;
  const ground = extendField(home, tiles, apron);
  const at = (dx: number, dz: number) => tiles.find(tile => tile.dx === dx && tile.dz === dz)!.field;
  assert.equal(ground.heightAt(10, 20), home.heightAt(10, 20));
  assert.equal(ground.heightAt(SIZE + 10, -20), at(1, -1).heightAt(10, SIZE - 20));
  assert.equal(ground.heightAt(-2 * SIZE + 5, 2 * SIZE + 7), at(-2, 2).heightAt(5, 7));
  assert.ok(Math.abs(ground.heightAt(3 * SIZE + 40, 30) - (apron.heightAt(3 * SIZE + 40, 30) - REGION_GROUND_LIFT)) < 1e-9);
  // No step where the plot meets the tile next door, nor where the region ends.
  for (const z of [5.5, 30.25, 60]) {
    assert.ok(Math.abs(ground.heightAt(SIZE - 1e-6, z) - ground.heightAt(SIZE + 1e-6, z)) < 1e-3);
    assert.ok(Math.abs(ground.heightAt(3 * SIZE - 1e-6, z) - ground.heightAt(3 * SIZE + 1e-6, z)) < 1e-3);
  }
  // Its range spans every tile, beyond the plot's own.
  const plotMax = Math.max(...home.cornerY);
  assert.ok(ground.range!.max >= plotMax && ground.range!.min <= Math.min(...home.cornerY));
  assert.ok(ground.range!.max > plotMax || ground.range!.min < Math.min(...home.cornerY));
});

test('a tap on the land next door lands on its hills', async () => {
  const { intersectGround } = await import('../src/input/Raycaster.ts');
  const tiles = wholeRegion();
  const ground = extendField(tiles.find(tile => !tile.dx && !tile.dz)!.field, tiles, regionApron(tiles));
  // From high over the town, looking out at a point two tiles east.
  const target = new THREE.Vector3(2 * SIZE + 20, 0, 40);
  target.y = ground.heightAt(target.x, target.z);
  const origin = new THREE.Vector3(SIZE / 2, 60, SIZE / 2);
  const ray = new THREE.Ray(origin, target.clone().sub(origin).normalize());
  const hit = intersectGround(ray, ground, new THREE.Vector3())!;
  assert.ok(hit, 'missed the ground');
  assert.ok(Math.abs(hit.y - ground.heightAt(hit.x, hit.z)) < 1e-3);
  assert.ok(hit.x > SIZE, `stopped at x ${hit.x}, on the plot`);
});
