import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid, setGridBuilding, ZoneDensity, type CityState, type CommuteLink, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === './Class47Train.js') return nextResolve(new URL('./stubs/Class47Train.ts', import.meta.url).href, context);
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
console.warn = () => {};
const { CarManager } = await import('../src/world/CarManager.ts');
const { TrainManager } = await import('../src/world/TrainManager.ts');
const { commuterFlow, enteringChance, leavingChance } = await import('../src/world/commuterFlow.ts');

const link = (cityId: string, incoming: number, outgoing: number, rest: Partial<CommuteLink>): CommuteLink =>
  ({ cityId, cityName: cityId, incoming, outgoing, ...rest });

/** A town of 400 (220 workers, 144 jobs), with a street and a rail line right across it and shops on the street. */
function town(commuting?: CommuteLink[]): CityState {
  const { state } = new CityRoom('t', 't', 'p', 'P');
  state.grid = createEmptyGrid(64);
  state.buildings = [];
  const add = (b: Partial<PlacedBuilding>) => {
    const building = { id: `b${state.buildings.length}`, placedBy: 'p', placedAt: 0, ...b } as PlacedBuilding;
    state.buildings.push(building);
    setGridBuilding(state.grid, building);
  };
  for (let x = 0; x < 64; x++) add({ type: BT.ROAD_STREET, position: { x, z: 10 }, orientation: 'EW' });
  for (let i = 0; i < 18; i++) add({ type: BT.ZONE_COMMERCIAL, density: ZoneDensity.LOW, developmentLevel: 3, position: { x: 4 + i * 3, z: 11 } });
  for (const x of [8, 40]) add({ type: BT.TRANS_TRAIN_STATION, position: { x, z: 40 }, orientation: 'EW' });
  for (let x = 0; x < 64; x++) if (!(x >= 8 && x < 11) && !(x >= 40 && x < 43)) add({ type: BT.RAIL_TRACK, position: { x, z: 40 }, orientation: 'EW' });
  state.resources.population = 400;
  delete state.resources.populationSummary;
  state.resources.commuting = commuting;
  return state;
}

/** Where 600 new cars are bound. */
function trips(state: CityState) {
  const manager = new CarManager(new THREE.Group()) as any;
  manager.createAmbientMesh = () => new THREE.Group();
  manager.setMaxCars(0);
  manager.update(0.016, state);
  const count = { east: 0, west: 0, entering: 0, total: 0 };
  for (let i = 0; i < 600; i++) {
    const car = manager.spawnCar(manager.network);
    if (!car) continue;
    count.total++;
    if (car.entering) count.entering++;
    else if (car.exiting) count[car.finalDir === 0 ? 'east' : 'west']++;
  }
  return count;
}

test('commuters are split between road and rail, and by the edge they cross', () => {
  const flow = [link('E', 10, 50, { incomingByRail: 4, outgoingByRail: 20, roadDirection: 'east', railDirection: 'east' }),
    link('Far', 0, 30, { outgoingByRail: 30, railDirection: 'north' })];
  const state = town(flow);
  assert.deepEqual(commuterFlow(state, 'road')!.byHeading, [36, 0, 0, 0]);
  assert.deepEqual(commuterFlow(state, 'rail')!.byHeading, [24, 0, 0, 30]);
  assert.equal(commuterFlow(town(), 'road'), null);
});

test('more commuters make more trips cross the border', () => {
  const chances = [0, 40, 100, 2000].map(n => commuterFlow(town([link('E', 0, n, { roadDirection: 'east' })]), 'road')!);
  for (let i = 1; i < chances.length; i++) {
    assert.ok(leavingChance(chances[i]) > leavingChance(chances[i - 1]));
    assert.ok(enteringChance(chances[i], new Set([0])) > enteringChance(chances[i - 1], new Set([0])));
  }
  assert.ok(leavingChance(chances[3]) <= 0.8);
  assert.equal(enteringChance(chances[2], new Set([2])), enteringChance(chances[0], new Set([0])), 'none of them come from the west');
});

test('cars head for the town people commute to', () => {
  const quiet = trips(town([])), busy = trips(town([link('E', 20, 150, { roadDirection: 'east' })]));
  assert.ok(quiet.total > 400 && busy.total > 400);
  assert.ok(busy.east > 10 * Math.max(1, busy.west), `${busy.east} east, ${busy.west} west`);
  assert.ok(busy.east / busy.total > 2 * (quiet.east + quiet.west) / quiet.total);
});

test('commuters add cars to the streets, up to the limit set in the options', () => {
  const cars = (commuting: CommuteLink[], max: number) => {
    const manager = new CarManager(new THREE.Group()) as any;
    manager.createAmbientMesh = () => new THREE.Group();
    manager.setMaxCars(max);
    const state = town(commuting);
    let most = 0;
    for (let i = 0; i < 1500; i++) { manager.update(0.05, state); most = Math.max(most, manager.cars.length); }
    return most;
  };
  const busy = [link('E', 0, 160, { roadDirection: 'east' })];
  assert.ok(cars(busy, 40) >= cars([], 40) + 5);
  assert.ok(cars(busy, 6) <= 6);
});

test('commuters by train bring more trains, bound for the edge they cross', () => {
  const run = (commuting: CommuteLink[]) => {
    const manager = new TrainManager(new THREE.Group()) as any;
    manager.setMaxTrains(0);
    manager.update(0.016, town(commuting));
    const net = manager.network;
    const ends = manager.endpointsFor('commuter', net);
    const first = Array.from({ length: 400 }, () => manager.orderEnds('commuter', ends, net)[0]);
    return { east: first.filter((e: any) => e.inDir === 2).length, west: first.filter((e: any) => e.inDir === 0).length };
  };
  const quiet = run([]), busy = run([link('E', 100, 300, { incomingByRail: 100, outgoingByRail: 300, railDirection: 'east' })]);
  assert.deepEqual(quiet, { east: 0, west: 0 }, 'with no commuters, stations come first');
  assert.ok(busy.east > 200 && busy.west < 40, JSON.stringify(busy));
});
