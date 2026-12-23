import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BuildingType, type CityEmergency, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const {
  prepareGarbageTruck,
  createGarbageTruck,
  poseGarbageHopper,
  createTrashCart,
  poseTrashCartLid,
  setTrashCartBagsVisible,
  createVacuumWand,
} = await import('../src/world/GarbageTruck.ts');
const { poseEmergencyVehicleDoor, disposeEmergencyVehicleDoors } = await import('../src/world/people/EmergencyVehicleDoors.ts');
const { GarbageCrewSequence } = await import('../src/world/people/GarbageCrewSequence.ts');
const { vehicleCrewAssignments } = await import('../src/world/people/WorkerAssignments.ts');

async function loadGlb(relPath: string): Promise<THREE.Group> {
  const bytes = await readFile(new URL(relPath, import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-textures' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return scene;
}

test('garbage-truck.glb loads grounded with 6 rigged wheels, amber flashers, hopper blade/tailgate, and cab doors', async () => {
  const scene = await loadGlb('../public/models/garbage-truck/garbage-truck.glb');
  const model = prepareGarbageTruck(scene);
  assert.ok(model.parts.length > 0, 'garbage truck has static body parts');
  assert.equal(model.articulated.length, 2, 'garbage truck has hopper-blade and hopper-tailgate');

  const { group, flashers } = createGarbageTruck(model);
  assert.equal(flashers.length, 1, 'amber roof/rear flasher material is wired');
  assert.equal((group.userData.vehicleWheels as unknown[] | undefined)?.length, 6, 'all 6 wheels (1 front + 2 rear tandem axles) are rigged');

  const box = new THREE.Box3().setFromObject(group);
  assert.ok(Math.abs(box.min.y) < 0.005, `garbage truck is grounded at y=0 (min.y=${box.min.y})`);
  const size = box.getSize(new THREE.Vector3());
  assert.ok(size.x > 0.55 && size.x < 0.75, `expected length ~0.65, got ${size.x}`);
  assert.ok(size.y > 0.24 && size.y < 0.34, `expected height ~0.29, got ${size.y}`);
  assert.ok(size.z > 0.25 && size.z < 0.35, `expected width ~0.31, got ${size.z}`);

  // Articulated hopper tailgate & compactor blade
  poseGarbageHopper(group, 1, 1);
  const tailgate = group.getObjectByName('hopper-tailgate')!;
  const blade = group.getObjectByName('hopper-blade')!;
  assert.ok(tailgate && tailgate.rotation.z < -0.5, 'tailgate lifts open');
  assert.ok(blade && blade.rotation.z > 0.5, 'compactor blade sweeps down/inward');
  poseGarbageHopper(group, 0, 0);
  assert.equal(tailgate.rotation.z, 0);
  assert.equal(blade.rotation.z, 0);

  // Cab doors cut cleanly without breaking articulated hopper parts
  const vehicle = { id: 1, incidentId: 'sw-1', kind: 'garbage' as const, mesh: group, x: 0, z: 0, yaw: 0, halfLength: 0.32, halfWidth: 0.14 };
  poseEmergencyVehicleDoor(vehicle, 1, 1);
  assert.ok(group.getObjectByName('hopper-blade'), 'hopper-blade preserved after cab door cut');
  assert.ok(group.getObjectByName('hopper-tailgate'), 'hopper-tailgate preserved after cab door cut');
  disposeEmergencyVehicleDoors(group);
  group.userData.disposeVehicle();
});

test('trash-cart.glb and vacuum-wand.glb load grounded with lid/bag controls', async () => {
  const cartTemplate = await loadGlb('../public/models/garbage-truck/trash-cart.glb');
  const { group: cart, dispose: disposeCart } = createTrashCart(cartTemplate);
  const cBox = new THREE.Box3().setFromObject(cart);
  assert.ok(Math.abs(cBox.min.y) < 0.005, `trash cart is grounded at y=0 (min.y=${cBox.min.y})`);
  poseTrashCartLid(cart, 1);
  assert.ok(cart.getObjectByName('cart-lid')!.rotation.z > 1.0, 'cart lid flips open');
  setTrashCartBagsVisible(cart, false);
  assert.equal(cart.getObjectByName('cart-bags')!.visible, false, 'cart bags hide after dumping');
  disposeCart();

  const wandTemplate = await loadGlb('../public/models/garbage-truck/vacuum-wand.glb');
  const { group: wand, dispose: disposeWand } = createVacuumWand(wandTemplate);
  const wBox = new THREE.Box3().setFromObject(wand);
  assert.ok(wBox.getSize(new THREE.Vector3()).x > 0.12, 'vacuum wand has expected length');
  disposeWand();
});

test('GarbageCrewSequence trash mode completes full curbside-to-hopper-compaction cycle', async () => {
  const scene = await loadGlb('../public/models/garbage-truck/garbage-truck.glb');
  const { group: truckMesh } = createGarbageTruck(prepareGarbageTruck(scene));
  const parent = new THREE.Group();
  const vehicle = {
    id: 10, incidentId: 'garbage-stop:10:0', kind: 'garbage' as const, garbageMode: 'trash' as const,
    mesh: truckMesh, x: 5.5, z: 4.5, yaw: 0, halfLength: 0.32, halfWidth: 0.14,
  };
  const state = {
    buildings: [{ id: 'home', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 5, z: 5 }, placedBy: 't', placedAt: 0 } as PlacedBuilding],
    emergencies: [],
    tick: 1, clock: { gameTimeMs: 0, speed: 1 },
  } as unknown as CityState;
  const assignments = vehicleCrewAssignments(state, vehicle);
  assert.equal(assignments.length, 2, 'routine garbage stop assigns 2 sanitation workers');

  const seq = new GarbageCrewSequence(vehicle, assignments, parent);
  const seen = new Set<string>([seq.stage]);
  let bladeMoved = false;

  // Disembark -> walk-to-curb -> wheel-to-hopper -> dump-and-compact
  for (let i = 0; i < 600 && !seq.isWorking(); i++) {
    seq.update(0.05, i >= 10, i < 10, 2);
    seen.add(seq.stage);
  }
  assert.equal(seq.stage, 'dump-and-compact');
  assert.ok(seen.has('walk-to-curb'));
  assert.ok(seen.has('wheel-to-hopper'));

  // Compact for 2 seconds, verify blade sweeps and bags dump
  for (let i = 0; i < 40; i++) {
    seq.update(0.05, true, false, 2);
    if ((truckMesh.getObjectByName('hopper-blade')?.rotation.z ?? 0) > 0.25) bladeMoved = true;
  }
  assert.ok(bladeMoved, 'compactor blade cycled during dump-and-compact');
  assert.equal(parent.getObjectByName('cart-bags')?.visible, false, 'trash bags emptied into hopper');

  // Recall -> return-cart -> return-to-cab -> boarding
  seq.recall();
  for (let i = 0; i < 600 && seq.stage !== 'boarding'; i++) {
    seq.update(0.05, true, false, 2);
    seen.add(seq.stage);
  }
  assert.equal(seq.stage, 'boarding');
  assert.ok(seen.has('return-cart'));
  assert.ok(seen.has('return-to-cab'));
  assert.equal(truckMesh.getObjectByName('hopper-tailgate')?.rotation.z, 0, 'tailgate closed before departure');

  seq.dispose();
  truckMesh.userData.disposeVehicle();
});

test('GarbageCrewSequence sewage mode completes vacuum suction hose cycle and shrinks sewage puddle', async () => {
  const scene = await loadGlb('../public/models/garbage-truck/garbage-truck.glb');
  const { group: truckMesh } = createGarbageTruck(prepareGarbageTruck(scene));
  const parent = new THREE.Group();
  const em: CityEmergency = {
    id: 'sew-9', kind: 'sewage_overflow', buildingId: 'target',
    position: { x: 5, z: 5 }, startedAtTick: 0, deadlineTick: 30, respondingAtTick: 1,
  };
  const state = {
    buildings: [{ id: 'target', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 5, z: 5 }, placedBy: 't', placedAt: 0 } as PlacedBuilding],
    emergencies: [em],
    tick: 2, clock: { gameTimeMs: 0, speed: 1 },
  } as unknown as CityState;
  const vehicle = {
    id: 11, incidentId: em.id, kind: 'garbage' as const, garbageMode: 'sewage' as const,
    mesh: truckMesh, x: 5.5, z: 4.5, yaw: 0, halfLength: 0.32, halfWidth: 0.14,
  };
  const assignments = vehicleCrewAssignments(state, vehicle);
  assert.equal(assignments.length, 2, 'sewage_overflow assigns 2 sanitation workers');

  const seq = new GarbageCrewSequence(vehicle, assignments, parent);
  const seen = new Set<string>([seq.stage]);

  for (let i = 0; i < 600 && !seq.isWorking(); i++) {
    seq.update(0.05, i >= 10, i < 10, 2);
    seen.add(seq.stage);
  }
  assert.equal(seq.stage, 'sucking-sewage');
  assert.ok(seen.has('grab-hose'));
  assert.ok(seen.has('walk-to-sewage'));

  const hose = parent.getObjectByName('sewage-suction-hose')!;
  const puddleRoot = parent.getObjectByName('sewage-suction-puddle')!;
  const puddleMesh = puddleRoot.children[0];
  const initialScale = puddleMesh.scale.x;

  for (let i = 0; i < 60; i++) seq.update(0.05, true, false, 2);
  assert.equal(hose.visible, true, 'flexible suction hose is visible while vacuuming');
  assert.ok(puddleMesh.scale.x < initialScale * 0.65, `sewage puddle shrank while vacuuming (${initialScale} -> ${puddleMesh.scale.x})`);

  seq.recall();
  for (let i = 0; i < 600 && seq.stage !== 'boarding'; i++) {
    seq.update(0.05, true, false, 2);
    seen.add(seq.stage);
  }
  assert.equal(seq.stage, 'boarding');
  assert.ok(seen.has('reel-hose'));
  assert.ok(seen.has('return-to-cab'));
  assert.equal(hose.visible, false, 'suction hose stowed before departure');

  seq.dispose();
  truckMesh.userData.disposeVehicle();
});
