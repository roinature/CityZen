import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, isRoad } from '@cityzen/shared';
import type { ExploreWorld } from '../src/world/explore/ExploreWorld.ts';
import type { TrainCarHull } from '../src/world/TrainManager.ts';
import type { KnockableSet, PropItem } from '../src/world/KnockableProps.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};

const { ObstacleMap, STEP_HEIGHT } = await import('../src/world/explore/ObstacleMap.ts');
const { modelObstacles, createServiceModel } = await import('../src/world/ServiceModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { KnockedProps } = await import('../src/world/KnockableProps.ts');
const { StreetFurniture } = await import('../src/world/StreetFurniture.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { CarManager } = await import('../src/world/CarManager.ts');
const { Crowd, makeRandom } = await import('../src/world/people/Crowd.ts');
const { SidewalkGraph } = await import('../src/world/people/SidewalkGraph.ts');
const { MAX_ARTICULATION_ANGLE, trailerWorldPose } = await import('../src/world/ArticulatedTrailer.ts');
const { DAF_HITCH_LOCAL_X, DAF_TRAILER_CENTER_RAW, DAF_TRAILER_WHEELBASE_RAW, DAF_TRUCK_SCALE } = await import('../src/world/DafTruck.ts');

function roadMapOf(buildings: readonly any[]) {
  return indexRoads(buildings);
}

const idleInput = {
  forward: false, back: false, left: false, right: false,
  shift: false, crouch: false, action: false, use: false,
  aim: false, fire: false, reload: false,
  lookX: 0, lookY: 0, zoom: 0,
};

function makeMockWorld(overrides: Partial<ExploreWorld> = {}): ExploreWorld {
  const obstacles = new ObstacleMap(32, []);
  return {
    state: { id: 'test-city', name: 'Test', grid: [], buildings: [] } as any,
    obstacles,
    traffic: {
      getCars: () => [],
      nearestRideable: () => null,
      canBoard: () => false,
      hasDriver: () => false,
      takeControl: () => false,
      isControlled: () => false,
      syncControlled: () => {},
      parkControlled: () => {},
      spawnDrivenFireTruck: () => { throw new Error('unused'); },
      spawnParkedVehicle: () => { throw new Error('unused'); },
      setPlayer: () => {},
      motionOf: () => ({ vx: 0, vz: 0, spin: 0 }),
      knock: () => false,
      setRiding: () => {},
      getRiding: () => null,
    },
    boats: {
      getHulls: () => [],
      dockedVesselObstacles: () => null,
      nearestRideable: () => null,
    } as any,
    trains: {
      nearestTrain: () => null,
      callTrain: () => null,
      setRiding: () => {},
      getRide: () => null,
      carPose: () => null,
      getTrainMarkers: () => [],
      getCarHulls: () => [],
      hasNetwork: () => false,
    },
    surfaceAt: (x: number, z: number) => (x < 0 || z < 0 || x >= 32 || z >= 32 ? 'outside' : 'road'),
    isWater: () => false,
    shoreDistance: () => 0,
    groundY: () => 0.02,
    onSidewalk: () => false,
    typeAt: () => undefined,
    roadSpeedAt: () => 1,
    doors: () => [],
    shopDoors: () => [],
    shopOpen: () => true,
    nearestPlane: () => null,
    hour: 12,
    grid: [],
    size: 32,
    ...overrides,
  } as unknown as ExploreWorld;
}

// ---------------------------------------------------------------------------
// 1. Elevated service-building canopies, gantries & turbine blades
// ---------------------------------------------------------------------------
test('modelObstacles sets bottom on elevated meshes so walkers pass underneath while pillars still block', () => {
  const group = new THREE.Group();
  group.position.set(10 * CELL_SIZE, 0, 10 * CELL_SIZE);
  // Ground-level pillar: y = 0..0.35
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.35, 0.1));
  pillar.position.set(-0.4, 0.175, 0);
  // Elevated canopy: y = 0.30..0.38 spanning the whole lot
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 1.0));
  canopy.position.set(0, 0.34, 0);
  group.add(pillar, canopy);

  const boxes = modelObstacles(group);
  const map = new ObstacleMap(32, boxes);

  // Under the open canopy (away from pillar): walker (head = 0.18) passes freely
  assert.equal(map.hits(10, 10, 0.025, 0.08, 0.18), false, 'open space under elevated canopy should be walkable');
  // At the canopy's own height (y = 0.32): still solid
  assert.equal(map.hits(10, 10, 0.025, 0.32, 0.40), true, 'canopy itself should be solid at canopy height');
  // At the ground-level pillar: solid at walking height
  assert.equal(map.hits(9.6, 10, 0.025, 0.08, 0.18), true, 'ground-level pillar should block walkers');
});

test('real service models (wind turbine, water tower) preserve bottom on elevated parts', () => {
  for (const type of [BuildingType.ENERGY_WIND_TURBINE, BuildingType.WATER_TOWER, BuildingType.TRANS_TRAIN_STATION, BuildingType.TRANS_TAXI_STATION]) {
    const building = {
      id: 'b-' + type,
      type,
      position: { x: 8, z: 8 },
      placedBy: 'test',
      placedAt: 0,
      orientation: 'EW' as const,
      developmentLevel: 1,
    };
    const model = createServiceModel(building, Object.values(CITY_STYLES)[0]);
    const boxes = modelObstacles(model);
    assert.ok(boxes.some(b => b.bottom !== undefined && b.bottom > STEP_HEIGHT),
      `${type} should have elevated obstacle boxes with bottom > STEP_HEIGHT`);
  }
});

// ---------------------------------------------------------------------------
// 2. Invisible wall over water when jumping or jetpacking
// ---------------------------------------------------------------------------
test('WalkTraveller can jump and jetpack across water and transitions to swim on landing in open water', () => {
  const walker = new WalkTraveller();
  const world = makeMockWorld({
    surfaceAt: (x: number, z: number) => {
      if (x < 0 || z < 0 || x >= 32 || z >= 32) return 'outside';
      return x >= 5 ? 'water' : 'ground';
    },
    isWater: (x: number) => x >= 5,
    groundY: (x: number) => (x >= 5 ? -0.02 : 0.02),
  });

  walker.x = 4.92;
  walker.z = 5;
  walker.y = 0.02;
  (walker as any).ground = 0.02;
  (walker as any).yaw = 0;
  (walker as any).heading = 0;
  (walker as any).course = 0;

  // Grounded: blocked by water cell at x = 5.05
  assert.equal((walker as any).blocked(world, 5.05, 5, 0.02), true, 'grounded walker blocked by water');

  // Airborne / jetpack: NOT blocked horizontally over water
  (walker as any).airborne = true;
  (walker as any).jet = true;
  assert.equal((walker as any).blocked(world, 5.05, 5, 0.5), false, 'airborne/jetpack walker should not hit invisible wall over water');

  // Move over open water and descend to water surface -> hands off to swim
  walker.x = 5.5;
  walker.z = 5;
  walker.y = 0.05;
  (walker as any).vy = -2.0;
  (walker as any).jet = false;
  (walker as any).airborne = true;
  walker.update(0.1, idleInput, world);
  assert.equal(walker.handoff?.kind, 'swim', 'landing on open water should transition to swimming');
});

// ---------------------------------------------------------------------------
// 3. ObstacleMap disabled predicate, KnockableProps removal, rotated benches & bike rack height
// ---------------------------------------------------------------------------
test('ObstacleMap skips disabled obstacles and KnockableProps toggles isDown cleanly', () => {
  let down = false;
  const map = new ObstacleMap(16, [
    { x0: 4.95, z0: 4.95, x1: 5.05, z1: 5.05, top: 0.3, disabled: () => down },
  ]);
  assert.equal(map.hits(5, 5, 0.02, 0.08, 0.18), true);
  down = true;
  assert.equal(map.hits(5, 5, 0.02, 0.08, 0.18), false);
  down = false;
  assert.equal(map.hits(5, 5, 0.02, 0.08, 0.18), true);

  // KnockableProps integration
  const knocked = new KnockedProps(() => 0);
  const items: PropItem[] = [{ x: 6, z: 6, fx: 0, fz: 1 }];
  let isItemDown = false;
  const set: KnockableSet = {
    kind: 'lamp',
    items: () => items,
    isDown: () => isItemDown,
    knockOut: () => { isItemDown = true; return new THREE.Group(); },
    standUp: () => { isItemDown = false; },
  };
  knocked.add(set);
  const obs = new ObstacleMap(16, [{
    x0: 5.98, z0: 5.98, x1: 6.02, z1: 6.02, top: 0.4,
    disabled: () => knocked.isDown('lamp', 6, 6),
  }]);

  assert.equal(obs.hits(6, 6, 0.02, 0.08, 0.18), true, 'standing lamp blocks');
  // AI striker must NOT knock down street props
  knocked.update(0.05, [{ x: 5.9, z: 6, yaw: 0, vx: 1.5, vz: 0, halfLength: 0.18, halfWidth: 0.08, ai: true }], null);
  assert.equal(obs.hits(6, 6, 0.02, 0.08, 0.18), true, 'AI car should not knock down lamp');
  // Player striker knocks it down -> obstacle disabled immediately
  knocked.update(0.05, [{ x: 5.9, z: 6, yaw: 0, vx: 1.5, vz: 0, halfLength: 0.18, halfWidth: 0.08, player: true }], null);
  assert.equal(knocked.isDown('lamp', 6, 6), true);
  assert.equal(obs.hits(6, 6, 0.02, 0.08, 0.18), false, 'knocked-down lamp must not leave an invisible wall');
  // Clearing restores the obstacle
  knocked.clear();
  assert.equal(obs.hits(6, 6, 0.02, 0.08, 0.18), true, 'restored lamp blocks again');
});

test('StreetFurniture rotates E/W benches and gives bike racks top >= STEP_HEIGHT', () => {

  const buildings = [
    // N/S road with adjacent park & commercial so benches & bike racks spawn on E/W-facing sidewalks
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `r-${i}`, type: BuildingType.ROAD_STREET, position: { x: 6, z: 2 + i }, developmentLevel: 1,
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `p-${i}`, type: BuildingType.PARK, position: { x: 5, z: 2 + i }, developmentLevel: 1,
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `c-${i}`, type: BuildingType.ZONE_COMMERCIAL, position: { x: 7, z: 2 + i }, developmentLevel: 1,
    })),
  ];
  const sf = new StreetFurniture();
  const roadMap = roadMapOf(buildings);
  sf.rebuild(buildings as any, roadMap, 24, Object.values(CITY_STYLES)[0], true);
  const obstacles = sf.getObstacles();
  // Any bench on an E/W-facing sidewalk has width 0.04 along X and depth 0.12 along Z
  const benches = obstacles.filter(o => Math.abs((o.x1 - o.x0) - 0.04) < 1e-4 && Math.abs((o.z1 - o.z0) - 0.12) < 1e-4);
  assert.ok(benches.length > 0, 'expected E/W-oriented benches with rotated 0.04 x 0.12 obstacle footprints');
  // Every obstacle with top > 0 from StreetFurniture should be >= STEP_HEIGHT (no silently dropped bike racks)
  const dropped = obstacles.filter(o => o.top < STEP_HEIGHT && !o.walkable);
  assert.equal(dropped.length, 0, 'no street furniture obstacle should be silently dropped below STEP_HEIGHT');
});

// ---------------------------------------------------------------------------
// 4. Cars colliding with thin poles, lamps, signs & hydrants
// ---------------------------------------------------------------------------
test('CarTraveller collides with thin street poles without snagging on poles outside its width', () => {
  const car = new CarTraveller(false);
  // Thin sign pole (0.018 x 0.018) placed ahead at x = 6.0, z = 5.03 (between centre and corner)
  const poleObs = new ObstacleMap(32, [
    { x0: 5.991, z0: 5.021, x1: 6.009, z1: 5.039, top: 0.3 },
  ]);
  const world = makeMockWorld({ obstacles: poleObs });
  car.x = 5.4;
  car.z = 5.0;
  car.yaw = 0;
  (car as any).settle(world, 0, true);
  car.v = 1.0;
  (car as any).dynamics.synchronize(1.0);
  for (let i = 0; i < 60; i++) car.update(1 / 60, { ...idleInput, forward: true }, world);
  assert.ok(car.x < 6.0, `car should be stopped/deflected by thin pole, reached x=${car.x}`);
  car.dispose();

  // Roadside pole just outside car's halfWidth: car passes cleanly without snagging
  const clearCar = new CarTraveller(false);
  const sideObs = new ObstacleMap(32, [
    { x0: 5.991, z0: 5.15, x1: 6.009, z1: 5.168, top: 0.3 },
  ]);
  const clearWorld = makeMockWorld({ obstacles: sideObs });
  clearCar.x = 5.4;
  clearCar.z = 5.0;
  clearCar.yaw = 0;
  (clearCar as any).settle(clearWorld, 0, true);
  clearCar.v = 1.0;
  (clearCar as any).dynamics.synchronize(1.0);
  for (let i = 0; i < 60; i++) clearCar.update(1 / 60, { ...idleInput, forward: true }, clearWorld);
  assert.ok(clearCar.x > 6.2, `car should pass roadside pole outside its width cleanly, x=${clearCar.x}`);
  clearCar.dispose();
});

// ---------------------------------------------------------------------------
// 5. Articulated trailer vs. traffic + vertical Y-separation
// ---------------------------------------------------------------------------
test('CarTraveller checks articulated trailer against traffic and respects vertical Y-separation', () => {
  const unitToCells = DAF_TRUCK_SCALE / CELL_SIZE;
  const truckMesh = new THREE.Group();
  truckMesh.add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.18, 0.16)));
  truckMesh.userData.articulated = {
    pivot: new THREE.Group(),
    hitchOffsetX: DAF_HITCH_LOCAL_X * unitToCells,
    trailerWheelbase: DAF_TRAILER_WHEELBASE_RAW * unitToCells,
    trailerCenterOffset: DAF_TRAILER_CENTER_RAW * unitToCells,
    tractorExtents: { halfLength: 0.178 * unitToCells, halfWidth: 0.088 * unitToCells },
    trailerExtents: { halfLength: 0.415 * unitToCells, halfWidth: 0.074 * unitToCells },
    maxAngle: MAX_ARTICULATION_ANGLE,
    deltaYaw: 0,
    deltaPitch: 0,
  };
  const tp = trailerWorldPose(5.1, 5.0, 0, truckMesh.userData.articulated);
  const otherMesh = new THREE.Group();
  otherMesh.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.14)));
  otherMesh.position.set(tp.centerX, 0.03, tp.centerZ);

  let knocked = false;
  const otherCar = { id: 2, x: tp.centerX, z: tp.centerZ, yaw: 0, v: 0, mesh: otherMesh, leaving: -1 };
  const world = makeMockWorld({
    traffic: {
      ...makeMockWorld().traffic,
      getCars: () => [otherCar],
      knock: () => { knocked = true; return true; },
    } as any,
  });

  const car = new CarTraveller(false);
  (car as any).body.clear();
  (car as any).body.add(truckMesh);
  // Position tractor ahead of otherCar so ONLY the trailer behind it overlaps otherCar at x = 4.5
  car.x = 5.1;
  car.z = 5.0;
  car.yaw = 0;
  (car as any).settle(world, 0, true);
  (car as any).bumpTraffic(world);
  assert.equal(knocked, true, 'articulated trailer overlapping a parked car should trigger collision');

  // Now put otherCar on an overpass 0.6 cells higher -> no phantom collision
  knocked = false;
  otherMesh.position.y = 0.65;
  (car as any).bumpTraffic(world);
  assert.equal(knocked, false, 'cars separated vertically across an overpass/tunnel should not collide');
  car.dispose();
});

// ---------------------------------------------------------------------------
// 6. Train collision with player (on foot & driving)
// ---------------------------------------------------------------------------
test('WalkTraveller and CarTraveller collide solidly with active train carriages', () => {
  const trainHull: TrainCarHull = {
    x: 6.0, z: 5.0, y: 0.02, yaw: 0, vx: 0, vz: 0,
    halfLength: 0.3, halfWidth: 0.14, height: 0.35,
  };
  const world = makeMockWorld({
    trains: {
      ...makeMockWorld().trains,
      getCarHulls: () => [trainHull],
    },
  });

  // On foot: walker placed inside train hull is pushed out
  const walker = new WalkTraveller();
  walker.x = 6.0;
  walker.z = 5.08;
  walker.y = 0.02;
  (walker as any).ground = 0.02;
  walker.update(1 / 60, idleInput, world);
  assert.ok(Math.abs(walker.z - 5.0) >= 0.14, `walker should be pushed out of train hull, z=${walker.z}`);

  // Driving: car driving into train hull triggers crash and stops/rebounds
  let crashed = false;
  const carWorld = makeMockWorld({
    trains: { ...makeMockWorld().trains, getCarHulls: () => [trainHull] },
    onCrash: () => { crashed = true; },
  });
  const car = new CarTraveller(false);
  car.x = 5.65;
  car.z = 5.0;
  car.yaw = 0;
  (car as any).settle(carWorld, 0, true);
  car.v = 1.2;
  (car as any).dynamics.synchronize(1.2);
  (car as any).bumpTraffic(carWorld);
  assert.equal(crashed, true, 'driving into a train carriage should trigger crash');
  assert.ok(car.v < 0.5, `car should lose speed / rebound off train, v=${car.v}`);
  car.dispose();
});

// ---------------------------------------------------------------------------
// 7. Knocked/wrecked cars stop at buildings, water, and other cars
// ---------------------------------------------------------------------------
test('CarManager.slide stops knocked cars at walls and water instead of passing through', () => {
  const scene = new THREE.Scene();
  const cm = new CarManager(scene);
  const wallObs = new ObstacleMap(32, [
    { x0: 6.0, z0: 4.0, x1: 7.0, z1: 6.0, top: 0.8 },
  ]);
  cm.setObstacles(() => wallObs);
  cm.setWaterChecker((x: number) => x < 4.0);

  const mesh1 = new THREE.Group();
  mesh1.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.14)));
  const parked1 = cm.spawnParkedVehicle(mesh1, 5.4, 5.0, 0);

  // Knock toward the building wall at x = 6.0
  cm.knock(parked1, 3.0, 0, 0, 0, 0);
  for (let i = 0; i < 60; i++) cm.update(1 / 30);
  assert.ok(parked1.x < 6.0, `knocked car must not slide into building wall, x=${parked1.x}`);

  // Knock toward water at x < 4.0
  const mesh2 = new THREE.Group();
  mesh2.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.14)));
  const parked2 = cm.spawnParkedVehicle(mesh2, 4.4, 5.0, 0);
  cm.knock(parked2, -3.0, 0, 0, 0, 0);
  for (let i = 0; i < 60; i++) cm.update(1 / 30);
  assert.ok(parked2.x >= 4.0, `knocked car must stop at shoreline, x=${parked2.x}`);
});

// ---------------------------------------------------------------------------
// 8, 9, 10, 11. Crowd collisions (player-crowd, crowd-crowd, obstacles/cars, Y-level, AI, fallen)
// ---------------------------------------------------------------------------
function makeCrowdWithAgents(positions: Array<{ x: number; z: number; onRoad?: boolean; child?: boolean }>): Crowd {
  const crowd = new Crowd(makeRandom(42));
  const buildings = [
    { id: 'r1', type: BuildingType.ROAD_STREET, position: { x: 4, z: 4 }, developmentLevel: 1 },
    { id: 'r2', type: BuildingType.ROAD_STREET, position: { x: 5, z: 4 }, developmentLevel: 1 },
    { id: 'h1', type: BuildingType.ZONE_RESIDENTIAL, position: { x: 4, z: 3 }, developmentLevel: 1 },
    { id: 's1', type: BuildingType.ZONE_COMMERCIAL, position: { x: 5, z: 5 }, developmentLevel: 1 },
  ];
  const graph = SidewalkGraph.build(buildings as any, roadMapOf(buildings), 12, () => false);
  crowd.setGraph(graph);
  const agents = (crowd as any).agents as any[];
  for (const p of positions) {
    agents.push({
      x: p.x, z: p.z, fx: 1, fz: 0,
      look: 0.5, stride: 0, scale: p.child ? 0.79 : 1,
      idle: true, onRoad: Boolean(p.onRoad), presence: 1, child: p.child,
      legs: [{ ax: p.x, az: p.z, bx: p.x + 0.5, bz: p.z, length: 0.5, exact: true, crossing: p.onRoad ? ['4,4'] : undefined }],
      leg: 0, t: 0.05, speed: 0.098, wait: 0, keys: [], from: 'h1', to: 's1', ox: 0, oz: 0,
    });
  }
  return crowd;
}

test('Crowd separates player-vs-pedestrian and pedestrian-vs-pedestrian without trapping', () => {
  const crowd = makeCrowdWithAgents([{ x: 5.0, z: 5.0 }, { x: 5.0, z: 5.0 }]);
  // Crowd-to-crowd separation
  crowd.update(0.016);
  const [a, b] = crowd.walkers;
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.01, 'overlapping pedestrians should separate');

  // Player-vs-crowd soft separation (capped push)
  const push = crowd.separateFrom(a.x + 0.005, a.z, 0.025);
  assert.ok(Math.hypot(push.dx, push.dz) > 0 && Math.hypot(push.dx, push.dz) <= 0.0151,
    'player should receive a gentle capped separation push');
});

test('Crowd steers pedestrians around street obstacles and parked/slow cars', () => {
  const crowd = makeCrowdWithAgents([{ x: 5.0, z: 5.0 }, { x: 7.0, z: 5.0, child: true }]);
  const lampObs = new ObstacleMap(16, [
    { x0: 4.98, z0: 4.98, x1: 5.02, z1: 5.02, top: 0.4 },
  ]);
  crowd.setObstacles(() => lampObs);
  crowd.update(0.016, [{ x: 7.0, z: 5.0, yaw: 0, halfLength: 0.16, halfWidth: 0.08 }]);
  const [w1, child] = crowd.walkers;
  assert.equal(lampObs.hits(w1.x, w1.z, 0.022, 0.08, 0.18), false, 'pedestrian should steer clear of lamp obstacle');
  assert.ok(Math.abs(child.z - 5.0) >= 0.075 || Math.abs(child.x - 7.0) >= 0.15,
    'child pedestrian should be pushed clear of parked car');
});

test('Crowd strikers respect Y-level and AI traffic only strikes on-road pedestrians; fallen bodies stop at walls/water', () => {
  // Different Y-level striker must not hit ground-level pedestrian
  const crowdY = makeCrowdWithAgents([{ x: 5.0, z: 5.0, onRoad: true }]);
  crowdY.setGroundLookup(() => 0);
  crowdY.update(0.016, [], [{ x: 4.95, z: 5.0, y: 0.6, yaw: 0, vx: 1.2, vz: 0, halfLength: 0.18, halfWidth: 0.08, player: true }]);
  assert.equal(crowdY.walkers.length, 1, 'car on overpass (different Y) must not strike ground pedestrian');

  // AI striker skips sidewalk pedestrian but hits on-road pedestrian
  const crowdAI = makeCrowdWithAgents([
    { x: 5.0, z: 5.0, onRoad: false },
    { x: 5.0, z: 6.0, onRoad: true },
  ]);
  crowdAI.setGroundLookup(() => 0);
  crowdAI.update(0.016, [], [
    { x: 4.95, z: 5.0, y: 0.03, yaw: 0, vx: 1.2, vz: 0, halfLength: 0.18, halfWidth: 0.08, ai: true },
    { x: 4.95, z: 6.0, y: 0.03, yaw: 0, vx: 1.2, vz: 0, halfLength: 0.18, halfWidth: 0.08, ai: true },
  ]);
  assert.equal(crowdAI.walkers.length, 1, 'AI car should strike on-road pedestrian but not sidewalk pedestrian');
  assert.equal(crowdAI.fallen.length, 1);

  // Fallen pedestrian stops at wall and water edge
  const wallObs = new ObstacleMap(16, [{ x0: 5.3, z0: 5.5, x1: 6.0, z1: 6.5, top: 0.8 }]);
  crowdAI.setObstacles(() => wallObs);
  crowdAI.setWaterChecker((x: number) => x < 4.5);
  for (let i = 0; i < 60; i++) crowdAI.update(1 / 30);
  assert.ok(crowdAI.fallen[0].x < 5.3, `fallen pedestrian must not fly through wall, x=${crowdAI.fallen[0].x}`);
});
