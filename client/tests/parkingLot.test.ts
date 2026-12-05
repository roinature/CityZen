import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarManager } = await import('../src/world/CarManager.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

/** A full parking lot north of a street, with traffic switched off. */
function fixture() {
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('parking', 'Parking', 'qa', 'QA').state;
  state.grid = createEmptyGrid(); state.buildings = [];
  for (let x = 4; x <= 20; x++) state.buildings.push({ id: `road-${x}`, type: BT.ROAD_STREET, position: { x, z: 10 }, placedBy: 'qa', placedAt: 0 });
  const lots = [6, 7, 8, 9, 10, 11].map(x => ({ id: `lot-${x}`, type: BT.PARKING, position: { x, z: 9 }, placedBy: 'qa', placedAt: 0 }));
  state.buildings.push(...lots);
  m.createAmbientMesh = () => {
    const mesh = new THREE.Group(); mesh.scale.setScalar(.65);
    mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.52, .2, .2), new THREE.MeshStandardMaterial()));
    return mesh;
  };
  manager.setMaxCars(0); manager.setEnabled(false);
  manager.update(1 / 60, state);
  const world = { traffic: manager, state, surfaceAt: () => 'lot', roadSpeedAt: () => 1, obstacles: { hits: () => false } } as any;
  return { scene, manager, m, state, lots, world };
}

test('parking lots are filled with real, boardable cars in their bays', () => {
  const f = fixture();
  const parked = f.m.cars.filter((c: any) => c.lotSlot);
  assert.ok(parked.length > 0, 'some bays hold cars');
  assert.equal(parked.length, f.m.cars.length, 'traffic is off: only lot cars exist');
  for (const car of parked) {
    assert.equal(car.manual, 'parked');
    assert.equal(car.mesh.parent, f.scene);
    assert.ok(car.x > 6 && car.x < 12 && car.z > 9 && car.z < 10, 'inside a lot');
    assert.equal(f.manager.nearestRideable(car.x, car.z, .05), car);
  }
  // Parked cars stay put and the same set survives further updates.
  const ids = parked.map((c: any) => c.id).join();
  for (let i = 0; i < 180; i++) f.manager.update(1 / 60, f.state);
  assert.equal(f.m.cars.filter((c: any) => c.lotSlot).map((c: any) => c.id).join(), ids);
});

test('the player drives a lot car out of its bay; the bay stays empty', () => {
  const f = fixture();
  // A front-row car faces -z, out of the lot towards open ground.
  const car = f.m.cars.find((c: any) => c.lotSlot && c.z < 9.5);
  assert.ok(car, 'a front-row car');
  const slot = car.lotSlot, start = { x: car.x, z: car.z };
  const driver = new CarTraveller(false);
  assert.equal(driver.board(f.world, car), true);
  for (let i = 0; i < 90; i++) {
    driver.update(1 / 60, { ...idle, forward: true }, f.world);
    f.manager.update(1 / 60, f.state);
  }
  assert.ok(start.z - driver.z > .4, `drove out of the bay (moved ${start.z - driver.z})`);
  assert.ok(Math.abs(driver.x - start.x) < .02, 'neighbouring cars do not shove it sideways');
  assert.equal(car.lotSlot, undefined);
  for (let i = 0; i < 120; i++) f.manager.update(1 / 60, f.state);
  assert.ok(!f.m.cars.some((c: any) => c.lotSlot === slot), 'the vacated bay is not refilled');
  driver.update(.05, { ...idle, use: true }, f.world);
  driver.dispose();
  assert.equal(car.manual, 'parked');
  assert.ok(f.m.cars.includes(car), 'left where the player parked it');
});

test('removing a lot removes its parked cars but not one the player took', () => {
  const f = fixture();
  const taken = f.m.cars.find((c: any) => c.lotSlot);
  const driver = new CarTraveller(false);
  driver.board(f.world, taken);
  driver.dispose();
  f.state.buildings = f.state.buildings.filter((b: any) => b.type !== BT.PARKING);
  for (let i = 0; i < 90; i++) f.manager.update(1 / 60, f.state);
  assert.deepEqual(f.m.cars, [taken]);
});
