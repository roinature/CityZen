import assert from 'node:assert/strict';
import test from 'node:test';
import { GUN_SPECS, scatter, traceShot, type ShotScene } from '../src/world/explore/Ballistics.ts';

const open: ShotScene = { ground: () => 0, solid: () => false, cars: [], people: [] };
const east = { x: 1, y: 0, z: 0 };
const eye = { x: 0, y: 0.1, z: 0 };

test('a shot into open air carries its full range and hits nothing', () => {
  const hit = traceShot(eye, east, 0, 10, open);
  assert.equal(hit.kind, 'none');
  assert.equal(hit.distance, 10);
});

test('a shot angled down lands on the ground', () => {
  const down = { x: Math.cos(-0.1), y: Math.sin(-0.1), z: 0 };
  const hit = traceShot(eye, down, 0, 10, open);
  assert.equal(hit.kind, 'ground');
  assert.ok(Math.abs(hit.distance - 0.1 / Math.sin(0.1)) < 0.03);
});

test('a wall stops the bullet before anyone standing behind it', () => {
  const scene: ShotScene = {
    ...open,
    solid: (x, y) => x >= 2 && x <= 2.2 && y < 0.5,
    people: [{ x: 3, z: 0, base: 0, height: 0.15, radius: 0.024 }],
  };
  const hit = traceShot(eye, east, 0, 10, scene);
  assert.equal(hit.kind, 'wall');
  assert.ok(Math.abs(hit.distance - 2) < 0.03);
});

test('the nearest person in the line of fire is the one hit', () => {
  const person = (x: number, z = 0) => ({ x, z, base: 0, height: 0.15, radius: 0.024 });
  const scene: ShotScene = { ...open, people: [person(5), person(3), person(2, 0.2)] };
  const hit = traceShot(eye, east, 0, 10, scene);
  assert.equal(hit.kind, 'person');
  assert.equal(hit.index, 1);
  assert.ok(Math.abs(hit.distance - (3 - 0.024)) < 1e-6);
});

test('a shot over someone\'s head, or one that falls short, misses them', () => {
  const scene: ShotScene = { ...open, people: [{ x: 3, z: 0, base: 0, height: 0.15, radius: 0.024 }] };
  assert.equal(traceShot({ x: 0, y: 0.2, z: 0 }, east, 0, 10, scene).kind, 'none');
  assert.equal(traceShot(eye, east, 0, 2.5, scene).kind, 'none');
});

test('nothing nearer than the start of the ray is hit', () => {
  const scene: ShotScene = { ...open, people: [{ x: 1, z: 0, base: 0, height: 0.15, radius: 0.024 }] };
  assert.equal(traceShot(eye, east, 1.5, 10, scene).kind, 'none');
});

test('a car is hit on the side that faces the gun, whichever way it is turned', () => {
  const car = { x: 4, z: 0, halfLength: 0.3, halfWidth: 0.1, base: 0, height: 0.14 };
  const along = traceShot(eye, east, 0, 10, { ...open, cars: [{ ...car, yaw: 0 }] });
  assert.equal(along.kind, 'car');
  assert.ok(Math.abs(along.distance - 3.7) < 1e-6);
  const across = traceShot(eye, east, 0, 10, { ...open, cars: [{ ...car, yaw: Math.PI / 2 }] });
  assert.ok(Math.abs(across.distance - 3.9) < 1e-6);
  // Past its bumper, and over its roof.
  assert.equal(traceShot({ x: 0, y: 0.1, z: 0.2 }, east, 0, 10, { ...open, cars: [{ ...car, yaw: 0 }] }).kind, 'none');
  assert.equal(traceShot({ x: 0, y: 0.3, z: 0 }, east, 0, 10, { ...open, cars: [{ ...car, yaw: 0 }] }).kind, 'none');
});

test('scatter keeps a unit vector within the spread, and leaves a tight gun alone', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const way = { x: 0.6, y: 0.2, z: -Math.sqrt(1 - 0.36 - 0.04) };
  for (let i = 0; i < 200; i++) {
    const s = scatter(way, 0.07, random);
    assert.ok(Math.abs(Math.hypot(s.x, s.y, s.z) - 1) < 1e-9);
    assert.ok(Math.acos(Math.min(1, s.x * way.x + s.y * way.y + s.z * way.z)) <= 0.07 + 1e-9);
  }
  assert.deepEqual(scatter(way, 0, random), way);
});

test('every gun has a rate of fire and a range', () => {
  for (const spec of Object.values(GUN_SPECS)) {
    assert.ok(spec.interval > 0 && spec.range > 0 && spec.pellets >= 1 && spec.power > 0 && spec.power <= 1);
  }
});
