import assert from 'node:assert/strict';
import test from 'node:test';
import { FULL_HEALTH, MAX_OFFICERS, OFFICER_SPEED, Pursuit, type PursuitWorld, type Quarry } from '../src/world/explore/Pursuit.ts';

const open: PursuitWorld = { blocked: () => false, sight: () => true };
const quarry = (over: Partial<Quarry> = {}): Quarry => ({ x: 0, z: 0, speed: 0, stars: 1, reachable: true, exposure: 1, ...over });

function run(pursuit: Pursuit, seconds: number, q: Quarry, world = open) {
  let shots = 0, hits = 0, arrested = false, wasted = false;
  for (let i = 0; i < seconds * 20; i++) {
    const tick = pursuit.update(0.05, q, world);
    shots += tick.shots.length;
    hits += tick.shots.filter(s => s.hit).length;
    arrested ||= tick.arrested;
    wasted ||= tick.wasted;
  }
  return { shots, hits, arrested, wasted };
}

test('at one star an officer runs in and makes the arrest without firing', () => {
  const pursuit = new Pursuit(() => 0);
  const officer = pursuit.spawn(2, 0, 0)!;
  const early = run(pursuit, 2, quarry());
  assert.ok(Math.abs(officer.x - (2 - OFFICER_SPEED * 2)) < 0.03);
  assert.equal(early.arrested, false);
  const late = run(pursuit, 5, quarry());
  assert.deepEqual({ shots: early.shots + late.shots, arrested: late.arrested }, { shots: 0, arrested: true });
  assert.equal(pursuit.health, FULL_HEALTH);
});

test('someone running is not grabbed', () => {
  const pursuit = new Pursuit(() => 0.99);
  pursuit.spawn(0.1, 0, 0);
  assert.equal(run(pursuit, 5, quarry({ speed: 0.55 })).arrested, false);
});

test('from two stars they shoot, hits take health, and it runs out', () => {
  const pursuit = new Pursuit(() => 0);
  pursuit.spawn(3, 0, 0);
  const first = run(pursuit, 1.5, quarry({ stars: 2, speed: 0.55, x: -5 }));
  assert.equal(first.shots, 0, 'out of range');
  const result = run(pursuit, 20, quarry({ stars: 2, speed: 0.55, x: 1 }));
  assert.ok(result.hits >= 9);
  assert.equal(result.wasted, true);
  assert.equal(pursuit.health, 0);
});

test('a car takes most of a bullet, and a wall all of it', () => {
  const inCar = new Pursuit(() => 0);
  inCar.spawn(3, 0, 0);
  const driven = run(inCar, 3, quarry({ stars: 3, speed: 0.55, exposure: 0.4 }));
  assert.ok(driven.hits > 0);
  assert.ok(Math.abs(inCar.health - (FULL_HEALTH - driven.hits * 12 * 0.4)) < 1e-6);
  const hidden = new Pursuit(() => 0);
  hidden.spawn(3, 0, 0);
  assert.equal(run(hidden, 3, quarry({ stars: 3, speed: 0.55 }), { blocked: () => false, sight: () => false }).shots, 0);
});

test('indoors nobody is chased, shot at or arrested', () => {
  const pursuit = new Pursuit(() => 0);
  const officer = pursuit.spawn(1, 0, 0)!;
  assert.deepEqual(run(pursuit, 5, quarry({ stars: 4, reachable: false })), { shots: 0, hits: 0, arrested: false, wasted: false });
  assert.equal(officer.x, 1);
});

test('an officer slides along a wall in the way', () => {
  const pursuit = new Pursuit(() => 0.2);
  const officer = pursuit.spawn(2, 0.3, 0)!;
  // A wall across x = 1, with a gap past z = 1.
  const wall: PursuitWorld = { blocked: (x, z) => x < 1.05 && x > 0.95 && z < 1, sight: () => true };
  run(pursuit, 12, quarry({ z: 0.6, speed: 0.5 }), wall);
  assert.ok(officer.x < 0.9, `got round: ${officer.x}`);
});

test('a shot officer goes down and stays out of it; the rest leave once the stars are gone', () => {
  const pursuit = new Pursuit(() => 0.99);
  const a = pursuit.spawn(2, 0, 0)!, b = pursuit.spawn(2, 0.2, 0)!;
  assert.equal(pursuit.shoot(a), true);
  assert.equal(pursuit.shoot(a), false);
  assert.equal(pursuit.shoot({}), false);
  run(pursuit, 1, quarry({ speed: 0.55 }));
  assert.equal(a.x, 2);
  assert.ok(b.x < 2);
  run(pursuit, 25, quarry({ stars: 0 }));
  assert.equal(pursuit.officers.includes(b), false);
  run(pursuit, 10, quarry({ stars: 0 }));
  assert.equal(pursuit.officers.length, 0);
});

test('no more than six officers are out, and health comes back once nobody is wanted', () => {
  const pursuit = new Pursuit(() => 0);
  for (let i = 0; i < 9; i++) pursuit.spawn(3, i * 0.1, 0);
  assert.equal(pursuit.officers.length, MAX_OFFICERS);
  run(pursuit, 2, quarry({ stars: 2, speed: 0.55 }));
  const hurt = pursuit.health;
  assert.ok(hurt < FULL_HEALTH);
  run(pursuit, 5, quarry({ stars: 0, x: 50 }));
  assert.equal(pursuit.health, hurt);
  run(pursuit, 40, quarry({ stars: 0, x: 50 }));
  assert.equal(pursuit.health, FULL_HEALTH);
});

test('vehicle damage depletes health directly and restarts the healing delay', () => {
  const pursuit = new Pursuit();
  pursuit.addArmor(50);
  assert.equal(pursuit.damage(25), false);
  assert.equal(pursuit.health, FULL_HEALTH - 25);
  assert.equal(pursuit.armor, 50);
  run(pursuit, 5, quarry({ stars: 0 }));
  assert.equal(pursuit.health, FULL_HEALTH - 25);
  assert.equal(pursuit.damage(FULL_HEALTH), true);
  assert.equal(pursuit.health, 0);
  assert.equal(pursuit.damage(1), false);
});
