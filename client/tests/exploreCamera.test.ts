import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { CameraOrbit, clampZoom, ZOOM_MAX, ZOOM_MIN } = await import('../src/world/explore/CameraOrbit.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const world: any = {
  size: 100, surfaceAt: () => 'lot', onSidewalk: () => true, groundY: () => 0,
  obstacles: { hits: () => false, walkableTopAt: () => -Infinity, entranceNear: () => null },
  traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
  boats: { nearestRideable: () => null },
};
const newShot = (zoom = 1) => ({ position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false, zoom });
const turned = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function walker() {
  const t = Object.create(WalkTraveller.prototype) as any;
  Object.assign(t, {
    view: 0, v: 0, y: 0, vy: 0, ground: 0, airborne: false, pitch: -0.08, stride: 0, distance: 0, footPhase: 0,
    outside: null, boarding: null, pose() {}, character: { walk() {}, group: new THREE.Group() }, interior: {},
    held: 0, jet: false, thrust: false, jetpack: { update() {} },
  });
  t.x = t.z = 50;
  t.face(0.4);
  const run = (input: object, seconds: number) => { for (let i = 0; i < seconds * 60; i++) t.update(1 / 60, { ...idle, ...input }, world); };
  return { t, run };
}

test('the camera comes round behind the walker, whose path stays straight', () => {
  for (const [input, turn] of [[{ left: true }, Math.PI / 2], [{ right: true }, -Math.PI / 2], [{ back: true }, Math.PI], [{ forward: true }, 0]] as const) {
    const { t, run } = walker();
    run(input, 3);
    assert.ok(Math.abs(turned(0.4 + turn, t.yaw)) < 1e-6, `faces ${turn}`);
    assert.ok(Math.abs(turned(t.heading, t.yaw)) < 0.02, 'the camera is behind');
    run(input, 3);
    assert.ok(Math.abs(turned(0.4 + turn, t.yaw)) < 1e-6, 'and the walker has not gone in a circle');
  }
});

test('dragging circles a standing walker, and steers a walking one', () => {
  const { t, run } = walker();
  t.update(1 / 60, { ...idle, lookX: 200 }, world);
  run({}, 3);
  assert.equal(t.yaw, 0.4);
  assert.ok(Math.abs(t.heading - (0.4 - 1)) < 1e-9, 'the camera stays where it was dragged');
  run({ forward: true }, 1);
  t.update(1 / 60, { ...idle, forward: true, lookX: 100 }, world);
  run({ forward: true }, 1);
  assert.ok(Math.abs(turned(0.4 - 1.5, t.yaw)) < 1e-6);
  assert.ok(Math.abs(turned(t.heading, t.yaw)) < 1e-6);
});

test('zooming out moves the walker\'s camera back', () => {
  const { t, run } = walker();
  run({}, 0.1);
  const near = newShot(), far = newShot(4);
  t.shot(0, near); t.shot(0, far);
  const from = (s: typeof near) => Math.hypot(s.position.x - t.x * CELL_SIZE, s.position.z - t.z * CELL_SIZE);
  assert.ok(far.position.y > near.position.y, 'and up');
  assert.ok(from(far) / from(near) > 3, `${from(near)} -> ${from(far)}`);
});

test('a vehicle camera can be dragged round and zoomed, and returns once under way', () => {
  const base = () => Object.assign(newShot(), { position: new THREE.Vector3(8, 1, 5), look: new THREE.Vector3(11, 0, 5) });
  const orbit = new CameraOrbit();
  const plain = base(); orbit.apply(plain, 10, 5);
  assert.ok(plain.position.distanceTo(base().position) < 1e-9 && plain.look.distanceTo(base().look) < 1e-9, 'untouched, the view is its own');

  orbit.update(1 / 60, -Math.PI / 0.005, 0, true, 2);
  const front = base(); orbit.apply(front, 10, 5);
  assert.ok(front.position.distanceTo(new THREE.Vector3(12, 1, 5)) < 1e-9, 'half a turn shows the front');
  assert.ok(front.look.distanceTo(new THREE.Vector3(9, 0, 5)) < 1e-9);
  for (let i = 0; i < 300; i++) orbit.update(1 / 60, 0, 0, true, 2);
  const held = base(); orbit.apply(held, 10, 5);
  assert.ok(held.position.distanceTo(front.position) < 1e-9, 'stays while held');
  for (let i = 0; i < 300; i++) orbit.update(1 / 60, 0, 0, false, 0);
  const parked = base(); orbit.apply(parked, 10, 5);
  assert.ok(parked.position.distanceTo(front.position) < 1e-9, 'stays while parked');
  for (let i = 0; i < 300; i++) orbit.update(1 / 60, 0, 0, false, 2);
  const back = base(); orbit.apply(back, 10, 5);
  assert.ok(back.position.distanceTo(base().position) < 0.01, 'comes back behind a moving vehicle');

  orbit.reset(); orbit.zoom = 3;
  const zoomed = base(); orbit.apply(zoomed, 10, 5);
  assert.ok(zoomed.position.distanceTo(new THREE.Vector3(4, 3, 5)) < 1e-9);
  assert.equal(clampZoom(100), ZOOM_MAX); assert.equal(clampZoom(0), ZOOM_MIN);
});
