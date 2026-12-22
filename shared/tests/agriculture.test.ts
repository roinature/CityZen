import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BuildingType, CityRoom, buildingFootprint, calculateLaborStats, calculateTaxBreakdown,
  createEmptyGrid, evaluateCityUtilities, getBuildingUtilityProfile, getFarmCost,
  getFarmJobs, getFarmOutput, getFoodBalance, operatingCity, processZoneGrowth,
  quoteFarmParcel, summarizeZoning, type FarmUse, type Position,
} from '@cityzen/shared';
import { finishConstruction } from './finishConstruction.ts';

const rectangle = (x: number, z: number, w: number, d: number): Position[] =>
  Array.from({ length: w * d }, (_, i) => ({ x: x + i % w, z: z + Math.floor(i / w) }));

function town() {
  const room = new CityRoom('farm-test', 'Farm Town', 'mayor', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 1_000_000;
  return room;
}

function paint(room: CityRoom, positions: Position[], farmUse?: FarmUse) {
  return room.placeBuildings('mayor', { positions, type: BuildingType.ZONE_AGRICULTURE, farmUse, streets: true });
}

test('agriculture paints and removes one whole parcel, including after loading a save', () => {
  const room = town();
  const area = rectangle(11, 10, 4, 5);
  const funds = room.state.resources.money;
  assert.equal(paint(room, area).success, false, 'road frontage is required');
  assert.ok(room.placeBuilding('mayor', { x: 10, z: 14 }, BuildingType.ROAD_DIRT).success);
  const moneyAfterRoad = room.state.resources.money;
  assert.ok(moneyAfterRoad < funds);
  const { buildings: [field], success } = paint(room, area);
  assert.ok(success);
  assert.deepEqual(buildingFootprint(field), { x: 11, z: 10, w: 4, d: 5 });
  assert.equal(field.farm?.use, 'crops');
  assert.equal(room.state.resources.money, moneyAfterRoad - getFarmCost(field.farm!));
  assert.equal(room.state.buildings.length, 2, 'the zone stroke adds no automatic streets');
  assert.equal(summarizeZoning(room.state).agriculture, 20);
  for (const { x, z } of area) assert.equal(room.state.grid[x][z].buildingId, field.id);

  assert.equal(room.placeBuilding('mayor', { x: 14, z: 14 }, BuildingType.ROAD_DIRT).success, false);
  assert.equal(paint(room, area.slice(1), 'greenhouse').success, false);
  assert.equal(paint(room, rectangle(11, 10, 4, 4), 'greenhouse').success, false);
  const { buildings: [greenhouse] } = paint(room, area, 'greenhouse');
  assert.equal(greenhouse.id, field.id);
  assert.equal(greenhouse.farm?.use, 'greenhouse');

  const saved = JSON.parse(JSON.stringify(room.state));
  for (const { x, z } of area) saved.grid[x][z].buildingId = null;
  const restored = new CityRoom('farm-test', 'Farm Town', 'mayor', 'Mayor', saved);
  assert.equal(restored.state.buildings.find(b => b.id === field.id)?.farm?.use, 'greenhouse');
  for (const { x, z } of area) assert.equal(restored.state.grid[x][z].buildingId, field.id);
  assert.ok(restored.demolishBuilding({ x: 14, z: 14 }).success);
  for (const { x, z } of area) assert.equal(restored.state.grid[x][z].buildingId, null);
});

test('bad farm strokes leave existing lots, treasury and farmland intact', () => {
  const room = town();
  const area = rectangle(11, 10, 4, 4);
  assert.ok(room.placeBuilding('mayor', { x: 10, z: 10 }, BuildingType.ROAD_DIRT).success);
  assert.ok(room.placeBuilding('mayor', { x: 14, z: 13 }, BuildingType.ZONE_RESIDENTIAL).success);
  const before = structuredClone(room.state);
  assert.equal(paint(room, area).success, false);
  assert.deepEqual(room.state, before);
  assert.ok(room.demolishBuilding({ x: 14, z: 13 }).success);
  room.state.grid[14][13].terrain = 'water';
  assert.match((quoteFarmParcel(room.state, area) as { reason: string }).reason, /water/i);
  delete room.state.grid[14][13].terrain;
  assert.equal(paint(room, area, 'cattle').success, false);
  room.state.resources.money = 1;
  assert.equal(paint(room, area, 'chicken').success, false);
  assert.equal(room.state.resources.money, 1);
  assert.equal(summarizeZoning(room.state).agriculture ?? 0, 0);
});

test('farm development, jobs, food, utility load and sales follow the operating parcel', () => {
  const room = town();
  const road = rectangle(0, 10, 11, 1);
  room.placeBuildings('mayor', { positions: road, type: BuildingType.ROAD_DIRT, orientation: 'EW' });
  const area = rectangle(11, 10, 5, 5);
  const { buildings: [field] } = paint(room, area);
  room.state.tick = 3;
  assert.deepEqual(processZoneGrowth(room.state).upgradedBuildings, [], 'unfinished roads do not open the farm');
  finishConstruction(room.state);
  assert.ok(processZoneGrowth(room.state).upgradedBuildings.includes(field.id));
  assert.equal(operatingCity(room.state).grid[15][14].buildingId, null);
  assert.equal(calculateLaborStats(room.state).agricultureJobs, 0);

  finishConstruction(room.state);
  const labor = calculateLaborStats(room.state);
  assert.equal(labor.agricultureJobs, getFarmJobs(field.farm!));
  assert.equal(labor.jobs, labor.agricultureJobs);
  assert.equal(labor.industrialJobs, 0);
  const output = getFarmOutput(room.state, field, evaluateCityUtilities(room.state));
  assert.ok(output > 0, 'unwatered fields produce a rain-fed crop');
  assert.equal(getFoodBalance(room.state, evaluateCityUtilities(room.state)).exports, output);
  assert.ok(calculateTaxBreakdown(room.state).agriculture > 0);
  room.state.resources.population = 20;
  assert.equal(getFoodBalance(room.state, evaluateCityUtilities(room.state)).localSales, 20);

  assert.ok(room.demolishBuilding({ x: 5, z: 10 }).success);
  assert.equal(getFoodBalance(room.state, evaluateCityUtilities(room.state)).exports, 0);
  assert.ok(getFoodBalance(room.state, evaluateCityUtilities(room.state)).produced > 0);

  const baseline = getBuildingUtilityProfile(field);
  for (const use of ['greenhouse', 'cattle', 'chicken'] as const) {
    const { buildings: [farm] } = paint(room, area, use);
    assert.equal(farm.farm?.use, use);
    room.state.tick += 3;
    assert.ok(processZoneGrowth(room.state).upgradedBuildings.includes(farm.id));
    finishConstruction(room.state);
    const profile = getBuildingUtilityProfile(farm);
    assert.ok(profile.powerDemandMW > baseline.powerDemandMW);
    assert.ok(profile.waterDemandM3 > baseline.waterDemandM3);
    assert.ok(profile.sewageOutputM3 > baseline.sewageOutputM3);
    assert.equal(calculateLaborStats(room.state).agricultureJobs, getFarmJobs(farm.farm!));
  }
  assert.ok(room.demolishBuilding({ x: 10, z: 10 }).success);
  assert.equal(getFoodBalance(room.state, evaluateCityUtilities(room.state)).produced, 0);
});
