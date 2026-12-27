import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BuildingType,
  CELL_SIZE,
  CityRoom,
  createEmptyGrid,
  type PlacedBuilding,
} from '@cityzen/shared';

// Minimal DOM canvas stub for procedural textures in headless Node tests.
if (typeof (globalThis as any).document === 'undefined') {
  const ctx2d = {
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    fillRect: () => {}, clearRect: () => {}, beginPath: () => {}, arc: () => {},
    fill: () => {}, stroke: () => {}, moveTo: () => {}, lineTo: () => {},
    closePath: () => {}, save: () => {}, restore: () => {}, translate: () => {},
    scale: () => {}, rotate: () => {}, fillText: () => {}, strokeText: () => {},
    measureText: () => ({ width: 0 }), drawImage: () => {},
  };
  (globalThis as any).document = {
    createElement: () => ({ width: 64, height: 64, getContext: () => ctx2d }),
  };
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { Woods, countryTreeObstacle } = await import('../src/world/Woods.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { RegionObstacles } = await import('../src/world/explore/RegionObstacles.ts');
const { BridgeStructures } = await import('../src/world/BridgeStructures.ts');
const { StreetFurniture } = await import('../src/world/StreetFurniture.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { ConstructionSites } = await import('../src/world/ConstructionSites.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
const { ExploreWorld } = await import('../src/world/explore/ExploreWorld.ts');
const { BoatManager } = await import('../src/world/BoatManager.ts');
const { Pursuit } = await import('../src/world/explore/Pursuit.ts');
const { CarManager } = await import('../src/world/CarManager.ts');
const { TrainManager } = await import('../src/world/TrainManager.ts');
const { Crowd } = await import('../src/world/people/Crowd.ts');
const { SidewalkGraph } = await import('../src/world/people/SidewalkGraph.ts');
const { setGround } = await import('../src/world/ground.ts');
const { raiseBridgeDecks, PIER_SPACING } = await import('../src/world/bridgeDeck.ts');

const road = (x: number, z: number, type = BuildingType.ROAD_STREET, more: Partial<PlacedBuilding> = {}): PlacedBuilding =>
  ({ id: `${x},${z}`, type, position: { x, z }, orientation: 'EW', placedBy: 'p1', placedAt: 0, ...more });

const idleInput = () => ({
  forward: false, back: false, left: false, right: false, shift: false,
  action: false, dive: false, use: false, door: false, lookX: 0, lookY: 0, zoom: 0,
  fire: false, aim: false, reload: false,
});

// 1. Countryside forest trees
test('1. Woods exposes trunk obstacles and RegionObstacles queries them across tiles', () => {
  const woods = new Woods();
  const tree = { x: 12.5 * CELL_SIZE, y: 0, z: 18.5 * CELL_SIZE, pine: true, angle: 0, scale: 0.5 * CELL_SIZE, color: 0x3c714e };
  const obs = countryTreeObstacle(tree);
  assert.ok(obs.x1 > obs.x0 && obs.z1 > obs.z0 && obs.top >= 0.24);

  woods.setPlot('home', [tree]);
  woods.setPlot('east', [{ ...tree, x: 5.5 * CELL_SIZE, z: 7.5 * CELL_SIZE }]);

  const homeMap = woods.getPlotObstacleMap('home', 32)!;
  assert.ok(homeMap);
  assert.equal(homeMap.hits(12.5, 18.5, 0.03, 0.05, 0.2), true, 'tree trunk blocks walker');
  assert.equal(homeMap.hits(13.5, 18.5, 0.03, 0.05, 0.2), false, 'open ground beside tree is clear');

  const region = new RegionObstacles(
    new ObstacleMap(32, []),
    32,
    () => null,
    undefined,
    (dx, dz) => dx === 0 && dz === 0 ? woods.getPlotObstacleMap('home', 32)
      : dx === 1 && dz === 0 ? woods.getPlotObstacleMap('east', 32) : null,
  );
  assert.equal(region.hits(12.5, 18.5, 0.03, 0.05, 0.2), true, 'home tile countryside tree hits');
  assert.equal(region.hits(32 + 5.5, 7.5, 0.03, 0.05, 0.2), true, 'neighbour open tile countryside tree hits');

  woods.showPlot('home', false);
  assert.equal(region.hits(12.5, 18.5, 0.03, 0.05, 0.2), false, 'hidden woods plot does not block');
});

// 2. Bridge piers, columns, pilings & shoreline abutments
test('2. BridgeStructures exposes pier and abutment obstacles below the deck without blocking deck traffic', () => {
  const river = (x: number) => x >= 4 && x < 16;
  const buildings = Array.from({ length: 20 }, (_, x) => road(x, 10, BuildingType.ROAD_STREET, { bridgeLevel: 2 }));
  const deck = raiseBridgeDecks(null, buildings, 32, river);
  setGround(deck);
  try {
    const bridges = new BridgeStructures();
    bridges.rebuild(buildings, 32, CITY_STYLES.classic, river);
    const boxes = bridges.getObstacles();
    assert.ok(boxes.length > 0, 'bridge piers and abutments should produce obstacles');

    const map = new ObstacleMap(32, boxes);
    const pierX = Math.ceil(5 / PIER_SPACING) * PIER_SPACING; // x = 8
    assert.equal(map.hits(pierX + 0.5, 10.5 + 0.32, 0.03, 0.02, 0.18), true, 'pier column blocks beneath bridge');
    // Shoreline abutment at x = 4 connecting to dry land at x = 3
    assert.equal(map.hits(4.02, 10.5, 0.03, 0.02, 0.18), true, 'shoreline abutment blocks beneath bridge');
    // Open water between pier cells is clear
    assert.equal(map.hits(pierX + 1.5, 10.5, 0.03, 0.02, 0.18), false, 'water span between piers is open');
    // Driving/walking on top of the bridge deck is NEVER blocked by piers or abutments underneath
    for (let x = 3.5; x <= 16.5; x += 0.25) {
      const deckY = deck.heightAt(x, 10.5) / CELL_SIZE;
      assert.equal(map.hits(x, 10.5, 0.04, deckY + 0.01, deckY + 0.2), false, `deck traffic at x=${x} must not be blocked`);
    }
  } finally {
    setGround(null);
  }
});

// 3. Park hedges/shrubs & construction-site scaffolding/fences
test('3a. StreetFurniture adds obstacles for park hedges and shrubs while leaving flowers walkable', () => {
  const sf = new StreetFurniture();
  const park: PlacedBuilding = { id: 'p-1', type: BuildingType.PARK, position: { x: 8, z: 8 }, placedBy: 'p1', placedAt: 0 };
  const st = road(8, 7);
  const buildings = [park, st];
  sf.rebuild(buildings, indexRoads(buildings), 20, CITY_STYLES.classic, true, () => false);
  const obs = sf.getObstacles();
  const map = new ObstacleMap(20, obs);
  // Bounded south edge of park (z = 8 + 0.5 + 0.44 = 8.94) has sculpted-box-hedge
  assert.equal(map.hits(8.5, 8.94, 0.03, 0.05, 0.15), true, 'park perimeter hedge blocks walker');
  // Center of park lawn / flower beds remains walkable
  assert.equal(map.hits(8.5, 8.5, 0.02, 0.05, 0.15), false, 'park center lawn stays open');
});

test('3b. ConstructionSites exposes obstacles for active building sites and clears them on completion', () => {
  const cs = new ConstructionSites();
  const rev0 = cs.revision;
  const building: PlacedBuilding = {
    id: 'b-1', type: BuildingType.CIVIC_LIBRARY, position: { x: 5, z: 5 }, placedBy: 'p1', placedAt: 0,
    construction: { start: 0, end: 10000 },
  };
  const roadSite: PlacedBuilding = {
    id: 'r-1', type: BuildingType.ROAD_STREET, position: { x: 5, z: 4 }, placedBy: 'p1', placedAt: 0,
    construction: { start: 0, end: 10000 },
  };
  cs.start([building, roadSite], () => ({ rect: { x: 5, z: 5, w: 2, d: 2 }, height: 0.6, base: 0 }));
  assert.ok(cs.revision > rev0, 'revision increments when site starts');
  const boxes = cs.getObstacles();
  assert.equal(boxes.length, 1, 'only building site (not road segment) produces perimeter obstacle');
  const map = new ObstacleMap(20, boxes);
  assert.equal(map.hits(6, 6, 0.03, 0.05, 0.2), true, 'active construction site blocks entry');
  assert.equal(map.hits(5.5, 4.5, 0.03, 0.05, 0.2), false, 'road work segment does not wall off road');

  const rev1 = cs.revision;
  cs.start([], () => ({ rect: { x: 5, z: 5, w: 2, d: 2 }, height: 0.6, base: 0 }));
  assert.ok(cs.revision > rev1, 'revision increments when site finishes');
  assert.equal(cs.getObstacles().length, 0, 'completed site leaves no obstacle');
});

// 4. Jumping on foot vs vehicle collision
test('4. Airborne WalkTraveller collides with vehicle sides below roof height and clears above roof', () => {
  const room = new CityRoom('c-jump', 'JumpTown', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid(16);
  room.state.buildings = [];

  const carMesh = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.20));
  body.position.y = 0.09;
  carMesh.add(body);
  carMesh.position.set(8 * CELL_SIZE, 0, 8 * CELL_SIZE);
  const car = { id: 1, x: 8, z: 8, yaw: 0, v: 0, mesh: carMesh, leaving: -1 };

  const world = new ExploreWorld(
    { getCars: () => [car], setPlayer: () => {} } as any,
    { getHulls: () => [], nearestRideable: () => null } as any,
    {} as any,
    () => new ObstacleMap(16, []),
  );
  world.sync(room.state);

  const walker = new WalkTraveller();
  walker.place(world, 7.72, 8, false, { yaw: 0, camYaw: 0, y: 0.06 });
  // Simulate being mid-jump at y = 0.06 (below car roof at 0.18) moving into the car
  (walker as any).airborne = true;
  (walker as any).y = 0.06;
  (walker as any).vy = 0.1;
  for (let i = 0; i < 10; i++) {
    (walker as any).airborne = true;
    (walker as any).y = 0.06;
    walker.update(0.05, { ...idleInput(), forward: true, shift: true }, world);
  }
  assert.ok(walker.x < 7.79, `mid-jump walker below roof should be pushed out of car, got x=${walker.x}`);

  // Simulate being high above the car roof (y = 0.24 > 0.18)
  const walkerHigh = new WalkTraveller();
  walkerHigh.place(world, 7.95, 8, false, { yaw: 0, camYaw: 0, y: 0.24 });
  (walkerHigh as any).airborne = true;
  (walkerHigh as any).y = 0.24;
  (walkerHigh as any).vy = 0.2;
  walkerHigh.update(0.05, { ...idleInput(), forward: true, shift: true }, world);
  assert.ok(walkerHigh.x > 7.95, `walker above car roof should pass cleanly overhead, got x=${walkerHigh.x}`);
});

// 5. Swimmers vs moving boats
test('5. SwimTraveller collides with moving boats, gets pushed out, and can dive deep underneath', () => {
  const room = new CityRoom('c-swim', 'SwimBay', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid(16);
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) room.state.grid[x][z].terrain = 'water';
  room.state.buildings = [];

  const hull = { id: 1, kind: 'yacht' as const, x: 8, z: 8, yaw: 0, halfLength: 0.45, halfBeam: 0.18, vx: 0.3, vz: 0, mass: 1 };
  const world = new ExploreWorld(
    { getCars: () => [], setPlayer: () => {} } as any,
    { getHulls: () => [hull], nearestRideable: () => null } as any,
    {} as any,
    () => new ObstacleMap(16, []),
  );
  world.sync(room.state);

  // Swimmer at surface trying to swim into hull
  const swimmer = new SwimTraveller();
  swimmer.place(world, 7.48, 8, false, { yaw: 0, camYaw: 0 });
  for (let i = 0; i < 10; i++) swimmer.update(0.05, { ...idleInput(), forward: true, shift: true }, world);
  assert.ok(swimmer.x <= 7.56, `surface swimmer must not pass through yacht hull, got x=${swimmer.x}`);

  // Moving boat sweeping over a stationary swimmer pushes them out
  const swept = new SwimTraveller();
  swept.place(world, 7.4, 8, false, { yaw: 0, camYaw: 0 });
  (swept as any).x = 8;
  (swept as any).z = 8.05;
  swept.update(0.05, idleInput(), world);
  assert.ok(Math.abs(swept.z - 8) >= 0.18, `swimmer overlapped by boat must be pushed clear, got z=${swept.z}`);

  // Deep-diving swimmer clears shallow-draft yacht hull
  const diver = new SwimTraveller();
  diver.place(world, 7.48, 8, false, { yaw: 0, camYaw: 0 });
  (diver as any).depth = 0.28; // deeper than yacht draft (0.08 + 0.08)
  for (let i = 0; i < 40; i++) {
    (diver as any).depth = 0.28;
    diver.update(0.05, { ...idleInput(), forward: true, shift: true }, world);
  }
  assert.ok(diver.x > 7.7, `deep diver should pass beneath shallow yacht keel, got x=${diver.x}`);
});

// 6. Oncoming AI boats
test('6. Oncoming AI boats separate instead of sailing straight through each other', () => {
  const room = new CityRoom('c-oncoming', 'Channel', 'p1', 'Mayor');
  room.state.grid = createEmptyGrid(20);
  for (let x = 0; x < 20; x++) for (let z = 0; z < 20; z++) room.state.grid[x][z].terrain = 'water';
  room.state.buildings = [];

  const scene = new THREE.Scene();
  const bm = new BoatManager(scene);
  bm.update(0.016, room.state);

  const makeBoat = (id: number, x: number, yaw: number, xs: number[], zs: number[]) => ({
    id, kind: 'fishing', spec: { length: 0.9, beam: 0.32, speed: 0.7 },
    mesh: new THREE.Group(), wake: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()),
    x, z: 10, yaw, v: 0.7,
    ox: 0, oz: 0, ovx: 0, ovz: 0, shock: 0, halt: 0,
    phase: 'cruising', targetBerth: null, dockTimer: 0, ramp: 0, hurry: false,
    age: 5, leaving: -1, phaseBob: 0,
    path: { xs, zs, ss: [0, Math.abs(xs[1] - xs[0])], length: Math.abs(xs[1] - xs[0]) },
    s: 0, seg: 0,
  });
  const east = makeBoat(1, 8.2, 0, [8.2, 16], [10, 10]);
  const west = makeBoat(2, 11.8, Math.PI, [11.8, 4], [10, 10]);
  (bm as any).boats = [east, west];

  let minLateralAtPass = Infinity;
  for (let i = 0; i < 160; i++) {
    bm.update(0.04, room.state);
    if (Math.abs(east.x - west.x) < 0.7) {
      minLateralAtPass = Math.min(minLateralAtPass, Math.abs(east.z - west.z));
    }
  }
  assert.ok(minLateralAtPass > 0.25, `oncoming boats must pass with lateral separation, got min ${minLateralAtPass}`);
});

// 7. Police pursuit officers
test('7. Pursuit separates stacked officers and knocks them down when struck by a moving vehicle', () => {
  const open = { blocked: () => false, sight: () => true };
  const pursuit = new Pursuit(() => 0.5);
  const a = pursuit.spawn(5, 5, 0)!;
  const b = pursuit.spawn(5, 5, 0)!;
  pursuit.update(0.05, { x: 5, z: 5, speed: 0, stars: 1, reachable: false, exposure: 1 }, open);
  const sep = Math.hypot(a.x - b.x, a.z - b.z);
  assert.ok(sep >= 0.095, `officers must separate instead of stacking, got ${sep}`);

  // Slow vehicle does not knock down officers
  const slowHits = pursuit.hitByVehicle([{ x: a.x, z: a.z, yaw: 0, halfLength: 0.24, halfWidth: 0.10 }], 0.05, 0, open);
  assert.equal(slowHits.length, 0);
  assert.equal(a.state, 'chase');

  // Fast vehicle knocks down overlapping officer
  const hits = pursuit.hitByVehicle([{ x: a.x, z: a.z, yaw: 0, halfLength: 0.24, halfWidth: 0.10 }], 0.6, 0, open);
  assert.ok(hits.includes(a), 'fast vehicle strikes overlapping officer');
  assert.equal(a.state, 'down');
});

// 8. Trains colliding with AI cars and crowds on the tracks
test('8. Trains expose carriage hulls, wreck AI cars on the rails, and strike pedestrians on the tracks', () => {
  const scene = new THREE.Scene();
  const tm = new TrainManager(scene);
  const carMesh = new THREE.Group();
  carMesh.position.set(5 * CELL_SIZE, 0, 5 * CELL_SIZE);
  (tm as any).trains = [{
    id: 1, kind: 'commuter', leaving: -1, v: 0.9, s: 5,
    carSpacing: 0.65,
    cars: [{ mesh: carMesh, windowMats: [], lampMat: null }],
    path: {
      xs: [0, 10], zs: [5, 5], ss: [0, 10], speeds: [0.9, 0.9],
      cellKeys: ['0,5', '10,5'], entryDirs: [0, 0], lanes: [0, 0],
      length: 10, endCrossoverS: null,
    },
  }];
  const hulls = tm.getCarHulls();
  assert.equal(hulls.length, 1);
  assert.ok(Math.abs(hulls[0].x - 5) < 0.01 && Math.abs(hulls[0].z - 5) < 0.01 && hulls[0].speed === 0.9);

  // CarManager.strikeByTrains knocks a car on the track and ignores a car on an overpass above
  const cm = new CarManager(scene);
  const trackCarMesh = new THREE.Group();
  trackCarMesh.position.set(5 * CELL_SIZE, 0, 5 * CELL_SIZE);
  const overpassCarMesh = new THREE.Group();
  overpassCarMesh.position.set(5 * CELL_SIZE, 0.5, 5 * CELL_SIZE);
  const trackCar: any = {
    id: 10, x: 5, z: 5, yaw: Math.PI / 2, v: 0, leaving: -1, handedOff: false,
    manual: null, mesh: trackCarMesh, path: { events: [] },
  };
  const overpassCar: any = {
    id: 11, x: 5, z: 5, yaw: Math.PI / 2, v: 0, leaving: -1, handedOff: false,
    manual: null, mesh: overpassCarMesh, path: { events: [] },
  };
  (cm as any).cars = [trackCar, overpassCar];
  const struck = cm.strikeByTrains(hulls);
  assert.equal(struck, 1, 'train strikes the car on the rails and ignores the overpass car');
  assert.ok(trackCar.knock, 'struck car enters knocked/wrecked state');
  assert.equal(overpassCar.knock, undefined, 'overpass car is untouched');

  // Crowd struck by moving train hull
  const crowd = new Crowd();
  const buildings = [road(5, 5)];
  crowd.setGraph(SidewalkGraph.build(buildings, indexRoads(buildings), 16, () => false));
  (crowd as any).agents = [{
    id: 1, x: 5.1, z: 5, yaw: 0, speed: 0.1, scale: 1, presence: 1,
    child: false, legs: [{ ax: 5.1, az: 5, bx: 6, bz: 5, length: 0.9, exact: true }],
    leg: 0, t: 0, wait: 0, keys: [], from: '', to: '', ox: 0, oz: 0, stride: 0, color: 0xffffff,
  }];
  crowd.update(0.05, [], hulls);
  const hits = crowd.takeHits();
  assert.equal(hits.length, 1, 'moving train strikes pedestrian on the tracks');
  assert.equal(crowd.fallen.length, 1, 'struck pedestrian enters fallen state');
});
