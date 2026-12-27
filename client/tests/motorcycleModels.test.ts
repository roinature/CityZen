import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

(globalThis as { self?: unknown }).self ??= globalThis;
const { rigVehicleWheels } = await import('../src/world/VehicleWheels.ts');
const { SHOP_ITEMS } = await import('../src/world/explore/PlayerWallet.ts');

async function loadBike(relPath: string): Promise<{ group: THREE.Group; bytes: number; json: any }> {
  const file = await readFile(new URL(relPath, import.meta.url));
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString());
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  scene.updateMatrixWorld(true);
  // Same normalization as KawasakiNinja.ts: bake node transforms, scale the unit-length bike to 0.28.
  const group = new THREE.Group();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const mesh = new THREE.Mesh(child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.28, 0.28, 0.28), child.material);
    group.add(mesh);
  });
  return { group, bytes: file.byteLength, json };
}

for (const [name, path, wheelModel, maxBytes] of [
  ['Kawasaki Ninja', '../public/models/kawasaki-ninja/kawasaki-ninja.glb', 'kawasaki', 400_000],
  ['Ridgeback 1200', '../public/models/ridgeback/ridgeback.glb', 'ridgeback', 400_000],
  ['Longhaul 121', '../public/models/longhaul/longhaul.glb', 'longhaul', 400_000],
  ['Gigant Road', '../public/models/gigant-road/gigant-road.glb', 'gigant', 500_000],
] as const) {
  test(`${name} GLB is lightweight, grounded, +X forward and has two rigged wheels`, async () => {
    const { group, bytes, json } = await loadBike(path);
    assert.ok(bytes < maxBytes, `${name} is ${bytes} bytes`);
    assert.ok(json.extensionsUsed.includes('EXT_meshopt_compression'));
    let triangles = 0;
    for (const mesh of group.children as THREE.Mesh[]) {
      const g = mesh.geometry;
      triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
      assert.ok(!(mesh.material as THREE.Material).name.startsWith('Rider '), 'no baked rider');
    }
    assert.ok(triangles > 15000 && triangles < 45000, `${triangles} triangles`);
    const bounds = new THREE.Box3().setFromObject(group);
    assert.ok(Math.abs(bounds.min.y) < 0.002, `tyres touch the ground, min y ${bounds.min.y}`);
    assert.ok(Math.abs(bounds.max.x + bounds.min.x) < 0.004, 'centred along its length');
    assert.ok(Math.abs(bounds.max.x - bounds.min.x - 0.28) < 0.002, 'about half a car long');
    const size = bounds.getSize(new THREE.Vector3());
    assert.ok(size.z < size.y && size.y < size.x, 'taller than wide, longer than tall');

    rigVehicleWheels(group, wheelModel);
    const wheels = group.userData.vehicleWheels as { spinner: THREE.Group; front: boolean }[];
    assert.equal(wheels.length, 2);
    for (const wheel of wheels) {
      let count = 0;
      for (const child of wheel.spinner.children) {
        const g = (child as THREE.Mesh).geometry;
        count += (g.index?.count ?? g.getAttribute('position').count) / 3;
        g.computeBoundingBox();
        const s = g.boundingBox!.getSize(new THREE.Vector3());
        assert.ok(s.x < 0.13 && s.y < 0.13, `wheel piece fits its wheel (${s.x}, ${s.y})`);
      }
      assert.ok(count > 300, `wheel carries its tyre (${count} triangles)`);
    }
  });
}

test('the car dealership sells every two-wheeler', () => {
  const cars = SHOP_ITEMS.filter(item => item.shop === 'cars');
  assert.ok(cars.some(item => item.car === 'kawasaki'));
  assert.ok(cars.some(item => item.car === 'ridgeback'));
  assert.ok(cars.some(item => item.car === 'longhaul'));
  const gigant = cars.find(item => item.car === 'gigant');
  assert.ok(gigant && gigant.price > 0);
});
