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
  action: false, shift: false, use: false, door: false, garage: false, crouch: false,
  lookX: 0, lookY: 0,
};

function flatWorld() {
  return {
    size: 32,
    groundY: () => 0.02,
    surfaceAt: () => 'road',
    onSidewalk: () => true,
    walkable: () => true,
    inBounds: () => true,
    inWater: () => false,
    ceilingAt: () => Infinity,
    deckAt: () => -Infinity,
    obstacles: {
      hits: () => false,
      walkableTopAt: () => -Infinity,
      entranceNear: () => null,
      entrance: () => null,
    },
    traffic: { getCars: () => [], nearestRideable: () => null },
    boats: { nearestRideable: () => null },
    bikes: { nearest: () => null },
    planes: { nearest: () => null },
  };
}

const EXPECTED_CLIPS = [
  'pistol-aim-idle',
  'rifle-aim-idle',
  'rifle-walk-fwd',
  'rifle-walk-back',
  'rifle-strafe-right',
  'rifle-strafe-left',
  'rifle-run-fwd',
  'rifle-run-back',
] as const;

test('gun-locomotion.glb has all 8 normalized, loop-closed, drift-free Bip01 clips', async () => {
  const explorer = await loadGlb('explorer.glb');
  const boneNames = new Set<string>();
  explorer.scene.traverse(obj => { if (obj.name) boneNames.add(obj.name); });

  const gltf = await loadGlb('gun-locomotion.glb');
  assert.equal(gltf.animations.length, EXPECTED_CLIPS.length, 'gun-locomotion.glb should contain exactly 8 clips');

  for (const clipName of EXPECTED_CLIPS) {
    const clip = gltf.animations.find(a => a.name === clipName);
    assert.ok(clip, `gun-locomotion.glb must contain clip "${clipName}"`);
    assert.equal(clip.tracks.length, 23, `${clipName} should have 23 Bip01 tracks`);
    assert.ok(clip.duration > 0.4 && clip.duration < 4.0, `${clipName} duration should be sane (${clip.duration}s)`);

    for (const track of clip.tracks) {
      const [bone, prop] = track.name.split('.');
      assert.ok(boneNames.has(bone), `${clipName} track bone "${bone}" must exist in explorer.glb`);
      assert.ok(track.times.length >= 16, `${clipName} track "${track.name}" must be populated`);

      for (let i = 0; i < track.values.length; i++) {
        assert.ok(Number.isFinite(track.values[i]), `${clipName} track "${track.name}" has non-finite value`);
      }

      if (prop === 'quaternion') {
        const n = track.values.length;
        for (let i = 0; i < n; i += 4) {
          const len = Math.hypot(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
          assert.ok(Math.abs(len - 1) < 1e-3, `${clipName} "${track.name}" quaternion not normalized (${len})`);
        }
        // Loop seam: start and end quaternions match up to sign.
        const dot = Math.abs(
          track.values[0] * track.values[n - 4] +
          track.values[1] * track.values[n - 3] +
          track.values[2] * track.values[n - 2] +
          track.values[3] * track.values[n - 1]
        );
        assert.ok(dot > 0.999, `${clipName} "${track.name}" loop seam mismatch (dot=${dot})`);
      } else if (prop === 'position') {
        const n = track.values.length;
        const dx = Math.abs(track.values[n - 3] - track.values[0]);
        const dy = Math.abs(track.values[n - 2] - track.values[1]);
        const dz = Math.abs(track.values[n - 1] - track.values[2]);
        assert.ok(dx < 1e-2 && dy < 1e-2 && dz < 1e-2, `${clipName} pelvis position loop seam mismatch (${dx}, ${dy}, ${dz})`);
      }
    }
  }
});

test('WalkTraveller crouch toggle (K) blends smoothly, slows walk, lowers camera, and auto-stands on sprint/jump', () => {
  const world = flatWorld();
  const walker = new WalkTraveller();
  walker.place(world as never, 10, 10, false);

  assert.equal(walker.isCrouching, false);
  assert.equal(walker.crouchAmount, 0);

  const standShot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false };
  walker.shot(0, standShot, 1 / 60);
  const standCamY = standShot.position.y;

  // Toggle crouch on.
  walker.update(0.05, { ...idleInput, crouch: true }, world as never);
  assert.equal(walker.isCrouching, true);
  assert.ok(walker.crouchAmount > 0 && walker.crouchAmount < 1, 'crouch should ramp smoothly');

  // Settle crouch over ~0.3 s.
  for (let i = 0; i < 6; i++) walker.update(0.05, idleInput, world as never);
  assert.equal(walker.crouchAmount, 1);

  // Camera drops while crouched.
  const crouchShot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false };
  walker.shot(0, crouchShot, 1 / 60);
  assert.ok(crouchShot.position.y < standCamY - 0.02, `crouch camera Y (${crouchShot.position.y}) should be lower than standing (${standCamY})`);

  // Walk speed is slower while crouched (~55% of standing walk speed).
  for (let i = 0; i < 20; i++) walker.update(0.05, { ...idleInput, forward: true }, world as never);
  const crouchedSpeed = walker.v;
  assert.ok(crouchedSpeed > 0.10 && crouchedSpeed < 0.18, `crouched speed (${crouchedSpeed}) should be ~55% of WALK`);

  // Sprinting auto-stands.
  walker.update(0.05, { ...idleInput, forward: true, shift: true }, world as never);
  assert.equal(walker.isCrouching, false, 'sprinting while moving should auto-stand');

  // Re-crouch, then jumping auto-stands.
  for (let i = 0; i < 6; i++) walker.update(0.05, idleInput, world as never);
  walker.update(0.05, { ...idleInput, crouch: true }, world as never);
  assert.equal(walker.isCrouching, true);
  walker.update(0.05, { ...idleInput, action: true }, world as never);
  assert.equal(walker.isCrouching, false, 'jumping should auto-stand');

  // Toggle crouch on then off again via K.
  for (let i = 0; i < 20; i++) walker.update(0.05, idleInput, world as never); // land
  walker.update(0.05, { ...idleInput, crouch: true }, world as never);
  assert.equal(walker.isCrouching, true);
  walker.update(0.05, { ...idleInput, crouch: true }, world as never);
  assert.equal(walker.isCrouching, false);
  for (let i = 0; i < 6; i++) walker.update(0.05, idleInput, world as never);
  assert.equal(walker.crouchAmount, 0);

  walker.dispose();
});
