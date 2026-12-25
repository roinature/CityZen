import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

registerHooks({
  resolve(s, c, n) {
    return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c);
  },
});

const {
  MAX_ARTICULATION_ANGLE,
  resetArticulatedRig,
  stepArticulatedTrailer,
  syncArticulatedRig,
  trailerWorldPose,
  updateTrailerPitch,
} = await import('../src/world/ArticulatedTrailer.ts');
const {
  DAF_HITCH_LOCAL_X,
  DAF_HITCH_Y,
  DAF_TRAILER_CENTER_RAW,
  DAF_TRAILER_WHEELBASE_RAW,
  DAF_TRUCK_SCALE,
  isTractorTriangle,
  splitDafGeometry,
} = await import('../src/world/DafTruck.ts');

type ArticulatedRig = import('../src/world/ArticulatedTrailer.ts').ArticulatedRig;

function makeTestRig(): ArticulatedRig {
  const unitToCells = DAF_TRUCK_SCALE / CELL_SIZE;
  return {
    pivot: new THREE.Group(),
    hitchOffsetX: DAF_HITCH_LOCAL_X * unitToCells,
    trailerWheelbase: DAF_TRAILER_WHEELBASE_RAW * unitToCells,
    trailerCenterOffset: DAF_TRAILER_CENTER_RAW * unitToCells,
    tractorExtents: { halfLength: 0.178 * unitToCells, halfWidth: 0.088 * unitToCells },
    trailerExtents: { halfLength: 0.415 * unitToCells, halfWidth: 0.074 * unitToCells },
    maxAngle: MAX_ARTICULATION_ANGLE,
    deltaYaw: 0,
    deltaPitch: 0,
  };
}

describe('Articulated DAF XF semi-truck', () => {
  it('cleanly separates tractor cab/chassis from semi-trailer around the fifth-wheel pivot', () => {
    assert.equal(isTractorTriangle('daf-cab', 0.42, 0.15), true);
    assert.equal(isTractorTriangle('daf-trailer', 0.33, 0.18), false);
    assert.equal(isTractorTriangle('daf-rubber', 0.204, 0.032), true);
    assert.equal(isTractorTriangle('daf-rubber', -0.237, 0.034), false);
    assert.equal(isTractorTriangle('daf-metal', 0.22, 0.055), true);
    assert.equal(isTractorTriangle('daf-trim', 0.33, 0.15), false);
    assert.equal(isTractorTriangle('daf-trim', 0.36, 0.15), true);
    assert.equal(isTractorTriangle('daf-trim', 0.08, 0.04), false);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      0.40, 0.01, 0.06,  0.44, 0.01, 0.06,  0.42, 0.05, 0.06,
      -0.26, 0.01, 0.06, -0.22, 0.01, 0.06, -0.24, 0.05, 0.06,
    ], 3));
    const mat = new THREE.MeshStandardMaterial({ name: 'daf-rubber' });
    const split = splitDafGeometry(geo, mat);
    assert.ok(split.tractor, 'tractor geometry should be extracted');
    assert.ok(split.trailer, 'trailer geometry should be extracted');
    const tractorBox = split.tractor.geometry.boundingBox!;
    assert.ok(tractorBox.min.x > 0.05 && tractorBox.max.x < 0.15);
    const trailerBox = split.trailer.geometry.boundingBox!;
    assert.ok(trailerBox.max.x < -0.40);
    assert.ok(trailerBox.max.y < 0);
    geo.dispose();
    split.tractor.geometry.dispose();
    split.trailer.geometry.dispose();
    mat.dispose();
  });

  it('articulates smoothly into a 90-degree forward turn and straightens out on the straightaway', () => {
    const rig = makeTestRig();
    const radius = 0.6;
    const totalAngle = Math.PI / 2;
    const steps = 60;
    const dYaw = totalAngle / steps;
    const ds = radius * dYaw;
    let maxAbsDelta = 0;
    for (let i = 0; i < steps; i++) {
      const delta = stepArticulatedTrailer(rig, ds, dYaw);
      maxAbsDelta = Math.max(maxAbsDelta, Math.abs(delta));
    }
    assert.ok(rig.deltaYaw < -0.2, `expected negative deltaYaw on left turn, got ${rig.deltaYaw}`);
    assert.ok(maxAbsDelta <= rig.maxAngle + 1e-9);

    const bendAfterTurn = Math.abs(rig.deltaYaw);
    for (let i = 0; i < 60; i++) {
      stepArticulatedTrailer(rig, rig.trailerWheelbase * 0.05, 0);
    }
    assert.ok(Math.abs(rig.deltaYaw) < bendAfterTurn * 0.15, 'trailer should straighten out on straightaway');
    syncArticulatedRig(rig);
    assert.ok(Math.abs(rig.pivot.rotation.y - rig.deltaYaw) < 1e-6);
  });

  it('respects the jackknife articulation clamp during extreme turns and reversing', () => {
    const rig = makeTestRig();
    stepArticulatedTrailer(rig, 0.05, Math.PI * 0.8);
    assert.ok(Math.abs(rig.deltaYaw - (-rig.maxAngle)) < 1e-6);

    resetArticulatedRig(rig);
    rig.deltaYaw = 0.25;
    const initial = rig.deltaYaw;
    stepArticulatedTrailer(rig, -rig.trailerWheelbase * 0.3, 0);
    assert.ok(rig.deltaYaw > initial, 'reversing should amplify existing bend');
    for (let i = 0; i < 40; i++) {
      stepArticulatedTrailer(rig, -rig.trailerWheelbase * 0.15, -0.05);
    }
    assert.ok(Math.abs(rig.deltaYaw) <= rig.maxAngle + 1e-9);
  });

  it('keeps trailer rear axle grounded on slopes via updateTrailerPitch', () => {
    const rig = makeTestRig();
    const slopeGround = (x: number) => x * 0.2;
    const pitch = updateTrailerPitch(rig, 5, 5, 0, 0, slopeGround, 0, true);
    assert.ok(pitch > 0.05);
    const pose = trailerWorldPose(5, 5, 0, rig);
    assert.ok(pose.rearAxleX < pose.hitchX);
    assert.ok(Math.abs(pose.hitchX - (5 + rig.hitchOffsetX)) < 1e-6);
    assert.ok(DAF_HITCH_Y > 0);
  });
});
