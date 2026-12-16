import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType as BT, BUILDING_DEFS, CityRoom, createEmptyGrid, setGridBuilding,
  getEffectiveSize, getReplacedBuildings, canPlaceBuilding, resolveRoundaboutPlacement,
  resolveRoundaboutType, isRoad, isRoundabout, type PlacedBuilding, type RoadOrientation,
} from '@cityzen/shared';

const road = (type: BT, x = 10, z = 11, orientation: RoadOrientation = 'EW'): PlacedBuilding => ({
  id: `${type}-${x}-${z}`, type, position: { x, z }, orientation, placedBy: 'p1', placedAt: 0,
});
const cases = [
  [BT.ROAD_DIRT, BT.ROAD_ROUNDABOUT_DIRT, 3],
  [BT.ROAD_STREET, BT.ROAD_ROUNDABOUT, 3],
  [BT.ROAD_AVENUE, BT.ROAD_ROUNDABOUT_AVENUE, 5],
  [BT.ROAD_HIGHWAY, BT.ROAD_ROUNDABOUT_HIGHWAY, 7],
] as const;
function roomWith(buildings: PlacedBuilding[]) {
  const room = new CityRoom('test', 'Test', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = buildings;
  room.state.resources.money = 100e6;
  for (const b of buildings) setGridBuilding(room.state.grid, b);
  return room;
}

for (const [roadType, roundaboutType, width] of cases) {
  for (const axis of ['EW', 'NS'] as const) {
    test(`${roadType} (${axis}) automatically selects and persists a centered ${width}x${width} roundabout`, () => {
      const roadBuilding = road(roadType, 11, 11, axis);
      const room = roomWith([roadBuilding]);
      const anchor = { x: 10, z: 10 };
      const resolved = resolveRoundaboutPlacement(anchor, room.state.buildings);
      assert.equal(resolved.type, roundaboutType);
      assert.equal(isRoad(resolved.type), true);
      assert.equal(isRoundabout(resolved.type), true);
      assert.equal(resolved.pos.x + width / 2, anchor.x + 1.5);
      assert.equal(resolved.pos.z + width / 2, anchor.z + 1.5);
      assert.equal(canPlaceBuilding(room.state.grid, anchor, BT.ROAD_ROUNDABOUT, room.state.resources, false, room.state.buildings).valid, true);
      assert.deepEqual(getReplacedBuildings(room.state.grid, anchor, BT.ROAD_ROUNDABOUT, room.state.buildings), [roadBuilding]);
      const result = room.placeBuilding('p1', anchor, BT.ROAD_ROUNDABOUT);
      assert.equal(result.success, true);
      assert.equal(room.state.buildings.length, 1);
      const placed = room.state.buildings[0];
      assert.equal(placed.type, roundaboutType);
      assert.deepEqual(placed.position, resolved.pos);
      assert.deepEqual(getEffectiveSize(placed.type), { w: width, d: width });
      assert.equal(room.state.resources.money, 100e6 + Math.floor(BUILDING_DEFS[roadType].cost / 2) - BUILDING_DEFS[roundaboutType].cost);
      for (let dx = 0; dx < width; dx++) for (let dz = 0; dz < width; dz++) {
        assert.equal(room.state.grid[resolved.pos.x + dx][resolved.pos.z + dz].buildingId, placed.id);
      }
      const loaded = new CityRoom('test', 'Test', 'p1', 'Mayor', JSON.parse(JSON.stringify(room.state)));
      assert.equal(loaded.state.buildings[0].type, roundaboutType);
      assert.equal(loaded.demolishBuilding(placed.position).success, true);
      assert.equal(loaded.state.buildings.length, 0);
      assert.equal(loaded.state.grid[resolved.pos.x + width - 1][resolved.pos.z + width - 1].buildingId, null);
    });
  }
}

test('mixed approaches choose the widest road; disconnected roads and parallel roads at a face do not affect selection', () => {
  const pos = { x: 10, z: 10 };
  assert.equal(resolveRoundaboutType(pos, []), BT.ROAD_ROUNDABOUT);
  const dirt = road(BT.ROAD_DIRT, 11, 9);
  delete dirt.orientation;
  assert.equal(resolveRoundaboutType(pos, [dirt]), BT.ROAD_ROUNDABOUT_DIRT);
  const approaches = [road(BT.ROAD_DIRT, 9, 11), road(BT.ROAD_AVENUE, 13, 10), road(BT.ROAD_HIGHWAY, 10, 9, 'NS')];
  assert.equal(resolveRoundaboutType(pos, approaches), BT.ROAD_ROUNDABOUT_HIGHWAY);
  assert.equal(resolveRoundaboutType(pos, [...approaches].reverse()), BT.ROAD_ROUNDABOUT_HIGHWAY);
  assert.equal(resolveRoundaboutType(pos, [road(BT.ROAD_HIGHWAY, 15, 10)]), BT.ROAD_ROUNDABOUT);
  assert.equal(resolveRoundaboutType(pos, [road(BT.ROAD_HIGHWAY, 13, 10, 'NS')]), BT.ROAD_ROUNDABOUT);
});

test('expanded footprint rejects occupied land, rail, map edges, and insufficient funds before replacing roads', () => {
  for (const blocker of [road(BT.PARK, 8, 8), road(BT.RAIL_TRACK, 8, 8)]) {
    const room = roomWith([road(BT.ROAD_HIGHWAY), blocker]);
    const before = JSON.stringify(room.state);
    assert.equal(canPlaceBuilding(room.state.grid, { x: 10, z: 10 }, BT.ROAD_ROUNDABOUT, room.state.resources, false, room.state.buildings).valid, false);
    assert.equal(room.placeBuilding('p1', { x: 10, z: 10 }, BT.ROAD_ROUNDABOUT).success, false);
    assert.equal(JSON.stringify(room.state), before);
  }
  const edge = roomWith([road(BT.ROAD_HIGHWAY, 0, 0)]);
  assert.equal(edge.placeBuilding('p1', { x: 0, z: 0 }, BT.ROAD_ROUNDABOUT).success, false);
  const poor = roomWith([road(BT.ROAD_HIGHWAY)]);
  poor.state.resources.money = 800_000;
  assert.equal(poor.placeBuilding('p1', { x: 10, z: 10 }, BT.ROAD_ROUNDABOUT).success, false);
  assert.equal(poor.state.buildings[0].type, BT.ROAD_HIGHWAY);
});
