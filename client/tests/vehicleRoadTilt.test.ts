import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { placeOnGround, setGround, orientOnSurface, alignTrailerToRoad } = await import('../src/world/ground.ts');
const { updateTrailerPitch, syncArticulatedRig, trailerWorldPose } = await import('../src/world/ArticulatedTrailer.ts');

type HeightField = import('@cityzen/shared').HeightField;

/** A plane y = ax * x + az * z, standing in for a tilted road (CELL_SIZE = 1). */
function plane(ax: number, az: number): HeightField {
  return {
    scale: 1,
    cornerY: new Float32Array(0),
    heightAt: (x, z) => ax * x + az * z,
    footprintRange: () => ({ min: 0, max: 0 }),
    padY: () => 0,
  };
}

const HEADINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4];
const REACH = 0.16;
const LIFT = 0.03;

function normalOf(ax: number, az: number): THREE.Vector3 {
  return new THREE.Vector3(-ax, 1, -az).normalize();
}

test('vehicles match a road tilted along x or z at every heading', () => {
  try {
    for (const [ax, az] of [[0.18, 0], [-0.18, 0], [0, 0.22], [0, -0.22], [0.12, -0.15]]) {
      const ground = plane(ax, az);
      setGround(ground);
      for (const yaw of HEADINGS) {
        const car = new THREE.Object3D();
        const x = 20.3, z = 31.7;
        placeOnGround(car, x, z, yaw, LIFT, REACH);
        car.updateMatrixWorld();

        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion);
        assert.ok(up.distanceTo(normalOf(ax, az)) < 1e-6, `roof follows the road (yaw ${yaw}, slope ${ax},${az})`);

        const nose = new THREE.Vector3(1, 0, 0).applyQuaternion(car.quaternion);
        const heading = Math.atan2(-nose.z, nose.x);
        assert.ok(Math.abs(Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw))) < 1e-6, 'keeps its heading');

        // Left and right wheel contacts sit on the road: same clearance above it.
        const track = 0.1;
        const clearance = [-1, 1].map(side => {
          const p = new THREE.Vector3(0, 0, side * track).applyQuaternion(car.quaternion).add(car.position);
          return p.y - (ground.heightAt(p.x, p.z) );
        });
        assert.ok(Math.abs(clearance[0] - clearance[1]) < 1e-6, `both sides sit the same height over the road (${clearance})`);
        assert.ok(Math.abs(car.position.y - (ground.heightAt(x, z) + LIFT)) < 1e-9, 'centre rests on the road plane');
        for (const v of [...car.position.toArray(), ...car.quaternion.toArray()]) assert.ok(Number.isFinite(v));
      }
    }
  } finally {
    setGround(null);
  }
});

test('flat ground leaves a vehicle level, and no ground is flat too', () => {
  for (const field of [null, plane(0, 0)]) {
    setGround(field);
    const car = new THREE.Object3D();
    placeOnGround(car, 5, 5, 0.8, LIFT, REACH);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion);
    assert.ok(up.distanceTo(new THREE.Vector3(0, 1, 0)) < 1e-9);
    assert.ok(Math.abs(car.position.y - LIFT) < 1e-12);
  }
  setGround(null);
});

test('orientOnSurface composes pitch and roll without gimbal sign flips', () => {
  const o = new THREE.Object3D();
  for (const yaw of HEADINGS) {
    orientOnSurface(o, yaw, 0.1, 0.2);
    const nose = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion);
    const side = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion);
    assert.ok(Math.abs(nose.y / Math.hypot(nose.x, nose.z) - Math.tan(0.1)) < 1e-9, 'nose up by the pitch');
    assert.ok(side.y < -0.1, 'positive roll drops the right side');
  }
});

test('an articulated trailer inherits the road tilt of its tractor, straight or turned', () => {
  const ax = 0, az = 0.2; // road falls towards +z
  const ground = plane(ax, az);
  setGround(ground);
  try {
    for (const yaw of HEADINGS) {
      const tractor = new THREE.Object3D();
      placeOnGround(tractor, 10, 10, yaw, LIFT, REACH);
      const rig = {
        pivot: new THREE.Group(),
        hitchOffsetX: -0.1,
        trailerWheelbase: 0.5,
        trailerCenterOffset: 0.3,
        tractorExtents: { halfLength: 0.2, halfWidth: 0.1 },
        trailerExtents: { halfLength: 0.4, halfWidth: 0.1 },
        maxAngle: 1.1,
        deltaYaw: 0,
        deltaPitch: 0,
      };
      tractor.add(rig.pivot);
      for (const delta of [0, 0.6, -0.9]) {
        rig.deltaYaw = delta;
        const pitch = Math.atan((ground.heightAt(10 + Math.cos(yaw) * REACH, 10 - Math.sin(yaw) * REACH)
          - ground.heightAt(10 - Math.cos(yaw) * REACH, 10 + Math.sin(yaw) * REACH)) / (2 * REACH));
        updateTrailerPitch(rig, 10, 10, yaw, pitch, (gx, gz) => ground.heightAt(gx, gz), 0, true);
        syncArticulatedRig(rig);
        const tp = trailerWorldPose(10, 10, yaw, rig);
        alignTrailerToRoad(rig.pivot, yaw, rig.deltaYaw, tp.centerX, tp.centerZ, (gx, gz) => ground.heightAt(gx, gz), REACH);
        tractor.updateMatrixWorld(true);
        const q = new THREE.Quaternion();
        rig.pivot.getWorldQuaternion(q);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
        assert.ok(up.distanceTo(normalOf(ax, az)) < 1e-6, `trailer roof follows the road (yaw ${yaw}, articulation ${delta})`);
        assert.ok(Number.isFinite(rig.deltaPitch));
      }
    }
  } finally {
    setGround(null);
  }
});
