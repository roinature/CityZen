import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, createEmptyGrid } from '@cityzen/shared';
import type { BuildingEntrance } from '../src/world/explore/ObstacleMap.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { doorPois, outdoorPois } = await import('../src/world/explore/PointsOfInterest.ts');
const { FLOOR_PLANS } = await import('../src/world/floorplans/index.ts');

function outdoors(...lots: Array<[BuildingType, number, number]>) {
  const grid = createEmptyGrid();
  const types = new Map<string, BuildingType>();
  for (const [type, x, z] of lots) {
    const id = `b${x},${z}`;
    grid[x][z].buildingId = id;
    types.set(id, type);
  }
  return outdoorPois(grid, id => types.get(id), 0, 0, 'Town');
}

const door = (more: Partial<BuildingEntrance>): BuildingEntrance => ({ key: 'k', x: 3.5, z: 4, fx: 0, fz: 1, label: 'door', ...more });

test('parks and other scenery are not on the map', () => {
  assert.deepEqual(outdoors(
    [BuildingType.PARK, 1, 1], [BuildingType.ART_SCULPTURE_PARK, 3, 1], [BuildingType.PARKING, 5, 1],
    [BuildingType.GOV_MONUMENT, 7, 1], [BuildingType.TOUR_LANDMARK, 9, 1],
  ), []);
});

test('car services and moorings are, and a stunt track is one place', () => {
  const pois = outdoors(
    [BuildingType.GAS_STATION, 1, 1], [BuildingType.AUTO_GARAGE, 3, 1], [BuildingType.WATERFRONT_MARINA, 5, 1],
    [BuildingType.STUNT_STRAIGHT, 10, 1], [BuildingType.STUNT_LOOP, 11, 1], [BuildingType.STUNT_RAMP, 12, 1],
    [BuildingType.STUNT_RAMP, 20, 1],
  );
  assert.deepEqual(pois.map(p => p.category), ['car', 'car', 'boat', 'stunt', 'stunt']);
  assert.deepEqual(pois.slice(3).map(p => p.name), ['Stunt track', 'Stunt Ramp']);
});

test('every building with rooms is shown at its door, shops too, homes not', () => {
  for (const [type, floorPlan] of Object.entries(FLOOR_PLANS)) {
    const [poi] = doorPois([door({ floorPlan })], 64, 0);
    assert.ok(poi, `${type} is missing from the map`);
    assert.deepEqual([poi.x, poi.z], [67.5, 4]);
  }
  assert.equal(doorPois([door({ shop: 'guns' })], 0, 0)[0].category, 'shop');
  assert.deepEqual(doorPois([door({ label: 'house' })], 0, 0), []);
});
