import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, carFuelCost, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarManager } = await import('../src/world/CarManager.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');
const { burnFuel, vehicleFuel } = await import('../src/world/explore/CarServices.ts');
const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The player in a car taken from a parking lot, on open ground. */
function drive() {
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('fuel', 'Fuel', 'qa', 'QA').state;
  state.grid = createEmptyGrid();
  state.buildings = [{ id: 'lot', type: BT.PARKING, position: { x: 9, z: 9 }, placedBy: 'qa', placedAt: 0 }];
  m.createAmbientMesh = () => {
    const mesh = new THREE.Group(); mesh.scale.setScalar(.65);
    mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.52, .2, .2), new THREE.MeshStandardMaterial()));
    return mesh;
  };
  manager.setMaxCars(0); manager.setEnabled(false);
  manager.update(1 / 60, state);
  const car = m.cars[0];
  assert.ok(car, 'a parked car to drive');
  const world = {
    traffic: manager, state, surfaceAt: () => 'road', roadSpeedAt: () => 1, obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
    townAt: () => ({ cityId: 'c1', name: 'Test' }),
  } as any;
  const driver = new CarTraveller(false);
  assert.equal(driver.board(world, car), true);
  return { manager, car, world, driver };
}

test('a taken car comes with a part-full tank, which driving burns, faster on the throttle', () => {
  const { car, driver } = drive();
  const start = vehicleFuel(car.mesh);
  assert.ok(start >= .3 && start <= 1);
  const model = new THREE.Group();
  burnFuel(model, 100, true);
  const throttle = 1 - vehicleFuel(model);
  model.userData.fuel = 1;
  burnFuel(model, 100, false);
  assert.ok(1 - vehicleFuel(model) < throttle * .5, 'coasting burns much less');
  assert.ok(throttle > .05 && throttle < .15, `100 cells (1 km) uses about a twelfth of a tank (${throttle})`);
  driver.dispose();
});

test('an empty tank cuts the engine but the brakes still work', () => {
  const dead = new CarDynamics(); dead.fuelled = false;
  let speed = 0;
  for (let i = 0; i < 120; i++) speed = dead.step(1 / 120, speed, { ...idle, forward: true }, true, 1);
  assert.equal(speed, 0, 'no drive from a standstill');
  for (let i = 0; i < 120; i++) speed = dead.step(1 / 120, speed, { ...idle, back: true }, true, 1);
  assert.equal(speed, 0, 'no reverse either');
  speed = 1;
  for (let i = 0; i < 60; i++) speed = dead.step(1 / 120, speed, { ...idle, forward: true }, true, 1);
  assert.ok(speed < 1 && speed > .9, 'it coasts, gently slowing');
  const coasting = speed;
  for (let i = 0; i < 60; i++) speed = dead.step(1 / 120, speed, { ...idle, back: true }, true, 1);
  assert.ok(speed < coasting - .3, 'braking still works');
});

test('running dry on the road stops the car and warns the driver', () => {
  const { car, driver, world } = drive();
  car.mesh.userData.fuel = .1;
  assert.match(driver.prompt()!, /Low fuel \(10%\)/);
  car.mesh.userData.fuel = .001;
  for (let i = 0; i < 600; i++) driver.update(1 / 60, { ...idle, forward: true }, world);
  assert.equal(vehicleFuel(car.mesh), 0);
  assert.match(driver.prompt()!, /Out of fuel/);
  const dry = driver.v;
  for (let i = 0; i < 600; i++) driver.update(1 / 60, { ...idle, forward: true }, world);
  assert.ok(driver.v < dry * .85, `the throttle does nothing; it only coasts down (${dry} → ${driver.v})`);
  assert.match(driver.gearLabel(), /fuel 0%/);
  driver.dispose();
});

test('a gas station fills the tank once the treasury pays', async () => {
  const { car, driver, world } = drive();
  car.mesh.userData.fuel = .25;
  const bills: number[] = [];
  world.typeAt = () => BT.GAS_STATION;
  world.buildingIdAt = () => 'gas:1';
  world.payService = async (service: string, _id: string, amount: number) => {
    assert.equal(service, 'fuel');
    bills.push(carFuelCost(amount));
    return { success: true, cost: carFuelCost(amount) };
  };
  driver.v = .5;
  driver.update(1 / 60, idle, world);
  assert.match(driver.prompt()!, /stop here to fill up \(tank 25%\) · \$34/);
  driver.v = 0;
  driver.update(1 / 60, idle, world);
  assert.match(driver.prompt()!, /paying \$34/);
  await settle();
  for (let i = 0; i < 60; i++) driver.update(1 / 60, idle, world);
  assert.match(driver.prompt()!, /Refuelling/);
  for (let i = 0; i < 240; i++) driver.update(1 / 60, idle, world);
  assert.equal(vehicleFuel(car.mesh), 1);
  assert.match(driver.prompt()!, /tank full/);
  assert.deepEqual(bills, [34]);
  driver.dispose();
});

test('the city sells fuel only at a gas station, and repairs only at a garage', () => {
  const room = new CityRoom('fuel', 'Fuel', 'qa', 'QA');
  room.state.buildings.push(
    { id: 'gas', type: BT.GAS_STATION, position: { x: 3, z: 3 }, placedBy: 'qa', placedAt: 0 },
    { id: 'garage', type: BT.AUTO_GARAGE, position: { x: 5, z: 3 }, placedBy: 'qa', placedAt: 0 },
  );
  room.state.resources.money = 1000;
  assert.equal(carFuelCost(1), 45);
  assert.equal(carFuelCost(.01), 5, 'minimum charge');
  assert.deepEqual(room.payCarService('fuel', 'gas', .5), { success: true, cost: 23 });
  assert.equal(room.state.resources.money, 977);
  assert.match(room.payCarService('fuel', 'garage', .5).error!, /No gas station/);
  assert.match(room.payCarService('repair', 'gas', .5).error!, /No repair garage/);
  assert.match(room.payCarService('fuel', 'gas', 0).error!, /already full/);
  assert.equal(room.state.resources.money, 977);
});
