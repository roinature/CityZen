import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, createEmptyGrid, setGridBuilding, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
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
