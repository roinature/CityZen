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
const { createServiceModel, modelObstacles } = await import('../src/world/ServiceModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

const park = { id: 'park', type: BuildingType.ART_SCULPTURE_PARK, position: { x: 4, z: 6 }, placedBy: 'p', placedAt: 0 };

test('the sculpture park fills its lot at ground level in a few draws', () => {
  const model = createServiceModel(park, CITY_STYLES.classic);
  const bounds = new THREE.Box3().setFromObject(model);
  const near = (actual: number, expected: number, by = 0.001) => assert.ok(Math.abs(actual - expected) < by, `${actual} is not ${expected}`);
  near(bounds.min.x, 4); near(bounds.max.x, 6); near(bounds.min.z, 6); near(bounds.max.z, 8);
  near(bounds.min.y, 0); near(bounds.max.y, 0.721, 0.02);
  let triangles = 0, draws = 0;
  model.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    draws++;
    triangles += (child.geometry.index ?? child.geometry.attributes.position).count / 3;
    assert.ok(Array.from(child.geometry.attributes.normal.array as Float32Array).every(Number.isFinite));
  });
  assert.ok(draws <= 4 && triangles < 7000, `${draws} draws, ${triangles} triangles`);
});

test('its paths and trees take the colours of the city style', () => {
  const colors = (style: keyof typeof CITY_STYLES) => {
    const mesh = createServiceModel(park, CITY_STYLES[style]).getObjectByName('sculpture-park-matte') as THREE.Mesh;
    return Array.from(mesh.geometry.attributes.color.array);
  };
  assert.notDeepEqual(colors('classic'), colors('autumn'));
});

test('walkers can use the paths and lawn but not walk through the works', () => {
  const boxes = modelObstacles(createServiceModel(park, CITY_STYLES.classic));
  const blocked = (x: number, z: number) => boxes.some(b => !b.walkable
    && x + 5 > b.x0 && x + 5 < b.x1 && z + 7 > b.z0 && z + 7 < b.z1);
  for (const [x, z] of [[0, 0], [-0.4, 0.4], [0.4, 0.4], [-0.4, -0.4], [0.4, -0.4], [0.72, 0.72], [0.205, 0.74], [0.74, -0.205]])
    assert.ok(blocked(x, z), `${x}, ${z} is solid`);
  for (let along = 0.3; along < 1; along += 0.05) {
    for (const [x, z] of [[0, along], [0, -along], [along, 0], [-along, 0]]) assert.ok(!blocked(x, z), `${x}, ${z} is open`);
  }
  assert.ok(!blocked(0.6, 0.6) && !blocked(0.85, 0.45), 'The lawn is open');
});
