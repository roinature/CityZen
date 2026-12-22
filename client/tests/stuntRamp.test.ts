import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_DEFS, BuildingType, type PlacedBuilding } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const { planStuntRamp, stuntRampFacing, stuntRampObstacle, stuntRampGeometry, STUNT_RAMP_RISE } = await import('../src/world/StuntRamps.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');
const { CarTraveller } = await import('../src/world/explore/CarTraveller.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');

const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
/** A ramp on the lot at (4, 4) with the road to its west: it rises towards +x, from x = 4.1 to its lip at x = 4.98. */
const ramp = planStuntRamp({ position: { x: 4, z: 4 } }, 'W');
const GRADE = STUNT_RAMP_RISE / ramp.run;
function world() {
  return {
    surfaceAt: () => 'road', roadSpeedAt: () => 1, groundY: () => .02,
    obstacles: new ObstacleMap(16, [stuntRampObstacle(ramp)]),
    traffic: { getCars: () => [], setPlayer() {} },
  } as any;
}
function car(x: number, z: number, yaw: number, speed: number, w = world()) {
  const c = new CarTraveller(false);
  c.x = x; c.z = z; c.yaw = yaw;
  c['settle'](w, 0, true);
  c.v = speed;
  c['dynamics'].synchronize(speed);
  return { c, w };
}

test('the stunt ramp is a catalogued one-cell building', () => {
  const def = BUILDING_DEFS[BuildingType.STUNT_RAMP];
  assert.equal(def.label, 'Stunt Ramp');
  assert.deepEqual(def.size, { w: 1, d: 1 });
  assert.ok(def.cost > 0);
});

test('its deck is a true slope: low at the foot, the full rise at the lip, a wall from behind and beside', () => {
  const map = new ObstacleMap(16, [stuntRampObstacle(ramp)]);
  assert.ok(Math.abs(map.walkableTopAt(4.1, 4.5, Infinity) - .03) < 1e-9);
  assert.ok(Math.abs(map.walkableTopAt(4.9799, 4.5, Infinity) - (.03 + STUNT_RAMP_RISE)) < 1e-3);
  const mid = map.walkableTopAt(4.54, 4.5, Infinity);
  assert.ok(Math.abs(mid - (.03 + STUNT_RAMP_RISE / 2)) < 1e-9, `half way up ${mid}`);
  assert.equal(map.walkableTopAt(4.5, 4.1, Infinity), -Infinity, 'beside the deck');
  // Something at street level steps onto the foot, but not into the high end or the back.
  assert.equal(map.hits(4.12, 4.5, 0, .02 + .08), false);
  assert.equal(map.hits(4.9, 4.5, 0, .02 + .08), true);
  assert.equal(map.hits(4.9, 4.15, .1, .02 + .08), true, 'the side of the high end');
  assert.equal(map.hits(4.15, 4.15, .1, .02 + .08), false, 'the side of the foot');
  // Up on the deck nothing is in the way.
  assert.equal(map.hits(4.9, 4.5, 0, mid + .08 + .1), false);
});

test('the ramp turns to rise away from whichever side the road is on', () => {
  for (const [facing, dx, dz] of [['W', 1, 0], ['E', -1, 0], ['N', 0, 1], ['S', 0, -1]] as const) {
    const r = planStuntRamp({ position: { x: 4, z: 4 } }, facing);
    assert.deepEqual([r.dirX, r.dirZ], [dx, dz]);
    const o = stuntRampObstacle(r);
    assert.ok(o.x0 >= 4 && o.x1 <= 5 && o.z0 >= 4 && o.z1 <= 5, 'stays on its lot');
    const map = new ObstacleMap(16, [o]);
    const lip = map.walkableTopAt(4.5 + dx * .45, 4.5 + dz * .45, Infinity), foot = map.walkableTopAt(4.5 - dx * .38, 4.5 - dz * .38, Infinity);
    assert.ok(lip > foot + .18, `${facing}: lip ${lip}, foot ${foot}`);
  }
  assert.ok(stuntRampGeometry([ramp]).getAttribute('position').count > 0);
});

test('a car driven up the stunt ramp jumps as a projectile from its lip', () => {
  for (const kmh of [50, 90, 140]) {
    const { c, w } = car(2, 4.5, 0, kmh / 36);
    let launch = { x: 0, y: 0, v: 0, climb: 0 }, flew = false, landedAt = NaN;
    for (let i = 0; i < 1200 && Number.isNaN(landedAt); i++) {
      if (!c['airborne'] && !flew) launch = { x: c.x, y: c['rideY'], v: c.v, climb: c['climb'] };
      c.update(1 / 60, idle, w);
      if (c['airborne']) flew = true;
      else if (flew) landedAt = c.x;
    }
    assert.ok(flew, `${kmh} km/h takes off`);
    assert.ok(Math.abs(launch.climb - Math.atan(GRADE)) < .01, `leaves at the ramp's angle: ${launch.climb} vs ${Math.atan(GRADE)}`);
    assert.ok(Math.abs(launch.x - 4.98) < kmh / 36 / 60 + 1e-6, `leaves at the lip: ${launch.x}`);
    const vx = launch.v * Math.cos(launch.climb), vy = launch.v * Math.sin(launch.climb), h = launch.y - .03;
    const expected = launch.x + vx * (vy + Math.sqrt(vy * vy + 2 * .981 * h)) / .981;
    assert.ok(Math.abs(landedAt - expected) < 2 * kmh / 36 / 60 + .01, `${kmh} km/h: landed at ${landedAt}, expected ${expected}`);
    assert.ok(landedAt - launch.x > launch.v ** 2 * Math.sin(2 * Math.atan(GRADE)) / .981, 'at least the level-ground range');
    c.dispose();
  }
});

test('a car cannot drive into the ramp from behind or through its high side', () => {
  const back = car(7, 4.5, Math.PI, 1.5);
  for (let i = 0; i < 240; i++) back.c.update(1 / 60, { ...idle, forward: true }, back.w);
  assert.ok(back.c.x > 4.98, `stopped behind the lip at ${back.c.x}`);
  back.c.dispose();
  // Heading +z (yaw -90°) across the high end.
  const side = car(4.85, 2.5, -Math.PI / 2, 1.5);
  for (let i = 0; i < 240; i++) side.c.update(1 / 60, { ...idle, forward: true }, side.w);
  assert.ok(side.c.z < 4.2, `stopped beside the ramp at ${side.c.z}`);
  side.c.dispose();
});

test('the town builds a ramp on a stunt-ramp lot, rising away from its road', () => {
  const put = (type: BuildingType, x: number, z: number, more: Partial<PlacedBuilding> = {}): PlacedBuilding =>
    ({ id: `b${x},${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...more });
  // A street running north-south along x = 5, the ramp lot east of it.
  const buildings = [
    ...[4, 5, 6, 7, 8].map(z => put(BuildingType.ROAD_STREET, 5, z, { orientation: 'NS' })),
    put(BuildingType.STUNT_RAMP, 6, 6),
  ];
  const city = new CityBuildings();
  city.rebuild(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1 });
  const slopes = city.getFootprints().filter((o: any) => o.slope);
  assert.equal(slopes.length, 1);
  assert.deepEqual([slopes[0].slope.dirX, slopes[0].slope.dirZ], [1, 0]);
  assert.ok(slopes[0].x0 >= 6 && slopes[0].x1 <= 7 && slopes[0].z0 >= 6 && slopes[0].z1 <= 7);
  assert.equal(city.group.children.filter((child: any) => child.name === 'stunt-ramps').length, 1);
  // Rebuilding replaces the mesh instead of piling up another; removing the lot removes it.
  city.rebuild(buildings, indexRoads(buildings), { style: CITY_STYLES.classic, skyline: 1 });
  assert.equal(city.group.children.filter((child: any) => child.name === 'stunt-ramps').length, 1);
  city.rebuild(buildings.slice(0, -1), indexRoads(buildings.slice(0, -1)), { style: CITY_STYLES.classic, skyline: 1 });
  assert.equal(city.group.children.filter((child: any) => child.name === 'stunt-ramps').length, 0);
});

test('a ramp the player turned launches that way, whatever road is beside it', () => {
  const put = (type: BuildingType, x: number, z: number, more: Partial<PlacedBuilding> = {}): PlacedBuilding =>
    ({ id: `b${x},${z}`, type, position: { x, z }, placedBy: 'p', placedAt: 0, ...more });
  // The street is west of the lot, so left alone the ramp launches east.
  const street = [4, 5, 6, 7, 8].map(z => put(BuildingType.ROAD_STREET, 5, z, { orientation: 'NS' }));
  const roads = indexRoads(street);
  assert.equal(stuntRampFacing(put(BuildingType.STUNT_RAMP, 6, 6), roads), 'W');
  for (const [heading, dx, dz] of [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]] as const) {
    const lot = put(BuildingType.STUNT_RAMP, 6, 6, { heading });
    const planned = planStuntRamp(lot, stuntRampFacing(lot, roads));
    assert.deepEqual([planned.dirX, planned.dirZ], [dx, dz], heading);
    const city = new CityBuildings();
    city.rebuild([...street, lot], roads, { style: CITY_STYLES.classic, skyline: 1 });
    const slope = city.getFootprints().find((o: any) => o.slope)!.slope!;
    assert.deepEqual([slope.dirX, slope.dirZ], [dx, dz], `built ${heading}`);
  }
});
