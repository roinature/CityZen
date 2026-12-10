import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, ZoneDensity, type PlacedBuilding } from '@cityzen/shared';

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
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { ZONE_PLANS } = await import('../src/world/floorplans/zoneShapes.ts');

const options = { style: CITY_STYLES.classic, skyline: 1 };
const RADIUS = 0.0372;
const uses = [
  ['house', BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW],
  ['apartment', BuildingType.ZONE_RESIDENTIAL, ZoneDensity.MEDIUM],
  ['office', BuildingType.ZONE_COMMERCIAL, ZoneDensity.HIGH],
] as const;

test('some homes and offices are L or U shaped, with a reachable door on every street side', () => {
  for (const [use, type, density] of uses) for (let facing = 0; facing < 4; facing++) {
    const found = new Set<string>();
    for (let x = 2; x < 60; x++) {
      const lot: PlacedBuilding = { id: 'lot', type, density, developmentLevel: 3, position: { x, z: 8 }, placedBy: 'test', placedAt: 0 };
      const [dx, dz] = SIDES[facing];
      const placed = [lot, { ...lot, id: 'road', type: BuildingType.ROAD_STREET, position: { x: x + dx, z: 8 + dz } }];
      const city = new CityBuildings();
      city.rebuild(placed, indexRoads(placed), options);
      const footprints = city.getFootprints();
      const entrance = footprints[0].entrance;
      const zone = ZONE_PLANS.find(p => p.plan === entrance?.floorPlan);
      if (zone) {
        found.add(zone.shape);
        assert.equal(zone.use, use);
        assert.equal(footprints.length, zone.shape === 'L' ? 2 : 3);
        assert.deepEqual([entrance!.fx, entrance!.fz], SIDES[facing]);
        assert.equal(footprints.filter(f => f.entrance).length, 1);
        for (const f of footprints) assert.ok(f.x0 >= x - 1e-6 && f.x1 <= x + 1 + 1e-6 && f.z0 >= 8 - 1e-6 && f.z1 <= 9 + 1e-6);
        const map = new ObstacleMap(70, footprints);
        // Porches and balconies pad a home's front, as on any other house.
        const outside = { x: entrance!.x + dx * 0.16, z: entrance!.z + dz * 0.16 };
        assert.equal(map.entranceNear(outside.x, outside.z)?.key, entrance!.key);
        assert.ok(!map.hits(outside.x, outside.z, RADIUS, 0.095), `${zone.id} ${facing}: doorstep blocked`);
        assert.ok(map.hits(entrance!.x - dx * 0.08, entrance!.z - dz * 0.08, 0.005, 0.095), `${zone.id} ${facing}: no wall behind the door`);
      }
      city.clear();
    }
    assert.deepEqual([...found].sort(), ['L', 'U'], `${use} facing ${facing}`);
  }
});
