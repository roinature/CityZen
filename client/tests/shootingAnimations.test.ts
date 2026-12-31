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
const { CharacterCarPose } = await import('../src/world/explore/CharacterCarPose.ts');
const { mirroredPhase, runsReversed, stepLength } = await import('../src/world/explore/GunFootwork.ts');
type GunStep = import('../src/world/explore/GunFootwork.ts').GunStep;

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

/** The explorer with his gaits, stepped by the gun footwork; one unit a metre, facing +X. */
async function stepper() {
  const { scene, animations } = await loadGlb('explorer.glb');
  const root = new THREE.Group();
  root.add(scene);
  scene.rotation.y = Math.PI / 2;
  const mixer = new THREE.AnimationMixer(scene);
  const action = (name: string) => mixer.clipAction(animations.find(a => a.name === name)!);
  action('idle').play();
  mixer.update(0);
  const rig = new CharacterCarPose(root);
  mixer.stopAllAction();
  const walk = action('walk').play();
  const toes = ['L', 'R'].map(side => scene.getObjectByName(`Bip01_${side}_Toe0`)!);
  const pose = (phase: number, step: Omit<GunStep, 'settle' | 'aim' | 'crouch'>, settle = 0, crouch = 0) => {
    rig.clearGunStep();
    walk.time = (((phase % 1) + 1) % 1) * walk.getClip().duration;
    mixer.update(0);
    rig.gunStep({ ...step, aim: 1, crouch, settle }, 1, 1);
    root.updateMatrixWorld(true);
    return toes.map(toe => toe.getWorldPosition(new THREE.Vector3()));
  };
  return { pose, hips: () => scene.getObjectByName('Bip01_Pelvis')!.getWorldPosition(new THREE.Vector3()).y, stride: scene.userData.stride_walk as number };
}

test('with a gun up, the feet stay planted whichever way they step', async () => {
  const { pose, stride } = await stepper();
  for (const [forward, right] of [[1, 0], [-1, 0], [0, 1], [0, -1], [Math.SQRT1_2, Math.SQRT1_2], [-Math.SQRT1_2, -Math.SQRT1_2]]) {
    const reversed = runsReversed(forward, false);
    const metres = stride * stepLength(forward), frames = 80;
    const slides: number[] = [];
    let before = pose(0, { forward, right, reversed, moving: 1 });
    for (let i = 1; i <= frames; i++) {
      const now = pose((reversed ? -1 : 1) * i / frames, { forward, right, reversed, moving: 1 });
      now.forEach((toe, k) => {
        assert.ok(toe.y > -0.02, `toe under the ground: ${toe.y}`);
        // A planted toe moves back under the body as fast as the body moves on.
        if (toe.y < 0.035 && before[k].y < 0.035) {
          slides.push(Math.hypot(toe.x - before[k].x + forward * metres / frames, toe.z - before[k].z + right * metres / frames) * frames / metres);
        }
      });
      before = now;
    }
    slides.sort((a, b) => a - b);
    assert.ok(slides.length > frames * 0.5, `feet should spend time on the ground going ${forward}, ${right}`);
    const median = slides[slides.length >> 1];
    assert.ok(median < 0.25, `feet slide ${median.toFixed(2)} of the pace going ${forward}, ${right}`);
  }
});

test('standing with a gun up, the left foot is braced ahead and both are on the ground', async () => {
  const { pose } = await stepper();
  const [left, right] = pose(0, { forward: 1, right: 0, reversed: false, moving: 0 });
  assert.ok(left.x - right.x > 0.25, `left foot only ${left.x - right.x} ahead`);
  assert.ok(right.z - left.z > 0.2, 'feet should be apart');
  for (const toe of [left, right]) assert.ok(Math.abs(toe.y) < 0.03, `toe at ${toe.y}`);
});

test('crouching with a gun lowers the hips and leaves the feet where they were', async () => {
  const { pose, hips } = await stepper();
  for (const step of [{ forward: 1, right: 0, reversed: false, moving: 0 }, { forward: 0, right: 1, reversed: false, moving: 1 }]) {
    for (const phase of [0, 0.25, 0.5, 0.75]) {
      const up = pose(phase, step), upright = hips();
      const down = pose(phase, step, 0, 1);
      assert.ok(hips() < upright - 0.3 && hips() > 0.3, `hips at ${hips()}`);
      up.forEach((toe, k) => assert.ok(toe.distanceTo(down[k]) < 0.05, `foot moved ${toe.distanceTo(down[k]).toFixed(3)} m`));
    }
  }
});

test('a sidestep whose gait turns round carries on from where the feet are', async () => {
  const { pose } = await stepper();
  for (const phase of [0.05, 0.3, 0.55, 0.8]) {
    const step = { forward: 0.05, right: 1, moving: 1 };
    const before = pose(phase, { ...step, reversed: true });
    const after = pose(mirroredPhase(phase), { ...step, reversed: false }, 1);
    before.forEach((toe, k) => assert.ok(toe.distanceTo(after[k]) < 0.06, `foot jumps ${toe.distanceTo(after[k]).toFixed(3)} m at ${phase}`));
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

test('one short pull of the trigger is one shot, and raising the sights keeps the point aimed at', () => {
  const world = flatWorld() as Record<string, unknown>;
  let shots = 0;
  world.shoot = () => { shots++; return true; };
  world.wallet = { getLook: () => ({ gun: 'rifle' }), wear: () => {} };
  const walker = new WalkTraveller() as any;
  walker.place(world, 10, 10, false);
  const step = (input: object, frames: number) => { for (let i = 0; i < frames; i++) walker.update(1 / 60, { ...idleInput, ...input }, world); };
  walker.zoom = 2;
  walker.pitch = 0.1;
  step({}, 2);
  const before = walker.aimDirection().clone();
  step({ aim: true }, 30);
  assert.equal(walker.sightWeight, 1);
  assert.ok(walker.aimDirection().angleTo(before) < 0.01, 'the aim does not jump as the sights come up');
  step({ aim: true, fire: true }, 3);
  step({ aim: true }, 60);
  assert.equal(shots, 1);
  step({}, 30);
  assert.equal(walker.sightWeight, 0);
  assert.ok(walker.aimDirection().angleTo(before) < 0.01, 'nor as they go down');
});
