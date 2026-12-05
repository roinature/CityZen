import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  UTILITY_EXPORT_PRICE,
  calculateUtilityExports,
  createEmptyGrid,
  evaluateCityUtilities,
  findUtilityNeighbors,
  getEffectiveSize,
  getNeighborUtilityDemand,
  getUtilityEdgeCells,
  simulateCityTick,
  type CityState,
  type PlacedBuilding,
  type UtilityNeighbor,
  type WorldCityEntry,
} from '../dist/index.js';

let seq = 0;
function put(state: CityState, type: BuildingType, x: number, z: number): PlacedBuilding {
  const b: PlacedBuilding = { id: `b${seq++}`, type, position: { x, z }, placedBy: 'p1', placedAt: 0 };
  state.buildings.push(b);
  return b;
}

function cleanState(): CityState {
  const room = new CityRoom('c-exp', 'Sellerton', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10_000;
  room.state.clock.speed = 1;
  return room.state;
}

/** A coal plant on the east side with a power line running to the east map edge. */
function powerToEastEdge(state: CityState): void {
  const size = state.grid.length;
  const { w } = getEffectiveSize(BuildingType.ENERGY_COAL_PLANT);
  const plantX = size - 6 - w;
  put(state, BuildingType.ENERGY_COAL_PLANT, plantX, 20);
  for (let x = plantX + w; x < size; x++) put(state, BuildingType.UTILITY_POWER_LINE, x, 20);
}

const east = (population: number): UtilityNeighbor =>
  ({ cityId: 'n-east', name: 'Eastbury', direction: 'east', population });

test('spare power is sold to a town across the edge the power line reaches', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);

  const result = calculateUtilityExports(state, report, [east(100)]);
  const want = getNeighborUtilityDemand('power', 100);
  assert.equal(result.deals.length, 1);
  assert.equal(result.deals[0].kind, 'power');
  assert.equal(result.deals[0].cityName, 'Eastbury');
  assert.equal(result.deals[0].amount, Math.round(want * 10) / 10);
  assert.equal(result.income, Math.round(want * UTILITY_EXPORT_PRICE.power * 100) / 100);
});

test('nothing is sold without a line on the edge facing the town', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);

  const west: UtilityNeighbor = { cityId: 'n-west', name: 'Westham', direction: 'west', population: 100 };
  assert.deepEqual(calculateUtilityExports(state, report, [west]).deals, []);
  assert.deepEqual(calculateUtilityExports(state, report, []).deals, []);

  // Stop the line short of the edge: no connection, no sale.
  state.buildings = state.buildings.filter(b =>
    !(b.type === BuildingType.UTILITY_POWER_LINE && b.position.x >= state.grid.length - 4));
  const cut = evaluateCityUtilities(state);
  assert.deepEqual(calculateUtilityExports(state, cut, [east(100)]).deals, []);
});

test('a big town buys only the spare capacity, never the city\'s own supply', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const spare = report.networks.power.capacity[0] - report.networks.power.demand[0];
  assert.ok(spare > 0);

  const result = calculateUtilityExports(state, report, [east(100_000)]);
  assert.equal(result.deals.length, 1);
  assert.equal(result.deals[0].amount, Math.round(spare * 10) / 10);
  assert.ok(result.deals[0].amount < result.deals[0].neighborDemand);
});

test('sewage treatment is sold through a sewer pipe on the edge', () => {
  const state = cleanState();
  const size = state.grid.length;
  const { w } = getEffectiveSize(BuildingType.WATER_SEWAGE_PLANT);
  const x0 = size - 4 - w;
  put(state, BuildingType.WATER_SEWAGE_PLANT, x0, 30);
  for (let x = x0 + w; x < size; x++) put(state, BuildingType.UTILITY_SEWAGE_PIPE, x, 30);

  const report = evaluateCityUtilities(state);
  const result = calculateUtilityExports(state, report, [east(200)]);
  const sewage = result.deals.find(d => d.kind === 'sewage');
  assert.ok(sewage, 'expected a sewage deal');
  assert.ok(sewage.income > 0);
});

test('the tick pays the sale into the treasury and records it', () => {
  const state = cleanState();
  powerToEastEdge(state);

  const without = simulateCityTick(structuredClone(state));
  const withSale = simulateCityTick(structuredClone(state), { neighbors: [east(100)] });

  assert.equal(without.resources.utilityExports?.income, 0);
  const income = withSale.resources.utilityExports?.income ?? 0;
  assert.ok(income > 0);
  assert.equal(
    Math.round((withSale.resources.money - without.resources.money) * 100) / 100,
    income,
  );
});

test('neighbours are the towns on the four adjacent world plots', () => {
  const entry = (cityId: string, wx: number, wz: number, population = 50): WorldCityEntry => ({
    cityId, ownerId: 'o', ownerName: 'O', name: cityId, position: { wx, wz }, population, happiness: 50,
  });
  const cities = [
    entry('me', 5, 5),
    entry('n', 5, 4),
    entry('s', 5, 6),
    entry('e', 6, 5),
    entry('w', 4, 5),
    entry('diag', 6, 6),
    entry('far', 7, 5),
  ];
  const found = findUtilityNeighbors('me', cities);
  const byId = Object.fromEntries(found.map(n => [n.cityId, n.direction]));
  assert.deepEqual(byId, { n: 'north', s: 'south', e: 'east', w: 'west' });
});

test('edge cells list each service crossing once, at the right position along the edge', () => {
  const state = cleanState();
  const size = state.grid.length;
  powerToEastEdge(state);
  put(state, BuildingType.UTILITY_WATER_PIPE, 7, 0);
  put(state, BuildingType.UTILITY_SEWAGE_PIPE, 0, 9);
  put(state, BuildingType.UTILITY_SEWAGE_PIPE, 1, 9); // not on the edge

  const cells = getUtilityEdgeCells(state.buildings, size);
  assert.deepEqual(
    cells.map(c => `${c.kind}:${c.direction}:${c.along}`).sort(),
    ['power:east:20', 'sewage:west:9', 'water:north:7'],
  );
});
