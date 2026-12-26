import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_DEFS, BuildingType, getEffectiveSize, type PlacedBuilding } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { validateFloorPlan, floorWalls } = await import('../src/world/floorplans/FloorPlan.ts');
const { FLOOR_PLANS } = await import('../src/world/floorplans/index.ts');
const { ZONE_PLANS } = await import('../src/world/floorplans/zoneShapes.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { createServiceModel, hasServiceModel, modelObstacles } = await import('../src/world/ServiceModels.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads, SIDES } = await import('../src/world/RoadSurface.ts');
const { BuildingInterior } = await import('../src/world/explore/BuildingInterior.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { shopFloorPlan } = await import('../src/world/floorplans/shops.ts');
const { SHOP_KINDS } = await import('../src/world/explore/PlayerWallet.ts');

const plans = Object.entries(FLOOR_PLANS) as Array<[BuildingType, NonNullable<(typeof FLOOR_PLANS)[BuildingType]>]>;
const station = FLOOR_PLANS[BuildingType.FIRE_STATION]!;
/** The walking figure's radius, in cells. */
const RADIUS = 0.0372;

test('every floor plan is sound for its lot', () => {
  for (const [type, plan] of plans) assert.deepEqual(validateFloorPlan(plan, BUILDING_DEFS[type].size), [], type);
  for (const { id, plan } of ZONE_PLANS) assert.deepEqual(validateFloorPlan(plan, { w: 3, d: 2 }), [], id);
});

test('the validator rejects plans that would look wrong or trap the walker', () => {
  const broken = (edit: (plan: typeof station) => void, expected: RegExp) => {
    const plan = structuredClone(station);
    edit(plan);
    assert.match(validateFloorPlan(plan, { w: 2, d: 2 }).join('\n'), expected);
  };
  broken(p => { p.wings[0].x0 = -1.2; }, /does not fit the lot/);
  broken(p => { p.wings[2].x1 = 0; }, /blocks a clear area/);
  broken(p => { p.floors[0].rooms[0].x1 = 0; }, /overlaps/);
  broken(p => { p.floors[1].rooms.push({ kind: 'dorm', name: 'Annex', x0: -0.3, z0: 0, x1: 0.1, z1: 0.4 }); }, /outside the building/);
  broken(p => { p.floors[0].doors.shift(); p.floors[0].doors.splice(3, 1); }, /cannot be reached/);
  broken(p => { p.floors[0].doors[0].z = 0.2; }, /must join two rooms/);
  broken(p => { p.streetDoor.z = 0.07; }, /street door/);
  broken(p => { p.lift.x = 0; }, /lift is not inside a room/);
});

test('shared walls are built once and doorways stay open', () => {
  const rooms = [
    { kind: 'office' as const, name: 'a', x0: 0, z0: 0, x1: 1, z1: 1 },
    { kind: 'office' as const, name: 'b', x0: 1, z0: 0, x1: 2, z1: 1 },
  ];
  const shared = floorWalls(rooms, [{ x: 1, z: 0.5, width: 0.2 }]).filter(w => w.axis === 'z' && w.at === 1);
  assert.deepEqual(shared.map(w => [w.from, w.to, w.exterior]), [[0, 0.4, false], [0.6, 1, false]]);
});

/** A planned building at 8,8 with a street along one side of its lot. */
function placedBeside(type: BuildingType, facing: number, orientation: 'EW' | 'NS') {
  const b: PlacedBuilding = { id: type, type, position: { x: 8, z: 8 }, placedBy: 'test', placedAt: 0, orientation };
  const { w, d } = getEffectiveSize(type, orientation);
  const [dx, dz] = SIDES[facing];
  const roads = Array.from({ length: (dx ? d : w) + 2 }, (_, i): PlacedBuilding => ({
    ...b, id: `road${i}`, type: BuildingType.ROAD_STREET,
    position: dx ? { x: dx > 0 ? 8 + w : 7, z: 7 + i } : { x: 7 + i, z: dz > 0 ? 8 + d : 7 },
  }));
  return { placed: [b, ...roads], w, d };
}

test('public doors face the street, stay in the lot and are reachable from outside', () => {
  for (const [type, plan] of plans.filter(([type]) => !hasServiceModel(type))) {
    const size = BUILDING_DEFS[type].size;
    for (const orientation of ['EW', 'NS'] as const) {
      for (let facing = 0; facing < 4; facing++) {
        const { placed, w, d } = placedBeside(type, facing, orientation);
        const city = new CityBuildings();
        city.rebuild(placed, indexRoads(placed), { style: CITY_STYLES.classic, skyline: 1 });
        const map = new ObstacleMap(30, city.getFootprints());
        assert.equal(map.entrances.length, 1, type);
        const [door] = map.entrances;
        const where = `${type} ${orientation} road ${facing}`;
        // Oblong lots only turn their door to the two streets that fit the plan.
        const sideways = size.w !== size.d && orientation === 'NS';
        if (size.w === size.d || Boolean(SIDES[facing][0]) === sideways) assert.deepEqual([door.fx, door.fz], SIDES[facing], where);
        for (const f of city.getFootprints()) {
          assert.ok(f.x0 >= 8 - 1e-6 && f.x1 <= 8 + w + 1e-6 && f.z0 >= 8 - 1e-6 && f.z1 <= 8 + d + 1e-6, where);
        }
        const outside = { x: door.x + door.fx * 0.12, z: door.z + door.fz * 0.12 };
        assert.equal(map.entranceNear(outside.x, outside.z)?.key, door.key, where);
        assert.ok(!map.hits(outside.x, outside.z, RADIUS, 0.095), where);
        assert.equal(door.floorPlan, plan);
        // The fire station is modelled: its parts go by their own names, and have their own windows.
        if (type === BuildingType.FIRE_STATION) {
          assert.ok(city.group.getObjectByName('fire-station-service-entries'));
          assert.ok(city.group.getObjectByName('fire-station-walls'));
          assert.equal(city.group.getObjectByName('walls'), undefined, 'no code-built massing is left');
          assert.equal(city.group.getObjectByName('service-entries'), undefined, 'no second door');
          city.clear();
          continue;
        }
        assert.ok(city.group.getObjectByName('service-entries'));
        // Public buildings opt out of advertising screens and curtain glazing.
        const walls = city.group.getObjectByName('walls') as import('three').InstancedMesh;
        const flags = walls.geometry.getAttribute('facade');
        for (let i = 0; i < flags.count; i++) assert.equal(flags.getZ(i), 0.25);
        city.clear();
      }
    }
  }
});

test('transport buildings drawn as service models open their planned door', () => {
  const models = plans.filter(([type]) => hasServiceModel(type));
  assert.deepEqual(models.map(([type]) => type).sort(), [BuildingType.TRANS_BUS_DEPOT, BuildingType.TRANS_TRAIN_STATION]);
  for (const [type, plan] of models) {
    for (const orientation of ['EW', 'NS'] as const) {
      for (let facing = 0; facing < 4; facing++) {
        const { placed, w, d } = placedBeside(type, facing, orientation);
        const model = createServiceModel(placed[0], CITY_STYLES.classic, undefined, indexRoads(placed));
        const map = new ObstacleMap(30, modelObstacles(model));
        assert.equal(map.entrances.length, 1, type);
        const [door] = map.entrances;
        const where = `${type} ${orientation} road ${facing}`;
        // The depot turns to its road; the station follows the line it stands on.
        const expected = type === BuildingType.TRANS_BUS_DEPOT ? SIDES[facing] : orientation === 'NS' ? [1, 0] : [0, 1];
        assert.deepEqual([door.fx, door.fz], expected, where);
        assert.ok(door.x > 8 && door.x < 8 + w && door.z > 8 && door.z < 8 + d, where);
        const outside = { x: door.x + door.fx * 0.12, z: door.z + door.fz * 0.12 };
        assert.equal(map.entranceNear(outside.x, outside.z)?.key, door.key, where);
        assert.ok(!map.hits(outside.x, outside.z, RADIUS, 0.095), where);
        // The wall behind the door stands where the plan says it does.
        assert.ok(map.hits(door.x - door.fx * 0.1, door.z - door.fz * 0.1, 0.01, 0.095), where);
        assert.equal(door.floorPlan, plan);
      }
    }
  }
});

test('every room on every storey can be walked to from the street door and by lift', async () => {
  for (const [type, plan] of [...plans, ...ZONE_PLANS.map(({ id, plan }) => [id, plan] as const)]) {
    const interior = new BuildingInterior();
    const entrance = { key: type, x: 5, z: 5, fx: 0, fz: 1, label: type, name: type, floorPlan: plan };
    interior.enter(entrance);
    let start = interior.entryPosition();
    const dx = entrance.x - plan.streetDoor.x, dz = entrance.z + 0.7 - plan.streetDoor.z;
    for (let level = 0; level < plan.floors.length; level++) {
      const floor = plan.floors[level];
      assert.equal(interior.storeyId, floor.id);
      assert.ok(!interior.blocked(start.x, start.z, RADIUS), `${floor.name}: start is blocked`);
      const step = 0.015;
      const queue = [[0, 0]], seen = new Set(['0,0']);
      for (let i = 0; i < queue.length; i++) {
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = queue[i][0] + ox, nz = queue[i][1] + oz, key = `${nx},${nz}`;
          if (seen.has(key) || interior.blocked(start.x + nx * step, start.z + nz * step, RADIUS)) continue;
          seen.add(key);
          queue.push([nx, nz]);
        }
      }
      const walked = queue.map(([x, z]) => [start.x + x * step, start.z + z * step]);
      for (const room of floor.rooms) {
        const inside = walked.some(([x, z]) => x > room.x0 + dx + 0.04 && x < room.x1 + dx - 0.04
          && z > room.z0 + dz + 0.04 && z < room.z1 + dz - 0.04);
        assert.ok(inside, `${floor.name}: cannot walk into ${room.name}`);
      }
      if (level === plan.floors.length - 1) break;
      const up = [plan.lift.x + dx + 0.085, plan.lift.z + dz - 0.1];
      assert.ok(walked.some(([x, z]) => Math.hypot(x - up[0], z - up[1]) < 0.05), `${floor.name}: lift out of reach`);
      assert.equal(interior.liftDestination(up[0], up[1]), plan.floors[level + 1].name);
      start = interior.takeLift(up[0], up[1])!;
    }
    await interior.ready;
    interior.dispose();
  }
});

test('a shop floor is walked from its door up to the counter, never behind it', async () => {
  for (const kind of SHOP_KINDS) {
    assert.deepEqual(validateFloorPlan(shopFloorPlan(kind), { w: 1.2, d: 1.3 }), [], kind);
    const interior = new BuildingInterior();
    // The shop's plan comes from what it sells; the entrance names no plan of its own.
    interior.enter({ key: kind, x: 5, z: 5, fx: 0, fz: 1, label: kind, name: kind, shop: kind });
    assert.equal(interior.shop, kind);
    assert.ok(interior.group.getObjectByName('shopkeeper'), `${kind}: nobody behind the counter`);
    const start = interior.entryPosition();
    assert.ok(!interior.blocked(start.x, start.z, RADIUS), `${kind}: start is blocked`);
    assert.ok(!interior.atCounter(start.x, start.z), `${kind}: served at the door`);
    const step = 0.015;
    const queue = [[0, 0]], seen = new Set(['0,0']);
    for (let i = 0; i < queue.length; i++) {
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = queue[i][0] + ox, nz = queue[i][1] + oz, key = `${nx},${nz}`;
        if (seen.has(key) || interior.blocked(start.x + nx * step, start.z + nz * step, RADIUS)) continue;
        seen.add(key);
        queue.push([nx, nz]);
      }
    }
    const walked = queue.map(([x, z]) => [start.x + x * step, start.z + z * step]);
    assert.ok(walked.some(([x, z]) => interior.atCounter(x, z)), `${kind}: the counter cannot be reached`);
    // Behind the counter is the shopkeeper's: the back wall's shelves stay out of reach.
    assert.ok(!walked.some(([, z]) => z < 5 + 0.7 - 0.35 - 0.35 - 0.04), `${kind}: walked behind the counter`);
    await interior.ready;
    interior.dispose();
  }
});

test('cell fronts are bars along their whole length, including past the dividers', () => {
  for (const type of [BuildingType.POLICE_STATION, BuildingType.POLICE_HQ, BuildingType.POLICE_JAIL]) {
    const plan = FLOOR_PLANS[type]!;
    const interior = new BuildingInterior();
    interior.enter({ key: type, x: 0, z: 0, fx: 0, fz: 1, label: type, name: type, floorPlan: plan });
    const corridor = plan.floors[0].rooms.find(r => r.kind === 'cellblock')!;
    const cell = plan.floors[0].rooms.find(r => r.kind === 'cell')!;
    const front = (cell.x1 <= corridor.x0 + 1e-6 ? cell.x1 : cell.x0) - plan.streetDoor.x;
    const on = (name: string) => interior.group.children.filter(c => c.name === name && Math.abs(c.position.x - front) < 1e-6);
    assert.equal(on('partition').length, 0, `${type}: solid wall across a cell front`);
    assert.ok(on('bar').length > 10, type);
    interior.dispose();
  }
});
