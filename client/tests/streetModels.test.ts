import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { TRIPO_ROAD_VEHICLES, TRIPO_VEHICLES } = await import('../src/world/TripoVehicles.ts');
const { CarDynamics } = await import('../src/world/explore/CarDynamics.ts');
const { absorbBump } = await import('../src/world/CarDamage.ts');
const { bodyExtents } = await import('../src/world/VehicleExtents.ts');
const { TrafficLights, signalFor, walkSignal } = await import('../src/world/traffic/TrafficLights.ts');
const { SIGNALS, farSignal, figureGeometry } = await import('../src/world/traffic/signalModels.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 } as any;
const turned = (model: any, input: object, speed = 0, seconds = 1) => {
  const car = new CarDynamics(model);
  let yaw = 0, v = speed;
  for (let t = 0; t < seconds; t += 1 / 60) { v = car.step(1 / 60, v, { ...idle, ...input }, true, 1); yaw += car.yawRate / 60; }
  return { yaw, v, car };
};

test('the pickup joins city traffic and the tank stays out of it', () => {
  const ids = TRIPO_ROAD_VEHICLES.map(spec => spec.id as string);
  assert.ok(ids.includes('off-road-pickup'));
  assert.ok(!ids.includes('abrams-tank'));
  assert.ok(TRIPO_VEHICLES.some(spec => spec.id === 'abrams-tank'));
});

test('a tank turns on the spot, both ways, and stops turning when let go; a car cannot', () => {
  const left = turned('abrams-tank', { left: true }), right = turned('abrams-tank', { right: true });
  assert.ok(left.yaw > 0.5 && left.v === 0, `turned ${left.yaw}`);
  assert.ok(Math.abs(left.yaw + right.yaw) < 1e-9);
  for (let i = 0; i < 90; i++) left.car.step(1 / 60, 0, idle, true, 1);
  assert.equal(left.car.yawRate, 0);
  assert.equal(turned('pickup', { left: true }).yaw, 0);
});

test('a tank is slow, and turns left whichever way it rolls', () => {
  const ahead = turned('abrams-tank', { forward: true }, 0, 40);
  assert.ok(ahead.v * 36 > 40 && ahead.v * 36 <= 67.5, `${ahead.v * 36} km/h`);
  assert.ok(turned('abrams-tank', { back: true, left: true }, 0, 2).yaw > 0);
  assert.ok(turned('abrams-tank', { forward: true, left: true }, 0, 2).yaw > 0);
  const dry = new CarDynamics('abrams-tank');
  dry.fuelled = false;
  dry.step(1 / 60, 0, { ...idle, left: true }, true, 1);
  assert.equal(dry.yawRate, 0, 'its tracks need the engine');
});

test('armour shrugs off bumps that dent a car, and weight goes with the model', () => {
  const body = (data: object) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(1, .5, .6)));
    return Object.assign(group, { userData: data });
  };
  assert.equal(absorbBump(body({ armoured: true }), 5, 1), 0);
  assert.ok(absorbBump(body({}), 5, 1) > 0);
  assert.equal(bodyExtents(body({ density: 12 })).density, 12);
  assert.equal(bodyExtents(body({})).density, undefined);
});

const junction = (extra = {}) => ({ id: 1, tiles: [], control: 'signal', minX: 5, maxX: 5, minZ: 5, maxZ: 5, approaches: 15, phase: 0, timer: 0,
  queued: [0, 1], counting: [0, 0], occupants: [], waiting: new Map(), ...extra }) as any;

test('people are shown walk only early in the green along their way', () => {
  assert.equal(walkSignal(junction(), true), 'walk');
  assert.equal(walkSignal(junction(), false), 'wait');
  assert.equal(walkSignal(junction({ timer: 3.5 }), true), 'wait');
  assert.equal(walkSignal(junction({ phase: 3 }), false), 'walk');
});

test('each approach shows one lit lamp, in the color its traffic goes by', () => {
  const scene = new THREE.Group(), lights = new TrafficLights(scene), j = junction();
  lights.rebuild([j, junction({ control: 'yield' })]);
  const lamps = (lights as any).lamps as Array<{ color: string; lit(): boolean }>;
  assert.equal(lamps.length, 12);
  for (let t = 0; t < 400; t++) {
    lights.update(0.05);
    for (let d = 0; d < 4; d++) assert.deepEqual(lamps.slice(d * 3, d * 3 + 3).filter(l => l.lit()).map(l => l.color), [signalFor(j, d)]);
  }
  lights.dispose();
  assert.equal(scene.children.length, 0);
});

test('a signal stands at the corner of its own street, however wide the junction', () => {
  const scene = new THREE.Group(), lights = new TrafficLights(scene);
  // A street along z = 5 from the west meets an avenue two cells wide, whose junction is two cells deep.
  lights.rebuild([junction({ maxX: 6, maxZ: 6, approaches: 1, mouths: [[5, 5]] })]);
  const at = new THREE.Matrix4();
  (scene.children[0].children[0] as THREE.InstancedMesh).getMatrixAt(0, at);
  assert.ok(Math.abs(at.elements[12] - 4.88) < 1e-5 && Math.abs(at.elements[14] - 6.16) < 1e-5, `${at.elements[12]}, ${at.elements[14]}`);
  lights.dispose();
});

test('plain far copies stand as high as the signals and take one color for each part', () => {
  const model = new THREE.BoxGeometry(3, 5, 1);
  for (const id of ['signal-arm', 'signal-post', 'signal-walk'] as const) {
    const far = farSignal(id, model);
    far.computeBoundingBox();
    assert.ok(Math.abs(far.boundingBox!.max.y - SIGNALS[id].height) < 0.3, id);
    assert.ok(far.index!.count / 3 <= 48);
  }
  assert.ok(figureGeometry(true).getAttribute('color'));
});
