import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

/** Buildings that scripts/import-tripo-cars.mjs made for each pack. */
const PACKS = { 
  'medieval-europe': 16, 'ming-china': 6, 'edo-japan': 4, 'islamic-golden-age': 3, 'ancient-india': 4, 'maya-aztec-inca': 1,
  'ancient-greece': 3, 'age-of-pyramids': 2, 'abyssal-reef': 1, 'wild-west': 1,
};

for (const [id, expected] of Object.entries(PACKS)) {
  test(`${id}: imported buildings are light, on the ground and sized for their sites`, async () => {
    const dir = new URL(`../../dlc/${id}/`, import.meta.url);
    const culture = JSON.parse(await readFile(new URL('pack.json', dir), 'utf8')).cultures[0];
    let found = 0;
    for (const b of culture.buildings) {
      const bytes = await readFile(new URL(b.file, dir));
      const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
      if (gltf.asset.generator !== 'CityZen import-tripo-cars') continue;
      found++;
      assert.ok(bytes.length < 1.6e6, `${b.id} is ${bytes.length} bytes`);
      assert.equal(gltf.meshes.length, 1, `${b.id} is one draw call`);
      assert.equal(gltf.materials.length, 1, `${b.id} is one draw call`);
      assert.ok(gltf.images.every((image: { mimeType: string }) => image.mimeType === 'image/webp'), `${b.id} has WebP pictures`);
      const { min, max } = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
      assert.ok(Math.abs(min[1]) < 1e-3, `${b.id} stands on the ground`);
      if (b.kind === 'building') continue;
      // Some seven metres to a cell, as the packs' other buildings have.
      const perCell = Math.max(max[0] - min[0], max[2] - min[2]) / b.footprint.w;
      assert.ok(perCell > 5.5 && perCell < 7.5, `${b.id} has ${perCell} metres to a cell`);
    }
    assert.equal(found, expected);
  });
}
