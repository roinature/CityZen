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
const { SIDEWALK } = await import('../src/world/RoadSurface.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { TRIPO_ROAD_VEHICLES } = await import('../src/world/TripoVehicles.ts');
const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

/** A full parking lot north of a street, with traffic switched off. */
function fixture() {
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('parking', 'Parking', 'qa', 'QA').state;
  state.grid = createEmptyGrid(); state.buildings = [];
  for (let x = 4; x <= 20; x++) state.buildings.push({ id: `road-${x}`, type: BT.ROAD_STREET, position: { x, z: 10 }, placedBy: 'qa', placedAt: 0 });
  const lots = [7, 8, 9].flatMap(z => [6, 7, 8, 9, 10, 11].map(x => ({ id: `city-1:plan:lot-${x}-${z}`, type: BT.PARKING, position: { x, z }, placedBy: 'qa', placedAt: 0 })));
  state.buildings.push(...lots);
  m.createAmbientMesh = (slot: number, _color: number, parked: boolean) => {
    const mesh = new THREE.Group(); mesh.scale.setScalar(.65);
    mesh.userData.ambient = { slot, parked };
    mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.52, .2, .2), new THREE.MeshStandardMaterial()));
    return mesh;
  };
  manager.setMaxCars(0); manager.setEnabled(false);
  manager.update(1 / 60, state);
  const world = {
    traffic: manager, state, surfaceAt: () => 'lot', roadSpeedAt: () => 1, obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
    townAt: () => ({ cityId: 'c1', name: 'Test' }),
  } as any;
  return { scene, manager, m, state, lots, world };
}

test('parking lots are filled with real, boardable cars in their bays', () => {
  const f = fixture();
  const parked = f.m.cars.filter((c: any) => c.lotSlot);
  assert.ok(parked.length > 0, 'some bays hold cars');
  assert.equal(parked.length, f.m.cars.length, 'traffic is off: only lot cars exist');
  for (const car of parked) {
    assert.equal(car.manual, 'parked');
    assert.equal(car.mesh.parent, f.scene.getObjectByName('cars'));
    assert.ok(car.x > 6 && car.x < 12 && car.z > 7 && car.z < 10 - SIDEWALK, 'inside the lot, clear of the sidewalk');
    assert.equal(f.manager.nearestRideable(car.x, car.z, .05), car);
  }
  // Parked cars stay put and the same set survives further updates.
  const ids = parked.map((c: any) => c.id).join();
  for (let i = 0; i < 180; i++) f.manager.update(1 / 60, f.state);
  assert.equal(f.m.cars.filter((c: any) => c.lotSlot).map((c: any) => c.id).join(), ids);
});

test('some bays hold a cruiser without its rider; none hold a lorry or the ridden sportbike', () => {
  const f = fixture();
  const parked = f.m.cars.filter((c: any) => c.lotSlot);
  const cruisers = parked.filter((c: any) => c.ridgeback || c.longhaul);
  assert.ok(cruisers.length > 0 && cruisers.length < parked.length / 2, `${cruisers.length} of ${parked.length} bays`);
  for (const car of parked) {
    const { slot, parked: empty } = car.mesh.userData.ambient;
    assert.equal(empty, true, 'asked for without a rider');
    assert.ok(slot < 6 || slot === 8 || slot === 9 || (slot >= 10 && slot < 10 + TRIPO_ROAD_VEHICLES.length), `slot ${slot}`);
    assert.equal(!!car.ridgeback, slot === 8);
    assert.equal(!!car.longhaul, slot === 9);
  }
});

test('the player drives a lot car out of its bay; the bay stays empty', () => {
  const f = fixture();
  // A back-row car faces +z, out to the aisle.
  const car = f.m.cars.filter((c: any) => c.lotSlot && Math.sin(c.yaw) < -.9).sort((a: any, b: any) => a.z - b.z)[0];
  assert.ok(car, 'a back-row car');
  const slot = car.lotSlot, start = { x: car.x, z: car.z };
  const driver = new CarTraveller(false);
  assert.equal(driver.board(f.world, car), true);
  for (let i = 0; i < 66; i++) {
    driver.update(1 / 60, { ...idle, forward: true }, f.world);
    f.manager.update(1 / 60, f.state);
  }
  assert.ok(driver.z - start.z > .4, `drove out to the aisle (moved ${driver.z - start.z})`);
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

/** A driver heading +z towards (x, z), starting `back` cells short of it. */
function approachFrom(f: ReturnType<typeof fixture>, x: number, z: number, back: number, speed: number) {
  const driver = new CarTraveller(false);
  driver.x = x; driver.z = z - back; driver.yaw = -Math.PI / 2; driver.v = speed;
  return driver;
}

test('ramming a parked car shoves and spins it, and slows the rammer', () => {
  const f = fixture();
  const car = f.m.cars.find((c: any) => c.lotSlot && c.z < 9.5);
  const start = { x: car.x, z: car.z, yaw: car.yaw };
  // Off-centre, so the hit twists it.
  const driver = approachFrom(f, car.x + .05, car.z, .6, 1.2);
  let minSpeed = Infinity;
  for (let i = 0; i < 30; i++) {
    driver.update(1 / 60, { ...idle, forward: true }, f.world);
    f.manager.update(1 / 60, f.state);
    minSpeed = Math.min(minSpeed, driver.v);
  }
  assert.ok(minSpeed < .9, `the impact costs speed (min ${minSpeed})`);
  for (let i = 0; i < 180; i++) f.manager.update(1 / 60, f.state);
  assert.ok(car.z - start.z > .05, `shoved forward (moved ${car.z - start.z})`);
  assert.notEqual(car.yaw, start.yaw, 'twisted by an off-centre hit');
  assert.equal(car.knock, undefined, 'tyres scrub it to a stop');
  assert.equal(car.lotSlot, undefined, 'its bay is now free and not refilled');
  const resting = { x: car.x, z: car.z };
  for (let i = 0; i < 60; i++) f.manager.update(1 / 60, f.state);
  assert.deepEqual({ x: car.x, z: car.z }, resting);
});

test('a hard hit wrecks a traffic car out of its route; a tap does not', () => {
  const f = fixture();
  const traffic = { ...f.m.cars[0], id: 999, manual: undefined, lotSlot: undefined, lotId: undefined, v: 0, x: 15, z: 10.3, yaw: 0 };
  traffic.mesh = traffic.mesh.clone(); f.scene.add(traffic.mesh);
  f.m.cars.push(traffic);
  assert.equal(f.manager.knock(traffic, .05, 0, 0, 0, 0), false, 'a tap leaves it on its route');
  assert.equal(traffic.manual, undefined);
  assert.equal(f.manager.knock(traffic, 0, .8, .5, 0, .01), true);
  assert.equal(traffic.manual, 'parked');
  assert.ok(traffic.wreckedAt !== undefined);
  for (let i = 0; i < 60; i++) f.manager.update(1 / 60, f.state);
  assert.ok(traffic.z > 10.35, 'thrown sideways');
  // Towed away once it has sat for a while with nobody near.
  f.m.time += 60;
  f.manager.update(1 / 60, f.state);
  assert.ok(!f.m.cars.includes(traffic));
});

const { damageVehicle, disposeVehicleDamage, vehicleDamage } = await import('../src/world/CarDamage.ts');
test('a crash dents only the car that was hit, and accumulates damage', () => {
  // Two cars of one model share their geometry, like the imported fleet.
  const shared = new THREE.BoxGeometry(.52, .2, .2, 8, 2, 4), paint = new THREE.MeshStandardMaterial({ color: 0xc62828 });
  const make = (x: number) => { const g = new THREE.Group(); g.scale.setScalar(.65); g.position.set(x, 0, 0); g.add(new THREE.Mesh(shared, paint)); return g; };
  const hit = make(0), other = make(5);
  const before = Float32Array.from(shared.getAttribute('position').array as Float32Array);
  // Struck on the nose (+x end), pushed back along -x.
  damageVehicle(hit, .17, 0, -1, 0, 1);
  const mesh = hit.children[0] as THREE.Mesh;
  assert.notEqual(mesh.geometry, shared, 'the hit car gets its own copy');
  assert.deepEqual(Float32Array.from(shared.getAttribute('position').array as Float32Array), before, 'the fleet is untouched');
  assert.equal((other.children[0] as THREE.Mesh).geometry, shared);
  const pos = mesh.geometry.getAttribute('position');
  let maxX = -Infinity;
  for (let i = 0; i < pos.count; i++) maxX = Math.max(maxX, pos.getX(i));
  assert.ok(maxX < .26 - 1e-3, 'the nose is pushed in');
  assert.ok((mesh.material as THREE.MeshStandardMaterial).color.getHex() !== 0xc62828, 'paint is scuffed');
  assert.equal(paint.color.getHex(), 0xc62828, 'shared paint is untouched');
  const once = vehicleDamage(hit);
  damageVehicle(hit, .17, 0, -1, 0, 1);
  assert.ok(vehicleDamage(hit) > once && vehicleDamage(hit) <= 1);
  disposeVehicleDamage(hit);
  assert.equal(vehicleDamage(hit), 0);
});

const { repairVehicle } = await import('../src/world/CarDamage.ts');
test('repairs ease dents out gradually and finally restore the shared parts', () => {
  const shared = new THREE.BoxGeometry(.52, .2, .2, 8, 2, 4), paint = new THREE.MeshStandardMaterial({ color: 0x1d4e89 });
  const car = new THREE.Group(); car.scale.setScalar(.65); car.add(new THREE.Mesh(shared, paint));
  const mesh = car.children[0] as THREE.Mesh;
  damageVehicle(car, .17, 0, -1, 0, 3);
  const maxX = () => { const p = mesh.geometry.getAttribute('position'); let m = -Infinity; for (let i = 0; i < p.count; i++) m = Math.max(m, p.getX(i)); return m; };
  const dented = maxX(), full = vehicleDamage(car);
  repairVehicle(car, full / 2);
  assert.ok(Math.abs(vehicleDamage(car) - full / 2) < 1e-9);
  assert.ok(maxX() > dented && maxX() < .26, 'halfway: the nose is partly back out');
  assert.equal(repairVehicle(car, 1), 0);
  assert.equal(mesh.geometry, shared, 'the original shared geometry is back');
  assert.equal(mesh.material, paint);
  assert.equal(vehicleDamage(car), 0);
  // It can be damaged again afterwards.
  damageVehicle(car, .17, 0, -1, 0, 1);
  assert.ok(vehicleDamage(car) > 0 && mesh.geometry !== shared);
});

test('stopping on a garage forecourt repairs the car; driving through does not', () => {
  const f = fixture();
  const car = f.m.cars.find((c: any) => c.lotSlot);
  const driver = new CarTraveller(false);
  driver.board(f.world, car);
  damageVehicle(car.mesh, car.x + .17, car.z, -1, 0, 2.5);
  const damaged = vehicleDamage(car.mesh);
  assert.ok(damaged > .6);
  let garage = false;
  f.world.typeAt = () => garage ? BT.AUTO_GARAGE : BT.PARKING;
  driver.update(1 / 60, idle, f.world);
  assert.equal(driver.prompt(), null, 'no garage, no repairs');
  garage = true;
  driver.v = 1;
  driver.update(1 / 60, idle, f.world);
  assert.match(driver.prompt()!, /stop here/);
  driver.v = 0;
  for (let i = 0; i < 60; i++) driver.update(1 / 60, idle, f.world);
  assert.match(driver.prompt()!, /Repairing/);
  assert.ok(vehicleDamage(car.mesh) < damaged - .2, 'about a quarter fixed per second');
  for (let i = 0; i < 300; i++) driver.update(1 / 60, idle, f.world);
  assert.equal(vehicleDamage(car.mesh), 0);
  assert.match(driver.prompt()!, /good as new/);
  driver.dispose();
});

const { carRepairCost } = await import('@cityzen/shared');
test('the city room charges the treasury for garage repairs', () => {
  const room = new CityRoom('garage', 'Garage', 'qa', 'QA');
  room.state.buildings.push({ id: 'g:1', type: BT.AUTO_GARAGE, position: { x: 3, z: 3 }, placedBy: 'qa', placedAt: 0 });
  room.state.resources.money = 10_000;
  assert.equal(carRepairCost(1), 6000);
  assert.equal(carRepairCost(0.01), 100, 'minimum charge');
  assert.equal(carRepairCost(0), 0);
  assert.deepEqual(room.payCarService('repair', 'g:1', 0.5), { success: true, cost: 3000 });
  assert.equal(room.state.resources.money, 7000);
  assert.equal(room.payCarService('repair', 'nope', 0.5).success, false, 'must be a real garage');
  assert.equal(room.payCarService('repair', 'g:1', 0).success, false, 'nothing to repair');
  room.state.resources.money = 100;
  const broke = room.payCarService('repair', 'g:1', 1);
  assert.equal(broke.success, false);
  assert.match(broke.error!, /Insufficient funds/);
  assert.equal(room.state.resources.money, 100, 'a refused bill takes nothing');
  room.unlimitedMoney = true;
  assert.equal(room.payCarService('repair', 'g:1', 1).success, true);
  assert.equal(room.state.resources.money, 100);
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('garage repairs wait for the treasury, and a refused bill blocks them', async () => {
  const f = fixture();
  const car = f.m.cars.find((c: any) => c.lotSlot);
  const driver = new CarTraveller(false);
  driver.board(f.world, car);
  damageVehicle(car.mesh, car.x + .17, car.z, -1, 0, 2);
  const damaged = vehicleDamage(car.mesh);
  const bills: number[] = [];
  let funds = 0;
  f.world.typeAt = () => BT.AUTO_GARAGE;
  f.world.buildingIdAt = () => 'g:1';
  f.world.payService = async (_service: string, _id: string, damage: number) => {
    const cost = carRepairCost(damage);
    if (cost > funds) return { success: false, error: `Insufficient funds (need $${cost})` };
    funds -= cost; bills.push(cost);
    return { success: true, cost };
  };
  driver.v = 0;
  driver.update(1 / 60, idle, f.world);
  assert.match(driver.prompt()!, /paying \$/);
  await settle();
  for (let i = 0; i < 60; i++) driver.update(1 / 60, idle, f.world);
  assert.match(driver.prompt()!, /Insufficient funds/);
  assert.equal(vehicleDamage(car.mesh), damaged, 'no money, no repairs');
  // The city gets richer; the garage asks again after a moment.
  funds = 10_000;
  for (let i = 0; i < 200; i++) driver.update(1 / 60, idle, f.world);
  await settle();
  for (let i = 0; i < 360; i++) driver.update(1 / 60, idle, f.world);
  assert.equal(vehicleDamage(car.mesh), 0);
  assert.deepEqual(bills, [carRepairCost(damaged)], 'charged once, for the whole job');
  driver.dispose();
});

test('leaving mid-repair keeps the paid credit; coming back costs nothing more', async () => {
  const f = fixture();
  const car = f.m.cars.find((c: any) => c.lotSlot);
  const driver = new CarTraveller(false);
  driver.board(f.world, car);
  damageVehicle(car.mesh, car.x + .17, car.z, -1, 0, 2);
  let inGarage = true, bills = 0;
  f.world.typeAt = () => inGarage ? BT.AUTO_GARAGE : BT.PARKING;
  f.world.buildingIdAt = () => 'g:1';
  f.world.payService = async (_service: string, _id: string, damage: number) => { bills++; return { success: true, cost: carRepairCost(damage) }; };
  driver.v = 0;
  driver.update(1 / 60, idle, f.world);
  await settle();
  for (let i = 0; i < 60; i++) driver.update(1 / 60, idle, f.world);
  assert.ok(vehicleDamage(car.mesh) > 0, 'still mid-repair');
  inGarage = false;
  driver.update(1 / 60, idle, f.world);
  inGarage = true;
  driver.v = .5;
  driver.update(1 / 60, idle, f.world);
  assert.match(driver.prompt()!, /finish your paid repair/);
  driver.v = 0;
  for (let i = 0; i < 360; i++) driver.update(1 / 60, idle, f.world);
  assert.equal(vehicleDamage(car.mesh), 0);
  assert.equal(bills, 1);
  driver.dispose();
});

const { absorbBump } = await import('../src/world/CarDamage.ts');
test('the driven car shrugs off scrapes and its first knocks, but not a big crash', () => {
  const car = new THREE.Group();
  // Scrapes never dent, however many.
  for (let i = 0; i < 50; i++) assert.equal(absorbBump(car, 0.3, 0), 0);
  // A few 30 km/h knocks are soaked up; then they start to dent.
  assert.equal(absorbBump(car, 30 / 36, 0), 0);
  assert.equal(absorbBump(car, 30 / 36, 0), 0);
  assert.equal(absorbBump(car, 30 / 36, 0), 0);
  assert.ok(absorbBump(car, 30 / 36, 0) > 0);
  // Half a minute later the bumpers are good again.
  assert.equal(absorbBump(car, 30 / 36, 40), 0);
  // A 100 km/h crash always dents, even on a fresh car.
  assert.ok(absorbBump(new THREE.Group(), 100 / 36, 0) > 0.5);
});


test('parked era cars keep their model instead of acquiring modern replacement flags', () => {
  const f = fixture();
  f.m.createAmbientMesh = () => {
    const mesh = new THREE.Group();
    mesh.userData.isDlcVehicle = true;
    mesh.userData.dlcVehicleId = 'ww2-times:willys-jeep';
    return mesh;
  };
  const car = f.m.createParkedCar({ key: 'era#0', lotId: 'era', x: 20, z: 20, yaw: 0, roll: 0 });
  assert.ok(car);
  assert.equal(car.mesh.userData.dlcVehicleId, 'ww2-times:willys-jeep');
  assert.equal(car.pickupColor, undefined, 'the modern pickup loader must not replace this Jeep');
  assert.equal(car.manual, 'parked');
});
