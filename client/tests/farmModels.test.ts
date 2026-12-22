import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { FarmModels } = await import('../src/world/FarmModels.ts');

test('cows spread across the pasture and wander without leaving the fence or resetting on rebuild', () => {
  const group = new THREE.Group();
  const models = new FarmModels(group);
  const farm: PlacedBuilding = {
    id: 'pasture', type: BuildingType.ZONE_AGRICULTURE, position: { x: 12, z: 15 },
    developmentLevel: 1, farm: { use: 'cattle', w: 8, d: 8 }, placedAt: 0, placedBy: 'mayor',
  };
  const crops: PlacedBuilding = {
    ...farm, id: 'field', position: { x: 22, z: 15 }, farm: { use: 'crops', w: 4, d: 4 },
  };
  const matrix = new THREE.Matrix4();
  const partsPerCow = 7;
  const box = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const current = () => group.getObjectByName('farm-animals') as THREE.InstancedMesh;
  const centers = () => Array.from({ length: current().count / partsPerCow }, (_, i) => {
    current().getMatrixAt(i * partsPerCow, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  });

  models.rebuild([farm, crops], undefined);
  const start = centers();
  const quadrants = new Set(start.map(cow => `${cow.x > 16},${cow.z > 19.66}`));
  assert.equal(quadrants.size, 4);

  for (let tick = 0; tick < 600; tick++) {
    models.update(0.05);
    const animals = current();
    for (let part = 0; part < animals.count; part++) {
      animals.getMatrixAt(part, matrix);
      const { min, max } = box.clone().applyMatrix4(matrix);
      assert.ok(min.x > 12.23 && max.x < 19.77 && min.z > 16.57 && max.z < 22.75);
    }
  }

  const moved = centers();
  assert.ok(moved.filter((cow, i) => cow.distanceTo(start[i]) > 0.5).length > start.length / 2);
  models.rebuild([farm, crops], undefined, undefined, 'summer');
  assert.deepEqual(centers(), moved);
});

test('chickens scatter and wander inside their own fenced yards', () => {
  const group = new THREE.Group();
  const models = new FarmModels(group);
  const farm: PlacedBuilding = {
    id: 'poultry', type: BuildingType.ZONE_AGRICULTURE, position: { x: 12, z: 15 },
    developmentLevel: 1, farm: { use: 'chicken', w: 3, d: 5 }, placedAt: 0, placedBy: 'mayor',
  };
  const field: PlacedBuilding = {
    ...farm, id: 'field', position: { x: 22, z: 15 }, farm: { use: 'crops', w: 4, d: 4 },
  };
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const current = () => group.getObjectByName('farm-animals') as THREE.InstancedMesh;
  const partsPerChicken = 5;
  const chickensPerYard = 5;
  const yards = 3;
  const rowDepth = (5 - 0.45) / yards;
  const centers = () => Array.from({ length: current().count / partsPerChicken }, (_, i) => {
    current().getMatrixAt(i * partsPerChicken, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  });

  models.rebuild([farm, field], undefined);
  const start = centers();
  assert.equal(start.length, yards * chickensPerYard);
  for (let i = 0; i < yards; i++) {
    const flock = start.slice(i * chickensPerYard, (i + 1) * chickensPerYard);
    const bounds = new THREE.Box3().setFromPoints(flock);
    assert.ok(bounds.max.x - bounds.min.x > 1 && bounds.max.z - bounds.min.z > 0.2);
  }

  const wandered = new Set<number>();
  for (let tick = 0; tick < 400; tick++) {
    models.update(0.05);
    const mesh = current();
    for (let part = 0; part < mesh.count; part++) {
      mesh.getMatrixAt(part, matrix);
      const chicken = Math.floor(part / partsPerChicken);
      const yard = Math.floor(chicken / chickensPerYard);
      const front = 15.93 + yard * rowDepth;
      const { min, max } = box.clone().applyMatrix4(matrix);
      assert.ok(min.x > 12.46 && max.x < 14.54 && min.z > front && max.z < front + 0.58);
      if (part % partsPerChicken === 0 && new THREE.Vector3().setFromMatrixPosition(matrix).distanceTo(start[chicken]) > 0.2) {
        wandered.add(chicken);
      }
    }
  }

  assert.ok(wandered.size > start.length / 2);
  const moved = centers();
  models.rebuild([farm, field], undefined, undefined, 'summer');
  assert.deepEqual(centers(), moved);
});
