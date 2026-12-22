import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType,
  CityRoom,
  ZoneDensity,
  canPlaceBuilding,
  createEmptyGrid,
  upgradesRoad,
} from '@cityzen/shared';

function emptyRoom(): CityRoom {
  const room = new CityRoom('c-upgrade', 'Upgrade City', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 1e9;
  return room;
}

function at(room: CityRoom, x: number, z: number) {
  const id = room.state.grid[x][z].buildingId;
  return id ? room.state.buildings.find(b => b.id === id) : undefined;
}

const cost = (type: BuildingType) => BUILDING_DEFS[type].cost;

test('roads rank dirt < street < avenue < highway, and only build over smaller ones', () => {
  assert.ok(upgradesRoad(BuildingType.ROAD_STREET, BuildingType.ROAD_DIRT));
  assert.ok(upgradesRoad(BuildingType.ROAD_HIGHWAY, BuildingType.ROAD_DIRT));
  assert.ok(upgradesRoad(BuildingType.ROAD_HIGHWAY, BuildingType.ROAD_AVENUE));
  assert.ok(!upgradesRoad(BuildingType.ROAD_STREET, BuildingType.ROAD_STREET));
  assert.ok(!upgradesRoad(BuildingType.ROAD_DIRT, BuildingType.ROAD_STREET));
  assert.ok(!upgradesRoad(BuildingType.ROAD_AVENUE, BuildingType.ROAD_ROUNDABOUT));
});

test('a street replaces a dirt road, charging only the difference', () => {
  const room = emptyRoom();
  room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.ROAD_DIRT, undefined, 'EW');
  const before = room.state.resources.money;

  const result = room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.ROAD_STREET, undefined, 'EW');

  assert.equal(result.success, true, result.error);
  assert.equal(at(room, 10, 10)?.type, BuildingType.ROAD_STREET);
  assert.equal(room.state.buildings.filter(b => b.type === BuildingType.ROAD_DIRT).length, 0);
  assert.equal(before - room.state.resources.money, cost(BuildingType.ROAD_STREET) - cost(BuildingType.ROAD_DIRT));
});

test('a smaller or equal road cannot be built over a bigger one', () => {
  const room = emptyRoom();
  room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.ROAD_STREET, undefined, 'EW');
  const { grid, resources, buildings } = room.state;
  for (const type of [BuildingType.ROAD_DIRT, BuildingType.ROAD_STREET]) {
    const check = canPlaceBuilding(grid, { x: 10, z: 10 }, type, resources, false, buildings, undefined, 'EW');
    assert.deepEqual(check, { valid: false, reason: 'Cell occupied' }, type);
  }
});

test('an avenue over a street widens into the margin, clearing the zone there', () => {
  const room = emptyRoom();
  room.placeBuilding('p1', { x: 10, z: 20 }, BuildingType.ROAD_STREET, undefined, 'EW');
  room.placeBuilding('p1', { x: 10, z: 21 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);

  const result = room.placeBuilding('p1', { x: 10, z: 20 }, BuildingType.ROAD_AVENUE, undefined, 'EW');

  assert.equal(result.success, true, result.error);
  const avenue = at(room, 10, 20);
  assert.equal(avenue?.type, BuildingType.ROAD_AVENUE);
  assert.equal(at(room, 10, 21), avenue);
  assert.ok(!room.state.buildings.some(b => b.type === BuildingType.ROAD_STREET || b.type === BuildingType.ZONE_RESIDENTIAL));
});

test('a highway over an avenue takes the whole avenue and a margin row', () => {
  const room = emptyRoom();
  room.placeBuilding('p1', { x: 10, z: 20 }, BuildingType.ROAD_AVENUE, undefined, 'EW');
  const before = room.state.resources.money;

  const result = room.placeBuilding('p1', { x: 10, z: 19 }, BuildingType.ROAD_HIGHWAY, undefined, 'EW');

  assert.equal(result.success, true, result.error);
  for (const z of [19, 20, 21]) assert.equal(at(room, 10, z)?.type, BuildingType.ROAD_HIGHWAY);
  assert.equal(before - room.state.resources.money, cost(BuildingType.ROAD_HIGHWAY) - cost(BuildingType.ROAD_AVENUE));
});

test('an upgrade that would cut an old road in two is refused, so junctions stay as they are', () => {
  const room = emptyRoom();
  // A north-south avenue: one piece spans x 10..11 at z 20.
  room.placeBuilding('p1', { x: 10, z: 20 }, BuildingType.ROAD_AVENUE, undefined, 'NS');
  const { grid, resources, buildings } = room.state;

  // An east-west highway one cell wide along x covers only half of that piece.
  const check = canPlaceBuilding(grid, { x: 10, z: 19 }, BuildingType.ROAD_HIGHWAY, resources, false, buildings, undefined, 'EW');

  assert.deepEqual(check, { valid: false, reason: 'Cover the whole road to upgrade it' });
});

test('upgrades are still blocked by service buildings in the margin', () => {
  const room = emptyRoom();
  room.placeBuilding('p1', { x: 10, z: 20 }, BuildingType.ROAD_STREET, undefined, 'EW');
  const service = room.placeBuilding('p1', { x: 10, z: 21 }, BuildingType.POLICE_STATION);
  assert.equal(service.success, true, service.error);
  const { grid, resources, buildings } = room.state;

  const check = canPlaceBuilding(grid, { x: 10, z: 20 }, BuildingType.ROAD_AVENUE, resources, false, buildings, undefined, 'EW');

  assert.equal(check.valid, false);
});

test('an upgrade only needs money for the difference', () => {
  const room = emptyRoom();
  room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.ROAD_AVENUE, undefined, 'EW');
  room.state.resources.money = cost(BuildingType.ROAD_HIGHWAY) - cost(BuildingType.ROAD_AVENUE);
  const { grid, resources, buildings } = room.state;

  const check = canPlaceBuilding(grid, { x: 10, z: 9 }, BuildingType.ROAD_HIGHWAY, resources, false, buildings, undefined, 'EW');

  assert.deepEqual(check, { valid: true });
});
