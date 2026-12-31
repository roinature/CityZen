import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE } from '@cityzen/shared';
registerHooks({ resolve(s, c, n) { return n(s.startsWith('.') && s.endsWith('.js') && c.parentURL?.includes('/client/src/') ? s.slice(0, -3) + '.ts' : s, c); } });

const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { BuildingInterior, fitFurnitureProp } = await import('../src/world/explore/BuildingInterior.ts');
const { FLOOR_PLANS } = await import('../src/world/floorplans/index.ts');
const { ZONE_PLANS } = await import('../src/world/floorplans/zoneShapes.ts');
const { EXPLORE_HUMAN_HEIGHT } = await import('../src/world/HumanScale.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
const newShot = (zoom = 1) => ({ position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false, zoom });

function makeWorld(entrance: any) {
  return {
    size: 100,
    surfaceAt: () => 'lot',
    onSidewalk: () => true,
    groundY: () => 0,
    shopOpen: () => true,
    obstacles: {
      hits: () => false,
      walkableTopAt: () => -Infinity,
      heightNear: () => -Infinity,
      entranceNear: () => entrance,
      entrance: () => entrance,
    },
    traffic: { nearestRideable: () => null, getCars: () => [], setPlayer() {} },
    boats: { nearestRideable: () => null },
  } as any;
}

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
    cameraCut: false, transitions: 0, indoorDt: 1 / 60,
    character: { walk() {}, group: fig, dispose() {} },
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

test('indoor camera stays rock-steady with zero oscillation near walls and corners', () => {
  const entrance = { key: 'shop-1', x: 10, z: 10, fx: 0, fz: 1, label: 'Clothes shop', name: 'Clothes shop', shop: 'clothes' as const };
  const world = makeWorld(entrance);
  const walker = makeWalker();

  // Step inside the shop.
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.indoors, true);

  const shot = newShot(1);
  walker.shot(0, shot);
  const entryDist = Math.hypot(
    shot.position.x - walker.x * CELL_SIZE,
    shot.position.z - walker.z * CELL_SIZE,
  );
  // Camera must sit at a comfortable distance, never crushed against the player's neck (< 0.25).
  assert.ok(entryDist >= 0.35 && entryDist <= 0.8, `expected comfortable indoor camera distance, got ${entryDist.toFixed(3)}`);

  // Walk forward, turn near the walls, and strafe/orbit over 120 frames: verify zero ping-pong oscillation
  // and zero hard popping into first-person.
  const distances: number[] = [];
  let prevDelta = 0;
  let signFlips = 0;
  for (let i = 0; i < 120; i++) {
    const turning = i >= 30 && i < 90;
    walker.update(1 / 60, { ...idle, forward: i < 40, left: turning, lookX: turning ? 2 : 0 }, world);
    walker.shot(0, shot);
    assert.equal(shot.rigid, false, 'indoor follow uses smooth easing after the initial entry cut');
    const dist = Math.hypot(
      shot.position.x - walker.x * CELL_SIZE,
      shot.position.z - walker.z * CELL_SIZE,
    );
    assert.ok(dist >= 0.35, `camera never collapses into player head (frame ${i}: ${dist.toFixed(3)})`);
    if (distances.length > 0) {
      const delta = dist - distances[distances.length - 1];
      assert.ok(Math.abs(delta) < 0.02, `frame-to-frame distance jump bounded (frame ${i}: ${delta.toFixed(4)})`);
      if (Math.abs(delta) > 1e-5 && Math.abs(prevDelta) > 1e-5 && Math.sign(delta) !== Math.sign(prevDelta)) {
        signFlips++;
      }
      if (Math.abs(delta) > 1e-5) prevDelta = delta;
    }
    distances.push(dist);
  }
  assert.equal(signFlips, 0, `expected zero camera distance ping-pong oscillations, got ${signFlips}`);
  walker.dispose();
});

test('indoor cutaway keeps follow ceilings solid, hides them overhead, and restores everything in eyes & on exit', () => {
  const interior = new BuildingInterior();
  const entrance = { key: 'shop-2', x: 10, z: 10, fx: 0, fz: 1, label: 'Clothes shop', name: 'Clothes shop', shop: 'clothes' as const };
  interior.enter(entrance);

  const entry = interior.entryPosition();
  const playerPos = new THREE.Vector3(entry.x * CELL_SIZE, interior.floor + 0.14, entry.z * CELL_SIZE);
  // Camera sits behind the front wall (+z side of the player, looking -z into the shop).
  const camPos = new THREE.Vector3(entry.x * CELL_SIZE, interior.floor + 0.36, (entry.z + 0.5) * CELL_SIZE);

  // Follow mode: ceilings stay solid, front/exit door wall between camera and player faded.
  interior.updateCutaway(camPos, playerPos, 'follow', 0);
  const ceilings = interior.group.children.filter(c => c.name === 'ceiling' || c.name === 'ceiling-light');
  assert.ok(ceilings.length > 0);
  assert.ok(ceilings.every(c => c.visible), 'ceilings remain visible while walking indoors');

  const exitDoor = interior.group.children.find(c => c.name === 'exit-door') as THREE.Mesh;
  assert.ok(exitDoor, 'exit door exists');
  const exitMat = exitDoor.material as THREE.MeshBasicMaterial;
  assert.ok(exitMat.transparent && exitMat.opacity < 0.3, `front exit wall between camera and player is faded (opacity=${exitMat.opacity})`);

  // Only the overhead floor-plan view removes the ceiling.
  interior.updateCutaway(camPos, playerPos, 'overhead', 0);
  assert.ok(ceilings.every(c => !c.visible), 'ceilings stay hidden in overhead cutaway mode');

  interior.updateCutaway(camPos, playerPos, 'follow', 0);
  assert.ok(ceilings.every(c => c.visible), 'returning from overhead restores the ceiling immediately');

  // First-person Eyes mode: ceilings and walls restored to 100% solid.
  interior.updateCutaway(playerPos, playerPos, 'eyes', 0);
  assert.ok(ceilings.every(c => c.visible), 'ceilings are visible in first-person eyes mode');
  assert.equal(exitMat.transparent, false);
  assert.equal(exitMat.opacity, 1);

  // Leaving restores cutaway, disables interior lights, and hides group.
  interior.updateCutaway(camPos, playerPos, 'follow', 0);
  interior.leave();
  assert.equal(interior.group.visible, false);
  assert.ok(ceilings.every(c => c.visible), 'ceilings reset on leave');
  const lights = interior.group.children.filter(c => c instanceof THREE.Light);
  assert.ok(lights.length >= 2, 'interior has balanced lighting');
  assert.ok(lights.every(l => !l.visible), 'all interior lights disabled on leave');
  interior.dispose();
});

test('apartment walking cameras stay below an opaque ceiling at every zoom and tilt', () => {
  const entrance = { key: 'apartment-ceiling', x: 10, z: 10, fx: 0, fz: 1, label: 'apartment' };
  const walker = makeWalker();
  walker.update(1 / 60, { ...idle, use: true }, makeWorld(entrance));
  const interior = walker.interior as InstanceType<typeof BuildingInterior>;
  const ceilings = interior.group.children.filter(c => c.name === 'ceiling') as THREE.Mesh[];
  assert.ok(ceilings.length > 0);

  for (const zoom of [0.65, 1, 2.2]) for (const pitch of [-1.1, -0.34, 0.25]) {
    walker.pitch = pitch;
    const shot = newShot(zoom);
    walker.shot(0, shot);
    assert.ok(shot.position.y <= interior.ceiling - 0.029 * CELL_SIZE,
      `follow camera stays below ceiling at zoom=${zoom}, pitch=${pitch}`);
    assert.ok(ceilings.every(c => c.visible && !(c.material as THREE.MeshBasicMaterial).transparent));
  }

  // The room shell must physically block a view up toward the city above.
  interior.group.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(
    new THREE.Vector3(walker.x * CELL_SIZE, interior.floor + 0.1, walker.z * CELL_SIZE),
    new THREE.Vector3(0, 1, 0),
  );
  assert.ok(ray.intersectObjects(ceilings).length > 0, 'apartment ceiling blocks the city overhead');
  walker.dispose();
});

test('entry/exit placement, outward exit orientation, indoor speed scaling, and multi-room prompts', () => {
  const plan = FLOOR_PLANS[BuildingType.POLICE_STATION]!;
  // Door normal faces south (+z -> fx=0, fz=1 -> outward yaw = -PI/2).
  const entrance = { key: 'police-1', x: 20, z: 20, fx: 0, fz: 1, label: 'Police station', name: 'Police station', floorPlan: plan };
  const world = makeWorld(entrance);
  const walker = makeWalker();
  walker.x = 20;
  walker.z = 20;
  walker.face(Math.PI / 2); // Facing north into the building door

  // Measure outdoor walk speed over 0.5s.
  for (let i = 0; i < 30; i++) walker.update(1 / 60, { ...idle, forward: true }, world);
  const outdoorSpeed = walker.v;
  walker.x = 20;
  walker.z = 20;
  walker.v = 0;

  // Enter building.
  const t0 = walker.indoorTransition;
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.indoors, true);
  assert.equal(walker.indoorTransition, t0 + 1, 'transition counter increments on entry');
  assert.ok(Math.abs(walker.yaw - Math.PI / 2) < 1e-6, 'spawns facing into the room');
  assert.ok(walker.indoorLocation?.includes('Police station'), `indoorLocation includes building name (${walker.indoorLocation})`);
  assert.ok(walker.prompt()?.includes('E: step outside'), `near exit door shows step outside prompt (${walker.prompt()})`);

  // Measure indoor walk speed over 0.5s: should be noticeably calmer than outdoors.
  for (let i = 0; i < 30; i++) walker.update(1 / 60, { ...idle, forward: true }, world);
  const indoorSpeed = walker.v;
  assert.ok(indoorSpeed > 0 && indoorSpeed < outdoorSpeed * 0.9,
    `indoor walk speed (${indoorSpeed.toFixed(3)}) is calmer than outdoor (${outdoorSpeed.toFixed(3)})`);

  // Walk back to exit door and step outside.
  walker.x = entrance.x;
  walker.z = entrance.z + 0.55;
  const t1 = walker.indoorTransition;
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.equal(walker.indoors, false);
  assert.equal(walker.indoorTransition, t1 + 1, 'transition counter increments on exit');
  // Outward normal (0, 1) -> atan2(-1, 0) = -PI/2 (facing away from door toward street).
  const expectedExitYaw = Math.atan2(-entrance.fz, entrance.fx);
  const yawDiff = Math.abs(Math.atan2(Math.sin(walker.yaw - expectedExitYaw), Math.cos(walker.yaw - expectedExitYaw)));
  assert.ok(yawDiff < 1e-6, `exits facing outward toward the street (got ${walker.yaw.toFixed(3)}, want ${expectedExitYaw.toFixed(3)})`);
  walker.dispose();
});

test('all three camera views (Behind, Eyes, Overhead) cycle cleanly indoors without clipping', () => {
  const entrance = { key: 'shop-3', x: 5, z: 5, fx: 0, fz: 1, label: 'Barber', name: 'Barber', shop: 'barber' as const };
  const world = makeWorld(entrance);
  const walker = makeWalker();
  walker.update(1 / 60, { ...idle, use: true }, world);
  assert.deepEqual([...walker.views], ['Behind', 'Eyes', 'Overhead']);

  const follow = newShot(1);
  const eyes = newShot(1);
  const overhead = newShot(1);
  walker.setView(0); walker.shot(0, follow);
  walker.setView(1); walker.shot(1, eyes);
  walker.setView(2); walker.shot(2, overhead);

  assert.ok(overhead.position.y > follow.position.y, 'overhead view sits higher than follow view');
  assert.ok(follow.position.y > eyes.position.y, 'follow view sits slightly higher than eye level for clear room sightlines');
  assert.equal(eyes.rigid, true, 'first-person view is rigid');
  walker.dispose();
});

test('interior furniture stays realistically proportioned to the explorer while indoor vehicles keep their size', () => {
  const house = ZONE_PLANS.find(p => p.id === 'house-l')!.plan;
  const props = house.floors[0].props.map(p => fitFurnitureProp({ ...p, model: p.model ?? '' }));
  const byModel = (m: string) => props.find(p => p.model === m)!;

  // Sofa, coffee table, bed, chair, sink and toilet are all well below the 1.87 m explorer's height.
  assert.ok(byModel('loungeDesignSofa').h < EXPLORE_HUMAN_HEIGHT * 0.55, 'sofa is waist-high, not head-high');
  assert.ok(byModel('tableCoffee').h < EXPLORE_HUMAN_HEIGHT * 0.3, 'coffee table sits at knee height');
  assert.ok(byModel('bedDouble').h < EXPLORE_HUMAN_HEIGHT * 0.4, 'bed stays realistic height');
  assert.ok(byModel('bookcaseOpenLow').h < EXPLORE_HUMAN_HEIGHT * 0.65, 'low bookcase stays below chest height');
  assert.ok(byModel('chair').h < EXPLORE_HUMAN_HEIGHT * 0.55, 'dining chair stays waist-high');
  assert.ok(byModel('toilet').h < EXPLORE_HUMAN_HEIGHT * 0.5, 'toilet stays realistic height');

  // Even an oversized prop definition is clamped down while preserving its aspect ratio.
  const oversized = fitFurnitureProp({ model: 'loungeDesignSofa', x: 0, z: 0, w: 0.28, d: 0.52, h: 0.16, yaw: Math.PI / 2 });
  assert.ok(oversized.h < EXPLORE_HUMAN_HEIGHT * 0.55 && oversized.d < 0.22);

  // Indoor fleet vehicles are not shrunk by the furniture clamp.
  const engine = fitFurnitureProp({ model: 'fire-truck', x: 0, z: 0, w: 0.28, d: 0.84, h: 0.24, yaw: -Math.PI / 2 });
  assert.equal(engine.h, 0.24);
});
