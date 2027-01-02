import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { CULTURE_FARM_ANIMALS, CULTURE_FARM_BARNS, validateCultureConfig } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const ROOT = new URL('../../', import.meta.url);

async function readGltf(url: URL) {
  const bytes = await readFile(url);
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF');
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
}

test('every livestock model has one mesh, unit length, grounded, with the nine poses the farms play', async () => {
  for (const animal of CULTURE_FARM_ANIMALS.filter(name => name !== 'dairy-cow')) {
    const gltf = await readGltf(new URL(`client/public/models/livestock/${animal}.glb`, ROOT));
    assert.equal(gltf.meshes.length, 1, animal);
    assert.equal(gltf.meshes[0].primitives.length, 1, animal);
    const [primitive] = gltf.meshes[0].primitives;
    assert.equal(primitive.targets.length, 9, animal);
    const { min, max } = gltf.accessors[primitive.attributes.POSITION];
    assert.ok(Math.abs(min[1]) < 0.001, `${animal} stands on the ground`);
    assert.ok(max[0] - min[0] > 0.99 && max[0] - min[0] < 1.12, `${animal} is about one unit long`);
    assert.ok(gltf.accessors[primitive.indices].count / 3 < 5000, `${animal} is light enough to instance`);
  }
});

test('the historical packs name the animals of their era', async () => {
  const herds: Record<string, any> = {};
  for (const entry of await readdir(new URL('dlc/', ROOT), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pack = JSON.parse(await readFile(new URL(`dlc/${entry.name}/pack.json`, ROOT), 'utf8'));
    for (const culture of pack.cultures ?? []) {
      assert.deepEqual(validateCultureConfig(culture).filter(error => error.includes('farmAnimals')), []);
      herds[entry.name] = culture.farmAnimals;
    }
  }
  const camelLands = ['age-of-pyramids', 'before-the-kings', 'early-israel-1933-1950', 'hasmonean-crossroads', 'imperial-ethiopia',
    'islamic-golden-age', 'kingdom-of-israel', 'second-temple-days'];
  for (const [pack, herd] of Object.entries(herds)) {
    assert.equal(!!herd?.horse?.includes('camel'), camelLands.includes(pack), `camels in ${pack}`);
    if (camelLands.includes(pack)) assert.ok(herd.horse.includes('horse'), `horses in ${pack}`);
  }
  assert.deepEqual(herds['polynesian-island'].cattle, ['pig']);
  assert.equal(herds['cyberpunk-2099'], undefined);
});

test('the Egyptian, Israelite and Islamic packs keep their herds in a stone stable that the game ships', async () => {
  for (const pack of ['age-of-pyramids', 'before-the-kings', 'early-israel-1933-1950', 'hasmonean-crossroads', 'islamic-golden-age', 'kingdom-of-israel', 'second-temple-days']) {
    const { cultures: [culture] } = JSON.parse(await readFile(new URL(`dlc/${pack}/pack.json`, ROOT), 'utf8'));
    assert.equal(culture.farmBarn, 'stone-stable', pack);
  }
  for (const kind of CULTURE_FARM_BARNS) {
    const gltf = await readGltf(new URL(`client/public/models/${kind}/${kind}.glb`, ROOT));
    assert.equal(gltf.meshes.length, 1, kind);
    const { min, max } = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    assert.ok(Math.abs(min[1]) < 0.01, `${kind} stands on the ground`);
    assert.ok(min[0] > -13.69 && max[0] < 13.69 && min[2] > -6.57 && max[2] < 10.77, `${kind} keeps to the barn's plot`);
  }
  const errors = validateCultureConfig({ id: 'x', name: 'X', farmBarn: 'igloo' } as any);
  assert.equal(errors.filter(error => error.includes('farmBarn')).length, 1);
});

test('a pack naming an unknown animal or farm is rejected', () => {
  const errors = validateCultureConfig({ id: 'x', name: 'X', farmAnimals: { cattle: ['dragon'], horse: 'sheep', goats: ['pig'] } as any });
  assert.equal(errors.filter(error => error.includes('farmAnimals')).length, 3);
});

test('a pack may leave its pastures empty', () => {
  const errors = validateCultureConfig({ id: 'x', name: 'X', farmAnimals: { cattle: [], horse: [] } } as any);
  assert.deepEqual(errors.filter(error => error.includes('farmAnimals')), []);
});

test('the model gallery shows every animal, standing on the ground, in its coat and walking', async () => {
  const { createGalleryCatalog } = await import('../src/ui/ModelGalleryCatalog.ts');
  const THREE = await import('three');
  const entries = createGalleryCatalog().filter(model => model.category === 'Animals');
  assert.deepEqual(entries.map(model => model.id.replace('animals/', '')).sort(), ['brown-cow', 'camel', 'cattle', 'chick',
    'donkey', 'elephant', 'guardian', 'hen', 'horse', 'pig', 'retriever', 'rooster', 'sheep']);
  for (const entry of entries) {
    await readFile(new URL(`client/public/${entry.file}`, ROOT));
    await readFile(new URL(`client/public/${entry.credit}`, ROOT));
    const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = Array.from({ length: 9 }, () => geometry.getAttribute('position').clone());
    const scene = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    mesh.name = entry.id.replace('animals/', '');
    scene.add(mesh);
    const { object, animations } = entry.prepare!(scene);
    assert.equal(new THREE.Box3().setFromObject(object).min.y, 0, entry.id);
    if (entry.id === 'animals/horse') assert.notEqual(mesh.material.color.getHex(), 0xffffff);
    const mixer = new THREE.AnimationMixer(object);
    mixer.clipAction(animations[0]).play();
    mixer.update(animations[0].duration / 16);
    const weights = mesh.morphTargetInfluences!;
    assert.ok(Math.abs(weights[0] - 0.5) < 1e-6 && Math.abs(weights[1] - 0.5) < 1e-6 && weights[8] === 0, entry.id);
  }
});
