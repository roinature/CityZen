import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BuildingType, buildingFootprint, type CityEmergency, type CityState, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { workerAssignments, vehicleCrewAssignments, MAX_WORKERS } = await import('../src/world/people/WorkerAssignments.ts');
const { workerMotion, advanceWorker, workerPosition, recallWorker, workerRouteLength, BOARDING_SECONDS } = await import('../src/world/people/WorkerMotion.ts');
const lot = (id: string, extra: Partial<PlacedBuilding> = {}): PlacedBuilding => ({
  id, type: BuildingType.POLICE_STATION, position: { x: 5, z: 5 }, placedBy: 'test', placedAt: 0, ...extra,
});
const incident = (kind: CityEmergency['kind'], extra: Partial<CityEmergency> = {}): CityEmergency => ({
  id: kind, kind, buildingId: 'target', position: { x: 5, z: 5 }, startedAtTick: 0, deadlineTick: 30, ...extra,
});
const city = (buildings: PlacedBuilding[], emergencies: CityEmergency[] = [], now = 100): CityState => ({
  buildings, emergencies, tick: 5, clock: { gameTimeMs: now, speed: 1 },
} as CityState);

test('workers deploy for active construction and arrived responders, and leave when jobs finish', () => {
  const b = lot('target', { construction: { start: 100, end: 200 } });
  assert.equal(workerAssignments(city([b], [], 99)).length, 0);
  assert.equal(workerAssignments(city([b], [], 100)).length, 2);
  assert.equal(workerAssignments(city([b], [], 200)).length, 0);
  const emergencies = ['fire', 'robbery', 'medical', 'sewage_overflow'].map(kind => incident(kind as CityEmergency['kind']));
  assert.equal(workerAssignments(city([lot('target')], emergencies)).length, 0, 'No crew before vehicle arrival');
  for (const e of emergencies) e.respondingAtTick = 0;
  const assignments = workerAssignments(city([lot('target')], emergencies));
  assert.deepEqual(assignments.map(a => a.role), ['fire', 'fire', 'police', 'police', 'medical', 'medical']);
  assert.equal(workerAssignments(city([], emergencies)).length, 0, 'Removed building has no crew');
  assert.equal(workerAssignments(city([lot('target')])).length, 0, 'Resolved incidents release their crew');
  assert.equal(new Set(assignments.map(a => a.id)).size, assignments.length);
});

test('crews stand outside building bounds, prefer the road side, and keep road crews on the verge', () => {
  const building = lot('target');
  const rect = buildingFootprint(building);
  const road = lot('road', { type: BuildingType.ROAD_STREET, position: { x: rect.x + rect.w, z: Math.floor(rect.z + rect.d / 2) } });
  const staff = workerAssignments(city([building, road], [incident('fire', { respondingAtTick: 1 })]));
  assert.ok(staff.every(a => a.x > rect.x + rect.w && Number.isFinite(a.yaw) && a.sidewalk));
  for (const a of staff) {
    assert.ok(a.startX > rect.x + rect.w, 'Approach remains outside the building');
    assert.ok(Math.floor(a.startZ) === Math.floor(a.z), 'Approach stays on the same frontage cell');
  }
  const work = { ...road, construction: { start: 0, end: 200 } };
  const crew = workerAssignments(city([work]));
  assert.ok(crew.every(a => a.z > road.position.z && a.z < road.position.z + 0.2));
});

test('workers walk to their job, perform work, then retrace the approach without sliding or overshooting', () => {
  const assignment = workerAssignments(city([lot('target', { construction: { start: 0, end: 200 } })]))[0];
  const motion = workerMotion(assignment);
  assert.equal(motion.phase, 'approaching');
  assert.equal(workerPosition(motion).x, assignment.startX);
  const length = Math.hypot(assignment.x - assignment.startX, assignment.z - assignment.startZ);
  const start = workerPosition(motion);
  assert.equal(advanceWorker(motion, 0), 0);
  assert.deepEqual(workerPosition(motion), start, 'Pause freezes movement');
  const firstStep = advanceWorker(motion, 1);
  assert.ok(firstStep > 0 && firstStep < length);
  const lastStep = advanceWorker(motion, 100);
  assert.ok(Math.abs(firstStep + lastStep - length) < 1e-8);
  assert.equal(motion.phase, 'working');
  assert.equal(workerPosition(motion).yaw, assignment.yaw);
  assert.equal(advanceWorker(motion, 2), 0);
  assert.equal(motion.workTime, 2);
  motion.phase = 'leaving';
  assert.ok(advanceWorker(motion, 1) > 0);
  advanceWorker(motion, 100);
  assert.equal(motion.phase, 'finished');
  assert.equal(workerPosition(motion).x, start.x);
  assert.equal(workerPosition(motion).z, start.z);
  assert.equal(advanceWorker(motion, 100), 0);
});

test('a cancelled approach turns back from its actual position', () => {
  const assignment = workerAssignments(city([lot('target', { construction: { start: 0, end: 200 } })]))[0];
  const motion = workerMotion(assignment);
  advanceWorker(motion, .4);
  const before = workerPosition(motion);
  motion.phase = 'leaving';
  const turning = workerPosition(motion);
  assert.equal(before.x, turning.x);
  assert.equal(before.z, turning.z);
  assert.ok(Math.abs(Math.cos(before.yaw - turning.yaw) + 1) < 1e-8);
  advanceWorker(motion, .4);
  assert.equal(motion.phase, 'finished');
});

test('short-lived road construction reaches its work phase before the segment finishes', () => {
  const assignment = workerAssignments(city([lot('road', {
    type: BuildingType.ROAD_STREET, construction: { start: 0, end: 3_600_000 },
  })]))[0];
  const motion = workerMotion(assignment);
  advanceWorker(motion, .5);
  assert.equal(motion.phase, 'working', 'One-second road jobs still show the work action');
});

test('vehicle crews exit on the incident side, follow a body-clearing route and return to the same cabin', () => {
  const building = lot('target');
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const vehicle = { id: 42, incidentId: 'fire', kind: 'fire' as const, x: 5.5, z: 4.5, yaw,
      halfWidth: .12, halfLength: .3, mesh: new THREE.Group() };
    const assignments = vehicleCrewAssignments(city([building], [incident('fire')]), vehicle);
    assert.equal(assignments.length, 2);
    for (const a of assignments) {
      assert.equal(a.vehicle!.id, 42);
      const across = (a.startX - vehicle.x) * Math.sin(yaw) + (a.startZ - vehicle.z) * Math.cos(yaw);
      assert.ok(Math.abs(across) > vehicle.halfWidth, 'Exit is outside the body');
      assert.equal(Math.sign(across), a.vehicle!.side);
      const motion = workerMotion(a);
      const start = workerPosition(motion);
      assert.equal(start.x, a.vehicle!.cabinX);
      assert.equal(start.z, a.vehicle!.cabinZ);
      assert.equal(motion.phase, 'disembarking');
      const paused = { ...motion };
      advanceWorker(motion, 0); assert.deepEqual(motion, paused);
      advanceWorker(motion, BOARDING_SECONDS + 1);
      assert.equal(motion.phase, 'approaching');
      advanceWorker(motion, 100);
      assert.equal(motion.phase, 'working');
      assert.ok(Math.abs(motion.distance - workerRouteLength(a)) < 1e-8);
      assert.ok(Math.hypot(workerPosition(motion).x - a.x, workerPosition(motion).z - a.z) < 1e-8);
      recallWorker(motion); advanceWorker(motion, 100);
      assert.equal(motion.phase, 'boarding', 'Reaching the door is not yet aboard');
      const atDoor = workerPosition(motion);
      assert.ok(Math.hypot(atDoor.x - a.startX, atDoor.z - a.startZ) < 1e-8);
      advanceWorker(motion, BOARDING_SECONDS);
      assert.equal(motion.phase, 'finished');
    }
    assert.notEqual(assignments[0].vehicle!.delay, assignments[1].vehicle!.delay, 'Crew use the doorway in sequence');
  }
});

test('recalling a partially disembarked crew reverses the transition without teleporting', () => {
  const vehicle = { id: 1, incidentId: 'medical', kind: 'ambulance' as const, x: 5.5, z: 4.5, yaw: 0,
    halfWidth: .12, halfLength: .3, mesh: new THREE.Group() };
  const a = vehicleCrewAssignments(city([lot('target')], [incident('medical')]), vehicle)[0];
  const motion = workerMotion(a);
  advanceWorker(motion, .25);
  const before = workerPosition(motion);
  recallWorker(motion);
  const after = workerPosition(motion);
  assert.ok(Math.hypot(before.x - after.x, before.z - after.z) < 1e-8);
  advanceWorker(motion, 1);
  assert.equal(motion.phase, 'finished');
});

test('crowded construction is bounded, deduplicated, gives incidents priority, and respects Transport view', () => {
  const sites = Array.from({ length: 100 }, (_, i) => lot(`site-${i}`, {
    position: { x: i * 3, z: 5 }, construction: { start: 0, end: 200 },
  }));
  const state = city([lot('target'), ...sites], [incident('medical', { respondingAtTick: 1 })]);
  const assignments = workerAssignments(state);
  assert.equal(assignments.length, MAX_WORKERS);
  assert.equal(assignments[0].role, 'medical');
  assert.deepEqual(workerAssignments(state, true), []);
  assert.equal(workerAssignments(city([sites[0], { ...sites[0], id: 'same-lot' }])).length, 2);
  assert.equal(workerAssignments(city([lot('rail', { type: BuildingType.RAIL_TRACK, construction: { start: 0, end: 200 } })]), true).length, 2);
});

for (const role of ['construction', 'fire', 'police', 'medical']) test(`${role} asset has a bound rig, visible geometry and working animations`, async () => {
  const bytes = await readFile(new URL(`../public/models/workers/${role}.glb`, import.meta.url));
  const loader = new GLTFLoader();
  loader.register(parser => {
    parser.loadTexture = async () => new THREE.Texture();
    return { name: 'node-textures' };
  });
  const { scene, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  assert.equal(scene.userData.role, role);
  assert.ok(scene.userData.height > 1.4 && scene.userData.height < 2.2);
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse(o => { if (o instanceof THREE.SkinnedMesh) meshes.push(o); });
  assert.ok(meshes.length > 0);
  assert.ok(meshes.every(m => m.geometry.getAttribute('skinWeight') && m.skeleton.bones.length > 40));
  assert.ok(scene.userData.stride_walk > 0);
  assert.ok(['tool-work', 'hose', 'radio', 'treatment'].includes(scene.userData.work_action));
  for (const name of ['idle', 'walk', 'work']) {
    const clip = THREE.AnimationClip.findByName(animations, name)!;
    assert.ok(clip && clip.duration > 0 && clip.tracks.length > 20);
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    for (const time of [0, clip.duration / 2, clip.duration]) {
      mixer.setTime(time);
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(scene, true);
      assert.ok(Number.isFinite(box.min.y) && box.max.y - box.min.y > (role === 'medical' && name === 'work' ? .6 : 1.3));
      assert.ok(Math.abs(box.min.y) < 0.09, `${name}: feet grounded, y=${box.min.y}`);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
  }
});
