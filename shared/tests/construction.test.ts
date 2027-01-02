import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFS,
  BuildingType, CityRoom, GAME_MS_PER_TICK, SEGMENT_LEAD_MS, createEmptyGrid, operatingCity,
  evaluateCityUtilities, calculateHousingCapacity, calculateMaintenance, scheduleConstruction, ZoneDensity,
  ZONE_UPGRADE_WAIT_TICKS, hasStoodFor, simulateCityTick,
} from '../dist/index.js';
import { developZone } from '../dist/logic/construction.js';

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
  const partial = operatingCity(room.state, SEGMENT_LEAD_MS + GAME_MS_PER_TICK);
  assert.deepEqual(partial.buildings.map(b => b.position), positions.slice(0, 1));
  assert.equal(partial.grid[9][12].buildingId, null);
  assert.equal(room.state.grid[9][12].buildingId, buildings[1].id);

  room.worldTick({ ...room.state.clock, gameTimeMs: SEGMENT_LEAD_MS + GAME_MS_PER_TICK, speed: 0 });
  const saved = JSON.parse(JSON.stringify(room.state));
  const loaded = new CityRoom('build', 'Town', 'owner', 'Mayor', saved);
  loaded.worldTick(loaded.state.clock);
  assert.equal(operatingCity(loaded.state).buildings.length, 1);
  loaded.demolishBuilding(positions[1]);
  loaded.worldTick({ ...loaded.state.clock, speed: 2, gameTimeMs: SEGMENT_LEAD_MS + 3 * GAME_MS_PER_TICK });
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

test('a zone expansion preserves the occupied homes through delivery, work and a reload', () => {
  const room = emptyRoom();
  room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  const house = room.state.buildings[0];
  house.developmentLevel = 3;
  const occupied = calculateHousingCapacity(room.state);

  developZone(house, 2, ZoneDensity.MEDIUM, room.state);
  assert.equal(room.claimConstructionCrew(house.id).success, true);
  const saved = JSON.parse(JSON.stringify(room.state));
  const loaded = new CityRoom('build', 'Town', 'owner', 'Mayor', saved);
  assert.equal(calculateHousingCapacity(loaded.state), occupied);
  assert.equal(loaded.state.grid[10][10].buildingId, house.id);
  const [previous] = operatingCity(loaded.state).buildings;
  assert.equal(previous.density, ZoneDensity.LOW);
  assert.equal(previous.developmentLevel, 3);

  loaded.startConstructionCrew(house.id);
  const end = loaded.state.buildings[0].construction!.end;
  loaded.state.clock.gameTimeMs = end - 1;
  assert.equal(calculateHousingCapacity(loaded.state), occupied);
  loaded.state.clock.gameTimeMs = end;
  assert.ok(calculateHousingCapacity(loaded.state) > occupied);
  assert.equal(operatingCity(loaded.state).buildings[0].density, ZoneDensity.MEDIUM);

  const next = loaded.state.buildings[0];
  developZone(next, 3, next.density, loaded.state);
  assert.equal(loaded.claimConstructionCrew(next.id).success, true, 'the same address can have another delivery');
});

test('electrified track opens segment by segment across an already operational street', () => {
  const room = emptyRoom();
  room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ROAD_STREET, undefined, 'EW');
  room.state.clock.gameTimeMs = GAME_MS_PER_TICK;
  const road = room.state.buildings[0];
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.RAIL_ELECTRIFIED, orientation: 'NS',
    positions: [11, 10, 9].map(z => ({ x: 10, z })) });
  assert.equal(buildings.length, 3);
  const partial = operatingCity(room.state, SEGMENT_LEAD_MS + 2 * GAME_MS_PER_TICK);
  assert.equal(partial.grid[10][11].railId, buildings[0].id);
  assert.equal(partial.grid[10][10].railId, null);
  assert.equal(partial.grid[10][10].buildingId, road.id);
  assert.equal(room.state.grid[10][10].railId, buildings[1].id);
  const crossed = operatingCity(room.state, SEGMENT_LEAD_MS + 3 * GAME_MS_PER_TICK);
  assert.equal(crossed.grid[10][10].railId, buildings[1].id);
  assert.equal(crossed.grid[10][9].railId, null);
});

test('a truck claim holds work until its crew arrives, then preserves the original duration', () => {
  const room = emptyRoom(); room.addPlayer('owner', 'Mayor');
  const placed = room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ENERGY_WIND_TURBINE);
  assert.ok(placed.success);
  const b = room.state.buildings[0], original = b.construction!.end - b.construction!.start;
  assert.equal(room.claimConstructionCrew(b.id).success, true);
  room.worldTick({ ...room.state.clock, gameTimeMs: 10 * GAME_MS_PER_TICK });
  const held = room.state.buildings.find(item => item.id === b.id)!;
  assert.equal(held.construction?.crewPending, true);
  assert.ok(!operatingCity(room.state).buildings.some(item => item.id === b.id));
  assert.equal(room.startConstructionCrew(b.id).success, true);
  assert.equal(held.construction!.end - held.construction!.start, original);
  const end = held.construction!.end;
  room.startConstructionCrew(b.id);
  assert.equal(held.construction!.end, end, 'Duplicate arrivals cannot extend the job');
  room.worldTick({ ...room.state.clock, gameTimeMs: end });
  assert.ok(operatingCity(room.state).buildings.some(item => item.id === b.id));
  assert.equal(room.claimConstructionCrew(b.id).success, false, 'Finished jobs cannot be reserved');
});

test('disconnected or timed-out deliveries release automatically and pause preserves reservations', () => {
  for (const timeout of [false, true]) {
    const room = emptyRoom(); room.addPlayer('owner', 'Mayor');
    assert.ok(room.placeBuilding('owner', { x: 10, z: 10 }, BuildingType.ENERGY_WIND_TURBINE).success);
    const b = room.state.buildings[0];
    room.claimConstructionCrew(b.id);
    if (!timeout) room.removePlayer('owner');
    room.worldTick({ ...room.state.clock, speed: 0 });
    assert.ok(room.state.buildings.find(item => item.id === b.id)!.construction!.crewPending);
    room.worldTick({ ...room.state.clock, speed: 1, gameTimeMs: timeout ? 121 * GAME_MS_PER_TICK : GAME_MS_PER_TICK });
    assert.equal(room.state.buildings.find(item => item.id === b.id)!.construction!.crewPending, false);
  }
});

test('claiming the first road segment reserves the rest of its stroke without delaying unrelated work', () => {
  const room = emptyRoom();
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET,
    positions: [10, 11, 12].map(x => ({ x, z: 12 })) });
  assert.ok(room.placeBuilding('owner', { x: 25, z: 25 }, BuildingType.ENERGY_WIND_TURBINE).success);
  const unrelated = room.state.buildings.find(b => b.position.x === 25)!;
  room.claimConstructionCrew(buildings[0].id);
  assert.ok(buildings.every(b => b.construction!.crewPending));
  assert.ok(!unrelated.construction!.crewPending);
});

test('the crew that reaches a stroke first builds the whole of it, from its start to its end', () => {
  const room = emptyRoom();
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET,
    positions: [10, 11, 12, 13].map(x => ({ x, z: 12 })) });
  room.claimConstructionCrew(buildings[0].id);
  room.state.clock.gameTimeMs += 40 * GAME_MS_PER_TICK; // The truck took a while to get there.
  assert.ok(room.startConstructionCrew(buildings[0].id).success);
  const now = room.state.clock.gameTimeMs;
  assert.ok(buildings.every(b => b.construction!.crewStarted && !b.construction!.crewPending), 'no segment waits for a truck of its own');
  assert.equal(buildings[0].construction!.start, now);
  for (let i = 1; i < buildings.length; i++) {
    assert.equal(buildings[i].construction!.start, buildings[i - 1].construction!.end, 'one segment after another');
  }
  assert.ok(buildings.at(-1)!.construction!.end > now + 3 * GAME_MS_PER_TICK - 1);
});

test('a road is marked out a moment before work starts, and a crew takes it on only from the start', () => {
  const room = emptyRoom();
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET,
    positions: [10, 11, 12, 13].map(x => ({ x, z: 12 })) });
  assert.equal(buildings[0].construction!.start, SEGMENT_LEAD_MS, 'marked out first');
  assert.equal(room.claimConstructionCrew(buildings[2].id).success, false, 'not half way along');
  assert.ok(buildings.every(b => !b.construction!.crewPending));
  assert.equal(room.claimConstructionCrew(buildings[0].id).success, true);
  assert.ok(buildings.every(b => b.construction!.crewPending));
});

test('a road already being built goes on by itself: no truck stops it half way', () => {
  const room = emptyRoom();
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET,
    positions: [10, 11, 12, 13].map(x => ({ x, z: 12 })) });
  const ends = buildings.map(b => b.construction!.end);
  room.state.clock.gameTimeMs = SEGMENT_LEAD_MS + GAME_MS_PER_TICK / 2; // Every truck was busy.
  for (const b of buildings) assert.equal(room.claimConstructionCrew(b.id).success, false);
  assert.deepEqual(buildings.map(b => b.construction!.end), ends, 'it opens when it was going to');
  assert.ok(buildings.every(b => !b.construction!.crewPending));
});

test('a crew that never arrives holds the road for a short while only', () => {
  const room = emptyRoom(); room.addPlayer('owner', 'Mayor');
  const { buildings } = room.placeBuildings('owner', { type: BuildingType.ROAD_STREET, positions: [{ x: 10, z: 12 }] });
  room.claimConstructionCrew(buildings[0].id);
  room.worldTick({ ...room.state.clock, speed: 1, gameTimeMs: 30 * GAME_MS_PER_TICK });
  assert.equal(buildings[0].construction?.crewStarted, true);
});

test('a lot stands for a while after its scaffolding comes down before it grows again', () => {
  const room = emptyRoom();
  room.placeBuilding('owner', { x: 30, z: 30 }, BuildingType.ZONE_RESIDENTIAL);
  const lot = room.state.buildings[0];
  developZone(lot, 1, ZoneDensity.MEDIUM, room.state);
  const end = lot.construction!.end;
  const later = (ticks: number) => ({ tick: room.state.tick + 500, clock: { ...room.state.clock, gameTimeMs: end + ticks * GAME_MS_PER_TICK } });
  assert.equal(hasStoodFor(lot, ZONE_UPGRADE_WAIT_TICKS, later(-1)), false);
  assert.equal(hasStoodFor(lot, ZONE_UPGRADE_WAIT_TICKS, later(ZONE_UPGRADE_WAIT_TICKS - 1)), false);
  assert.equal(hasStoodFor(lot, ZONE_UPGRADE_WAIT_TICKS, later(ZONE_UPGRADE_WAIT_TICKS)), true);

  // Once the simulation has cleared the finished work away, the wait counts from then.
  room.state.clock.gameTimeMs = end;
  room.state.tick = 200;
  const done = simulateCityTick(room.state).buildings.find(b => b.id === lot.id)!;
  assert.equal(done.construction, undefined);
  assert.equal(done.developedAt, 200);
});
