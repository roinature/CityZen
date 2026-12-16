import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType as BT, CityRoom, createEmptyGrid, type Position } from '../dist/index.js';

function emptyRoom() {
  const room = new CityRoom('a', 'A', 0, 0);
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 1e11;
  return room;
}
const row = (x: number, z: number, length: number): Position[] => Array.from({ length }, (_, i) => ({ x: x + i, z }));
const count = (room: CityRoom, type: BT) => room.state.buildings.filter(b => b.type === type).length;

for (const type of [BT.ROAD_DIRT, BT.ROAD_STREET, BT.ROAD_AVENUE, BT.ROAD_HIGHWAY, BT.RAIL_TRACK, BT.RAIL_ELECTRIFIED]) {
  test(`a ${type} stroke runs straight over parks`, () => {
    const room = emptyRoom();
    assert.ok(room.placeBuilding('me', { x: 12, z: 20 }, BT.PARK).success);
    assert.ok(room.placeBuilding('me', { x: 14, z: 20 }, BT.ART_SCULPTURE_PARK).success);
    const stroke = room.placeBuildings('me', { positions: row(10, 20, 8), type, orientation: 'EW' });
    assert.equal(stroke.error, undefined);
    assert.equal(stroke.buildings.length, 8);
    assert.equal(count(room, BT.PARK), 0);
    assert.equal(count(room, BT.ART_SCULPTURE_PARK), 0);
    const ids = new Set(room.state.buildings.map(b => b.id));
    for (const cell of room.state.grid.flat()) {
      for (const id of [cell.buildingId, cell.railId]) assert.ok(!id || ids.has(id), 'no cell still points at a removed park');
    }
  });
}

test('roads and rails still stop at other buildings', () => {
  for (const type of [BT.ROAD_STREET, BT.RAIL_TRACK]) {
    const room = emptyRoom();
    assert.ok(room.placeBuilding('me', { x: 12, z: 20 }, BT.PARKING).success);
    assert.equal(room.placeBuilding('me', { x: 12, z: 20 }, type, undefined, 'EW').success, false);
    assert.equal(count(room, BT.PARKING), 1);
  }
});
