import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CITY_WALL_STYLES, type HeightField, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const { CityWalls, GATE_CLEARANCE, createCityWallTile } = await import('../src/world/CityWalls.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { withGround } = await import('../src/world/ground.ts');

const put = (type: BuildingType, x: number, z: number): PlacedBuilding =>
  ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0 });
const town = [
  ...[2, 3, 4, 6, 7].map(x => put(BuildingType.CITY_WALL, x, 5)),
  ...[4, 5, 6].map(z => put(BuildingType.ROAD_STREET, 5, z)),
];

test('walls block the way, gates let traffic through', () => {
  for (const style of CITY_WALL_STYLES) {
    const walls = new CityWalls();
    walls.rebuild(town, style);
    const map = new ObstacleMap(20, [...walls.getObstacles()]);
    assert.ok(map.hits(3.5, 5.5, 0.03, 0), `${style} wall stops a walker`);
    for (const x of [5.1, 5.5, 5.9]) assert.ok(!map.hits(x, 5.5, 0.05, 0, GATE_CLEARANCE - 0.02), `${style} gate is open at ${x}`);
    walls.clear();
    assert.equal(walls.group.children.length, 0);
  }
});

test('the wall follows sloping ground, and its faces look outwards', () => {
  const slope = { scale: 1, heightAt: (x: number) => x * 0.2, padY: () => 0 } as unknown as HeightField;
  withGround(slope, () => {
    const walls = new CityWalls();
    walls.rebuild([put(BuildingType.CITY_WALL, 2, 5), put(BuildingType.CITY_WALL, 3, 5)], 'stone');
    const box = new THREE.Box3().setFromObject(walls.group);
    assert.ok(box.min.y < 0.5 && box.max.y > 1.2, `${box.min.y}..${box.max.y}`);
  });
  for (const style of CITY_WALL_STYLES) {
    const { position } = ((createCityWallTile(style, ['E', 'W'], true).children[0] as THREE.Mesh).geometry).attributes;
    // The signed volume of closed boxes and stakes is positive when their faces turn outwards.
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let volume = 0;
    for (let i = 0; i < position.count; i += 3) {
      a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, i + 1); c.fromBufferAttribute(position, i + 2);
      volume += a.dot(b.clone().cross(c)) / 6;
    }
    assert.ok(volume > 0, `${style} ${volume}`);
  }
});
