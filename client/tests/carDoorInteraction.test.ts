import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { createVehicleDoorPivots, vehicleDoorIsOpen, vehicleDoorOpenness, updateVehicleDoors, disposeVehicleDoors } = await import('../src/world/VehicleDoors.ts');
const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

function fixture(side: -1 | 1, yaw: number) {
  const mesh = new THREE.Group(); mesh.scale.setScalar(.65); mesh.position.set(30, .03, 20); mesh.rotation.y = yaw;
  mesh.userData.vehicleModel = 'pickup';
  createVehicleDoorPivots(mesh, 'pickup'); createVehicleDoorPivots(mesh, 'pickup', 'rear');
  const car = { id: 1, mesh, x: 30, z: 20, yaw, v: 0, leaving: -1 };
  const t = Object.create(WalkTraveller.prototype) as any;
  const start = new THREE.Vector3(.047, 0, side * .19).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
  let held = 0;
  Object.assign(t, {
    // Object.create skips the class's field defaults, so set the ones update reads.
    zoom: 1, lift: 0, aim: 0, aimHold: 0, cooldown: 0,
    view: 0, v: 0, y: .02, vy: 0, ground: .02, airborne: false, pitch: -.08, stride: 0, distance: 0, footPhase: 0,
    x: car.x + start.x, z: car.z + start.z, yaw, heading: yaw, way: null, wayKeys: 0, course: yaw,
    outside: null, boarding: null, handoff: null, parachuteState: null, pose() {}, interior: {}, avoidTraffic() {},
    held: 0, jet: false, thrust: 0, jetpack: { update() {} },
    character: { walk() {}, group: new THREE.Group(), reachForDoor(_point: THREE.Vector3, weight: number) { held = weight; return 'L'; } },
  });
  const world: any = {
    surfaceAt: () => 'road', groundY: () => .02,
    obstacles: { entranceNear: () => null, hits: () => false, walkableTopAt: () => -Infinity },
    traffic: { nearestRideable: () => car, getCars: () => [car], setPlayer() {} },
    boats: { nearestRideable: () => null },
  };
  const step = (input = {}) => { t.update(1 / 60, { ...idle, ...input }, world); updateVehicleDoors(1 / 60); };
  return { t, mesh, car, world, step, held: () => held };
}

test('boarding walks to the handle, grips before swinging, and hands off only after opening and releasing', () => {
  for (const side of [-1, 1] as const) for (const yaw of [0, 1.2, -2.4]) {
    const f = fixture(side, yaw), { t, step, mesh } = f;
    step({ use: true });
    assert.equal(vehicleDoorIsOpen(mesh, side), false, 'pressing E cannot open a distant door');
    assert.equal(t.handoff, null);
    let walked = 0, pulled = false;
    for (let frame = 0; frame < 600 && !t.handoff; frame++) {
      const previous = new THREE.Vector2(t.x, t.z), phase = t.boarding?.phase;
      step();
      const moved = previous.distanceTo(new THREE.Vector2(t.x, t.z));
      if (phase === 'approach') {
        assert.ok(moved <= .285 / 60 + 1e-8, 'approach uses walking speed without teleporting');
        walked += moved;
        assert.equal(vehicleDoorOpenness(mesh, side), 0);
      }
      if (vehicleDoorOpenness(mesh, side) > 0 && t.boarding?.phase === 'swing') {
        assert.equal(f.held(), 1, 'hand grips the handle throughout the swing'); pulled = true;
      }
      if (t.boarding) assert.equal(t.handoff, null, 'no transfer while still holding the door');
    }
    assert.ok(walked > .05 && pulled);
    assert.equal(t.handoff?.kind, 'drive');
    assert.equal(t.handoff.target, f.car);
    assert.equal(vehicleDoorOpenness(mesh, side), 1);
    assert.equal(vehicleDoorIsOpen(mesh, -side as -1 | 1), false);
    disposeVehicleDoors(mesh);
  }
});

test('manual rear-door opening stays on foot and walking away cancels a pull without leaving the hinge locked', () => {
  const { t, mesh, step } = fixture(1, .8);
  t.beginDoorInteraction({ id: 1, mesh, x: 30, z: 20, yaw: .8, v: 0 }, 1, 'rear', false);
  while (t.boarding?.phase !== 'swing') step();
  for (let i = 0; i < 20; i++) step();
  const before = vehicleDoorOpenness(mesh, 1, 'rear');
  assert.ok(before > 0 && before < 1);
  step({ forward: true });
  assert.equal(t.boarding, null);
  assert.equal(t.handoff, null, 'F never boards the car');
  for (let i = 0; i < 60; i++) updateVehicleDoors(1 / 60);
  assert.equal(vehicleDoorOpenness(mesh, 1, 'rear'), 1, 'cancelled pull releases control to the ordinary door animation');
  assert.equal(vehicleDoorOpenness(mesh, 1), 0, 'front door stays shut');
  disposeVehicleDoors(mesh);
});

test('F can close the same rear door from its swung-out handle without opening the front door', () => {
  for (const side of [-1, 1] as const) {
    const { t, mesh, car, step } = fixture(side, .8);
    t.beginDoorInteraction(car, side, 'rear', false);
    for (let i = 0; i < 600 && t.boarding; i++) step();
    assert.equal(t.boarding, null);
    assert.equal(vehicleDoorOpenness(mesh, side, 'rear'), 1);
    step({ door: true });
    assert.equal(t.boarding?.row, 'rear');
    assert.equal(t.boarding?.open, false);
    for (let i = 0; i < 600 && t.boarding; i++) step();
    assert.equal(vehicleDoorOpenness(mesh, side, 'rear'), 0);
    assert.equal(vehicleDoorIsOpen(mesh, side), false, 'the front door is untouched');
    assert.equal(t.handoff, null);
    disposeVehicleDoors(mesh);
  }
});

test('a blocked approach stops on foot with the door still shut', () => {
  const { t, mesh, step, world } = fixture(1, 0);
  step({ use: true });
  const position = [t.x, t.z];
  world.obstacles.hits = () => true;
  step();
  assert.equal(t.boarding, null);
  assert.deepEqual([t.x, t.z], position);
  assert.equal(t.handoff, null);
  assert.equal(vehicleDoorIsOpen(mesh, 1), false);
  disposeVehicleDoors(mesh);
});

test('E at a stopped car’s front corner holds it while the walker approaches the side door', () => {
  for (const side of [-1, 1] as const) {
    const { t, car, mesh, step, world } = fixture(side, 1.2);
    const corner = new THREE.Vector3(.42, 0, side * .10).applyAxisAngle(THREE.Object3D.DEFAULT_UP, car.yaw);
    t.x = car.x + corner.x;
    t.z = car.z + corner.z;
    step({ use: true, forward: true });
    assert.equal(t.trafficPose(world)?.pedestrian.boarding, mesh);
    assert.equal(t.trafficPose(world, () => {})?.pedestrian.boarding, undefined);
    for (let i = 0; i < 300 && !t.handoff; i++) step({ forward: i < 10 });
    assert.equal(t.handoff?.target, car);
    assert.equal(vehicleDoorIsOpen(mesh, side), true);
    disposeVehicleDoors(mesh);
  }
});

test('a camera zoom that is not a number gives no lift instead of freezing the walk', () => {
  const { t, step } = fixture(1, 0);
  t.zoom = undefined;
  step({ forward: true });
  assert.equal(t.lift, 0);
  assert.ok(Number.isFinite(t.x) && Number.isFinite(t.z));
});
