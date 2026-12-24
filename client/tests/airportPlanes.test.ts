import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });

const {
  AIRPORT_AIRCRAFT_DIMENSIONS_M,
  AIRPORT_FUEL_TRUCK_HEIGHT_M,
  AIRPORT_LIFT,
  METRES_TO_TILES,
  airportCollisionParts,
} = await import('../src/world/Airport.ts');
const { EXPLORE_HUMAN_HEIGHT } = await import('../src/world/HumanScale.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { modelObstacles } = await import('../src/world/ServiceModels.ts');
const {
  LandedPlaneStore,
  PLANE_GEAR_HEIGHT,
  PLANE_LIFTOFF_SPEED,
  PlaneTraveller,
} = await import('../src/world/explore/PlaneTraveller.ts');
const {
  PARACHUTE_DEPLOY_SECONDS,
  PARACHUTE_DESCENT_SPEED,
  PARACHUTE_FREEFALL_SECONDS,
  PARACHUTE_MIN_BAILOUT_ALTITUDE,
  ParachuteCanopy,
} = await import('../src/world/explore/Parachute.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { BuildingInterior } = await import('../src/world/explore/BuildingInterior.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };

function makeWorld(opts?: { nearestPlane?: () => any; surfaceAt?: (x: number, z: number) => string; groundY?: (x: number, z: number) => number; obstacles?: any }) {
  return {
    size: 100,
    surfaceAt: opts?.surfaceAt ?? (() => 'ground'),
    onSidewalk: () => false,
    groundY: opts?.groundY ?? (() => 0.02),
    shopOpen: () => true,
    nearestPlane: opts?.nearestPlane ?? (() => null),
    onFootstep: () => {},
    obstacles: opts?.obstacles ?? {
      hits: () => false,
      walkableTopAt: () => -Infinity,
      heightNear: () => 0,
      entranceNear: () => null,
      entrance: () => null,
    },
    traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
    boats: { nearestRideable: () => null },
  } as any;
}

function makeWalker() {
  const t = Object.create(WalkTraveller.prototype) as any;
  const fig = new THREE.Group();
  const object = new THREE.Group();
  const canopy = new ParachuteCanopy();
  object.add(new THREE.Group(), fig, canopy.group);
  Object.assign(t, {
    views: ['Behind', 'Eyes', 'Overhead'] as const,
    object,
    view: 0, v: 0, y: 0, vy: 0, ground: 0, airborne: false, pitch: -0.08, stride: 0, distance: 0, footPhase: 0,
    outside: null, exitFace: null, boarding: null, door: null, reach: null, bike: null, plane: null, carDoor: null,
    gun: null, aim: 0, aimHold: 0, sprintBoost: 0, shotDue: false, cooldown: 0,
    cameraCut: false, transitions: 0, indoorDt: 1 / 60,
    character: { walk() {}, group: fig, dispose() {} },
    ownsCharacter: false,
    interior: new BuildingInterior(),
    held: 0, jet: false, thrust: 0, jetpack: { update() {}, group: new THREE.Group(), dispose() {} },
    parachuteCanopy: canopy,
    parachuteState: null,
    lift: 0, zoom: 1,
    handoff: null,
  });
  t.x = 20;
  t.z = 20;
  t.face(0);
  return t;
}

test('airport collision allows walking freely onto tarmac, apron, runway and up to parked planes while blocking buildings', () => {
  const root = new THREE.Group();
  root.position.set(30 * CELL_SIZE, 0, 30 * CELL_SIZE);
  const airport = new THREE.Group();
  airport.name = 'forma-airport';
  airport.userData.collisionParts = airportCollisionParts(0);
  airport.scale.setScalar(METRES_TO_TILES * CELL_SIZE);
  airport.position.y = AIRPORT_LIFT * CELL_SIZE;
  // Add a huge dummy mesh spanning the lot to prove modelObstacles uses collisionParts instead of walling off the apron.
  const dummy = new THREE.Mesh(new THREE.BoxGeometry(120, 22, 84), new THREE.MeshBasicMaterial());
  airport.add(dummy);
  root.add(airport);

  const boxes = modelObstacles(root);
  const map = new ObstacleMap(80, boxes);

  // Open tarmac apron right in front of the gates (x = 0, z = 6 m in airport space -> cell (30, 30.5)) is walkable and NOT blocked!
  const apronX = 30;
  const apronZ = 30 + 6 * METRES_TO_TILES;
  assert.equal(map.hits(apronX, apronZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'open tarmac apron is walkable');
  assert.ok(map.walkableTopAt(apronX, apronZ, 0.1) > 0.02, 'apron registers as a walkable surface');

  // Runway (z = +30 m -> cell z = 32.5) is walkable and NOT blocked!
  const runwayZ = 30 + 30 * METRES_TO_TILES;
  assert.equal(map.hits(30, runwayZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'runway is walkable');

  // Parked plane stand 0 (x = -38 m, z = 1 m) is reachable on foot!
  const stand0X = 30 - 38 * METRES_TO_TILES;
  const stand0Z = 30 + 1 * METRES_TO_TILES;
  assert.equal(map.hits(stand0X, stand0Z, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'can walk right up to parked plane at stand 0');

  // Solid terminal hall (x = 0, z = -24 m -> cell z = 28) IS blocked!
  const terminalZ = 30 - 24 * METRES_TO_TILES;
  assert.equal(map.hits(30, terminalZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), true, 'terminal building still blocks walking through walls');

  // Individual parked fuel truck (x = 50.8 m, z = -8 m) blocks walking through the truck itself, while space beside it is open.
  const fuelX = 30 + 50.8 * METRES_TO_TILES;
  const fuelZ = 30 - 8 * METRES_TO_TILES;
  assert.equal(map.hits(fuelX, fuelZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), true, 'individual fuel truck blocks walking through it');
  assert.equal(map.hits(fuelX - 3 * METRES_TO_TILES, fuelZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'apron beside fuel truck is open');
});

test('man-to-machine scale: fuel trucks are human-proportioned and airliners tower realistically over them', () => {
  const fuelHeightWorld = AIRPORT_FUEL_TRUCK_HEIGHT_M * METRES_TO_TILES;
  const fuelRatio = fuelHeightWorld / EXPLORE_HUMAN_HEIGHT;
  assert.ok(fuelRatio >= 0.75 && fuelRatio <= 1.2, `fuel truck height ratio vs player (${fuelRatio.toFixed(2)}x) should be realistic (~0.8-1.2x), not towering`);

  const airlinerHeightWorld = AIRPORT_AIRCRAFT_DIMENSIONS_M.airliner.height * METRES_TO_TILES;
  const airlinerRatio = airlinerHeightWorld / EXPLORE_HUMAN_HEIGHT;
  assert.ok(airlinerRatio >= 2.4 && airlinerRatio <= 3.6, `airliner height ratio vs player (${airlinerRatio.toFixed(2)}x) should be realistic (~2.5-3.5x)`);
  assert.ok(airlinerHeightWorld > fuelHeightWorld * 2.5, 'airliner should tower clearly above the ramp fuel truck');
});

test('walking near a parked plane shows board prompt and pressing E hands off to PlaneTraveller', () => {
  const parkedPlane = { kind: 'airliner' as const, livery: 0x0f7a5c, x: 20.4, z: 20, y: 0.036, yaw: 0, airportId: 'ap-1', standIndex: 2 };
  const world = makeWorld({ nearestPlane: () => parkedPlane });
  const walker = makeWalker();

  walker.update(1 / 60, idle, world);
  assert.equal(walker.prompt(), 'E: fly this plane');

  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.ok(walker.handoff, 'pressing E creates a handoff');
  assert.equal(walker.handoff.kind, 'plane');
  assert.equal(walker.handoff.plane, parkedPlane);
});

test('PlaneTraveller taxis, takes off, climbs, banks, retracts gear, lands, and leaves plane re-boardable', () => {
  const world = makeWorld();
  const store = new LandedPlaneStore();
  const plane = new PlaneTraveller({ kind: 'airliner', livery: 0x0f7a5c, airportId: 'ap-1', standIndex: 0 });
  plane.board(world, { kind: 'airliner', livery: 0x0f7a5c, x: 30, z: 30, y: 0.02, yaw: 0 });

  assert.equal(plane.airborne, false);
  assert.equal(plane.canStepOut, true);

  // Accelerate down the runway and lift off with Space.
  for (let i = 0; i < 90; i++) {
    plane.update(1 / 30, { ...idle, forward: true, action: plane.v >= PLANE_LIFTOFF_SPEED }, world);
  }
  assert.equal(plane.airborne, true, 'plane lifts off into the air');
  assert.ok(plane.altitude > PLANE_GEAR_HEIGHT, `plane climbs above gear retract height (${plane.altitude.toFixed(2)})`);

  // Bank left and verify heading turns.
  const yawBefore = plane.yaw;
  for (let i = 0; i < 30; i++) {
    plane.update(1 / 30, { ...idle, forward: true, left: true }, world);
  }
  assert.ok(plane.yaw > yawBefore + 0.1, 'banking left turns the plane');

  // Descend and touch down smoothly on flat ground.
  for (let i = 0; i < 300 && plane.airborne; i++) {
    plane.update(1 / 30, { ...idle, back: true, shift: true }, world);
  }
  assert.equal(plane.airborne, false, 'plane touches down smoothly onto the ground');

  // Brake to a stop and press E to step out.
  for (let i = 0; i < 60; i++) {
    plane.update(1 / 30, { ...idle, back: true }, world);
  }
  assert.equal(plane.canStepOut, true, 'can step out once slowed on ground');
  plane.update(1 / 30, { ...idle, use: true }, world);
  assert.equal(plane.handoff?.kind, 'walk');
  assert.equal(plane.handoff?.parachute, undefined, 'ground exit does not trigger parachute');

  // Park in LandedPlaneStore and verify it is re-boardable.
  const id = store.park({ kind: plane.planeKind, livery: plane.livery, x: plane.x, z: plane.z, y: plane.y, yaw: plane.yaw });
  const found = store.nearest(plane.x + 0.2, plane.z, 1.25);
  assert.ok(found && found.landedId === id, 'landed plane is parked and re-boardable');
  assert.equal(store.take(id), true);
  assert.equal(store.count(), 0);

  plane.dispose();
  store.clear();
});

test('mid-flight E triggers parachute bailout -> canopy deploys -> steered glide -> touchdown resumes walking', () => {
  const world = makeWorld();
  const plane = new PlaneTraveller({ kind: 'jetliner', livery: 0xc23a22 });
  plane.place(world, 30, 30, false, { yaw: 0, y: 2.5 });
  assert.equal(plane.airborne, true);
  assert.ok(plane.altitude >= PARACHUTE_MIN_BAILOUT_ALTITUDE);
  assert.equal(plane.canBailout, true);

  plane.update(1 / 30, { ...idle, use: true }, world);
  assert.equal(plane.handoff?.kind, 'walk');
  assert.ok(plane.handoff?.parachute, 'mid-air exit includes parachute handoff payload');

  const walker = makeWalker();
  const p = plane.handoff!.parachute!;
  walker.startParachute(world, plane.handoff!.x, plane.handoff!.z, p.y, p.vx, p.vz, p.yaw);
  assert.equal(walker.parachuting, true);
  assert.equal(walker.parachuteDeployed, false, 'starts in brief freefall before canopy pops');
  assert.equal(walker.parachuteCanopy.group.visible, false);

  // Advance past freefall + canopy deploy.
  const deployFrames = Math.ceil((PARACHUTE_FREEFALL_SECONDS + PARACHUTE_DEPLOY_SECONDS + 0.2) * 30);
  for (let i = 0; i < deployFrames; i++) {
    walker.update(1 / 30, { ...idle, forward: true, left: true }, world);
  }
  assert.equal(walker.parachuting, true);
  assert.equal(walker.parachuteDeployed, true, 'canopy pops open after brief freefall');
  assert.equal(walker.parachuteCanopy.group.visible, true, '3D parachute canopy is visible');
  assert.ok(Math.abs(walker.vy - (-PARACHUTE_DESCENT_SPEED)) < 0.15, 'vertical speed stabilizes to gentle parachute descent');
  assert.ok(walker.yaw > 0.1, 'player can steer the parachute glide');

  // Glide all the way to touchdown.
  for (let i = 0; i < 400 && walker.parachuting; i++) {
    walker.update(1 / 30, idle, world);
  }
  assert.equal(walker.parachuting, false, 'touchdown exits parachute state cleanly');
  assert.equal(walker.parachuteCanopy.group.visible, false, 'canopy folds away on touchdown');
  assert.equal(walker.airborne, false, 'player is standing on the ground after landing');

  plane.dispose();
  walker.parachuteCanopy.dispose();
});
