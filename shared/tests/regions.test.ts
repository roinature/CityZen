import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  CityRoom,
  EARTH_SITES,
  REGION_RADIUS,
  applySiteTerrain,
  createEmptyGrid,
  getSite,
  hasSiteRegion,
  isTileInRegion,
  loadSiteRegion,
  setSiteRegionLoader,
  terrainCell,
  tileKey,
  tileOf,
  tileWorldPosition,
  type Grid,
  type SiteId,
} from '@cityzen/shared';

const TERRAIN_DIR = new URL('../../client/public/terrain/', import.meta.url);
setSiteRegionLoader(async id => new Uint8Array(await readFile(new URL(`${id}.bin`, TERRAIN_DIR))));

const INLAND: SiteId = 'jezreel-valley';
const COAST: SiteId = 'tel-aviv-coast';

const terrainOf = (grid: Grid) => grid.map(column => column.map(cell => cell.terrain ?? 'flat').join('')).join('|');

test('tile keys and positions keep every town of a region on its own neighbour cell', () => {
  const site = getSite(INLAND)!;
  assert.equal(tileKey(INLAND), `${INLAND}@0,0`);
  assert.equal(tileKey(INLAND, { tx: 0, tz: 0 }), tileKey(INLAND));
  assert.notEqual(tileKey(INLAND, { tx: 1, tz: 0 }), tileKey(INLAND, { tx: 0, tz: 1 }));
  assert.deepEqual(tileOf({}), { tx: 0, tz: 0 });
  assert.deepEqual(tileWorldPosition(site, { tx: -1, tz: 2 }), { wx: site.position.wx - 1, wz: site.position.wz + 2 });
  assert.ok(isTileInRegion({ tx: REGION_RADIUS, tz: -REGION_RADIUS }));
  assert.ok(!isTileInRegion({ tx: REGION_RADIUS + 1, tz: 0 }));
  assert.ok(!isTileInRegion({ tx: 0.5, tz: 0 }));

  // The widest region never reaches the next site's cells.
  const reach = new Set<string>();
  for (const s of EARTH_SITES) {
    for (let tx = -REGION_RADIUS; tx <= REGION_RADIUS; tx++) {
      for (let tz = -REGION_RADIUS; tz <= REGION_RADIUS; tz++) {
        const { wx, wz } = tileWorldPosition(s, { tx, tz });
        const cell = `${wx},${wz}`;
        assert.ok(!reach.has(cell), `${s.id} overlaps another region at ${cell}`);
        reach.add(cell);
      }
    }
  }
});

test('tiles beyond home need their region loaded first', () => {
  // A site nothing else in this file loads.
  const site: SiteId = 'kyoto-basin';
  assert.ok(!hasSiteRegion(site));
  assert.throws(() => terrainCell(site, 64, 10), /not loaded/);
  assert.doesNotThrow(() => terrainCell(site, 63, 10));
});

test('loading a region leaves the home tile exactly as before', async () => {
  for (const id of [INLAND, COAST]) {
    const before = createEmptyGrid();
    applySiteTerrain(before, id);
    await loadSiteRegion(id);
    assert.ok(hasSiteRegion(id));
    const after = createEmptyGrid();
    applySiteTerrain(after, id, { tx: 0, tz: 0 });
    assert.equal(terrainOf(after), terrainOf(before), id);
  }
});

test('elevation runs on across tile borders', async () => {
  await loadSiteRegion(INLAND);
  // Compare the step across the home tile's east and south borders with the
  // ordinary step between neighbouring cells just inside it.
  let border = 0;
  let inside = 0;
  for (let i = 0; i < 64; i++) {
    const e = (x: number, z: number) => terrainCell(INLAND, x, z).elevation;
    border += Math.abs(e(64, i) - e(63, i)) + Math.abs(e(i, 64) - e(i, 63));
    inside += Math.abs(e(63, i) - e(62, i)) + Math.abs(e(i, 63) - e(i, 62));
  }
  assert.ok(border <= inside * 2 + 64, `border step ${border} m vs inside ${inside} m`);

  // The far corners of the region are readable; one cell further is not.
  const edge = 64 * REGION_RADIUS;
  assert.doesNotThrow(() => terrainCell(INLAND, -edge, -edge));
  assert.doesNotThrow(() => terrainCell(INLAND, edge + 63, edge + 63));
  assert.throws(() => terrainCell(INLAND, edge + 64, 0), /outside the region/);
});

test('a town on a neighbouring tile gets that tile\'s terrain', async () => {
  await loadSiteRegion(COAST);
  // The coast runs north to south, so the tile to the west is open sea and the one to the east is land.
  const sea = new CityRoom('west', 'West', 'owner', 'Owner', undefined, COAST, { tx: -1, tz: 0 });
  const land = new CityRoom('east', 'East', 'owner', 'Owner', undefined, COAST, { tx: 1, tz: 0 });
  const water = (room: CityRoom) => room.state.grid.flat().filter(cell => cell.terrain === 'water').length;
  assert.deepEqual(sea.state.tile, { tx: -1, tz: 0 });
  assert.ok(water(sea) > water(land), `west ${water(sea)} water cells, east ${water(land)}`);

  // The terrain matches what applySiteTerrain gives that tile, apart from the starter road's grading.
  const expected = createEmptyGrid();
  applySiteTerrain(expected, COAST, { tx: 1, tz: 0 });
  const differing = land.state.grid.flat().filter((cell, i) => cell.terrain !== expected.flat()[i].terrain);
  assert.ok(differing.length <= 30, `${differing.length} cells differ`);

  // The home tile does not store an offset, so saved home towns look as they always have.
  const home = new CityRoom('home', 'Home', 'owner', 'Owner', undefined, COAST, { tx: 0, tz: 0 });
  assert.equal(home.state.tile, undefined);
});
