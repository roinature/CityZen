import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  }
  return nextResolve(specifier, context);
} });

const { CarDynamics, CAR_WHEELBASE, MOTORCYCLE_WHEELBASE } = await import('../src/world/explore/CarDynamics.ts');
const {
  MotorcycleHandling,
  MOTORCYCLE_WHEELS,
  MOTORCYCLE_MAX_LEAN,
  MOTORCYCLE_TUCK_TOP_SPEED_MULT,
} = await import('../src/world/explore/MotorcycleHandling.ts');
const { BicycleTricks, BUNNY_HOP_VY } = await import('../src/world/explore/BicycleTricks.ts');

const idle = {
  forward: false, back: false, left: false, right: false,
  action: false, shift: false, use: false, lookX: 0, lookY: 0,
  wheelie: false, stoppie: false,
};

test('Kawasaki uses a shorter wheelbase and turns tighter at low city speed than a sedan', () => {
  assert.ok(MOTORCYCLE_WHEELBASE < CAR_WHEELBASE * 0.65);
  const runTurn = (model: 'kawasaki' | 'civic') => {
    const dyn = new CarDynamics(model);
    let speed = 25 / 36;
    for (let i = 0; i < 180; i++) {
      speed = dyn.step(1 / 120, speed, { ...idle, left: true }, true, 1);
    }
    return speed / dyn.yawRate;
  };
  const bikeRadius = runTurn('kawasaki');
  const sedanRadius = runTurn('civic');
  assert.ok(bikeRadius > 0 && bikeRadius < sedanRadius * 0.68,
    `kawasaki radius ${bikeRadius.toFixed(3)} should be much tighter than civic ${sedanRadius.toFixed(3)}`);
});

test('Kawasaki lean scales smoothly with cornering load up to ~48 deg and drives rider hang-off', () => {
  const dyn = new CarDynamics('kawasaki');
  const moto = new MotorcycleHandling();
  let speed = 150 / 36;
  let lastStep = moto.update(1 / 120, idle, speed, 0, 0, 4, false);
  for (let i = 0; i < 240; i++) {
    const prev = speed;
    speed = dyn.step(1 / 120, speed, { ...idle, forward: true, left: true }, true, 2);
    lastStep = moto.update(1 / 120, { ...idle, forward: true, left: true }, speed, dyn.yawRate, (speed - prev) * 120, dyn.gear, false, dyn.lean, dyn.engineBraking, dyn.shiftPulse);
  }
  assert.ok(moto.lean < -0.60 && moto.lean >= -MOTORCYCLE_MAX_LEAN - 1e-6,
    `left corner lean ${(moto.lean * 180 / Math.PI).toFixed(1)} deg`);
  assert.ok((lastStep.pose.lean ?? 0) < -0.7, 'rider hangs off to the inside (left)');
  assert.ok(lastStep.hipOffsetZ < -0.008, 'rider hips shift toward inside of left turn');
  assert.ok(moto.label()?.includes('LEAN'), `HUD label shows lean angle (got ${moto.label()})`);

  // Flick right: transitions cleanly to positive lean
  for (let i = 0; i < 180; i++) {
    const prev = speed;
    speed = dyn.step(1 / 120, speed, { ...idle, forward: true, right: true }, true, 2);
    lastStep = moto.update(1 / 120, { ...idle, forward: true, right: true }, speed, dyn.yawRate, (speed - prev) * 120, dyn.gear, false, dyn.lean, dyn.engineBraking, dyn.shiftPulse);
  }
  assert.ok(moto.lean > 0.55 && moto.lean <= MOTORCYCLE_MAX_LEAN + 1e-6,
    `right corner lean ${(moto.lean * 180 / Math.PI).toFixed(1)} deg`);
  assert.ok((lastStep.pose.lean ?? 0) > 0.65, 'rider hangs off to the right');
});

test('Aero tuck (Shift) boosts Kawasaki acceleration and top speed and crouches rider', () => {
  const runStraight = (shift: boolean) => {
    const dyn = new CarDynamics('kawasaki');
    const moto = new MotorcycleHandling();
    let speed = 0;
    let step = moto.update(1 / 120, idle, 0, 0, 0, 1, false);
    for (let i = 0; i < 120 * 12; i++) {
      const inp = { ...idle, forward: true, shift };
      const prev = speed;
      speed = dyn.step(1 / 120, speed, inp, true, 2, { topSpeed: step.topSpeedMult, accel: step.accelMult });
      step = moto.update(1 / 120, inp, speed, dyn.yawRate, (speed - prev) * 120, dyn.gear, false);
    }
    return { speed, step, moto };
  };
  const normal = runStraight(false);
  const tucked = runStraight(true);
  assert.ok(tucked.speed > normal.speed * 1.06,
    `tucked ${(tucked.speed * 36).toFixed(1)} km/h should beat normal ${(normal.speed * 36).toFixed(1)} km/h`);
  assert.ok((tucked.step.pose.tuck ?? 0) > 0.95, 'rider is fully tucked');
  assert.ok(tucked.step.topSpeedMult > MOTORCYCLE_TUCK_TOP_SPEED_MULT - 0.01);
  assert.equal(tucked.moto.label(), 'TUCK');
});

test('Power wheelie (Q) pivots around the rear axle with exact ground contact and dips in deep lean', () => {
  const moto = new MotorcycleHandling();
  let step = moto.update(1 / 60, idle, 1.5, 0, 0, 2, false);
  for (let i = 0; i < 90; i++) {
    step = moto.update(1 / 60, { ...idle, forward: true, wheelie: true }, 1.5, 0, 0.2, 2, false);
  }
  assert.ok(step.pitch > 0.52, `wheelie pitch ${(step.pitch * 180 / Math.PI).toFixed(1)} deg`);
  assert.equal(moto.label(), 'WHEELIE');
  assert.ok(step.pose.wheelie > 0.9);

  // Exact rear-axle ground contact check
  const c = Math.cos(step.pitch);
  const s = Math.sin(step.pitch);
  const rx = MOTORCYCLE_WHEELS.rearAxleX;
  const ry = MOTORCYCLE_WHEELS.rearAxleY;
  const worldRearX = rx * c - ry * s + step.pivotOffsetX;
  const worldRearY = rx * s + ry * c + step.pivotOffsetY;
  assert.ok(Math.abs(worldRearX - rx) < 1e-9, 'rear axle X stays planted');
  assert.ok(Math.abs(worldRearY - ry) < 1e-9, 'rear axle Y stays planted');

  // Deep corner lean automatically dips the wheelie down
  for (let i = 0; i < 120; i++) {
    step = moto.update(1 / 60, { ...idle, forward: true, wheelie: true, left: true }, 3.0, 0.72, 0, 3, false);
  }
  assert.ok(Math.abs(moto.lean) > 0.55, 'bike is leaned deeply');
  assert.ok(step.pitch < 0.12, `wheelie dipped smoothly during deep lean (got ${step.pitch.toFixed(3)} rad)`);

  // Subtle automatic launch lift on hard 1st-gear acceleration without holding Q
  const launcher = new MotorcycleHandling();
  let launchStep = launcher.update(1 / 60, idle, 0.3, 0, 0, 1, false);
  for (let i = 0; i < 40; i++) {
    launchStep = launcher.update(1 / 60, { ...idle, forward: true }, 0.6, 0, 1.4, 1, false);
  }
  assert.ok(launchStep.pitch > 0.06 && launchStep.pitch < 0.20,
    `subtle automatic launch lift ${(launchStep.pitch * 180 / Math.PI).toFixed(1)} deg`);
});

test('Stoppie (F) pivots around the front axle with exact ground contact and settles at low speed', () => {
  const moto = new MotorcycleHandling();
  let step = moto.update(1 / 60, idle, 2.0, 0, 0, 3, false);
  for (let i = 0; i < 50; i++) {
    step = moto.update(1 / 60, { ...idle, stoppie: true }, 1.6, 0, -1.5, 2, false);
  }
  assert.ok(step.pitch < -0.35, `stoppie pitch ${(step.pitch * 180 / Math.PI).toFixed(1)} deg`);
  assert.ok(step.stoppieBrake > 1.5, 'applies strong front-brake bite');
  assert.equal(moto.label(), 'STOPPIE');

  // Exact front-axle ground contact check
  const c = Math.cos(step.pitch);
  const s = Math.sin(step.pitch);
  const fx = MOTORCYCLE_WHEELS.frontAxleX;
  const fy = MOTORCYCLE_WHEELS.frontAxleY;
  const worldFrontX = fx * c - fy * s + step.pivotOffsetX;
  const worldFrontY = fx * s + fy * c + step.pivotOffsetY;
  assert.ok(Math.abs(worldFrontX - fx) < 1e-9, 'front axle X stays planted');
  assert.ok(Math.abs(worldFrontY - fy) < 1e-9, 'front axle Y stays planted');

  // Settles back down as speed approaches zero
  let speed = 1.6;
  for (let i = 0; i < 120; i++) {
    speed = Math.max(0, speed - 2.2 / 60);
    step = moto.update(1 / 60, { ...idle, stoppie: true }, speed, 0, -1.0, 1, false);
  }
  assert.ok(Math.abs(step.pitch) < 0.08, `stoppie settled smoothly at zero speed (got ${step.pitch.toFixed(3)})`);
});

test('Car handbrake drift carries momentum, responds to counter-steer, and RWD sports cars have throttle oversteer', () => {
  // 1. Handbrake drift carries more speed than straight-line handbrake
  const driftCar = new CarDynamics('cheetah');
  const brakeCar = new CarDynamics('cheetah');
  let vDrift = 2.6, vBrake = 2.6;
  for (let i = 0; i < 60; i++) {
    vDrift = driftCar.step(1 / 120, vDrift, { ...idle, left: true, action: true }, true, 1);
    vBrake = brakeCar.step(1 / 120, vBrake, { ...idle, action: true }, true, 1);
  }
  assert.ok(driftCar.slip < -0.14, `drift kicked rear out (slip ${driftCar.slip.toFixed(3)})`);
  assert.ok(vDrift > vBrake + 0.15, `corner drift kept momentum (${vDrift.toFixed(2)} vs straight brake ${vBrake.toFixed(2)})`);

  // 2. Counter-steering stabilizes and recovers the slide cleanly
  const slipBefore = Math.abs(driftCar.slip);
  for (let i = 0; i < 90; i++) {
    vDrift = driftCar.step(1 / 120, vDrift, { ...idle, right: true, forward: true }, true, 1);
  }
  assert.ok(Math.abs(driftCar.slip) < slipBefore * 0.45,
    `counter-steer recovered slip cleanly (${Math.abs(driftCar.slip).toFixed(3)} vs ${slipBefore.toFixed(3)})`);

  // 3. RWD sports cars (cheetah, kansai) show lively throttle-on oversteer vs civic
  const cornerThrottle = (model: 'cheetah' | 'kansai' | 'civic') => {
    const c = new CarDynamics(model);
    let v = 2.2;
    for (let i = 0; i < 90; i++) {
      v = c.step(1 / 120, v, { ...idle, forward: true, left: true }, true, 1);
    }
    return Math.abs(c.slip);
  };
  assert.ok(cornerThrottle('cheetah') > cornerThrottle('civic'), 'cheetah has livelier throttle-on oversteer than civic');
  assert.ok(cornerThrottle('kansai') > cornerThrottle('civic'), 'kansai has livelier throttle-on oversteer than civic');
});

test('Bicycle tricks (gigant) remain completely unaffected', () => {
  const tricks = new BicycleTricks();
  const hop = tricks.update(1 / 60, { ...idle, action: true }, 0.8, false, 0, 0, true);
  assert.equal(hop.jumpVy, BUNNY_HOP_VY);
  tricks.reset();
  let step = tricks.update(1 / 60, { ...idle, forward: true, wheelie: true }, 0.7, false, 0, 0, true);
  for (let i = 0; i < 60; i++) {
    step = tricks.update(1 / 60, { ...idle, forward: true, wheelie: true }, 0.7, false, 0, i * 0.2, true);
  }
  assert.ok(step.pitch > 0.5);
  assert.equal(tricks.label(), 'WHEELIE');
});

test('Lean-driven turning couples yaw to lean angle, self-rights on release, and stands up briskly on throttle', () => {
  const dyn = new CarDynamics('kawasaki');
  let speed = 120 / 36;
  // Tip into a left turn
  for (let i = 0; i < 60; i++) {
    speed = dyn.step(1 / 120, speed, { ...idle, forward: true, left: true }, true, 2);
  }
  assert.ok(dyn.lean < -0.55, `lean tipped in cleanly (${(dyn.lean * 180 / Math.PI).toFixed(1)} deg)`);
  assert.ok(dyn.yawRate > 0.35, `lean physically drove yaw rate (${dyn.yawRate.toFixed(3)} rad/s)`);

  // Compare self-righting coasting vs rolling on throttle out of the apex
  const coast = new CarDynamics('kawasaki');
  const power = new CarDynamics('kawasaki');
  let vCoast = 120 / 36, vPower = 120 / 36;
  for (let i = 0; i < 90; i++) {
    vCoast = coast.step(1 / 120, vCoast, { ...idle, forward: true, left: true }, true, 2);
    vPower = power.step(1 / 120, vPower, { ...idle, forward: true, left: true }, true, 2);
  }
  for (let i = 0; i < 36; i++) {
    vCoast = coast.step(1 / 120, vCoast, idle, true, 2);
    vPower = power.step(1 / 120, vPower, { ...idle, forward: true }, true, 2);
  }
  assert.ok(Math.abs(coast.lean) < 0.25, `coasting self-rights naturally (${(coast.lean * 180 / Math.PI).toFixed(1)} deg)`);
  assert.ok(Math.abs(power.lean) < Math.abs(coast.lean),
    `rolling on throttle stands the bike up faster (${Math.abs(power.lean).toFixed(3)} vs ${Math.abs(coast.lean).toFixed(3)})`);
});

test('Sportbike engine braking slows noticeably faster off-throttle than a coasting car', () => {
  const bike = new CarDynamics('kawasaki');
  const car = new CarDynamics('civic');
  let vBike = 100 / 36, vCar = 100 / 36;
  bike.synchronize(vBike);
  car.synchronize(vCar);
  let sawEngineBrake = false;
  for (let i = 0; i < 180; i++) {
    vBike = bike.step(1 / 120, vBike, idle, true, 2);
    vCar = car.step(1 / 120, vCar, idle, true, 2);
    if (bike.engineBraking > 0.1) sawEngineBrake = true;
  }
  assert.ok(sawEngineBrake, 'engine braking signal active when coasting off-throttle');
  assert.ok(vBike < vCar - 0.18,
    `motorcycle engine braking (${(vBike * 36).toFixed(1)} km/h) scrubs more speed than coasting car (${(vCar * 36).toFixed(1)} km/h)`);
});

test('Friction-circle trail braking reduces peak decel while leaned, applies mild stand-up, and upright braking dives forks', () => {
  // Upright braking from 100 km/h
  const upright = new CarDynamics('kawasaki');
  const moto = new MotorcycleHandling();
  let vUp = 100 / 36;
  let minDivePitch = 0;
  for (let i = 0; i < 60; i++) {
    const prev = vUp;
    vUp = upright.step(1 / 120, vUp, { ...idle, back: true }, true, 2);
    const step = moto.update(1 / 120, { ...idle, back: true }, vUp, upright.yawRate, (vUp - prev) * 120, upright.gear, false, upright.lean);
    minDivePitch = Math.min(minDivePitch, step.pitch);
  }
  assert.ok(minDivePitch < -0.05, `upright hard braking dives front forks (${(minDivePitch * 180 / Math.PI).toFixed(1)} deg)`);

  // Leaned braking from 100 km/h (pre-leaned into a left turn)
  const leaned = new CarDynamics('kawasaki');
  let vLean = 100 / 36;
  for (let i = 0; i < 90; i++) vLean = leaned.step(1 / 120, vLean, { ...idle, forward: true, left: true }, true, 2);
  const leanBeforeBrake = Math.abs(leaned.lean);
  const startVLean = vLean;
  for (let i = 0; i < 60; i++) vLean = leaned.step(1 / 120, vLean, { ...idle, back: true, left: true }, true, 2);

  const uprightDrop = (100 / 36) - vUp;
  const leanedDrop = startVLean - vLean;
  assert.ok(uprightDrop > leanedDrop * 1.15,
    `upright braking (${(uprightDrop * 36).toFixed(1)} km/h drop) stronger than deeply leaned trail braking (${(leanedDrop * 36).toFixed(1)} km/h drop)`);
  assert.ok(Math.abs(leaned.lean) < leanBeforeBrake,
    `hard braking mid-corner gently stands the bike up (${(Math.abs(leaned.lean) * 180 / Math.PI).toFixed(1)} vs ${(leanBeforeBrake * 180 / Math.PI).toFixed(1)} deg)`);
});

test('Asphalt vs off-road surface contrast limits lean angle and cornering grip on grass', () => {
  const runCorner = (onRoad: boolean) => {
    const dyn = new CarDynamics('kawasaki');
    let speed = 110 / 36;
    for (let i = 0; i < 150; i++) {
      speed = dyn.step(1 / 120, speed, { ...idle, forward: true, left: true }, onRoad, 2);
    }
    return { maxLean: Math.abs(dyn.lean), latAccel: Math.abs(dyn.yawRate * speed) };
  };
  const road = runCorner(true);
  const grass = runCorner(false);
  assert.ok(road.maxLean > 0.70, `asphalt allows deep lean (${(road.maxLean * 180 / Math.PI).toFixed(1)} deg)`);
  assert.ok(grass.maxLean < 0.48, `off-road caps lean much lower (${(grass.maxLean * 180 / Math.PI).toFixed(1)} deg)`);
  assert.ok(road.latAccel > grass.latAccel * 1.5,
    `asphalt cornering grip (${road.latAccel.toFixed(2)}) far sharper than off-road (${grass.latAccel.toFixed(2)})`);
});

test('Sportbike 6-speed inline-4 powerband revs high and fires quickshifter pulse on upshifts', () => {
  const dyn = new CarDynamics('kawasaki');
  let speed = 0;
  let peakRpm = 0;
  let sawShiftPulse = false;
  for (let i = 0; i < 120 * 6; i++) {
    speed = dyn.step(1 / 120, speed, { ...idle, forward: true }, true, 2);
    peakRpm = Math.max(peakRpm, dyn.rpm);
    if (dyn.shiftPulse > 0.5) sawShiftPulse = true;
  }
  assert.ok(peakRpm > 10500, `inline-4 revs past 10.5k rpm (peak ${peakRpm})`);
  assert.ok(dyn.gear >= 3, `shifted through gears (gear ${dyn.gear})`);
  assert.ok(sawShiftPulse, 'quickshifter pulse fired on upshift');
});

test('every motorbike takes a street corner tighter and quicker than a car, on or off the throttle', () => {
  const corner = (model: 'kawasaki' | 'ridgeback' | 'longhaul' | 'civic', kmh: number, forward: boolean) => {
    const dyn = new CarDynamics(model);
    let speed = kmh / 36, yaw = 0, width = 0, time = 0;
    while (yaw < Math.PI / 2 && time < 12) {
      speed = dyn.step(1 / 120, speed, { ...idle, forward, left: true }, true, 1);
      yaw += dyn.yawRate / 120; width += Math.sin(yaw) * speed / 120; time += 1 / 120;
    }
    return { width, time };
  };
  for (const kmh of [30, 50, 80]) for (const forward of [true, false]) {
    const car = corner('civic', kmh, forward);
    for (const model of ['kawasaki', 'ridgeback', 'longhaul'] as const) {
      const bike = corner(model, kmh, forward);
      const what = `${model} at ${kmh} km/h${forward ? ' on the throttle' : ''}`;
      assert.ok(bike.width < car.width, `${what}: ${bike.width.toFixed(2)} cells wide, car ${car.width.toFixed(2)}`);
      assert.ok(bike.time < car.time, `${what}: ${bike.time.toFixed(2)} s, car ${car.time.toFixed(2)}`);
    }
  }
});

test('the Ridgeback works up through its gears within its own rev range', () => {
  const dyn = new CarDynamics('ridgeback');
  let speed = 0, gear = 1;
  for (let i = 0; i < 120 * 15; i++) {
    speed = dyn.step(1 / 120, speed, { ...idle, forward: true }, true, 2);
    gear = Math.max(gear, dyn.gear);
    assert.ok(dyn.rpm <= 5800, `rpm ${dyn.rpm}`);
  }
  assert.ok(gear >= 5, `reached gear ${gear}`);
});
