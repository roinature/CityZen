import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({
  resolve(s, c, n) {
    return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c);
  },
});

(globalThis as { window?: unknown }).window ??= globalThis;
(globalThis as { self?: unknown }).self ??= globalThis;
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    style: {},
    getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
  }),
  createElementNS: () => ({ style: {} }),
};

const {
  BicycleTricks,
  BICYCLE_WHEELS,
  BUNNY_HOP_VY,
  WHEELIE_MAX_PITCH,
  STOPPIE_MAX_PITCH,
} = await import('../src/world/explore/BicycleTricks.ts');
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { BICYCLE_CONTROLS } = await import('../src/world/explore/ExploreMode.ts');

const idleInput = () => ({
  forward: false,
  back: false,
  left: false,
  right: false,
  action: false,
  shift: false,
  use: false,
  door: false,
  garage: false,
  wheelie: false,
  stoppie: false,
  lookX: 0,
  lookY: 0,
});

function makeMockVehicle(model: 'gigant' | 'civic' | 'kawasaki') {
  const group = new THREE.Group();
  group.name = model === 'gigant' ? 'gigant-road' : model;
  group.userData.vehicleModel = model;
  group.userData.pedalled = model === 'gigant';
  let crank = 0;
  group.userData.bikeCrank = () => crank;
  group.userData.bikeSeat = [-0.02288, 0.07782];
  group.userData.updateVehicleMotion = (dist: number) => {
    if (model === 'gigant') crank += dist * 16;
  };
  return group;
}

function makeTraveller(model: 'gigant' | 'civic' | 'kawasaki') {
  const traveller = new CarTraveller(false);
  const mesh = makeMockVehicle(model);
  (traveller as unknown as { body: THREE.Group; dynamics: InstanceType<typeof CarDynamics> }).body.add(mesh);
  (traveller as unknown as { dynamics: InstanceType<typeof CarDynamics> }).dynamics = new CarDynamics(model);
  return traveller;
}

function makeFlatWorld(onCrash?: (severity: number) => void) {
  const grid = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({ type: 'road' })));
  return {
    state: { buildings: [], grid },
    groundY: () => 0.02,
    surfaceAt: () => 'road' as const,
    roadSpeedAt: () => 2,
    tracksAt: () => [],
    onCrash,
    obstacles: {
      walkableTopAt: () => -Infinity,
      blocked: () => false,
      hits: () => false,
      pushOut: () => null,
      looseHits: () => [],
    },
    traffic: {
      setPlayer() {},
      vehicles: [],
      getCars: () => [],
      list: () => [],
      vehiclesNear: () => [],
      nearby: () => [],
      all: () => [],
      bump: () => {},
      collide: () => {},
      forEach: () => {},
    },
    townAt: () => null,
    shopOpen: () => false,
  };
}

test('wheelie pitches nose-up and keeps rear tire planted at y = 0', () => {
  const tricks = new BicycleTricks();
  let step = tricks.update(1 / 60, idleInput(), 0.9, false, 0, 0);
  for (let i = 0; i < 60; i++) {
    step = tricks.update(1 / 60, { ...idleInput(), forward: true, wheelie: true }, 0.95, false, 0, i * 0.2);
  }
  assert.ok(step.pitch > 0.55 && step.pitch <= WHEELIE_MAX_PITCH + 0.05, `expected wheelie pitch ~0.66, got ${step.pitch}`);
  assert.equal(tricks.label(), 'WHEELIE');
  assert.ok(step.pose.wheelie > 0.9);

  // Verify exact rear-tire ground contact and front-tire lift in world space.
  const body = new THREE.Group();
  body.rotation.set(0, 0, step.pitch);
  body.position.set(step.pivotOffsetX, step.pivotOffsetY, 0);
  body.updateMatrixWorld(true);

  const rearAxle = new THREE.Vector3(BICYCLE_WHEELS.rearAxleX, BICYCLE_WHEELS.radius, 0).applyMatrix4(body.matrixWorld);
  const frontAxle = new THREE.Vector3(BICYCLE_WHEELS.frontAxleX, BICYCLE_WHEELS.radius, 0).applyMatrix4(body.matrixWorld);
  const rearBottomY = rearAxle.y - BICYCLE_WHEELS.radius;
  const frontBottomY = frontAxle.y - BICYCLE_WHEELS.radius;

  assert.ok(Math.abs(rearBottomY) < 1e-6, `rear tire must stay on ground, got ${rearBottomY}`);
  assert.ok(frontBottomY > 0.035, `front tire must lift cleanly, got ${frontBottomY}`);
});

test('stoppie pitches nose-down, keeps front tire planted, brakes hard, and settles at stop', () => {
  const tricks = new BicycleTricks();
  let step = tricks.update(1 / 60, idleInput(), 0.85, false, 0, 0);
  for (let i = 0; i < 45; i++) {
    step = tricks.update(1 / 60, { ...idleInput(), stoppie: true }, 0.85, false, 0, 0.5);
  }
  assert.ok(step.pitch < -0.45 && step.pitch >= STOPPIE_MAX_PITCH - 0.05, `expected stoppie pitch ~-0.59, got ${step.pitch}`);
  assert.ok(step.stoppieBrake > 1.0, 'stoppie must apply front-brake deceleration');
  assert.equal(tricks.label(), 'STOPPIE');
  assert.ok(step.pose.stoppie > 0.9);
  assert.ok(step.hipOffsetX > 0.01 && step.hipOffsetY > 0.005, 'rider weight shifts forward and off saddle');

  const body = new THREE.Group();
  body.rotation.set(0, 0, step.pitch);
  body.position.set(step.pivotOffsetX, step.pivotOffsetY, 0);
  body.updateMatrixWorld(true);

  const frontAxle = new THREE.Vector3(BICYCLE_WHEELS.frontAxleX, BICYCLE_WHEELS.radius, 0).applyMatrix4(body.matrixWorld);
  const rearAxle = new THREE.Vector3(BICYCLE_WHEELS.rearAxleX, BICYCLE_WHEELS.radius, 0).applyMatrix4(body.matrixWorld);
  const frontBottomY = frontAxle.y - BICYCLE_WHEELS.radius;
  const rearBottomY = rearAxle.y - BICYCLE_WHEELS.radius;

  assert.ok(Math.abs(frontBottomY) < 1e-6, `front tire must stay on ground, got ${frontBottomY}`);
  assert.ok(rearBottomY > 0.03, `rear tire must lift cleanly, got ${rearBottomY}`);

  // As speed drops to near zero, rear wheel settles smoothly back to level.
  for (let i = 0; i < 60; i++) {
    step = tricks.update(1 / 60, { ...idleInput(), stoppie: true }, 0.05, false, 0, 0.5);
  }
  assert.ok(Math.abs(step.pitch) < 0.02, `stoppie should settle level at stop, got ${step.pitch}`);
});

test('standing on pedals + sprint boost raises hips, rocks bike, drains/recharges stamina, and increases speed', () => {
  const tricks = new BicycleTricks();
  const baseDyn = new CarDynamics('gigant');
  const boostDyn = new CarDynamics('gigant');

  let baseV = 0;
  let boostV = 0;
  let maxRock = 0;
  let lastStep = tricks.update(1 / 60, idleInput(), 0, false, 0, 0);

  for (let i = 0; i < 150; i++) {
    const dt = 1 / 60;
    const baseIn = { ...idleInput(), forward: true };
    const boostIn = { ...idleInput(), forward: true, shift: true };
    lastStep = tricks.update(dt, boostIn, boostV, false, 0, i * 0.25);
    maxRock = Math.max(maxRock, Math.abs(lastStep.roll));
    baseV = baseDyn.step(dt, baseV, baseIn, true, 2);
    boostV = boostDyn.step(dt, boostV, boostIn, true, 2, {
      topSpeed: lastStep.topSpeedMult,
      accel: lastStep.accelMult,
    });
  }

  assert.ok(boostV > baseV * 1.25, `boosted speed (${boostV}) should significantly exceed seated speed (${baseV})`);
  assert.ok(lastStep.hipOffsetY > 0.005 && lastStep.hipOffsetX > 0.012, 'standing shifts hips up and forward off saddle');
  assert.ok(maxRock > 0.04, `standing pedalling should produce rhythmic bike rock, got ${maxRock}`);
  assert.ok(tricks.boostEnergy < 0.5, `boost stamina should drain during sprint, got ${tricks.boostEnergy}`);
  assert.equal(tricks.label(), 'BOOST');

  // Releasing Shift recharges boost stamina.
  const drained = tricks.boostEnergy;
  for (let i = 0; i < 90; i++) {
    tricks.update(1 / 60, { ...idleInput(), forward: true }, boostV, false, 0, i * 0.2);
  }
  assert.ok(tricks.boostEnergy > drained + 0.2, 'boost stamina should recharge when not boosting');
});

test('bunny hop launches on Space press, rises airborne, lands without crash, and does not pogo while held', () => {
  const crashes: number[] = [];
  const world = makeFlatWorld(s => crashes.push(s));
  const traveller = makeTraveller('gigant');
  traveller.place(world as never, 8, 8, false, { yaw: 0 });

  // Build some forward speed first.
  for (let i = 0; i < 30; i++) {
    traveller.update(1 / 60, { ...idleInput(), forward: true }, world as never);
  }
  const groundY = traveller.object.position.y;
  const speedBeforeJump = traveller.v;

  // Press Space: should launch immediately without braking.
  traveller.update(1 / 60, { ...idleInput(), forward: true, action: true }, world as never);
  assert.ok(traveller.v >= speedBeforeJump * 0.95, 'Space on bicycle must not trigger handbrake');

  let peakY = groundY;
  // Hold Space throughout the flight and after landing: should only jump once (no pogo-sticking).
  for (let i = 0; i < 90; i++) {
    traveller.update(1 / 60, { ...idleInput(), forward: true, action: true }, world as never);
    peakY = Math.max(peakY, traveller.object.position.y);
  }

  const jumpHeight = peakY - groundY;
  assert.ok(jumpHeight > 0.06, `bunny hop should clear at least 0.06 cells, got ${jumpHeight}`);
  assert.equal(crashes.length, 0, 'normal bunny hop landing must not trigger crash/damage');
  assert.ok(Math.abs(traveller.object.position.y - groundY) < 0.015, 'should settle cleanly back on road');
  assert.equal(BUNNY_HOP_VY > 0.35, true);
});

test('cars and motorcycles are completely unaffected by bicycle trick inputs', () => {
  const world = makeFlatWorld();
  for (const model of ['civic', 'kawasaki'] as const) {
    const traveller = makeTraveller(model);
    traveller.place(world as never, 8, 8, false, { yaw: 0 });
    assert.equal(traveller.isBicycle, false);

    // Accelerate first.
    for (let i = 0; i < 30; i++) {
      traveller.update(1 / 60, { ...idleInput(), forward: true }, world as never);
    }
    const groundY = traveller.object.position.y;
    const speedBefore = traveller.v;

    // Hold Space + Q + Shift: Space must act as handbrake (slow down), not jump or wheelie!
    for (let i = 0; i < 15; i++) {
      traveller.update(1 / 60, { ...idleInput(), forward: true, action: true, wheelie: true, shift: true }, world as never);
    }
    assert.ok(traveller.v < speedBefore, `${model} should still brake on Space`);
    assert.ok(Math.abs(traveller.object.position.y - groundY) < 0.01, `${model} must not bunny-hop on Space`);
    assert.ok(Math.abs(traveller.bicycleTricks.pitch) < 1e-6, `${model} must not activate bicycle wheelie`);
  }
});

test('BICYCLE_CONTROLS documents all bicycle trick and movement bindings', () => {
  const keys = BICYCLE_CONTROLS.map(([k]) => k);
  assert.ok(keys.includes('Shift'), 'Shift stand & boost listed');
  assert.ok(keys.includes('Space'), 'Space bunny hop listed');
  assert.ok(keys.includes('Q'), 'Q wheelie listed');
  assert.ok(keys.includes('F'), 'F stoppie listed');
});

test('a motorbike leans into a turn while the view behind it stays level', () => {
  const traveller = makeTraveller('kawasaki');
  const shot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false } as any;
  const world = makeFlatWorld();
  let lean = 0;
  for (let i = 0; i < 120; i++) {
    traveller.update(1 / 60, { ...idleInput(), forward: true, left: true }, world as any);
    lean = Math.max(lean, Math.abs((traveller as any).roll));
    traveller.shot(0, shot);
    assert.ok(!shot.roll, 'the view is not tilted');
  }
  assert.ok(lean > .3, `the bike itself leans (${lean.toFixed(2)})`);
});

test('the view behind a motorbike holds through a turn, then swings round once it runs straight', () => {
  const world = makeFlatWorld() as any;
  const degrees = (r: number) => Math.abs(Math.atan2(Math.sin(r), Math.cos(r))) * 180 / Math.PI;
  const start = (model: 'kawasaki' | 'civic', v: number) => {
    const t = makeTraveller(model) as any;
    t.v = v;
    const run = (seconds: number, input: object, each?: () => void) => {
      for (let i = 0; i < seconds * 60; i++) { t.update(1 / 60, { ...idleInput(), forward: true, ...input }, world); each?.(); }
    };
    run(.5, {});
    return { t, run, view: t.camYaw as number };
  };

  const bike = start('kawasaki', 1.3), car = start('civic', 1.3);
  bike.run(.6, { left: true }); car.run(.6, { left: true });
  assert.ok(degrees(bike.t.yaw - bike.view) > 20, `the bike has turned (${degrees(bike.t.yaw - bike.view).toFixed(0)} deg)`);
  assert.ok(degrees(bike.t.camYaw - bike.view) < 2, `the view has not (${degrees(bike.t.camYaw - bike.view).toFixed(1)} deg)`);
  assert.ok(degrees(car.t.camYaw - car.view) > 5, 'a car is still followed round its turn');

  // Straight on: the view comes round behind, never jerking.
  let last = bike.t.camYaw, fastest = 0;
  bike.run(3, {}, () => { fastest = Math.max(fastest, degrees(bike.t.camYaw - last) * 60); last = bike.t.camYaw; });
  assert.ok(degrees(bike.t.yaw - bike.t.camYaw) < 3, `behind it again (${degrees(bike.t.yaw - bike.t.camYaw).toFixed(1)} deg off)`);
  assert.ok(fastest < 120, `eased round (${fastest.toFixed(0)} deg/s)`);

  // Circling for good, the view is drawn along rather than left facing the bike; at speed it lags less.
  const lag = (v: number) => {
    const b = start('kawasaki', v);
    let most = 0;
    b.run(v > 2 ? 1 : 5, { left: true, shift: v > 2 }, () => { most = Math.max(most, degrees(b.t.yaw - b.t.camYaw)); });
    return most;
  };
  const town = lag(1.3), fast = lag(4);
  assert.ok(town < 90, `town ${town.toFixed(0)} deg`);
  assert.ok(fast < 40 && fast < town, `fast ${fast.toFixed(0)} deg`);
});
