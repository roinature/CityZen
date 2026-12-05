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
const { prepareFireTruck, createFireTruck } = await import('../src/world/FireTruck.ts');
test('supplied fire truck fits traffic, faces +X and keeps roof flashers independent per vehicle', async () => {
  const bytes = await readFile(new URL('../public/models/fire-truck/fire-truck.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const model = prepareFireTruck(scene);
  const a = createFireTruck(model), b = createFireTruck(model);
  const bounds = new THREE.Box3().setFromObject(a.group);
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 0.66) < 1e-6);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  assert.ok(size.x > size.z * 2 && size.z > size.y);
  assert.equal(model.parts.length, 4, 'all original body and wheel meshes are retained');
  const front = model.parts.find(p => p.material.name === 'bombruedafron')!;
  const rear = model.parts.find(p => p.material.name === 'bomruedaback')!;
  front.geometry.computeBoundingBox(); rear.geometry.computeBoundingBox();
  assert.ok(front.geometry.boundingBox!.getCenter(new THREE.Vector3()).x
    > rear.geometry.boundingBox!.getCenter(new THREE.Vector3()).x, 'front axle faces +X');
  const lights = model.parts.find(p => p.lights)!;
  assert.equal(lights.geometry.groups.length, 3);
  assert.ok(lights.geometry.groups.every(g => g.count > 0));
  assert.equal(a.flashers.length, 2);
  assert.notEqual(a.flashers[0], b.flashers[0]);
  a.flashers[0].emissiveIntensity = 2.2;
  assert.equal(b.flashers[0].emissiveIntensity, 0.15);
  assert.equal(a.flashers[1].emissiveIntensity, 0.15);
  let geometryDisposed = false;
  let materialDisposed = false;
  lights.geometry.addEventListener('dispose', () => { geometryDisposed = true; });
  lights.material.addEventListener('dispose', () => { materialDisposed = true; });
  a.group.userData.disposeVehicle();
  assert.equal(geometryDisposed, false);
  assert.equal(materialDisposed, false, 'disposing a truck keeps cached geometry and body material alive');
});
