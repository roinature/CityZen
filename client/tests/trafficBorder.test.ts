import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, createEmptyGrid, setGridBuilding, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    // The trains here run as Class 47s, drawn by a stand-in (the real model can't load under node).
    if (specifier === './Class47Train.js') return nextResolve(new URL('./stubs/Class47Train.ts', import.meta.url).href, context);
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};
console.warn = () => {};

const { CarManager } = await import('../src/world/CarManager.ts');

/** A town with one east-west street right across it at z = 10. */
function town(id: string): CityState {
  const grid = createEmptyGrid(64);
  const buildings: PlacedBuilding[] = [];
  for (let x = 0; x < 64; x++) {
    const road: PlacedBuilding = { id: `${id}-r${x}`, type: BuildingType.ROAD_STREET, position: { x, z: 10 }, placedBy: 'p', placedAt: 0, orientation: 'EW' };
    buildings.push(road);
    setGridBuilding(grid, road);
  }
  return { id, name: id, grid, buildings, resources: { population: 0 } } as unknown as CityState;
}

test('a car leaving one town by a joined road drives on in the next, with the same mesh', () => {
  const west = new CarManager(new THREE.Group()), east = new CarManager(new THREE.Group());
  const westTown = town('w'), eastTown = town('e');
  // Room for the one car; the imported models can't load here, so none spawn of their own.
  for (const m of [west, east]) m.setMaxCars(4);
  west.update(0.016, westTown);
  east.update(0.016, eastTown);
  const handed: number[] = [];
  west.border = {
    joined: gate => gate.tile.x === 63 && east.hasGate(0, gate.tile.z, gate.dir, 'entry'),
    handOff: (gate, car) => {
      handed.push(car.x);
      return east.receive(0, gate.tile.z, gate.dir, { ...car, x: car.x - 64 });
    },
  };
  assert.ok(east.hasGate(0, 10, 0, 'entry'), 'the street comes in on the west edge, heading east');

  const mesh = new THREE.Group();
  // Drive a car into the west town from its own west edge, heading east to leave by the east edge.
  // Its trip is picked at random: make it one that leaves the map, by the second exit (the east one).
  const random = Math.random;
  const draws = [0.1, 0.6];
  Math.random = () => draws.shift() ?? random();
  try {
    assert.ok(west.receive(0, 10, 0, { mesh, model: {}, x: -0.5, z: 10.7, v: 2 }));
  } finally {
    Math.random = random;
  }
  assert.equal(west.getCars().length, 1);

  for (let i = 0; i < 4000 && !handed.length; i++) {
    west.update(0.05, westTown);
    east.update(0.05, eastTown);
  }
  assert.equal(handed.length, 1, 'the car was handed across');
  assert.ok(handed[0] >= 64 && handed[0] < 64.5, `handed over at the border line, not past it (${handed[0]})`);
  assert.equal(west.getCars().length, 0);
  const car = east.getCars()[0];
  assert.ok(car, 'the east town drives it on');
  assert.ok(car.x >= 0 && car.x < 1, `entering at the west edge (${car.x})`);
  assert.equal(mesh.parent, (east as unknown as { scene: THREE.Object3D }).scene, 'the same mesh, now in the east town');
});

const { TrainManager } = await import('../src/world/TrainManager.ts');

/** A town with an east-west line at z = 10 over cells [from, to), and a station at `station`. */
function railTown(id: string, from: number, to: number, station: number): CityState {
  const grid = createEmptyGrid(64);
  const buildings: PlacedBuilding[] = [{ id: `${id}-st`, type: BuildingType.TRANS_TRAIN_STATION, position: { x: station, z: 10 }, placedBy: 'p', placedAt: 0, orientation: 'EW' }];
  for (let x = from; x < to; x++) {
    if (x >= station && x < station + 3) continue;
    buildings.push({ id: `${id}-t${x}`, type: BuildingType.RAIL_TRACK, position: { x, z: 10 }, placedBy: 'p', placedAt: 0, orientation: 'EW' });
  }
  for (const b of buildings) setGridBuilding(grid, b);
  return { id, name: id, grid, buildings, resources: { population: 0 } } as unknown as CityState;
}

test('a train runs across a joined border, each town drawing its own side of it', () => {
  const westScene = new THREE.Group(), eastScene = new THREE.Group();
  const west = new TrainManager(westScene), east = new TrainManager(eastScene);
  // The line leaves the west town only by its east edge, and runs on into the east town's station.
  const westTown = railTown('w', 2, 64, 2), eastTown = railTown('e', 0, 56, 50);
  west.setMaxTrains(0);
  east.setMaxTrains(0);
  west.update(0.016, westTown);
  east.update(0.016, eastTown);
  assert.ok(east.hasPortal(0, 10, 0, 'in'));
  west.border = {
    joined: (tile, dir, leaving) => leaving && tile.x === 63 && east.hasPortal(0, tile.z, dir, 'in'),
    handOff: (tile, dir, train) => east.receive(0, tile.z, dir, train),
  };

  const random = Math.random;
  Math.random = () => 0.9; // an express, whose model is built in
  try {
    assert.equal(west.dispatchTrain('w-st', westTown), true);
  } finally {
    Math.random = random;
  }
  const visible = (scene: THREE.Group) => scene.children.filter(c => c.visible).length;
  let split = false;
  for (let i = 0; i < 4000; i++) {
    west.update(0.05, westTown);
    east.update(0.05, eastTown);
    if (west.getTrainMarkers().length && east.getTrainMarkers().length) {
      split = true;
      // Mid-crossing: some carriages on each side, none drawn twice.
      assert.equal(visible(westScene) + visible(eastScene), westScene.children.length, 'every carriage drawn once');
    }
    if (split && !west.getTrainMarkers().length) break;
  }
  assert.ok(split, 'the train was handed across');
  assert.equal(west.getTrainMarkers().length, 0, 'the west town lets it go once it is over');
  assert.equal(east.getTrainMarkers().length, 1);
  assert.equal(visible(eastScene), eastScene.children.length, 'the whole train is in the east town');
});
