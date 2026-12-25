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
function fixture() {
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('takeover', 'Takeover', 'qa', 'QA').state;
  state.grid = createEmptyGrid(); state.buildings = [];
  for (let x = 4; x <= 30; x++) state.buildings.push({ id: `road-${x}`, type: BT.ROAD_STREET, position: { x, z: 10 }, placedBy: 'qa', placedAt: 0 });
  m.createAmbientMesh = () => {
    const mesh = new THREE.Group(); mesh.name = 'selected-detailed-car'; mesh.scale.setScalar(.65);
    mesh.add(new THREE.Mesh(new THREE.BoxGeometry(.52, .2, .23), new THREE.MeshStandardMaterial()));
    return mesh;
  };
  manager.setMaxCars(1);
  for (let i = 0; i < 100 && !m.cars.length; i++) manager.update(1 / 60, state);
  const car = m.cars[0]; assert.ok(car); car.age = 2;
  const world = { traffic: manager, state, surfaceAt: () => 'road', roadSpeedAt: () => 1 } as any;
  return { scene, manager, m, state, car, world };
}

test('taking over retains the actual model, pose and speed while traffic AI relinquishes it', () => {
  const f = fixture(), driver = new CarTraveller(false), mesh = f.car.mesh;
  f.car.v = .6;
  const start = { x: f.car.x, z: f.car.z, yaw: f.car.yaw };
  assert.equal(driver.board(f.world, f.car), true);
  assert.equal(driver.object.children[0].children[0], mesh);
  assert.equal(driver.x, start.x); assert.equal(driver.z, start.z); assert.equal(driver.yaw, start.yaw); assert.equal(driver.v, .6);
  for (let i = 0; i < 120; i++) f.manager.update(1 / 60, f.state);
  assert.equal(f.car.x, start.x); assert.equal(f.car.z, start.z);
  assert.equal(f.m.cars.length, 1);
  for (let i = 0; i < 120; i++) {
    driver.update(1 / 60, { ...idle, forward: true, left: true }, f.world);
    f.manager.update(1 / 60, f.state);
  }
  assert.ok(Math.hypot(driver.x - start.x, driver.z - start.z) > .3);
  assert.ok(Math.abs(driver.yaw - start.yaw) > .1);
  assert.equal(f.car.x, driver.x); assert.equal(f.car.z, driver.z);
  assert.equal(f.car.mesh, mesh);
  driver.dispose();
});

test('getting out parks the original vehicle, retains shared geometry and permits re-entry', () => {
  const f = fixture(), driver = new CarTraveller(false), mesh = f.car.mesh;
  let disposed = 0;
  mesh.children[0].geometry.addEventListener('dispose', () => disposed++);
  driver.board(f.world, f.car);
  driver.update(.05, { ...idle, forward: true }, f.world);
  driver.update(.05, { ...idle, use: true }, f.world);
  assert.equal(driver.handoff?.kind, 'walk');
  assert.ok(Math.hypot(driver.handoff!.x - driver.x, driver.handoff!.z - driver.z) > .15);
  const pose = { x: driver.x, z: driver.z, yaw: driver.yaw };
  driver.dispose();
  assert.equal(disposed, 0);
  assert.equal(mesh.parent, f.scene.getObjectByName('cars'));
  assert.equal(f.car.v, 0);
  f.manager.setMaxCars(0); f.manager.setEnabled(false);
  f.state.buildings = [];
  for (let i = 0; i < 600; i++) f.manager.update(1 / 60, f.state);
  assert.equal(f.car.x, pose.x); assert.equal(f.car.z, pose.z); assert.equal(f.car.yaw, pose.yaw);
  assert.equal(f.manager.nearestRideable(pose.x, pose.z, 1), f.car);
  const next = new CarTraveller(false);
  assert.equal(next.board(f.world, f.car), true);
  assert.equal(next.object.children[0].children[0], mesh);
  next.dispose();
});

test('service vehicles can be driven without emergency AI diverting them', () => {
  const f = fixture(), driver = new CarTraveller(false);
  f.car.service = { kind: 'police', home: 'depot', emergencyId: 'incident', stopsLeft: 2, returning: false, dwell: 0, flashers: [] };
  assert.equal(driver.board(f.world, f.car), true);
  assert.equal(f.car.service.emergencyId, undefined);
  assert.equal(f.m.sendVehicleHome(f.car), false);
  const competitor = new CarTraveller(false);
  assert.equal(competitor.board(f.world, f.car), false, 'two controllers cannot own the same car');
  competitor.dispose(); driver.dispose();
});

test('clearing the city during a drive cannot resurrect or double-dispose the vehicle', () => {
  const f = fixture(), driver = new CarTraveller(false), mesh = f.car.mesh;
  let disposed = 0;
  mesh.children[0].geometry.addEventListener('dispose', () => disposed++);
  driver.board(f.world, f.car);
  f.manager.clear();
  driver.update(.05, idle, f.world);
  assert.equal(driver.handoff?.kind, 'walk');
  driver.dispose();
  assert.equal(f.m.cars.length, 0);
  assert.equal(mesh.parent, null);
  assert.equal(disposed, 1);
});

const { createWheelPivot } = await import('../src/world/VehicleWheels.ts');
test('traffic wheels roll with path travel and freeze when a leader blocks movement', () => {
  const f = fixture();
  const wheel = createWheelPivot(f.car.mesh, .16, .04, .1, .04, true);
  f.car.v = .5; f.car.leaderGap = f.car.controlGap = Infinity;
  f.m.move(f.car, .05);
  assert.ok(wheel.spinner.rotation.z < 0);
  const angle = wheel.spinner.rotation.z;
  f.car.leaderGap = 0;
  f.m.move(f.car, .05);
  assert.equal(wheel.spinner.rotation.z, angle, 'braking against a blocked gap must not spin tyres');
});

test('traffic yields to the player until the wanted pedestrian stops being a traffic obstacle', () => {
  const { manager, car, state } = fixture();
  car.v = 0;
  const x = car.x + Math.cos(car.yaw) * .55;
  const z = car.z - Math.sin(car.yaw) * .55;
  const pose = { x, z, yaw: 0, v: 0 };
  manager.setPlayer({ ...pose, pedestrian: { y: car.mesh.position.y, radius: .04, yield: true } });
  for (let i = 0; i < 120; i++) manager.update(1 / 60, state);
  assert.ok(Math.hypot(car.x - x, car.z - z) > .2);
  assert.ok(car.v <= .02, 'the car stops before contact');

  let impactSpeed = 0;
  manager.setPlayer({
    ...pose,
    pedestrian: {
      y: car.mesh.position.y, radius: .04, yield: false,
      onImpact: speed => { impactSpeed = speed; },
    },
  });
  for (let i = 0; i < 120 && !impactSpeed; i++) manager.update(1 / 60, state);
  assert.ok(impactSpeed > 0, 'the moving vehicle makes contact');
});

test('a boarding hold keeps a stopped car in place until the interaction ends', () => {
  const { manager, car, state } = fixture();
  car.v = 0;
  const start = car.s;
  manager.setPlayer({
    x: car.x, z: car.z + .4, yaw: 0, v: 0,
    pedestrian: { y: car.mesh.position.y, radius: .04, yield: false, boarding: car.mesh },
  });
  for (let i = 0; i < 60; i++) manager.update(1 / 60, state);
  assert.equal(car.s, start);
  manager.setPlayer(null);
  for (let i = 0; i < 15; i++) manager.update(1 / 60, state);
  assert.ok(car.s > start);
});

test('the player spins wheels forward and backward, steers the front axle, and stops against walls', () => {
  const f = fixture(), driver = new CarTraveller(false);
  const front = createWheelPivot(f.car.mesh, .16, .04, .1, .04, true);
  const rear = createWheelPivot(f.car.mesh, -.16, .04, .1, .04, false);
  driver.board(f.world, f.car);
  driver.update(.1, { ...idle, forward: true, left: true }, f.world);
  assert.ok(front.spinner.rotation.z < 0);
  assert.ok(front.steering.rotation.y > 0);
  assert.equal(rear.steering.rotation.y, 0);
  front.spinner.rotation.z = 0;
  driver.v = -.2;
  driver.update(.05, { ...idle, back: true }, f.world);
  assert.ok(front.spinner.rotation.z > 0, 'reverse rolls the wheels in the opposite direction');
  const angle = front.spinner.rotation.z;
  f.world.surfaceAt = () => 'lot';
  driver.update(.05, { ...idle, forward: true }, f.world);
  assert.equal(front.spinner.rotation.z, angle, 'a wall stops both the car and wheels');
  driver.dispose();
});

test('traffic preserves a freight model scale instead of shrinking it to passenger-car size', () => {
  const f = fixture();
  f.car.mesh.scale.setScalar(1.3); f.car.mesh.userData.trafficScale = 1.3;
  for (let i = 0; i < 120; i++) f.manager.update(1 / 60, f.state);
  assert.equal(f.car.mesh.scale.x, 1.3);
  f.car.mesh.userData.trafficScale = undefined;
  f.manager.update(1 / 60, f.state);
  assert.equal(f.car.mesh.scale.x, .65, 'ordinary car scale stays unchanged');
  f.manager.clear();
});

test('following and spawn clearances include a full-length freight trailer in either position', () => {
  const f = fixture();
  const originalPath = f.car.path;
  const truckMesh = new THREE.Group(); truckMesh.scale.setScalar(1.3); truckMesh.userData.trafficScale = 1.3;
  truckMesh.add(new THREE.Mesh(new THREE.BoxGeometry(1, .245, .182), new THREE.MeshStandardMaterial()));
  const path = { xs: [0, 40], zs: [10, 10], ss: [0, 40], length: 40 };
  const truck = { ...f.car, id: 99, mesh: truckMesh, path, x: 11, z: 10, s: 11, seg: 0, yaw: 0, v: 0 };
  Object.assign(f.car, { path, x: 10, z: 10, s: 10, seg: 0, yaw: 0, v: 0 });
  f.m.cars = [f.car, truck]; f.m.buildHash();
  assert.ok(Math.abs(f.m.findOnPath(f.car, 10, 13, false).gap - .1) < 1e-6, 'car stops behind the trailer, not its centre');
  assert.equal(f.m.isOccupied(12, 10, .8), true, 'spawning leaves extra room around a long truck');
  Object.assign(truck, { x: 10, s: 10 }); Object.assign(f.car, { x: 11, s: 11 }); f.m.buildHash();
  assert.ok(Math.abs(f.m.findOnPath(truck, 10, 13, false).gap - .1) < 1e-6, 'truck cab also stops short of the car ahead');
  f.car.path = originalPath; f.m.cars = [f.car];
  f.manager.clear();
});

test('a police station keeps a boardable cruiser in its parking court, facing its street', () => {
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('station', 'Station', 'qa', 'QA').state;
  state.grid = createEmptyGrid(); state.buildings = [];
  for (let x = 4; x <= 30; x++) state.buildings.push({ id: `road-${x}`, type: BT.ROAD_STREET, position: { x, z: 10 }, placedBy: 'qa', placedAt: 0 });
  // South of the road: the station faces north, so its court is turned half round.
  state.buildings.push({ id: 'station', type: BT.POLICE_STATION, position: { x: 12, z: 11 }, placedBy: 'qa', placedAt: 0 });
  manager.setMaxCars(0);
  manager.update(1 / 60, state);
  const unit = m.cars.find((car: any) => car.lotSlot === 'station#unit');
  assert.ok(unit, 'cruiser parked');
  assert.equal(unit.manual, 'parked');
  assert.equal(unit.mesh.userData.vehicleModel, 'police');
  // In the court east of the garage as seen from the street, between the wing and the road.
  assert.ok(unit.x > 12 && unit.x < 12.6, `x ${unit.x}`);
  assert.ok(unit.z > 11.3 && unit.z < 11.9, `z ${unit.z}`);
  // Nose to the road at -z: a vehicle's heading is (cos yaw, -sin yaw).
  assert.ok(Math.abs(-Math.sin(unit.yaw) + 1) < 1e-9, `yaw ${unit.yaw}`);
  assert.equal(manager.nearestRideable(unit.x, unit.z, 0.3), unit);

  const world = { traffic: manager, state, surfaceAt: () => 'road', roadSpeedAt: () => 1 } as any;
  const driver = new CarTraveller(false);
  assert.equal(driver.board(world, unit), true);
  for (let i = 0; i < 90; i++) {
    driver.update(1 / 60, { ...idle, forward: true }, world);
    manager.update(1 / 60, state);
  }
  assert.ok(unit.z < 11.2, 'drives out towards the street');
  // The bay it left stays empty.
  for (let i = 0; i < 120; i++) manager.update(1 / 60, state);
  assert.equal(m.cars.filter((car: any) => car.lotSlot === 'station#unit').length, 0);
  driver.dispose();
});
