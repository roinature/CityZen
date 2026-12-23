import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType as BT, CityRoom, createEmptyGrid } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { CarManager, createContactShadow } = await import('../src/world/CarManager.ts');
const { damageVehicle, repairVehicle } = await import('../src/world/CarDamage.ts');
const { createWheelPivot } = await import('../src/world/VehicleWheels.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');

const body = new THREE.BoxGeometry(.52, .2, .2), glass = new THREE.BoxGeometry(.2, .1, .2), tyre = new THREE.BoxGeometry(.05, .05, .02);
const glassMaterial = new THREE.MeshStandardMaterial({ name: 'glass' });
const PARTS = 4;

/** Twelve lots of parked cars beside a street, seen whole from above. */
function fixture() {
  const scene = new THREE.Scene(), manager = new CarManager(scene), m = manager as any;
  const state = new CityRoom('parking', 'Parking', 'qa', 'QA').state;
  state.grid = createEmptyGrid(); state.buildings = [];
  for (let x = 4; x <= 20; x++) state.buildings.push({ id: `road-${x}`, type: BT.ROAD_STREET, position: { x, z: 10 }, placedBy: 'qa', placedAt: 0 });
  for (let x = 6; x < 18; x++) state.buildings.push({ id: `lot-${x}`, type: BT.PARKING, position: { x, z: 9 }, placedBy: 'qa', placedAt: 0 });
  m.createAmbientMesh = (_slot: number, color: number) => {
    const mesh = new THREE.Group(); mesh.scale.setScalar(.65);
    const paint = new THREE.MeshStandardMaterial({ color }); paint.userData.paint = true;
    mesh.add(new THREE.Mesh(body, paint), new THREE.Mesh(glass, glassMaterial), createContactShadow());
    createWheelPivot(mesh, .15, .03, .1, .03, true).spinner.add(new THREE.Mesh(tyre, glassMaterial));
    mesh.userData.vehicleModel = 'civic';
    return mesh;
  };
  manager.setMaxCars(0); manager.setEnabled(false);
  manager.update(1 / 60, state);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 500);
  camera.position.set(12, 40, 10); camera.lookAt(12, 0, 10);
  // The cars are drawn in their own group, which the Transport map layer hides.
  const cars = scene.getObjectByName('cars')!;
  const batches = () => cars.children.filter(c => c instanceof THREE.InstancedMesh && c.visible && m.batches && [...m.batches.batches.values()].some((b: any) => b.mesh === c)) as THREE.InstancedMesh[];
  return { scene, cars, manager, m, state, camera, batches };
}

/** What a batch draws, as sorted positions and colours rounded to compare. */
const drawn = (mesh: THREE.InstancedMesh) => Array.from({ length: mesh.count }, (_, i) => {
  const matrix = new THREE.Matrix4(), color = new THREE.Color(1, 1, 1);
  mesh.getMatrixAt(i, matrix);
  if (mesh.instanceColor) mesh.getColorAt(i, color);
  return [...matrix.elements, ...color.toArray()].map(v => v.toFixed(4)).join();
}).sort();

test('many cars of a model take one draw per part, each where it stands and in its own paint', () => {
  const f = fixture();
  const cars = f.m.cars;
  assert.ok(cars.length > 8, 'enough cars to outgrow the first buffers');
  assert.ok(new Set(cars.map((c: any) => c.mesh.children[0].material.color.getHex())).size > 1);
  f.manager.prepareDraw(f.camera);
  assert.equal(f.batches().length, PARTS);
  assert.ok(cars.every((c: any) => c.mesh.parent === null), 'no car is drawn twice');
  for (const mesh of f.batches()) assert.equal(mesh.count, cars.length);

  const painted = f.batches().find(mesh => mesh.geometry === body)!;
  const expected = cars.map((c: any) => {
    c.mesh.updateMatrixWorld(true);
    const part = c.mesh.children[0];
    return [...part.matrixWorld.elements, ...part.material.color.toArray()].map((v: number) => v.toFixed(4)).join();
  }).sort();
  assert.deepEqual(drawn(painted), expected);
  assert.equal((painted.material as THREE.MeshStandardMaterial).color.getHex(), 0xffffff);
});

test('parked cars are not uploaded again, and moved ones are', () => {
  const f = fixture();
  f.manager.prepareDraw(f.camera);
  const mesh = f.batches()[0], version = mesh.instanceMatrix.version;
  f.manager.prepareDraw(f.camera);
  assert.equal(mesh.instanceMatrix.version, version);
  f.m.cars[0].mesh.position.x += .1;
  f.manager.prepareDraw(f.camera);
  assert.ok(mesh.instanceMatrix.version > version);
});

test('cars out of view are left out', () => {
  const f = fixture();
  f.camera.position.set(12, 2, 10); f.camera.lookAt(12, 2, 100);
  f.manager.prepareDraw(f.camera);
  assert.equal(f.batches().length, 0);
});

test('a car leaves the batch to be driven or dented, and rejoins it once it is like the others again', () => {
  const f = fixture();
  f.manager.prepareDraw(f.camera);
  const total = f.m.cars.length, [driven, dented] = f.m.cars;
  const world = {
    traffic: f.manager, state: f.state, surfaceAt: () => 'lot', roadSpeedAt: () => 1, obstacles: { hits: () => false, walkableTopAt: () => -Infinity },
    townAt: () => ({ cityId: 'c1', name: 'Test' }),
  } as any;

  const traveller = new CarTraveller(false);
  f.scene.add(traveller.object);
  assert.ok(traveller.board(world, driven));
  f.manager.prepareDraw(f.camera);
  assert.equal(f.batches()[0].count, total - 1);
  assert.notEqual(driven.mesh.parent, null, 'the player holds the actual car');
  traveller.dispose();
  f.manager.prepareDraw(f.camera);
  assert.equal(f.batches()[0].count, total);

  damageVehicle(dented.mesh, dented.x, dented.z, 1, 0, 1);
  f.manager.prepareDraw(f.camera);
  assert.equal(dented.mesh.parent, f.cars, 'drawn by itself, with its dents');
  assert.equal(f.batches()[0].count, total - 1);
  repairVehicle(dented.mesh, 1);
  f.manager.prepareDraw(f.camera);
  assert.equal(dented.mesh.parent, null);
  assert.equal(f.batches()[0].count, total);
});

test('clearing the traffic removes its batches', () => {
  const f = fixture();
  f.manager.prepareDraw(f.camera);
  f.manager.clear();
  assert.equal(f.cars.children.filter(c => c instanceof THREE.InstancedMesh && c.count > 0 && c.geometry === body).length, 0);
  f.manager.update(1 / 60, f.state);
  f.manager.prepareDraw(f.camera);
  assert.equal(f.batches().length, PARTS);
});

test('the Transport map layer hides the cars but leaves the traffic signals', () => {
  const f = fixture();
  f.manager.prepareDraw(f.camera);
  f.manager.setHidden(true);
  assert.equal(f.cars.visible, false);
  assert.ok(f.cars.parent === f.scene, 'the cars stay in the scene, out of sight');
  f.manager.setHidden(false);
  assert.equal(f.cars.visible, true);
  assert.equal(f.batches().length, PARTS);
});
