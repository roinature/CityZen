import { finishConstruction } from './finishConstruction.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, PopulationManager, WorldTickEngine, ZoneDensity,
  createEmptyGrid, evaluateCityUtilities, findWaterSuppliers, planMaintenance,
  type CityState, type WorldCityEntry, type WorldState,
} from '../dist/index.js';

const WATER = ['power', 'water'] as const;
const SIZE = 64;

function makeRoom(id: string, owner = 'p1'): CityRoom {
  const room = new CityRoom(id, id, owner, 'Mayor');
  room.state.grid = createEmptyGrid();
  room.state.buildings = [];
  room.state.resources.money = 1e9;
  room.state.resources.population = 0;
  return room;
}

function homes(room: CityRoom, x0: number, z0: number, count: number): void {
  for (let i = 0; i < count; i++) {
    room.placeBuilding('p1', { x: x0 + i % 10, z: z0 + Math.floor(i / 10) }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
  }
  for (const b of room.state.buildings) if (b.type === BuildingType.ZONE_RESIDENTIAL) b.developmentLevel = 1;
}

/** Wellford has waterworks far beyond its needs; Dryden, to its east, has homes and no water. */
function makeWorld(sellerOwner = 'p1', surplus = true) {
  const seller = makeRoom('Wellford', sellerOwner);
  homes(seller, 20, 20, 10);
  if (surplus) {
    seller.autoMaintain('p1', WATER, 1e9);
    finishConstruction(seller.state);
  }
  const buyer = makeRoom('Dryden');
  homes(buyer, 10, 30, 30);
  const entry = (room: CityRoom, wx: number) =>
    ({ cityId: room.id, ownerId: room.state.ownerId, name: room.id, position: { wx, wz: 0 }, population: 0, happiness: 50 }) as WorldCityEntry;
  const cities = [entry(seller, 0), entry(buyer, 1)];
  const rooms = [seller, buyer];
  const getTown = (id: string): CityState | null => rooms.find(r => r.id === id)?.state ?? null;
  const people = new PopulationManager();
  people.initWorldPopulation(0, 0);
  const world = {
    id: 'w', name: 'w', gridSize: 8, maxCities: 9, cities, clock: { gameTimeMs: 86_400_000, speed: 1, gameDay: 0, gameYear: 1 },
    totalPopulation: 0, initialPopulation: 0, createdAt: 1, updatedAt: 1,
  } as WorldState;
  const engine = new WorldTickEngine(world, () => rooms, people, { toAll() {}, toCity() {} });
  const suppliers = () => findWaterSuppliers(buyer.state, cities, getTown);
  const maintain = () => {
    const result = buyer.autoMaintain('p1', WATER, 1e9, true, suppliers());
    for (const deal of result.waterDeals ?? []) {
      assert.equal(seller.supplyWater('p1', { id: buyer.id, name: buyer.id }, deal).success, true);
    }
    finishConstruction(buyer.state);
    return result;
  };
  return { seller, buyer, engine, suppliers, maintain };
}

const isWaterworks = (type: BuildingType) =>
  [BuildingType.WATER_PUMP_STATION, BuildingType.WATER_TOWER, BuildingType.WATER_TREATMENT].includes(type);

test('a dry town buys water from a neighbour with a surplus, and really receives it', () => {
  const w = makeWorld();
  const before = evaluateCityUtilities(w.buyer.state).summary;
  assert.equal(before.wateredBuildings, 0);

  const money = w.seller.state.resources.money;
  const result = w.maintain();
  assert.equal(result.waterDeals?.length, 1);
  assert.equal(w.seller.state.resources.money, money, 'the buyer pays for the pipes on both sides');
  assert.ok(!w.buyer.state.buildings.some(b => isWaterworks(b.type)), 'no waterworks needed');
  const { entry } = w.seller.state.resources.utilityContracts![0];
  assert.equal(entry?.direction, 'east');
  assert.ok(w.seller.state.grid[SIZE - 1][entry!.along].waterPipeId);
  assert.ok(w.buyer.state.grid[0][entry!.along].waterPipeId);

  w.engine.step();
  const { waterImports } = w.buyer.state.resources;
  assert.equal(waterImports?.length, 1);
  assert.equal(w.seller.state.resources.utilityExports!.deals[0].status, 'delivering');
  const after = evaluateCityUtilities(w.buyer.state).summary;
  assert.equal(after.unwateredBuildings, 0);
  assert.ok(after.waterSupplyM3 >= after.waterDemandM3);
});

test('a second run leaves a deal that is enough alone', () => {
  const w = makeWorld();
  w.maintain();
  const plan = planMaintenance(w.buyer.state, { categories: WATER, budget: 1e9, waterSuppliers: w.suppliers() });
  assert.deepEqual(plan.actions, []);
});

test('without a surplus next door the town builds its own waterworks', () => {
  const w = makeWorld('p1', false);
  assert.deepEqual(w.suppliers(), []);
  const result = w.maintain();
  assert.deepEqual(result.waterDeals, []);
  assert.ok(w.buyer.state.buildings.some(b => isWaterworks(b.type)));
});

test("another player's town is never signed up", () => {
  assert.deepEqual(makeWorld('p2').suppliers(), []);
});

test('bought water cannot be sold on', () => {
  const w = makeWorld();
  w.maintain();
  w.engine.step();
  const { water } = evaluateCityUtilities(w.buyer.state).networks;
  assert.ok(water.capacity.some(c => c > 0));
  assert.ok(water.own!.every(c => c === 0));
});

test('delivery and payment stop when the buyer loses its pipe, and the next run lays it again', () => {
  const w = makeWorld();
  w.maintain();
  w.engine.step();
  const { along } = w.buyer.state.resources.waterImports![0];
  assert.equal(w.buyer.demolishBuilding({ x: 0, z: along }, 'water').success, true);
  w.engine.step();
  w.engine.step();
  assert.deepEqual(w.buyer.state.resources.waterImports, []);
  assert.equal(w.seller.state.resources.utilityExports!.income, 0);

  w.maintain();
  w.engine.step();
  assert.equal(w.buyer.state.resources.waterImports!.length, 1);
  assert.equal(w.seller.state.resources.utilityContracts!.length, 1);
  assert.equal(evaluateCityUtilities(w.buyer.state).summary.unwateredBuildings, 0);
});

test('the seller keeps making the water it has promised', () => {
  const w = makeWorld();
  w.maintain();
  w.seller.state.resources.utilityContracts![0].amount = 1e4;
  const plan = planMaintenance(w.seller.state, { categories: WATER, budget: 1e9 });
  assert.ok(plan.actions.some(a => a.category === 'water' && a.kind !== 'retire'));
});
