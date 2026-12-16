import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDGET_YEAR_TICKS, BUILDING_DEFS, BuildingType, CityRoom, INITIAL_CITY_MONEY, LOAN_TERMS, MAX_DEBT, OLD_MONEY_WORTH,
  UTILITY_EXPORT_PRICE, calculateExpenseBreakdown, calculateTaxBreakdown, contractValue, perTick, quoteLoan,
  type PlacedBuilding,
} from '../dist/index.js';

const near = (a: number, b: number, tolerance: number) => assert.ok(Math.abs(a / b - 1) <= tolerance, `${a} is not close to ${b}`);
const put = (type: BuildingType, x: number, z: number): PlacedBuilding =>
  ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0 });

function city(population: number, buildings: PlacedBuilding[] = []): CityRoom {
  const room = new CityRoom('c-money', 'Ledger', 'p1', 'Mayor');
  room.state.buildings = buildings;
  room.state.resources.population = population;
  return room;
}

test('a day of ticks adds up to one yearly budget', () => {
  near(perTick(2_400_000) * BUDGET_YEAR_TICKS, 2_400_000, 1e-6);
  near(contractValue(1, UTILITY_EXPORT_PRICE.power) * BUDGET_YEAR_TICKS, UTILITY_EXPORT_PRICE.power * 8760, 1e-6);
});

test('prices are in the range such things really cost', () => {
  const between = (type: BuildingType, low: number, high: number) =>
    assert.ok(BUILDING_DEFS[type].cost >= low && BUILDING_DEFS[type].cost <= high, `${type} costs $${BUILDING_DEFS[type].cost}`);
  between(BuildingType.ROAD_STREET, 5_000, 100_000);
  between(BuildingType.FIRE_STATION, 3e6, 20e6);
  between(BuildingType.EDU_HIGH_SCHOOL, 25e6, 150e6);
  between(BuildingType.ENERGY_NUCLEAR_PLANT, 1e9, 10e9);
});

test('departments cost by the people they serve, not by how many stations they have', () => {
  const one = calculateExpenseBreakdown(city(1000, [put(BuildingType.POLICE_STATION, 10, 10)]).state).safety;
  const two = calculateExpenseBreakdown(city(1000, [put(BuildingType.POLICE_STATION, 10, 10), put(BuildingType.POLICE_STATION, 30, 30)]).state).safety;
  const empty = calculateExpenseBreakdown(city(0, [put(BuildingType.POLICE_STATION, 10, 10)]).state).safety;
  assert.ok(one > empty);
  near(two - one, empty, 0.01);
});

test('aid is paid for each resident', () => {
  const small = calculateTaxBreakdown(city(1000).state);
  const large = calculateTaxBreakdown(city(3000).state);
  assert.ok(small.aid > 0);
  near(large.aid, small.aid * 3, 0.001);
});

test('bonds are repaid in equal parts, with less interest than simple interest would come to', () => {
  for (const { days, interestRate } of LOAN_TERMS) {
    const quote = quoteLoan(10e6, days)!;
    assert.ok(quote.interest > 0 && quote.interest < 10e6 * interestRate * days);
    near(quote.paymentPerTick * BUDGET_YEAR_TICKS * days, quote.totalDue, 1e-6);
  }
});

test('a save from before real prices is converted once', () => {
  const old = city(50).state;
  old.resources.money = 15_000;
  old.resources.realMoney = undefined;
  old.resources.loans = [{ id: 'l', principal: 5000, interestRate: 0.1, termDays: 30, totalDue: 5500, remaining: 4000, paymentPerTick: 7.5, takenAtTick: 0 }];
  const loaded = new CityRoom('c-money', 'Ledger', 'p1', 'Mayor', structuredClone(old)).state;
  assert.equal(loaded.resources.money, INITIAL_CITY_MONEY);
  assert.equal(loaded.resources.loans![0].remaining, 4000 * OLD_MONEY_WORTH);
  assert.equal(loaded.resources.loans![0].paymentPerTick, 7.5 * OLD_MONEY_WORTH);
  assert.equal(loaded.resources.realMoney, true);

  const again = new CityRoom('c-money', 'Ledger', 'p1', 'Mayor', structuredClone(loaded)).state;
  assert.equal(again.resources.money, loaded.resources.money);
  assert.deepEqual(again.resources.loans, loaded.resources.loans);
});

test('an old debt does not come back deeper than a city can owe', () => {
  const old = city(50).state;
  old.resources.money = -2_000;
  old.resources.realMoney = undefined;
  const { money } = new CityRoom('c-money', 'Ledger', 'p1', 'Mayor', structuredClone(old)).state.resources;
  assert.ok(money < 0 && money >= -MAX_DEBT, `$${money}`);
});
