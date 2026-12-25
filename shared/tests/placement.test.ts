import { finishConstruction } from './finishConstruction.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType,
  CityRoom,
  INFRA_CATEGORIES,
  INFRA_WATERFRONT_TYPES,
  ZoneDensity,
  applySiteTerrain,
  calculateLaborStats,
  canPlaceBuilding,
  createEmptyGrid,
  getReplacedBuildings,
  getWaterfrontFacing,
  isRailStation,
  isWaterfront,
  STATION_NEEDS_TRACK,
} from '@cityzen/shared';

test('service buildings, parks, and roundabouts can be placed on zoned areas and replace underlying zones', () => {
  const room = new CityRoom('c-test', 'Test City', 'p1', 'Mayor');
  // Clear starter layout for deterministic grid coordinates
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;

  // Paint a 4x4 residential zone block at (10, 10)..(13, 13) and mark some as developed apartments
  const zonePositions = [];
  for (let x = 10; x < 14; x++) {
    for (let z = 10; z < 14; z++) {
      zonePositions.push({ x, z });
    }
  }
  const zoned = room.placeBuildings('p1', {
    positions: zonePositions,
    type: BuildingType.ZONE_RESIDENTIAL,
    density: ZoneDensity.MEDIUM,
  });
  assert.equal(zoned.success, true);
  assert.equal(room.state.buildings.length, 16);

  for (const b of room.state.buildings) {
    b.developmentLevel = 2;
  }

  // Verify canPlaceBuilding allows 3x3 Police HQ over developed zoned tiles
  const check = canPlaceBuilding(
    room.state.grid,
    { x: 10, z: 10 },
    BuildingType.POLICE_HQ,
    room.state.resources,
    false,
    room.state.buildings,
  );
  assert.equal(check.valid, true);

  const toReplace = getReplacedBuildings(
    room.state.grid,
    { x: 10, z: 10 },
    BuildingType.POLICE_HQ,
    room.state.buildings,
  );
  assert.equal(toReplace.length, 9);

  // Place the 3x3 Police HQ at (10, 10)
  const placed = room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.POLICE_HQ);
  assert.equal(placed.success, true);

  // 16 - 9 replaced zones + 1 Police HQ = 8 buildings total
  assert.equal(room.state.buildings.length, 8);
  const hq = room.state.buildings.find(b => b.type === BuildingType.POLICE_HQ);
  assert.ok(hq, 'Expected Police HQ in city buildings');

  for (let dx = 0; dx < 3; dx++) {
    for (let dz = 0; dz < 3; dz++) {
      assert.equal(room.state.grid[10 + dx][10 + dz].buildingId, hq.id);
    }
  }

  // Park can also be placed on one of the remaining zoned tiles (13, 13)
  const parkRes = room.placeBuilding('p1', { x: 13, z: 13 }, BuildingType.PARK);
  assert.equal(parkRes.success, true);
  assert.equal(room.state.buildings.filter(b => b.type === BuildingType.PARK).length, 1);

  // Another service building CANNOT overwrite the placed Police HQ or a road
  const overlapService = canPlaceBuilding(
    room.state.grid,
    { x: 11, z: 11 },
    BuildingType.POLICE_STATION,
    room.state.resources,
    false,
    room.state.buildings,
  );
  assert.equal(overlapService.valid, false);
  assert.equal(overlapService.reason, 'Cell occupied');

  room.placeBuilding('p1', { x: 20, z: 20 }, BuildingType.ROAD_STREET);
  const overlapRoad = canPlaceBuilding(
    room.state.grid,
    { x: 19, z: 19 },
    BuildingType.POLICE_STATION,
    room.state.resources,
    false,
    room.state.buildings,
  );
  assert.equal(overlapRoad.valid, false);
  assert.equal(overlapRoad.reason, 'Cell occupied');

  // Every land service category type is valid over empty + zoned tiles when funded;
  // waterfront buildings require shoreline access.
  room.state.resources.money = 10e9;
  for (const category of INFRA_CATEGORIES) {
    for (const type of category.types) {
      const def = BUILDING_DEFS[type];
      assert.ok(def.size.w >= 1 && def.size.d >= 1);
      const res = canPlaceBuilding(
        room.state.grid,
        { x: 30, z: 30 },
        type,
        room.state.resources,
        false,
        room.state.buildings,
      );
      if (isWaterfront(type)) {
        assert.equal(res.valid, false, `Expected ${type} to reject inland placement`);
        assert.equal(res.reason, 'Must be placed on waterfront');
      } else if (isRailStation(type)) {
        assert.equal(res.valid, false, `Expected ${type} to need track under its platform`);
        assert.equal(res.reason, STATION_NEEDS_TRACK);
      } else {
        assert.equal(res.valid, true, `Expected ${type} to be placeable`);
      }
    }
  }
});

test('waterfront buildings require shoreline, auto-orient to face open water, and add jobs', () => {
  const room = new CityRoom('c-coast', 'Harbor Bay', 'p1', 'Mayor', undefined, 'san-gregorio');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;

  // Create a North-South coastline: x < 20 is open ocean, x >= 20 is flat shore
  for (let x = 0; x < 20; x++) {
    for (let z = 0; z < 64; z++) {
      room.state.grid[x][z].terrain = 'water';
    }
  }

  // Deep ocean (disconnected from shore) is rejected
  const deepSea = canPlaceBuilding(
    room.state.grid,
    { x: 5, z: 20 },
    BuildingType.WATERFRONT_PORT,
    room.state.resources,
    false,
    room.state.buildings,
  );
  assert.equal(deepSea.valid, false);
  assert.equal(deepSea.reason, 'Must connect to shore');

  // Dry inland is rejected
  const inland = canPlaceBuilding(
    room.state.grid,
    { x: 30, z: 20 },
    BuildingType.WATERFRONT_MARINA,
    room.state.resources,
    false,
    room.state.buildings,
  );
  assert.equal(inland.valid, false);
  assert.equal(inland.reason, 'Must be placed on waterfront');

  // Placing all 4 waterfront buildings along the NS coastline auto-orients them ('NS', facing West 'W')
  let zCursor = 10;
  for (const type of INFRA_WATERFRONT_TYPES) {
    const res = room.placeBuilding('p1', { x: 19, z: zCursor }, type);
    assert.equal(res.success, true, `Expected ${type} to place on shoreline`);
    const placed = room.state.buildings[room.state.buildings.length - 1];
    const facing = getWaterfrontFacing(room.state.grid, placed.position, placed.type, placed.orientation, true);
    assert.equal(facing, 'W', `Expected ${type} to face West toward open water`);
    zCursor += 6;
  }

  // Verify waterfront buildings contribute jobs to city labor stats
  finishConstruction(room.state);
  const labor = calculateLaborStats(room.state);
  assert.equal(labor.jobs, 8 + 10 + 15 + 35);

  // Also test San Gregorio real terrain shoreline placement
  const realCoast = createEmptyGrid();
  applySiteTerrain(realCoast, 'san-gregorio');
  let validSpots = 0;
  for (let x = 15; x < 26; x++) {
    for (let z = 20; z < 45; z++) {
      if (canPlaceBuilding(realCoast, { x, z }, BuildingType.WATERFRONT_PORT, room.state.resources).valid) {
        validSpots++;
      }
    }
  }
  assert.ok(validSpots > 5, `Expected multiple valid port spots on San Gregorio coast, found ${validSpots}`);
});

test('expanded waterfront placement keeps the pier and approaches clear', () => {
  const room = new CityRoom('basin', 'Harbor Bay', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;
  for (let x = 0; x < 20; x++) {
    for (let z = 0; z < 64; z++) room.state.grid[x][z].terrain = 'water';
  }
  const pos = { x: 19, z: 20 };
  room.state.grid[15][20].terrain = undefined;
  assert.equal(room.placeBuilding('p1', pos, BuildingType.WATERFRONT_MARINA).success, false);
  room.state.grid[15][20].terrain = 'water';
  assert.equal(room.placeBuilding('p1', pos, BuildingType.WATERFRONT_MARINA).success, true);
  const bridge = room.placeBuilding('p1', { x: 15, z: 20 }, BuildingType.ROAD_STREET);
  assert.equal(bridge.success, false);
  if (!bridge.success) assert.match(bridge.error ?? '', /vessel approaches/);
});

test('CityRoom.moveBuilding relocates buildings cleanly, supports self-overlap & rotation, and preserves upgrades, fleet, zones & emergencies', () => {
  const room = new CityRoom('c-move', 'Move City', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;

  // Place a 3x3 Police HQ at (10, 10), upgrade it twice, customize fleet size, and attach an active emergency
  assert.equal(room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.POLICE_HQ).success, true);
  let hq = room.state.buildings.find(b => b.type === BuildingType.POLICE_HQ)!;
  const originalId = hq.id;
  assert.equal(room.upgradeBuilding(originalId).success, true);
  assert.equal(room.upgradeBuilding(originalId).success, true);
  assert.equal(room.setBuildingFleetSize(originalId, 5).success, true);
  const emergency = room.spawnEmergency('robbery', originalId)!;
  assert.ok(emergency);

  // Moving works even with $0 treasury and when overlapping the building's own 3x3 footprint (shift 1 tile east to (11, 10))
  room.state.resources.money = 0;
  const shifted = room.moveBuilding(originalId, { x: 11, z: 10 });
  assert.equal(shifted.success, true);
  hq = room.state.buildings.find(b => b.id === originalId)!;
  assert.deepEqual(hq.position, { x: 11, z: 10 });
  assert.equal(hq.upgradeLevel, 2);
  assert.equal(hq.fleetSize, 5);
  assert.equal(room.state.resources.money, 0);
  assert.deepEqual(room.state.emergencies?.[0].position, { x: 11, z: 10 });

  // Old west column (x = 10) is cleared; new 3x3 footprint (11..13, 10..12) is registered
  for (let z = 10; z < 13; z++) {
    assert.equal(room.state.grid[10][z].buildingId, null);
  }
  for (let x = 11; x < 14; x++) {
    for (let z = 10; z < 13; z++) {
      assert.equal(room.state.grid[x][z].buildingId, originalId);
    }
  }

  // Moving onto zoned tiles replaces the overlapped zones while preserving the moved building
  room.unlimitedMoney = true;
  room.placeBuilding('p1', { x: 25, z: 25 }, BuildingType.ZONE_COMMERCIAL, ZoneDensity.HIGH);
  room.unlimitedMoney = false;
  const overZone = room.moveBuilding(originalId, { x: 24, z: 24 });
  assert.equal(overZone.success, true);
  assert.equal(room.state.buildings.some(b => b.type === BuildingType.ZONE_COMMERCIAL), false);
  assert.equal(room.state.grid[25][25].buildingId, originalId);
  assert.equal(room.state.grid[11][10].buildingId, null);

  // Moving a rectangular building (3x2 Train Station) with rotation ('NS' -> 2x3) updates footprint dimensions
  room.unlimitedMoney = true;
  // Stations sit on track: an EW line for the first spot, an NS line for the second
  for (let x = 32; x <= 34; x++) room.placeBuilding('p1', { x, z: 32 }, BuildingType.RAIL_TRACK, undefined, 'EW');
  for (let z = 40; z <= 42; z++) room.placeBuilding('p1', { x: 40, z }, BuildingType.RAIL_TRACK, undefined, 'NS');
  assert.equal(room.placeBuilding('p1', { x: 32, z: 32 }, BuildingType.TRANS_TRAIN_STATION, undefined, 'EW').success, true);
  const station = room.state.buildings.find(b => b.type === BuildingType.TRANS_TRAIN_STATION)!;
  const rotated = room.moveBuilding(station.id, { x: 40, z: 40 }, 'NS');
  assert.equal(rotated.success, true);
  assert.equal(rotated.building?.orientation, 'NS');
  assert.equal(room.state.grid[32][32].buildingId, null);
  assert.ok(room.state.grid[32][32].railId, 'the old platform track is laid back');
  for (let dx = 0; dx < 2; dx++) {
    for (let dz = 0; dz < 3; dz++) {
      assert.equal(room.state.grid[40 + dx][40 + dz].buildingId, station.id);
    }
  }

  // Moving a developed residential zone preserves its ID, density, and developmentLevel
  room.placeBuilding('p1', { x: 5, z: 5 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH);
  const resZone = room.state.buildings.find(b => b.type === BuildingType.ZONE_RESIDENTIAL)!;
  resZone.developmentLevel = 3;
  resZone.developedAt = 42;
  const movedZone = room.moveBuilding(resZone.id, { x: 6, z: 5 });
  assert.equal(movedZone.success, true);
  assert.equal(movedZone.building?.id, resZone.id);
  assert.equal(movedZone.building?.density, ZoneDensity.HIGH);
  assert.equal(movedZone.building?.developmentLevel, 3);
  assert.equal(movedZone.building?.developedAt, 42);
  assert.equal(room.state.grid[5][5].buildingId, null);
  assert.equal(room.state.grid[6][5].buildingId, resZone.id);

  // Rejects moving roads and rejects moving onto an occupied road/building while keeping original footprint intact
  room.placeBuilding('p1', { x: 50, z: 50 }, BuildingType.ROAD_STREET);
  const road = room.state.buildings.find(b => b.type === BuildingType.ROAD_STREET)!;
  assert.equal(room.moveBuilding(road.id, { x: 51, z: 50 }).success, false);
  assert.equal(room.moveBuilding(originalId, { x: 49, z: 49 }).success, false);
  assert.equal(room.state.grid[24][24].buildingId, originalId);
});

test('painting a different zone type or density over existing zones rezones them', () => {
  const room = new CityRoom('c-rezone', 'Rezone City', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;

  const positions = [{ x: 10, z: 10 }, { x: 11, z: 10 }, { x: 12, z: 10 }];
  assert.equal(room.placeBuildings('p1', {
    positions, type: BuildingType.ZONE_RESIDENTIAL, density: ZoneDensity.MEDIUM,
  }).success, true);
  for (const b of room.state.buildings) b.developmentLevel = 2;
  const originalIds = room.state.buildings.map(b => b.id);

  // Same type and density is a no-op (cell stays occupied)
  const same = room.placeBuildings('p1', {
    positions, type: BuildingType.ZONE_RESIDENTIAL, density: ZoneDensity.MEDIUM,
  });
  assert.equal(same.success, false);
  assert.equal(same.error, 'Cell occupied');

  // Changing type replaces the zone (development resets)
  const commercial = room.placeBuildings('p1', {
    positions: positions.slice(0, 2), type: BuildingType.ZONE_COMMERCIAL, density: ZoneDensity.MEDIUM,
  });
  assert.equal(commercial.success, true);
  assert.equal(room.state.buildings.length, 3);
  for (const id of originalIds.slice(0, 2)) {
    assert.equal(room.state.buildings.some(b => b.id === id), false);
  }
  const rezonedCell = room.state.buildings.find(b => b.id === room.state.grid[10][10].buildingId)!;
  assert.equal(rezonedCell.type, BuildingType.ZONE_COMMERCIAL);
  assert.equal(rezonedCell.developmentLevel, 0);

  // Changing only density also rezones
  assert.equal(room.placeBuildings('p1', {
    positions: [{ x: 12, z: 10 }], type: BuildingType.ZONE_RESIDENTIAL, density: ZoneDensity.HIGH,
  }).success, true);
  const dense = room.state.buildings.find(b => b.id === room.state.grid[12][10].buildingId)!;
  assert.equal(dense.type, BuildingType.ZONE_RESIDENTIAL);
  assert.equal(dense.density, ZoneDensity.HIGH);
  assert.equal(room.state.buildings.length, 3);

  // Zones still cannot be painted over roads or services
  room.placeBuilding('p1', { x: 20, z: 20 }, BuildingType.ROAD_STREET);
  assert.equal(canPlaceBuilding(
    room.state.grid, { x: 20, z: 20 }, BuildingType.ZONE_INDUSTRIAL, room.state.resources, false,
    room.state.buildings, ZoneDensity.LOW,
  ).valid, false);
});

test('a stunt ramp keeps the way the player pointed it, and can be turned where it stands', () => {
  const room = new CityRoom('c-ramp', 'Ramp City', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10e9;

  assert.equal(room.placeBuilding('p1', { x: 10, z: 10 }, BuildingType.STUNT_RAMP, undefined, undefined, 'E').success, true);
  assert.equal(room.placeBuilding('p1', { x: 12, z: 10 }, BuildingType.STUNT_RAMP).success, true);
  // Only ramps point anywhere, and only at the four compass points.
  assert.equal(room.placeBuilding('p1', { x: 14, z: 10 }, BuildingType.PARK, undefined, undefined, 'E').success, true);
  assert.equal(room.placeBuilding('p1', { x: 16, z: 10 }, BuildingType.STUNT_RAMP, undefined, undefined, 'up' as never).success, true);
  const at = (x: number) => room.state.buildings.find(b => b.position.x === x && b.position.z === 10)!;
  assert.equal(at(10).heading, 'E');
  assert.equal(at(12).heading, undefined, 'left to face its road');
  assert.equal(at(14).heading, undefined);
  assert.equal(at(16).heading, undefined);

  // Turned in place.
  const id = at(10).id;
  assert.equal(room.moveBuilding(id, { x: 10, z: 10 }, undefined, 'S').success, true);
  assert.equal(at(10).heading, 'S');
  // Moved without turning: it points the same way.
  assert.equal(room.moveBuilding(id, { x: 10, z: 12 }).success, true);
  assert.equal(room.state.buildings.find(b => b.id === id)!.heading, 'S');
  assert.equal(room.moveBuilding(id, { x: 10, z: 12 }, undefined, 'sideways' as never).success, false);
});
