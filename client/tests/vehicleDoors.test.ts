import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { createCivicDoorPivots, setVehicleDoor, updateVehicleDoors, vehicleDoorIsOpen, vehicleDoorsInUse, disposeVehicleDoors, nearbyVehicleDoor, closedVehicleBounds } = await import('../src/world/VehicleDoors.ts');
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
