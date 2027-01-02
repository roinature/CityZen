import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, GAME_MS_PER_TICK, ZoneDensity, countBuildingCrews, countFreeCrews, countWorkers, createEmptyGrid, getBuilderStats,
  isRoad, isUnderConstruction, isZone, operatingCity, processZoneGrowth, simulateCityTick, type CityState,
} from '../dist/index.js';

function emptyRoom() {
  const room = new CityRoom('crews', 'Town', 'owner', 'Mayor');
  room.state.buildings = [];
  room.state.grid = createEmptyGrid();
  room.unlimitedMoney = true;
  return room;
}
const staff = (state: CityState, workers: number) => {
  state.resources.populationSummary = undefined;
  state.resources.population = 1;
  state.resources.population = workers / countWorkers(state);
};
const turbines = (room: CityRoom, count: number) => room.placeBuildings('owner', { type: BuildingType.ENERGY_WIND_TURBINE,
  positions: Array.from({ length: count }, (_, i) => ({ x: 4 + i * 4, z: 4 })) }).buildings;
const at = (room: CityRoom, ticks: number) => room.worldTick({ ...room.state.clock, speed: 1, gameTimeMs: ticks * GAME_MS_PER_TICK });
const queued = (room: CityRoom) => room.state.buildings.filter(b => b.construction?.queued).map(b => b.position.x);

test('crews grow with the town’s workers, between two and twenty-four', () => {
  const { state } = emptyRoom();
  for (const [workers, crews] of [[0, 2], [200, 2], [300, 3], [1000, 10], [2400, 24], [90000, 24]]) {
    staff(state, workers);
    assert.equal(countBuildingCrews(state), crews, `${workers} workers`);
  }
});

test('what the player places beyond the crews waits, and starts in order as crews come free', () => {
  const room = emptyRoom();
  const placed = turbines(room, 5);
  assert.equal(placed.length, 5);
  const work = placed[0].construction!.end;
  assert.deepEqual(queued(room), [12, 16, 20]);
  assert.equal(countFreeCrews(room.state), 0);
  assert.equal(room.claimConstructionCrew(placed[2].id).success, false, 'no truck is sent to a site without a crew');

  at(room, work / GAME_MS_PER_TICK - 1);
  assert.deepEqual(queued(room), [12, 16, 20], 'both crews are still busy');
  at(room, work / GAME_MS_PER_TICK);
  assert.deepEqual(queued(room), [20]);
  assert.equal(operatingCity(room.state).buildings.length, 2);
  const third = room.state.buildings[2].construction!;
  assert.deepEqual([third.start, third.end], [work, 2 * work], 'it takes as long as any other');
  at(room, 2 * work / GAME_MS_PER_TICK);
  at(room, 3 * work / GAME_MS_PER_TICK);
  assert.ok(room.state.buildings.every(b => !isUnderConstruction(b, room.state.clock.gameTimeMs)));
});

test('a building in the queue never opens by itself, however long it waits, and survives a reload', () => {
  const room = emptyRoom();
  turbines(room, 3);
  const loaded = new CityRoom('crews', 'Town', 'owner', 'Mayor', JSON.parse(JSON.stringify(room.state)));
  assert.deepEqual(queued(loaded), [12]);
  assert.equal(operatingCity(loaded.state, 1e6 * GAME_MS_PER_TICK).buildings.length, 2);
  loaded.worldTick({ ...loaded.state.clock, speed: 0 });
  assert.deepEqual(queued(loaded), [12], 'nothing starts while paused');
});

test('pulling down a site lets the next one start', () => {
  const room = emptyRoom();
  turbines(room, 3);
  room.demolishBuilding({ x: 4, z: 4 });
  at(room, 1);
  assert.deepEqual(queued(room), []);
});

test('roads take no crew and never wait for one', () => {
  const room = emptyRoom();
  turbines(room, 3);
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET, positions: [10, 11, 12].map(x => ({ x, z: 20 })) });
  assert.ok(buildings.every(b => isRoad(b.type) && !b.construction!.queued));
  assert.equal(getBuilderStats(room.state).busy, 2);
});

function zoned() {
  const room = emptyRoom();
  for (let x = 10; x < 50; x++) {
    room.placeBuilding('owner', { x, z: 20 }, BuildingType.ROAD_STREET);
    room.placeBuilding('owner', { x, z: 21 }, x < 30 ? BuildingType.ZONE_RESIDENTIAL : BuildingType.ZONE_COMMERCIAL, ZoneDensity.LOW);
  }
  for (const b of room.state.buildings) { delete b.construction; b.placedAt = -1000; }
  room.state.resources.demand = { residential: 1, commercial: 0.9, industrial: 0 };
  room.state.resources.population = 400;
  return room;
}

test('zones grow only as fast as crews allow, and each wanted kind gets its turn', t => {
  t.mock.method(Math, 'random', () => 0);
  const room = zoned();
  staff(room.state, 420);
  assert.equal(countBuildingCrews(room.state), 4);
  const { upgradedBuildings } = processZoneGrowth(room.state);
  assert.equal(upgradedBuildings.length, 4);
  const types = upgradedBuildings.map(id => room.state.buildings.find(b => b.id === id)!.type);
  assert.equal(types.filter(type => type === BuildingType.ZONE_RESIDENTIAL).length, 2);
  assert.deepEqual(processZoneGrowth(room.state).upgradedBuildings, [], 'every crew is busy');
});

test('the player’s queue goes before zone growth', t => {
  t.mock.method(Math, 'random', () => 0);
  const room = zoned();
  staff(room.state, 1);
  turbines(room, 4);
  room.state.clock = { ...room.state.clock, speed: 1, gameTimeMs: 100 * GAME_MS_PER_TICK };
  const next = simulateCityTick(room.state);
  assert.ok(next.buildings.every(b => !b.construction?.queued));
  assert.ok(next.buildings.every(b => !isZone(b.type) || !b.developmentLevel), 'the crews went to the turbines');
});
