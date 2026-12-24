import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });

const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { BuildingInterior } = await import('../src/world/explore/BuildingInterior.ts');
const { FLOOR_PLANS } = await import('../src/world/floorplans/index.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

/** The original normal walking speed, in cells per second. */
const OLD_WALK = 0.19;
const RUN = 0.55;

function makeWorld(entrance: any) {
  return {
    size: 100,
    surfaceAt: () => 'lot',
    onSidewalk: () => true,
    groundY: () => 0,
    shopOpen: () => true,
    obstacles: {
      hits: () => false,
      walkableTopAt: () => -Infinity,
      heightNear: () => -Infinity,
      entranceNear: () => entrance,
      entrance: () => entrance,
    },
    traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
    boats: { nearestRideable: () => null },
  } as any;
}

function makeWalker() {
  const t = Object.create(WalkTraveller.prototype) as any;
  const fig = new THREE.Group();
  const object = new THREE.Group();
  object.add(new THREE.Group(), fig);
  Object.assign(t, {
    views: ['Behind', 'Eyes', 'Overhead'] as const,
    object,
    view: 0, v: 0, y: 0, vy: 0, ground: 0, airborne: false, pitch: -0.08, stride: 0, distance: 0, footPhase: 0,
    outside: null, exitFace: null, boarding: null, door: null, reach: null, bike: null, carDoor: null,
    gun: null, aim: 0, aimHold: 0, sprintBoost: 0, shotDue: false, cooldown: 0,
    cameraCut: false, transitions: 0, indoorDt: 1 / 60,
    character: { walk() {}, group: fig, dispose() {} },
    ownsCharacter: false,
    interior: new BuildingInterior(),
    held: 0, jet: false, thrust: 0, jetpack: { update() {}, group: new THREE.Group(), dispose() {} },
    lift: 0, zoom: 1,
  });
  t.x = 20;
  t.z = 20;
  t.face(Math.PI / 2);
  return t;
}

function settle(walker: any, world: any, input: object, seconds = 2) {
  for (let i = 0; i < Math.round(seconds * 60); i++) walker.update(1 / 60, { ...idle, ...input }, world);
  return walker.v as number;
}

test('normal walking is 1.5x the original pace, and sprinting is still faster', () => {
  const plan = FLOOR_PLANS[BuildingType.POLICE_STATION]!;
  const entrance = { key: 'police-1', x: 20, z: 20, fx: 0, fz: 1, label: 'Police station', name: 'Police station', floorPlan: plan };
  const world = makeWorld(entrance);

  const walker = makeWalker();
  const walk = settle(walker, world, { forward: true });
  const x0 = walker.x, z0 = walker.z;
  for (let i = 0; i < 60; i++) walker.update(1 / 60, { ...idle, forward: true }, world);
  const covered = Math.hypot(walker.x - x0, walker.z - z0);
  assert.ok(Math.abs(walk - OLD_WALK * 1.5) < 1e-3, `normal walk speed ${walk.toFixed(4)} is 1.5x ${OLD_WALK}`);
  assert.ok(Math.abs(covered - OLD_WALK * 1.5) < 0.01, `covers ${covered.toFixed(3)} cells in a second of walking`);

  const runner = makeWalker();
  const run = settle(runner, world, { forward: true, shift: true });
  assert.ok(Math.abs(run - RUN) < 1e-3, `sprint speed stays ${RUN} (got ${run.toFixed(4)})`);
  assert.ok(run > walk * 1.5, 'sprinting is still clearly faster than normal walking');
});

test('indoor walking speeds up in proportion and stays calmer than outdoors', () => {
  const plan = FLOOR_PLANS[BuildingType.POLICE_STATION]!;
  const entrance = { key: 'police-1', x: 20, z: 20, fx: 0, fz: 1, label: 'Police station', name: 'Police station', floorPlan: plan };
  const world = makeWorld(entrance);
  const walker = makeWalker();
  walker.face(Math.PI / 2);
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.indoors, true);
  const indoor = settle(walker, world, { forward: true });
  assert.ok(Math.abs(indoor - OLD_WALK * 1.5 * 0.78) < 1e-3, `indoor walk speed ${indoor.toFixed(4)} is 0.78x the new outdoor pace`);
  assert.ok(indoor < OLD_WALK * 1.5 * 0.9, 'indoor walking stays calmer than outdoor walking');
});
