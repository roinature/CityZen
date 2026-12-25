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

const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');

const SWIM_GLB = path.resolve(import.meta.dirname, '../public/models/explorer/swim.glb');
const IDLE_INPUT = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

async function loadSwimGlb() {
  const buf = fs.readFileSync(SWIM_GLB);
  const loader = new GLTFLoader();
  return new Promise<{ animations: THREE.AnimationClip[] }>((resolve, reject) => {
    loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', resolve, reject);
  });
}

test('swim.glb exists, is lightweight, and contains a valid Bip01 swim clip', async () => {
  assert.ok(fs.existsSync(SWIM_GLB), 'swim.glb must exist');
  const stat = fs.statSync(SWIM_GLB);
  assert.ok(stat.size > 1024 && stat.size < 150 * 1024, `expected compact swim.glb (<150 KB), got ${stat.size} bytes`);

  const gltf = await loadSwimGlb();
  const clip = THREE.AnimationClip.findByName(gltf.animations, 'swim');
  assert.ok(clip, 'swim.glb must contain a clip named "swim"');
  assert.ok(clip.duration > 1, `expected non-zero duration > 1s, got ${clip.duration}`);
  assert.ok(clip.tracks.length >= 20, `expected >= 20 bone tracks, got ${clip.tracks.length}`);

  const trackNames = new Set(clip.tracks.map(t => t.name));
  for (const required of [
    'Bip01_Pelvis.position',
    'Bip01_Pelvis.quaternion',
    'Bip01_Spine.quaternion',
    'Bip01_Head.quaternion',
    'Bip01_L_UpperArm.quaternion',
    'Bip01_R_UpperArm.quaternion',
    'Bip01_L_Thigh.quaternion',
    'Bip01_R_Thigh.quaternion',
  ]) {
    assert.ok(trackNames.has(required), `missing required track ${required}`);
  }
});

test('swim.glb tracks have finite normalized values and loop seamlessly without root drift', async () => {
  const gltf = await loadSwimGlb();
  const clip = THREE.AnimationClip.findByName(gltf.animations, 'swim')!;

  for (const track of clip.tracks) {
    assert.ok(track.times.length > 2, `track ${track.name} should have multiple keyframes`);
    for (let i = 0; i < track.values.length; i++) {
      assert.ok(Number.isFinite(track.values[i]), `non-finite value in ${track.name}[${i}]`);
    }

    if (track.name.endsWith('.quaternion')) {
      const n = track.times.length;
      const qFirst = new THREE.Quaternion(track.values[0], track.values[1], track.values[2], track.values[3]);
      const k = (n - 1) * 4;
      const qLast = new THREE.Quaternion(track.values[k], track.values[k + 1], track.values[k + 2], track.values[k + 3]);
      assert.ok(Math.abs(qFirst.length() - 1) < 1e-3, `first quaternion not unit length on ${track.name}`);
      assert.ok(Math.abs(qLast.length() - 1) < 1e-3, `last quaternion not unit length on ${track.name}`);
      assert.ok(Math.abs(qFirst.dot(qLast)) > 0.999, `loop seam mismatch on ${track.name}: dot=${Math.abs(qFirst.dot(qLast))}`);
    }
  }

  const posTrack = clip.tracks.find(t => t.name === 'Bip01_Pelvis.position')!;
  const n = posTrack.times.length;
  const first = new THREE.Vector3(posTrack.values[0], posTrack.values[1], posTrack.values[2]);
  const last = new THREE.Vector3(posTrack.values[(n - 1) * 3], posTrack.values[(n - 1) * 3 + 1], posTrack.values[(n - 1) * 3 + 2]);
  assert.ok(first.distanceTo(last) < 0.05, `pelvis position should loop cleanly, delta=${first.distanceTo(last)}`);
});

test('SwimTraveller transitions cleanly from treading to swimming to climbing out and avoids double-pitching when swim clip is active', () => {
  const world = {
    size: 20,
    isWater: (x: number) => x < 10,
    surfaceAt: (x: number) => (x < 10 ? 'water' : 'ground'),
    groundY: () => 0.02,
    traffic: { setPlayer() {} },
  } as any;

  const swimmer = new SwimTraveller(null);
  assert.ok(swimmer.place(world, 8.5, 5.5, true), 'swimmer should place in open water');

  // Treading water (idle input)
  for (let i = 0; i < 10; i++) swimmer.update(1 / 30, IDLE_INPUT, world);
  assert.ok(Math.abs(swimmer.v) < 1e-4, 'treading speed should stay near zero');

  // Simulate active prone swim clip on character and swim forward
  const char = (swimmer as any).character;
  Object.defineProperty(char, 'hasSwimClip', { get: () => true, configurable: true });
  for (let i = 0; i < 30; i++) swimmer.update(1 / 30, { ...IDLE_INPUT, forward: true }, world);

  const tilt = (swimmer as any).tilt as THREE.Group;
  assert.ok(swimmer.v > 0.04, 'swimmer should accelerate forward');
  assert.equal(tilt.rotation.z, 0, 'SwimTraveller must not double-pitch when prone swim clip is active');
  assert.equal(tilt.rotation.x, 0, 'SwimTraveller must not double-roll when prone swim clip is active');

  // Continue swimming to reach the bank at x = 10 and hand off to walking
  for (let i = 0; i < 900 && !swimmer.handoff; i++) {
    swimmer.update(1 / 30, { ...IDLE_INPUT, forward: true, shift: true }, world);
  }
  assert.ok(swimmer.handoff, 'reaching a standable bank should trigger a walk handoff');
  assert.equal(swimmer.handoff!.kind, 'walk');

  // Cleanly take character for walking transition
  const handed = swimmer.takeCharacter();
  assert.ok(handed, 'takeCharacter should return the PlayerFigure');
  assert.equal(swimmer.takeCharacter(), null, 'second takeCharacter should return null');
  handed!.dispose();
  swimmer.dispose();
});

test('swim clip carries a clear breaststroke head and neck breath on every stroke', async () => {
  const gltf = await loadSwimGlb();
  const clip = THREE.AnimationClip.findByName(gltf.animations, 'swim')!;
  const rangeDeg = (name: string) => {
    const track = clip.tracks.find(t => t.name === name)!;
    assert.ok(track, `missing ${name}`);
    const q0 = new THREE.Quaternion().fromArray(track.values, 0);
    let max = 0;
    for (let i = 0; i < track.times.length; i++) {
      const q = new THREE.Quaternion().fromArray(track.values, i * 4);
      max = Math.max(max, THREE.MathUtils.radToDeg(q0.angleTo(q)));
    }
    return max;
  };
  const neck = rangeDeg('Bip01_Neck.quaternion');
  const head = rangeDeg('Bip01_Head.quaternion');
  // The Mixamo source only turns the neck ~6° and the head ~9°, which reads as a fixed head.
  assert.ok(neck > 12, `neck should nod through the breath, range ${neck.toFixed(1)}°`);
  assert.ok(head > 14, `head should lift and tuck through the breath, range ${head.toFixed(1)}°`);

  // Both strokes in the loop: face down on the glide/reach, lifted on the pull.
  const explorerBuf = fs.readFileSync(path.resolve(import.meta.dirname, '../public/models/explorer/explorer.glb'));
  const explorer = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) => {
    new GLTFLoader().parse(explorerBuf.buffer.slice(explorerBuf.byteOffset, explorerBuf.byteOffset + explorerBuf.byteLength), '', resolve, reject);
  });
  const scene = explorer.scene;
  scene.updateMatrixWorld(true);
  const headBone = scene.getObjectByName('Bip01_Head')!;
  const nose = scene.getObjectByName('Bip01_MNose')!;
  const faceLocal = nose.getWorldPosition(new THREE.Vector3()).sub(headBone.getWorldPosition(new THREE.Vector3()))
    .applyQuaternion(headBone.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip).play();
  const facePitch = (fraction: number) => {
    action.time = fraction * clip.duration;
    mixer.update(0);
    scene.updateMatrixWorld(true);
    const face = faceLocal.clone().applyQuaternion(headBone.getWorldQuaternion(new THREE.Quaternion()));
    return THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(face.y, -1, 1)));
  };
  for (const stroke of [0, 0.5]) {
    const glide = facePitch(stroke + 0.125);
    const pull = facePitch(stroke + 0.36);
    assert.ok(pull - glide > 25, `stroke at ${stroke}: head should lift from the glide (${glide.toFixed(1)}°) to the pull (${pull.toFixed(1)}°)`);
  }
});
