import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BuildingType, CELL_SIZE, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, SIDES } = await import('../src/world/RoadSurface.ts');
const options = { style: CITY_STYLES.classic, skyline: 1 };
function lot(x: number, z: number, density = ZoneDensity.LOW): PlacedBuilding {
  return { id: `${x}:${z}`, type: BuildingType.ZONE_RESIDENTIAL, position: { x, z },
    placedBy: 'test', placedAt: 0, density, developmentLevel: 3 };
}
function withStreet(b: PlacedBuilding, facing: number) {
  const [dx, dz] = SIDES[facing];
  return [b, { ...b, id: 'road', type: BuildingType.ROAD_STREET,
    position: { x: b.position.x + dx, z: b.position.z + dz } }];
}
function snapshot(city: InstanceType<typeof CityBuildings>) {
  return city.group.children.filter(c => c instanceof THREE.InstancedMesh).map(mesh =>
    [mesh.name, Array.from(mesh.instanceMatrix.array), Array.from(mesh.instanceColor?.array ?? [])]);
}

test('all six families have finite geometry, repeatable designs, and the expected roof forms', () => {
  for (const density of [ZoneDensity.LOW, ZoneDensity.MEDIUM]) {
    const city = new CityBuildings();
    const seen = new Set<string>();
    for (let x = 0; x < 40; x++) {
      const placed = withStreet(lot(x * 3, 5, density), 1);
      const roads = indexRoads(placed);
      const unit = city['layOut'](placed, roads, options)[0];
      seen.add(unit.residential!.family);
      city.rebuild(placed, roads, options);
      city.update(1);
      const before = snapshot(city);
      city.rebuild(placed, roads, options);
      city.update(1);
      assert.deepEqual(snapshot(city), before);
      const bounds = new THREE.Box3().setFromObject(city.group);
      assert.ok(Number.isFinite(bounds.max.y) && bounds.max.y > bounds.min.y);
      for (const child of city.group.children) {
        if (!(child instanceof THREE.InstancedMesh)) continue;
        assert.ok(Array.from(child.instanceMatrix.array).every(Number.isFinite));
      }
      const family = unit.residential!.family;
      assert.equal(!!city.group.getObjectByName('house-roofs'), family === 'cottage');
      assert.equal(!!city.group.getObjectByName('gable-roofs-z'), family === 'gable');
      assert.equal(!!city.group.getObjectByName('residential-balconies'), density === ZoneDensity.MEDIUM);
      // Every structural part, including roofs and balconies, fits the explore obstacle envelope.
      // A shaped home has one obstacle per block, and each part sits within one of them.
      const obstacles = city.getFootprints();
      for (const { parts } of city['zoneUnitParts']) for (const p of parts) {
        assert.ok(obstacles.some(o => p.x >= o.x0 - 1e-6 && p.x <= o.x1 + 1e-6 && p.z >= o.z0 - 1e-6 && p.z <= o.z1 + 1e-6),
          `${family} centre ${p.mesh.name} ${p.x},${p.z} ${JSON.stringify(obstacles.map(o => [o.x0, o.x1, o.z0, o.z1]))}`);
        const bounds = {
          x0: Math.min(...obstacles.map(o => o.x0)), x1: Math.max(...obstacles.map(o => o.x1)),
          z0: Math.min(...obstacles.map(o => o.z0)), z1: Math.max(...obstacles.map(o => o.z1)),
        };
        const where = `${family} ${p.mesh.name} ${[p.x, p.y, p.z, p.w, p.h, p.d]} ${JSON.stringify(obstacles.map(o => [o.x0, o.x1, o.z0, o.z1, o.top]))}`;
        assert.ok(p.x - p.w / 2 >= bounds.x0 - 1e-6 && p.x + p.w / 2 <= bounds.x1 + 1e-6, `x ${where}`);
        assert.ok(p.z - p.d / 2 >= bounds.z0 - 1e-6 && p.z + p.d / 2 <= bounds.z1 + 1e-6, `z ${where}`);
        assert.ok(p.y + p.h <= Math.max(...obstacles.map(o => o.top)) + 1e-6, `top ${where}`);
      }
    }
    assert.deepEqual([...seen].sort(), density === ZoneDensity.LOW
      ? ['cottage', 'flat', 'gable'] : ['balcony', 'cornice', 'terrace']);
    city.clear();
  }
});

test('entrances and balconies face the only street in all four directions and clear with their building', () => {
  for (const density of [ZoneDensity.LOW, ZoneDensity.MEDIUM]) for (let facing = 0; facing < 4; facing++) {
    const city = new CityBuildings();
    const placed = withStreet(lot(8, 8, density), facing);
    const roads = indexRoads(placed);
    const unit = city['layOut'](placed, roads, options)[0];
    assert.equal(unit.residential!.facing, facing);
    city.rebuild(placed, roads, options);
    const entries = city.group.getObjectByName('residential-entries') as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    entries.getMatrixAt(1, matrix); // Door, after its frame.
    const door = new THREE.Vector3().setFromMatrixPosition(matrix).divideScalar(CELL_SIZE);
    const entrance = city.getFootprints()[0].entrance!;
    assert.ok(entrance, 'Generated homes expose an enterable door');
    assert.ok(Math.abs(entrance.x - door.x) < 0.01 && Math.abs(entrance.z - door.z) < 0.01,
      'Interaction matches the visible door');
    const [dx, dz] = SIDES[facing];
    assert.equal(entrance.fx, dx);
    assert.equal(entrance.fz, dz);
    assert.ok((door.x - unit.x) * dx + (door.z - unit.z) * dz > 0);
    const original = snapshot(city);
    city.setPreviewClearance({ x: 8, z: 8, w: 1, d: 1 });
    for (const { parts } of city['zoneUnitParts']) for (const part of parts) {
      part.mesh.getMatrixAt(part.index, matrix);
      assert.equal(new THREE.Vector3().setFromMatrixScale(matrix).y, 0);
    }
    city.setPreviewClearance(null);
    assert.deepEqual(snapshot(city), original);
    city.clear();
  }
});

test('growth keeps residential details attached and residential facades exclude billboards', () => {
  const city = new CityBuildings();
  city.rebuild([], indexRoads([]), options);
  const placed = withStreet(lot(9, 9, ZoneDensity.MEDIUM), 0);
  city.rebuild(placed, indexRoads(placed), options);
  city.update(0.2);
  const matrix = new THREE.Matrix4();
  const parts = city['zoneUnitParts'][0].parts;
  const scales = parts.map(p => {
    p.mesh.getMatrixAt(p.index, matrix);
    return new THREE.Vector3().setFromMatrixScale(matrix).y / (p.h * CELL_SIZE);
  });
  assert.ok(scales.every(s => Math.abs(s - scales[0]) < 1e-5));
  const walls = city.group.getObjectByName('walls') as THREE.InstancedMesh;
  const facade = walls.geometry.getAttribute('facade');
  for (let i = 0; i < facade.count; i++) assert.equal(facade.getZ(i), 1);
  city.update(1);
  city.clear();
});

test('merged apartment lots keep entrances on exterior streets across styles and skyline heights', () => {
  for (const style of Object.values(CITY_STYLES)) for (const skyline of [0.5, 1, 2]) {
    const city = new CityBuildings();
    const placed = [lot(4, 4, ZoneDensity.MEDIUM), lot(5, 4, ZoneDensity.MEDIUM),
      { ...lot(6, 4), id: 'east-road', type: BuildingType.ROAD_STREET }];
    const roads = indexRoads(placed);
    const settings = { style, skyline };
    const units = city['layOut'](placed, roads, settings);
    assert.equal(units.length, 1);
    assert.equal(units[0].cells!.w, 2);
    assert.equal(units[0].residential!.facing, 0);
    city.rebuild(placed, roads, settings);
    city.update(1);
    const bounds = new THREE.Box3().setFromObject(city.group);
    assert.ok(bounds.max.x / CELL_SIZE < 6, 'Details stay in the lot and clear the street');
    city.clear();
  }
});

test('brick rowhouse addresses keep their facade, stoop and street facing as individual lots develop', () => {
  for (let facing = 0; facing < 4; facing++) {
    const [fx, fz] = SIDES[facing];
    const homes = Array.from({ length: 8 }, (_, i) => lot(4 + i * fz, 12 - i * fx));
    const street = homes.map(home => withStreet(home, facing)[1]);
    const city = new CityBuildings();
    const observations = [1, 2, 3].map(stage => {
      const placed = [...homes.map((b, i) => ({ ...b, developmentLevel: i === 3 ? stage : 1 })), ...street];
      city.rebuild(placed, indexRoads(placed), options);
      city.update(1);
      return homes.map((home, i) => {
        const { unit, parts } = city['zoneUnitParts'].find(entry => entry.unit.lotId === home.id)!;
        assert.equal(unit.rowhouse?.stage, i === 3 ? stage : 1);
        const vertex = new THREE.Vector3();
        const matrix = new THREE.Matrix4();
        const obstacle = city.getFootprints()[i];
        const door = obstacle.entrance!;
        assert.deepEqual([door.fx, door.fz], [fx, fz]);
        const bounds = new THREE.Box3();
        const handle = new THREE.Box3();
        const rgb = new THREE.Color(0xcda35c);
        const facade: string[] = [];
        let entryX = 0, entryZ = 0;
        for (const { mesh, index } of parts) {
          assert.match(mesh.name, /^brick-rowhouse-/);
          mesh.getMatrixAt(index, matrix);
          mesh.geometry.computeBoundingBox();
          bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(matrix));
          if (mesh.name === 'brick-rowhouse-' + unit.rowhouse!.design.entry) {
            entryX = matrix.elements[12]; entryZ = matrix.elements[14];
            const colors = mesh.geometry.getAttribute('color');
            for (let j = 0; j < colors.count; j++) if (Math.abs(colors.getX(j) - rgb.r) < 1e-5)
              handle.expandByPoint(vertex.fromBufferAttribute(mesh.geometry.getAttribute('position'), j).applyMatrix4(matrix));
          }
          if (matrix.elements[13] < 0.70 && /-(arch|oriel|paired|sash|shutters|balcony|window-wall|entry-wall)$/.test(mesh.name))
            facade.push([mesh.name, ...matrix.elements].join());
        }
        assert.ok(bounds.max.y <= obstacle.top + 0.001 && bounds.max.x <= obstacle.x1 && bounds.max.z <= obstacle.z1);
        assert.ok(bounds.min.x >= obstacle.x0 && bounds.min.z >= obstacle.z0);
        assert.ok(!handle.isEmpty());
        const center = handle.getCenter(vertex);
        assert.ok(Math.hypot(entryX + fx * 0.028 - door.x, entryZ + fz * 0.028 - door.z) < 1e-5);
        const entryBay = unit.rowhouse!.design.bays[unit.rowhouse!.design.doorIndex];
        const width = (fx ? unit.d : unit.w) * entryBay.width;
        assert.ok(Math.hypot(center.x - door.x, center.z - door.z) < width * 0.25);
        return { facade: facade.sort(), design: unit.rowhouse!.design, x: door.x, z: door.z, top: obstacle.top };
      });
    });
    assert.ok(new Set(observations[0].map(h => JSON.stringify(h.design.bays))).size > 1);
    for (let i = 1; i < 3; i++) observations[i].forEach((home, j) => {
      const before = observations[i - 1][j];
      assert.deepEqual([home.design, home.facade, home.x, home.z], [before.design, before.facade, before.x, before.z]);
      if (j === 3) assert.ok(home.top > before.top);
      else assert.deepEqual(home, before);
    });
    city.clear();
  }
});

test('brick addresses recombine bay layouts, entries and crowns independently', async () => {
  const { planRowhouse, layoutRowhouse } = await import('../src/world/BrickRowhouse.ts');
  const plans = Array.from({ length: 128 }, (_, seed) => planRowhouse(seed, 0.98));
  assert.deepEqual(new Set(plans.map(p => p.bays.length)), new Set([2, 3, 4]));
  const similar = plans.filter(p => p.bays.length === 3 && p.doorIndex === 0);
  for (const key of ['entry', 'crown', 'brick', 'mansard'] as const)
    assert.ok(new Set(similar.map(p => p[key])).size >= 2);
  for (const plan of plans) {
    assert.deepEqual(plan, planRowhouse(plan.seed, 0.98));
    assert.ok(Math.abs(plan.bays.reduce((width, bay) => width + bay.width, 0) - 0.94) < 1e-8);
    const original = layoutRowhouse(plan, 1);
    const balcony = original.filter(p => p.module === 'balcony');
    for (const stage of [2, 3]) {
      const parts = layoutRowhouse(plan, stage);
      assert.deepEqual(parts.filter(p => p.module === 'balcony'), balcony);
      assert.deepEqual(parts.filter(p => p.module === plan.entry), original.filter(p => p.module === plan.entry));
      assert.equal(parts.some(p => p.module === (plan.mansard ? 'mansard' : 'attic')), stage === 3);
    }
  }
});
