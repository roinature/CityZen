import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { autoCloseVehicleDoors, createVehicleDoorPivots, createCivicDoorPivots, setVehicleDoor, updateVehicleDoors, vehicleDoorIsOpen, vehicleDoorsInUse, disposeVehicleDoors, nearbyVehicleDoor, closedVehicleBounds } = await import('../src/world/VehicleDoors.ts');
const advance = (seconds: number) => { for (let i = 0; i < Math.ceil(seconds * 60); i++) updateVehicleDoors(1 / 60); };
function fixture() {
  const car = new THREE.Group(), pivots = createCivicDoorPivots(car);
  for (const side of [-1, 1] as const) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(.17, .11, .004));
    panel.position.set(-.085, .05, 0);
    pivots[side].add(panel);
  }
  return { car, pivots };
}

test('doors swing outwards independently and do not affect other instances', () => {
  const a = fixture(), b = fixture();
  setVehicleDoor(a.car, 1, true); advance(.2);
  assert.ok(a.pivots[1].rotation.y > 0 && a.pivots[1].rotation.y < Math.PI * .38);
  assert.equal(a.pivots[-1].rotation.y, 0);
  assert.equal(b.pivots[1].rotation.y, 0);
  setVehicleDoor(a.car, -1, true); advance(.5);
  assert.equal(a.pivots[-1].rotation.y, -a.pivots[1].rotation.y);
  const trailing = new THREE.Vector3(-.1, 0, 0).applyMatrix4(a.pivots[1].matrix.makeRotationY(a.pivots[1].rotation.y));
  assert.ok(trailing.z > 0, 'trailing edge opens away from the cabin');
  setVehicleDoor(a.car, 1, false); setVehicleDoor(a.car, -1, false); advance(.5);
  assert.equal(a.pivots[1].rotation.y, 0); assert.equal(a.pivots[-1].rotation.y, 0);
  assert.equal(vehicleDoorsInUse(a.car), false);
  disposeVehicleDoors(a.car); disposeVehicleDoors(b.car);
});

test('automatic cycles hold fully open then close, while manually opened doors stay open', () => {
  const { car, pivots } = fixture();
  setVehicleDoor(car, 1, true, .5); setVehicleDoor(car, -1, true);
  advance(.4); assert.equal(pivots[1].rotation.y, Math.PI * .38);
  advance(.3); assert.equal(vehicleDoorIsOpen(car, 1), true);
  advance(.8); assert.equal(pivots[1].rotation.y, 0);
  assert.equal(pivots[-1].rotation.y, -Math.PI * .38);
  disposeVehicleDoors(car);
});

test('boarding measures the closed body without snapping the open door shut', () => {
  const { car, pivots } = fixture();
  const closed = closedVehicleBounds(car);
  setVehicleDoor(car, 1, true); advance(.5);
  const angle = pivots[1].rotation.y;
  const open = new THREE.Box3().setFromObject(car);
  assert.ok(open.max.z > closed.max.z);
  assert.deepEqual(closedVehicleBounds(car), closed);
  assert.equal(pivots[1].rotation.y, angle);
  disposeVehicleDoors(car);
});

test('door reach respects side, distance, speed and rotated region coordinates', () => {
  const { car } = fixture();
  const target = { id: 1, mesh: car, x: 80, z: -20, yaw: Math.PI / 2, v: 0 };
  assert.equal(nearbyVehicleDoor([target], 80.2, -20)?.side, 1);
  assert.equal(nearbyVehicleDoor([target], 79.8, -20)?.side, -1);
  assert.equal(nearbyVehicleDoor([target], 82, -20), null);
  target.v = .1; assert.equal(nearbyVehicleDoor([target], 80.2, -20), null);
  disposeVehicleDoors(car);
});

test('disposed vehicles leave the animation queue', () => {
  const { car, pivots } = fixture();
  setVehicleDoor(car, 1, true); disposeVehicleDoors(car); advance(1);
  assert.equal(pivots[1].rotation.y, 0);
  assert.equal(vehicleDoorsInUse(car), false);
});


test('Cheetah doors lift upward independently and close back to their exact rest pose', () => {
  const car = new THREE.Group(), pivots = createVehicleDoorPivots(car, 'cheetah');
  car.userData.vehicleModel = 'cheetah';
  for (const side of [-1, 1] as const) {
    pivots[side].add(new THREE.Mesh(new THREE.BoxGeometry(.16, .06, .005).translate(-.08, 0, 0)));
  }
  const before = closedVehicleBounds(car);
  setVehicleDoor(car, 1, true); advance(.5);
  assert.ok(pivots[1].rotation.z < -1);
  assert.equal(pivots[-1].rotation.z, 0);
  assert.ok(new THREE.Box3().setFromObject(car).max.y > before.max.y + .1, 'door rises above the roof');
  assert.deepEqual(closedVehicleBounds(car), before);
  assert.ok(pivots[1].rotation.z < -1, 'measuring the body restores the lifted pose');
  setVehicleDoor(car, -1, true); advance(.5);
  assert.equal(pivots[1].rotation.z, pivots[-1].rotation.z);
  assert.equal(pivots[1].rotation.y, -pivots[-1].rotation.y);
  setVehicleDoor(car, 1, false); setVehicleDoor(car, -1, false); advance(.5);
  for (const side of [-1, 1] as const) {
    assert.equal(pivots[side].rotation.z, 0); assert.equal(Math.abs(pivots[side].rotation.y), 0);
  }
  assert.equal(vehicleDoorsInUse(car), false);
  disposeVehicleDoors(car);
});


test('MINI handles select front or rear doors independently on each side', () => {
  const car = new THREE.Group(); car.scale.setScalar(.65); car.userData.vehicleModel = 'mini';
  const front = createVehicleDoorPivots(car, 'mini'), rear = createVehicleDoorPivots(car, 'mini', 'rear');
  const target = { id: 10, mesh: car, x: 20, z: 30, yaw: 0, v: 0 };
  assert.equal(nearbyVehicleDoor([target], 20.025, 30.15)?.row, 'front');
  assert.equal(nearbyVehicleDoor([target], 19.935, 30.15)?.row, 'rear');
  assert.equal(nearbyVehicleDoor([target], 19.935, 29.85)?.side, -1);
  setVehicleDoor(car, 1, true, null, 'rear'); advance(.5);
  assert.ok(rear[1].rotation.y > 1);
  assert.equal(rear[-1].rotation.y, 0);
  assert.equal(front[1].rotation.y, 0); assert.equal(front[-1].rotation.y, 0);
  assert.equal(vehicleDoorIsOpen(car, 1), false);
  assert.equal(vehicleDoorIsOpen(car, 1, 'rear'), true);
  disposeVehicleDoors(car);
});

test('boarding closes open MINI passenger doors while holding the entry door open', () => {
  const car = new THREE.Group();
  const front = createVehicleDoorPivots(car, 'mini'), rear = createVehicleDoorPivots(car, 'mini', 'rear');
  setVehicleDoor(car, 1, true); setVehicleDoor(car, -1, true, null, 'rear');
  autoCloseVehicleDoors(car, .1);
  setVehicleDoor(car, 1, true); // Entry animation owns this door until the player is seated.
  advance(1);
  assert.equal(rear[-1].rotation.y, 0);
  assert.ok(front[1].rotation.y > 1);
  setVehicleDoor(car, 1, false); advance(.5);
  assert.equal(vehicleDoorsInUse(car), false, 'a manually opened rear door cannot strand the driver');
  disposeVehicleDoors(car);
});

test('Fiesta long front doors swing independently and return to the measured closed body', () => {
  const car = new THREE.Group(); car.scale.setScalar(.65); car.userData.vehicleModel = 'fiesta';
  const pivots = createVehicleDoorPivots(car, 'fiesta');
  for (const side of [-1, 1] as const) {
    pivots[side].add(new THREE.Mesh(new THREE.BoxGeometry(.16, .13, .005).translate(-.08, 0, 0)));
  }
  const before = closedVehicleBounds(car);
  const target = { id: 11, mesh: car, x: 50, z: 20, yaw: 0, v: 0 };
  assert.equal(nearbyVehicleDoor([target], 50, 20.18)?.side, 1);
  assert.equal(nearbyVehicleDoor([target], 50, 19.82)?.side, -1);
  assert.equal(nearbyVehicleDoor([target], 50, 20.18)?.row, 'front');
  setVehicleDoor(car, 1, true); advance(.5);
  assert.ok(pivots[1].rotation.y > 1); assert.equal(pivots[-1].rotation.y, 0);
  assert.deepEqual(closedVehicleBounds(car), before, 'boarding measures the closed footprint');
  assert.ok(pivots[1].rotation.y > 1, 'measurement preserves the open door');
  setVehicleDoor(car, 1, false); advance(.5);
  assert.equal(vehicleDoorsInUse(car), false);
  assert.deepEqual(closedVehicleBounds(car), before);
  assert.equal(setVehicleDoor(car, 1, true, null, 'rear'), false, 'three-door hatch has no rear side doors');
  disposeVehicleDoors(car);
});

test('Kansai cab doors are reached at the front and leave tyre geometry on the van', async () => {
  const { readFile } = await import('node:fs/promises');
  const bytes = await readFile(new URL('../public/models/kansai-spirit/kansai-spirit-doors.glb', import.meta.url));
  const asset = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  for (const side of ['left', 'right']) {
    const node = asset.nodes.find((node: { name: string }) => node.name === `kansai-door-${side}`);
    assert.ok(node && node.mesh !== undefined);
    const materials = asset.meshes[node.mesh].primitives.map((part: { material: number }) => asset.materials[part.material].name);
    assert.ok(materials.includes('kansai-glass'), 'cab window follows the door');
    assert.ok(materials.includes('kansai-body_two'), 'textured door skin follows the hinge');
    assert.ok(!materials.includes('kansai-wheels_and_bottom'), 'wheel arches do not cut out the tyres');
  }
  const car = new THREE.Group(); car.scale.setScalar(.65); car.userData.vehicleModel = 'kansai';
  const pivots = createVehicleDoorPivots(car, 'kansai');
  const target = { id: 12, mesh: car, x: 10, z: 20, yaw: 0, v: 0 };
  assert.equal(nearbyVehicleDoor([target], 10.098, 20.18)?.side, 1);
  assert.equal(nearbyVehicleDoor([target], 10.098, 19.82)?.side, -1);
  assert.equal(nearbyVehicleDoor([target], 9.7, 20.18), null, 'rear cargo windows do not operate the cab doors');
  setVehicleDoor(car, 1, true); advance(.5);
  assert.ok(pivots[1].rotation.y > 1); assert.equal(pivots[-1].rotation.y, 0);
  setVehicleDoor(car, 1, false); advance(.5);
  assert.equal(vehicleDoorsInUse(car), false);
  disposeVehicleDoors(car);
});

test('Chevrolet crew cab has four glass-and-paint doors while the bed and tyres stay fixed', async () => {
  const { readFile } = await import('node:fs/promises');
  const bytes = await readFile(new URL('../public/models/chevrolet-pickup/pickup-doors.glb', import.meta.url));
  const asset = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  for (const row of ['front', 'rear']) for (const side of ['left', 'right']) {
    const name = `pickup-door-${row === 'rear' ? 'rear-' : ''}${side}`;
    const node = asset.nodes.find((node: { name: string }) => node.name === name);
    assert.ok(node && node.mesh !== undefined);
    const parts = asset.meshes[node.mesh].primitives;
    const materials = parts.map((part: { material: number }) => asset.materials[part.material].name);
    assert.ok(materials.includes('pickup-glass')); assert.ok(materials.includes('pickup-paint'));
    assert.ok(!materials.includes('pickup-rubber'), 'tyres remain on the truck');
    for (const part of parts) assert.ok(asset.accessors[part.attributes.POSITION].min[0] > -.1, 'bed stays on the static body');
  }
  const car = new THREE.Group(); car.scale.setScalar(.65); car.userData.vehicleModel = 'pickup';
  const front = createVehicleDoorPivots(car, 'pickup'), rear = createVehicleDoorPivots(car, 'pickup', 'rear');
  const target = { id: 13, mesh: car, x: 10, z: 20, yaw: 0, v: 0 };
  assert.equal(nearbyVehicleDoor([target], 10.0465, 20.18)?.row, 'front');
  assert.equal(nearbyVehicleDoor([target], 9.9928, 20.18)?.row, 'rear');
  setVehicleDoor(car, 1, true, null, 'rear'); advance(.5);
  assert.ok(rear[1].rotation.y > 1); assert.equal(front[1].rotation.y, 0); assert.equal(rear[-1].rotation.y, 0);
  autoCloseVehicleDoors(car, .1); advance(.6);
  assert.equal(vehicleDoorsInUse(car), false);
  disposeVehicleDoors(car);
});
