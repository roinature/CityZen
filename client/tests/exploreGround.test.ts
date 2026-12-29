import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');

test('a box with no base stands on y = 0, as before', () => {
  const map = new ObstacleMap(16, [{ x0: 4, z0: 4, x1: 6, z1: 6, top: 0.5 }]);
  assert.equal(map.heightAt(5, 5), 0.5);
  assert.equal(map.heightNear(3.5, 5, 0.6), 0.5);
  assert.ok(map.hits(5, 5, 0, 0.4));
  assert.ok(!map.hits(5, 5, 0, 0.6));
});

test('a building on a raised pad is tall from its pad, solid only up to its roof', () => {
  const map = new ObstacleMap(16, [{ x0: 4, z0: 4, x1: 6, z1: 6, top: 0.5, base: 2 }]);
  assert.equal(map.heightAt(5, 5), 2.5);
  assert.equal(map.heightNear(3.5, 5, 0.6), 2.5);
  // Something on the pad next to it walks into the wall; something over the roof does not.
  assert.ok(map.hits(5, 5, 0, 2.08));
  assert.ok(!map.hits(5, 5, 0, 2.6));
  assert.equal(map.heightAt(8, 8), 0);
});

test('a low box stays a step even when it stands high on the hill', () => {
  const map = new ObstacleMap(16, [{ x0: 4, z0: 4, x1: 6, z1: 6, top: 0.05, base: 3 }]);
  assert.equal(map.heightAt(5, 5), 0);
  assert.ok(!map.hits(5, 5, 0, 3.02));
});

const { RegionObstacles } = await import('../src/world/explore/RegionObstacles.ts');
const { ExploreWorld } = await import('../src/world/explore/ExploreWorld.ts');
const { BuildingType, createEmptyGrid, setGridBuilding } = await import('@cityzen/shared');

test('the region\'s obstacles are looked up on the tile a point falls on', () => {
  const home = new ObstacleMap(64, []);
  // A house on the east tile's first cells, in that tile's own cells.
  const east = new ObstacleMap(64, [{ x0: 0, z0: 10, x1: 1, z1: 11, top: 0.5 }]);
  const obstacles = new RegionObstacles(home, 64, (dx, dz) => dx === 1 && dz === 0 ? east : null);
  assert.equal(obstacles.heightAt(64.5, 10.5), 0.5);
  assert.equal(obstacles.heightAt(0.5, 10.5), 0);
  assert.equal(obstacles.heightAt(-0.5, 10.5), 0, 'open land has nothing standing on it');
  // Standing in the town on screen, right by the border: the house across it is in reach.
  assert.ok(obstacles.hits(63.8, 10.5, 0.3));
  assert.ok(!obstacles.hits(63.2, 10.5, 0.3));
});

test('explore lookups carry on across the town\'s edge onto the region\'s tiles', () => {
  const grid = createEmptyGrid(64);
  const state = { grid, buildings: [] } as never;
  const eastGrid = createEmptyGrid(64);
  const road = { id: 'r', type: BuildingType.ROAD_STREET, position: { x: 0, z: 5 }, placedBy: 'p', placedAt: 0, orientation: 'EW' as const };
  setGridBuilding(eastGrid, road);
  const westGrid = createEmptyGrid(64);
  westGrid[63][5].terrain = 'water';
  const world = new ExploreWorld({} as never, {} as never, {} as never, () => new ObstacleMap(64, []));
  world.sync(state);
  assert.equal(world.surfaceAt(64.5, 5.5), 'outside', 'without the region, the edge is the end');
  world.region = (dx, dz) =>
    dx === 1 && dz === 0 ? { grid: eastGrid, typeOf: id => id === 'r' ? BuildingType.ROAD_STREET : undefined, obstacles: null }
    : dx === -1 && dz === 0 ? { grid: westGrid, typeOf: () => undefined, obstacles: null }
    : null;
  assert.equal(world.surfaceAt(64.5, 5.5), 'road');
  assert.equal(world.typeAt(64.5, 5.5), BuildingType.ROAD_STREET);
  assert.equal(world.surfaceAt(65.5, 5.5), 'ground');
  assert.equal(world.surfaceAt(-0.5, 5.5), 'water');
  assert.equal(world.surfaceAt(0.5, 5.5), 'ground');
  assert.equal(world.surfaceAt(128.5, 5.5), 'outside', 'a tile the region doesn\'t give');
  assert.equal(world.buildingIdAt(64.5, 5.5), 'r');
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};
console.warn = () => {};
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { BoatTraveller } = await import('../src/world/explore/BoatTraveller.ts');
const { FlyTraveller } = await import('../src/world/explore/FlyTraveller.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');

test('walking resumes at fractional coordinates and falls back when a new obstacle covers the spot', () => {
  // Exercise placement without constructing the asynchronously loaded avatar.
  const walker = Object.create(WalkTraveller.prototype);
  walker.pose = () => {};
  const world = regionWorld();
  assert.ok(walker.place(world, 12.345, 23.456, true, { yaw: 1.2 }));
  assert.equal(walker.x, 12.345);
  assert.equal(walker.z, 23.456);
  assert.equal(walker.heading, 1.2);

  world.obstacles.hits = (x: number, z: number) => Math.hypot(x - 12.345, z - 23.456) < 0.2;
  assert.ok(walker.place(world, 12.345, 23.456, true, { yaw: 1.2 }));
  assert.ok(Math.hypot(walker.x - 12.345, walker.z - 23.456) >= 0.2);
});

test('resuming a car, boat or helicopter keeps its exact pose within another region tile', () => {
  const world = regionWorld();
  const car = new CarTraveller(true);
  assert.ok(car.place(world, 74.62, 30.27, true, { yaw: -Math.PI / 2 }));
  assert.equal(car.x, 74.62);
  assert.equal(car.z, 30.27);
  assert.equal(car.yaw, -Math.PI / 2);
  car.dispose();

  const boat = new BoatTraveller();
  assert.ok(boat.place(world, 104.23, 30.71, true, { yaw: 1.2 }));
  assert.equal(boat.x, 104.23);
  assert.equal(boat.z, 30.71);
  assert.equal(boat.yaw, 1.2);
  boat.dispose();

  const fly = new FlyTraveller('scout');
  assert.ok(fly.place(world, 84.12, 30.34, true, { yaw: -0.7, y: 8.5 }));
  assert.equal(fly.x, 84.12);
  assert.equal(fly.z, 30.34);
  assert.equal(fly.y, 8.5);
  assert.equal(fly.yaw, -0.7);
  fly.dispose();
});

test('a car set down from the overview points along the street the way the camera looked', () => {
  const world = regionWorld();
  for (const facing of [Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3]) {
    const car = new CarTraveller(true);
    assert.ok(car.place(world, 74.62, 30.27, true, undefined, facing));
    // The street runs north-south, so the car points straight along it, the end nearer `facing`.
    assert.equal(car.yaw, Math.sign(facing) * Math.PI / 2);
    car.dispose();
  }
});

test('a saved boat position that became land moves to nearby open water', () => {
  const boat = new BoatTraveller();
  assert.ok(boat.place(regionWorld(), 93.9, 30.4, true, { yaw: 0 }));
  assert.ok(boat.x > 94);
  boat.dispose();
});

/** A town on screen with an east neighbour holding a NS street at x = 10 and a lake. */
function regionWorld() {
  const world = new ExploreWorld({} as never, {} as never, {} as never, () => new ObstacleMap(64, []));
  world.sync({ grid: createEmptyGrid(64), buildings: [] } as never);
  const east = createEmptyGrid(64);
  for (let z = 0; z < 64; z++) {
    setGridBuilding(east, { id: `r${z}`, type: BuildingType.ROAD_STREET, position: { x: 10, z }, placedBy: 'p', placedAt: 0, orientation: 'NS' });
  }
  for (let x = 30; x < 50; x++) for (let z = 20; z < 40; z++) east[x][z].terrain = 'water';
  world.region = (dx, dz) => dx === 1 && dz === 0
    ? { grid: east, typeOf: id => id.startsWith('r') ? BuildingType.ROAD_STREET : undefined, obstacles: null }
    : null;
  return world;
}

test('a trip can set off in another town of the region', () => {
  const world = regionWorld();
  const car = new CarTraveller(true);
  assert.ok(car.place(world, 64 + 12, 30, true), 'a car starts on the street next door');
  assert.equal(car.x, 64 + 10.5);
  assert.equal(car.yaw, -Math.PI / 2, 'pointing along the street');
  car.dispose();

  const boat = new BoatTraveller();
  assert.ok(boat.place(world, 64 + 40, 30, true), 'a boat launches on the lake next door');
  assert.ok(boat.x > 64 + 30 && boat.x < 64 + 50);
  boat.dispose();

  const fly = new FlyTraveller();
  fly.place(world, 64 + 20, 30, true);
  assert.equal(fly.x, 64 + 20, 'a helicopter takes off where it was asked');
  fly.place(world, 200, 30, true);
  assert.ok(fly.x < 64, 'past the region it takes off in the town on screen');
  fly.dispose();
});

const { ServiceStop } = await import('../src/world/explore/CarServices.ts');
const THREE = await import('three');

test('a gas station in another town bills that town, and the HUD knows where the player is', async () => {
  const world = new ExploreWorld({} as never, {} as never, {} as never, () => new ObstacleMap(64, []));
  world.sync({ id: 'home', name: 'Home', grid: createEmptyGrid(64), buildings: [] } as never);
  const east = createEmptyGrid(64);
  setGridBuilding(east, { id: 'gas', type: BuildingType.GAS_STATION, position: { x: 5, z: 5 }, placedBy: 'p', placedAt: 0 });
  world.region = (dx, dz) =>
    dx === 1 && dz === 0 ? { town: { cityId: 'east', name: 'East' }, grid: east, typeOf: id => id === 'gas' ? BuildingType.GAS_STATION : undefined, obstacles: null }
    : dx === 0 && dz === 1 ? { grid: createEmptyGrid(64), typeOf: () => undefined, obstacles: null }
    : null;
  assert.deepEqual(world.townAt(10, 10), { cityId: 'home', name: 'Home' });
  assert.deepEqual(world.townAt(64 + 10, 10), { cityId: 'east', name: 'East' });
  assert.equal(world.townAt(10, 64 + 10), null, 'open land');

  const bills: Array<[string, string]> = [];
  world.payService = async (_service, buildingId, _amount, cityId) => {
    bills.push([buildingId, cityId]);
    return { success: true };
  };
  const car = new THREE.Object3D();
  car.userData.fuel = 0.5;
  new ServiceStop().update(world, 64 + 5.5, 5.5, 0, car, 0.1);
  assert.deepEqual(bills, [['gas', 'east']]);
});

test('a door in another town can be used, and is found again by its key', () => {
  const home = new ObstacleMap(64, [{ x0: 10, z0: 10, x1: 11, z1: 11, top: 0.5, entrance: { key: 'h', x: 10.5, z: 11, fx: 0, fz: 1, label: 'home' } }]);
  const east = new ObstacleMap(64, [{ x0: 4, z0: 4, x1: 5, z1: 5, top: 0.5, entrance: { key: 'e', x: 4.5, z: 5, fx: 0, fz: 1, label: 'shop' } }]);
  const obstacles = new RegionObstacles(home, 64, (dx, dz) => dx === 1 && dz === 0 ? east : null);
  assert.equal(obstacles.entranceNear(10.5, 11.1)?.key, 'h');
  const door = obstacles.entranceNear(64 + 4.5, 5.1)!;
  assert.equal(door.key, '1,0:e');
  assert.equal(door.x, 64 + 4.5);
  assert.equal(door.label, 'shop');
  assert.equal(obstacles.entranceNear(64 + 4.5, 4.9), null, 'not from behind the wall');
  assert.equal(obstacles.entrance('1,0:e'), door, 'the same door each time');
  assert.equal(obstacles.entrance('h')?.key, 'h');
  assert.equal(obstacles.entrance('2,0:e'), null);
});

test('ramming a container ship is a marine accident, not a drive-through', () => {
  const world = regionWorld();
  const boat = new BoatTraveller();
  assert.ok(boat.place(world, 64 + 40, 30, true));
  // A moored container ship lies across her bow, broadside on.
  const fx = Math.cos(boat.yaw), fz = -Math.sin(boat.yaw);
  const ship = { id: 7, kind: 'cargo', x: boat.x + fx * 2.2, z: boat.z + fz * 2.2, yaw: boat.yaw + Math.PI / 2,
    halfLength: 1.54, halfBeam: 0.55, vx: 0, vz: 0, mass: 3.2 * 1.09 * 4 };
  const strikes: number[] = [];
  const crashes: number[] = [];
  (world as any).boats = {
    getHulls: () => [ship],
    getBoats: () => [],
    strike: (_id: number, _dvx: number, _dvz: number, _sx: number, _sz: number, strength: number) => strikes.push(strength),
  };
  world.onCrash = strength => crashes.push(strength);
  const input = { forward: true, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
  for (let i = 0; i < 200; i++) boat.update(1 / 30, input, world);
  const ahead = (boat.x - ship.x) * fx + (boat.z - ship.z) * fz;
  assert.ok(ahead < -(0.55 + 0.3), `the yacht stays outside the ship's hull (${ahead.toFixed(2)})`);
  assert.ok(crashes.length > 0 && crashes[0] > 0.2, 'the strike is heard as a crash');
  assert.ok(strikes.some(s => s > 0), 'the ship is told it was struck');
  assert.match(boat.prompt() ?? '', /container ship|Hull/);
  boat.dispose();
});

function lakeWorld() {
  const traffic = { getCars: () => [], nearestRideable: () => null, setPlayer() {}, motionOf: () => ({ vx: 0, vz: 0, spin: 0 }) };
  const boats = { getBoats: () => [], getHulls: () => [], nearestRideable: () => null };
  const world = new ExploreWorld(traffic as never, boats as never, {} as never, () => new ObstacleMap(32, []));
  const grid = createEmptyGrid(32);
  for (let x = 10; x < 20; x++) for (let z = 0; z < 32; z++) grid[x][z].terrain = 'water';
  world.sync({ grid, buildings: [] } as never);
  return world;
}
const still = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, door: false, fire: false, lookX: 0, lookY: 0 };

test('a walker runs off the bank into the water and swims, then climbs back out', async () => {
  const { SwimTraveller } = await import('../src/world/explore/SwimTraveller.ts');
  const world = lakeWorld();
  const walker = new WalkTraveller();
  assert.ok(walker.place(world, 9.5, 5.5, true, { yaw: 0 }));
  walker.face(0);
  let steps = 0;
  while (!walker.handoff && steps++ < 600) walker.update(1 / 60, { ...still, forward: true, shift: true }, world);
  assert.ok(walker.handoff, `went in (stopped at ${walker.x.toFixed(2)})`);
  assert.equal(walker.handoff!.kind, 'swim');
  assert.ok(walker.handoff!.x > 10, `into the water at ${walker.handoff!.x.toFixed(2)}`);
  const swimmer = new SwimTraveller();
  assert.ok(swimmer.place(world, walker.handoff!.x, walker.handoff!.z, true, { yaw: walker.handoff!.yaw }));
  assert.ok(Math.abs(swimmer.x - walker.handoff!.x) < 1e-9, 'swims from right where it went in');
  // Turn round and swim back to the bank.
  swimmer.face(Math.PI);
  steps = 0;
  while (!swimmer.handoff && steps++ < 1200) swimmer.update(1 / 60, { ...still, forward: true }, world);
  assert.equal(swimmer.handoff?.kind, 'walk');
  assert.ok(swimmer.handoff!.x < 10, 'back out on the bank');
  walker.dispose(); swimmer.dispose();
});

test('walkers can cross from raised shore onto the cargo quay and marina berths', async () => {
  const { createServiceModel, modelObstacles } = await import('../src/world/ServiceModels.ts');
  const { connectWaterfrontToShore } = await import('../src/world/MaritimeModels.ts');
  const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
  for (const type of [BuildingType.WATERFRONT_MARINA, BuildingType.WATERFRONT_PORT]) {
    const grid = createEmptyGrid(64);
    for (let x = 0; x < 64; x++) {
      for (let z = 0; z < 20; z++) grid[x][z].terrain = 'water';
    }
    const building = { id: type, type, position: { x: 20, z: 20 }, placedBy: 'p', placedAt: 0, orientation: 'EW' as const };
    setGridBuilding(grid, building);
    const model = createServiceModel(building, CITY_STYLES.classic, grid);
    model.position.y = .32;
    connectWaterfrontToShore(model, type, { heightAt: () => 0 } as never, grid);
    const map = new ObstacleMap(64, modelObstacles(model));
    const world = new ExploreWorld({} as never, {} as never, {} as never, () => map);
    world.sync({ grid, buildings: [building] } as never);
    const walker = Object.create(WalkTraveller.prototype);
    const deckEnd = type === BuildingType.WATERFRONT_MARINA ? 9.5 : 14.1;
    const rear = type === BuildingType.WATERFRONT_MARINA ? 22 : 23;

    let feet = .01;
    for (let z = rear + 1.1; z >= deckEnd; z -= .01) {
      const x = model.position.x;
      assert.equal(walker.blocked(world, x, z, feet), false, `${type}: shore-to-pier path at ${z}`);
      feet = Math.max(world.groundY(x, z), map.walkableTopAt(x, z, feet + .06));
    }
    assert.ok(feet > .38);

    if (type === BuildingType.WATERFRONT_MARINA) {
      const fingerZ = 20 - 1.05 - 2.5 * .68;
      assert.equal(walker.blocked(world, model.position.x + 1.2, fingerZ, feet), false);
      assert.equal(walker.blocked(world, model.position.x + 1.2, fingerZ + .34, feet), true);
    }
  }
});

test('walking across a yacht gangway reaches the aft and sun decks and returns to the pier', async () => {
  const { createDockedYachtAccess } = await import('../src/world/SuperyachtDecks.ts');
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const pierY of [.064, .19]) {
      const x = 20.5, z = 20.5;
      const fx = Math.round(Math.cos(yaw)), fz = Math.round(-Math.sin(yaw));
      const point = (along: number, side: number) => [x + fx * along - fz * side, z + fz * along + fx * side] as const;
      const [x0, z0] = point(-1.4, .335), [x1, z1] = point(.4, .9);
      const pier = new ObstacleMap(64, [{
        x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), top: pierY, walkable: true,
      }]);
      const access = createDockedYachtAccess(x, z, yaw, .012, pierY);
      const yacht = new ObstacleMap(64, access.boxes);
      const boats = { dockedVesselObstacles: () => yacht };
      const world = new ExploreWorld({} as never, boats as never, {} as never, () => pier);
      const grid = createEmptyGrid(64);
      for (const column of grid) for (const cell of column) cell.terrain = 'water';
      world.sync({ grid, buildings: [] } as never);
      const walker = Object.create(WalkTraveller.prototype);
      let feet = pierY;
      const path = [[-.855, .55], [-.855, .118], [-.738, .118], [-.56, .128], [-.30, .128], [-.29, 0], [-.1, 0]];
      const follow = (route: number[][]) => {
        for (let i = 1; i < route.length; i++) {
          const [a, b] = route[i - 1], [c, d] = route[i];
          const steps = Math.ceil(Math.hypot(c - a, d - b) / .002);
          for (let step = 1; step <= steps; step++) {
            const along = a + (c - a) * step / steps, side = b + (d - b) * step / steps;
            const [px, pz] = point(along, side);
            assert.equal(walker.blocked(world, px, pz, feet), false,
              `Clear deck route at ${along.toFixed(3)}, ${side.toFixed(3)}, feet ${feet.toFixed(3)}, pier ${pierY}`);
            feet = world.obstacles.walkableTopAt(px, pz, feet + .06);
            assert.ok(Number.isFinite(feet));
          }
        }
      };
      follow(path);
      assert.ok(Math.abs(feet - .235) < .001);
      follow(path.slice().reverse());
      assert.equal(feet, pierY);
      follow([ ...path.slice(0, 4), [-.536, -.138], [.61, -.138], [.61, 0] ]);
      assert.ok(Math.abs(feet - .144) < .001);
      access.dispose();
    }
  }
});

test('cargo gangways connect both quays to the ship viewing deck and back', async () => {
  const { CARGO_DECK_HEIGHT, createDockedCargoAccess } = await import('../src/world/CargoShipDecks.ts');
  const { FREIGHT_BERTH_GAP } = await import('../src/world/MaritimeLayout.ts');
  const { vesselPoint } = await import('../src/world/VesselDecks.ts');
  const grid = createEmptyGrid(32);
  for (const column of grid) for (const cell of column) cell.terrain = 'water';

  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const side of [-1, 1]) for (const pierY of [.064, .384]) {
      const point = (along: number, across: number) => vesselPoint(15.5, 15.5, yaw, along, side * across);
      const [x0, z0] = point(-3, FREIGHT_BERTH_GAP), [x1, z1] = point(3, 2);
      const pier = new ObstacleMap(32, [{
        x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), top: pierY, walkable: true,
      }]);
      const access = createDockedCargoAccess(15.5, 15.5, yaw, .012, pierY, side);
      const decks = new ObstacleMap(32, access.boxes);
      const boats = { dockedVesselObstacles: () => decks };
      const world = new ExploreWorld({} as never, boats as never, {} as never, () => pier);
      world.sync({ grid, buildings: [] } as never);
      const walker = Object.create(WalkTraveller.prototype);
      let feet = pierY;
      const route = [[1.415, 1.04], [1.415, .376], [1.415, -.376], [-1.26, -.376]];
      const follow = (path: number[][]) => {
        for (let i = 1; i < path.length; i++) {
          const [a, b] = path[i - 1], [c, d] = path[i];
          const steps = Math.ceil(Math.hypot(c - a, d - b) / .003);
          for (let step = 1; step <= steps; step++) {
            const [x, z] = point(a + (c - a) * step / steps, b + (d - b) * step / steps);
            assert.equal(walker.blocked(world, x, z, feet), false, `gangway or viewing deck blocked at ${x}, ${z} from height ${feet}`);
            feet = world.obstacles.walkableTopAt(x, z, feet + .06);
            assert.ok(Number.isFinite(feet));
          }
        }
      };
      follow(route);
      assert.ok(Math.abs(feet - (.012 + CARGO_DECK_HEIGHT)) < .001);
      const [cx, cz] = point(-.5, 0);
      assert.equal(walker.blocked(world, cx, cz, feet), true, 'cargo working area is closed to pedestrians');
      follow([...route].reverse());
      assert.equal(feet, pierY);
      access.dispose();
    }
  }
});

test('the ferry terminal can be walked from the shore, and its ferry boarded up to the passenger deck and back', async () => {
  const { BoatManager } = await import('../src/world/BoatManager.ts');
  const { createServiceModel, modelObstacles } = await import('../src/world/ServiceModels.ts');
  const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
  const { connectWaterfrontToShore } = await import('../src/world/MaritimeModels.ts');
  const { vesselPoint } = await import('../src/world/VesselDecks.ts');
  for (const facing of ['N', 'S', 'W', 'E'] as const) for (const padY of [0, .1]) {
    const grid = createEmptyGrid(64);
    for (let x = 0; x < 64; x++) for (let z = 0; z < 64; z++) {
      const out = { N: 21 - z, S: z - 40, W: 21 - x, E: x - 40 }[facing];
      if (out > 0) grid[x][z].terrain = 'water';
    }
    const across = facing === 'N' || facing === 'S';
    const position = { N: { x: 30, z: 20 }, S: { x: 30, z: 40 }, W: { x: 20, z: 30 }, E: { x: 40, z: 30 } }[facing];
    const building = { id: 'terminal', type: BuildingType.WATERFRONT_FERRY, position, placedBy: 'p', placedAt: 0, orientation: across ? 'EW' as const : 'NS' as const };
    setGridBuilding(grid, building);
    const state = { id: 'c', grid, buildings: [building] } as never;
    const model = createServiceModel(building, CITY_STYLES.classic, grid);
    model.position.y = padY;
    connectWaterfrontToShore(model, building.type, { heightAt: () => 0 } as never, grid);
    const pier = new ObstacleMap(64, modelObstacles(model));

    const boats = new BoatManager(new THREE.Scene());
    boats.setMaxBoats(1);
    boats.setPierDeckHeight((x, z) => pier.walkableTopAt(x, z, Infinity));
    assert.ok(boats.dispatchVesselToBuilding(building.id, state));
    const ferry = (boats as any).boats[0];
    ferry.mesh.name = 'passenger-ferry'; // Node has no model loader; the decks are the model's.
    for (let i = 0; i < 2400 && ferry.phase !== 'docked'; i++) boats.update(.05, state);
    assert.equal(ferry.phase, 'docked');
    const world = new ExploreWorld({} as never, boats, {} as never, () => pier);
    world.sync(state);
    const walker = Object.create(WalkTraveller.prototype);
    for (let i = 0; i < 40; i++) boats.update(.05, state); // The ramp comes down.
    // From the street behind the terminal, down the road, over the ramp and up the stair by the bow, then right round the deck.
    const route = [[5.3, 0], [2.3, 0], [1.6, .3], [1.1, .462], [.95, .466], [.35, .466], [.3, .335], [-1.2, .335], [-1.3, -.4], [-1, -.335], [.3, -.335], [1.25, -.3], [1.3, 0]];
    assert.ok(boats.canStepAshore(ferry));
    let feet = .01;
    const follow = (path: number[][]) => {
      for (let i = 1; i < path.length; i++) {
        const [a, b] = path[i - 1], [c, d] = path[i];
        const steps = Math.ceil(Math.hypot(c - a, d - b) / .003);
        for (let step = 1; step <= steps; step++) {
          const along = a + (c - a) * step / steps, side = b + (d - b) * step / steps;
          const [x, z] = vesselPoint(ferry.x, ferry.z, ferry.yaw, along, side);
          assert.equal(walker.blocked(world, x, z, feet), false, `${facing}, pad ${padY}: blocked at ${along.toFixed(3)}, ${side.toFixed(3)}, feet ${feet.toFixed(3)}`);
          feet = Math.max(world.groundY(x, z), world.obstacles.walkableTopAt(x, z, feet + .06));
        }
      }
    };
    follow(route);
    assert.ok(Math.abs(feet - (.012 + .42)) < 1e-6, 'stands on the passenger deck');
    for (const [along, side, deck] of [
      [1.46, 0, .42], [0, .52, .42], [0, -.52, .42], [.9, 0, .42], [.65, .4, .42], // rails, house and the stair's guard
      [0, .56, .1014], [-1.84, 0, .1014], [1.6, .48, .1014], // plating and the raised stern ramp
    ]) {
      const [x, z] = vesselPoint(ferry.x, ferry.z, ferry.yaw, along, side);
      assert.equal(walker.blocked(world, x, z, .012 + deck), true, `rail or wall at ${along}, ${side}`);
    }
    follow(route.slice().reverse());

    // By car: from the street onto the car deck, right through to its far end, without going through the water.
    const driver = new CarTraveller(false);
    Object.assign(driver, { halfLength: .17, halfWidth: .075, top: .13 });
    const put = (along: number, snap: boolean) => {
      [driver.x, driver.z] = vesselPoint(ferry.x, ferry.z, ferry.yaw, along, 0);
      driver.yaw = ferry.yaw + Math.PI;
      (driver as any).settle(world, snap ? 0 : .02, snap);
    };
    put(4.5, true);
    for (let along = 4.5; along >= -1.5; along -= .01) {
      put(along, false);
      assert.equal((driver as any).contacts(world, driver.x, driver.z, driver.yaw), 0, `${facing}, pad ${padY}: car blocked at ${along.toFixed(2)}`);
      assert.equal((driver as any).depth(world), 0, `${facing}, pad ${padY}: car in the water at ${along.toFixed(2)}`);
    }
    assert.ok(Math.abs((driver as any).floor - (.012 + .1014)) < 1e-6, 'on the car deck');
    assert.ok(Math.abs(driver.getOut().y! - (.012 + .1014)) < 1e-6, 'and its driver gets out there, not on the deck above');
    driver.dispose();
    boats.clear();
  }
});

test('a waterfront model with no deck of its own gets no shore ramp', async () => {
  const { connectWaterfrontToShore } = await import('../src/world/MaritimeModels.ts');
  for (const type of [BuildingType.WATERFRONT_DOCK, BuildingType.WATERFRONT_MARINA,
    BuildingType.WATERFRONT_PORT, BuildingType.WATERFRONT_FERRY]) {
    const model = new THREE.Group();
    model.position.y = .32;
    connectWaterfrontToShore(model, type, { heightAt: () => 0 } as never);
    assert.equal(model.children.length, 0, type);
  }
});
