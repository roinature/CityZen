import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, TRUE_TERRAIN_SCALE, buildHeightField, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { drapeAt, drapeGeometry } = await import('../src/world/drape.ts');
const { setGround } = await import('../src/world/ground.ts');
const { createRoadSurface, indexRoads, RoadSurface } = await import('../src/world/RoadSurface.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });
const LIFT = 0.02;

/** A long flat strip at y = LIFT, two triangles spanning many cells and diagonals. */
function strip(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    3.2, LIFT, 10.1, 3.2, LIFT, 11.0, 41.7, LIFT, 10.1,
    41.7, LIFT, 10.1, 3.2, LIFT, 11.0, 41.7, LIFT, 11.0,
  ], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(18).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(18).fill(0.5), 3));
  return geometry;
}

test('flat ground leaves geometry untouched', () => {
  const geometry = strip();
  assert.equal(drapeGeometry(geometry, null), geometry);
  assert.equal(drapeGeometry(geometry, buildHeightField('judean-hills', undefined, { scale: 0 })), geometry);
});

test('draped triangles lie exactly on the ground, across cells and diagonals', () => {
  const draped = drapeGeometry(strip(), hills);
  const position = draped.attributes.position;
  assert.ok(position.count > 6 * 20, 'the strip was cut along the ground lines');
  assert.equal(draped.attributes.color.count, position.count);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    // Sample inside every piece, not only its corners.
    for (const [u, v] of [[1 / 3, 1 / 3], [0.6, 0.2], [0.1, 0.8], [0.45, 0.45]]) {
      p.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
      assert.ok(Math.abs(p.y - (hills.heightAt(p.x, p.z) + LIFT)) < 1e-4, `piece floats or sinks at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
    }
  }
});

test('vertical faces stay vertical', () => {
  // A kerb face: a rectangle from (5.3, 7.5) to (9.8, 7.5), 0.05 tall, as two triangles.
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute([
    5.3, 0, 7.5, 5.3, 0.05, 7.5, 9.8, 0, 7.5,
    9.8, 0, 7.5, 5.3, 0.05, 7.5, 9.8, 0.05, 7.5,
  ], 3));
  const draped = drapeGeometry(wall, hills);
  const position = draped.attributes.position;
  assert.ok(position.count > 6);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    assert.ok(Math.abs(z - 7.5) < 1e-6, 'the face stays in its plane');
    // Every point keeps its height above the ground: the bottom, the top, or on the shared diagonal.
    const above = position.getY(i) - hills.heightAt(x, z);
    const diagonal = 0.05 * (9.8 - x) / 4.5;
    assert.ok([0, 0.05, diagonal].some(h => Math.abs(above - h) < 1e-4), `point at x=${x.toFixed(2)} is ${above.toFixed(4)} above ground`);
  }
});

test('a busy road network drapes in reasonable time', () => {
  const roads: PlacedBuilding[] = [];
  for (let line = 4; line < 60; line += 6) {
    for (let i = 2; i < 62; i++) {
      roads.push({ id: `a${line},${i}`, type: BuildingType.ROAD_STREET, position: { x: i, z: line }, placedBy: 'p', placedAt: 0, orientation: 'EW' });
      if (i % 6 !== 4) roads.push({ id: `b${line},${i}`, type: BuildingType.ROAD_STREET, position: { x: line, z: i }, placedBy: 'p', placedAt: 0, orientation: 'NS' });
    }
  }
  const options = { style: CITY_STYLES.classic, crossings: true };
  const flat = createRoadSurface(roads, indexRoads(roads), 64, options);
  setGround(hills);
  try {
    const start = performance.now();
    const raised = createRoadSurface(roads, indexRoads(roads), 64, options);
    const ms = performance.now() - start;
    const ratio = raised.geometry.attributes.position.count / flat.geometry.attributes.position.count;
    console.log(`draped ${roads.length} road tiles in ${ms.toFixed(0)} ms, ${ratio.toFixed(1)}x the vertices`);
    assert.ok(ms < 3000);
  } finally {
    setGround(null);
  }
});

test('drapeAt keeps a piece in its owner\'s coordinates while it lies on the ground', () => {
  const disc = new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2);
  assert.equal(drapeAt(disc, null, 20, 30), disc);

  const owner = { x: 20.5, z: 30.25, y: 1.7 };
  const draped = drapeAt(disc, hills, owner.x, owner.z, owner.y);
  // The input is left alone.
  assert.equal(disc.attributes.position.getY(0), 0);
  const p = draped.attributes.position;
  assert.ok(p.count > disc.attributes.position.count);
  for (let i = 0; i < p.count; i++) {
    const wx = p.getX(i) + owner.x, wz = p.getZ(i) + owner.z;
    assert.ok(Math.hypot(p.getX(i), p.getZ(i)) <= 6 + 1e-4);
    assert.ok(Math.abs(p.getY(i) + owner.y - hills.heightAt(wx, wz)) < 1e-4);
  }
});

test('a surface kept as its town changes is the same as one built afresh', () => {
  const at = (type: BuildingType, x: number, z: number, more: Partial<PlacedBuilding> = {}): PlacedBuilding =>
    ({ id: `${type}${x},${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, orientation: 'EW', ...more });
  /** Triangles in any order: pieces are kept in the order they were first needed. */
  const triangles = (mesh: THREE.Mesh) => {
    const { position, normal, color } = mesh.geometry.attributes;
    const list: string[] = [];
    for (let i = 0; i < position.count; i += 3) {
      list.push([position, normal, color].map(a => Array.from(a.array.slice(i * 3, i * 3 + 9), n => n.toFixed(4)).join()).join('|'));
    }
    return list.sort();
  };
  const street = Array.from({ length: 20 }, (_, i) => at(BuildingType.ROAD_STREET, 10 + i, 20));
  const shops = Array.from({ length: 8 }, (_, i) => at(BuildingType.ZONE_COMMERCIAL, 12 + i, 21, { developmentLevel: 0 }));
  const town = [...street, ...shops, at(BuildingType.PARK, 12, 19)];
  const opened = town.map(b => b === shops[3] ? { ...b, developmentLevel: 1 } : b);
  const extended = [...opened, at(BuildingType.ROAD_STREET, 15, 22, { orientation: 'NS' }), at(BuildingType.ROAD_STREET, 30, 20)];
  const cleared = extended.filter(b => b.id !== shops[3].id && b.id !== street[2].id);
  const options = { style: CITY_STYLES.classic, crossings: true };
  const kept = new RoadSurface();
  try {
    for (const ground of [hills, null]) {
      setGround(ground);
      for (const [name, buildings] of Object.entries({ town, opened, extended, cleared, town2: town })) {
        const roads = indexRoads(buildings);
        assert.deepEqual(triangles(kept.build(buildings, roads, 64, options)), triangles(createRoadSurface(buildings, roads, 64, options)), name);
      }
    }
  } finally {
    setGround(null);
  }
});
