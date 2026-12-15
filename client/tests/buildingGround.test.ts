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

const { CityBuildings, ZONE_TINT_LIFT } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');

const hills = buildHeightField('judean-hills', undefined, { scale: TRUE_TERRAIN_SCALE });

/** The 3×3 site on the hills with the most fall across it. */
function steepestSite(): { x: number; z: number } {
  let best = { x: 0, z: 0, fall: -1 };
  for (let x = 1; x < 60; x++) {
    for (let z = 1; z < 60; z++) {
      const { min, max } = hills.footprintRange({ x, z, w: 3, d: 3 });
      if (max - min > best.fall) best = { x, z, fall: max - min };
    }
  }
  assert.ok(best.fall > 0.3, 'the test needs a slope');
  return best;
}

function building(id: string, type: BuildingType, x: number, z: number, density?: ZoneDensity): PlacedBuilding {
  return { id, type, position: { x, z }, placedBy: 'p1', placedAt: 0, ...(density ? { density } : {}) };
}

/** Lowest y of any instance of a named mesh; boxes are anchored at their base. */
function lowestBase(group: THREE.Group, name: string): number {
  const mesh = group.getObjectByName(name) as THREE.InstancedMesh;
  const m = new THREE.Matrix4();
  let lowest = Infinity;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    lowest = Math.min(lowest, m.elements[13]);
  }
  return lowest;
}

test('a building on a slope stands on a pad at its highest ground, over a plinth', () => {
  const { x, z } = steepestSite();
  const placed = [building('h1', BuildingType.HEALTH_HOSPITAL, x, z)];
  const { min, max } = hills.footprintRange({ x, z, w: 3, d: 3 });
  const style = CITY_STYLES.classic;

  const flat = new CityBuildings();
  flat.rebuild(placed, indexRoads(placed), { style, skyline: 1 });
  flat.update(1);
  const flatBase = lowestBase(flat.group, 'walls');
  assert.equal(flat.group.getObjectByName('foundations'), undefined, 'flat ground needs no plinths');

  const raised = new CityBuildings();
  raised.rebuild(placed, indexRoads(placed), { style, skyline: 1, ground: hills });
  raised.update(1);
  assert.ok(Math.abs(lowestBase(raised.group, 'walls') - (flatBase + max)) < 1e-5, 'walls rise by the pad height');

  const plinth = raised.group.getObjectByName('foundations') as THREE.InstancedMesh;
  assert.equal(plinth.count, 1);
  const m = new THREE.Matrix4();
  plinth.getMatrixAt(0, m);
  const bottom = m.elements[13];
  const height = m.elements[5];
  assert.ok(bottom < min, 'the plinth reaches below the lowest ground');
  assert.ok(Math.abs(bottom + height - max) < 1e-5, 'the plinth tops out at the pad');
});

test('lot tints lie on the ground', () => {
  const { x, z } = steepestSite();
  const placed = [building('r1', BuildingType.ZONE_RESIDENTIAL, x, z, ZoneDensity.LOW)];
  const city = new CityBuildings();
  city.rebuild(placed, indexRoads(placed), { style: CITY_STYLES.classic, skyline: 1, ground: hills });
  const lots = city.group.getObjectByName('zone-tints') as THREE.Mesh;
  assert.equal(lots.visible, false, 'zone colours are hidden until the zone tool is selected');
  city.highlightZones(true);
  assert.equal(lots.visible, true);
  const position = lots.geometry.attributes.position;
  assert.ok(position.count > 4);
  for (let i = 0; i < position.count; i++) {
    const expected = hills.heightAt(position.getX(i), position.getZ(i)) + ZONE_TINT_LIFT;
    assert.ok(Math.abs(position.getY(i) - expected) < 1e-5);
  }
});
