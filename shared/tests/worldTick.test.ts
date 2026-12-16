import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType, CityRoom, EARTH_SITES, PopulationManager, S2C, WorldTickEngine, ZoneDensity,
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
  t.mock.timers.tick(2000);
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
  t.mock.timers.tick(1910);
  for (let i = 0; i < 3; i++) t.mock.timers.tick(30);
  assert.deepEqual(w.hours(), [4, 4, 4], 'a new speed counts from the next tick');

  t.mock.timers.tick(1910);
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

test('the unhappiest leave first', () => {
  const people = new PopulationManager();
  people.initWorldPopulation(10, 0);
  people.seedCity('a', 10);
  const sad = people.getCityPopulation('a').slice(4, 6);
  for (const person of sad) for (const need of Object.keys(person.maslow) as Array<keyof typeof person.maslow>) person.maslow[need] = 5;
  assert.equal(people.leaveCity('a', 2), 2);
  assert.ok(sad.every(person => person.cityId === null));
});
