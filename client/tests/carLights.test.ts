import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { CarLights, layoutOf, LAMPS_OFF, MODEL_LAMPS } = await import('../src/world/CarLights.ts');

/** A box car 4 long, 1 high and 2 wide, nose towards +x, wheels on y = 0. */
function boxCar(): THREE.Group {
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 2, 8, 8, 8), new THREE.MeshBasicMaterial());
  body.position.y = 0.5;
  car.add(body);
  return car;
}

function drawn(scene: THREE.Object3D, name: string): number {
  const mesh = scene.getObjectByName(name) as THREE.InstancedMesh;
  return mesh.visible ? mesh.count : 0;
}

test('lamps sit on the nose and tail, left lamps on the -z side', () => {
  const layout = layoutOf(boxCar(), false)!;
  assert.equal(layout.head.length, 2);
  for (const s of layout.head) assert.ok(Math.abs(s.x - 2) < 1e-6);
  for (const s of layout.tail) assert.ok(Math.abs(s.x + 2) < 1e-6);
  assert.ok(layout.frontLeft.z < 0 && layout.frontRight.z > 0);
  assert.ok(layout.rearLeft.z < 0 && layout.rearRight.z > 0);
  assert.equal(layoutOf(boxCar(), true)!.head.length, 1);
});

test('by day tail lamps are lit (brake lamps brighter and larger) and headlights only when chosen', () => {
  const scene = new THREE.Scene();
  const lights = new CarLights(scene);
  const car = boxCar();
  scene.add(car);

  const lamps = scene.getObjectByName('car-lamps') as THREE.InstancedMesh;
  const red = (i: number) => new THREE.Color().fromArray(lamps.instanceColor!.array, i * 3).r;
  const size = (i: number) => new THREE.Vector3().setFromMatrixScale(new THREE.Matrix4().fromArray(lamps.instanceMatrix.array, i * 16)).y;

  lights.begin();
  lights.add(car, LAMPS_OFF);
  lights.end();
  assert.equal(drawn(scene, 'car-lamps'), 2, 'two tail lamps, no headlights');
  const tail = { red: red(0), size: size(0) };

  lights.begin();
  lights.add(car, { brake: true, left: false, right: false });
  lights.end();
  assert.equal(drawn(scene, 'car-lamps'), 2);
  assert.ok(red(0) > tail.red && size(0) > tail.size, 'brake lamps brighter and larger');
  assert.equal(drawn(scene, 'car-beams'), 0, 'no pools of light by day');

  CarLights.dayHeadlights = true;
  try {
    lights.begin();
    lights.add(car, LAMPS_OFF);
    lights.end();
    assert.equal(drawn(scene, 'car-lamps'), 4, 'headlights too');
    assert.equal(drawn(scene, 'car-beams'), 0);
  } finally {
    CarLights.dayHeadlights = false;
  }
});

test('a stand-in body swapped for the loaded model is measured again, and the police car uses its placed lamps', () => {
  const vehicle = new THREE.Group();
  const standIn = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshBasicMaterial());
  vehicle.add(standIn);
  const before = layoutOf(vehicle, false)!;
  assert.ok(Math.abs(before.head[0].x - 1) < 1e-6);

  vehicle.remove(standIn);
  vehicle.add(boxCar().children[0]);
  vehicle.name = 'police-car';
  assert.equal(layoutOf(vehicle, false), MODEL_LAMPS['police-car']);

  // Each placed lamp pair is mirrored across the middle, left at -z.
  const police = MODEL_LAMPS['police-car'];
  assert.ok(police.head[0].z < 0 && police.head[1].z === -police.head[0].z);
  assert.ok(police.frontLeft.z < 0 && police.rearRight.z > 0);
});

test('every hand-placed layout keeps its lamps on the body: front lamps ahead, rear behind, left at -z', () => {
  for (const [name, l] of Object.entries(MODEL_LAMPS)) {
    for (const s of [...l.head, l.frontLeft, l.frontRight]) assert.ok(s.x > 0 && s.x <= l.frontX + 1e-6, `${name} front lamp`);
    for (const s of [...l.tail, l.rearLeft, l.rearRight]) assert.ok(s.x < 0 && s.x >= l.rearX - 1e-6, `${name} rear lamp`);
    for (const s of [...l.head, ...l.tail]) assert.ok(Math.abs(s.z) <= l.width / 2, `${name} within its width`);
    assert.ok(l.frontLeft.z < 0 && l.frontRight.z > 0 && l.rearLeft.z < 0 && l.rearRight.z > 0, `${name} sides`);
  }
  assert.equal(Object.keys(MODEL_LAMPS).length, 11);
});
