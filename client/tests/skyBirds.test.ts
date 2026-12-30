import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SkyBirds, type SkyBirdsUpdateContext } from '../src/scene/SkyBirds.ts';

function makeContext(overrides: Partial<SkyBirdsUpdateContext> = {}): SkyBirdsUpdateContext {
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1000);
  camera.position.set(20, 26, 20);
  return {
    camera,
    focusTarget: new THREE.Vector3(16, 0, 16),
    closeness: 0,
    night: 0,
    golden: 0,
    indoors: false,
    rainIntensity: 0,
    dustIntensity: 0,
    sunDir: new THREE.Vector3(-0.4, 0.8, 0.4).normalize(),
    paused: false,
    ...overrides,
  };
}

function seededRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function stepSeconds(birds: SkyBirds, ctx: SkyBirdsUpdateContext, seconds: number, dt = 0.05): void {
  const steps = Math.ceil(seconds / dt);
  for (let i = 0; i < steps; i++) {
    birds.update(dt, ctx);
  }
}

test('starts idle and occasionally spawns a flock or eagle after the initial delay', () => {
  const scene = new THREE.Scene();
  const birds = new SkyBirds(scene, seededRng(7));
  const ctx = makeContext();

  assert.equal(birds.getSnapshot().activeKind, null);
  assert.equal(birds.getSnapshot().activeCount, 0);

  // Advance through the initial quiet period
  stepSeconds(birds, ctx, 15);
  const snap = birds.getSnapshot();
  assert.ok(snap.activeKind === 'flock' || snap.activeKind === 'eagle', `expected active flight, got ${snap.activeKind}`);
  assert.ok(snap.activeCount >= 1);
  assert.ok(snap.opacity > 0);
});

test('flock spawns 7..15 small birds, traverses smoothly, and returns to idle', () => {
  const scene = new THREE.Scene();
  const birds = new SkyBirds(scene, seededRng(11));
  const ctx = makeContext();

  birds.spawn('flock', ctx);
  birds.update(0.1, ctx);
  const snap = birds.getSnapshot();
  assert.equal(snap.activeKind, 'flock');
  assert.ok(snap.activeCount >= 7 && snap.activeCount <= 15, `unexpected flock size ${snap.activeCount}`);

  const flockMesh = birds.group.getObjectByName('sky-birds-flock') as THREE.InstancedMesh;
  const eagleMesh = birds.group.getObjectByName('sky-birds-eagle') as THREE.Mesh;
  stepSeconds(birds, ctx, 3.0);
  assert.equal(flockMesh.visible, true);
  assert.equal(eagleMesh.visible, false);
  assert.equal(flockMesh.count, snap.activeCount);

  // After sufficient time the flock finishes crossing and hides
  stepSeconds(birds, ctx, 35);
  assert.equal(birds.getSnapshot().activeKind, null);
  assert.equal(flockMesh.visible, false);
});

test('eagle circles on a thermal, climbs gently, banks into turns, and exits cleanly', () => {
  const scene = new THREE.Scene();
  const birds = new SkyBirds(scene, seededRng(99));
  const ctx = makeContext();

  birds.spawn('eagle', ctx);
  const eagleMesh = birds.group.getObjectByName('sky-birds-eagle') as THREE.Mesh;
  const flockMesh = birds.group.getObjectByName('sky-birds-flock') as THREE.InstancedMesh;

  stepSeconds(birds, ctx, 6.5);
  assert.equal(birds.getSnapshot().activeKind, 'eagle');
  assert.equal(birds.getSnapshot().activeCount, 1);
  assert.equal(eagleMesh.visible, true);
  assert.equal(flockMesh.visible, false);

  const posMid1 = eagleMesh.position.clone();
  const rollMid1 = Math.abs(eagleMesh.rotation.z);
  assert.ok(rollMid1 > 0.05, 'eagle should bank into its thermal turn');

  stepSeconds(birds, ctx, 10.0);
  const posMid2 = eagleMesh.position.clone();
  assert.ok(posMid1.distanceTo(posMid2) > 1.0, 'eagle should move along its thermal circle');

  // Eventually finishes thermal loops and exits cleanly
  let exited = false;
  for (let t = 0; t < 55; t += 0.1) {
    birds.update(0.1, ctx);
    if (birds.getSnapshot().activeKind === null) {
      exited = true;
      break;
    }
  }
  assert.equal(exited, true, 'eagle should finish thermal loops and exit within 55s');
  assert.equal(eagleMesh.visible, false);
});

test('does not spawn new birds in deep night, heavy storm, dust storm, or indoors', () => {
  const ctxNight = makeContext({ night: 0.9 });
  const birdsNight = new SkyBirds(undefined, seededRng(1));
  stepSeconds(birdsNight, ctxNight, 60);
  assert.equal(birdsNight.getSnapshot().activeKind, null);

  const ctxStorm = makeContext({ rainIntensity: 0.85 });
  const birdsStorm = new SkyBirds(undefined, seededRng(2));
  stepSeconds(birdsStorm, ctxStorm, 60);
  assert.equal(birdsStorm.getSnapshot().activeKind, null);

  const ctxDust = makeContext({ dustIntensity: 0.7 });
  const birdsDust = new SkyBirds(undefined, seededRng(3));
  stepSeconds(birdsDust, ctxDust, 60);
  assert.equal(birdsDust.getSnapshot().activeKind, null);

  const ctxIndoors = makeContext({ indoors: true });
  const birdsIndoors = new SkyBirds(undefined, seededRng(4));
  stepSeconds(birdsIndoors, ctxIndoors, 60);
  assert.equal(birdsIndoors.getSnapshot().activeKind, null);
});

test('hides active birds while indoors and freezes motion when paused', () => {
  const birds = new SkyBirds(undefined, seededRng(21));
  const ctx = makeContext();
  birds.spawn('eagle', ctx);
  stepSeconds(birds, ctx, 7.0);

  const eagleMesh = birds.group.getObjectByName('sky-birds-eagle') as THREE.Mesh;
  assert.equal(eagleMesh.visible, true);

  // Indoors hides immediately
  birds.update(0.05, { ...ctx, indoors: true });
  assert.equal(eagleMesh.visible, false);

  // Back outdoors shows again
  birds.update(0.05, ctx);
  assert.equal(eagleMesh.visible, true);

  // Paused freezes position
  const frozenPos = eagleMesh.position.clone();
  stepSeconds(birds, { ...ctx, paused: true }, 2.0);
  assert.ok(eagleMesh.position.distanceTo(frozenPos) < 1e-6, 'eagle should not move while paused');
});

test('avoids spawning the same kind three times in a row and disposes cleanly', () => {
  const scene = new THREE.Scene();
  // Constant RNG that would always pick 'flock' without anti-streak protection
  const birds = new SkyBirds(scene, () => 0.1);
  const ctx = makeContext();

  const seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    for (let t = 0; t < 60 && birds.getSnapshot().activeKind === null; t += 0.1) {
      birds.update(0.1, ctx);
    }
    const kind = birds.getSnapshot().activeKind;
    assert.ok(kind !== null, `expected spawn #${i + 1}`);
    seen.push(kind);
    // Let the current flight finish
    for (let t = 0; t < 80 && birds.getSnapshot().activeKind !== null; t += 0.1) {
      birds.update(0.1, ctx);
    }
    assert.equal(birds.getSnapshot().activeKind, null);
  }
  assert.ok(seen.includes('flock') && seen.includes('eagle'), `expected both flock and eagle, saw ${seen.join(', ')}`);

  birds.dispose();
  assert.equal(birds.group.parent, null);
});
