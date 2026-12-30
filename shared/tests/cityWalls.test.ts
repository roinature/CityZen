import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS, BuildingType, CityRoom, INITIAL_RESOURCES, canPlaceBuilding, createEmptyGrid, getBuildingUtilityProfile,
  isBuildingAllowedInCulture, isBuildingAllowedInEra, layoutCityWalls, type PlacedBuilding,
} from '@cityzen/shared';

const T = BuildingType;
const put = (type: BuildingType, x: number, z: number): PlacedBuilding =>
  ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0 });
const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test('walls are only for eras that build them', () => {
  assert.equal(isBuildingAllowedInEra(T.CITY_WALL, null), false);
  assert.equal(isBuildingAllowedInEra(T.CITY_WALL, { eraRules: { cityWalls: 'stone' } }), true);
  assert.equal(isBuildingAllowedInCulture(T.CITY_WALL, null), false);
  assert.equal(isBuildingAllowedInCulture(T.CITY_WALL, { rules: { cityWalls: 'timber' } }), true);
});

test('walls climb slopes but do not stand in water', () => {
  const grid = createEmptyGrid();
  grid[3][3].terrain = 'steep';
  grid[4][3].terrain = 'water';
  assert.equal(canPlaceBuilding(grid, { x: 3, z: 3 }, T.CITY_WALL, INITIAL_RESOURCES, true, []).valid, true);
  assert.equal(canPlaceBuilding(grid, { x: 4, z: 3 }, T.CITY_WALL, INITIAL_RESOURCES, true, []).valid, false);
});

test('a road through a wall gets a gate, one beside it does not', () => {
  const walls = [2, 3, 4, 6, 7].map(x => put(T.CITY_WALL, x, 5));
  const through = [...walls, ...run(3, 7).map(z => put(T.ROAD_STREET, 5, z))];
  const { cells, gates } = layoutCityWalls(through);
  assert.deepEqual(gates, [{ x: 5, z: 5, axis: 'x', span: 1 }]);
  const at = (x: number) => cells.find(c => c.x === x)!;
  assert.deepEqual([at(4).arms.sort(), at(4).tower], [['E', 'W'], true]);
  assert.deepEqual(at(3).tower, false);
  // A road that only fills the gap goes nowhere through the wall.
  assert.deepEqual(layoutCityWalls([...walls, put(T.ROAD_STREET, 5, 5)]).gates, []);
  assert.deepEqual(layoutCityWalls(through.filter(b => b.position.x < 6)).gates, []);
});

test('a stroke of wall is finished at once, and a road laid across it opens a gate', () => {
  const room = new CityRoom('c', 'Town', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.setUnlimitedMoney(true);
  assert.equal(room.placeBuildings('p1', { positions: run(10, 16).map(x => ({ x, z: 12 })), type: T.CITY_WALL }).success, false);
  room.state.eraRules = { cityWalls: 'stone' };
  const { buildings } = room.placeBuildings('p1', { positions: run(10, 16).map(x => ({ x, z: 12 })), type: T.CITY_WALL });
  assert.equal(buildings.length, 7);
  assert.ok(buildings.every(b => !b.construction));
  assert.equal(room.placeBuildings('p1', { positions: run(10, 14).map(z => ({ x: 13, z })), type: T.ROAD_STREET, orientation: 'NS' }).buildings.length, 5);
  assert.equal(room.state.buildings.filter(b => b.type === T.CITY_WALL).length, 6);
  assert.equal(layoutCityWalls(room.state.buildings).gates.length, 1);
});

test('walls use no utilities', () => {
  const use = getBuildingUtilityProfile(put(T.CITY_WALL, 1, 1));
  assert.deepEqual([use.powerDemandMW, use.waterDemandM3, use.sewageOutputM3], [0, 0, 0]);
  assert.ok(BUILDING_DEFS[T.CITY_WALL].cost > 0);
});
