import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  BuildingType,
  DEFAULT_TERRAIN_SCALE,
  TILE_CORNERS,
  TRUE_TERRAIN_SCALE,
  buildHeightField,
  buildingFootprint,
  loadSiteRegion,
  setSiteRegionLoader,
  siteDatum,
  terrainCell,
  tileCornerElevations,
  type SiteId,
} from '@cityzen/shared';

const TERRAIN_DIR = new URL('../../client/public/terrain/', import.meta.url);
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`${id}.bin`, TERRAIN_DIR))));

const INLAND: SiteId = 'judean-hills';
const COAST: SiteId = 'tel-aviv-coast';

test('towns draw flat by default, without reading any terrain', () => {
  assert.equal(DEFAULT_TERRAIN_SCALE, 0);
  // A tile whose region is not loaded would throw if its terrain were read.
  const field = buildHeightField('kyoto-basin', { tx: 1, tz: 0 });
  assert.equal(field.heightAt(10, 10), 0);
  assert.equal(field.padY({ x: 3, z: 3, w: 2, d: 2 }), 0);
  assert.ok(field.cornerY.every(y => y === 0));
  assert.equal(buildHeightField(undefined, undefined, { scale: TRUE_TERRAIN_SCALE }).heightAt(5, 5), 0);
});

test('coast sites keep sea level at y = 0; inland sites start at their lowest point', () => {
  assert.equal(siteDatum(COAST), 0);
  const coast = buildHeightField(COAST, undefined, { scale: TRUE_TERRAIN_SCALE });
  let sawSea = false;
  for (let x = 0; x < 64; x++) {
    for (let z = 0; z < 64; z++) {
      if (!terrainCell(COAST, x, z).water) continue;
      sawSea = true;
      // A corner whose four cells are all sea sits exactly at sea level.
      const allSea = [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]].every(([cx, cz]) => cx < 64 && cz < 64 && terrainCell(COAST, cx, cz).water);
      if (allSea) assert.equal(coast.heightAt(x + 1, z + 1), 0);
    }
  }
  assert.ok(sawSea, 'the coast site has sea');

  let lowest = Infinity;
  for (let x = 0; x < 64; x++) for (let z = 0; z < 64; z++) lowest = Math.min(lowest, terrainCell(INLAND, x, z).elevation);
  assert.equal(siteDatum(INLAND), Math.floor(lowest));
  const inland = buildHeightField(INLAND, undefined, { scale: TRUE_TERRAIN_SCALE });
  assert.ok(inland.cornerY.every(y => y >= 0));
  assert.ok(Math.max(...inland.cornerY) > 1, 'the hills rise more than one cell');
});

test('corners average the cells that touch them, and heights interpolate between corners', () => {
  const metres = tileCornerElevations(INLAND);
  const cell = (x: number, z: number) => terrainCell(INLAND, x, z).elevation;
  assert.equal(metres.length, TILE_CORNERS * TILE_CORNERS);
  assert.equal(metres[0], cell(0, 0));
  assert.ok(Math.abs(metres[10 * TILE_CORNERS + 7] - (cell(6, 9) + cell(7, 9) + cell(6, 10) + cell(7, 10)) / 4) < 1e-3);
  // Before the region loads, an edge corner has only the tile's own cells (see the test of neighbouring tiles).
  assert.ok(Math.abs(metres[64 * TILE_CORNERS + 64] - cell(63, 63)) < 1e-3);

  const field = buildHeightField(INLAND, undefined, { scale: TRUE_TERRAIN_SCALE });
  const datum = siteDatum(INLAND);
  const at = (x: number, z: number) => field.cornerY[z * TILE_CORNERS + x];
  assert.ok(Math.abs(at(7, 10) - (metres[10 * TILE_CORNERS + 7] - datum) * TRUE_TERRAIN_SCALE) < 1e-6);
  assert.ok(Math.abs(field.heightAt(7, 10) - at(7, 10)) < 1e-6);
  assert.ok(Math.abs(field.heightAt(7.5, 10) - (at(7, 10) + at(8, 10)) / 2) < 1e-6);
  // The cell's centre lies on its diagonal, from its south-west to its north-east corner.
  assert.ok(Math.abs(field.heightAt(7.5, 10.5) - (at(7, 11) + at(8, 10)) / 2) < 1e-6);
  // Either side of the diagonal is a flat triangle.
  assert.ok(Math.abs(field.heightAt(7.25, 10.25) - (at(7, 10) + 0.25 * (at(8, 10) - at(7, 10)) + 0.25 * (at(7, 11) - at(7, 10)))) < 1e-6);
  assert.ok(Math.abs(field.heightAt(7.75, 10.75) - (at(8, 11) + 0.25 * (at(7, 11) - at(8, 11)) + 0.25 * (at(8, 10) - at(8, 11)))) < 1e-6);
  // Beyond the tile the edge height holds.
  assert.equal(field.heightAt(-5, 10), field.heightAt(0, 10));
  assert.equal(field.heightAt(64, 70), field.heightAt(64, 64));

  // Doubling the scale doubles every height.
  const steep = buildHeightField(INLAND, undefined, { scale: 2 * TRUE_TERRAIN_SCALE });
  assert.ok(Math.abs(steep.heightAt(20.3, 41.7) - 2 * field.heightAt(20.3, 41.7)) < 1e-5);
});

test('a building pad stands on the highest ground under it, never burying a corner', () => {
  const field = buildHeightField(INLAND, undefined, { scale: TRUE_TERRAIN_SCALE });
  const footprint = buildingFootprint({ type: BuildingType.POLICE_STATION, position: { x: 30, z: 12 } });
  assert.ok(footprint.w >= 1 && footprint.d >= 1);
  const { min, max } = field.footprintRange(footprint);
  assert.equal(field.padY(footprint), max);
  assert.ok(min <= max);
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 8; j++) {
      const y = field.heightAt(footprint.x + (footprint.w * i) / 8, footprint.z + (footprint.d * j) / 8);
      assert.ok(y <= max + 1e-6 && y >= min - 1e-6);
    }
  }
});

test('tiles beyond home share the site datum and are the same on every peer', async () => {
  await loadSiteRegion(INLAND);
  const tile = { tx: -1, tz: 2 };
  const a = buildHeightField(INLAND, tile, { scale: TRUE_TERRAIN_SCALE });
  const b = buildHeightField(INLAND, tile, { scale: TRUE_TERRAIN_SCALE });
  assert.deepEqual(a.cornerY, b.cornerY);
  const metres = tileCornerElevations(INLAND, tile);
  assert.ok(Math.abs(a.cornerY[0] - (metres[0] - siteDatum(INLAND)) * TRUE_TERRAIN_SCALE) < 1e-6);
  const cell = (x: number, z: number) => terrainCell(INLAND, x, z).elevation;
  assert.ok(Math.abs(metres[1 * TILE_CORNERS + 1] - (cell(-64, 128) + cell(-63, 128) + cell(-64, 129) + cell(-63, 129)) / 4) < 1e-3);
});

test('once the region has loaded, neighbouring tiles agree along the edges they share', async () => {
  await loadSiteRegion(INLAND);
  const corners = (tx: number, tz: number) => tileCornerElevations(INLAND, { tx, tz });
  const at = (metres: Float32Array, x: number, z: number) => metres[z * TILE_CORNERS + x];
  const home = corners(0, 0), east = corners(1, 0), south = corners(0, 1), southEast = corners(1, 1);
  for (let i = 0; i < TILE_CORNERS; i++) {
    assert.equal(at(home, 64, i), at(east, 0, i));
    assert.equal(at(home, i, 64), at(south, i, 0));
  }
  // Four tiles meet at one corner.
  assert.equal(at(home, 64, 64), at(southEast, 0, 0));
  assert.equal(at(east, 0, 64), at(southEast, 0, 0));

  // An edge corner is the mean of the cells on both sides of it.
  const cell = (x: number, z: number) => terrainCell(INLAND, x, z).elevation;
  assert.ok(Math.abs(at(home, 64, 10) - (cell(63, 9) + cell(64, 9) + cell(63, 10) + cell(64, 10)) / 4) < 1e-3);
  // Towns can grow past the sampled region, where its terrain is mirrored: that edge has cells on both sides too.
  const outermost = corners(2, 0), beyond = corners(3, 0);
  assert.equal(cell(192, 10), cell(190, 10));
  assert.ok(Math.abs(at(outermost, 64, 10) - (cell(191, 9) + cell(192, 9) + cell(191, 10) + cell(192, 10)) / 4) < 1e-3);
  for (let i = 0; i < TILE_CORNERS; i++) assert.equal(at(outermost, 64, i), at(beyond, 0, i));

  // Raised, the ground meets without a step anywhere along the seam.
  const a = buildHeightField(INLAND, undefined, { scale: TRUE_TERRAIN_SCALE });
  const b = buildHeightField(INLAND, { tx: 1, tz: 0 }, { scale: TRUE_TERRAIN_SCALE });
  for (const z of [0, 7.3, 23.5, 40.01, 63.9, 64]) assert.ok(Math.abs(a.heightAt(64, z) - b.heightAt(0, z)) < 1e-6);
});
