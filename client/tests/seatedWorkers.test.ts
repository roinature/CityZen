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

const { bakeSeatedWorker } = await import('../src/world/people/SeatedWorkers.ts');

async function loadWorker(path: string) {
  const bytes = await readFile(new URL(`../public/models/${path}.glb`, import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-textures' };
  });
  const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const clips = Object.fromEntries(['idle', 'walk'].map(name => [name, THREE.AnimationClip.findByName(animations, name)!]));
  return { scene, clips: clips as Record<'idle' | 'walk', THREE.AnimationClip>, height: Number(scene.userData.height), stride: 1 };
}

for (const role of ['workers/police', 'workers/medical', 'workers/construction', 'drivers/taxi', 'drivers/bus', 'drivers/delivery']) {
  test(`${role} bake seated in their own figure, hips at the seat, facing the nose`, async () => {
    const model = await loadWorker(role);
    for (const seat of ['driver', 'passenger'] as const) {
      const parts = bakeSeatedWorker(model, .21, seat);
      assert.ok(parts.length > 0, 'the figure is baked');
      const box = new THREE.Box3();
      for (const { geometry, material } of parts) {
        assert.equal(geometry.getAttribute('skinIndex'), undefined, 'baked geometry is static');
        assert.ok(material.isMeshStandardMaterial, 'keeps the worker\'s own material');
        box.union(geometry.boundingBox!);
      }
      // Seated: the head is roughly where a seated figure's would be (HEAD_TOP .12), not standing height above the hips.
      assert.ok(box.max.y > .09 && box.max.y < .15, `${seat} head top ${box.max.y.toFixed(3)} above the hips`);
      // Knees forward along +X (the car's nose), feet below the seat.
      assert.ok(box.max.x > .08, `${seat} knees reach forward (${box.max.x.toFixed(3)})`);
      assert.ok(box.min.x > -.06, `${seat} nothing sticks out behind the seat back (${box.min.x.toFixed(3)})`);
      assert.ok(box.min.y < -.015, `${seat} legs down toward the pedals (${box.min.y.toFixed(3)})`);
      assert.ok(Math.abs(box.max.z + box.min.z) < .03, `${seat} centred on the seat (${box.min.z.toFixed(3)}..${box.max.z.toFixed(3)})`);
    }
  });
}
