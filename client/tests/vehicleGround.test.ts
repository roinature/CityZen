import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRUE_TERRAIN_SCALE, buildHeightField } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { getGround, placeOnGround, setGround, withGround } = await import('../src/world/ground.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });

test('on flat ground a vehicle only turns', () => {
  setGround(null);
  const car = new THREE.Object3D();
  placeOnGround(car, 12.5, 8.25, 1.1, 0.03, 0.16);
  assert.deepEqual(car.position.toArray(), [12.5, 0.03, 8.25]);
  assert.ok(Math.abs(car.rotation.x) < 1e-12 && Math.abs(car.rotation.z) < 1e-12 && Math.abs(car.rotation.y - 1.1) < 1e-12);
});

test('a vehicle stands on the slope, nose along its heading, tilted with the ground', () => {
  setGround(hills);
  try {
    const car = new THREE.Object3D();
    const reach = 0.16;
    let steepest = 0;
    let rolled = 0;
    for (let x = 3; x < 61; x += 2.3) {
      for (let z = 3; z < 61; z += 2.9) {
        for (const yaw of [0, 0.7, Math.PI / 2, 2.4, Math.PI, -1.9]) {
          placeOnGround(car, x, z, yaw, 0.03, reach);
          const rx = Math.sin(yaw), rz = Math.cos(yaw);
          const ahead = hills.heightAt(x + Math.cos(yaw) * reach, z - Math.sin(yaw) * reach);
          const behind = hills.heightAt(x - Math.cos(yaw) * reach, z + Math.sin(yaw) * reach);
          const plane = (ahead + behind
            + hills.heightAt(x - rx * reach, z - rz * reach)
            + hills.heightAt(x + rx * reach, z + rz * reach)) / 4;
          assert.ok(Math.abs(car.position.y - (plane + 0.03)) < 1e-9);

          // Where the car's nose (its local +x) points.
          car.updateMatrixWorld();
          const nose = new THREE.Vector3(1, 0, 0).applyQuaternion(car.quaternion);
          const flat = Math.hypot(nose.x, nose.z);
          assert.ok(Math.abs(Math.atan2(-nose.z, nose.x) - Math.atan2(Math.sin(yaw), Math.cos(yaw))) < 1e-9, 'it faces its heading');

          const slope = (ahead - behind) / (2 * reach);
          assert.ok(Math.abs(nose.y / flat - slope) < 1e-9, 'it climbs as steeply as the ground');
          // Its roof follows the ground normal, so it rolls with a cross-slope too.
          const left = hills.heightAt(x - rx * reach, z - rz * reach);
          const right = hills.heightAt(x + rx * reach, z + rz * reach);
          const across = (right - left) / (2 * reach);
          const normal = new THREE.Vector3(-slope * Math.cos(yaw) - across * rx, 1, slope * Math.sin(yaw) - across * rz).normalize();
          // The samples only span one plane where the ground is flat between them.
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion);
          if (Math.abs(plane - hills.heightAt(x, z)) < 1e-9) assert.ok(up.distanceTo(normal) < 1e-6, 'its roof follows the ground');
          rolled = Math.max(rolled, Math.abs(across));
          steepest = Math.max(steepest, Math.abs(slope));
        }
      }
    }
    assert.ok(steepest > 0.2, 'the test drove up real slopes');
    assert.ok(rolled > 0.2, 'the test crossed real cross-slopes');
  } finally {
    setGround(null);
  }
});

test('another town can be drawn on its own ground, and the town on screen keeps its own', () => {
  setGround(hills);
  try {
    const seen = withGround(null, () => getGround());
    assert.equal(seen, null);
    assert.equal(getGround(), hills);
    assert.throws(() => withGround(null, () => { throw new Error('draw failed'); }), /draw failed/);
    assert.equal(getGround(), hills);
  } finally {
    setGround(null);
  }
});
