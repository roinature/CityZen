import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  CityRoom,
  UTILITY_CONTRACT_MAX_PRICE_RATIO,
  UTILITY_CONTRACT_SHORTFALL_PENALTY,
  UTILITY_EXPORT_PRICE,
  WASTE_PER_RESIDENT,
  WASTE_PER_TRUCK,
  calculateUtilityExports,
  calculateWasteBalance,
  createEmptyGrid,
  evaluateCityUtilities,
  findUtilityNeighbors,
  getBuyerAppetite,
  getBuyerDemandAtPrice,
  getEffectiveSize,
  getNeighborUtilityDemand,
  getUtilityEdgeCells,
  quoteUtilityContract,
  simulateCityTick,
  type CityState,
  type PlacedBuilding,
  type UtilityContract,
  type UtilityExportKind,
  type UtilityNeighbor,
  type WorldCityEntry,
} from '../dist/index.js';

let seq = 0;
function put(state: CityState, type: BuildingType, x: number, z: number): PlacedBuilding {
  const b: PlacedBuilding = { id: `b${seq++}`, type, position: { x, z }, placedBy: 'p1', placedAt: 0 };
  state.buildings.push(b);
  return b;
}

function cleanRoom(): CityRoom {
  const room = new CityRoom('c-exp', 'Sellerton', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 10_000;
  room.state.resources.population = 0;
  room.state.clock.speed = 1;
  return room;
}

const cleanState = (): CityState => cleanRoom().state;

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

let contractSeq = 0;
function contract(
  kind: UtilityExportKind,
  amount: number,
  price = UTILITY_EXPORT_PRICE[kind],
  cityId = 'n-east',
  signedAtTick = 0,
): UtilityContract {
  return { id: `k${contractSeq++}`, kind, cityId, cityName: 'Eastbury', amount, price, signedAtTick };
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const r2 = (n: number) => Math.round(n * 100) / 100;

test('nothing is sold without a contract', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const result = calculateUtilityExports(state, report, [east(100)]);
  assert.deepEqual(result.deals, []);
  assert.equal(result.income, 0);
});

test('a contract delivers its amount at the agreed price through a line on the facing edge', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const want = getNeighborUtilityDemand('power', 100);
  const amount = r4(want / 2);

  const result = calculateUtilityExports(state, report, [east(100)], [contract('power', amount)]);
  assert.equal(result.deals.length, 1);
  const deal = result.deals[0];
  assert.equal(deal.status, 'delivering');
  assert.equal(deal.cityName, 'Eastbury');
  assert.equal(deal.direction, 'east');
  assert.equal(deal.amount, amount);
  assert.equal(deal.penalty, 0);
  assert.equal(result.income, r2(amount * UTILITY_EXPORT_PRICE.power));
});

test('the buyer takes less as the price rises, and nothing at the price ceiling', () => {
  const market = UTILITY_EXPORT_PRICE.power;
  assert.equal(getBuyerAppetite('power', market), 1);
  assert.ok(getBuyerAppetite('power', market / 2) > 1, 'cheaper than market, the town buys more');
  assert.ok(getBuyerAppetite('power', market * 1.5) < 1);
  assert.equal(getBuyerAppetite('power', market * UTILITY_CONTRACT_MAX_PRICE_RATIO), 0);

  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const pricey = market * 2;
  const wants = getBuyerDemandAtPrice('power', 100, pricey);
  const result = calculateUtilityExports(state, report, [east(100)], [contract('power', 10_000, pricey)]);
  const deal = result.deals[0];
  assert.equal(deal.status, 'buyer-limited');
  assert.equal(deal.amount, r4(wants));
  assert.equal(deal.penalty, 0, 'what the buyer does not order is not a shortfall');

  const tooPricey = calculateUtilityExports(state, report, [east(100)],
    [contract('power', 10, market * UTILITY_CONTRACT_MAX_PRICE_RATIO)]);
  assert.equal(tooPricey.deals[0].status, 'no-buyer');
  assert.equal(tooPricey.income, 0);
});

test('only spare capacity is sold, and the shortfall costs a penalty', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const spare = report.networks.power.capacity[0] - report.networks.power.demand[0];
  assert.ok(spare > 0);

  // A huge town wants far more than the spare; the contract asks for spare + 10.
  const price = UTILITY_EXPORT_PRICE.power;
  const result = calculateUtilityExports(state, report, [east(1_000_000)], [contract('power', spare + 10, price)]);
  const deal = result.deals[0];
  assert.equal(deal.status, 'short');
  assert.equal(deal.amount, r4(spare));
  assert.equal(deal.penalty, r2(10 * price * UTILITY_CONTRACT_SHORTFALL_PENALTY));
  assert.equal(result.penalties, deal.penalty);
  assert.equal(result.income, r2(deal.income - deal.penalty));
});

test('a contract whose line no longer reaches the edge delivers nothing and pays the penalty', () => {
  const state = cleanState();
  powerToEastEdge(state);
  state.buildings = state.buildings.filter(b =>
    !(b.type === BuildingType.UTILITY_POWER_LINE && b.position.x >= state.grid.length - 4));
  const report = evaluateCityUtilities(state);

  const result = calculateUtilityExports(state, report, [east(100)], [contract('power', 5)]);
  assert.equal(result.deals[0].status, 'no-connection');
  assert.equal(result.deals[0].amount, 0);
  assert.ok(result.deals[0].penalty > 0);
  assert.ok(result.income < 0);
});

test('a contract with a town that is no longer next door does nothing', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const result = calculateUtilityExports(state, report, [], [contract('power', 5)]);
  assert.equal(result.deals[0].status, 'no-town');
  assert.equal(result.income, 0);
});

test('contracts share spare capacity oldest first and never sell it twice', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const spare = report.networks.power.capacity[0] - report.networks.power.demand[0];
  const north: UtilityNeighbor = { cityId: 'n-north', name: 'Northam', direction: 'north', population: 1_000_000 };
  // Power the north edge from the same plant so both contracts draw on one network.
  const { w } = getEffectiveSize(BuildingType.ENERGY_COAL_PLANT);
  const plantX = state.grid.length - 6 - w;
  for (let z = 0; z < 20; z++) put(state, BuildingType.UTILITY_POWER_LINE, plantX - 1, z);
  put(state, BuildingType.UTILITY_POWER_LINE, plantX - 1, 20);
  const joined = evaluateCityUtilities(state);
  const joinedSpare = joined.networks.power.capacity[0] - joined.networks.power.demand[0];
  assert.ok(joinedSpare > 0 && Math.abs(joinedSpare - spare) < spare);

  const first = contract('power', joinedSpare, undefined, 'n-east', 1);
  const second = { ...contract('power', joinedSpare, undefined, 'n-north', 2), cityName: 'Northam' };
  const result = calculateUtilityExports(state, joined, [east(1_000_000), north], [second, first]);
  const byCity = Object.fromEntries(result.deals.map(d => [d.cityId, d]));
  assert.equal(byCity['n-east'].amount, r4(joinedSpare), 'the older contract is served first');
  assert.equal(byCity['n-north'].amount, 0);
  assert.equal(byCity['n-north'].status, 'short');
});

test('sewage treatment is sold through a sewer pipe on the edge', () => {
  const state = cleanState();
  const size = state.grid.length;
  const { w } = getEffectiveSize(BuildingType.WATER_SEWAGE_PLANT);
  const x0 = size - 4 - w;
  put(state, BuildingType.WATER_SEWAGE_PLANT, x0, 30);
  for (let x = x0 + w; x < size; x++) put(state, BuildingType.UTILITY_SEWAGE_PIPE, x, 30);

  const report = evaluateCityUtilities(state);
  const result = calculateUtilityExports(state, report, [east(200)], [contract('sewage', 2)]);
  const sewage = result.deals.find(d => d.kind === 'sewage');
  assert.ok(sewage, 'expected a sewage deal');
  assert.equal(sewage.status, 'delivering');
  assert.ok(sewage.income > 0);
});

test('waste collection is sold over a road on the edge, from spare truck capacity', () => {
  const state = cleanState();
  const size = state.grid.length;
  const { w } = getEffectiveSize(BuildingType.WATER_SEWAGE_PLANT);
  const x0 = size - 4 - w;
  put(state, BuildingType.WATER_SEWAGE_PLANT, x0, 30);
  state.resources.population = 500;

  const balance = calculateWasteBalance(state);
  assert.equal(balance.capacity, 2 * WASTE_PER_TRUCK, 'a sewage plant runs two sanitation trucks by default');
  assert.equal(balance.generated, 500 * WASTE_PER_RESIDENT);
  const spare = balance.capacity - balance.generated;

  // No road to the edge yet: nothing reaches the town.
  let report = evaluateCityUtilities(state);
  let result = calculateUtilityExports(state, report, [east(200)], [contract('waste', 0.02)]);
  assert.equal(result.deals[0].status, 'no-connection');

  for (let x = x0 + w; x < size; x++) put(state, BuildingType.ROAD_STREET, x, 32);
  report = evaluateCityUtilities(state);
  result = calculateUtilityExports(state, report, [east(200)], [contract('waste', 0.02)]);
  assert.equal(result.deals[0].status, 'delivering');
  assert.equal(result.deals[0].amount, 0.02);
  assert.equal(result.waste?.capacity, balance.capacity);

  result = calculateUtilityExports(state, report, [east(1_000_000)], [contract('waste', spare + 4)]);
  assert.equal(result.deals[0].amount, r4(spare));
  assert.equal(result.deals[0].status, 'short');
});

test('the tick pays contract income into the treasury and records it', () => {
  const state = cleanState();
  powerToEastEdge(state);
  state.resources.utilityContracts = [contract('power', 0.08)];

  const without = simulateCityTick(structuredClone(state));
  const withSale = simulateCityTick(structuredClone(state), { neighbors: [east(100)] });

  assert.equal(without.resources.utilityExports?.deals[0].status, 'no-town');
  assert.equal(without.resources.utilityExports?.income, 0);
  const income = withSale.resources.utilityExports?.income ?? 0;
  assert.equal(income, r2(0.08 * UTILITY_EXPORT_PRICE.power));
  assert.equal(r2(withSale.resources.money - without.resources.money), income);
});

test('a quote counts only the spare left after the city\'s other contracts', () => {
  const state = cleanState();
  powerToEastEdge(state);
  const report = evaluateCityUtilities(state);
  const spare = report.networks.power.capacity[0] - report.networks.power.demand[0];
  const north: UtilityNeighbor = { cityId: 'n-north', name: 'Northam', direction: 'north', population: 1_000_000 };
  const neighbors = [east(100), north];

  const free = quoteUtilityContract(state, report, east(100), neighbors, 'power', UTILITY_EXPORT_PRICE.power);
  assert.equal(free.connected, true);
  assert.equal(free.available, r4(spare));
  assert.equal(free.marketDemand, r4(getNeighborUtilityDemand('power', 100)));

  // Another town's contract on the same network takes 10 MW first.
  state.resources.utilityContracts = [{ ...contract('power', 10, undefined, 'n-north'), cityName: 'Northam' }];
  const { w } = getEffectiveSize(BuildingType.ENERGY_COAL_PLANT);
  const plantX = state.grid.length - 6 - w;
  for (let z = 0; z <= 20; z++) put(state, BuildingType.UTILITY_POWER_LINE, plantX - 1, z);
  const joined = evaluateCityUtilities(state);
  const joinedSpare = joined.networks.power.capacity[0] - joined.networks.power.demand[0];
  const shared = quoteUtilityContract(state, joined, east(100), neighbors, 'power', UTILITY_EXPORT_PRICE.power);
  assert.equal(shared.available, r4(joinedSpare - 10));

  // Amending the east contract does not count its own current share against it.
  state.resources.utilityContracts.push(contract('power', 7));
  const amend = quoteUtilityContract(state, joined, east(100), neighbors, 'power', UTILITY_EXPORT_PRICE.power);
  assert.equal(amend.available, r4(joinedSpare - 10));

  const west: UtilityNeighbor = { cityId: 'n-west', name: 'Westham', direction: 'west', population: 100 };
  const cut = quoteUtilityContract(state, joined, west, [...neighbors, west], 'power', UTILITY_EXPORT_PRICE.power);
  assert.equal(cut.connected, false);
  assert.equal(cut.available, 0);
});

test('the room signs, amends and cancels contracts, and refuses bad terms', () => {
  const room = cleanRoom();
  const signed = room.signUtilityContract('water', 'n-east', 'Eastbury', 40, 0.012);
  assert.equal(signed.success, true);
  assert.equal(room.state.resources.utilityContracts?.length, 1);
  const id = room.state.resources.utilityContracts![0].id;

  // Signing again for the same service and town amends the one contract.
  assert.equal(room.signUtilityContract('water', 'n-east', 'Eastbury', 55, 0.011).success, true);
  assert.equal(room.state.resources.utilityContracts?.length, 1);
  assert.equal(room.state.resources.utilityContracts![0].id, id);
  assert.equal(room.state.resources.utilityContracts![0].amount, 55);
  assert.equal(room.state.resources.utilityContracts![0].price, 0.011);

  // A different service with the same town is a second contract.
  assert.equal(room.signUtilityContract('waste', 'n-east', 'Eastbury', 3, 0.3).success, true);
  assert.equal(room.state.resources.utilityContracts?.length, 2);

  assert.equal(room.signUtilityContract('water', 'n-east', 'Eastbury', 0, 0.01).success, false);
  assert.equal(room.signUtilityContract('water', 'n-east', 'Eastbury', 10, 0).success, false);
  assert.equal(room.signUtilityContract('water', 'n-east', 'Eastbury', 10, 1).success, false, 'above the price ceiling');
  assert.equal(room.signUtilityContract('gold' as UtilityExportKind, 'n-east', 'Eastbury', 10, 0.01).success, false);
  assert.equal(room.signUtilityContract('water', '', 'Eastbury', 10, 0.01).success, false);
  assert.equal(room.signUtilityContract('water', room.state.id, 'Me', 10, 0.01).success, false);
  assert.equal(room.signUtilityContract('water', 'n-east', 'Eastbury', Number.NaN, 0.01).success, false);

  assert.equal(room.cancelUtilityContract(id).success, true);
  assert.equal(room.state.resources.utilityContracts?.length, 1);
  assert.equal(room.cancelUtilityContract(id).success, false);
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
  put(state, BuildingType.ROAD_STREET, 12, size - 1); // a road on the south edge carries waste trucks

  const cells = getUtilityEdgeCells(state.buildings, size);
  assert.deepEqual(
    cells.map(c => `${c.kind}:${c.direction}:${c.along}`).sort(),
    ['power:east:20', 'sewage:west:9', 'waste:south:12', 'water:north:7'],
  );
});

test('contracts saved in the old units are converted once, keeping their terms and income', () => {
  const room = cleanRoom();
  // Signed for 4 MW at market price, half of what a town of 100 then wanted.
  const old = { ...contract('power', 4, 0.15), kind: 'power' as const };
  room.state.resources.utilityContracts = [old, contract('waste', 2.5, 0.5)];
  const loaded = new CityRoom('c-exp', 'Sellerton', 'p1', 'Mayor', structuredClone(room.state));
  const [power, waste] = loaded.state.resources.utilityContracts!;
  const near = (a: number, b: number) => assert.ok(Math.abs(a / b - 1) < 0.02, `${a} is not close to ${b}`);

  near(power.amount, getNeighborUtilityDemand('power', 100) / 2);
  near(power.price, UTILITY_EXPORT_PRICE.power);
  near(power.amount * power.price, 4 * 0.15);
  near(waste.price, UTILITY_EXPORT_PRICE.waste * 2);
  near(waste.amount * waste.price, 2.5 * 0.5);

  const again = new CityRoom('c-exp', 'Sellerton', 'p1', 'Mayor', structuredClone(loaded.state));
  assert.deepEqual(again.state.resources.utilityContracts, [power, waste]);

  assert.equal(room.signUtilityContract('water', 'n-east', 'Eastbury', 1, 0.2).contract?.realUnits, true);
});
