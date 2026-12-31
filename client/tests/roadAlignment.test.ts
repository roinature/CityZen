import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, ZoneDensity, planFreeformTransport, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
}});
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { roadFacingFit, roadFitDirection, roadFitPoint, roadFitObstacle, roadFitMatrix, alignModelToRoad } = await import('../src/world/RoadAlignment.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const roads: PlacedBuilding[] = planFreeformTransport([{ x: 4.5, z: 5.5 }, { x: 16.5, z: 11.5 }], BuildingType.ROAD_STREET, 40)
  .map((p, i) => ({ id: `road${i}`, type: BuildingType.ROAD_STREET, position: p.position, placedBy: '', placedAt: 0, freeformSegments: p.segments }));
const site = { x: 8, z: 5, w: 1, d: 1 };

test('road-facing facade is perpendicular to a diagonal road and fits its reserved lot', () => {
  const fit = roadFacingFit(site, { x: 0, z: 1 }, indexRoads(roads)); assert.ok(fit);
  const direction = roadFitDirection({ x: 0, z: 1 }, fit);
  assert.ok(Math.abs(direction.x + 1 / Math.sqrt(5)) < 1e-6);
  assert.ok(Math.abs(direction.z - 2 / Math.sqrt(5)) < 1e-6);
  for (const x of [8, 9]) for (const z of [5, 6]) {
    const p = roadFitPoint({ x, z }, fit);
    assert.ok(p.x >= 8 && p.x <= 9 && p.z >= 5 && p.z <= 6);
    const matrix = new THREE.Matrix4().setPosition(x * CELL_SIZE, 0, z * CELL_SIZE);
    roadFitMatrix(matrix, fit);
    assert.ok(Math.abs(matrix.elements[12] / CELL_SIZE - p.x) < 1e-9);
    assert.ok(Math.abs(matrix.elements[14] / CELL_SIZE - p.z) < 1e-9);
  }
});

test('rotated doors and oriented collision agree; the empty AABB corners stay walkable', () => {
  const fit = roadFacingFit(site, { x: 0, z: 1 }, indexRoads(roads)); assert.ok(fit);
  const raw = { x0: 8.1, z0: 5.1, x1: 8.9, z1: 5.9, top: 1,
    entrance: { key: 'house', x: 8.5, z: 5.93, fx: 0, fz: 1, label: 'house' } };
  const o = roadFitObstacle(raw, fit), map = new ObstacleMap(40, [o]), door = o.entrance!;
  assert.equal(map.hits(8.5, 5.5, .01), true);
  assert.equal(map.hits(o.x0 + .001, o.z0 + .001, 0), false);
  assert.equal(map.heightAt(o.x0 + .001, o.z0 + .001), 0);
  const outside = { x: door.x + door.fx * .1, z: door.z + door.fz * .1 };
  assert.equal(map.hits(outside.x, outside.z, .01), false);
  assert.equal(map.entranceNear(outside.x, outside.z)?.key, 'house');
});

test('a standalone civic model and its public door share the same alignment', () => {
  const model = new THREE.Group();
  model.add(new THREE.Mesh(new THREE.BoxGeometry(.8 * CELL_SIZE, CELL_SIZE, .8 * CELL_SIZE), new THREE.MeshBasicMaterial()));
  model.position.set(8.5 * CELL_SIZE, 0, 5.5 * CELL_SIZE);
  model.userData.entrance = { key: 'door', x: 8.5, z: 5.92, fx: 0, fz: 1, label: 'civic' };
  const fit = alignModelToRoad(model, site, indexRoads(roads), { x: 0, z: 1 }); assert.ok(fit);
  const expected = roadFitPoint({ x: 8.5, z: 5.92 }, fit), door = model.userData.entrance;
  assert.ok(Math.abs(door.x - expected.x) < 1e-6 && Math.abs(door.z - expected.z) < 1e-6);
  const bounds = new THREE.Box3().setFromObject(model);
  assert.ok(bounds.min.x >= site.x * CELL_SIZE && bounds.max.x <= (site.x + 1) * CELL_SIZE);
  assert.ok(bounds.min.z >= site.z * CELL_SIZE && bounds.max.z <= (site.z + 1) * CELL_SIZE);
});

test('developed zones align their geometry and doors deterministically on rebuild', () => {
  const lot: PlacedBuilding = { id: 'shop', type: BuildingType.ZONE_COMMERCIAL, position: { x: 8, z: 5 },
    placedBy: '', placedAt: 0, density: ZoneDensity.LOW, developmentLevel: 1 };
  const buildings = [...roads, lot], city = new CityBuildings();
  const show = () => city.rebuild(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1, featuredApartment: false });
  show();
  const entrance = city.getFootprints().find(o => o.entrance)?.entrance;
  assert.ok(entrance);
  assert.ok(Math.abs(entrance.fx + 1 / Math.sqrt(5)) < 1e-5);
  assert.ok(Math.abs(entrance.fz - 2 / Math.sqrt(5)) < 1e-5);
  assert.ok(city.getFootprints().some(o => !!o.oriented));
  const before = JSON.stringify(city.getFootprints()); show();
  assert.equal(JSON.stringify(city.getFootprints()), before);
  city.clear();
});

test('tile-only cities keep their original building orientation', () => {
  const tile: PlacedBuilding = { id: 'tile', type: BuildingType.ROAD_STREET, position: { x: 8, z: 6 }, placedBy: '', placedAt: 0 };
  assert.equal(roadFacingFit(site, { x: 0, z: 1 }, indexRoads([tile])), undefined);
});

test('distant building masses retain the road-facing rotation', async () => {
  const { TownImpostor } = await import('../src/world/TownImpostor.ts');
  const fit = roadFacingFit(site, { x: 0, z: 1 }, indexRoads(roads)); assert.ok(fit);
  const box = roadFitObstacle({ x0: 8.1, x1: 8.9, z0: 5.1, z1: 5.9, top: 1 }, fit);
  const m = { ...box, base: 0, wall: 1, roof: .1, hip: false, color: 0xffffff, roofColor: 0x777777, kind: 0, seed: .5, facade: 0 };
  const town = new TownImpostor([m], [], { value: 0 }, 0xaaaaaa);
  const mesh = town.group.getObjectByName('impostor-walls') as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(0, matrix);
  assert.ok(Math.abs(matrix.elements[2]) > .01);
  assert.ok(Math.abs(Math.atan2(-matrix.elements[2], matrix.elements[0]) - fit.yaw) < 1e-6);
  town.dispose();
});

test('a curved street produces curved/wedge-shaped building frontages instead of a rotated rectangle', async () => {
  const { roadFitDirection } = await import('../src/world/RoadAlignment.ts');
  const curve = Array.from({ length: 25 }, (_, i) => { const a = -Math.PI * .82 + i / 24 * Math.PI * .64;
    return { x: 10 + Math.cos(a) * 5, z: 10 + Math.sin(a) * 5 }; });
  const curvedRoads: PlacedBuilding[] = planFreeformTransport(curve, BuildingType.ROAD_STREET, 40).map((p, i) => ({
    id: 'arc'+i, type: BuildingType.ROAD_STREET, position: p.position, placedAt: 0, placedBy: '', freeformSegments: p.segments,
  }));
  const parcel = { x: 9, z: 3, w: 2, d: 1 };
  const fit = roadFacingFit(parcel, { x: 0, z: 1 }, indexRoads(curvedRoads), undefined, true);
  assert.ok(fit?.curve);
  const a = roadFitPoint({ x: 9, z: 4 }, fit), b = roadFitPoint({ x: 11, z: 4 }, fit), mid = roadFitPoint({ x: 10, z: 4 }, fit);
  assert.ok(Math.hypot(mid.x - (a.x + b.x) / 2, mid.z - (a.z + b.z) / 2) > .01, 'front edge has real curvature');
  const obstacle = roadFitObstacle({ x0: 9, x1: 11, z0: 3, z1: 4, top: 2 }, fit);
  assert.ok(obstacle.polygon && obstacle.polygon.length > 8);
  assert.ok(obstacle.polygon.every(p => p.x >= 9 && p.x <= 11 && p.z >= 3 && p.z <= 4));
  const leftNormal = roadFitDirection({ x: 0, z: 1 }, fit, { x: 9, z: 4 });
  const rightNormal = roadFitDirection({ x: 0, z: 1 }, fit, { x: 11, z: 4 });
  assert.ok(Math.hypot(leftNormal.x - rightNormal.x, leftNormal.z - rightNormal.z) > .04, 'doors/windows use the local facade direction');
});
