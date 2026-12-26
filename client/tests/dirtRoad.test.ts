import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BuildingType } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { BuildingFactory } = await import('../src/world/BuildingFactory.ts');

test('the gallery dirt road keeps the box of the slab it replaced', () => {
  const model = new BuildingFactory().createGalleryModel(BuildingType.ROAD_DIRT);
  const { min, max } = new THREE.Box3().setFromObject(model);
  const near = (a: number, b: number, slack: number) => assert.ok(Math.abs(a - b) <= slack, `${a} is not near ${b}`);
  near(min.y, 0.025, 1e-4);
  near(max.y, 0.065, 5e-4);
  for (const [value, edge] of [[min.x, -0.48], [max.x, 0.48], [min.z, -0.48], [max.z, 0.48]]) near(value, edge, 0.006);
  let triangles = 0;
  model.traverse(child => { if (child instanceof THREE.Mesh) triangles += child.geometry.attributes.position.count / 3; });
  assert.ok(triangles > 12 && triangles <= 900, `${triangles} triangles`);
});

test('dirt road tiles meet end to end', () => {
  const model = new BuildingFactory().createGalleryModel(BuildingType.ROAD_DIRT);
  const profile = (end: number) => {
    const points = new Set<string>();
    model.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const p = child.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - end) < 1e-5) points.add(`${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`);
    });
    return [...points].sort();
  };
  assert.ok(profile(0.48).length > 20);
  assert.deepEqual(profile(-0.48), profile(0.48));
});
