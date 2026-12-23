import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  prepareAmbulance,
  createAmbulance,
  poseAmbulanceRearDoors,
  createGurney,
  poseGurneyLegs,
} = await import('../src/world/Ambulance.ts');
const { emergencyVehicleDoors, poseEmergencyVehicleDoor, disposeEmergencyVehicleDoors } = await import('../src/world/people/EmergencyVehicleDoors.ts');
const { AmbulanceGurneySequence } = await import('../src/world/people/AmbulanceGurneySequence.ts');

async function loadGlb(rel: string): Promise<THREE.Group> {
  const bytes = await readFile(new URL(rel, import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-textures' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return scene;
}

test('ambulance.glb loads grounded with rigged wheels, flashers, rear double doors and cab door compatibility', async () => {
  const scene = await loadGlb('../public/models/ambulance/ambulance.glb');
  const model = prepareAmbulance(scene);
  assert.ok(model.parts.length > 0, 'ambulance has static body parts');
  assert.equal(model.doors.length, 2, 'ambulance has left and right rear doors');

  const { group, flashers } = createAmbulance(model);
  assert.equal(flashers.length, 2, 'red and white flasher banks');
  assert.equal((group.userData.vehicleWheels as unknown[]).length, 4, '4 rigged wheels');

  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  assert.ok(Math.abs(box.min.y) < 1e-3, `grounded at y=0, got ${box.min.y}`);
  assert.ok(size.x > 0.55 && size.x < 0.70, `length along +X, got ${size.x}`);
  assert.ok(size.y > 0.25 && size.y < 0.36, `height, got ${size.y}`);
  assert.ok(size.z > 0.22 && size.z < 0.32, `width, got ${size.z}`);

  // Rear double doors swing outward in opposite directions
  poseAmbulanceRearDoors(group, 1);
  const left = group.getObjectByName('rear-door-left')!;
  const right = group.getObjectByName('rear-door-right')!;
  assert.ok(left.rotation.y < -1.8, `left rear door opens outward: ${left.rotation.y}`);
  assert.ok(right.rotation.y > 1.8, `right rear door opens outward: ${right.rotation.y}`);
  poseAmbulanceRearDoors(group, 0);
  assert.equal(left.rotation.y, 0);
  assert.equal(right.rotation.y, 0);

  // Cab door slicing preserves rear doors untouched
  const vehicle = { id: 1, incidentId: 'med-1', kind: 'ambulance' as const, mesh: group, x: 0, z: 0, yaw: 0, halfLength: 0.31, halfWidth: 0.14 };
  const rig = emergencyVehicleDoors(vehicle);
  assert.ok([...rig.pivots.values()].every(p => p.children.length > 0), 'cab doors cut cleanly');
  poseEmergencyVehicleDoor(vehicle, 1, 1);
  assert.ok(rig.pivots.get(1)!.rotation.y > 1);
  disposeEmergencyVehicleDoors(group);
  group.userData.disposeVehicle();
});

test('gurney.glb loads grounded with articulated folding undercarriage legs', async () => {
  const template = await loadGlb('../public/models/ambulance/gurney.glb');
  const { group, dispose } = createGurney(template);
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  assert.ok(Math.abs(box.min.y) < 1e-3, `gurney grounded at y=0, got ${box.min.y}`);
  assert.ok(group.getObjectByName('gurney-deck'));
  const front = group.getObjectByName('gurney-legs-front')!;
  const rear = group.getObjectByName('gurney-legs-rear')!;
  assert.ok(front && rear);

  poseGurneyLegs(group, 1);
  assert.ok(front.rotation.z < -1.3, 'front legs fold under deck');
  assert.ok(rear.rotation.z > 1.3, 'rear legs fold under deck');
  poseGurneyLegs(group, 0);
  assert.equal(front.rotation.z, 0);
  assert.equal(rear.rotation.z, 0);
  dispose();
});

test('AmbulanceGurneySequence completes full rescue cycle from cab exit to boarding', async () => {
  const scene = await loadGlb('../public/models/ambulance/ambulance.glb');
  const { group: ambMesh } = createAmbulance(prepareAmbulance(scene));
  const parent = new THREE.Group();
  const vehicle = { id: 2, incidentId: 'med-42', kind: 'ambulance' as const, mesh: ambMesh, x: 5.5, z: 4.5, yaw: 0, halfLength: 0.30, halfWidth: 0.14 };
  const assignments = [0, 1].map(i => ({
    id: `incident:med-42:vehicle:2:${i}`,
    role: 'medical' as const,
    x: 5.5, z: 5.3, yaw: 0,
    startX: 5.7, startZ: 4.7,
    sidewalk: true,
    route: [{ x: 5.7, z: 4.7, lift: 0.01 }, { x: 5.6, z: 4.8, lift: 0.01 }, { x: 5.5, z: 5.05, lift: 0.02 }, { x: 5.5, z: 5.3, lift: 0.02 }],
    vehicle: { id: 2, incidentId: 'med-42', cabinX: 5.7, cabinZ: 4.57, side: 1 as const, delay: i * 0.55 },
  }));

  const seq = new AmbulanceGurneySequence(vehicle, assignments, parent);
  const seenStages = new Set<string>([seq.stage]);
  const dt = 1 / 30;

  // Step through cab-exit -> walk-to-rear -> pull-out -> roll-to-patient -> loading-patient
  for (let i = 0; i < 600 && !seq.isWorking(); i++) {
    const disembarked = i >= 15;
    seq.update(dt, disembarked, i >= 5, 2);
    seenStages.add(seq.stage);
  }
  assert.equal(seq.stage, 'loading-patient', `expected loading-patient, got ${seq.stage}`);
  assert.ok(seenStages.has('walk-to-rear'));
  assert.ok(seenStages.has('pull-out'));
  assert.ok(seenStages.has('roll-to-patient'));
  assert.ok(ambMesh.getObjectByName('rear-door-left')!.rotation.y < -1.8, 'rear doors open during rescue');

  // Dwell during treatment so patient lifts onto gurney
  for (let i = 0; i < 90; i++) seq.update(dt, true, false, 2);
  assert.equal(seq.isPatientLoaded(), true, 'wounded patient loaded onto gurney');

  // Recall crew -> roll-to-ambulance -> slide-in -> close-doors -> return-to-cab -> boarding
  seq.recall();
  for (let i = 0; i < 600 && seq.stage !== 'boarding'; i++) {
    seq.update(dt, true, false, 2);
    seenStages.add(seq.stage);
  }
  assert.equal(seq.stage, 'boarding', `expected boarding, got ${seq.stage}`);
  assert.ok(seenStages.has('roll-to-ambulance'));
  assert.ok(seenStages.has('slide-in'));
  assert.ok(seenStages.has('close-doors'));
  assert.ok(seenStages.has('return-to-cab'));
  assert.equal(ambMesh.getObjectByName('rear-door-left')!.rotation.y, 0, 'rear doors closed before departure');
  assert.equal(ambMesh.getObjectByName('rear-door-right')!.rotation.y, 0, 'rear doors closed before departure');

  seq.dispose();
  ambMesh.userData.disposeVehicle();
});
