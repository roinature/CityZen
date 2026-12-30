import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, TRUE_TERRAIN_SCALE, ZoneDensity, buildHeightField, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {}, fillStyle: '' }),
  }),
};

const { StreetFurniture } = await import('../src/world/StreetFurniture.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, createRoadSurface } = await import('../src/world/RoadSurface.ts');
const { setGround } = await import('../src/world/ground.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });

for (const ground of [null, hills]) {
  test(`streetlight glow follows the pavement without covering ankles (${ground ? 'hills' : 'flat'})`, () => {
    setGround(ground);
    const furniture = new StreetFurniture();
    const placed = town(), roads = indexRoads(placed);
    const surface = createRoadSurface(placed, roads, 64, { style: CITY_STYLES.classic, crossings: true });
    try {
      furniture.rebuild(placed, roads, 64, CITY_STYLES.classic, false);
      furniture.alignStreetlightGlow(surface.geometry);
      const pools = furniture.group.getObjectByName('streetlight-glow-pools') as THREE.InstancedMesh;
      assert.ok(pools);
      assert.equal(pools.count, 1);
      const actual = pools.geometry.getAttribute('position');
      const paving = surface.geometry.getAttribute('position');
      const vertices = new Set<string>();
      for (let i = 0; i < paving.count; i++) vertices.add(`${paving.getX(i)},${paving.getY(i)},${paving.getZ(i)}`);
      assert.ok(actual.count > 0);
      for (let i = 0; i < actual.count; i++) {
        assert.ok(vertices.has(`${actual.getX(i)},${actual.getY(i)},${actual.getZ(i)}`), 'glow sits exactly on rendered paving');
      }
      // The paving is rebuilt on its own when a building develops: the light has to survive being fitted again.
      furniture.alignStreetlightGlow(surface.geometry);
      const again = furniture.group.getObjectByName('streetlight-glow-pools') as THREE.InstancedMesh;
      assert.equal(again.geometry.getAttribute('position').count, actual.count, 'fitted again, the light stays');
      assert.ok((pools.material as THREE.Material).polygonOffset, 'depth bias prevents z fighting without raising the glow');
    } finally {
      furniture.clear();
      surface.geometry.dispose();
      (surface.material as THREE.Material).dispose();
      setGround(null);
    }
  });
}

function town(): PlacedBuilding[] {
  const placed: PlacedBuilding[] = [];
  const add = (type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}) =>
    placed.push({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...extra });
  for (let x = 10; x < 50; x++) add(BuildingType.ROAD_STREET, x, 30, { orientation: 'EW' });
  for (let z = 10; z < 50; z++) if (z !== 30) add(BuildingType.ROAD_STREET, 30, z, { orientation: 'NS' });
  for (let x = 12; x < 48; x += 2) {
    add(BuildingType.ZONE_RESIDENTIAL, x, 29, { density: ZoneDensity.MEDIUM, developmentLevel: 2 });
    add(BuildingType.ZONE_COMMERCIAL, x, 31, { density: ZoneDensity.HIGH, developmentLevel: 2 });
  }
  return placed;
}

test('street props, trees and pedestrians stand on raised ground', () => {
  const placed = town();
  setGround(hills);
  try {
    const furniture = new StreetFurniture();
    furniture.rebuild(placed, indexRoads(placed), 64, CITY_STYLES.classic, true);
    const m = new THREE.Matrix4();
    let checked = 0;
    furniture.group.traverse(object => {
      if (!(object instanceof THREE.InstancedMesh)) return;
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, m);
        const [x, y, z] = [m.elements[12], m.elements[13], m.elements[14]];
        // Nothing sits more than a whisker below the ground at its spot, or floats a cell above it.
        const above = y - hills.heightAt(x, z);
        assert.ok(above > -0.06 && above < 1.5, `${object.name || 'prop'} is ${above.toFixed(3)} above the ground at ${x.toFixed(2)},${z.toFixed(2)}`);
        checked++;
      }
    });
    assert.ok(checked > 50, `checked ${checked} props`);
  } finally {
    setGround(null);
  }
});
