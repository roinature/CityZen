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
      assert.equal(!!city.group.getObjectByName('garden-cottage-roof'), family === 'cottage');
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
    // A gable house has a modelled door; the others draw theirs as the box after its frame.
    const modelled = city.group.getObjectByName('gable-house-door') as THREE.InstancedMesh | undefined;
    const entries = modelled ?? city.group.getObjectByName('residential-entries') as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    entries.getMatrixAt(modelled ? 0 : 1, matrix);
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

test('rowhouse windows and doors are openings in the wall, with the glass and leaf set back in them', async () => {
  const { rowhouseModuleGeometry } = await import('../src/world/BrickRowhouse.ts');
  const solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const level of [0, 1, 2] as const) {
    // Modules are placed with the wall leaf's outer face at the windows' z = 0, as in layoutRowhouse.
    const hits = (module: Parameters<typeof rowhouseModuleGeometry>[0], x: number, y: number) =>
      new THREE.Raycaster(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1)).intersectObject(new THREE.Mesh(rowhouseModuleGeometry(module, level), solid));
    // Through the middle of a lower pane, and high in the arch between its bars.
    for (const [window, wall, x, y] of [['sash', 'window-wall', 0.03, 0.12], ['shutters', 'window-wall', 0.03, 0.12],
      ['paired', 'window-wall', 0.03, 0.12], ['arch', 'arch-wall', 0.03, 0.12], ['arch', 'arch-wall', 0.025, 0.275]] as const) {
      assert.equal(hits(wall, x, y).length, 0, `${wall} is solid at level ${level}`);
      const [glass] = hits(window, x, y);
      assert.ok(glass && glass.point.z < -0.03 && glass.point.z > -0.055, `${window} glass is not in the wall at level ${level}`);
    }
    assert.ok(hits('arch-wall', 0.14, 0.33).length > 0);
    // Doors too: the leaf beside its panels, and the fanlight between its bars.
    for (const [entry, wall, x, y] of [['transom', 'entry-wall', 0.003, 0.135], ['portico', 'entry-wall', 0.003, 0.135],
      ['fanlight', 'fanlight-wall', 0.003, 0.135], ['fanlight', 'fanlight-wall', 0.025, 0.295]] as const) {
      assert.equal(hits(wall, x, y).length, 0, `${wall} is solid at level ${level}`);
      const [back] = hits(entry, x, y);
      assert.ok(back && back.point.z < -0.025 && back.point.z > -0.055, `${entry} is not in the wall at level ${level}`);
    }
  }
});

test('garden cottage stages preserve the entire original home and its entrance', async () => {
  const { layoutCottage, cottageGeometry } = await import('../src/world/GardenCottage.ts');
  const porches = new Set(), gables = new Set(), wings = new Set(), dormers = new Set();
  const moduleBounds = new Map();
  for (let facing = 0; facing < 4; facing++) for (let x = 0; x < 28; x++) {
    const home = lot(x, 5);
    const city = new CityBuildings();
    const atStage = (stage: number) => {
      const placed = withStreet({ ...home, developmentLevel: stage }, facing);
      const roads = indexRoads(placed);
      const unit = city['layOut'](placed, roads, options)[0];
      return { unit, placed, roads };
    };
    const original = atStage(1).unit;
    if (!original.cottage) continue;
    const { design } = original.cottage;
    porches.add(design.porch); gables.add(design.gable); wings.add(design.wing); dormers.add(design.dormer);
    const base = layoutCottage(design, 1);
    const wing = layoutCottage(design, 2);
    const attic = layoutCottage(design, 3);
    assert.deepEqual(wing.slice(0, base.length), base);
    assert.deepEqual(attic.slice(0, wing.length), wing);
    assert.ok(attic.length > wing.length && wing.length > base.length);
    const entrances = [1, 2, 3].map(stage => {
      const { unit, placed, roads } = atStage(stage);
      assert.deepEqual(unit.cottage!.design, design);
      city.rebuild(placed, roads, options);
      city.update(1);
      const obstacle = city.getFootprints()[0];
      for (const { mesh, index } of city['zoneUnitParts'][0].parts) {
        const name = mesh.name;
        if (!moduleBounds.has(name)) {
          const geometry = cottageGeometry(name.slice('garden-cottage-'.length) as Parameters<typeof cottageGeometry>[0]);
          geometry.computeBoundingBox();
          moduleBounds.set(name, geometry.boundingBox);
          geometry.dispose();
        }
        const matrix = new THREE.Matrix4();
        mesh.getMatrixAt(index, matrix);
        const g = moduleBounds.get(name).clone().applyMatrix4(matrix);
        assert.ok(g.min.x >= obstacle.x0 - 0.003 && g.max.x <= obstacle.x1 + 0.003 &&
          g.min.z >= obstacle.z0 - 0.003 && g.max.z <= obstacle.z1 + 0.003 && g.max.y <= obstacle.top,
          name + ' ' + JSON.stringify(g));
      }
      return obstacle.entrance;
    });
    assert.deepEqual(entrances[1], entrances[0]);
    assert.deepEqual(entrances[2], entrances[0]);
    assert.deepEqual([entrances[0]?.fx, entrances[0]?.fz], SIDES[facing]);
    city.clear();
  }
  assert.deepEqual([porches.size, gables.size, wings.size, dormers.size], [3, 3, 3, 2]);
});

test('courtyard apartments grow around an open garden and preserve their street wing', async () => {
  const { layoutCourtyard, courtyardWings } = await import('../src/world/CourtyardApartments.ts');
  for (let facing = 0; facing < 4; facing++) {
    const [fx, fz] = SIDES[facing];
    const homes = [lot(0, 0, ZoneDensity.MEDIUM), lot(1, 0, ZoneDensity.MEDIUM),
      lot(0, 1, ZoneDensity.MEDIUM), lot(1, 1, ZoneDensity.MEDIUM)];
    const roads = homes.filter(({ position: p }) => fx ? p.x === Number(fx > 0) : p.z === Number(fz > 0))
      .map(home => withStreet(home, facing)[1]);
    const city = new CityBuildings();
    const observe = (levels: number[]) => {
      const placed = [...homes.map((home, i) => ({ ...home, developmentLevel: levels[i] })), ...roads];
      city.rebuild(placed, indexRoads(placed), options);
      city.update(1);
      const { unit, parts } = city['zoneUnitParts'][0];
      assert.ok(unit.courtyard && parts.some(part => part.mesh.name === 'courtyard-lobby'));
      assert.equal(city['zoneUnitParts'].length, 1);
      for (const home of homes) assert.deepEqual(city.getDevelopedLot(home), { x: 0, z: 0, w: 2, d: 2 });
      const footprints = city.getFootprints();
      assert.ok(footprints.every(o => !(unit.x > o.x0 && unit.x < o.x1 && unit.z > o.z0 && unit.z < o.z1)));
      const { entrance } = footprints[0];
      assert.deepEqual([entrance?.fx, entrance?.fz], [fx, fz]);
      const lobby = parts.find(part => part.mesh.name === 'courtyard-lobby')!;
      const pose = new THREE.Matrix4();
      lobby.mesh.getMatrixAt(lobby.index, pose);
      assert.ok(Math.hypot(entrance!.x - pose.elements[12], entrance!.z - pose.elements[14]) < 0.03);
      return { ...unit.courtyard, entrance, count: footprints.length };
    };
    const first = observe([1, 1, 1, 1]);
    assert.deepEqual(observe([2, 1, 1, 1]), first);
    for (const stage of [2, 3]) {
      const next = observe(Array(4).fill(stage));
      assert.equal(next.count, stage);
      assert.deepEqual(next.design, first.design);
      assert.deepEqual(next.entrance, first.entrance);
      const original = layoutCourtyard(first.design, 1);
      assert.deepEqual(layoutCourtyard(next.design, stage).slice(0, original.length), original);
      assert.equal(courtyardWings(next.design, stage).length, stage === 3 ? 4 : 2);
    }
    city.clear();
  }
});

test('New York corner apartments hold their storefronts and extend fire escapes in all four orientations', async () => {
  const { layoutCorner, cornerHeight } = await import('../src/world/NewYorkCorner.ts');
  for (let facing = 0; facing < 4; facing++) {
    const homes = [lot(0, 0, ZoneDensity.HIGH), lot(1, 0, ZoneDensity.HIGH),
      lot(0, 1, ZoneDensity.HIGH), lot(1, 1, ZoneDensity.HIGH)];
    const roads = [facing, (facing + 3) % 4].flatMap(side => {
      const [fx, fz] = SIDES[side];
      return homes.filter(({ position: p }) => fx ? p.x === Number(fx > 0) : p.z === Number(fz > 0))
        .map((home, i) => ({ ...withStreet(home, side)[1], id: `road-${side}-${i}` }));
    });
    const city = new CityBuildings();
    const build = (levels: number[]) => {
      const placed = [...homes.map((home, i) => ({ ...home, developmentLevel: levels[i] })), ...roads];
      city.rebuild(placed, indexRoads(placed), options);
      city.update(1);
      assert.equal(city['zoneUnitParts'].length, 1);
      const { unit, parts } = city['zoneUnitParts'][0];
      assert.ok(unit.corner);
      for (const home of homes) assert.deepEqual(city.getDevelopedLot(home), { x: 0, z: 0, w: 2, d: 2 });
      const obstacle = city.getFootprints()[0];
      assert.deepEqual([obstacle.entrance!.fx, obstacle.entrance!.fz], SIDES[facing]);
      const max = new THREE.Box3();
      const matrix = new THREE.Matrix4();
      for (const { mesh, index } of parts) {
        mesh.getMatrixAt(index, matrix);
        mesh.geometry.computeBoundingBox();
        max.union(mesh.geometry.boundingBox!.clone().applyMatrix4(matrix));
      }
      assert.ok(max.max.y <= obstacle.top + 1e-5);
      return { corner: unit.corner, entrance: obstacle.entrance };
    };
    const original = build([1, 1, 1, 1]);
    assert.deepEqual(build([2, 1, 1, 1]), original);
    const initial = layoutCorner(original.corner.design, 1, original.corner.side);
    const keep = initial.filter(p => p.module !== 'tank' && p.y < 0.94);
    assert.ok(keep.some(p => p.module.startsWith('SHOP_Awning')));
    for (const stage of [2, 3]) {
      const next = build(Array(4).fill(stage));
      const parts = layoutCorner(next.corner.design, stage, next.corner.side);
      const signatures = new Set(parts.map(p => JSON.stringify(p)));
      assert.ok(keep.every(p => signatures.has(JSON.stringify(p))));
      assert.ok(parts.filter(p => p.module.startsWith('stairs')).length > initial.filter(p => p.module.startsWith('stairs')).length);
      assert.deepEqual(next.entrance, original.entrance);
      assert.ok(cornerHeight(stage) > cornerHeight(stage - 1));
    }
    city.clear();
  }
});

test('Chinese corner apartments preserve their shops and enclosed balconies as the roof rises', async () => {
  const { layoutChineseCorner } = await import('../src/world/ChineseCorner.ts');
  for (let facing = 0; facing < 4; facing++) {
    const homes = [lot(8, 0, ZoneDensity.HIGH), lot(9, 0, ZoneDensity.HIGH),
      lot(8, 1, ZoneDensity.HIGH), lot(9, 1, ZoneDensity.HIGH)];
    const roads = [facing, (facing + 3) % 4].flatMap(side => {
      const [fx, fz] = SIDES[side];
      return homes.filter(({ position: p }) => fx ? p.x === 8 + Number(fx > 0) : p.z === Number(fz > 0))
        .map((home, i) => ({ ...withStreet(home, side)[1], id: `road-${side}-${i}` }));
    });
    const city = new CityBuildings();
    const observe = (levels: number[]) => {
      const placed = [...homes.map((home, i) => ({ ...home, developmentLevel: levels[i] })), ...roads];
      city.rebuild(placed, indexRoads(placed), options);
      city.update(1);
      assert.equal(city['zoneUnitParts'].length, 1);
      const { unit, parts } = city['zoneUnitParts'][0];
      assert.ok(unit.chineseCorner);
      assert.ok(parts.some(part => part.mesh.name === 'chinese-corner-CNK_Balc_01_Enclosed'));
      const obstacle = city.getFootprints()[0];
      const entry = obstacle.entrance!;
      assert.deepEqual([entry.fx, entry.fz], SIDES[facing]);
      const matrix = new THREE.Matrix4();
      for (const { mesh, index } of parts) {
        mesh.getMatrixAt(index, matrix);
        mesh.geometry.computeBoundingBox();
        const bounds = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
        assert.ok(bounds.max.y <= obstacle.top + 1e-5);
        if (mesh.name.endsWith('Ent_00_Door')) {
          assert.ok(Math.hypot(entry.x - matrix.elements[12], entry.z - matrix.elements[14]) < 0.03);
        }
      }
      return { ...unit.chineseCorner, entry, top: obstacle.top };
    };
    const original = observe([1, 1, 1, 1]);
    assert.deepEqual(observe([1, 2, 1, 1]), original);
    const firstParts = layoutChineseCorner(original.design, 1);
    const roofSign = firstParts.find(p => p.module === original.design.sign && p.y > 0.8)!;
    const fixed = firstParts.filter(p => p.y < 0.80 && p.sy < 0.6);
    for (const stage of [2, 3]) {
      const next = observe(Array(4).fill(stage));
      const layout = layoutChineseCorner(next.design, stage);
      const signatures = new Set(layout.map(p => JSON.stringify(p)));
      assert.ok(fixed.every(p => signatures.has(JSON.stringify(p))));
      assert.ok(layout.some(p => p.module === roofSign.module && p.y > roofSign.y));
      assert.deepEqual(next.entry, original.entry);
    }
    city.clear();
  }
});
