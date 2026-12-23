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

const {
  preparePoliceCar,
  createPoliceCar,
  hasPoliceFrontDoors,
  posePoliceFrontDoor,
  posePoliceRearDoor,
  prepareLootBag,
  createLootBag,
} = await import('../src/world/PoliceCar.ts');
const { PoliceCrewSequence, createRobberySuspect } = await import('../src/world/people/PoliceCrewSequence.ts');

async function parseGlb(relPath: string): Promise<THREE.Group> {
  const bytes = await readFile(new URL(relPath, import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-texture-placeholder' };
  });
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return scene;
}

test('upgraded police car is grounded, faces +X, has 4 rigged wheels, independent flashers, and articulated front & rear doors', async () => {
  const scene = await parseGlb('../public/models/police-car/police-car.glb');
  const model = preparePoliceCar(scene);
  const a = createPoliceCar(model), b = createPoliceCar(model);

  const bounds = new THREE.Box3().setFromObject(a.group);
  const size = bounds.getSize(new THREE.Vector3());
  // Baked to a real patrol sedan's length once ServiceVehicles' 0.9 wrapper applies (see CarScale).
  const { carScaleFor } = await import('../src/world/CarScale.ts');
  assert.ok(Math.abs(size.x * 0.9 - carScaleFor('police', 1)) < 0.005, `cruiser length ${size.x}`);
  assert.ok(Math.abs(bounds.min.y) < 1e-4, `expected grounded minY=0, got ${bounds.min.y}`);
  assert.ok(size.x > size.z * 2 && size.z > size.y, 'expected sedan cruiser proportions');

  // 4 rigged wheel spinners
  const spinners: THREE.Object3D[] = [];
  a.group.traverse(node => { if (node.name === 'wheel-spinner') spinners.push(node); });
  assert.equal(spinners.length, 4, 'expected 4 rigged wheel spinners');

  // Independent red & blue flasher banks per instance
  assert.equal(a.flashers.length, 2);
  assert.notEqual(a.flashers[0], b.flashers[0]);
  assert.notEqual(a.flashers[0], a.flashers[1]);
  a.flashers[0].emissiveIntensity = 2.2;
  assert.equal(b.flashers[0].emissiveIntensity, 0.15);
  assert.equal(a.flashers[1].emissiveIntensity, 0.15);

  // Articulated front & rear doors swing outward
  assert.equal(hasPoliceFrontDoors(a.group), true);
  assert.equal(model.doors.length, 4, 'expected 4 articulated doors (front/rear left/right)');
  posePoliceFrontDoor(a.group, 1, 1);
  posePoliceFrontDoor(a.group, -1, 1);
  posePoliceRearDoor(a.group, 1, 1);
  posePoliceRearDoor(a.group, -1, 1);

  const fRight = a.group.getObjectByName('front-door-right')!;
  const fLeft = a.group.getObjectByName('front-door-left')!;
  const rRight = a.group.getObjectByName('rear-door-right')!;
  const rLeft = a.group.getObjectByName('rear-door-left')!;
  assert.ok(fRight.rotation.y > 0.8, 'right front door swings outward');
  assert.ok(fLeft.rotation.y < -0.8, 'left front door swings outward');
  assert.ok(rRight.rotation.y > 0.8, 'right rear door swings outward');
  assert.ok(rLeft.rotation.y < -0.8, 'left rear door swings outward');

  posePoliceFrontDoor(a.group, 1, 0);
  posePoliceRearDoor(a.group, 1, 0);
  assert.equal(fRight.rotation.y, 0);
  assert.equal(rRight.rotation.y, 0);

  // Disposing one vehicle instance keeps shared cached geometry alive
  let geometryDisposed = false;
  model.parts[0].geometry.addEventListener('dispose', () => { geometryDisposed = true; });
  a.group.userData.disposeVehicle();
  assert.equal(geometryDisposed, false, 'removing a vehicle keeps shared geometry alive');
});

test('loot bag GLB loads grounded with valid geometry', async () => {
  const scene = await parseGlb('../public/models/police-car/loot-bag.glb');
  const model = prepareLootBag(scene);
  const bag = createLootBag(model);
  const bounds = new THREE.Box3().setFromObject(bag);
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(bounds.min.y) < 1e-4, `expected grounded loot bag, minY=${bounds.min.y}`);
  assert.ok(size.x > 0.03 && size.y > 0.04 && size.z > 0.03);
});

test('robbery suspect rig toggles handcuffs and poses cleanly', () => {
  const suspect = createRobberySuspect(42);
  suspect.setPose('standing', 0);
  assert.equal(suspect.cuffs.visible, false);
  suspect.setPose('surrender', 0.2);
  assert.equal(suspect.cuffs.visible, false);
  suspect.setPose('cuffed', 0.5);
  assert.equal(suspect.cuffs.visible, true);
  suspect.setPose('seated', 1.0);
  assert.equal(suspect.cuffs.visible, true);
  suspect.dispose();
});

test('PoliceCrewSequence runs full arrest state machine and loads suspect into cruiser backseat', async () => {
  const scene = await parseGlb('../public/models/police-car/police-car.glb');
  const model = preparePoliceCar(scene);
  const cruiser = createPoliceCar(model);

  const parent = new THREE.Group();
  const vehicle = {
    id: 7,
    incidentId: 'robbery-test-1',
    kind: 'police' as const,
    x: 10,
    z: 10,
    yaw: 0,
    mesh: cruiser.group,
    halfLength: 0.28,
    halfWidth: 0.13,
  };
  const assignments = [
    { id: 'cop-0', role: 'police' as const, x: 10.1, z: 10.55, startX: 10.02, startZ: 10.22, sidewalk: true, vehicle: { id: 7, side: 1 as const, incidentId: 'robbery-test-1' } },
    { id: 'cop-1', role: 'police' as const, x: 9.9, z: 10.55, startX: 10.02, startZ: 9.78, sidewalk: true, vehicle: { id: 7, side: -1 as const, incidentId: 'robbery-test-1' } },
  ];

  const seq = new PoliceCrewSequence(vehicle, assignments as any, parent);
  assert.equal(seq.stage, 'cab-exit');
  assert.equal(seq.rearDoorSide, 1, 'incident is on +Z right side of cruiser');
  assert.equal(seq.isWorking(), false);

  // 1. Wait for disembark -> approach
  assert.equal(seq.update(0.1, false, true, 2), null);
  assert.equal(seq.stage, 'cab-exit');
  assert.equal(seq.update(0.1, true, false, 2), null);
  assert.equal(seq.stage, 'approach');

  // 2. Advance approach -> confront-cuff
  for (let i = 0; i < 30 && seq.stage === 'approach'; i++) {
    const poses = seq.update(0.1, true, false, 2);
    assert.ok(poses && poses.length === 2);
  }
  assert.equal(seq.stage, 'confront-cuff');
  assert.equal(seq.isWorking(), true);

  // 3. Run surrender + cuffing
  for (let i = 0; i < 25; i++) seq.update(0.1, true, false, 2);
  assert.equal(seq.stage, 'confront-cuff', 'holds in confront-cuff until recalled');
  assert.equal(seq.lootSecured, true, 'second officer secures the loot bag');

  // 4. Recall -> escort-to-car -> rear door opens -> load-suspect -> rear door shuts -> return-to-cab -> boarding
  seq.recall();
  assert.equal(seq.stage, 'escort-to-car');

  let sawRearDoorOpen = false;
  let sawLoadStage = false;
  let sawReturnStage = false;
  for (let i = 0; i < 80 && seq.stage !== 'boarding'; i++) {
    seq.update(0.1, true, false, 2);
    if (seq.rearDoorOpen > 0.5) sawRearDoorOpen = true;
    if (seq.stage === 'load-suspect') sawLoadStage = true;
    if (seq.stage === 'return-to-cab') sawReturnStage = true;
  }

  assert.equal(sawRearDoorOpen, true, 'rear passenger door swung open during escort/loading');
  assert.equal(sawLoadStage, true, 'entered load-suspect stage');
  assert.equal(sawReturnStage, true, 'entered return-to-cab stage');
  assert.equal(seq.stage, 'boarding', 'reached boarding stage');
  assert.equal(seq.suspectLoaded, true, 'suspect loaded into backseat');
  assert.equal(seq.rearDoorOpen, 0, 'rear passenger door closed after loading');
  assert.equal(seq.update(0.1, true, false, 2), null, 'returns null in boarding stage so cops board front doors');

  // Seated suspect is now attached to the cruiser mesh so it rides away!
  assert.ok(cruiser.group.getObjectByName('robbery-suspect'), 'suspect is seated inside cruiser backseat');

  // Releasing the sequence keeps the seated suspect inside the departing cruiser until cruiser disposal
  seq.dispose();
  assert.ok(cruiser.group.getObjectByName('robbery-suspect'), 'suspect stays in cruiser after crew release');

  // Disposing the cruiser cleans up the prisoner cleanly
  cruiser.group.userData.disposeVehicle();
  assert.equal(cruiser.group.getObjectByName('robbery-suspect'), undefined, 'prisoner disposed with cruiser');
});
