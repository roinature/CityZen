import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BuildingType, CROP_SEASONS, FARM_FREIGHT_CAPACITY, getCropSeason, simulateCityTick, CityRoom, buildingFootprint, calculateLaborStats, calculateTaxBreakdown,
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
  const { buildings: [field], success } = paint(room, area);
  assert.ok(success);
  assert.deepEqual(buildingFootprint(field), { x: 11, z: 10, w: 4, d: 5 });
  assert.equal(field.farm?.use, 'crops');
  assert.equal(room.state.resources.money, funds - getFarmCost(field.farm!));
  assert.equal(room.state.buildings.length, 1, 'isolated parcels can be drawn without automatic streets');
  room.state.tick += 3;
  assert.deepEqual(processZoneGrowth(room.state).upgradedBuildings, []);
  assert.ok(room.placeBuilding('mayor', { x: 10, z: 14 }, BuildingType.ROAD_DIRT).success);
  assert.deepEqual(processZoneGrowth(room.state).upgradedBuildings, [], 'unfinished frontage does not activate the farm');
  finishConstruction(room.state);
  assert.deepEqual(processZoneGrowth(room.state).upgradedBuildings, [field.id]);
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
  assert.equal(calculateLaborStats(room.state).agricultureJobs, 0);
  assert.ok(room.placeBuilding('mayor', { x: 10, z: 10 }, BuildingType.ROAD_DIRT).success);
  finishConstruction(room.state);
  assert.ok(getFoodBalance(room.state, evaluateCityUtilities(room.state)).produced > 0);
  assert.ok(calculateLaborStats(room.state).agricultureJobs > 0);
});


test('crop yields follow the four seasons and outdoor fields resume after winter', () => {
  const room = town();
  assert.ok(room.placeBuilding('mayor', { x: 10, z: 10 }, BuildingType.ROAD_DIRT).success);
  const area = rectangle(11, 10, 5, 5);
  const { buildings: [field] } = paint(room, area);
  room.state.tick = 3;
  finishConstruction(room.state);
  processZoneGrowth(room.state);
  finishConstruction(room.state);
  const report = evaluateCityUtilities(room.state);
  const yields = [0, 92, 183, 274, 365].map(day => {
    room.state.clock.gameDay = day;
    return getFarmOutput(room.state, field, report);
  });
  assert.deepEqual([0, 92, 183, 274, 365].map(getCropSeason), ['spring', 'summer', 'autumn', 'winter', 'spring']);
  assert.ok(yields[0] < yields[1] && yields[1] < yields[2]);
  assert.equal(yields[3], 0);
  assert.equal(yields[4], yields[0]);
  assert.equal(getFarmJobs(field.farm!), calculateLaborStats(room.state).agricultureJobs);
  assert.equal(CROP_SEASONS.autumn.stage, 'Harvest');

  const { buildings: [greenhouse] } = paint(room, area, 'greenhouse');
  room.state.tick += 3;
  processZoneGrowth(room.state);
  finishConstruction(room.state);
  const indoor = evaluateCityUtilities(room.state);
  const spring = getFarmOutput(room.state, greenhouse, indoor);
  room.state.clock.gameDay = 290;
  assert.ok(spring > 0);
  assert.equal(getFarmOutput(room.state, greenhouse, indoor), spring);
});

test('freight yards load only reachable surplus, up to their shared rail capacity', () => {
  const room = town();
  room.state.clock.gameDay = 200;
  room.state.resources.money = 50_000_000;
  const rail = (start: number, end: number) => room.placeBuildings('mayor', {
    positions: rectangle(start, 20, end - start + 1, 1), type: BuildingType.RAIL_TRACK, orientation: 'EW',
  });
  const road = (start: number, end: number) => room.placeBuildings('mayor', {
    positions: rectangle(start, 22, end - start + 1, 1), type: BuildingType.ROAD_DIRT, orientation: 'EW',
  });
  assert.ok(rail(1, 20).success);
  assert.ok(road(10, 31).success);
  assert.ok(room.placeBuilding('mayor', { x: 17, z: 20 }, BuildingType.RAIL_FREIGHT_YARD, undefined, 'EW').success);
  const yard = room.state.buildings.find(b => b.type === BuildingType.RAIL_FREIGHT_YARD)!;
  assert.ok(paint(room, rectangle(11, 23, 12, 12)).success);
  assert.ok(paint(room, rectangle(24, 23, 8, 10)).success);
  room.state.tick += 3;
  finishConstruction(room.state);
  processZoneGrowth(room.state);
  finishConstruction(room.state);
  const balance = () => getFoodBalance(room.state, evaluateCityUtilities(room.state));
  assert.ok(balance().produced > FARM_FREIGHT_CAPACITY);
  assert.equal(balance().railExports, 0, 'internal tracks cannot export');
  assert.ok(rail(0, 0).success);
  assert.equal(balance().railExports, 0, 'track under construction cannot carry freight');
  finishConstruction(room.state);
  const connected = balance();
  assert.equal(connected.railExports, FARM_FREIGHT_CAPACITY);
  assert.equal(connected.roadExports, 0, 'an inland road can feed an export yard');
  assert.deepEqual(connected.freightYards[0], {
    id: yard.id, roadAccess: true, outboundTrack: true, capacity: FARM_FREIGHT_CAPACITY, shipped: FARM_FREIGHT_CAPACITY,
  });
  assert.ok(calculateTaxBreakdown(room.state).agriculture > 0);
  assert.deepEqual(simulateCityTick(room.state).resources.farmShipments, [{ yardId: yard.id, units: FARM_FREIGHT_CAPACITY }]);

  room.state.resources.population = connected.produced - 30;
  assert.ok(road(0, 9).success);
  finishConstruction(room.state);
  assert.equal(balance().railExports, 30, 'the town buys food before any export');
  assert.equal(balance().roadExports, 0, 'rail and road cannot export the same food');
  room.state.resources.population = 0;
  const multimodal = balance();
  assert.equal(multimodal.exports, multimodal.produced);
  assert.equal(multimodal.roadExports, multimodal.produced - FARM_FREIGHT_CAPACITY, 'roads can ship beyond the yard capacity');

  assert.ok(room.demolishBuilding({ x: 17, z: 22 }).success);
  assert.ok(room.demolishBuilding({ x: 18, z: 22 }).success);
  assert.ok(room.demolishBuilding({ x: 19, z: 22 }).success);
  assert.equal(balance().railExports, 0, 'a yard with no link to the farms stops shipping');
  assert.equal(balance().freightYards[0].roadAccess, false);
});
