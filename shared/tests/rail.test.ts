import { finishConstruction } from './finishConstruction.ts';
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
  evaluateCityUtilities,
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
  finishConstruction(room.state);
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
  // Stations are built over track: lay their platform rows first
  for (const x of [5, 6, 7, 12, 13, 14]) {
    assert.equal(room.placeBuilding('p1', { x, z: 10 }, BuildingType.RAIL_TRACK, undefined, 'EW').success, true);
  }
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
  finishConstruction(room.state);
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

  finishConstruction(room.state);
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

test('electrified rail carries electricity along the line to power distant stations without power lines', () => {
  const room = createRoom();

  // Place a power plant near the west station, and a distant east station 20 tiles away with NO power lines
  assert.equal(room.placeBuilding('p1', { x: 2, z: 12 }, BuildingType.ENERGY_SOLAR_FARM).success, true);
  for (const x of [2, 3, 4, 24, 25, 26]) {
    assert.equal(room.placeBuilding('p1', { x, z: 10 }, BuildingType.RAIL_TRACK, undefined, 'EW').success, true);
  }
  assert.equal(room.placeBuilding('p1', { x: 2, z: 10 }, BuildingType.TRANS_TRAIN_STATION, undefined, 'EW').success, true);
  assert.equal(room.placeBuilding('p1', { x: 24, z: 10 }, BuildingType.TRANS_TRAIN_STATION, undefined, 'EW').success, true);

  const distantStation = room.state.buildings.find(
    b => b.type === BuildingType.TRANS_TRAIN_STATION && b.position.x === 24,
  )!;

  // Before connecting electrified rail, the distant station has no power
  finishConstruction(room.state);
  const before = evaluateCityUtilities(room.state);
  assert.equal(before.buildings.get(distantStation.id)?.powered, false);

  // Lay electrified rail between the two stations (x = 5..23, z = 10) with a level crossing in the middle
  for (let x = 5; x <= 23; x++) {
    const type = x === 14 ? BuildingType.RAIL_CROSSING : BuildingType.RAIL_ELECTRIFIED;
    assert.equal(room.placeBuilding('p1', { x, z: 10 }, type, undefined, 'EW').success, true);
  }

  // Electrified rail conducts electricity all the way to the distant station with zero power lines
  finishConstruction(room.state);
  const after = evaluateCityUtilities(room.state);
  assert.equal(after.buildings.get(distantStation.id)?.powered, true);
});

test('loading a legacy saved city with rail tracks in cell.buildingId migrates to railId, heals split road gaps, and allows new crossings', () => {
  const base = createRoom();
  // Simulate a pre-coexistence IndexedDB snapshot where rail tracks were saved in grid[x][z].buildingId
  const legacyGrid = createEmptyGrid();
  const legacyBuildings = [
    { id: 'rt1', type: BuildingType.RAIL_TRACK, position: { x: 10, z: 9 }, placedBy: 'p1', placedAt: 0, orientation: 'NS' as const },
    { id: 'rt2', type: BuildingType.RAIL_TRACK, position: { x: 10, z: 10 }, placedBy: 'p1', placedAt: 0, orientation: 'NS' as const },
    { id: 'rt3', type: BuildingType.RAIL_TRACK, position: { x: 10, z: 11 }, placedBy: 'p1', placedAt: 0, orientation: 'NS' as const },
    // Previously dragged EW street that skipped (10,10) because rt2 was in buildingId
    { id: 'rs-w', type: BuildingType.ROAD_STREET, position: { x: 9, z: 10 }, placedBy: 'p1', placedAt: 0, orientation: 'EW' as const },
    { id: 'rs-e', type: BuildingType.ROAD_STREET, position: { x: 11, z: 10 }, placedBy: 'p1', placedAt: 0, orientation: 'EW' as const },
  ];
  for (const b of legacyBuildings) {
    legacyGrid[b.position.x][b.position.z].buildingId = b.id;
  }

  const loaded = new CityRoom('legacy-city', 'Legacy City', 'p1', 'Player', {
    ...base.state,
    grid: legacyGrid,
    buildings: legacyBuildings,
  });
  loaded.setUnlimitedMoney(true);

  // 1. All legacy rail tracks migrated to railId, and the split street across (10,10) healed into a crossing
  assert.equal(loaded.state.grid[10][9].railId, 'rt1');
  assert.equal(loaded.state.grid[10][9].buildingId, null);
  assert.equal(loaded.state.grid[10][10].railId, 'rt2');
  assert.ok(loaded.state.grid[10][10].buildingId, 'skipped street gap at (10,10) should be healed into a crossing');

  // 2. Dragging a new street across another migrated rail cell (10,11) succeeds cleanly
  const newStroke = loaded.placeBuildings('p1', {
    positions: [{ x: 9, z: 11 }, { x: 10, z: 11 }, { x: 11, z: 11 }],
    type: BuildingType.ROAD_STREET,
    orientation: 'EW',
  });
  assert.equal(newStroke.success, true);
  assert.equal(newStroke.buildings.length, 3);
  finishConstruction(loaded.state);
  assert.equal(evaluateRailNetwork(loaded.state).crossingCount, 2);
});

test('rail stations are built over a straight run of existing track, which they absorb and give back when removed', () => {
  const room = createRoom();
  const ok = (x: number, z: number, type: BuildingType, o: 'EW' | 'NS' = 'EW') =>
    room.placeBuilding('p1', { x, z }, type, undefined, o).success;
  const check = (x: number, z: number, type: BuildingType, o: 'EW' | 'NS' = 'EW') =>
    canPlaceBuilding(room.state.grid, { x, z }, type, room.state.resources, true, room.state.buildings, undefined, o);

  // Bare ground: refused with a hint to lay track first
  const bare = check(10, 10, BuildingType.TRANS_TRAIN_STATION);
  assert.equal(bare.valid, false);
  assert.match(bare.reason ?? '', /railway/);

  // A line along z = 10 from x = 5 to 15 (electrified)
  for (let x = 5; x <= 15; x++) assert.equal(ok(x, 10, BuildingType.RAIL_ELECTRIFIED), true);

  // The line must run along an edge of the station: one clear of it is refused
  assert.equal(check(8, 11, BuildingType.TRANS_TRAIN_STATION).valid, false);
  assert.equal(check(8, 8, BuildingType.TRANS_TRAIN_STATION).valid, false);
  // Running across the line instead of along it is refused
  assert.equal(check(8, 10, BuildingType.TRANS_TRAIN_STATION, 'NS').valid, false);
  // Overhanging the end of the line is refused
  assert.equal(check(14, 10, BuildingType.TRANS_TRAIN_STATION).valid, false);

  // A branch leaving the platform sideways is refused
  assert.equal(ok(9, 9, BuildingType.RAIL_TRACK), true);
  assert.equal(check(8, 10, BuildingType.TRANS_TRAIN_STATION).valid, false);
  assert.equal(room.demolishBuilding({ x: 9, z: 9 }).success, true);

  // On the line: the rails under the platform become the station's own track
  assert.equal(ok(8, 10, BuildingType.TRANS_TRAIN_STATION), true);
  const station = room.state.buildings.find(b => b.type === BuildingType.TRANS_TRAIN_STATION)!;
  for (const x of [8, 9, 10]) {
    assert.equal(room.state.grid[x][10].railId ?? null, null);
    assert.equal(room.state.grid[x][10].buildingId, station.id);
  }
  finishConstruction(room.state);
  const info = evaluateRailNetwork(room.state).stations.get(station.id);
  assert.equal(info?.connected, true);

  // Moving it along the line by one keeps it on track and re-lays the vacated cell
  const moved = room.moveBuilding(station.id, { x: 9, z: 10 });
  assert.equal(moved.success, true);
  assert.ok(room.state.grid[8][10].railId, 'vacated platform cell gets its track back');
  assert.equal(room.state.grid[11][10].buildingId, station.id);

  // Demolishing it leaves an unbroken, still-electrified line
  assert.equal(room.demolishBuilding({ x: 10, z: 11 }).success, true);
  for (let x = 5; x <= 15; x++) {
    const id = room.state.grid[x][10].railId;
    const rail = room.state.buildings.find(b => b.id === id);
    assert.equal(rail?.type, BuildingType.RAIL_ELECTRIFIED, `track at x=${x}`);
  }

  // NS stations stand east of the line, with the track on their west column
  for (let z = 20; z <= 24; z++) assert.equal(ok(30, z, BuildingType.RAIL_TRACK, 'NS'), true);
  assert.equal(ok(30, 21, BuildingType.RAIL_DEPOT, 'NS'), true);
  assert.equal(check(28, 20, BuildingType.RAIL_FREIGHT_YARD, 'NS').valid, false);
});

test('rail stations can stand on either side of the track and swap sides when moved', () => {
  for (const type of [BuildingType.TRANS_TRAIN_STATION, BuildingType.RAIL_DEPOT, BuildingType.RAIL_FREIGHT_YARD]) {
    for (const axis of ['EW', 'NS'] as const) {
      const room = createRoom();
      // `along` runs down the line, `across` from its north / west side to its south / east side
      const at = (along: number, across: number) => (axis === 'EW' ? { x: along, z: across } : { x: across, z: along });
      const railAt = (along: number) => {
        const { x, z } = at(along, 20);
        return room.state.grid[x][z].railId;
      };
      for (let a = 5; a <= 15; a++) {
        assert.equal(room.placeBuilding('p1', at(a, 20), BuildingType.RAIL_TRACK, undefined, axis).success, true);
      }
      const find = () => room.state.buildings.find(b => b.type === type)!;
      const onLine = () => {
        const cells = getRailStationTrackCells(find());
        assert.ok(cells.every(c => (axis === 'EW' ? c.z : c.x) === 20 && c.axis === axis), `${type} ${axis} track row`);
        finishConstruction(room.state);
        const info = evaluateRailNetwork(room.state).stations.get(find().id);
        assert.equal(info?.connected, true);
        assert.equal(info?.connectedTrackCount, 11 - cells.length);
      };

      // Far side: the body is north / west of the line
      assert.equal(room.placeBuilding('p1', at(8, 19), type, undefined, axis).success, true);
      assert.equal(find().flipped, true);
      assert.ok(!railAt(8), 'platform track is absorbed');
      onLine();

      // Across the track and back again
      assert.equal(room.moveBuilding(find().id, at(8, 20)).success, true);
      assert.equal(find().flipped, undefined);
      onLine();
      assert.equal(room.moveBuilding(find().id, at(9, 19)).success, true);
      assert.equal(find().flipped, true);
      assert.ok(railAt(8), 'vacated platform cell gets its track back');
      onLine();

      // Removing it leaves the whole line
      assert.equal(room.demolishBuilding(at(9, 19)).success, true);
      for (let a = 5; a <= 15; a++) assert.ok(railAt(a), `${type} ${axis} track at ${a}`);
    }
  }
});
