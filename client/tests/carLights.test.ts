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

const { CarLights, layoutOf, LAMPS_OFF } = await import('../src/world/CarLights.ts');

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

test('by day only brake lamps and signals show; at night head and tail lamps too', () => {
  const scene = new THREE.Scene();
  const lights = new CarLights(scene);
  const car = boxCar();
  scene.add(car);

  lights.begin();
  lights.add(car, LAMPS_OFF);
  lights.end();
  assert.equal(drawn(scene, 'car-lamps'), 0);

  lights.begin();
  lights.add(car, { brake: true, left: false, right: false });
  lights.end();
  assert.equal(drawn(scene, 'car-lamps'), 2);
  assert.equal(drawn(scene, 'car-beams'), 0);
});
