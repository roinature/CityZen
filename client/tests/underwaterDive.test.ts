import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });

const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
const {
  WATER_Y,
  SEABED_CLEARANCE,
  seabedAt,
  computeUnderwaterFogParams,
} = await import('../src/world/explore/UnderwaterEnvironment.ts');
const { EXPLORE_MODES } = await import('../src/world/explore/ExploreMode.ts');

const idleInput = {
  forward: false, back: false, left: false, right: false,
  action: false, shift: false, use: false, dive: false,
  lookX: 0, lookY: 0,
};

/** Minimal mock ExploreWorld with a shoreline at x < 4 (land) and water at x >= 4. */
function makeCoastalWorld(shoreX = 4) {
  const isWater = (x: number, _z: number) => x >= shoreX;
  const shoreDistance = (x: number, _z: number, reach = 8) => {
    if (x < shoreX) return 0;
    return Math.min(reach, x - shoreX);
  };
  return {
    size: 32,
    obstacles: null,
    traffic: { setPlayer() {} },
    isWater,
    shoreDistance,
    surfaceAt(x: number, z: number) {
      return isWater(x, z) ? 'water' : 'ground';
    },
    groundY(x: number, _z: number) {
      return x < shoreX ? 0.01 : 0;
    },
  } as any;
}

test('holding C dives the swimmer below WATER_Y and pitches nose-down', () => {
  const world = makeCoastalWorld(4);
  const swim = new SwimTraveller(null);
  assert.equal(swim.place(world, 12, 12, true), true);
  assert.equal(swim.diveDepth, 0);
  assert.equal(swim.isSubmerged, false);

  for (let i = 0; i < 90; i++) {
    swim.update(1 / 60, { ...idleInput, forward: true, dive: true }, world);
  }

  assert.ok(swim.diveDepth > 0.25, `expected diveDepth > 0.25, got ${swim.diveDepth.toFixed(3)}`);
  assert.equal(swim.isSubmerged, true);
  assert.ok(swim.object.position.y < WATER_Y - 0.15, `swimmer y (${swim.object.position.y.toFixed(3)}) should be well below WATER_Y`);
  assert.ok(swim.pitch < -0.25, `swimmer should pitch nose-down while diving, got ${swim.pitch.toFixed(3)} rad`);
  assert.match(swim.prompt() ?? '', /Underwater/);
  assert.match(swim.gauge()[1], /m deep/);
  swim.dispose();
});

test('holding Space ascends back to the surface, pitches nose-up, and clamps cleanly at WATER_Y', () => {
  const world = makeCoastalWorld(4);
  const swim = new SwimTraveller(null);
  assert.equal(swim.place(world, 12, 12, true), true);

  // Dive down first
  for (let i = 0; i < 120; i++) {
    swim.update(1 / 60, { ...idleInput, dive: true }, world);
  }
  const deep = swim.diveDepth;
  assert.ok(deep > 0.35, `expected deep dive > 0.35, got ${deep.toFixed(3)}`);

  // Begin ascending with Space: should pitch nose-up
  for (let i = 0; i < 30; i++) {
    swim.update(1 / 60, { ...idleInput, action: true }, world);
  }
  assert.ok(swim.pitch > 0.2, `swimmer should pitch nose-up while ascending, got ${swim.pitch.toFixed(3)} rad`);
  assert.ok(swim.diveDepth < deep, 'depth should decrease while ascending');

  // Keep holding Space until back at surface
  for (let i = 0; i < 240; i++) {
    swim.update(1 / 60, { ...idleInput, action: true }, world);
  }
  assert.equal(swim.diveDepth, 0, 'depth should clamp cleanly to 0 at surface');
  assert.equal(swim.isSubmerged, false);
  assert.equal(swim.gauge()[1], 'km/h');
  swim.dispose();
});

test('depth clamps cleanly above the seabed and shallow water pushes the swimmer up gracefully', () => {
  const world = makeCoastalWorld(4);
  const swim = new SwimTraveller(null);
  assert.equal(swim.place(world, 12, 12, true), true);

  // Hold C for a long time in open water: must never clip below seabed + clearance
  for (let i = 0; i < 900; i++) {
    swim.update(1 / 60, { ...idleInput, dive: true }, world);
  }
  const openSeabed = seabedAt(world, swim.x, swim.z);
  const openMaxDepth = WATER_Y - (openSeabed + SEABED_CLEARANCE);
  assert.ok(swim.diveDepth <= openMaxDepth + 1e-5,
    `depth ${swim.diveDepth.toFixed(4)} exceeded open seabed max ${openMaxDepth.toFixed(4)}`);
  assert.ok(swim.diveDepth > 1.5, `open water should allow deep diving, got ${swim.diveDepth.toFixed(3)}`);

  // Start 2.5 cells from shore and swim directly into the shallow bank (facing -x, yaw = Math.PI)
  swim.x = 6.5;
  swim.face(Math.PI);
  for (let i = 0; i < 1500 && !swim.handoff; i++) {
    swim.update(1 / 60, { ...idleInput, forward: true, shift: true }, world);
    const floor = seabedAt(world, swim.x, swim.z);
    const maxHere = Math.max(0, WATER_Y - (floor + SEABED_CLEARANCE));
    assert.ok(swim.diveDepth <= maxHere + 1e-4,
      `at x=${swim.x.toFixed(2)}, depth ${swim.diveDepth.toFixed(3)} dipped below seabed limit ${maxHere.toFixed(3)}`);
  }
  assert.ok(swim.diveDepth < 0.25, `swimming into shallow shore should lift swimmer near surface, depth=${swim.diveDepth.toFixed(3)}`);
  swim.dispose();
});

test('camera shot triggers underwater state below WATER_Y and clears cleanly on surfacing', () => {
  const world = makeCoastalWorld(4);
  const swim = new SwimTraveller(null);
  assert.equal(swim.place(world, 12, 12, true), true);

  const shot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false };
  swim.shot(0, shot);
  assert.ok(shot.position.y > WATER_Y, `surface camera (${shot.position.y.toFixed(3)}) should be above WATER_Y`);

  // Dive down so camera goes cleanly below WATER_Y
  for (let i = 0; i < 120; i++) {
    swim.update(1 / 60, { ...idleInput, dive: true }, world);
  }
  swim.shot(0, shot);
  assert.ok(shot.position.y < WATER_Y, `diving camera (${shot.position.y.toFixed(3)}) should be below WATER_Y (${WATER_Y})`);

  // Surface again: camera returns above WATER_Y
  for (let i = 0; i < 240; i++) {
    swim.update(1 / 60, { ...idleInput, action: true }, world);
  }
  swim.shot(0, shot);
  assert.ok(shot.position.y > WATER_Y, `surfaced camera (${shot.position.y.toFixed(3)}) should return above WATER_Y`);
  swim.dispose();
});

test('underwater fog darkens and tightens with depth and night, and Swim controls list C & Space', () => {
  const shallowDay = computeUnderwaterFogParams(0.1, 0);
  const deepDay = computeUnderwaterFogParams(1.8, 0);
  const deepNight = computeUnderwaterFogParams(1.8, 1);

  assert.ok(deepDay.far < shallowDay.far, 'deeper water should have tighter visibility range');
  assert.ok(deepDay.color.b > deepDay.color.r, 'underwater fog should be blue-teal tinted');
  assert.ok(deepNight.color.g < deepDay.color.g, 'night underwater fog should be darker than day');

  const swimKeys = EXPLORE_MODES.swim.controls.map(([k]) => k);
  assert.ok(swimKeys.includes('C'), 'Swim controls overlay should list C for Dive');
  assert.ok(swimKeys.includes('Space'), 'Swim controls overlay should list Space for Surface');
});
