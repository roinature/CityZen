import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, TRUE_TERRAIN_SCALE, buildHeightField, type PlacedBuilding } from '@cityzen/shared';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
    return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });

const { createRoadSurface, indexRoads } = await import('../src/world/RoadSurface.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { setGround } = await import('../src/world/ground.ts');

test('streets and avenues keep soft wheel wear on flat and raised ground', () => {
  const roads: PlacedBuilding[] = [];
  for (let i = 4; i < 16; i++) {
    for (const type of [BuildingType.ROAD_STREET, BuildingType.ROAD_AVENUE, BuildingType.ROAD_HIGHWAY]) {
      const z = type === BuildingType.ROAD_STREET ? 8 : type === BuildingType.ROAD_AVENUE ? 18 : 28;
      roads.push({ id: type + '-' + i, type, position: { x: i, z }, placedBy: 'test', placedAt: 0, orientation: 'EW' });
    }
  }
  try {
    for (const raised of [false, true]) {
      setGround(raised ? buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE }) : null);
      const surface = createRoadSurface(roads, indexRoads(roads), 40, { style: CITY_STYLES.classic, crossings: true });
      const groups = [0, 0, 0];
      let softEdges = 0, otherDetails = 0;
      const detailChildren: THREE.Object3D[] = [];
      surface.traverse(child => detailChildren.push(child));
      for (const child of detailChildren) {
        if (child.name !== 'road-details' && child.name !== 'road-wear') continue;
        const mesh = child as THREE.Mesh;
        const position = mesh.geometry.getAttribute('position');
        const wear = mesh.geometry.getAttribute('roadWear');
        if (child.name === 'road-wear') {
          assert.equal((mesh.material as THREE.Material).depthWrite, false);
          assert.equal((mesh.material as THREE.Material).depthTest, true);
          assert.ok(mesh.renderOrder > surface.renderOrder);
        }
        const color = mesh.geometry.getAttribute('color');
        if (child.name === 'road-wear') assert.ok(wear);
        if (wear) assert.equal(wear.count, position.count);
        assert.equal(color.count, position.count);
        const material = mesh.material as THREE.Material;
        assert.equal(material.polygonOffset, false);
        for (let t = 0; t < position.count; t += 3) {
          if (!wear) { otherDetails++; continue; }
          const values = [0, 1, 2].map(k => wear.getX(t + k));
          for (const v of values) assert.ok(Number.isFinite(v) && v >= 0 && v <= 0.14 + 1e-6);
          if (values.some(v => v > 0)) {
            const z = position.getZ(t);
            groups[z < 13 ? 0 : z < 23 ? 1 : 2]++;
            if (values.some(v => v === 0)) softEdges++;
            assert.ok(Math.abs(Math.hypot(wear.getY(t), wear.getZ(t)) - 1) < 1e-4);
          } else otherDetails++;
        }
        mesh.geometry.dispose();
        material.dispose();
      }
      for (const count of groups) assert.ok(count > 0, 'each road type retains wheel wear');
      assert.ok(softEdges > 0);
      assert.ok(otherDetails > 0);
      surface.geometry.dispose();
      (surface.material as THREE.Material).dispose();
    }
  } finally {
    setGround(null);
  }
});
