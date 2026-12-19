import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, SIDEWALK } = await import('../src/world/RoadSurface.ts');
const { WORKS_FAMILIES, layoutWorks, worksFamily } = await import('../src/world/IndustrialWorks.ts');

const noise = (x: number, z: number, salt: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
const lot = (x: number, z: number, density: ZoneDensity, developmentLevel: number): PlacedBuilding =>
  ({ id: `i${x},${z}`, type: BuildingType.ZONE_INDUSTRIAL, position: { x, z }, placedBy: 'p', placedAt: 0, density, developmentLevel });

test('an estate mixes every family, and the same one never stands within three cells', () => {
  const seen = new Set<string>();
  for (let x = -13; x < 13; x++) for (let z = -13; z < 13; z++) {
    const family = worksFamily(x, z);
    seen.add(family);
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
      if ((dx || dz) && Math.hypot(dx, dz) <= 3) assert.notEqual(worksFamily(x + dx, z + dz), family);
    }
  }
  assert.equal(seen.size, WORKS_FAMILIES.length);
});

test('every family fits its lot at every size, level and direction', () => {
  for (const family of WORKS_FAMILIES) {
    if (family === 'classic') continue;
    for (const [w, d] of [[0.44, 0.66], [0.66, 0.44], [0.88, 0.88], [1.66, 0.66], [0.66, 1.66], [1.66, 1.66]])
      for (const level of [1, 2, 3]) for (const front of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) for (let seed = 0; seed < 6; seed++) {
        const h = 0.65 + level * 0.3;
        const { blocks, parts } = layoutWorks(family, { x: 5, z: 7, w, d, h, level, front }, channel => noise(seed, 3, channel));
        const name = `${family} ${w}×${d} level ${level} facing ${front}`;
        assert.ok(parts.some(p => p.shape === 'wall' || p.shape === 'office'), `${name} has walls with windows`);
        for (const b of blocks) {
          assert.ok(Math.abs(b.x - 5) + b.w / 2 <= w / 2 + 1e-6 && Math.abs(b.z - 7) + b.d / 2 <= d / 2 + 1e-6, `${name} block stays on its lot`);
        }
        for (const p of parts) {
          assert.ok(p.w > 0 && p.h > 0 && p.d > 0 && p.y >= 0, `${name} ${p.shape} has a size: ${JSON.stringify(p)}`);
          const turned = p.yaw !== undefined && Math.abs(Math.sin(p.yaw)) > 0.5;
          const hw = (turned ? p.d : p.w) / 2, hd = (turned ? p.w : p.d) / 2;
          // Canopies and eaves reach out a little, but not over the road.
          assert.ok(Math.abs(p.x - 5) + hw <= w / 2 + SIDEWALK / 2 && Math.abs(p.z - 7) + hd <= d / 2 + SIDEWALK / 2,
            `${name} ${p.shape} stays near its lot: ${JSON.stringify(p)}`);
        }
      }
  }
});

test('silos block the way, and stand in the town seen from afar', () => {
  const buildings: PlacedBuilding[] = [];
  for (let x = 0; x < 28; x++) for (let z = 0; z < 28; z++) {
    if (x % 4 && z % 3) buildings.push(lot(x, z, ZoneDensity.HIGH, 3));
    else buildings.push({ id: `r${x},${z}`, type: BuildingType.ROAD_STREET, position: { x, z }, placedBy: 'p', placedAt: 0 });
  }
  const city = new CityBuildings();
  city.rebuild(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1 });
  const drums = city.group.getObjectByName('roof-drums') as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4(), footprints = city.getFootprints(), massing = city.getMassing();
  let silos = 0;
  for (let i = 0; i < drums.count; i++) {
    drums.getMatrixAt(i, matrix);
    const [across, high] = [matrix.elements[0] / CELL_SIZE, matrix.elements[5] / CELL_SIZE];
    if (across < 0.2 || high < 0.3) continue;
    silos++;
    const x = matrix.elements[12] / CELL_SIZE, z = matrix.elements[14] / CELL_SIZE;
    for (const list of [footprints, massing]) {
      assert.ok(list.some(o => Math.abs((o.x0 + o.x1) / 2 - x) < 1e-4 && Math.abs((o.z0 + o.z1) / 2 - z) < 1e-4));
    }
  }
  assert.ok(silos > 0);
  for (const name of ['sawtooth-roofs', 'vault-roofs', 'gable-roofs-z', 'conveyors', 'round-tanks']) assert.ok(city.group.getObjectByName(name), name);
  city.clear();
  assert.equal(city.group.children.length, 0);
});
