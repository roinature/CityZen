import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });

const { BuildingInterior, BAY_DOOR_HEIGHT } = await import('../src/world/explore/BuildingInterior.ts');
const { FLOOR_PLANS } = await import('../src/world/floorplans/index.ts');
const { EXPLORE_HUMAN_HEIGHT } = await import('../src/world/HumanScale.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

function station(type = BuildingType.FIRE_STATION) {
  const plan = FLOOR_PLANS[type]!;
  const interior = new BuildingInterior() as any;
  const entrance = { key: type, x: 5, z: 5, fx: 0, fz: 1, label: 'Fire Station', name: 'Fire Station', floorPlan: plan };
  interior.enter(entrance);
  return { interior, entrance, plan };
}

function truckOf(interior: any) {
  return interior.bay.trucks[0];
}

test('indoor fire engine towers over the explorer and fits through the open bay door', () => {
  for (const type of [BuildingType.FIRE_STATION, BuildingType.FIRE_HQ]) {
    const { interior } = station(type);
    assert.ok(interior.hasFireBay, type);
    const truck = truckOf(interior);
    const roof = truck.height;
    assert.ok(roof > EXPLORE_HUMAN_HEIGHT * 1.4, `roof ${roof} should tower over the ${EXPLORE_HUMAN_HEIGHT} explorer`);
    assert.ok(roof * 12 > 2.7 && roof * 12 < 3.3, `roof about 2.8 m, got ${roof * 12}`);
    assert.ok(truck.halfLength * 2 * 12 > 8, 'engine is over 8 m long');
    assert.ok(roof < BAY_DOOR_HEIGHT - 0.02, 'roof clears the bay door header');
    assert.ok(truck.halfWidth * 2 < interior.bay.doorWidth - 0.1, 'engine fits through the bay door width');
    assert.ok(roof < 0.34 - 0.04, 'clearance under the bay ceiling');
    // The street wall is cut open at the door: piers, not a solid wall across the opening.
    const names = interior.group.children.map((c: THREE.Object3D) => c.name);
    assert.ok(names.includes('bay-outside-sky'), 'daylight beyond the bay door');
    assert.ok(names.includes('engine-door'));
    interior.dispose();
  }
});

test('bay door rolls up when toggled and blocks the doorway while closed', () => {
  const { interior, entrance } = station();
  const bay = interior.bay;
  assert.equal(interior.bayDoorOpen, 0);
  assert.ok(interior.solids.includes(bay.doorSolid), 'closed door is solid');
  const panelY = bay.panels.map((p: any) => p.mesh.position.y);
  interior.toggleBayDoor();
  for (let i = 0; i < 60 * 3; i++) interior.updateBayDoor(1 / 60);
  assert.equal(interior.bayDoorOpen, 1);
  assert.ok(!interior.solids.includes(bay.doorSolid), 'open door no longer blocks');
  bay.panels.forEach((p: any, i: number) => assert.ok(p.mesh.position.y > panelY[i] + 0.1 || !p.mesh.visible, 'panels lift'));
  interior.toggleBayDoor();
  for (let i = 0; i < 60 * 3; i++) interior.updateBayDoor(1 / 60);
  assert.equal(interior.bayDoorOpen, 0);
  assert.ok(interior.solids.includes(bay.doorSolid));
  void entrance;
  interior.dispose();
});

test('driving the bay engine: closed door stops it, open door lets it drive out', () => {
  const { interior } = station();
  const truck = truckOf(interior);
  const drive = (steps: number) => {
    let result: string | null = null;
    for (let i = 0; i < steps && result !== 'out'; i++) {
      const pose = interior.truckPose(truck);
      const yaw = pose.yaw;
      result = interior.moveBayTruck(truck, pose.x + Math.cos(yaw) * 0.004, pose.z - Math.sin(yaw) * 0.004, yaw);
      if (result === 'door' || result === 'blocked') break;
    }
    return result;
  };
  assert.equal(drive(400), 'door', 'closed bay door stops the engine');
  interior.toggleBayDoor();
  for (let i = 0; i < 200; i++) interior.updateBayDoor(1 / 60);
  assert.equal(drive(400), 'out', 'open bay door lets the engine drive out');
  const exit = interior.bayExitPose();
  // Facing +z street: just outside the bay front, nose toward the street.
  assert.ok(Math.abs(exit.yaw - (-Math.PI / 2)) < 1e-6, `exit yaw ${exit.yaw}`);
  // Bay front (portal) is at plan z 0.4864, world z 4.972 for this entrance; the apron runs to the lot edge at 5.49.
  assert.ok(exit.z > 5.2 && exit.z < 5.49, `exit is on the apron outside the portal, z=${exit.z}`);
  assert.ok(Math.abs(exit.x - 5.623) < 1e-6, `exit centred on the bay, x=${exit.x}`);
  interior.dispose();
});

test('the driver climbs in on the left-hand side and can climb out again', () => {
  const { interior } = station();
  const truck = truckOf(interior);
  const seat = interior.driverSeat(truck);
  const pose = interior.truckPose(truck);
  // Nose points to +z, so the truck's left is +x.
  assert.ok(seat.x > pose.x, 'driver seat is on the left (+x) side');
  const spot = interior.driverDoorSpot(truck);
  assert.ok(spot.x > pose.x + truck.halfWidth, 'climb-out spot is beside the left door');
  assert.ok(!interior.blocked(spot.x, spot.z, 0.037), 'climb-out spot is walkable');
  interior.dispose();
});

function makeWalker() {
  const t = Object.create(WalkTraveller.prototype) as any;
  const fig = new THREE.Group();
  const object = new THREE.Group();
  object.add(new THREE.Group(), fig);
  Object.assign(t, {
    views: ['Behind', 'Eyes', 'Overhead'] as const,
    object,
    view: 0, v: 0, y: 0, vy: 0, ground: 0, airborne: false, pitch: -0.08, stride: 0, distance: 0, footPhase: 0,
    outside: null, exitFace: null, boarding: null, door: null, reach: null, bike: null, carDoor: null,
    gun: null, aim: 0, aimHold: 0, sprintBoost: 0, shotDue: false, cooldown: 0,
    cameraCut: false, transitions: 0, indoorDt: 1 / 60, bayDrive: null, handoff: null,
    character: { walk() {}, reset() {}, carPose() {}, group: fig, dispose() {} },
    ownsCharacter: false,
    interior: new BuildingInterior(),
    held: 0, jet: false, thrust: 0, jetpack: { update() {}, group: new THREE.Group(), dispose() {} },
    lift: 0, zoom: 1,
  });
  t.x = 10;
  t.z = 10;
  t.face(Math.PI / 2);
  return t;
}

test('walker boards the fire truck in the apparatus bay and drives out through the open door', () => {
  const plan = FLOOR_PLANS[BuildingType.FIRE_STATION]!;
  const entrance = { key: 'fs', x: 10, z: 10, fx: 0, fz: 1, label: 'fire station', name: 'Fire Station', floorPlan: plan };
  const world = {
    size: 100, surfaceAt: () => 'lot', onSidewalk: () => true, groundY: () => 0, shopOpen: () => true,
    obstacles: { hits: () => false, walkableTopAt: () => -Infinity, heightNear: () => -Infinity, entranceNear: () => entrance, entrance: () => entrance },
    traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
    boats: { nearestRideable: () => null },
  } as any;
  const walker = makeWalker();
  walker.x = 10; walker.z = 10; walker.face(Math.PI / 2);
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.indoors, true);
  const interior = walker.interior;
  const truck = interior.bay.trucks[0];
  // Stand beside the engine.
  const spot = interior.driverDoorSpot(truck);
  walker.x = spot.x; walker.z = spot.z;
  assert.match(walker.prompt(), /climb into fire truck/);
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.drivingBayTruck, true);
  const seat = interior.driverSeat(truck);
  assert.ok(seat.x > interior.truckPose(truck).x, 'seated on the left');
  // Drive forward with the door closed: stopped, with a reminder.
  for (let i = 0; i < 240; i++) walker.update(1 / 60, { ...idle, forward: true }, world);
  assert.equal(walker.handoff, null);
  assert.match(walker.prompt(), /Bay door closed/);
  // Climb out, then back in.
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.drivingBayTruck, false);
  assert.equal(walker.indoors, true);
  walker.x = spot.x; walker.z = spot.z;
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.drivingBayTruck, true);
  // Open the door from the cab with O, then drive out.
  walker.update(1 / 60, { ...idle, garage: true }, world);
  for (let i = 0; i < 200; i++) walker.update(1 / 60, idle, world);
  assert.equal(interior.bayDoorOpen, 1);
  for (let i = 0; i < 600 && !walker.handoff; i++) walker.update(1 / 60, { ...idle, forward: true }, world);
  assert.ok(walker.handoff, 'driving through the open door hands off to the street');
  assert.equal(walker.handoff.kind, 'drive');
  assert.equal(walker.handoff.fireTruck, true);
  assert.equal(walker.indoors, false, 'interior is left behind');
});
