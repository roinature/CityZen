import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { preparePoliceCar, createPoliceCar } = await import('../src/world/PoliceCar.ts');
test('supplied police car is grounded, faces traffic, has four distinct wheels and independent flashing banks', async () => {
  const bytes = await readFile(new URL('../public/models/police-car/police-car.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const model = preparePoliceCar(scene);
  const a = createPoliceCar(model), b = createPoliceCar(model);
  const bounds = new THREE.Box3().setFromObject(a.group);
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 0.54) < 1e-6);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  assert.ok(size.x > size.z * 2 && size.z > size.y);
  const wheels = model.parts.filter(p => p.material.name === 'wheel');
  assert.equal(wheels.length, 4);
  const centers = wheels.map(p => {
    p.geometry.computeBoundingBox();
    return p.geometry.boundingBox!.getCenter(new THREE.Vector3());
  });
  assert.equal(new Set(centers.map(c => `${c.x.toFixed(3)}:${c.z.toFixed(3)}`)).size, 4);
  assert.ok(centers[0].x > centers[2].x, 'front wheels point toward +X');
  assert.equal(a.flashers.length, 2);
  assert.notEqual(a.flashers[0], b.flashers[0]);
  assert.notEqual(a.flashers[0], a.flashers[1]);
  a.flashers[0].emissiveIntensity = 2.2;
  assert.equal(b.flashers[0].emissiveIntensity, 0.15);
  assert.equal(a.flashers[1].emissiveIntensity, 0.15);
  const lights = model.parts.find(p => p.lights)!;
  assert.ok(lights.geometry.groups.every(g => g.count > 0));
  let geometryDisposed = false;
  model.parts[0].geometry.addEventListener('dispose', () => { geometryDisposed = true; });
  a.group.userData.disposeVehicle();
  assert.equal(geometryDisposed, false, 'removing a vehicle keeps shared geometry alive');
});
