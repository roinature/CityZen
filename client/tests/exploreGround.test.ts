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
