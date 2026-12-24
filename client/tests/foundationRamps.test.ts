import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType } from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { planFoundationRamp, plinthRect, rampObstacles, sidewalkInsets, RAMP_WIDTH, DRIVEWAY_RUN, DRIVEWAY_WIDTH } = await import('../src/world/FoundationRamps.ts');
const { SIDEWALK } = await import('../src/world/RoadSurface.ts');
const { ObstacleMap } = await import('../src/world/explore/ObstacleMap.ts');

// Ground rising 0.3 per cell towards +z.
const slope = { heightAt: (_x: number, z: number) => 0.3 * z } as never;
const street = (cells: Array<[number, number]>) =>
  new Map(cells.map(([x, z]) => [`${x},${z}`, { type: BuildingType.ROAD_STREET }])) as never;

test('a raised lot gets a ramp along its street side, climbing uphill to the pad', () => {
  // Lot 4..6 × 4..6, pad at the top corner (z = 6); street along x = 6.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8 };
  const ramp = planFoundationRamp(site, street([[6, 4], [6, 5]]), slope)!;
  assert.ok(ramp);
  assert.equal(ramp.outX, 1);
  assert.equal(ramp.dirZ, 1);
  assert.ok(Math.abs(ramp.low - 1.2) < 1e-9);
  assert.ok(ramp.startX > 6 && ramp.startX < 6 + RAMP_WIDTH);

  // Walking up it tread by tread never needs more than a kerb's step, and ends at the pad.
  const treads = rampObstacles(ramp);
  const map = new ObstacleMap(16, treads);
  let y = ramp.low;
  for (let s = 0; s <= ramp.length; s += 0.01) {
    const next = map.walkableTopAt(ramp.startX, ramp.startZ + s, y + 0.06);
    assert.ok(next >= y - 1e-9, `stuck at s=${s}`);
    y = next;
  }
  assert.ok(Math.abs(y - 1.8) < 1e-9);
});

test('no ramp away from streets, or where the plinth is a kerb high', () => {
  assert.equal(planFoundationRamp({ x: 4, z: 4, w: 2, d: 2, top: 1.8 }, street([]), slope), null);
  const flatish = { heightAt: () => 1.77 } as never;
  assert.equal(planFoundationRamp({ x: 4, z: 4, w: 2, d: 2, top: 1.8 }, street([[6, 4]]), flatish), null);
});

test('the ramp goes on the building\'s front when that faces a street, even if another side climbs less', () => {
  // Streets on +x and -z; the -z side is lower down the slope, so climbs more, but it is the front.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8, front: [0, -1] as const };
  const ramp = planFoundationRamp(site, street([[6, 4], [4, 3]]), slope)!;
  assert.equal(ramp.outZ, -1);
  assert.equal(ramp.outX, 0);
});

test('a front with no street falls back to the easiest street side', () => {
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8, front: [-1, 0] as const };
  const ramp = planFoundationRamp(site, street([[6, 4], [4, 3]]), slope)!;
  assert.equal(ramp.outX, 1);
});

test('a depot\'s driveway ramp runs straight out from the plinth into the street, no further than the near lane', () => {
  // Driveway onto the street at -z (downhill), its mouth at the middle of that edge.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.8, front: [0, -1] as const, driveway: { x: 5, z: 4 } };
  const ramp = planFoundationRamp(site, street([[4, 3], [5, 3]]), slope)!;
  assert.equal(ramp.width, DRIVEWAY_WIDTH);
  assert.deepEqual([ramp.dirX, ramp.dirZ], [0, 1]);
  assert.equal(ramp.startX, 5);
  assert.ok(ramp.length <= DRIVEWAY_RUN + 1e-9);
  assert.ok(Math.abs(ramp.startZ - (4 - 0.01 - ramp.length)) < 1e-9);

  // A walker can climb it from the street to the pad, tread by tread.
  const map = new ObstacleMap(16, rampObstacles(ramp));
  let y = ramp.low;
  for (let s = 0; s <= ramp.length; s += 0.005) {
    const next = map.walkableTopAt(ramp.startX, ramp.startZ + s, y + 0.06);
    assert.ok(next >= y - 1e-9, `stuck at s=${s}`);
    y = next;
  }
  assert.ok(Math.abs(y - 1.8) < 1e-9);
});

test('a plinth stands back behind its sidewalks, but never from under its building', () => {
  const site = { x: 4, z: 4, w: 2, d: 2 };
  // Streets along +x and -z; nothing on the lot yet.
  const roads = street([[6, 4], [6, 5], [4, 3], [5, 3]]);
  assert.deepEqual(sidewalkInsets(site, roads, []), [SIDEWALK, 0, 0, SIDEWALK]);
  // A building reaching to within 0.1 of the +x edge cuts that set-back short; one at the edge stops it.
  const near = { x0: 4.3, x1: 5.9, z0: 4.4, z1: 5.6, top: 1 };
  const [east, , , north] = sidewalkInsets(site, roads, [near]);
  assert.ok(east > 0.05 && east < 0.1);
  assert.equal(north, SIDEWALK);
  assert.equal(sidewalkInsets(site, roads, [{ ...near, x1: 6 }])[0], 0);
  // Round the outside of a bend the sidewalk is the bend's own, out in the road.
  const bend = street([[6, 4], [6, 3], [7, 4]]);
  assert.equal(sidewalkInsets({ x: 5, z: 4, w: 1, d: 1 }, bend, [])[0], 0);
});

test('on a set-back plinth the ramps run along the sidewalk, and a driveway leaves from the plinth\'s wall', () => {
  const inset = [SIDEWALK, 0, 0, SIDEWALK] as const;
  const side = planFoundationRamp({ x: 4, z: 4, w: 2, d: 2, top: 1.8, inset }, street([[6, 4], [6, 5]]), slope)!;
  assert.equal(side.outX, 1);
  // Against the plinth's wall, within the sidewalk, clear of the road.
  assert.ok(side.startX - side.width / 2 > 6 - SIDEWALK && side.startX + side.width / 2 < 6);
  assert.ok(side.startZ >= plinthRect({ x: 4, z: 4, w: 2, d: 2, top: 1.8, inset }).z0);

  const drive = planFoundationRamp(
    { x: 4, z: 4, w: 2, d: 2, top: 1.8, inset, front: [0, -1] as const, driveway: { x: 5, z: 4 } },
    street([[4, 3], [5, 3]]), slope,
  )!;
  // Top end at the plinth's wall, set back from the lot edge by the sidewalk.
  assert.ok(Math.abs(drive.startZ + drive.length - (4 + SIDEWALK - 0.01)) < 1e-9);
});

test('a ramp shorter than its side carries on flat at the pad\'s height to the side\'s end, with no drop after it', () => {
  // Pad only a little above the low corner: the slope is short, the landing runs on along the side.
  const site = { x: 4, z: 4, w: 2, d: 2, top: 1.45 };
  const ramp = planFoundationRamp(site, street([[6, 4], [6, 5]]), slope)!;
  assert.ok(ramp.length < 2 - 0.1, 'the slope stops short of the side\'s end');
  assert.ok(Math.abs(ramp.length + ramp.landing - 2) < 1e-9, 'slope and landing together span the side');
  assert.equal(planFoundationRamp({ ...site, front: [0, -1] as const, driveway: { x: 5, z: 4 } }, street([[4, 3], [5, 3]]), slope)!.landing, 0);

  const map = new ObstacleMap(16, rampObstacles(ramp));
  let y = ramp.low;
  for (let s = 0; s <= ramp.length + ramp.landing - 0.005; s += 0.01) {
    const next = map.walkableTopAt(ramp.startX, ramp.startZ + s, y + 0.06);
    assert.ok(next >= y - 1e-9, `drops at s=${s}`);
    y = next;
  }
  assert.ok(Math.abs(y - site.top) < 1e-9);
});

const THREE = await import('three');
const { buildCivicGarageBayMesh, worldToLocalInsets } = await import('../src/world/DepotDriveway.ts');
const { CITY_STYLES } = await import('../src/world/CityStyle.ts');
const { modelObstacles, serviceFront } = await import('../src/world/ServiceModels.ts');
const { CityBuildings } = await import('../src/world/CityBuildings.ts');
const { indexRoads } = await import('../src/world/RoadSurface.ts');
const { buildingFootprint, createEmptyGrid } = await import('@cityzen/shared');

test('worldToLocalInsets maps world [+x, -x, +z, -z] insets into each driveway facing', () => {
  const world = [0.1, 0.2, 0.3, 0.4] as const;
  assert.deepEqual(worldToLocalInsets(world, 'S'), [0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(worldToLocalInsets(world, 'N'), [0.2, 0.1, 0.4, 0.3]);
  assert.deepEqual(worldToLocalInsets(world, 'E'), [0.4, 0.3, 0.1, 0.2]);
  assert.deepEqual(worldToLocalInsets(world, 'W'), [0.3, 0.4, 0.2, 0.1]);
});

test('civic fleet garage bays and police forecourt never overhang an inset plinth sidewalk', () => {
  const civicFleetTypes = [
    BuildingType.POLICE_STATION,
    BuildingType.POLICE_HQ,
    BuildingType.FIRE_STATION,
    BuildingType.FIRE_HQ,
    BuildingType.HEALTH_CLINIC,
    BuildingType.HEALTH_HOSPITAL,
  ];
  const worldInset = [0.14, 0.14, SIDEWALK, 0] as const;
  for (const type of civicFleetTypes) {
    const bay = buildCivicGarageBayMesh(type, CITY_STYLES.classic, 'S', undefined, false, worldInset);
    bay.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(bay);
    const { w, d } = buildingFootprint({ id: 'test', type, position: { x: 0, z: 0 }, placedBy: 'p', placedAt: 0 });
    assert.ok(
      bounds.max.z <= d / 2 - SIDEWALK + 1e-4,
      `${type} overhangs front sidewalk: max.z=${bounds.max.z} > ${d / 2 - SIDEWALK}`,
    );
    assert.ok(
      bounds.max.x <= w / 2 - worldInset[0] + 1e-4,
      `${type} overhangs east sidewalk: max.x=${bounds.max.x} > ${w / 2 - worldInset[0]}`,
    );
    assert.ok(
      bounds.min.x >= -w / 2 + worldInset[1] - 1e-4,
      `${type} overhangs west sidewalk: min.x=${bounds.min.x} < ${-w / 2 + worldInset[1]}`,
    );
  }
});

test('police station parking court registers walkable paving on the raised plinth, clear of the sidewalk', () => {
  const padY = 0.25;
  const worldInset = [0, 0, SIDEWALK, 0] as const;
  const bay = buildCivicGarageBayMesh(BuildingType.POLICE_STATION, CITY_STYLES.classic, 'S', undefined, false, worldInset);
  bay.position.set(5, padY, 5);
  bay.updateMatrixWorld(true);

  const obstacles = modelObstacles(bay);
  const map = new ObstacleMap(16, obstacles);
  // Standing on the parking court inside the plinth (z = 5.4 < 6 - SIDEWALK = 5.74) stands on the asphalt at padY + 0.036.
  const courtY = map.walkableTopAt(5.65, 5.4, padY + 0.06);
  assert.ok(Math.abs(courtY - (padY + 0.036)) < 1e-4, `expected courtY ≈ ${padY + 0.036}, got ${courtY}`);
  // Standing on the street-level sidewalk in front of the plinth (z = 5.85 > 5.74) has NO elevated slab overhead.
  const sidewalkY = map.walkableTopAt(5.65, 5.85, padY + 0.1);
  assert.equal(sidewalkY, -Infinity);
});

test('sloped civic fleet building gets a sidewalk inset and a walkable driveway ramp up to its pad', () => {
  const grid = createEmptyGrid(16);
  const station = { id: 'ps1', type: BuildingType.POLICE_STATION, position: { x: 4, z: 4 }, placedBy: 'p', placedAt: 0 };
  const roadsList = [
    { id: 'r1', type: BuildingType.ROAD_STREET, position: { x: 4, z: 6 }, placedBy: 'p', placedAt: 0 },
    { id: 'r2', type: BuildingType.ROAD_STREET, position: { x: 5, z: 6 }, placedBy: 'p', placedAt: 0 },
  ];
  const buildings = [station, ...roadsList];
  const roads = indexRoads(buildings);
  // Slope descending towards +z (street at z=6 is lower than back of lot at z=4).
  const descending = {
    scale: 1,
    heightAt: (_x: number, z: number) => Math.max(0, 1.5 - 0.15 * z),
    footprintRange: ({ z, d }: { x: number; z: number; w: number; d: number }) => ({
      min: Math.max(0, 1.5 - 0.15 * (z + d)),
      max: Math.max(0, 1.5 - 0.15 * z),
    }),
    padY: ({ z }: { x: number; z: number; w: number; d: number }) => Math.max(0, 1.5 - 0.15 * z),
  } as never;

  const cb = new CityBuildings();
  cb.rebuild(buildings, roads, {
    style: CITY_STYLES.classic,
    skyline: 1,
    ground: descending,
    grid,
    modelFront: b => serviceFront(b, grid, roads),
  });

  const inset = cb.getFoundationInset(buildingFootprint(station));
  assert.ok(inset, 'expected foundation inset for sloped Police Station');
  assert.equal(inset[2], SIDEWALK);

  // Verify walkable driveway ramp connects the street curb cut (z = 6.0) up to the plinth pad (z = 5.74, y = padY = 0.9).
  const map = new ObstacleMap(16, cb.getFootprints());
  const padY = 1.5 - 0.15 * 4; // 0.9
  let y = 1.5 - 0.15 * 6.05; // street level at foot of driveway ramp
  for (let z = 6.05; z >= 5.5; z -= 0.01) {
    const next = map.walkableTopAt(5.0, z, y + 0.06);
    if (next > y) y = next;
  }
  assert.ok(Math.abs(y - padY) < 1e-3, `expected walker to climb driveway ramp to padY=${padY}, reached ${y}`);
});
