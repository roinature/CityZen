import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILDING_DEFS, BuildingType, calculateExpenseBreakdown, calculateTaxBreakdown, createEmptyGrid, evaluateCityUtilities, getUtilityWarnings, isBuildingAllowedInCulture,
  isBuildingAllowedInEra, MaslowNeed, ZoneDensity, type CultureEraRules,
} from '../dist/index.js';
import { finishConstruction } from './finishConstruction.ts';
import { calculateCityMaslowCapacity } from '../dist/logic/maslow.js';
import { CityRoom } from '../dist/sim/CityRoom.js';

const DYNAMO = BuildingType.ENERGY_STEAM_DYNAMO;
const FRONTIER: CultureEraRules = { requiresPower: false, optionalPower: true, requiresWater: false, requiresSewage: false };

/** A row of homes at x = 20..23, with more far from it at x = 60. */
function frontierTown(rules = FRONTIER, density = ZoneDensity.LOW) {
  const room = new CityRoom('c', 'Deadwood', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.eraRules = rules;
  room.unlimitedMoney = true;
  room.addPlayer('p1', 'Mayor');
  for (const x of [20, 21, 22, 23, 60]) assert.ok(room.placeBuilding('p1', { x, z: 20 }, BuildingType.ZONE_RESIDENTIAL, density).success);
  for (const b of room.state.buildings) Object.assign(b, { developmentLevel: 1, developedAt: 0 });
  room.state.resources.population = 40;
  finishConstruction(room.state);
  return room;
}
const build = (room: CityRoom) => {
  const placed = room.placeBuilding('p1', { x: 24, z: 20 }, DYNAMO);
  finishConstruction(room.state);
  return placed;
};

test('only an era of optional electricity has the steam dynamo', () => {
  for (const [rules, allowed] of [[FRONTIER, true], [{ requiresPower: false }, false], [{}, false]] as const) {
    assert.equal(isBuildingAllowedInEra(DYNAMO, { eraRules: rules }), allowed);
    assert.equal(isBuildingAllowedInCulture(DYNAMO, { rules }), allowed);
  }
  assert.equal(isBuildingAllowedInCulture(DYNAMO, null), false);
  assert.equal(build(frontierTown({ requiresPower: false })).success, false);
});

test('a town without a dynamo is none the worse for it', () => {
  const optional = evaluateCityUtilities(frontierTown().state), never = evaluateCityUtilities(frontierTown({ ...FRONTIER, optionalPower: false }).state);
  const { electrifiedBuildings, ...summary } = optional.summary;
  assert.equal(electrifiedBuildings, 0);
  assert.deepEqual(summary, never.summary);
  assert.deepEqual([...optional.buildings.values()].map(b => b.efficiency), [...never.buildings.values()].map(b => b.efficiency));
  assert.deepEqual(optional.cellFlags, never.cellFlags, 'new lots are built on as fast');
  assert.deepEqual(getUtilityWarnings(optional.summary), {});
});

test('a dynamo lights what its grid reaches, pleases the town and burns fuel', () => {
  const room = frontierTown();
  assert.ok(build(room).success);
  const { summary, buildings } = evaluateCityUtilities(room.state);
  assert.equal(summary.electrifiedBuildings, 4);
  assert.equal(summary.unpoweredBuildings, 0);
  const far = room.state.buildings.find(b => b.position.x === 60)!;
  assert.equal(buildings.get(far.id)!.powerState, 'not_needed');
  assert.equal(buildings.get(far.id)!.efficiency, 1);

  const comfort = calculateCityMaslowCapacity(room.state);
  assert.ok(comfort[MaslowNeed.ESTEEM].totalCapacity > 0 && comfort[MaslowNeed.SAFETY].totalCapacity > 0);

  const lit = calculateExpenseBreakdown(room.state).total;
  room.state.eraRules = { ...FRONTIER, optionalPower: false };
  assert.ok(lit > calculateExpenseBreakdown(room.state).total, 'using the current costs fuel and delivery');
});

test('a dynamo with too much asked of it harms nobody', () => {
  const room = frontierTown(FRONTIER, ZoneDensity.HIGH);
  for (let x = 20; x < 24; x++) for (let z = 21; z < 27; z++) room.placeBuilding('p1', { x, z }, BuildingType.ZONE_INDUSTRIAL, ZoneDensity.HIGH);
  for (const b of room.state.buildings) Object.assign(b, { developmentLevel: 3, developedAt: 0 });
  assert.ok(build(room).success);
  const { summary, buildings } = evaluateCityUtilities(room.state);
  assert.ok(summary.powerDemandMW > summary.powerGenerationMW);
  assert.ok(summary.electrifiedBuildings! > 0 && summary.electrifiedBuildings! < summary.poweredBuildings);
  assert.equal(summary.unpoweredBuildings + summary.brownoutBuildings, 0);
  for (const b of buildings.values()) assert.equal(b.efficiency, 1);
  assert.ok(BUILDING_DEFS[DYNAMO].cost < BUILDING_DEFS[BuildingType.ENERGY_DIESEL_GENERATOR].cost);
});

test('only those who use electricity are billed for it', () => {
  const bills = (room: CityRoom) => calculateTaxBreakdown(room.state).utilityBills;
  const dry = { requiresPower: false, requiresWater: true, requiresSewage: true };
  // No pipes either, so nobody here has anything to pay for.
  assert.equal(bills(frontierTown(dry)), 0);

  const room = frontierTown({ ...dry, optionalPower: true });
  assert.equal(bills(room), 0);
  assert.ok(build(room).success);
  const four = bills(room);
  assert.ok(four > 0, 'the lit homes pay');
  assert.ok(room.placeBuilding('p1', { x: 59, z: 20 }, DYNAMO).success);
  finishConstruction(room.state);
  assert.ok(bills(room) > four, 'and so does the far one once it is lit');
});

test('an era without sewers sends no sewer bills', () => {
  const bills = (requiresSewage: boolean) => {
    const room = frontierTown({ requiresPower: false, requiresWater: false, requiresSewage });
    return calculateTaxBreakdown(room.state);
  };
  assert.equal(bills(false).utilityBills, bills(true).utilityBills, 'no sewers, or none built: nothing to pay either way');
});
