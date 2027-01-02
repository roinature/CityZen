import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILDING_DEFS, BuildingType, createEmptyGrid, calculateExpenseBreakdown, evaluateCityUtilities, isBuildingAllowedInCulture, isBuildingAllowedInEra, ZoneDensity,
} from '../dist/index.js';
import { finishConstruction } from './finishConstruction.ts';
import { CityRoom } from '../dist/sim/CityRoom.js';
import { FUEL_COST } from '../dist/constants/money.js';

const DIESEL = BuildingType.ENERGY_DIESEL_GENERATOR, COAL = BuildingType.ENERGY_COAL_PLANT;
const mw = (type: BuildingType) => BUILDING_DEFS[type].effects.powerGenerationMW!;

test('a diesel generator is a cheap way in, but dear to run', () => {
  assert.ok(BUILDING_DEFS[DIESEL].cost < BUILDING_DEFS[COAL].cost / 20);
  assert.ok(BUILDING_DEFS[DIESEL].cost < BUILDING_DEFS[BuildingType.ENERGY_WIND_TURBINE].cost);
  assert.ok(mw(DIESEL) < mw(COAL) / 20);
  assert.ok(FUEL_COST.diesel > 2 * FUEL_COST.coal);
});

test('an era has diesel only if it has coal', () => {
  const ancient = { disabledBuildings: [COAL] }, steam = { disabledBuildings: [BuildingType.ENERGY_NUCLEAR_PLANT] };
  for (const allowed of [isBuildingAllowedInEra, isBuildingAllowedInCulture]) {
    assert.equal(allowed(DIESEL, ancient), false);
    assert.equal(allowed(DIESEL, steam), true);
    assert.equal(allowed(DIESEL, { disabledBuildings: [DIESEL] }), false);
    assert.equal(allowed(DIESEL, null), true);
  }
  assert.equal(isBuildingAllowedInCulture(DIESEL, { buildingOverrides: { [COAL]: { disabled: true } } }), false);
});

test('a diesel generator lights the homes beside it, and burns fuel to do it', () => {
  const room = new CityRoom('c', 'Lamps', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.unlimitedMoney = true;
  room.addPlayer('p1', 'Mayor');
  for (let x = 20; x < 24; x++) room.placeBuilding('p1', { x, z: 20 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  for (const b of room.state.buildings) Object.assign(b, { developmentLevel: 1, developedAt: 0 }); // Empty lots draw nothing.
  finishConstruction(room.state);
  assert.ok(evaluateCityUtilities(room.state).summary.unpoweredBuildings > 0);
  assert.ok(room.placeBuilding('p1', { x: 24, z: 20 }, DIESEL).success);
  finishConstruction(room.state);
  const { summary } = evaluateCityUtilities(room.state);
  assert.equal(summary.unpoweredBuildings, 0);
  assert.equal(summary.powerGenerationMW, mw(DIESEL));

  // A wind turbine in its place costs its own upkeep and no fuel.
  room.state.resources.population = 40;
  const diesel = calculateExpenseBreakdown(room.state).total;
  const plant = room.state.buildings.find(b => b.type === DIESEL)!;
  plant.type = BuildingType.ENERGY_WIND_TURBINE;
  const wind = calculateExpenseBreakdown(room.state).total;
  const upkeep = (type: BuildingType) => BUILDING_DEFS[type].effects.maintenance!;
  assert.ok(diesel - wind > upkeep(DIESEL) - upkeep(BuildingType.ENERGY_WIND_TURBINE));
});
