import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, applySiteTerrain, createEmptyGrid, getRoadGradingCells, rebuildCityGrid, type PlacedBuilding,
} from '../dist/index.js';

const SITE = 'judean-hills';

/** A steep cell of the site's home tile with steep land around it, well inside the plot. */
function steepSpot(): { x: number; z: number } {
  const land = createEmptyGrid();
  applySiteTerrain(land, SITE);
  for (let x = 4; x < 60; x++) {
    for (let z = 4; z < 60; z++) {
      if (land[x][z].terrain === 'steep' && land[x][z + 1].terrain === 'steep') return { x, z };
    }
  }
  throw new Error(`${SITE} has no steep land to build on`);
}

const building = (type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding => ({
  id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...extra,
});

test('a town loaded from storage keeps the ground its roads levelled', () => {
  const spot = steepSpot();
  const road = building(BuildingType.ROAD_STREET, spot.x, spot.z, { orientation: 'NS' });
  const land = createEmptyGrid();
  applySiteTerrain(land, SITE);
  const levelled = getRoadGradingCells(land, road.position, road.type, road.orientation);
  assert.ok(levelled.length > 1, 'the road should level its cell and a shoulder');

  const grid = rebuildCityGrid([road], SITE);
  for (const { x, z } of levelled) assert.equal(grid[x][z].terrain, undefined, `cell ${x}, ${z} is steep again`);
  assert.equal(grid[spot.x][spot.z].buildingId, road.id);
});

test('ground away from roads keeps its slope, and other buildings level nothing', () => {
  const spot = steepSpot();
  const park = building(BuildingType.PARK, spot.x, spot.z);
  const grid = rebuildCityGrid([park], SITE);
  assert.equal(grid[spot.x][spot.z].terrain, 'steep');
  const bare = rebuildCityGrid([], SITE);
  const land = createEmptyGrid();
  applySiteTerrain(land, SITE);
  assert.deepEqual(bare.map(column => column.map(cell => cell.terrain)), land.map(column => column.map(cell => cell.terrain)));
});
