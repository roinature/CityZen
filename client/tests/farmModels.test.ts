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

test('farm dogs run to a walker who comes near, keep at heel without touching them, and go home when they leave', async () => {
  const { DOG, stepFarmDog } = await import('../src/world/FarmModels.ts');
  const models = new FarmModels(new THREE.Group());
  const farm: PlacedBuilding = {
    id: 'pasture', type: BuildingType.ZONE_AGRICULTURE, position: { x: 12, z: 15 },
    developmentLevel: 1, farm: { use: 'cattle', w: 8, d: 8 }, placedAt: 0, placedBy: 'mayor',
  };
  const idle: PlacedBuilding = { ...farm, id: 'idle', position: { x: 30, z: 15 }, developmentLevel: 0 };
  models.rebuild([farm, idle], undefined);
  const dogs = models.farmDogs();
  assert.deepEqual(dogs.map(dog => dog.breed), ['retriever', 'guardian'], 'a pair for each working farm');
  const [dog, mate] = dogs;
  const home = { ...dog.home };
  const from = (p: { x: number; z: number }, who = dog) => Math.hypot(who.x - p.x, who.z - p.z);

  // Alone, or with a walker far off, it potters about its spot.
  models.setVisitor({ x: 2, z: 2 });
  for (let tick = 0; tick < 1200; tick++) {
    models.update(1 / 60);
    assert.ok(from(home) <= DOG.roam + 0.02 && !dog.following);
  }

  // A walker strolls along the road beside the farm: the dog comes over and goes along.
  const walker = { x: 10, z: 14.5 };
  models.setVisitor(walker);
  let closest = Infinity;
  for (let tick = 0; tick < 1800; tick++) {
    walker.x += 0.19 / 60;
    models.update(1 / 60);
    closest = Math.min(closest, from(walker));
    closest = Math.min(closest, from(walker, mate));
    if (tick > 900) {
      for (const who of dogs) assert.ok(from(walker, who) < DOG.heel + 2 * DOG.spacing, `at heel: ${from(walker, who)}`);
      assert.ok(from(mate) > DOG.spacing * 0.9, 'side by side, not on top of each other');
    }
  }
  assert.ok(dog.following && mate.following && dog.walkBlend > 0.9);
  assert.ok(closest > DOG.heel * 0.9, `never runs into the walker: ${closest}`);

  // Buildings are walked round, not through.
  const edge = walker.x + 0.2;
  const wall = (x: number) => x > edge;
  const start = dog.x;
  walker.x += 1;
  for (let tick = 0; tick < 300; tick++) stepFarmDog(dog, walker, 1 / 60, wall);
  assert.ok(dog.x > start && dog.x <= edge);

  // The walker goes far away, or stops exploring: the dog trots home.
  for (const visitor of [{ x: walker.x, z: 2 }, null]) {
    dog.following = true;
    mate.following = true;
    dog.x = 14; dog.z = 13;
    models.setVisitor(visitor);
    for (let tick = 0; tick < 1500; tick++) models.update(1 / 60);
    assert.ok(!dog.following && from(home) <= DOG.roam + 0.02);
  }
  models.rebuild([farm, idle], undefined, undefined, 'summer');
  assert.equal(models.farmDogs()[0], dog, 'a rebuild keeps the dog where it was');
});

test('an era keeps its own animals on its pastures, in turn, and changes them when the era changes', () => {
  const group = new THREE.Group();
  const models = new FarmModels(group);
  const herds = () => [...(models as any).animalGroups.values()].map((g: any) => g.animals.map((a: any) => a.model));
  const cattle: PlacedBuilding = {
    id: 'pasture', type: BuildingType.ZONE_AGRICULTURE, position: { x: 12, z: 15 },
    developmentLevel: 1, farm: { use: 'cattle', w: 4, d: 6 }, placedAt: 0, placedBy: 'mayor',
  };
  const horses: PlacedBuilding = { ...cattle, id: 'stable', position: { x: 22, z: 15 }, farm: { use: 'horse', w: 4, d: 6 } };
  models.rebuild([cattle, horses], undefined);
  assert.deepEqual(herds().map(herd => [...new Set(herd)]), [['cattle'], ['horse']]);
  models.rebuild([cattle, horses], undefined, undefined, 'spring', { cattle: ['sheep', 'dairy-cow'], horse: ['donkey', 'camel'] });
  assert.deepEqual(herds()[0].slice(0, 4), ['sheep', 'cattle', 'sheep', 'cattle']);
  assert.deepEqual(herds()[1].slice(0, 3), ['donkey', 'camel', 'donkey']);
  // As when the barn's model arrives: the farms are drawn again from what they were last built with.
  (models as any).key = '';
  models.rebuild(...(models as any).built as Parameters<typeof models.rebuild>);
  assert.equal(herds()[0][0], 'sheep', 'a redraw keeps the era');
  models.rebuild([cattle, horses], undefined, undefined, 'spring', { cattle: ['pig'] });
  assert.deepEqual(herds().map(herd => [...new Set(herd)]), [['pig'], ['horse']], 'a farm the era leaves out keeps its usual animals');
});

test('an era puts its own stable on the plot of the red barn', () => {
  const models = new FarmModels(new THREE.Group());
  const farm: PlacedBuilding = {
    id: 'stable', type: BuildingType.ZONE_AGRICULTURE, position: { x: 12, z: 15 },
    developmentLevel: 1, farm: { use: 'horse', w: 4, d: 6 }, placedAt: 0, placedBy: 'mayor',
  };
  models.rebuild([farm], undefined);
  const [barn] = structuredClone(models.obstacles);
  models.rebuild([farm], undefined, undefined, 'spring', undefined, 'stone-stable');
  const [stable] = structuredClone(models.obstacles);
  assert.ok(stable.top < barn.top, 'its flat roof is lower');
  assert.deepEqual({ ...stable, top: 0 }, { ...barn, top: 0 });
  // As when its model arrives.
  (models as any).key = '';
  models.rebuild(...(models as any).built as Parameters<typeof models.rebuild>);
  assert.equal(models.obstacles[0].top, stable.top, 'a redraw keeps the stable');
  models.rebuild([farm], undefined);
  assert.equal(models.obstacles[0].top, barn.top, 'leaving the era brings the barn back');
});
