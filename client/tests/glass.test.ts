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
const { ownOpacity, simplifyGlass } = await import('../src/world/Glass.ts');
const { prepareResidentialModel } = await import('../src/world/ResidentialModels.ts');
const { preparePoliceCar } = await import('../src/world/PoliceCar.ts');
const { buildYacht } = await import('../src/world/YachtModel.ts');

async function load(id: string): Promise<THREE.Group> {
  const bytes = await readFile(new URL(`../public/models/${id}/${id}.glb`, import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  return (await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '')).scene;
}

const glassOf = (materials: THREE.Material[]) => materials.filter(m => ownOpacity(m) < 1);

for (const id of ['juniper-court', 'pascal-cottage']) test(`${id}: windows are see-through without refraction`, async () => {
  const materials = prepareResidentialModel(await load(id), 0).parts.map(p => p.material);
  assert.ok(materials.every(m => !((m as THREE.MeshPhysicalMaterial).transmission > 0)));
  const glass = glassOf(materials);
  assert.ok(glass.length > 0, 'The model has glass');
  for (const m of glass) {
    assert.ok(m.transparent && m.opacity === 0.3, 'As clear as the model says');
    assert.equal(ownOpacity(m.clone()), 0.3, 'Each batch clones its material, and still knows it is glass');
  }
});

test('police car glass and light bar do not refract', async () => {
  const materials = preparePoliceCar(await load('police-car')).parts.map(p => p.material);
  assert.ok(materials.every(m => !((m as THREE.MeshPhysicalMaterial).transmission > 0)));
  assert.ok(glassOf(materials).length >= 2);
});

test('other materials are left alone', () => {
  const paint = new THREE.MeshPhysicalMaterial({ clearcoat: 1 });
  simplifyGlass(paint);
  assert.ok(!paint.transparent && paint.opacity === 1 && ownOpacity(paint) === 1);
});

test('a moving yacht never casts into the shadow map', () => {
  const group = new THREE.Group();
  buildYacht(group, 1, 0.3, new THREE.MeshStandardMaterial());
  let meshes = 0;
  group.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    meshes++;
    assert.equal(child.castShadow, false, child.name);
  });
  assert.ok(meshes > 5);
});
