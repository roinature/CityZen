import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE } from '@cityzen/shared';
import type { RoadMap, RoadTile } from '../src/world/RoadSurface.ts';
import type { BuildingEntrance } from '../src/world/explore/ObstacleMap.ts';
import type { ExploreWorld } from '../src/world/explore/ExploreWorld.ts';
import type { Rideable } from '../src/world/CarManager.ts';
import type { CameraShot, ExploreInput } from '../src/world/explore/types.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { shopRoadFacing } = await import('../src/world/CityBuildings.ts');
const { SIDES } = await import('../src/world/RoadSurface.ts');
const { dealershipDeliverySpot } = await import('../src/world/explore/CarTraveller.ts');
const { WalkTraveller } = await import('../src/world/explore/WalkTraveller.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');

if (typeof document === 'undefined') {
  const ctx = {
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    fillStyle: '',
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };
}

function roadMap(entries: Array<[number, number, BuildingType]>): RoadMap {
  const map = new Map<string, RoadTile>();
  for (const [x, z, type] of entries) {
    map.set(`${x},${z}`, {
      x, z, type,
      building: { id: `r-${x}-${z}`, type, position: { x, z } } as RoadTile['building'],
    });
  }
  return map;
}

const idleInput = (over: Partial<ExploreInput> = {}): ExploreInput => ({
  forward: 0, right: 0, run: false, brake: false, climb: 0,
  lookX: 0, lookY: 0, use: false, door: false, garage: false,
  action: false, actionHeld: false, aim: false, crouch: false, reload: false,
  ...over,
});

test('shops directly adjacent to paved roads on any side always face the road', () => {
  for (let side = 0; side < 4; side++) {
    const [dx, dz] = SIDES[side];
    const roads = roadMap([[5 + dx, 5 + dz, BuildingType.ROAD_STREET]]);
    assert.equal(shopRoadFacing(5, 5, 1, 1, roads, 0.5), side, `expected shop to face side ${side}`);
  }
});

test('shops adjacent to dirt roads or highways still face the road', () => {
  const dirtNorth = roadMap([[5, 4, BuildingType.ROAD_DIRT]]);
  assert.equal(shopRoadFacing(5, 5, 1, 1, dirtNorth, 0.2), 3);

  const highwayWest = roadMap([[4, 5, BuildingType.ROAD_HIGHWAY]]);
  assert.equal(shopRoadFacing(5, 5, 1, 1, highwayWest, 0.8), 2);
});

test('shops set back multiple tiles from a road face toward the nearest road', () => {
  // Road 2 tiles to the North (-z)
  assert.equal(shopRoadFacing(5, 5, 1, 1, roadMap([[5, 3, BuildingType.ROAD_STREET]]), 0.5), 3);
  // Road 3 tiles to the West (-x)
  assert.equal(shopRoadFacing(5, 5, 1, 1, roadMap([[2, 5, BuildingType.ROAD_STREET]]), 0.5), 2);
  // Road 2 tiles to the East (+x)
  assert.equal(shopRoadFacing(5, 5, 1, 1, roadMap([[7, 5, BuildingType.ROAD_STREET]]), 0.5), 0);
  // Road 2 tiles to the South (+z)
  assert.equal(shopRoadFacing(5, 5, 1, 1, roadMap([[5, 7, BuildingType.ROAD_STREET]]), 0.5), 1);
});

test('multi-tile shops prefer the side with wider road frontage', () => {
  // 2x1 lot at (5,5)-(6,5): full road along North (5,4) and (6,4), single road tile on East (7,5)
  const roads = roadMap([
    [5, 4, BuildingType.ROAD_STREET],
    [6, 4, BuildingType.ROAD_STREET],
    [7, 5, BuildingType.ROAD_STREET],
  ]);
  assert.equal(shopRoadFacing(5, 5, 2, 1, roads, 0.1), 3);
});

test('dealershipDeliverySpot parks parallel to the curb with the driver side facing the shop', () => {
  for (const [fx, fz] of SIDES) {
    const door = { x: 10, z: 10, fx, fz };
    const spot = dealershipDeliverySpot(door);
    // Outward from the door along (fx, fz)
    const dotOut = (spot.x - door.x) * fx + (spot.z - door.z) * fz;
    assert.ok(dotOut > 0.35 && dotOut < 0.65, `expected car outside door, got dotOut=${dotOut}`);
    // Driver side (-1) outward vector is (sin(yaw)*-1, cos(yaw)*-1), which must point toward the shop (-fx, -fz)
    const driverSideX = -Math.sin(spot.yaw);
    const driverSideZ = -Math.cos(spot.yaw);
    const towardShop = driverSideX * (-fx) + driverSideZ * (-fz);
    assert.ok(towardShop > 0.99, `expected driver side to face shop, got ${towardShop}`);
  }
});

test('dealershipDeliverySpot avoids overlapping an already-parked car at the curb', () => {
  const door = { x: 10, z: 10, fx: 0, fz: 1 };
  const primary = dealershipDeliverySpot(door);
  const existingCar = {
    id: 1, x: primary.x, z: primary.z, yaw: primary.yaw, v: 0, mesh: new THREE.Group(),
  } as Rideable;
  const world = {
    obstacles: new ObstacleMap(32, []),
    traffic: { getCars: () => [existingCar] },
  } as unknown as Pick<ExploreWorld, 'obstacles' | 'traffic'>;
  const second = dealershipDeliverySpot(door, world);
  assert.ok(Math.hypot(second.x - primary.x, second.z - primary.z) >= 0.36, 'second car should not overlap first');
});

test('WalkTraveller exitAndBoardCar walks out of the dealership and hands off to drive the waiting car', () => {
  const door: BuildingEntrance = {
    key: 'dealership-1', x: 10, z: 10, fx: 0, fz: 1,
    label: 'car dealership', name: 'Car dealership', shop: 'cars',
  };
  const spot = dealershipDeliverySpot(door);
  const carMesh = new THREE.Group();
  const target: Rideable & { leaving: number } = {
    id: 42, x: spot.x, z: spot.z, yaw: spot.yaw, v: 0, mesh: carMesh, leaving: -1,
  };
  const world = {
    obstacles: new ObstacleMap(32, []),
    groundY: () => 0,
    surfaceAt: () => 'paved',
    inBounds: () => true,
    typeAt: () => undefined,
    traffic: { getCars: () => [target], nearestRideable: () => null },
    shopOpen: () => true,
  } as unknown as ExploreWorld;

  const walker = new WalkTraveller();
  walker.exitAndBoardCar(world, target, door, 'Fiesta');

  assert.equal(walker.isCutscene, true);
  assert.equal(walker.prompt(), 'Picking up your Fiesta…');

  // Camera produces a 3/4 street-side establishing shot
  const shot: CameraShot = { position: new THREE.Vector3(), look: new THREE.Vector3(), rigid: false };
  walker.shot(0, shot);
  assert.ok(shot.position.z > target.z * CELL_SIZE, 'cutscene camera should sit on the street side looking back');

  // Movement keys during the cutscene must not cancel it; stepping forward completes the walk and hands off to drive
  for (let i = 0; i < 200 && !walker.handoff; i++) {
    walker.update(0.05, idleInput({ forward: -1, right: 1 }), world);
  }
  assert.ok(walker.handoff, 'cutscene should finish with a drive handoff');
  assert.equal(walker.handoff!.kind, 'drive');
  assert.equal(walker.handoff!.target, target);
  walker.dispose();
});
