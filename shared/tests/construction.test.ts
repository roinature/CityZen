import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType, CityRoom, GAME_MS_PER_TICK, createEmptyGrid, operatingCity,
  evaluateCityUtilities, calculateHousingCapacity, calculateMaintenance, scheduleConstruction,
} from '../dist/index.js';

function emptyRoom() {
  const room = new CityRoom('build', 'Town', 'owner', 'Mayor');
  room.state.buildings = [];
  room.state.grid = createEmptyGrid();
  room.unlimitedMoney = true;
  return room;
}

test('accepted road segments open in draw order, including after reloading a paused city', () => {
  const room = emptyRoom();
  const positions = [10, 9, 8].map(x => ({ x, z: 12 }));
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET, positions });
  assert.equal(buildings.length, 3);
  assert.deepEqual(buildings.map(b => b.construction?.dx), [-1, -1, -1]);
  assert.equal(room.state.grid[9][12].buildingId, buildings[1].id);
  const partial = operatingCity(room.state, GAME_MS_PER_TICK);
  assert.deepEqual(partial.buildings.map(b => b.position), positions.slice(0, 1));
  assert.equal(partial.grid[9][12].buildingId, null);
  assert.equal(room.state.grid[9][12].buildingId, buildings[1].id);

  room.worldTick({ ...room.state.clock, gameTimeMs: GAME_MS_PER_TICK, speed: 0 });
  const saved = JSON.parse(JSON.stringify(room.state));
  const loaded = new CityRoom('build', 'Town', 'owner', 'Mayor', saved);
  loaded.worldTick(loaded.state.clock);
  assert.equal(operatingCity(loaded.state).buildings.length, 1);
  loaded.demolishBuilding(positions[1]);
  loaded.worldTick({ ...loaded.state.clock, speed: 2, gameTimeMs: 3 * GAME_MS_PER_TICK });
  assert.deepEqual(operatingCity(loaded.state).buildings.map(b => b.position), [positions[0], positions[2]]);
});

test('a power plant starts producing and incurring upkeep on its completion tick', () => {
  const room = emptyRoom();
  const output = BUILDING_DEFS[BuildingType.ENERGY_WIND_TURBINE].effects.powerGenerationMW!;
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ENERGY_WIND_TURBINE, positions: [{ x: 10, z: 10 }] });
  const end = buildings[0].construction!.end;
  room.worldTick({ ...room.state.clock, gameTimeMs: end - GAME_MS_PER_TICK });
  assert.equal(room.state.resources.utilities?.powerGenerationMW, 0);
  assert.equal(calculateMaintenance(room.state), 0);
  room.worldTick({ ...room.state.clock, gameTimeMs: end });
  assert.equal(room.state.resources.utilities?.powerGenerationMW, output);
  assert.ok(calculateMaintenance(room.state) > 0);
  assert.equal(room.state.buildings[0].construction, undefined);
  assert.equal(evaluateCityUtilities(room.state).summary.powerGenerationMW, output);
});

test('housing opens after first development and legacy buildings are immediately available', () => {
  const room = emptyRoom();
  room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ZONE_RESIDENTIAL);
  const house = room.state.buildings[0];
  assert.equal(house.construction, undefined);
  house.developmentLevel = 1;
  const capacity = calculateHousingCapacity(room.state);
  assert.ok(capacity > 0);
  scheduleConstruction([house], 0);
  assert.equal(calculateHousingCapacity(room.state), 0);
  room.state.clock.gameTimeMs = house.construction!.end;
  assert.equal(calculateHousingCapacity(room.state), capacity);
});

test('electrified track opens segment by segment across an already operational street', () => {
  const room = emptyRoom();
  room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ROAD_STREET, undefined, 'EW');
  room.state.clock.gameTimeMs = GAME_MS_PER_TICK;
  const road = room.state.buildings[0];
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.RAIL_ELECTRIFIED, orientation: 'NS',
    positions: [11, 10, 9].map(z => ({ x: 10, z })) });
  assert.equal(buildings.length, 3);
  const partial = operatingCity(room.state, 2 * GAME_MS_PER_TICK);
  assert.equal(partial.grid[10][11].railId, buildings[0].id);
  assert.equal(partial.grid[10][10].railId, null);
  assert.equal(partial.grid[10][10].buildingId, road.id);
  assert.equal(room.state.grid[10][10].railId, buildings[1].id);
  const crossed = operatingCity(room.state, 3 * GAME_MS_PER_TICK);
  assert.equal(crossed.grid[10][10].railId, buildings[1].id);
  assert.equal(crossed.grid[10][9].railId, null);
});
