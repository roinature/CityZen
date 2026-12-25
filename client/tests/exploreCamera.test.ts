import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });
const { CameraOrbit, HoverLook, clampZoom, ZOOM_MAX, ZOOM_MIN } = await import('../src/world/explore/CameraOrbit.ts');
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
    held: 0, jet: false, thrust: 0, jetpack: { update() {} }, lift: 0, zoom: 1,
  });
  t.x = t.z = 50;
  t.face(0.4);
  const run = (input: object, seconds: number) => { for (let i = 0; i < seconds * 60; i++) t.update(1 / 60, { ...idle, ...input }, world); };
  return { t, run };
}

test('WASD moves relative to the camera without immediate camera turn, then gently aligns after a few steps', () => {
  const cases = [
    [{ forward: true }, 0.4, false, 'W walks away from camera'],
    [{ back: true }, 0.4 + Math.PI, false, 'S walks toward camera without flipping'],
    [{ left: true }, 0.4 + Math.PI / 2, true, 'A walks left then camera gently aligns'],
    [{ right: true }, 0.4 - Math.PI / 2, true, 'D walks right then camera gently aligns'],
    [{ forward: true, left: true }, 0.4 + Math.PI / 4, true, 'W+A walks diagonally then camera gently aligns'],
  ] as const;
  for (const [input, expectedDir, shouldAlign, label] of cases) {
    const { t, run } = walker();
    // First ~2 steps: camera stays completely fixed (zero immediate yank).
    run(input, 0.5);
    assert.ok(Math.abs(turned(0.4, t.heading)) < 1e-6, `${label}: camera stays fixed during initial steps`);
    assert.ok(Math.abs(turned(expectedDir, t.yaw)) < 0.05, `${label}: body turns to travel direction`);
    // Continue walking straight for a few seconds without touching look:
    // off-axis side/diagonal walks gently realign the camera while the path stays straight.
    const x0 = t.x, z0 = t.z;
    run(input, 3.0);
    const moved = Math.atan2(-(t.z - z0), t.x - x0);
    assert.ok(Math.abs(turned(expectedDir, moved)) < 0.02, `${label}: keeps walking straight while camera aligns`);
    if (shouldAlign) {
      assert.ok(Math.abs(turned(t.heading, expectedDir)) < 0.35, `${label}: camera slowly aligns behind walker`);
    } else {
      assert.ok(Math.abs(turned(0.4, t.heading)) < 1e-6, `${label}: camera stays steady`);
    }
  }
});

test('looking around orbits freely without changing the active walking direction, then gently realigns after a pause', () => {
  const { t, run } = walker();
  t.update(1 / 60, { ...idle, lookX: 200 }, world);
  run({}, 3);
  assert.equal(t.yaw, 0.4, 'standing body stays put when looking around');
  assert.ok(Math.abs(t.heading - (0.4 - 1)) < 1e-9, 'standing camera stays where it was moved');
  // Pressing W starts walking in the current camera direction.
  run({ forward: true }, 1);
  assert.ok(Math.abs(turned(0.4 - 1, t.yaw)) < 1e-6, 'pressing W walks along the camera view');
  // Looking sideways while still holding W does NOT bend the walking path, and holds for the grace delay.
  const x0 = t.x, z0 = t.z;
  t.update(1 / 60, { ...idle, forward: true, lookX: 200 }, world);
  run({ forward: true }, 0.8);
  assert.ok(Math.abs(turned(0.4 - 2, t.heading)) < 1e-6, 'camera holds look during grace delay');
  assert.ok(Math.abs(turned(0.4 - 1, t.yaw)) < 1e-6, 'character keeps facing the original walking direction');
  const moved = Math.atan2(-(t.z - z0), t.x - x0);
  assert.ok(Math.abs(turned(0.4 - 1, moved)) < 1e-4, 'character keeps walking straight despite camera look');
  // Continuing to walk without further look input gently drifts the camera back behind the walker.
  run({ forward: true }, 3.0);
  assert.ok(Math.abs(turned(t.heading, 0.4 - 1)) < 0.3, 'camera gently realigns behind walking direction');
  assert.ok(Math.abs(turned(0.4 - 1, t.yaw)) < 1e-6, 'walking direction stayed straight');
  // Releasing and pressing W after looking elsewhere adopts the new camera direction.
  run({}, 0.1);
  t.update(1 / 60, { ...idle, lookX: 200 }, world);
  const looked = t.heading;
  run({ forward: true }, 0.6);
  assert.ok(Math.abs(turned(looked, t.yaw)) < 1e-6, 'fresh press of W walks toward the new camera view');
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

test('the walker\'s camera tips down to see over a building, and comes in only when it cannot', () => {
  // A block behind the walker: lower than the zoomed-out camera, then a tower.
  const behind = (top: number) => ({
    ...world,
    obstacles: { ...world.obstacles, hits: (x: number, _z: number, r: number, y = 0) => x - r <= 49.5 && x + r >= 48.5 && y < top },
  });
  const settle = (top: number) => {
    const { t } = walker();
    t.face(0);
    const shot = newShot(4);
    t.shot(0, shot);
    for (let i = 0; i < 180; i++) t.update(1 / 60, idle, behind(top));
    t.world = behind(top);
    t.shot(0, shot);
    return { t, shot };
  };
  const sees = (t: any, s: ReturnType<typeof newShot>, top: number) => {
    for (let i = 1; i < 100; i++) {
      const x = t.x + (s.position.x - t.x) * i / 100, y = 0.17 + (s.position.y - 0.17) * i / 100;
      if (x <= 49.5 && x >= 48.5 && y < top) return false;
    }
    return true;
  };
  const open = settle(0), low = settle(0.8), tower = settle(50);
  const arm = (s: ReturnType<typeof newShot>) => Math.hypot(s.position.x - 50, s.position.y - 0.17, s.position.z - 50);
  assert.equal(open.t.lift, 0);
  assert.ok(sees(open.t, open.shot, 0.8) === false, 'the block would hide the walker from the open-ground camera');
  assert.ok(low.t.lift > 0.1 && sees(low.t, low.shot, 0.8), `tips over the block: ${low.t.lift}`);
  assert.ok(Math.abs(arm(low.shot) - arm(open.shot)) < 0.05, 'at its full distance');
  assert.ok(arm(tower.shot) < arm(open.shot) * 0.75 && sees(tower.t, tower.shot, 50), `and comes in before a tower: ${arm(tower.shot)} of ${arm(open.shot)}`);
  assert.ok(tower.t.lift > low.t.lift, 'tipped as far as keeps it farthest off');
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

test('arriving next to a building, the walker turns so the camera stands clear and up, not in the ground', () => {
  // A tall building fills everything west of x = 49.6; the walker lands just east of it.
  const walled: any = {
    ...world,
    surfaceAt: () => 'lot',
    obstacles: { ...world.obstacles, hits: (x: number) => x < 49.6 },
  };
  const { t } = walker();
  t.blocked = (_w: unknown, x: number) => x < 49.6;
  t.land = () => {};
  assert.ok(t.place(walled, 49.9, 50.5, true));
  assert.ok(Math.cos(t.heading) > -0.5, `does not face into the wall (heading ${t.heading.toFixed(2)})`);
  const open = newShot();
  const { t: clear } = walker();
  clear.place(world, 49.9, 50.5, true);
  clear.shot(0, open);
  const full = Math.hypot(open.position.x - clear.x * CELL_SIZE, open.position.z - clear.z * CELL_SIZE);
  const shot = newShot();
  t.shot(0, shot);
  assert.ok(shot.position.x >= 49.6 * CELL_SIZE, 'the camera is not inside the building');
  assert.ok(shot.position.y > t.y, 'the camera is above the ground');
  const back = Math.hypot(shot.position.x - t.x * CELL_SIZE, shot.position.z - t.z * CELL_SIZE);
  assert.ok(back > full * 0.99, `the camera stands as far back as in the open (${back.toFixed(3)} of ${full.toFixed(3)})`);
  assert.ok(shot.position.y > t.y + 0.5 * (open.position.y - clear.y), 'and as high');
});

test('HoverLook turns smoothly from cursor movement without jumping, and edge-turns near canvas edges', () => {
  const hover = new HoverLook();
  // First event initializes position with zero jump.
  assert.deepEqual(hover.move(500, 300), { x: 0, y: 0 });
  // Sideways move gives full horizontal delta and damped vertical delta.
  const d = hover.move(540, 320);
  assert.equal(d.x, 40);
  assert.ok(Math.abs(d.y - 9) < 1e-6, `vertical damped (${d.y})`);
  // Middle of canvas produces no edge-turn.
  assert.equal(hover.edgeDelta(0.1, 0, 1000), 0);
  // Resting near the right edge turns right; near the left edge turns left.
  hover.sync(995, 300);
  assert.ok(hover.edgeDelta(0.1, 0, 1000) > 10, 'right edge turns right');
  hover.sync(5, 300);
  assert.ok(hover.edgeDelta(0.1, 0, 1000) < -10, 'left edge turns left');
  // Leaving the canvas stops edge-turning and avoids a jump on re-entry.
  hover.reset();
  assert.equal(hover.edgeDelta(0.1, 0, 1000), 0);
  assert.deepEqual(hover.move(200, 200), { x: 0, y: 0 });
});
