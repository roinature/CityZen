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

test('car-enter.glb, car-exit.glb, and car-hit.glb have valid normalized Bip01 tracks', async () => {
  const explorer = await loadGlb('explorer.glb');
  const boneNames = new Set<string>();
  explorer.scene.traverse(obj => { if (obj.name) boneNames.add(obj.name); });

  for (const [file, clipName] of [
    ['car-enter.glb', 'car-enter'],
    ['car-exit.glb', 'car-exit'],
    ['car-hit.glb', 'car-hit'],
  ] as const) {
    const gltf = await loadGlb(file);
    const clip = gltf.animations.find(a => a.name === clipName);
    assert.ok(clip, `${file} must contain clip "${clipName}"`);
    assert.equal(clip.tracks.length, 23, `${file} should have 23 Bip01 tracks`);
    assert.ok(clip.duration > 1.0 && clip.duration < 4.5, `${file} duration should be crisp (${clip.duration}s)`);

    for (const track of clip.tracks) {
      const [bone, prop] = track.name.split('.');
      assert.ok(boneNames.has(bone), `${file} track bone "${bone}" must exist in explorer.glb`);
      assert.ok(track.times.length >= 30, `${file} track "${track.name}" must be populated`);
      for (let i = 0; i < track.values.length; i++) {
        assert.ok(Number.isFinite(track.values[i]), `${file} track "${track.name}" has non-finite value`);
      }
      if (prop === 'quaternion') {
        for (let i = 0; i < track.values.length; i += 4) {
          const len = Math.hypot(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
          assert.ok(Math.abs(len - 1) < 1e-3, `${file} "${track.name}" quaternion not normalized (${len})`);
        }
      }
    }
  }
});

test('car-hit.glb starts immediately at impact, launches along +Z, and stays above ground', async () => {
  const [explorer, hitGltf] = await Promise.all([loadGlb('explorer.glb'), loadGlb('car-hit.glb')]);
  const clip = hitGltf.animations.find(a => a.name === 'car-hit')!;
  const mixer = new THREE.AnimationMixer(explorer.scene);
  const action = mixer.clipAction(clip).play();
  const pelvis = explorer.scene.getObjectByName('Bip01_Pelvis')!;

  const sampleAt = (t: number) => {
    action.time = t;
    mixer.update(0);
    explorer.scene.updateMatrixWorld(true);
    return pelvis.getWorldPosition(new THREE.Vector3());
  };

  const p0 = sampleAt(0);
  const pEarly = sampleAt(0.25);
  const pEnd = sampleAt(clip.duration);

  assert.ok(pEarly.z - p0.z > 0.35, `expected immediate +Z launch at t=0.25s, got ${(pEarly.z - p0.z).toFixed(3)}m`);
  assert.ok(pEnd.z - p0.z > 1.4, `expected >1.4m +Z knock displacement, got ${(pEnd.z - p0.z).toFixed(3)}m`);
  assert.ok(p0.y > 0.75, `expected standing pelvis at t=0, got ${p0.y.toFixed(3)}m`);
  assert.ok(pEnd.y >= 0.04 && pEnd.y < 0.45, `expected body lying on road at end, got ${pEnd.y.toFixed(3)}m`);
});

test('car-enter.glb and car-exit.glb transition between standing and seated without horizontal drift', async () => {
  const [explorer, enterGltf, exitGltf] = await Promise.all([
    loadGlb('explorer.glb'),
    loadGlb('car-enter.glb'),
    loadGlb('car-exit.glb'),
  ]);
  const pelvis = explorer.scene.getObjectByName('Bip01_Pelvis')!;

  for (const [clip, expectDrop] of [
    [enterGltf.animations[0], true],
    [exitGltf.animations[0], false],
  ] as const) {
    const mixer = new THREE.AnimationMixer(explorer.scene);
    const action = mixer.clipAction(clip).play();

    action.time = 0;
    mixer.update(0);
    explorer.scene.updateMatrixWorld(true);
    const pStart = pelvis.getWorldPosition(new THREE.Vector3());

    action.time = clip.duration;
    mixer.update(0);
    explorer.scene.updateMatrixWorld(true);
    const pEnd = pelvis.getWorldPosition(new THREE.Vector3());

    assert.ok(Math.hypot(pEnd.x - pStart.x, pEnd.z - pStart.z) < 0.02, `${clip.name} should not drift horizontally`);
    if (expectDrop) {
      assert.ok(pEnd.y < pStart.y - 0.05, `car-enter pelvis should drop from standing to seated (${pStart.y.toFixed(3)} -> ${pEnd.y.toFixed(3)})`);
    } else {
      assert.ok(pEnd.y > pStart.y + 0.05, `car-exit pelvis should rise from seated to standing (${pStart.y.toFixed(3)} -> ${pEnd.y.toFixed(3)})`);
    }
    mixer.stopAllAction();
  }
});

test('WalkTraveller car-hit state orients to impact, suppresses re-hits, and recovers at landing spot', () => {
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
  assert.ok((calls.at(-1)?.progress ?? 0) > 0.4 && (calls.at(-1)?.progress ?? 0) < 0.5);

  // Complete knockdown + recovery (~2.42s total).
  walker.update(2.0, idleInput, world);
  assert.equal(walker.isCarHit, false, 'walker should recover after knockdown + recovery duration');
  assert.equal(calls.at(-1)?.kind, null, 'carActionPose should be cleared on recovery');
  assert.ok(walker.x > 10.05, `walker should recover forward at landing spot (x=${walker.x})`);
  assert.ok(Math.abs(walker.z - 10) < 0.01, `walker should stay aligned with +X impact (z=${walker.z})`);
});
