import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('the sailboat GLB keeps the size, waterline and material names the game relies on', () => {
  const file = fs.readFileSync(new URL('../public/models/sailboat/sailboat.glb', import.meta.url));
  const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  const names = gltf.materials.map((m: { name: string }) => m.name);
  assert.ok(names.includes('hull') && names.includes('portlight'));
  assert.equal(gltf.cameras, undefined);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const { primitives } of gltf.meshes) for (const primitive of primitives) {
    const position = gltf.accessors[primitive.attributes.POSITION];
    triangles += gltf.accessors[primitive.indices].count / 3;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], position.min[i]);
      max[i] = Math.max(max[i], position.max[i]);
    }
  }
  assert.ok(Math.abs(min[1]) < 1e-4, 'waterline at Y = 0');
  [0.664, 0.67, 0.204].forEach((size, i) => assert.ok(Math.abs(max[i] - min[i] - size) < 0.002));
  assert.ok(triangles < 2500);
});
