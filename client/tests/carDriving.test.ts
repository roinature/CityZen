import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');
const idle = { forward:false, back:false, left:false, right:false, action:false, shift:false, use:false, lookX:0, lookY:0 };
function simulate(seconds: number, input = idle, speed = 0, hz = 120, onRoad = true) {
  const car = new CarDynamics(); let distance = 0, yaw = 0;
  for (let i = 0; i < seconds * hz; i++) {
    speed = car.step(1/hz, speed, input, onRoad, 1);
    distance += speed/hz; yaw += car.yawRate/hz;
  }
  return { car, speed, distance, yaw };
}
test('automatic gears build speed through the rev range', () => {
  const launch = simulate(3, {...idle, forward:true});
  assert.ok(launch.speed * 36 > 35 && launch.speed * 36 < 110);
  assert.ok(launch.car.gear >= 2);
  const cruise = simulate(30, {...idle, forward:true});
  assert.ok(cruise.speed * 36 > 105 && cruise.speed * 36 <= 152);
  assert.ok(cruise.car.gear >= 4);
  assert.ok(cruise.car.rpm >= 850 && cruise.car.rpm <= 6500);
});
test('foot brake stops from 50 km/h in a few metres, holds, then reverse engages', () => {
  const result = simulate(1, {...idle, back:true}, 50/36);
  assert.equal(result.speed, 0, 'stopped and held with the key still down');
  assert.ok(result.distance * 10 > 3 && result.distance * 10 < 6, `stopping distance ${(result.distance * 10).toFixed(1)} m`);
  assert.ok(simulate(4, {...idle, back:true}, 50/36).speed < 0);
});
test('foot brake stops from 100 km/h in under 22 m', () => {
  const result = simulate(1.6, {...idle, back:true}, 100/36);
  assert.equal(result.speed, 0);
  assert.ok(result.distance * 10 < 22, `stopping distance ${(result.distance * 10).toFixed(1)} m`);
});
test('letting go of the brake at a stop and pressing again reverses at once', () => {
  const braked = simulate(1, {...idle, back:true}, 50/36);
  let speed = braked.car.step(1/120, braked.speed, idle, true, 1);
  for (let i = 0; i < 60; i++) speed = braked.car.step(1/120, speed, {...idle, back:true}, true, 1);
  assert.ok(speed < 0);
});
test('reverse gear reaches a useful speed quickly, on road or grass', () => {
  const quick = simulate(1.5, {...idle, back:true});
  assert.ok(quick.speed * 36 < -20, `20 km/h within 1.5 s (got ${(quick.speed * 36).toFixed(1)})`);
  const top = simulate(6, {...idle, back:true});
  assert.ok(top.speed * 36 <= -35 && top.speed * 36 >= -40, `about 40 km/h top (got ${(top.speed * 36).toFixed(1)})`);
  assert.ok(Math.abs(simulate(6, {...idle, back:true}, 0, 120, false).speed - top.speed) < 0.05, 'reverses on grass too');
});
test('coasting preserves momentum, handbrake slows the car', () => {
  assert.ok(simulate(1, idle, 1).speed > 0.9);
  assert.ok(simulate(1, {...idle, action:true}, 1).speed < 0.15);
});
test('grip bounds cornering acceleration and steering unwinds progressively', () => {
  const result = simulate(1, {...idle, forward:true, left:true}, 1.38);
  assert.ok(Math.abs(result.car.yawRate * result.speed) <= 1.9 + 1e-6);
  assert.ok(result.car.steer > 0);
  const before = result.car.steer;
  result.car.step(1/120, result.speed, idle, true, 1);
  assert.ok(result.car.steer > 0 && result.car.steer < before);
});
test('reverse turns in the opposite direction, and parked steering does not rotate the car', () => {
  assert.ok(simulate(1, {...idle, back:true, left:true}, -0.3).yaw < 0);
  assert.equal(simulate(1, {...idle, left:true}).yaw, 0);
});
test('grass is as fast as a street but has less cornering grip', () => {
  const road = simulate(20, {...idle, forward:true});
  const grass = simulate(20, {...idle, forward:true}, 0, 120, false);
  assert.ok(Math.abs(grass.speed - road.speed) < 0.05, `grass ${grass.speed * 36} vs road ${road.speed * 36} km/h`);
  const turning = simulate(3, {...idle, forward:true, left:true}, 1.38, 120, false);
  assert.ok(Math.abs(turning.car.yawRate * turning.speed) <= 1.2 + 1e-6);
});
test('a 90° city corner can be taken at speed; top speed needs a wide arc', () => {
  // Turning radius = speed / yaw rate once the steering has settled.
  const radius = (kmh: number) => {
    const r = simulate(1.5, {...idle, left:true}, kmh / 36);
    return r.speed / r.car.yawRate;
  };
  assert.ok(radius(70) < 3, `70 km/h corner radius ${radius(70).toFixed(2)} cells`);
  assert.ok(radius(100) < 6, `100 km/h bend radius ${radius(100).toFixed(2)} cells`);
  assert.ok(radius(200) > 10, `200 km/h needs a wide arc (${radius(200).toFixed(2)} cells)`);
});
test('damage costs power and pulls the car aside', () => {
  const healthy = simulate(10, {...idle, forward:true});
  const wrecked = new CarDynamics(); wrecked.damage = 1;
  let speed = 0, yaw = 0;
  for (let i = 0; i < 1200; i++) { speed = wrecked.step(1/120, speed, {...idle, forward:true}, true, 1); yaw += wrecked.yawRate / 120; }
  assert.ok(speed < healthy.speed * 0.6);
  assert.ok(yaw > 0.1, 'drifts left with no steering input');
});
test('handbrake produces a slide that recovers when released', () => {
  const sliding = simulate(.6, {...idle, left:true, action:true}, 2.5);
  const normal = simulate(.6, {...idle, left:true}, 2.5);
  assert.ok(sliding.car.slip < normal.car.slip);
  const before = Math.abs(sliding.car.slip);
  let speed = sliding.speed;
  for (let i = 0; i < 120; i++) speed = sliding.car.step(1/120, speed, idle, true, 1);
  assert.ok(Math.abs(sliding.car.slip) < before);
});
test('driving distance and heading stay consistent across frame rates', () => {
  const a = simulate(5, {...idle, forward:true, left:true}, 0, 60);
  const b = simulate(5, {...idle, forward:true, left:true}, 0, 120);
  assert.ok(Math.abs(a.distance-b.distance) < 0.02);
  // Within 1% of the turn (the driver always substeps at 120 Hz in play).
  assert.ok(Math.abs(a.yaw-b.yaw) < 0.01 * Math.abs(b.yaw));
});

(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width:0, height:0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
function worldFixture(wall = Infinity) {
  return { surfaceAt: (x: number) => x >= wall ? 'lot' : 'road', roadSpeedAt: () => 1,
    traffic: { getCars: () => [], setPlayer() {} } } as any;
}
test('actual traveller stops with its visible nose before a wall at low frame rates', () => {
  const car = new CarTraveller(); const world = worldFixture(2);
  for (let i=0; i<60; i++) car.update(1/15, {...idle, forward:true}, world);
  assert.ok(car.x > 1.7 && car.x < 1.8);
  assert.equal(car.v, 0);
  car.dispose();
});
test('a car crosses the curb but stops at a building', () => {
  const car = new CarTraveller(false);
  const world = worldFixture();
  world.surfaceAt = (x: number) => x < 1 ? 'road' : 'lot';
  world.groundY = (x: number) => x < 1 ? .02 : .035;
  world.obstacles = { hits: (x: number) => x >= 2, walkableTopAt: () => -Infinity };
  for (let i = 0; i < 120; i++) car.update(1/15, {...idle, forward:true}, world);
  assert.ok(car.x > 1.5 && car.x < 1.9);
  assert.ok(car.object.position.y > .03);
  car.dispose();
});
test('a car climbs a building plinth step by step and drives along its top', async () => {
  const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
  const car = new CarTraveller(false);
  const world = worldFixture();
  world.groundY = () => .02;
  // A plinth on sloping ground: a low lip, then a top too high to reach from the road in one go.
  world.obstacles = new ObstacleMap(64, [
    { x0: 1, z0: 4, x1: 2, z1: 6, top: .07, walkable: true },
    { x0: 2, z0: 4, x1: 6, z1: 6, top: .14, walkable: true },
    { x0: 5, z0: 4, x1: 6, z1: 6, top: .5 },
  ]);
  car.z = 5;
  for (let i = 0; i < 150; i++) car.update(1/15, {...idle, forward:true}, world);
  assert.ok(car.x > 3 && car.x < 5, `stopped at ${car.x}`);
  assert.ok(car.object.position.y > .14, `ride ${car.object.position.y} at ${car.x}`);
  car.dispose();
});
test('a car put down over a plinth too tall to climb stands on it and can back out of a wall it touches', async () => {
  const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
  const car = new CarTraveller(false);
  const world = worldFixture();
  world.groundY = () => .02;
  world.obstacles = new ObstacleMap(64, [
    { x0: 2, z0: 4, x1: 8, z1: 6, top: .3, walkable: true },
    // A building on the plinth, just touching the car's nose.
    { x0: 5.2, z0: 4, x1: 6, z1: 6, top: .5, base: .3 },
  ]);
  car.x = 5.2 - car['halfLength'] + .01; car.z = 5;
  // As when boarded or restored there.
  car['settle'](world, 0, true);
  for (let i = 0; i < 30; i++) car.update(1/30, idle, world);
  assert.ok(car.object.position.y > .3, `rides at ${car.object.position.y}`);
  const x = car.x;
  for (let i = 0; i < 30; i++) car.update(1/30, {...idle, back: true}, world);
  assert.ok(car.x < x - .05, 'reverses away from the wall');
  car.dispose();
});
test('a car driven off a plinth flies on at speed, or tips off and drops when slow', async () => {
  const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
  const drive = (speed: number) => {
    const car = new CarTraveller(false);
    const world = worldFixture();
    world.groundY = () => .02;
    world.obstacles = new ObstacleMap(64, [{ x0: 1, z0: 4, x1: 5, z1: 6, top: .3, walkable: true }]);
    car.x = 4; car.z = 5;
    car['settle'](world, 0, true);
    car.v = speed;
    car['dynamics'].synchronize(speed);
    let flew = false, landedAt = NaN, lowest = Infinity;
    for (let i = 0; i < 240 && Number.isNaN(landedAt); i++) {
      car.update(1/60, { ...idle, forward: true }, world);
      if (car['airborne']) { flew = true; lowest = Math.min(lowest, car['surfacePitch']); }
      else if (flew) landedAt = car.x;
    }
    car.dispose();
    return { flew, landedAt, lowest };
  };
  const fast = drive(1.6), slow = drive(.15);
  assert.ok(fast.flew && slow.flew);
  assert.ok(fast.landedAt > 5.6, `fast landed at ${fast.landedAt}`);
  assert.ok(slow.landedAt < fast.landedAt - .3, `slow landed at ${slow.landedAt}`);
  assert.ok(slow.lowest < fast.lowest, 'a slow car tips its nose further down as it drops');
});
test('actual traveller gives matching speed units while steering', () => {
  const car = new CarTraveller(); const world = worldFixture();
  car.update(0.1, {...idle, forward:true, left:true}, world);
  car.v = 50/36; assert.deepEqual(car.gauge(), ['50', 'km/h']);
  car.dispose();
});
test('actual traveller substeps produce the same route at 15 and 60 fps', () => {
  const a = new CarTraveller(), b = new CarTraveller(); const world = worldFixture();
  for (let i=0; i<75; i++) a.update(1/15, {...idle, forward:true, left:true}, world);
  for (let i=0; i<300; i++) b.update(1/60, {...idle, forward:true, left:true}, world);
  assert.ok(Math.hypot(a.x-b.x, a.z-b.z) < 1e-8);
  assert.ok(Math.abs(a.yaw-b.yaw) < 1e-8);
  a.dispose(); b.dispose();
});
