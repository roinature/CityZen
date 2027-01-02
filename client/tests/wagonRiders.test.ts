import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { syncCarOccupants, detachCarOccupants } = await import('../src/world/CarOccupants.ts');
const { assembleVehicle, prepareVehicleJoints } = await import('../src/world/DLCVehicleJoints.ts');
const { draftSpecOf } = await import('@cityzen/shared');

const BAKED_RIDER_IDS = new Set([
  'greek-chariot', 'hoplite-patrol-chariot', 'hire-chariot', 'olive-ox-cart', 'marble-ox-wagon',
  'water-amphora-wagon', 'asclepius-healer-wagon', 'agora-handcart-omnibus',
  'yak-caravan', 'noble-pony', 'mounted-guard', 'water-yak',
  'fuel-basket-yak', 'pilgrim-yaks', 'hired-pony', 'timber-yaks',
  // Ming China
  'buffalo-cart', 'mule-carriage', 'scholar-rider', 'imperial-guard', 'water-vat-cart', 'night-soil-cart',
  'passenger-cart', 'timber-cart',
  // Ancient India
  'bullock-cart', 'horse-chariot', 'royal-elephant', 'lancer-guard', 'water-pot-cart', 'sweeper-cart',
  'pilgrim-wagon', 'hired-gig', 'stone-cart',
  // Imperial Ethiopia
  'coffee-caravan', 'salt-caravan', 'emperors-mule', 'horseman', 'guard-rider', 'water-donkeys',
  'sweepers-donkey', 'hired-mule', 'timber-oxen',
]);

async function seatOccupants(mesh: THREE.Group, id = 7): Promise<THREE.Object3D | undefined> {
  for (let i = 0; i < 50 && !mesh.getObjectByName('car-occupants')?.children.length; i++) {
    syncCarOccupants(mesh, id, true);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return mesh.getObjectByName('car-occupants');
}

function makeAmbientWagon(fullId: string, drawnBy: string, trafficScale = 0.06): THREE.Group {
  const group = new THREE.Group();
  group.name = `dlc-vehicle-${fullId}`;
  group.scale.setScalar(trafficScale);
  group.userData.trafficScale = trafficScale;
  group.userData.isDlcVehicle = true;
  group.userData.dlcVehicleId = fullId;
  group.userData.draft = draftSpecOf({ id: fullId, drawnBy });
  return group;
}

function makeServiceWagon(kind: string, fullId: string, drawnBy: string, trafficScale = 0.08): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.name = `dlc-service-${kind}`;
  wrapper.scale.setScalar(0.9);
  wrapper.userData.vehicleModel = kind === 'bus' ? 'default' : kind;
  wrapper.userData.dlcVehicleId = fullId;
  wrapper.userData.draft = draftSpecOf({ id: fullId, drawnBy });

  const body = new THREE.Group();
  body.name = `dlc-service-${fullId}`;
  body.scale.setScalar(trafficScale / 0.9);
  body.userData.isDlcVehicle = true;
  body.userData.dlcVehicleId = fullId;
  body.userData.trafficScale = trafficScale;
  body.userData.draft = wrapper.userData.draft;
  wrapper.add(body);
  return wrapper;
}

test('every traveling DLC wagon gets a rider and parked wagons stand empty', async () => {
  const dlcRoot = path.resolve(import.meta.dirname, '../../dlc');
  let checkedWagons = 0;
  let checkedBaked = 0;

  for (const dir of fs.readdirSync(dlcRoot).sort()) {
    const packPath = path.join(dlcRoot, dir, 'pack.json');
    if (!fs.existsSync(packPath)) continue;
    const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
    const vehicles: Array<{ id: string; drawnBy?: string; serviceRole?: string }> = [];
    const collect = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(collect); return; }
      const rec = node as Record<string, unknown>;
      if (Array.isArray(rec.vehicles)) vehicles.push(...rec.vehicles);
      else Object.values(rec).forEach(collect);
    };
    collect(pack);

    for (const v of vehicles) {
      if (!v.drawnBy || !['horse', 'ox', 'camel'].includes(v.drawnBy)) continue;
      const fullId = `${dir}:${v.id}`;
      const mesh = v.serviceRole && v.serviceRole !== 'construction'
        ? makeServiceWagon(v.serviceRole, fullId, v.drawnBy)
        : makeAmbientWagon(fullId, v.drawnBy);

      if (BAKED_RIDER_IDS.has(v.id)) {
        syncCarOccupants(mesh, 1, true);
        const occ = mesh.getObjectByName('car-occupants');
        assert.ok(!occ || occ.children.length === 0, `${fullId} already has a baked rider and should not get a duplicate`);
        checkedBaked++;
        continue;
      }

      const occ = await seatOccupants(mesh, 5);
      assert.ok(occ && occ.children.length > 0, `${fullId} (role=${v.serviceRole ?? 'ambient'}) should have a rider when traveling`);
      for (const child of occ.children) {
        assert.ok(child instanceof THREE.Mesh);
        const mat = child.material as THREE.Material;
        assert.ok(!mat.name.endsWith('-seen-through'), `${fullId} rider must not use window-mask seen-through material`);
      }

      // Parked / player-driven wagon removes the rider.
      assert.equal(syncCarOccupants(mesh, 5, false), true, `${fullId} should remove rider when no longer occupied`);
      assert.equal(mesh.getObjectByName('car-occupants'), undefined);
      detachCarOccupants(mesh);
      checkedWagons++;
    }
  }

  assert.ok(checkedWagons >= 60, `expected at least 60 traveling wagons, checked ${checkedWagons}`);
  assert.equal(checkedBaked, BAKED_RIDER_IDS.size, 'expected all baked-rider draft vehicles to be skipped');
});

test('articulated wagon attaches rider inside joint-cart-body so it turns with the cart', async () => {
  const cartGeo = new THREE.BoxGeometry(1.5, 1.0, 1.4).translate(-1.0, 0.8, 0);
  const horseGeo = new THREE.BoxGeometry(1.8, 1.5, 0.8).translate(1.0, 0.75, 0);
  const mat = new THREE.MeshStandardMaterial();
  const parts = [
    { geometry: cartGeo, material: mat },
    { geometry: horseGeo, material: mat, joint: 'joint-horse' },
  ];
  const origins = new Map([['joint-horse', new THREE.Vector3(0, 0.7, 0)]]);
  const joints = prepareVehicleJoints(parts, origins);

  const wagon = makeAmbientWagon('age-of-pyramids:egyptian-chariot', 'horse', 0.08);
  assembleVehicle(wagon, parts, joints, 0.08);

  const occ = await seatOccupants(wagon, 11);
  assert.ok(occ && occ.children.length > 0, 'articulated chariot should have a rider');
  assert.equal(occ.parent?.name, 'joint-cart-body', 'rider should be parented to joint-cart-body');

  wagon.updateMatrixWorld(true);
  const before = occ.children[0].getWorldPosition(new THREE.Vector3());
  wagon.userData.updateVehicleMotion(0.5, 0.35, 0.1);
  wagon.updateMatrixWorld(true);
  const after = occ.children[0].getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(after.z - before.z) > 1e-4, 'rider should swing laterally as joint-cart bends');
});

test('DLC service wagon waits for async body swap before mounting its rider', async () => {
  const wrapper = new THREE.Group();
  wrapper.name = 'dlc-service-fire';
  wrapper.scale.setScalar(0.9);
  wrapper.userData.vehicleModel = 'fire';
  wrapper.userData.dlcVehicleId = 'wild-west:water-tanker-wagon';
  wrapper.userData.draft = draftSpecOf({ id: 'wild-west:water-tanker-wagon', drawnBy: 'horse' });

  // While placeholder is showing (no isDlcVehicle child yet), do not mount or cache an empty group.
  assert.equal(syncCarOccupants(wrapper, 3, true), false);
  assert.equal(wrapper.userData.occupants, undefined);

  // Once the real GLB body arrives, the rider mounts cleanly.
  const body = new THREE.Group();
  body.name = 'dlc-service-wild-west:water-tanker-wagon';
  body.scale.setScalar(0.08 / 0.9);
  body.userData.isDlcVehicle = true;
  body.userData.dlcVehicleId = 'wild-west:water-tanker-wagon';
  body.userData.trafficScale = 0.08;
  body.userData.draft = wrapper.userData.draft;
  wrapper.add(body);

  const occ = await seatOccupants(wrapper, 3);
  assert.ok(occ && occ.children.length > 0, 'fire wagon should get a rider once its GLB body mounts');
  assert.equal(occ.parent, body);
});

test('custom unknown draft wagon uses geometric fallback seat inside its cart bounds', async () => {
  const wagon = makeAmbientWagon('custom-pack:frontier-cart', 'ox', 0.08);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 1.5), new THREE.MeshStandardMaterial());
  bed.position.set(-0.8, 0.9, 0);
  wagon.add(bed);

  const occ = await seatOccupants(wagon, 9);
  assert.ok(occ && occ.children.length > 0, 'unknown draft wagon should still get a rider');
  const seat = occ.children[0].position;
  assert.ok(seat.x > -2.0 && seat.x < 0.4, `fallback seat X (${seat.x}) should lie within the cart body`);
  assert.ok(seat.y >= 1.0 && seat.y <= 2.1, `fallback seat Y (${seat.y}) should be at a realistic height`);
});
