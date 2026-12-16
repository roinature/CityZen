import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, TRUE_TERRAIN_SCALE, buildHeightField } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

Object.assign(globalThis, { window: Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 800 }) });

const { CameraController } = await import('../src/scene/CameraController.ts');
const { setGround } = await import('../src/world/ground.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });

/** Just enough of SceneManager for the controller: a perspective camera standing `distance` back. */
function fakeScene(distance: number) {
  let frustum = 20;
  return {
    camera: new THREE.PerspectiveCamera(45, 1.6, 0.1, 1000),
    getFrustumSize: () => frustum,
    setFrustumSize: (size: number) => { frustum = size; },
    isPerspective: () => true,
    getViewDistance: () => distance,
    setPerspective: () => {},
  };
}

function highestPoint(): { x: number; z: number; y: number } {
  let best = { x: 0, z: 0, y: -Infinity };
  for (let x = 1; x < 64; x++) for (let z = 1; z < 64; z++) {
    const y = hills.heightAt(x, z);
    if (y > best.y) best = { x, z, y };
  }
  return best;
}

test('on flat ground the camera looks at y = 0, as before', () => {
  setGround(null);
  const camera = new CameraController(fakeScene(30) as never);
  camera.lookAt(20, 20);
  assert.equal(camera.getTarget().y, 0);
});

test('the camera looks at the ground and eases with it as the view moves', () => {
  setGround(hills);
  try {
    const scene = fakeScene(30);
    const camera = new CameraController(scene as never);
    const top = highestPoint();
    camera.lookAt(top.x, top.z);
    assert.ok(Math.abs(camera.getTarget().y - top.y) < 1e-6, 'jumping to a point lands on its ground at once');

    // Pan off the hill by moving the target directly: it eases down, not jumps.
    camera.getTarget().x = 2;
    camera.getTarget().z = 62;
    camera.update(1 / 60);
    const ground = hills.heightAt(2, 62);
    const afterOneFrame = camera.getTarget().y;
    assert.ok(afterOneFrame < top.y && afterOneFrame > ground, 'one frame moves part of the way');
    for (let i = 0; i < 120; i++) camera.update(1 / 60);
    assert.ok(Math.abs(camera.getTarget().y - ground) < 1e-3, 'it settles on the new ground');
  } finally {
    setGround(null);
  }
});

test('a low street view never stands inside a hill', () => {
  setGround(hills);
  try {
    const scene = fakeScene(6);
    const camera = new CameraController(scene as never);
    camera.setView('street');
    for (let i = 0; i < 200; i++) camera.update(1 / 30);
    for (let x = 4; x < 62; x += 3) {
      for (let z = 4; z < 62; z += 3) {
        for (let turn = 0; turn < 4; turn++) {
          camera.lookAt(x, z);
          camera.rotate(1);
          for (let i = 0; i < 30; i++) camera.update(1 / 30);
          const p = scene.camera.position;
          assert.ok(p.y >= hills.heightAt(p.x, p.z) + 0.4 - 1e-6, `camera underground at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        }
      }
    }
  } finally {
    setGround(null);
  }
});

test('ending a trip in another town keeps the angle and zoom, a fresh start resets them', () => {
  setGround(null);
  const scene = fakeScene(30);
  const camera = new CameraController(scene as never);
  const town = { grid: Array.from({ length: 64 }, () => []), buildings: [] } as never;
  camera.frameCity(town);
  const angle = camera.getRotationAngle();
  const zoom = scene.getFrustumSize();

  camera.orbit(1, 0.3);
  camera.setZoomPercent(80);
  for (let i = 0; i < 200; i++) camera.update(1 / 30);
  const turned = camera.getRotationAngle();
  const zoomed = scene.getFrustumSize();
  const height = scene.camera.position.y;
  assert.notEqual(turned, angle);
  assert.notEqual(zoomed, zoom);

  camera.lookAt(5, 5);
  camera.frameCity(town, 'angle-and-zoom');
  assert.equal(camera.getRotationAngle(), turned);
  assert.equal(scene.getFrustumSize(), zoomed);
  assert.ok(Math.abs(scene.camera.position.y - height) < 1e-6, 'the tilt stays too');
  assert.notEqual(camera.getTarget().x, 5, 'but the view moves to the town');

  camera.frameCity(town);
  assert.equal(camera.getRotationAngle(), angle);
  assert.equal(scene.getFrustumSize(), zoom);
});

test('switching to a nearby town keeps the angle and glides to a zoom where the town fills the screen', () => {
  setGround(null);
  const homes = [{ x: 4, z: 20 }, { x: 58, z: 40 }].map(position => ({ type: BuildingType.ROAD_STREET, orientation: 0, position }));
  const town = { grid: Array.from({ length: 64 }, () => []), buildings: homes } as never;
  for (const [percent, tilt] of [[0, 0], [95, 0.3], [50, 0.9]]) {
    const scene = fakeScene(30);
    const camera = new CameraController(scene as never);
    camera.orbit(0.6, tilt);
    camera.setZoomPercent(percent);
    for (let i = 0; i < 200; i++) camera.update(1 / 30);
    const angle = camera.getRotationAngle();
    const before = scene.getFrustumSize();

    camera.frameCity(town, 'angle');
    assert.equal(scene.getFrustumSize(), before, 'no jump');
    for (let i = 0; i < 200; i++) camera.update(1 / 30);
    assert.equal(camera.getRotationAngle(), angle);

    // Share of the screen the town takes, across and up, at this angle and tilt.
    const sin = Math.abs(Math.sin(angle)), cos = Math.abs(Math.cos(angle));
    const height = scene.getFrustumSize();
    const across = (55 * cos + 21 * sin) * CELL_SIZE / (height * 1280 / 800);
    const up = (55 * sin + 21 * cos) * CELL_SIZE * Math.sin(THREE.MathUtils.degToRad(27) + tilt) / height;
    const filled = Math.max(across, up);
    assert.ok(filled > 0.7 && filled <= 1, `town fills ${filled} of the screen`);
  }
});
