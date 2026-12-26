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
  PARACHUTE_MIN_BAILOUT_ALTITUDE,
  ParachuteCanopy,
} = await import('../src/world/explore/Parachute.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { BuildingInterior } = await import('../src/world/explore/BuildingInterior.ts');
const { EXPLORE_MODES, FREEFALL_CONTROLS, PARACHUTE_CONTROLS } = await import('../src/world/explore/ExploreMode.ts');

const idle = {
  forward: false, back: false, left: false, right: false,
  action: false, shift: false, throttleUp: false, throttleDown: false,
  use: false, lookX: 0, lookY: 0,
};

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
  const skyCalls: Array<{ mode: string | null; bank: number }> = [];
  Object.assign(t, {
    views: ['Behind', 'Eyes', 'Overhead'] as const,
    object,
    view: 0, v: 0, y: 0, vy: 0, ground: 0, airborne: false, pitch: -0.08, stride: 0, distance: 0, footPhase: 0,
    outside: null, exitFace: null, boarding: null, door: null, reach: null, bike: null, plane: null, carDoor: null,
    gun: null, aim: 0, aimHold: 0, sprintBoost: 0, shotDue: false, cooldown: 0,
    cameraCut: false, transitions: 0, indoorDt: 1 / 60,
    character: {
      walk() {},
      skydivingPose(mode: string | null, bank = 0) { skyCalls.push({ mode, bank }); },
      group: fig,
      dispose() {},
    },
    skyCalls,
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

test('Ctrl Controls screen registers flight-sim plane controls, throttle, freefall, and parachute controls', () => {
  const planeControls = EXPLORE_MODES.plane.controls;
  assert.ok(planeControls.some(([k, a]) => k.includes('↓') && a.toLowerCase().includes('up')), 'plane controls list Down pulling nose up');
  assert.ok(planeControls.some(([k, a]) => k.includes('↑') && a.toLowerCase().includes('down')), 'plane controls list Up pitching nose down');
  assert.ok(planeControls.some(([, a]) => a.toLowerCase().includes('thruster up')), 'plane controls list thruster up');
  assert.ok(planeControls.some(([, a]) => a.toLowerCase().includes('thruster down')), 'plane controls list thruster down');
  assert.ok(FREEFALL_CONTROLS.some(([k, a]) => k === 'Space' && a.toLowerCase().includes('open parachute')), 'freefall controls list Space to open parachute');
  assert.ok(PARACHUTE_CONTROLS.some(([, a]) => a.toLowerCase().includes('steer canopy')), 'parachute controls list canopy steering');
});

test('airport collision allows walking freely onto tarmac, apron, runway and up to parked planes while blocking buildings', () => {
  const root = new THREE.Group();
  root.position.set(30 * CELL_SIZE, 0, 30 * CELL_SIZE);
  const airport = new THREE.Group();
  airport.name = 'forma-airport';
  airport.userData.collisionParts = airportCollisionParts(0);
  airport.scale.setScalar(METRES_TO_TILES * CELL_SIZE);
  airport.position.y = AIRPORT_LIFT * CELL_SIZE;
  const dummy = new THREE.Mesh(new THREE.BoxGeometry(120, 22, 84), new THREE.MeshBasicMaterial());
  airport.add(dummy);
  root.add(airport);

  const boxes = modelObstacles(root);
  const map = new ObstacleMap(80, boxes);

  const apronX = 30;
  const apronZ = 30 + 6 * METRES_TO_TILES;
  assert.equal(map.hits(apronX, apronZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'open tarmac apron is walkable');
  assert.ok(map.walkableTopAt(apronX, apronZ, 0.1) > 0.02, 'apron registers as a walkable surface');

  const runwayZ = 30 + 30 * METRES_TO_TILES;
  assert.equal(map.hits(30, runwayZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'runway is walkable');

  const stand0X = 30 - 38 * METRES_TO_TILES;
  const stand0Z = 30 + 1 * METRES_TO_TILES;
  assert.equal(map.hits(stand0X, stand0Z, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'can walk right up to parked plane at stand 0');

  const terminalZ = 30 - 24 * METRES_TO_TILES;
  assert.equal(map.hits(30, terminalZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), true, 'terminal building still blocks walking through walls');

  const fuelX = 30 + 50.8 * METRES_TO_TILES;
  const fuelZ = 30 - 8 * METRES_TO_TILES;
  assert.equal(map.hits(fuelX, fuelZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), true, 'individual fuel truck blocks walking through it');
  assert.equal(map.hits(fuelX - 3 * METRES_TO_TILES, fuelZ, 0.04, 0.04, 0.04 + EXPLORE_HUMAN_HEIGHT), false, 'apron beside fuel truck is open');
});

test('man-to-machine scale: fuel trucks are human-proportioned and airliners tower realistically over them', () => {
  const fuelHeightWorld = AIRPORT_FUEL_TRUCK_HEIGHT_M * METRES_TO_TILES;
  const fuelRatio = fuelHeightWorld / EXPLORE_HUMAN_HEIGHT;
  assert.ok(fuelRatio >= 0.75 && fuelRatio <= 1.2, `fuel truck height ratio vs player (${fuelRatio.toFixed(2)}x) should be realistic (~0.8-1.2x)`);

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

test('PlaneTraveller uses dedicated thruster control and flight-sim inverted pitch (Down pulls up, Up pitches nose down)', () => {
  const world = makeWorld();
  const store = new LandedPlaneStore();
  const plane = new PlaneTraveller({ kind: 'airliner', livery: 0x0f7a5c, airportId: 'ap-1', standIndex: 0 });
  plane.board(world, { kind: 'airliner', livery: 0x0f7a5c, x: 30, z: 30, y: 0.02, yaw: 0 });

  assert.equal(plane.airborne, false);
  assert.equal(plane.throttle, 0);

  // Spool thruster up with throttleUp and pull Down (back: true) to rotate & lift off!
  for (let i = 0; i < 90; i++) {
    plane.update(1 / 30, { ...idle, throttleUp: true, back: plane.v >= PLANE_LIFTOFF_SPEED }, world);
  }
  assert.equal(plane.airborne, true, 'plane lifts off when pulling Down at speed');
  assert.ok(plane.throttle > 0.9, 'thruster spooled up toward 100%');
  assert.ok(plane.altitude > PLANE_GEAR_HEIGHT, 'plane climbed above gear retract height');

  // Releasing throttle keys holds the thruster setting (real throttle lever behavior).
  const heldThr = plane.throttle;
  for (let i = 0; i < 15; i++) plane.update(1 / 30, idle, world);
  assert.ok(Math.abs(plane.throttle - heldThr) < 1e-4, 'throttle lever holds setting when keys released');

  // Pressing Up (forward: true) pitches nose DOWN and descends!
  const altBeforeDive = plane.altitude;
  for (let i = 0; i < 20; i++) plane.update(1 / 30, { ...idle, forward: true }, world);
  assert.ok(plane.pitch < -0.1, 'Up (W / ArrowUp) pitches nose DOWN');
  assert.ok(plane.altitude < altBeforeDive, 'pitching nose down loses altitude');

  // Pressing Down (back: true) pitches nose UP and climbs!
  const altBeforeClimb = plane.altitude;
  for (let i = 0; i < 25; i++) plane.update(1 / 30, { ...idle, back: true }, world);
  assert.ok(plane.pitch > 0.1, 'Down (S / ArrowDown) pitches nose UP');
  assert.ok(plane.altitude > altBeforeClimb, 'pitching nose up gains altitude');

  // Decreasing throttle slows airspeed and lets the plane descend to land smoothly.
  const speedHigh = plane.v;
  for (let i = 0; i < 45; i++) plane.update(1 / 30, { ...idle, throttleDown: true }, world);
  assert.ok(plane.throttle < 0.15, 'throttleDown spools thruster down');
  assert.ok(plane.v < speedHigh, 'lower throttle slows airspeed');

  for (let i = 0; i < 300 && plane.airborne; i++) {
    plane.update(1 / 30, { ...idle, throttleDown: true, forward: true }, world);
  }
  assert.equal(plane.airborne, false, 'plane touches down smoothly onto the ground');

  // Brake to a stop and step out.
  for (let i = 0; i < 60; i++) plane.update(1 / 30, { ...idle, throttleDown: true }, world);
  assert.equal(plane.canStepOut, true);
  plane.update(1 / 30, { ...idle, use: true }, world);
  assert.equal(plane.handoff?.kind, 'walk');

  const id = store.park({ kind: plane.planeKind, livery: plane.livery, x: plane.x, z: plane.z, y: plane.y, yaw: plane.yaw });
  assert.ok(store.nearest(plane.x + 0.2, plane.z, 1.25)?.landedId === id);
  plane.dispose();
  store.clear();
});

test('skydiving starts in true horizontal freefall and only opens the parafoil when the player presses Space', () => {
  const world = makeWorld();
  const plane = new PlaneTraveller({ kind: 'jetliner', livery: 0xc23a22 });
  plane.place(world, 30, 30, false, { yaw: 0, y: 12.0 });
  assert.ok(plane.altitude >= PARACHUTE_MIN_BAILOUT_ALTITUDE);

  plane.update(1 / 30, { ...idle, use: true }, world);
  assert.ok(plane.handoff?.parachute);

  const walker = makeWalker();
  const p = plane.handoff!.parachute!;
  walker.startParachute(world, plane.handoff!.x, plane.handoff!.z, p.y, p.vx, p.vz, p.yaw);
  assert.equal(walker.parachuting, true);
  assert.equal(walker.parachuteDeployed, false, 'starts in freefall, NOT auto-opened');
  assert.ok(walker.prompt().includes('Space: Open parachute'), 'prompts player to press Space to open parachute');

  // Stay in freefall for 2 full seconds without pressing Space — chute must NOT auto-open!
  for (let i = 0; i < 60; i++) {
    walker.update(1 / 30, { ...idle, forward: true, left: true }, world);
  }
  assert.equal(walker.parachuting, true);
  assert.equal(walker.parachuteDeployed, false, 'parachute never auto-opens during freefall');
  assert.equal(walker.skyCalls.at(-1)?.mode, 'freefall', 'body stays in horizontal spread-eagle freefall pose');

  // Now the player presses Space to pull the ripcord!
  walker.update(1 / 30, { ...idle, action: true }, world);
  assert.equal(walker.parachuteDeployed, true, 'Space opens the parachute');

  const deployFrames = Math.ceil((PARACHUTE_DEPLOY_SECONDS + 0.3) * 30);
  for (let i = 0; i < deployFrames; i++) {
    walker.update(1 / 30, { ...idle, forward: true, left: true }, world);
  }
  assert.equal(walker.skyCalls.at(-1)?.mode, 'canopy', 'body switches to upright harness hang pose under canopy');
  assert.ok(Math.abs(walker.vy - (-PARACHUTE_DESCENT_SPEED)) < 0.15, 'vertical speed stabilizes to gentle parafoil glide');

  // Glide all the way to touchdown.
  for (let i = 0; i < 900 && walker.parachuting; i++) {
    walker.update(1 / 30, idle, world);
  }
  assert.equal(walker.parachuting, false, 'touchdown exits parachute state cleanly');
  assert.equal(walker.skyCalls.at(-1)?.mode, null, 'resets skydiving pose cleanly on touchdown');

  plane.dispose();
  walker.parachuteCanopy.dispose();
});

test('PlaneTraveller and FlyTraveller keep their world position aligned after crossing a city border (rebase)', async () => {
  const { FlyTraveller } = await import('../src/world/explore/FlyTraveller.ts');
  const world = makeWorld();
  const dx = 100;
  const dz = 0;
  const shift = new THREE.Vector3(dx * CELL_SIZE, 0, dz * CELL_SIZE);

  // PlaneTraveller: cross border at x = 102, rebase by dx = 100, then update.
  const plane = new PlaneTraveller({ kind: 'airliner', livery: 0x0f7a5c });
  plane.place(world, 102, 40, false, { yaw: 0, y: 10 });
  plane.x -= dx;
  plane.z -= dz;
  plane.object.position.sub(shift);
  plane.object.updateMatrixWorld(true);
  const craftBefore = new THREE.Vector3();
  plane.object.children[0].getWorldPosition(craftBefore);
  assert.ok(Math.abs(craftBefore.x - plane.x * CELL_SIZE) < 1e-4, 'plane stays at rebased X immediately on rebase');

  plane.update(1 / 30, idle, world);
  plane.object.updateMatrixWorld(true);
  const craftAfter = new THREE.Vector3();
  plane.object.children[0].getWorldPosition(craftAfter);
  assert.ok(Math.abs(craftAfter.x - plane.x * CELL_SIZE) < 1e-4, 'plane does not double-shift after update');
  assert.ok(Math.abs(craftAfter.y - plane.y) < 1e-4, 'plane stays at its altitude after update');
  plane.dispose();

  // FlyTraveller: same border rebase check.
  const heli = new FlyTraveller('scout');
  heli.place(world, 102, 40, false, { yaw: 0, y: 8 });
  heli.x -= dx;
  heli.z -= dz;
  heli.object.position.sub(shift);
  heli.update(1 / 30, idle, world);
  heli.object.updateMatrixWorld(true);
  const heliAfter = new THREE.Vector3();
  heli.object.children[0].getWorldPosition(heliAfter);
  assert.ok(Math.abs(heliAfter.x - heli.x * CELL_SIZE) < 1e-4, 'helicopter does not double-shift after rebase');
  heli.dispose();

  // LandedPlaneStore: parked and gliding planes shift with the rebase.
  const store = new LandedPlaneStore();
  store.park({ kind: 'airliner', livery: 0x0f7a5c, x: 105, z: 40, y: 0.02, yaw: 0 });
  store.shift(dx, dz);
  assert.ok(store.nearest(5, 40, 0.5), 'parked plane is found at rebased coordinates');
  assert.equal(store.nearest(105, 40, 0.5), null, 'parked plane is no longer at old coordinates');
  store.clear();
});
