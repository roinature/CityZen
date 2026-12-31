import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { BuildingType, createEmptyGrid, setGridBuilding, validateCultureConfig, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { TrainManager } = await import('../src/world/TrainManager.ts');
const { coupledOffsets, dlcTrainFor, registerDLCTrain, unregisterDLCTrain } = await import('../src/world/DLCTrainModels.ts');
const culture = JSON.parse(await readFile(new URL('../../dlc/wild-west/pack.json', import.meta.url), 'utf8')).cultures[0];

/** A line between two stations that ends at both, so that every train has to turn back. */
function town(cultureId?: string): CityState {
  const grid = createEmptyGrid(64), buildings: PlacedBuilding[] = [];
  const add = (type: BuildingType, x: number) => buildings.push({ id: `${type}-${x}`, type, position: { x, z: 10 }, placedBy: 'p', placedAt: 0, orientation: 'EW' });
  for (let x = 4; x < 50; x++) if (!(x >= 10 && x < 13) && !(x >= 40 && x < 43)) add(BuildingType.RAIL_TRACK, x);
  add(BuildingType.TRANS_TRAIN_STATION, 10);
  add(BuildingType.TRANS_TRAIN_STATION, 40);
  for (const b of buildings) setGridBuilding(grid, b);
  return { id: 't', name: 't', grid, buildings, cultureId, resources: { population: 0 } } as unknown as CityState;
}

function registerFrontier() {
  for (const t of culture.trains) registerDLCTrain({ ...t, id: `wild-west:${t.id}`, cultureId: 'wild-west' });
  return () => { for (const t of culture.trains) unregisterDLCTrain(`wild-west:${t.id}`); };
}

test('a pack train runs its services in towns of its culture only', () => {
  const unregister = registerFrontier();
  try {
    for (const kind of ['commuter', 'express', 'freight'] as const) {
      assert.equal(dlcTrainFor('wild-west', kind, 5)?.id, `wild-west:frontier-${kind === 'freight' ? 'freight' : 'passenger'}`);
      assert.equal(dlcTrainFor(undefined, kind), undefined);
      assert.equal(dlcTrainFor('edo-japan', kind), undefined);
    }
  } finally { unregister(); }
  assert.equal(dlcTrainFor('wild-west', 'freight'), undefined);
});

test('bad trains are reported', () => {
  const errors = (train: object) => validateCultureConfig({ ...culture, trains: [train] }).filter((e: string) => e.includes('train "'));
  const [good] = culture.trains;
  assert.deepEqual(errors(good), []);
  assert.equal(errors({ ...good, kinds: ['tram'] }).length, 1);
  assert.equal(errors({ ...good, engineCars: 9 }).length, 1);
  assert.equal(errors({ ...good, cars: [{ file: 'models/x.glb', length: 0 }], engineCars: 1 }).length, 1);
});

test('at a terminus the engine runs round to the front, and the coaches stay where they stand', () => {
  const unregister = registerFrontier();
  const manager = new TrainManager(new THREE.Scene()), m = manager as any, state = town('wild-west');
  try {
    manager.setMaxTrains(0);
    m.dlcStatus.set('dlc:wild-west:frontier-passenger', 'ready');
    assert.equal(manager.dispatchTrain('trans_train_station-10', state), true);
    const [train] = m.trains;
    assert.equal(train.commuterModel, 'dlc:wild-west:frontier-passenger');
    const { cars } = culture.trains[0];
    assert.deepEqual(train.carOffsets, coupledOffsets(cars.map((c: { length: number }) => c.length)));
    // The models need a browser: bare cars stand in for them.
    train.cars.forEach((car: any, i: number) => Object.assign(car, { length: cars[i].length, engine: i < 2, facing: 1, reverse() { this.facing *= -1; } }).mesh.name = `car-${i}`);
    const order = () => train.cars.map((car: any) => car.mesh.name).join();
    let was = order(), turns = 0;
    for (let i = 0; i < 20000 && turns < 6; i++) {
      const before = new Map<any, THREE.Vector3>(train.cars.map((car: any) => [car, car.mesh.position.clone()]));
      manager.update(0.05, state);
      assert.equal(m.trains.length, 1);
      for (const car of train.cars) if (!car.engine) assert.ok(car.mesh.position.distanceTo(before.get(car)!) < 0.12, 'a coach jumped');
      if (order() === was) continue;
      was = order(); turns++;
      assert.deepEqual(train.cars.slice(0, 2).map((car: any) => car.mesh.name), ['car-0', 'car-1'], 'the engine leads, its tender behind');
      assert.ok(train.cars.slice(0, 2).every((car: any) => car.facing === 1), 'the engine faces ahead');
    }
    assert.equal(turns, 6);
  } finally { unregister(); }
});
