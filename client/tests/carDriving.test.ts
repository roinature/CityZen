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
test('a tapped steering key corrects gently; a held one winds on to full lock', () => {
  const car = new CarDynamics();
  for (let i = 0; i < 6; i++) car.step(1/120, 1.5, {...idle, left:true}, true, 1);
  const tap = car.steer;
  const held = simulate(1, {...idle, left:true}, 1.5).car.steer;
  assert.ok(tap > 0 && tap < held * 0.4, `tap ${tap.toFixed(3)} vs held ${held.toFixed(3)}`);
});
test('holding a turn on the throttle eases down to corner speed; a quick lane change does not', () => {
  assert.ok(simulate(2.5, {...idle, forward:true, left:true}, 2.5).speed < 1.2);
  const car = new CarDynamics(); let speed = 2.5;
  for (let i = 0; i < 12; i++) speed = car.step(1/120, speed, {...idle, forward:true, left:true}, true, 1);
  assert.ok(speed > 2.45, `lane change kept ${(speed * 36).toFixed(0)} km/h`);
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
test('a car meeting a wall at a shallow angle slides along it and lines up with it', () => {
  const car = new CarTraveller(false); const world = worldFixture();
  world.obstacles = { hits: (_x: number, z: number) => z <= -0.4, walkableTopAt: () => -Infinity };
  car.yaw = 0.35;
  for (let i = 0; i < 180; i++) car.update(1/60, {...idle, forward:true}, world);
  assert.ok(car.v > 0.5, `kept going at ${(car.v * 36).toFixed(0)} km/h`);
  assert.ok(car.x > 1.5 && car.z > -0.4, `slid along to ${car.x.toFixed(2)}, ${car.z.toFixed(2)}`);
  assert.ok(Math.abs(car.yaw) < 0.08, `lined up with the wall (${car.yaw.toFixed(3)})`);
  car.dispose();
});
test('a car stopped nose to a wall can steer away from it', () => {
  const car = new CarTraveller(false); const world = worldFixture();
  world.obstacles = { hits: (x: number) => x >= 0.4, walkableTopAt: () => -Infinity };
  for (let i = 0; i < 120; i++) car.update(1/60, {...idle, forward:true}, world);
  assert.equal(car.v, 0);
  for (let i = 0; i < 180; i++) car.update(1/60, {...idle, forward:true, left:true}, world);
  assert.ok(car.yaw > 1, `turned to ${car.yaw.toFixed(2)} rad`);
  assert.ok(car.z < -0.2 && car.x < 0.4, `and drove off along it to ${car.x.toFixed(2)}, ${car.z.toFixed(2)}`);
  car.dispose();
});
function waterFixture(shoreAt: number, farShoreAt = Infinity) {
  const world = worldFixture();
  const wet = (x: number) => x >= shoreAt && x < farShoreAt;
  world.surfaceAt = (x: number) => wet(x) ? 'water' : 'road';
  world.shoreDistance = (x: number, _z: number, reach = 2) => wet(x) ? Math.min(reach, x - shoreAt, farShoreAt - x) : 0;
  return world;
}
test('a car fords a puddle, slowed by the water, and carries on', () => {
  const car = new CarTraveller(false); const world = waterFixture(1, 2);
  car.v = 1;
  let slowest = Infinity;
  for (let i = 0; i < 240 && car.x < 3; i++) {
    car.update(1/60, {...idle, forward:true}, world);
    if (car.x > 1.3 && car.x < 1.7) slowest = Math.min(slowest, car.v);
  }
  assert.ok(car.x > 2.5, `crossed to ${car.x.toFixed(2)}`);
  assert.ok(slowest < 1, `held back in the water (${(slowest * 36).toFixed(0)} km/h)`);
  assert.equal(car.handoff, null);
  car.dispose();
});
test('a car driven into the sea lets its driver out to swim, then goes under', () => {
  const car = new CarTraveller(false); const world = waterFixture(1);
  let steps = 0;
  while (!car.handoff && steps++ < 600) car.update(1/60, {...idle, forward:true}, world);
  assert.ok(car.handoff, 'handed off');
  assert.equal(car.handoff!.kind, 'swim');
  assert.equal(car.handoff!.fallback, 'walk');
  assert.ok(car.handoff!.x >= 1, `swims off from beside the car at ${car.handoff!.x.toFixed(2)}`);
  assert.ok(car.x < 2, `went in near the shore (${car.x.toFixed(2)})`);
  const wreck = car.abandon();
  assert.ok(wreck, 'leaves a wreck');
  let done = false;
  for (let i = 0; i < 600 && !done; i++) done = wreck!.update(1/60);
  assert.ok(done, 'the wreck finishes going down');
  assert.ok(car.object.position.y < 0, 'the car went under');
  wreck!.dispose();
});
function swimFixture(bank: 'road' | 'steep' = 'road') {
  const world = waterFixture(1);
  world.isWater = (x: number) => x >= 1;
  world.surfaceAt = (x: number) => x >= 1 ? 'water' : bank;
  world.groundY = () => .02;
  world.size = 32;
  return world;
}
test('a swimmer swims to the bank and climbs out on foot', async () => {
  const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
  const swimmer = new SwimTraveller(); const world = swimFixture();
  assert.ok(swimmer.place(world, 1.6, 0.5, true, { yaw: Math.PI }));
  let steps = 0;
  while (!swimmer.handoff && steps++ < 1200) swimmer.update(1/60, {...idle, forward:true}, world);
  assert.ok(swimmer.handoff, `reached the bank (at ${swimmer.x.toFixed(2)})`);
  assert.equal(swimmer.handoff!.kind, 'walk');
  assert.ok(swimmer.handoff!.x < 1, `stepped out onto land at ${swimmer.handoff!.x.toFixed(2)}`);
  assert.ok(swimmer.v > 0.05 && swimmer.v <= 0.081, `swims slower than walking (${swimmer.gauge().join(' ')})`);
  swimmer.dispose();
});
test('a swimmer cannot climb a steep bank, and never leaves the water', async () => {
  const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
  const swimmer = new SwimTraveller(); const world = swimFixture('steep');
  assert.ok(swimmer.place(world, 1.6, 0.5, true, { yaw: Math.PI }));
  for (let i = 0; i < 1200; i++) swimmer.update(1/60, {...idle, forward:true, shift:true}, world);
  assert.equal(swimmer.handoff, null);
  assert.ok(swimmer.x >= 1, `kept in the water at ${swimmer.x.toFixed(3)}`);
  swimmer.dispose();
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
/** Drives at `speed` (cells/s) up a ramp of `grade` (rise per cell) from x = 2 to its lip at x = 4, with a drop behind it. */
function jump(speed: number, grade: number, hz = 60, landing = (_x: number) => .02) {
  const car = new CarTraveller(false);
  const world = worldFixture();
  world.groundY = (x: number) => x < 2 ? .02 : x < 4 ? .02 + (x - 2) * grade : landing(x);
  let crash = 0;
  world.onCrash = (strength: number) => { crash = strength; };
  car.x = 1; car.z = 5;
  car['settle'](world, 0, true);
  car.v = speed;
  car['dynamics'].synchronize(speed);
  let launch = { x: 0, y: 0, v: 0, climb: 0 }, flew = false, landedAt = NaN, peak = 0;
  for (let i = 0; i < 20 * hz && Number.isNaN(landedAt); i++) {
    if (!car['airborne'] && !flew) launch = { x: car.x, y: car['rideY'], v: car.v, climb: car['climb'] };
    car.update(1 / hz, idle, world);
    if (car['airborne']) { flew = true; peak = Math.max(peak, car['rideY']); }
    else if (flew) landedAt = car.x;
  }
  const landedSpeed = car.v;
  car.dispose();
  return { launch, flew, landedAt, peak, landedSpeed, crash };
}
/** Where a projectile launched like that comes down on ground at y = .03 (the car rides .01 above the road). */
function projectile(launch: { x: number; y: number; v: number; climb: number }, g = .981) {
  const vx = launch.v * Math.cos(launch.climb), vy = launch.v * Math.sin(launch.climb), h = launch.y - .03;
  return { x: launch.x + vx * (vy + Math.sqrt(vy * vy + 2 * g * h)) / g, peak: launch.y + vy * vy / (2 * g) };
}
test('a jump off a ramp is a projectile: its length and height follow from the speed and the ramp angle', () => {
  for (const grade of [.15, .3, .45]) {
    for (const kmh of [40, 80, 140]) {
      const run = jump(kmh / 36, grade);
      assert.ok(run.flew, `${kmh} km/h up ${grade} takes off`);
      assert.ok(Math.abs(run.launch.climb - Math.atan(grade)) < .01, `leaves at the ramp's angle (${run.launch.climb} on ${grade})`);
      assert.ok(Math.abs(run.launch.x - 4) < kmh / 36 / 60 + 1e-6, `leaves at the lip (${run.launch.x})`);
      const expected = projectile(run.launch);
      // Within a frame's travel of the exact answer.
      assert.ok(Math.abs(run.landedAt - expected.x) < 2 * kmh / 36 / 60 + .01, `${kmh} km/h up ${grade}: landed at ${run.landedAt}, expected ${expected.x}`);
      assert.ok(Math.abs(run.peak - expected.peak) < .01, `${kmh} km/h up ${grade}: peaked at ${run.peak}, expected ${expected.peak}`);
    }
  }
  // Faster is further, and so is steeper (below 45°).
  assert.ok(jump(80 / 36, .3).landedAt > jump(40 / 36, .3).landedAt + 2);
  assert.ok(jump(80 / 36, .45).landedAt > jump(80 / 36, .15).landedAt + 1);
});
test('a jump is the same length at 30, 60 and 144 frames a second', () => {
  const at = [30, 60, 144].map(hz => jump(80 / 36, .3, hz).landedAt);
  assert.ok(Math.max(...at) - Math.min(...at) < .16, `landed at ${at}`);
});
test('landing flat costs the fall and thuds; landing on a matching down-slope keeps the speed', () => {
  const flat = jump(80 / 36, .3);
  assert.ok(flat.landedSpeed < flat.launch.v * Math.cos(flat.launch.climb) + 1e-6, `flat ${flat.landedSpeed} from ${flat.launch.v}`);
  assert.ok(flat.landedSpeed > flat.launch.v * .9);
  assert.ok(flat.crash > 0, 'a hard landing is heard');
  // A long down-ramp behind the lip, steep as the fall.
  const down = jump(80 / 36, .3, 60, x => Math.max(.02, .62 - (x - 4) * .3));
  assert.ok(down.landedSpeed > flat.landedSpeed, `down-slope ${down.landedSpeed} vs flat ${flat.landedSpeed}`);
});
test('the car stays on the ground over kerbs and along a steady slope, and has no grip in the air', () => {
  const car = new CarTraveller(false);
  const world = worldFixture();
  // A kerb up at x = 2 and down at x = 3, then a long climb.
  world.groundY = (x: number) => x < 2 ? .02 : x < 3 ? .035 : x < 4 ? .02 : .02 + (x - 4) * .2;
  car.z = 5;
  car['settle'](world, 0, true);
  car.v = 60 / 36;
  for (let i = 0; i < 240; i++) {
    car.update(1 / 60, { ...idle, forward: true }, world);
    assert.ok(!car['airborne'], `left the ground at ${car.x}`);
  }
  assert.ok(car.x > 6);
  car.dispose();
  const flying = new CarTraveller(false);
  const drop = worldFixture();
  drop.groundY = (x: number) => x < 2 ? 1 : .02;
  flying.x = 1.5; flying.z = 5;
  flying['settle'](drop, 0, true);
  flying.v = 2;
  let yaw = 0, speed = 0;
  for (let i = 0; i < 40; i++) {
    flying.update(1 / 60, { ...idle, left: true, back: true }, drop);
    if (flying['airborne'] && !speed) { yaw = flying.yaw; speed = flying.v; }
    else if (flying['airborne']) { assert.equal(flying.yaw, yaw); assert.equal(flying.v, speed); }
  }
  assert.ok(speed > 0);
  flying.dispose();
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
test('swimming splashes with every stroke, louder than treading water, and jumping in splashes hard', async () => {
  const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
  const world = swimFixture();
  const splashes: number[] = [];
  world.onSplash = (s: number) => splashes.push(s);
  const swimmer = new SwimTraveller();
  assert.ok(swimmer.place(world, 3, 0.5, true, { yaw: 0 }));
  swimmer.splashIn();
  swimmer.update(1/60, idle, world);
  assert.ok(splashes[0] >= 0.5, 'a big splash going in');
  splashes.length = 0;
  for (let i = 0; i < 300; i++) swimmer.update(1/60, idle, world);
  const treading = [...splashes];
  splashes.length = 0;
  for (let i = 0; i < 300; i++) swimmer.update(1/60, {...idle, forward:true}, world);
  for (let i = 0; i < 300; i++) swimmer.update(1/60, {...idle, forward:true}, world);
  const last = splashes.slice(-5);
  assert.ok(treading.length >= 4, `treading sloshes (${treading.length} in 5 s)`);
  assert.ok(splashes.length > treading.length * 1.3, `swimming strokes come faster (${splashes.length} in 10 s)`);
  assert.ok(Math.min(...last) > Math.max(...treading), 'and louder');
  swimmer.dispose();
});
test('a car fording a puddle splashes going in and sloshes through, then goes quiet on dry road', () => {
  const car = new CarTraveller(false); const world = waterFixture(1, 2);
  const splashes: Array<{ x: number; s: number }> = [];
  world.onSplash = (s: number) => splashes.push({ x: car.x, s });
  car.v = 1.2;
  for (let i = 0; i < 400 && car.x < 5; i++) car.update(1/60, {...idle, forward:true}, world);
  assert.ok(car.x >= 5, `crossed (to ${car.x.toFixed(2)})`);
  assert.ok(splashes.length >= 2, `splashed ${splashes.length} times`);
  assert.ok(splashes[0].s > 0.4 && splashes[0].x < 1.4, 'a big splash driving in');
  assert.ok(splashes.every(({ x }) => x >= 0.9 && x < 2.2), 'all of them in the water');
  assert.ok(splashes.length >= 2 && splashes.slice(1).every(({ s }) => s < splashes[0].s), 'sloshing quieter than the way in');
  car.dispose();
});
