import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Input, Mission as MissionType } from '../src/mission.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && /\/(client|shared|occupied-europe)\/src\//.test(context.parentURL ?? ''))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { IDLE, Mission, WAY_HOME } = await import('../src/mission.ts');
const map = await import('../src/map.ts');
const { registerSiteRegion } = await import('@cityzen/shared');
registerSiteRegion(map.SITE, new Uint8Array(readFileSync(new URL(`../../../client/public/terrain/${map.SITE}.bin`, import.meta.url))));
const town = map.buildTown();
map.prepareLand(town);
type P = { x: number; z: number };
const DT = 1 / 30;
const gap = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);

function wait(m: MissionType, seconds: number, input: Partial<Input> = {}): void {
  for (let t = 0; t < seconds; t += DT) m.step(DT, { ...IDLE, yaw: m.state.player.yaw, ...input });
}
/** Walks to a point, failing the test if it is never reached. */
function walkTo(m: MissionType, to: P, how: Partial<Input> = {}, near = 1.2): void {
  for (let t = 0; t < 200; t += DT) {
    const p = m.state.player;
    if (gap(p, to) < near || m.state.failed || m.state.stage === 'done') return;
    m.step(DT, { ...IDLE, forward: 1, yaw: Math.atan2(to.x - p.x, to.z - p.z), ...how });
  }
  assert.fail(`never reached ${to.x},${to.z}; at ${m.state.player.x},${m.state.player.z}`);
}
/** A mission without guards, to test the story by itself. */
function quiet(): MissionType {
  const m = new Mission();
  m.state.guards = [];
  return m;
}
function toTrains(m: MissionType): void {
  walkTo(m, map.CHARGE_CRATE, {}, 2);
  wait(m, 1, { use: true });
  assert.equal(m.state.stage, 'approach');
  for (const p of map.TRAIL) walkTo(m, p);
  assert.equal(m.state.stage, 'plant');
  wait(m, DT, { command: true });
  walkTo(m, map.CHARGE_SPOT);
  wait(m, 5.3, { use: true });
  assert.equal(m.state.stage, 'return');
  walkTo(m, map.FIRING_SPOT);
  assert.equal(m.state.stage, 'trains');
}

test('the trail is clear of trees and the key places can be reached', () => {
  for (const tree of map.TREES) assert.ok(map.trailDistance(tree) > 2);
  assert.ok(map.TREES.length > 2000, `${map.TREES.length} trees`);
});

test('the mission can be finished with everyone home', () => {
  const m = quiet();
  toTrains(m);
  while (m.state.trainClock < 56) wait(m, DT);
  wait(m, DT, { use: true });
  assert.equal(m.state.failed, null);
  assert.equal(m.state.stage, 'escape');
  m.state.guards = [];
  for (const p of WAY_HOME) walkTo(m, p, { run: true });
  walkTo(m, map.CAMP, {}, 6);
  wait(m, 6);
  assert.equal(m.state.stage, 'done');
});

test('firing on the passenger train fails, and a retry returns to the firing position', () => {
  const m = quiet();
  toTrains(m);
  while (m.state.trainClock < 23) wait(m, DT);
  wait(m, DT, { use: true });
  assert.match(m.state.failed ?? '', /passenger/);
  m.retry();
  assert.equal(m.state.failed, null);
  assert.equal(m.state.stage, 'trains');
  assert.equal(m.state.charge, 'laid');
});

test('letting the supply train pass fails', () => {
  const m = quiet();
  toTrains(m);
  wait(m, 95);
  assert.match(m.state.failed ?? '', /got through/);
});

function facingGuard(distance: number, player: Partial<MissionType['state']['player']> = {}): MissionType {
  const m = new Mission();
  m.state.stage = 'approach';
  m.state.companions = [];
  const z = map.roadZ(0);
  m.state.guards = [{ ...m.state.guards[0], x: 0, z, yaw: Math.PI / 2, path: [{ x: 0, z }], leg: 0, pause: 99 }];
  Object.assign(m.state.player, { x: distance, z: map.roadZ(distance), ...player });
  return m;
}
const aware = (m: MissionType) => m.state.guards[0].awareness;

test('guards see ahead of them, less so when the player crouches, and not behind', () => {
  const standing = facingGuard(12), low = facingGuard(12), behind = facingGuard(-12);
  wait(standing, 0.4); wait(low, 0.4, { crouch: true }); wait(behind, 0.4, { crouch: true });
  assert.ok(aware(standing) > aware(low));
  assert.ok(aware(low) > 0);
  assert.equal(aware(behind), 0);
});

test('a guard who is sure opens fire', () => {
  const m = facingGuard(10);
  wait(m, 12);
  assert.ok(m.state.player.health < 100);
});

test('a stone draws a guard to where it lands', () => {
  const m = facingGuard(-1);
  wait(m, DT, { stone: true, yaw: -Math.PI / 2 });
  assert.equal(m.state.guards[0].mode, 'search');
  assert.ok(m.state.guards[0].goal!.x < -15);
});

test('a guard can be taken down from behind but not from the front', () => {
  const behind = facingGuard(-1.4), front = facingGuard(1.4);
  assert.equal(behind.action()?.kind, 'takedown');
  assert.notEqual(front.action()?.kind, 'takedown');
  wait(behind, 0.5, { use: true, crouch: true });
  assert.equal(behind.state.guards[0].mode, 'down');
});

test('someone hit can be helped, and is lost if nobody comes', () => {
  const m = quiet();
  m.state.stage = 'approach';
  Object.assign(m.state.companions[0], { x: 0, z: 121, downFor: 45 });
  const left = structuredClone(m.state);
  wait(m, 2.7, { use: true });
  assert.equal(m.state.companions[0].downFor, null);
  const lost = new Mission(left);
  Object.assign(lost.state.player, { x: 30, z: 100 });
  wait(lost, 46);
  assert.match(lost.state.failed ?? '', /Mira was left behind/);
});

test('held companions stay, and come back along the way when called', () => {
  const m = quiet();
  m.state.stage = 'approach';
  for (const p of map.TRAIL.slice(0, 2)) walkTo(m, p);
  wait(m, DT, { command: true });
  const at = { x: m.state.companions[0].x, z: m.state.companions[0].z };
  walkTo(m, map.TRAIL[2]);
  assert.ok(gap(m.state.companions[0], at) < 0.1);
  wait(m, DT, { command: true });
  wait(m, 20);
  for (const c of m.state.companions) assert.ok(gap(c, m.state.player) < 7, `${c.id} is ${gap(c, m.state.player)} m away`);
});
