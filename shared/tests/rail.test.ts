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

test('rail tracks grade steep terrain, upgrade to electrified, and form bidirectional road-rail intersections', () => {
  const room = createRoom();
  // Mark a steep cell
  room.state.grid[10][10].terrain = 'steep';

  // Lay standard track across steep terrain
  const trackRes = room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.RAIL_TRACK, undefined, 'EW');
  assert.equal(trackRes.success, true);
  assert.equal(room.state.grid[10][10].terrain, undefined, 'rail track should grade steep terrain flat');
  assert.ok(room.state.grid[10][10].railId, 'rail track should occupy grid cell railId slot');

  // Upgrade standard track in-place to electrified rail
  const elecRes = room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.RAIL_ELECTRIFIED, undefined, 'EW');
  assert.equal(elecRes.success, true);
  assert.equal(
    room.state.buildings.filter(b => b.position.x === 10 && b.position.z === 10).length,
    1,
    'electrified rail should replace standard rail in place',
  );
  assert.equal(room.state.buildings[0].type, BuildingType.RAIL_ELECTRIFIED);

  // Direction 1: Dragging a Street across an existing Rail Track forms a continuous road-rail intersection
  const roadStroke = room.placeBuildings('p1', {
    positions: [{ x: 10, z: 9 }, { x: 10, z: 10 }, { x: 10, z: 11 }],
    type: BuildingType.ROAD_STREET,
    orientation: 'NS',
  });
  assert.equal(roadStroke.success, true);
  assert.equal(roadStroke.buildings.length, 3, 'all 3 street segments should place cleanly across the rail line');
  assert.ok(room.state.grid[10][10].buildingId, 'street occupies buildingId at intersection');
  assert.ok(room.state.grid[10][10].railId, 'electrified rail remains intact in railId at intersection');

  // Direction 2: Dragging a Rail Track across an existing multi-lane Avenue (2x1 NS) forms a 2-lane crossing
  assert.equal(room.placeBuilding('p1', { x: 14, z: 10 }, BuildingType.ROAD_AVENUE, undefined, 'NS').success, true);
  const railStroke = room.placeBuildings('p1', {
    positions: [{ x: 13, z: 10 }, { x: 14, z: 10 }, { x: 15, z: 10 }, { x: 16, z: 10 }],
    type: BuildingType.RAIL_TRACK,
    orientation: 'EW',
  });
  assert.equal(railStroke.success, true);
  assert.equal(railStroke.buildings.length, 4, 'rail drag should cross both lanes of the Avenue without breaking');
  assert.equal(
    room.state.buildings.filter(b => b.type === BuildingType.ROAD_AVENUE).length,
    1,
    'underlying Avenue building remains completely intact',
  );

  // Upgrading a crossing track in-place to Electrified Rail preserves the Avenue
  assert.equal(room.placeBuilding('p1', { x: 14, z: 10 }, BuildingType.RAIL_ELECTRIFIED, undefined, 'EW').success, true);
  assert.ok(room.state.grid[14][10].buildingId, 'Avenue still occupies buildingId after rail electrification');

  // Explicit Level Crossing tool also works over existing roads
  assert.equal(room.placeBuilding('p1', { x: 18, z: 10 }, BuildingType.ROAD_HIGHWAY, undefined, 'NS').success, true);
  assert.equal(room.placeBuilding('p1', { x: 18, z: 10 }, BuildingType.RAIL_CROSSING, undefined, 'EW').success, true);
  assert.equal(isRailTrack(BuildingType.RAIL_CROSSING), true);
  assert.equal(isRoadDrivable(BuildingType.RAIL_CROSSING), true);

  // Zones and roundabouts cannot be placed over railroad tracks
  assert.equal(
    canPlaceBuilding(room.state.grid, { x: 13, z: 10 }, BuildingType.ZONE_RESIDENTIAL, room.state.resources, true, room.state.buildings).valid,
    false,
  );
  const roundBlocked = canPlaceBuilding(
    room.state.grid, { x: 9, z: 9 }, BuildingType.ROAD_ROUNDABOUT, room.state.resources, true, room.state.buildings,
  );
  assert.equal(roundBlocked.valid, false);
  assert.match(roundBlocked.reason ?? '', /railroad/i);

  // Rail network report counts all road-rail intersections
  const report = evaluateRailNetwork(room.state);
  assert.equal(report.crossingCount, 4, 'should count 1 street crossing + 2 avenue lane crossings + 1 highway crossing');

  // Bulldozing an intersection removes the rail crossing first while preserving the road, then removes the road
  assert.equal(room.demolishBuilding({ x: 10, z: 10 }, 'surface').success, true);
  assert.equal(room.state.grid[10][10].railId, null, 'first bulldoze removes rail crossing');
  assert.ok(room.state.grid[10][10].buildingId, 'road remains intact after removing rail crossing');
  assert.equal(room.demolishBuilding({ x: 10, z: 10 }, 'surface').success, true);
  assert.equal(room.state.grid[10][10].buildingId, null, 'second bulldoze removes the road');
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
