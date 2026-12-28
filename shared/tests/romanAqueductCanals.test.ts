import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AQUEDUCT_TRUNK_RADIUS,
  BuildingType,
  WATER_CANAL_FARM_RADIUS,
  WATER_CANAL_RADIUS,
  WATER_PIPE_RADIUS,
  ZoneDensity,
  canPlaceBuilding,
  clearGridBuilding,
  createEmptyGrid,
  evaluateCityUtilities,
  findGridBuildingToDemolish,
  isBuildingAllowedInCulture,
  isBuildingAllowedInEra,
  isWaterConduit,
  planMaintenance,
  normalizeTownSettings,
  planTown,
  setGridBuilding,
  type CityState,
  type PlacedBuilding,
} from '../src/index.js';

function makeCity(eraRules?: CityState['eraRules'], size = 32): CityState {
  const grid = createEmptyGrid(size);
  // River along x = 1 so a Water Wheel / Pump Station on x = 2 has a natural shoreline water source.
  for (let z = 0; z < size; z++) grid[1][z].terrain = 'water';
  return {
    id: 'rome-test',
    name: 'Roma Test',
    ownerId: 'p1',
    grid,
    buildings: [],
    people: [],
    resources: {
      money: 500_000,
      income: 0,
      expenses: 0,
      population: 0,
      happiness: 75,
      demand: { residential: 50, commercial: 30, industrial: 20, agriculture: 30 },
    },
    clock: { gameTimeMs: 0, speed: 1, paused: false },
    tick: 0,
    eraRules,
  } as unknown as CityState;
}

function add(city: CityState, id: string, type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding {
  const b: PlacedBuilding = {
    id,
    type,
    position: { x, z },
    placedBy: 'p1',
    placedAt: 0,
    ...(type === BuildingType.ZONE_RESIDENTIAL ? { developmentLevel: 1, density: ZoneDensity.LOW } : {}),
    ...extra,
  };
  city.buildings.push(b);
  setGridBuilding(city.grid, b);
  return b;
}

test('era gating: UTILITY_WATER_CANAL is allowed only when rules.aqueducts is true', () => {
  assert.equal(isWaterConduit(BuildingType.UTILITY_WATER_PIPE), true);
  assert.equal(isWaterConduit(BuildingType.UTILITY_WATER_CANAL), true);
  assert.equal(isWaterConduit(BuildingType.UTILITY_SEWAGE_PIPE), false);

  assert.equal(isBuildingAllowedInEra(BuildingType.UTILITY_WATER_CANAL, { eraRules: { aqueducts: true } }), true);
  assert.equal(isBuildingAllowedInEra(BuildingType.UTILITY_WATER_CANAL, { eraRules: { aqueducts: false } }), false);
  assert.equal(isBuildingAllowedInEra(BuildingType.UTILITY_WATER_CANAL, null), false);

  assert.equal(isBuildingAllowedInCulture(BuildingType.UTILITY_WATER_CANAL, { rules: { aqueducts: true } }), true);
  assert.equal(isBuildingAllowedInCulture(BuildingType.UTILITY_WATER_CANAL, { rules: { aqueducts: false } }), false);
  assert.equal(isBuildingAllowedInCulture(BuildingType.UTILITY_WATER_CANAL, null), false);

  const modernCity = makeCity(undefined);
  assert.equal(
    canPlaceBuilding(modernCity.grid, { x: 6, z: 6 }, BuildingType.UTILITY_WATER_CANAL, modernCity.resources, true, modernCity.buildings, undefined, undefined, undefined, modernCity).valid,
    false,
  );
  const romanCity = makeCity({ aqueducts: true, requiresPower: false });
  assert.equal(
    canPlaceBuilding(romanCity.grid, { x: 6, z: 6 }, BuildingType.UTILITY_WATER_CANAL, romanCity.resources, true, romanCity.buildings, undefined, undefined, undefined, romanCity).valid,
    true,
  );
});

test('Main Aqueduct feeds Side Canal, with relaxed reach for housing (6) and fields (9)', () => {
  const city = makeCity({ aqueducts: true, requiresPower: false, requiresSewage: false }, 40);
  // Water Wheel on shoreline (x=2..3, z=10..11) -> Main Aqueduct (x=4..8, z=10) -> Side Canal splinter (x=8, z=11..14)
  add(city, 'pump', BuildingType.WATER_PUMP_STATION, 2, 10);
  for (let x = 4; x <= 8; x++) add(city, `aq-${x}`, BuildingType.UTILITY_WATER_PIPE, x, 10);
  for (let z = 11; z <= 14; z++) add(city, `canal-${z}`, BuildingType.UTILITY_WATER_CANAL, 8, z);

  // Housing at Chebyshev distance 6 from canal (x=8, z=14) -> x=14, z=14 (outside modern radius 3 & trunk radius 4)
  const nearHouse = add(city, 'house-in', BuildingType.ZONE_RESIDENTIAL, 8 + WATER_CANAL_RADIUS, 14);
  // Housing at Chebyshev distance 7 from canal -> x=15, z=14 (outside canal housing reach)
  const farHouse = add(city, 'house-out', BuildingType.ZONE_RESIDENTIAL, 8 + WATER_CANAL_RADIUS + 1, 14);

  // Farm parcel at Chebyshev distance 9 from canal (x=8, z=14) -> x=17, z=14 (inside extended farm reach 9)
  const nearFarm = add(city, 'farm-in', BuildingType.ZONE_AGRICULTURE, 8 + WATER_CANAL_FARM_RADIUS, 14, {
    developmentLevel: 1,
    farm: { use: 'crops', w: 4, d: 3 },
  });
  // Farm parcel at Chebyshev distance 10 from canal -> x=18, z=18 (outside farm reach)
  const farFarm = add(city, 'farm-out', BuildingType.ZONE_AGRICULTURE, 8 + WATER_CANAL_FARM_RADIUS + 1, 18, {
    developmentLevel: 1,
    farm: { use: 'crops', w: 4, d: 3 },
  });

  // Also test a disconnected Side Canal is dry
  const dryCanal = add(city, 'canal-dry', BuildingType.UTILITY_WATER_CANAL, 30, 30);

  const report = evaluateCityUtilities(city);
  assert.equal(report.waterPipeState.get('aq-8'), 'pressurized');
  assert.equal(report.waterPipeState.get('canal-14'), 'pressurized');
  assert.equal(report.waterPipeState.get(dryCanal.id), 'dry');

  assert.equal(report.buildings.get(nearHouse.id)?.watered, true, 'housing 6 tiles from Side Canal should be watered');
  assert.equal(report.buildings.get(farHouse.id)?.watered, false, 'housing 7 tiles from Side Canal should not be watered');
  assert.equal(report.buildings.get(nearFarm.id)?.waterState, 'supplied', 'field 9 tiles from Side Canal should be irrigated');
  assert.equal(report.buildings.get(nearFarm.id)?.watered, true, 'field 9 tiles from Side Canal should be irrigated');
  assert.equal(report.buildings.get(farFarm.id)?.waterState, 'unconnected', 'field 10 tiles from Side Canal should not be irrigated');
  assert.equal(report.buildings.get(farFarm.id)?.watered, false, 'field 10 tiles from Side Canal should not be irrigated');
});

test('modern water pipe coverage stays strictly at WATER_PIPE_RADIUS (3)', () => {
  const city = makeCity(undefined, 32);
  add(city, 'gen', BuildingType.ENERGY_SOLAR_FARM, 2, 14);
  add(city, 'pump', BuildingType.WATER_PUMP_STATION, 2, 10);
  add(city, 'pipe', BuildingType.UTILITY_WATER_PIPE, 4, 10);
  const inside = add(city, 'h-in', BuildingType.ZONE_RESIDENTIAL, 4 + WATER_PIPE_RADIUS, 10);
  const outside = add(city, 'h-out', BuildingType.ZONE_RESIDENTIAL, 4 + WATER_PIPE_RADIUS + 1, 10);

  const report = evaluateCityUtilities(city);
  assert.equal(report.buildings.get(inside.id)?.watered, true);
  assert.equal(report.buildings.get(outside.id)?.watered, false);
  assert.ok(AQUEDUCT_TRUNK_RADIUS > WATER_PIPE_RADIUS);
});

test('placement & bulldozing: Side Canal shares waterPipeId layer slot cleanly', () => {
  const city = makeCity({ aqueducts: true, requiresPower: false });
  const canal = add(city, 'c1', BuildingType.UTILITY_WATER_CANAL, 10, 10);
  assert.equal(city.grid[10][10].waterPipeId, 'c1');

  // Cannot stack a Main Aqueduct on top of an existing Side Canal
  const conflict = canPlaceBuilding(city.grid, { x: 10, z: 10 }, BuildingType.UTILITY_WATER_PIPE, city.resources, true, city.buildings, undefined, undefined, undefined, city);
  assert.equal(conflict.valid, false);

  // Demolishing on water layer targets the Side Canal
  const victim = findGridBuildingToDemolish(city.grid, city.buildings, { x: 10, z: 10 }, 'water');
  assert.equal(victim?.id, canal.id);
  clearGridBuilding(city.grid, canal);
  assert.equal(city.grid[10][10].waterPipeId, null);
});

test('townPlan uses Main Aqueduct trunk + Side Canal splinters in aqueduct eras', () => {
  const grid = createEmptyGrid();
  for (let z = 0; z < grid.length; z++) grid[2][z].terrain = 'water';
  const settings = normalizeTownSettings({ seed: 42, character: 'city', services: true });
  const plan = planTown(
    grid,
    settings,
    'rome',
    'p1',
    [],
    { eraRules: { aqueducts: true, requiresPower: false } },
  );
  const trunks = plan.buildings.filter(p => p.type === BuildingType.UTILITY_WATER_PIPE);
  const canals = plan.buildings.filter(p => p.type === BuildingType.UTILITY_WATER_CANAL);
  const roads = plan.buildings.filter(p => p.type.startsWith('road_'));

  assert.ok(trunks.length > 0, 'Roman town plan should include a Main Aqueduct trunk');
  assert.ok(canals.length > 0, 'Roman town plan should splinter Side Canals off the trunk');
  assert.ok(trunks.length < roads.length / 2, 'Main Aqueduct should not cover every road tile');

  // Modern town plan uses only UTILITY_WATER_PIPE and zero Side Canals
  const modernPlan = planTown(
    createEmptyGrid(),
    settings,
    'mod',
    'p1',
    [],
    {},
  );
  assert.equal(modernPlan.buildings.filter(p => p.type === BuildingType.UTILITY_WATER_CANAL).length, 0);
});

test('autoMaintain splinters Side Canals from an existing Main Aqueduct in aqueduct eras', () => {
  const city = makeCity({ aqueducts: true, requiresPower: false, requiresSewage: false }, 36);
  add(city, 'pump', BuildingType.WATER_PUMP_STATION, 2, 10);
  for (let x = 4; x <= 7; x++) add(city, `aq-${x}`, BuildingType.UTILITY_WATER_PIPE, x, 10);
  // Outlying Roman housing block that needs water extended to it
  add(city, 'h1', BuildingType.ZONE_RESIDENTIAL, 18, 18);
  add(city, 'h2', BuildingType.ZONE_RESIDENTIAL, 19, 18);

  const plan = planMaintenance(city, { budget: 200_000, categories: ['water'] });
  const placedCanals = plan.actions.filter(a => a.kind === 'place' && a.type === BuildingType.UTILITY_WATER_CANAL);
  const placedTrunks = plan.actions.filter(a => a.kind === 'place' && a.type === BuildingType.UTILITY_WATER_PIPE);

  assert.ok(placedCanals.length > 0, 'autoMaintain should extend water with Side Canals in aqueduct eras');
  assert.equal(placedTrunks.length, 0, 'autoMaintain should not add tall Main Aqueducts when extending an existing trunk');
});
