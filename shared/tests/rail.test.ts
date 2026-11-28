import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  MaslowNeed,
  calculateCityMaslowCapacity,
  canPlaceBuilding,
  createEmptyGrid,
  evaluateRailNetwork,
  getRailStationTrackCells,
  isRailStation,
  isRailTrack,
  isRoadDrivable,
} from '@cityzen/shared';

function createRoom(): CityRoom {
  const room = new CityRoom('rail-test', 'Rail City', 0, 0);
  room.setUnlimitedMoney(true);
  room.state.buildings = [];
  room.state.grid = createEmptyGrid();
  return room;
}

test('rail tracks grade steep terrain, upgrade to electrified, and allow level crossings over roads', () => {
  const room = createRoom();
  // Mark a steep cell
  room.state.grid[10][10].terrain = 'steep';

  // Lay standard track across steep terrain
  const trackRes = room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.RAIL_TRACK, undefined, 'EW');
  assert.equal(trackRes.success, true);
  assert.equal(room.state.grid[10][10].terrain, undefined, 'rail track should grade steep terrain flat');

  // Upgrade standard track in-place to electrified rail
  const elecRes = room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.RAIL_ELECTRIFIED, undefined, 'EW');
  assert.equal(elecRes.success, true);
  assert.equal(
    room.state.buildings.filter(b => b.position.x === 10 && b.position.z === 10).length,
    1,
    'electrified rail should replace standard rail in place',
  );
  assert.equal(room.state.buildings[0].type, BuildingType.RAIL_ELECTRIFIED);

  // Place a street and verify plain rail gives a helpful hint, while RAIL_CROSSING replaces it cleanly
  assert.equal(room.placeBuilding('p1', { x: 12, z: 10 }, BuildingType.ROAD_STREET).success, true);
  const blocked = canPlaceBuilding(
    room.state.grid, { x: 12, z: 10 }, BuildingType.RAIL_TRACK, room.state.resources, true, room.state.buildings,
  );
  assert.equal(blocked.valid, false);
  assert.match(blocked.reason ?? '', /Level Crossing/i);

  const crossingRes = room.placeBuilding('p1', { x: 12, z: 10 }, BuildingType.RAIL_CROSSING, undefined, 'EW');
  assert.equal(crossingRes.success, true);
  assert.equal(isRailTrack(BuildingType.RAIL_CROSSING), true);
  assert.equal(isRoadDrivable(BuildingType.RAIL_CROSSING), true);
});

test('evaluateRailNetwork links stations, detects inter-city edge portals & electrification, and boosts Maslow capacity', () => {
  const room = createRoom();

  // Place a power plant so stations operate at full utility efficiency
  assert.equal(room.placeBuilding('p1', { x: 20, z: 20 }, BuildingType.ENERGY_SOLAR_FARM).success, true);
  assert.equal(room.placeBuilding('p1', { x: 20, z: 15 }, BuildingType.WATER_TOWER).success, true);
  assert.equal(room.placeBuilding('p1', { x: 20, z: 10 }, BuildingType.WATER_SEWAGE_PLANT).success, true);

  // Place two stations on row z = 10: Train Station at (5,10) [3x2 -> track at x=5,6,7 z=10] and Freight Yard at (12,10) [3x2 -> track at x=12,13,14 z=10]
  assert.equal(room.placeBuilding('p1', { x: 5, z: 10 }, BuildingType.TRANS_TRAIN_STATION, undefined, 'EW').success, true);
  assert.equal(room.placeBuilding('p1', { x: 12, z: 10 }, BuildingType.RAIL_FREIGHT_YARD, undefined, 'EW').success, true);

  const station = room.state.buildings.find(b => b.type === BuildingType.TRANS_TRAIN_STATION)!;
  const yard = room.state.buildings.find(b => b.type === BuildingType.RAIL_FREIGHT_YARD)!;
  assert.equal(isRailStation(station.type), true);
  assert.deepEqual(
    getRailStationTrackCells(station).map(c => `${c.x},${c.z}`),
    ['5,10', '6,10', '7,10'],
  );

  // Before laying tracks, stations are disconnected
  const before = evaluateRailNetwork(room.state);
  assert.equal(before.stations.get(station.id)?.connected, false);
  const maslowBefore = calculateCityMaslowCapacity(room.state)[MaslowNeed.LOVE_BELONGING].totalCapacity;

  // Connect station (x=7) to freight yard (x=12) with electrified rail, and extend west from x=4 to map edge x=0
  for (let x = 8; x <= 11; x++) {
    assert.equal(room.placeBuilding('p1', { x, z: 10 }, BuildingType.RAIL_ELECTRIFIED, undefined, 'EW').success, true);
  }
  for (let x = 0; x <= 4; x++) {
    assert.equal(room.placeBuilding('p1', { x, z: 10 }, BuildingType.RAIL_ELECTRIFIED, undefined, 'EW').success, true);
  }

  const after = evaluateRailNetwork(room.state);
  const stInfo = after.stations.get(station.id);
  const yardInfo = after.stations.get(yard.id);
  assert.ok(stInfo && yardInfo);
  assert.equal(stInfo.connected, true);
  assert.equal(stInfo.reachableStations, 1);
  assert.equal(stInfo.hasEdgeConnection, true);
  assert.equal(stInfo.electrified, true);
  assert.equal(yardInfo.reachableStations, 1);
  assert.equal(after.edgePortalCount, 1);

  const maslowAfter = calculateCityMaslowCapacity(room.state)[MaslowNeed.LOVE_BELONGING].totalCapacity;
  assert.ok(maslowAfter > maslowBefore, `expected connected rail station to boost Maslow capacity (${maslowAfter} > ${maslowBefore})`);
});
