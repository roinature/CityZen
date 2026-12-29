import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && (context.parentURL?.includes('/client/src/') || context.parentURL?.includes('/shared/src/'))) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
(globalThis as { window?: unknown }).window ??= globalThis;
(globalThis as { self?: unknown }).self ??= globalThis;
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  createElementNS: () => ({ style: {} }),
};
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const world = {
  size: 100, surfaceAt: () => 'sidewalk', onSidewalk: () => true, groundY: () => 0.06,
  obstacles: { hits: () => false, walkableTopAt: () => -Infinity, entranceNear: () => null, entrances: [] },
  traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
  boats: { nearestRideable: () => null }, onFootstep() {},
} as never;

test('the player goes down facing whoever shot them, lies there whatever is pressed, and gets up again', () => {
  const t = new WalkTraveller();
  assert.ok(t.place(world, 30, 40, true));
  const { x, z } = t;
  assert.equal(t.die({ x, z: z - 1 }), true);
  assert.equal(t.die(), false, 'only once');
  assert.ok(Math.abs(t.yaw - Math.PI / 2) < 1e-9);
  let faded = 0;
  for (let i = 0; i < 100; i++) {
    t.update(1 / 30, { ...idle, forward: true, action: true, use: true }, world);
    assert.ok(t.deathFade >= faded, 'the fade never goes back');
    faded = t.deathFade;
    assert.ok(!t.deathDone && t.x === x && t.z === z);
  }
  for (let i = 0; i < 10; i++) t.update(1 / 30, idle, world);
  assert.ok(t.deathDone && t.deathFade === 1);
  t.revive();
  assert.ok(!t.isDying && !t.deathDone && t.crouchAmount === 0);
  for (let i = 0; i < 30; i++) t.update(1 / 30, { ...idle, forward: true }, world);
  assert.ok(Math.hypot(t.x - x, t.z - z) > 0.01, 'and walks on');
  t.dispose();
});

test('killed in mid-jump, they fall to the ground; put down in hospital, they stand', () => {
  const t = new WalkTraveller();
  t.place(world, 30, 40, true);
  for (let i = 0; i < 4; i++) t.update(1 / 30, { ...idle, action: true }, world);
  assert.ok(t.height > 0.07);
  t.die();
  for (let i = 0; i < 40; i++) t.update(1 / 30, idle, world);
  assert.ok(Math.abs(t.height - 0.06) < 1e-6);
  t.place(world, 50, 50, false);
  assert.equal(t.isDying, false);
  t.dispose();
});

test('hurt.glb has a whole-body death that ends lying down, and an upper-body flinch', async () => {
  const file = fs.readFileSync(path.resolve(import.meta.dirname, '../public/models/explorer/hurt.glb'));
  assert.ok(file.length < 120 * 1024);
  const { animations } = await new Promise<{ animations: THREE.AnimationClip[] }>((resolve, reject) =>
    new GLTFLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '', resolve as never, reject));
  const death = THREE.AnimationClip.findByName(animations, 'death'), hit = THREE.AnimationClip.findByName(animations, 'hit');
  assert.ok(Math.abs(death.duration - 2.4) < 0.1);
  assert.ok(death.tracks.some(t => t.name === 'Bip01_L_Thigh.quaternion') && death.tracks.some(t => t.name === 'Bip01_Pelvis.position'));
  assert.ok(hit.tracks.length && hit.tracks.every(t => !/Pelvis|Thigh|Calf|Foot|Toe|Spine\./.test(t.name)));
  for (const clip of [death, hit]) for (const t of clip.tracks) assert.ok(t.values.every(Number.isFinite));
});
