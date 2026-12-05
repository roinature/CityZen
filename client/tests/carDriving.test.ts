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
test('foot brake stops from 50 km/h before reverse engages', () => {
  const result = simulate(1, {...idle, back:true}, 50/36);
  assert.ok(result.speed > 0 && result.speed < 0.2);
  assert.ok(result.distance * 10 > 5 && result.distance * 10 < 11);
  assert.ok(simulate(4, {...idle, back:true}, 50/36).speed < 0);
});
test('coasting preserves momentum, handbrake slows the car', () => {
  assert.ok(simulate(1, idle, 1).speed > 0.9);
  assert.ok(simulate(1, {...idle, action:true}, 1).speed < 0.15);
});
test('grip bounds cornering acceleration and steering unwinds progressively', () => {
  const result = simulate(1, {...idle, forward:true, left:true}, 1.38);
  assert.ok(Math.abs(result.car.yawRate * result.speed) <= 0.79);
  assert.ok(result.car.steer > 0);
  const before = result.car.steer;
  result.car.step(1/120, result.speed, idle, true, 1);
  assert.ok(result.car.steer > 0 && result.car.steer < before);
});
test('reverse turns in the opposite direction, and parked steering does not rotate the car', () => {
  assert.ok(simulate(1, {...idle, back:true, left:true}, -0.3).yaw < 0);
  assert.equal(simulate(1, {...idle, left:true}).yaw, 0);
});
test('grass slows the car and has less cornering grip', () => {
  const result = simulate(3, {...idle, forward:true, left:true}, 1.38, 120, false);
  assert.ok(result.speed <= 0.45);
  assert.ok(Math.abs(result.car.yawRate * result.speed) <= 0.31);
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
  assert.ok(Math.abs(a.yaw-b.yaw) < 0.02);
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
  world.obstacles = { hits: (x: number) => x >= 2 };
  for (let i = 0; i < 120; i++) car.update(1/15, {...idle, forward:true}, world);
  assert.ok(car.x > 1.5 && car.x < 1.9);
  assert.ok(car.object.position.y > .03);
  car.dispose();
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
