import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, EARTH_SITES, PopulationManager, S2C, TICK_INTERVAL_MS, WorldTickEngine, ZoneDensity,
  type CityState, type PlacedBuilding, type WorldState,
} from '../dist/index.js';

const clock = () => ({ gameTimeMs: 0, speed: 1, gameDay: 0, gameYear: 1 });
const home = (id: string): PlacedBuilding => ({
  id, type: BuildingType.ZONE_RESIDENTIAL, density: ZoneDensity.LOW, developmentLevel: 1, position: { x: 10, z: 10 },
} as PlacedBuilding);

function world(names: string[]) {
  const rooms = names.map((name, i) => new CityRoom(name, name, 'owner', 'Mayor', undefined, EARTH_SITES[i].id));
  const people = new PopulationManager();
  people.initWorldPopulation(200, 0);
  for (const room of rooms) people.seedCity(room.id, 20);
  const state = { id: 'w', name: 'w', gridSize: 8, maxCities: 9, cities: [], clock: clock(), totalPopulation: 0, initialPopulation: 200, createdAt: 1, updatedAt: 1 } as WorldState;
  let worldTicks = 0;
  const engine = new WorldTickEngine(state, () => rooms, people, { toAll: event => { if (event === S2C.WORLD_TICK) worldTicks++; }, toCity() {} });
  return { rooms, people, state, engine, hours: () => rooms.map(r => r.state.clock.gameTimeMs / 3_600_000), worldTicks: () => worldTicks };
}

test('a running world ticks one city at a time, and all by the same amount', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const w = world(['a', 'b', 'c']);
  w.engine.start();
  t.mock.timers.tick(TICK_INTERVAL_MS);
  assert.deepEqual(w.hours(), [0, 0, 0]);
  t.mock.timers.tick(30);
  assert.deepEqual(w.hours(), [1, 0, 0]);
  w.engine.setGameSpeed(3);
  t.mock.timers.tick(30);
  assert.deepEqual(w.hours(), [1, 1, 0]);
  assert.equal(w.worldTicks(), 0, 'the tick is announced once every city is done');
  t.mock.timers.tick(30);
  assert.deepEqual(w.hours(), [1, 1, 1]);
  assert.equal(w.worldTicks(), 1);
  t.mock.timers.tick(TICK_INTERVAL_MS - 90);
  for (let i = 0; i < 3; i++) t.mock.timers.tick(30);
  assert.deepEqual(w.hours(), [4, 4, 4], 'a new speed counts from the next tick');

  t.mock.timers.tick(TICK_INTERVAL_MS - 90);
  assert.deepEqual(w.hours(), [4, 4, 4]);
  t.mock.timers.tick(30);
  w.engine.stop();
  assert.deepEqual(w.hours(), [7, 7, 7], 'stopping finishes the tick, so no city is saved an hour behind');
  t.mock.timers.tick(10_000);
  assert.deepEqual(w.hours(), [7, 7, 7]);
});

test('counts of residents follow every move, birth, death and change of home', () => {
  const people = new PopulationManager();
  people.initWorldPopulation(60, 0);
  people.seedCity('a', 40);
  const homes = [home('h1'), home('h2')];
  const check = (label: string) => {
    // A copy starts with nothing counted.
    const fresh = PopulationManager.deserialize(people.serialize());
    for (const city of ['a', 'b']) {
      assert.deepEqual(people.getZonePopulations(city, homes), fresh.getZonePopulations(city, homes), label);
      const { averageMaslow: _, ...seen } = people.getCityPopulationSummary(city);
      const { averageMaslow: __, ...expected } = fresh.getCityPopulationSummary(city);
      assert.deepEqual(seen, expected, label);
    }
  };
  check('seeded');
  people.assignPeopleToZones('a', homes); check('housed');
  const [capacity] = people.getZonePopulations('a', homes).map(z => z.capacity);
  const housed = people.getZonePopulations('a', homes).map(z => z.population);
  assert.deepEqual(housed, [Math.min(40, capacity), Math.min(40 - Math.min(40, capacity), capacity)], 'homes fill in order');
  const [first, second] = people.getCityPopulation('a');
  people.migrate(first.id, 'a', 'b'); check('moved');
  people.death(second.id); check('died');
  people.birth('a', 1); check('born');
  people.leaveCity('a', 3); check('left');
  people.ageAll(); check('aged');
  people.assignPeopleToZones('a', homes.slice(1)); check('a home is gone');
  for (const person of people.getCityPopulation('a')) person.maslow.safety = 0;
  check('shaken by a disaster');
});

test('a town too large to update at once gets round to everyone, as far as if it had been', () => {
  const people = new PopulationManager();
  const size = 20_000;
  people.foundCity('big', size, 0);
  people.foundCity('small', 100, 0);
  const homes = [home('h1'), home('h2')];
  const targets = { ...people.getCityPopulation('small')[0].maslow };
  for (const need of Object.keys(targets) as Array<keyof typeof targets>) targets[need] = 90;
  for (let tick = 0; tick < 12; tick++) {
    for (const city of ['big', 'small']) people.updateCityMaslow(city, targets);
    people.assignPeopleToZones('big', homes);
    people.birth('big', 0);
    people.migrate(people.viewCityPopulation('big')[tick].id, 'big', 'small');
  }
  const happiness = (city: string) => people.getCityPopulationSummary(city).averageHappiness;
  assert.ok(Math.abs(happiness('big') - happiness('small')) <= 6, `${happiness('big')} and ${happiness('small')}`);

  const { averageMaslow: _, averageHappiness: __, ...seen } = people.getCityPopulationSummary('big');
  const fresh = PopulationManager.deserialize(people.serialize());
  const { averageMaslow: ___, averageHappiness: ____, ...expected } = fresh.getCityPopulationSummary('big');
  assert.deepEqual(seen, expected);
  assert.deepEqual(people.getZonePopulations('big', homes), fresh.getZonePopulations('big', homes));

  for (let tick = 0; tick < 300; tick++) people.updateCityMaslow('big', targets);
  assert.ok(people.viewCityPopulation('big').every(person => person.maslow.safety > 85), 'nobody is left out');
});

test('a packed population comes back as it was saved', () => {
  const people = new PopulationManager();
  people.foundCity('a', 30_000, 5);
  people.initWorldPopulation(50, 1_700_000_000_000);
  people.assignPeopleToZones('a', [home('h1')]);
  people.admitPersons('b', [['not-a-uuid', 34, 'x', 1.23, 100, 0, 33.33, 4, 5, 6.5, 7, 'z']]);
  for (const [i, person] of people.getCityPopulation('a').entries()) person.maslow.safety = i / 300;
  const packing = people.packing();
  packing.next();
  // Someone is born, and someone dies, while a large population is being packed.
  people.birth('a', 9);
  people.death(people.viewCityPopulation('a')[29_000].id);
  let part = packing.next();
  while (!part.done) part = packing.next();
  const back = PopulationManager.deserialize(structuredClone(part.value));
  assert.deepEqual(back.serialize(), people.serialize());
  assert.equal(back.getUnassignedCount(), 50);
  assert.equal(PopulationManager.deserialize(people.serialize()).getTotalPopulation(), people.getTotalPopulation(), 'old saves still load');
});

test('the unhappiest leave first', () => {
  const people = new PopulationManager();
  people.initWorldPopulation(10, 0);
  people.seedCity('a', 10);
  const sad = people.getCityPopulation('a').slice(4, 6);
  for (const person of sad) for (const need of Object.keys(person.maslow) as Array<keyof typeof person.maslow>) person.maslow[need] = 5;
  assert.equal(people.leaveCity('a', 2), 2);
  assert.ok(sad.every(person => person.cityId === null));
});

test('newcomers are shared between towns, so the last one founded fills up too', () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const rooms = names.map((name, i) => {
    const room = new CityRoom(name, name, 'owner', 'Mayor', undefined, EARTH_SITES[i].id);
    room.state.buildings = Array.from({ length: 400 }, (_, n) => ({ ...home(`${name}${n}`), position: { x: n % 20, z: Math.floor(n / 20) } }));
    return room;
  });
  const people = new PopulationManager();
  const state = { id: 'w', name: 'w', gridSize: 8, maxCities: 9, cities: [], clock: clock(), totalPopulation: 0, initialPopulation: 0, createdAt: 1, updatedAt: 1 } as WorldState;
  const engine = new WorldTickEngine(state, () => rooms, people, { toAll() {}, toCity() {} });
  for (let i = 0; i < 5; i++) engine.step();
  const counts = names.map(name => people.getCityPopulationCount(name));
  assert.ok(Math.min(...counts) > 0, `every town gets newcomers: ${counts}`);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 5, `in even shares: ${counts}`);
});

test('a new town gets its first residents even when nobody is waiting to move', () => {
  const people = new PopulationManager();
  people.initWorldPopulation(3, 0);
  assert.equal(people.foundCity('a', 10, 0).length, 10);
  assert.equal(people.getUnassignedCount(), 0);
  people.initWorldPopulation(20, 0);
  people.foundCity('b', 10, 0);
  assert.equal(people.getUnassignedCount(), 10, 'and takes those waiting first');
});
