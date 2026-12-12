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
const { prepareTaxi, createTaxi } = await import('../src/world/Taxi.ts');
const { advanceVehicleWheels } = await import('../src/world/VehicleWheels.ts');

test('baked yellow cab is grounded, nose +X, and every wheel spins as tyre + rim + hubcap', async () => {
  const bytes = await readFile(new URL('../public/models/taxi/taxi.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const parts = prepareTaxi(scene);
  const shadow = () => new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshBasicMaterial());
  const group = createTaxi(shadow, parts)!;
  group.scale.setScalar(1);
  const body = new THREE.Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); body.union(p.geometry.boundingBox!); }
  const size = body.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 0.55) < 1e-4, `length ${size.x}`);
  assert.ok(Math.abs(body.min.y) < 1e-4, 'wheels on the ground');
  assert.ok(size.x > size.z * 2 && size.z > size.y * 0.9);

  const wheels = group.userData.vehicleWheels as { spinner: THREE.Group; front: boolean; radius: number }[];
  assert.equal(wheels.length, 4);
  for (const wheel of wheels) {
    const names = new Set(wheel.spinner.children.map(c => ((c as THREE.Mesh).material as THREE.Material).name));
    assert.deepEqual([...names].sort(), ['taxi-chrome', 'taxi-tyre-rubber', 'taxi-wheel-steel']);
  }
  // Nothing of the running gear is left on the static body; chrome elsewhere (handles etc.) may be.
  for (const child of group.children)
    if (child instanceof THREE.Mesh) assert.ok(!/^taxi-(tyre-rubber|wheel-steel)$/.test((child.material as THREE.Material).name), (child.material as THREE.Material).name);
  advanceVehicleWheels(group, Math.PI * 2 * wheels[0].radius);
  assert.ok(Math.abs(wheels[0].spinner.rotation.z) < 1e-8, 'one circumference makes one revolution');
  assert.equal(group.name, 'yellow-cab');
});
