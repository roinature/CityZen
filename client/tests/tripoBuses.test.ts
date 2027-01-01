import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
// Contact shadows draw onto a canvas; a stub is enough off-screen.
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 64 }),
      beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, clip() {},
      fillStyle: '',
    }),
  }),
};

const { SHELTERS, shelterAt } = await import('../src/world/BusStops.ts');
const { splitAt, VINTAGE_TRAM_OFFSETS } = await import('../src/world/VintageTram.ts');
const { TRIPO_BUSES, TRIPO_ROAD_VEHICLES } = await import('../src/world/TripoVehicles.ts');
const { StandbyBuses } = await import('../src/world/StandbyBuses.ts');

test('buses run from depots only, never as ambient cars', () => {
  assert.equal(TRIPO_BUSES.length, 9);
  assert.ok(TRIPO_ROAD_VEHICLES.every(spec => !('bus' in spec)));
});

test('a stop keeps its shelter, and every shelter gets used', () => {
  const seen = new Set<number>();
  for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) {
    seen.add(shelterAt(x + .3, z + .8));
    assert.equal(shelterAt(x + .3, z + .8), shelterAt(x + .6, z + .1));
  }
  assert.equal(seen.size, SHELTERS.length);
  // A line's evenly spaced stops still get a mix.
  assert.ok(new Set([15, 17, 19, 21, 23, 25, 27, 29, 31].map(x => shelterAt(x, 20))).size >= 3);
});

test('the tram is cut in two without losing a triangle', () => {
  const box = new THREE.BoxGeometry(1, .2, .2, 10);
  const [front, rear] = splitAt(box, 0);
  assert.equal(front.index!.count + rear.index!.count, box.index!.count);
  front.computeBoundingBox(); rear.computeBoundingBox();
  assert.ok(front.boundingBox!.min.x > -.11 && rear.boundingBox!.max.x < .11);
  assert.ok(VINTAGE_TRAM_OFFSETS[0] === 0 && VINTAGE_TRAM_OFFSETS[1] > .5);
});

test('a bus waits at a depot, makes way for one coming home, and hands over its model and place', () => {
  const scene = new THREE.Group();
  const at: number[] = [];
  const standby = new StandbyBuses(scene, (_mesh, x) => { at.push(x); });
  const depot = { id: 'd', standby: true, mouthX: 2, mouthZ: 0, bayX: 1, bayZ: 0 };
  const depots = new Map([['d', depot], ['fire', { ...depot, id: 'fire', standby: false }]]);
  standby.update(.05, depots, []);
  assert.equal(scene.children.length, 1, 'only the bus depot has one, with no line needed');
  const parked = at.at(-1)!;
  assert.ok(parked > 1.2 && parked < 2, 'it stands on the forecourt, short of the street');

  const home = [{ x: 4, z: 0, returningTo: 'd' }];
  for (let i = 0; i < 60; i++) standby.update(.05, depots, home);
  assert.equal(scene.children.length, 0, 'it backs in and leaves the bay free');
  for (let i = 0; i < 60; i++) standby.update(.05, depots, []);
  assert.ok(Math.abs(at.at(-1)! - parked) < 1e-6, 'the next one rolls out to the same place');

  const taken = standby.take(depot)!;
  assert.ok(TRIPO_BUSES.some(spec => spec.id === taken.model));
  assert.ok(Math.abs(1 + taken.from - parked) < 1e-6);
  assert.equal(scene.children.length, 0);
  standby.update(.05, depots, [{ x: 2.5, z: 0, returningTo: null }]);
  assert.equal(scene.children.length, 0, 'none appears while a bus is still in the driveway');
});
