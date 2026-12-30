import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

registerHooks({
  resolve(s, c, n) {
    return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c);
  },
});

(globalThis as { window?: unknown }).window ??= globalThis;
(globalThis as { self?: unknown }).self ??= globalThis;
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  createElementNS: () => ({ style: {} }),
};

const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODELS_DIR = path.resolve(__dirname, '../public/models/explorer');

async function loadGlb(filename: string) {
  const buf = fs.readFileSync(path.join(MODELS_DIR, filename));
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
    new GLTFLoader().parse(arrayBuffer, '', resolve as never, reject);
  });
}

const idleInput = {
  forward: false, back: false, left: false, right: false,
  action: false, shift: false, use: false, door: false, garage: false,
  lookX: 0, lookY: 0,
};

function flatWorld() {
  return {
    groundY: () => 0.02,
    surfaceAt: () => 'road',
    obstacles: {
      hits: () => false,
      walkableTopAt: () => -Infinity,
      entranceNear: () => null,
      entrance: () => null,
    },
    traffic: { getCars: () => [], nearestRideable: () => null },
    boats: { nearestRideable: () => null },
  };
}

test('the car-hit clip knocks them flat on their back, clear of the ground, and stands them up again', async () => {
  const [explorer, hurt] = await Promise.all([loadGlb('explorer.glb'), loadGlb('hurt.glb')]);
  const clip = hurt.animations.find(a => a.name === 'car-hit')!;
  assert.ok(clip, 'hurt.glb must contain the clip "car-hit"');
  for (const track of clip.tracks) {
    assert.ok(explorer.scene.getObjectByName(track.name.split('.')[0]), `no bone for ${track.name}`);
    assert.ok(track.values.every(Number.isFinite), `${track.name} has a non-finite value`);
  }
  const mixer = new THREE.AnimationMixer(explorer.scene);
  const idle = mixer.clipAction(explorer.animations.find(a => a.name === 'idle')!).play();
  const at = (name: string) => explorer.scene.getObjectByName(`Bip01_${name}`)!.getWorldPosition(new THREE.Vector3());
  mixer.update(0);
  explorer.scene.updateMatrixWorld(true);
  const parts = ['Head', 'Pelvis', 'L_Foot', 'R_Foot', 'L_Hand', 'R_Hand'];
  const standing = parts.map(at);
  idle.stop();
  const action = mixer.clipAction(clip).play();
  const sample = (t: number) => {
    action.time = Math.min(t, clip.duration - 1e-4);
    mixer.update(0);
    explorer.scene.updateMatrixWorld(true);
    return parts.map(at);
  };
  for (const t of [0, clip.duration]) {
    sample(t).forEach((p, i) => assert.ok(p.distanceTo(standing[i]) < 0.03, `${parts[i]} is ${p.distanceTo(standing[i]).toFixed(3)} m from standing at ${t}`));
  }
  const [head, pelvis] = sample(0.95);
  assert.ok(pelvis.y < 0.25 && head.y < 0.35, `should be lying down, hips at ${pelvis.y}, head at ${head.y}`);
  assert.ok(head.z < pelvis.z - 0.4, 'should have gone over backwards');
  for (let t = 0; t < clip.duration; t += 1 / 30) sample(t).forEach((p, i) => assert.ok(p.y > 0, `${parts[i]} under the ground at ${t.toFixed(2)}`));
});

test('WalkTraveller car-hit state throws them along the impact, facing the car, suppresses re-hits, and recovers where they land', () => {
  const world = flatWorld();
  const calls: Array<{ kind: string | null; progress: number }> = [];
  const walker = Object.create(WalkTraveller.prototype) as any;
  Object.assign(walker, {
    x: 10, z: 10, y: 0.02, ground: 0.02, yaw: 0, heading: 0, v: 0, vy: 0,
    airborne: false, jet: false, outside: null, boarding: null, carHit: null,
    parachuteState: null, aim: 0, aimHold: 0, shotDue: false, meleeHit: null,
    pose() {},
    character: {
      group: new THREE.Group(),
      carActionPose(kind: string | null, progress = 0) {
        calls.push({ kind, progress });
        return kind !== null;
      },
    },
  });

  // Passive impact keeps yield=true while attaching onImpact.
  const passivePose = walker.trafficPose(world, undefined, () => {});
  assert.ok(passivePose?.pedestrian.yield, 'passive impact should still let traffic yield at low wanted levels');
  assert.ok(passivePose?.pedestrian.onImpact, 'passive impact should attach onImpact handler');

  // Trigger hit moving in +X direction (yaw = 0).
  walker.hitByCar(1, 0);
  assert.equal(walker.isCarHit, true);
  assert.equal(walker.trafficPose(world, undefined, () => {}), null, 'knocked-down walker should not trigger re-impact');

  // Mid-hit: still in carHit state and advancing clip progress.
  walker.update(0.8, idleInput, world);
  assert.equal(walker.isCarHit, true);
  assert.equal(calls.at(-1)?.kind, 'car-hit');
  assert.ok((calls.at(-1)?.progress ?? 0) > 0.25 && (calls.at(-1)?.progress ?? 0) < 0.35);
  assert.ok(Math.abs(Math.cos(walker.yaw) + 1) < 1e-6, 'should have turned to face the car');

  // Down, and up again.
  walker.update(2.0, idleInput, world);
  assert.equal(walker.isCarHit, false, 'walker should be back on their feet');
  assert.equal(calls.at(-1)?.kind, null, 'carActionPose should be cleared on recovery');
  assert.ok(walker.x > 10.05, `walker should recover forward at landing spot (x=${walker.x})`);
  assert.ok(Math.abs(walker.z - 10) < 0.01, `walker should stay aligned with +X impact (z=${walker.z})`);
});

test('someone hit by a car stops short of water', () => {
  const world = { ...flatWorld(), surfaceAt: (x: number) => x > 10.06 ? 'water' : 'road' };
  const walker = Object.create(WalkTraveller.prototype) as any;
  Object.assign(walker, {
    x: 10, z: 10, y: 0.02, ground: 0.02, yaw: 0, heading: 0, v: 0, vy: 0,
    outside: null, boarding: null, carHit: null, parachuteState: null, pose() {},
    character: { group: new THREE.Group(), carActionPose: () => true },
  });
  walker.hitByCar(1, 0);
  for (let i = 0; i < 180 && walker.isCarHit; i++) walker.update(1 / 60, idleInput, world);
  assert.equal(walker.isCarHit, false);
  assert.ok(walker.x > 10.01 && walker.x <= 10.06, `stopped at ${walker.x}`);
});
