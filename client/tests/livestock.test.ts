import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { CULTURE_FARM_ANIMALS, validateCultureConfig } from '@cityzen/shared';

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
    for (const culture of pack.cultures) {
      assert.deepEqual(validateCultureConfig(culture).filter(error => error.includes('farmAnimals')), []);
      herds[entry.name] = culture.farmAnimals;
    }
  }
  assert.ok(herds['age-of-pyramids'].horse.includes('camel'));
  for (const [pack, herd] of Object.entries(herds)) {
    if (pack !== 'age-of-pyramids') assert.ok(!herd?.horse?.includes('camel'), `no camels in ${pack}`);
  }
  assert.deepEqual(herds['polynesian-island'].cattle, ['pig']);
  assert.equal(herds['cyberpunk-2099'], undefined);
});

test('a pack naming an unknown animal or farm is rejected', () => {
  const errors = validateCultureConfig({ id: 'x', name: 'X', farmAnimals: { cattle: ['dragon'], horse: [], goats: ['pig'] } as any });
  assert.equal(errors.filter(error => error.includes('farmAnimals')).length, 3);
});
