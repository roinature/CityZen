import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BuildingType,
  MaslowNeed,
  MASLOW_NEEDS_ORDERED,
  calculateLocalMaslowTargets,
  evaluateServiceCoverage,
  getServiceRadius,
  getServiceRadiusAtLevel,
  isCellInServiceRadius,
  type CityMaslowProfile,
  type PlacedBuilding,
} from '../dist/index.js';

function building(type: BuildingType, x: number, z: number, extra: Partial<PlacedBuilding> = {}): PlacedBuilding {
  return { id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'p1', placedAt: 0, ...extra };
}

function emptyProfile(): CityMaslowProfile {
  const p = {} as CityMaslowProfile;
  for (const need of MASLOW_NEEDS_ORDERED) p[need] = { totalValue: 0, totalCapacity: 0, providers: [] };
  return p;
}

test('larger buildings in a series reach further', () => {
  assert.ok(getServiceRadiusAtLevel(BuildingType.POLICE_HQ, 0) > getServiceRadiusAtLevel(BuildingType.POLICE_STATION, 0));
  assert.ok(getServiceRadiusAtLevel(BuildingType.FIRE_HQ, 0) > getServiceRadiusAtLevel(BuildingType.FIRE_STATION, 0));
  assert.ok(getServiceRadiusAtLevel(BuildingType.HEALTH_HOSPITAL, 0) > getServiceRadiusAtLevel(BuildingType.HEALTH_CLINIC, 0));
  assert.ok(getServiceRadiusAtLevel(BuildingType.EDU_UNIVERSITY, 0) > getServiceRadiusAtLevel(BuildingType.EDU_ELEMENTARY, 0));
});

test('each upgrade tier widens the radius', () => {
  const radii = [0, 1, 2, 3].map(level => getServiceRadius(building(BuildingType.FIRE_STATION, 0, 0, { upgradeLevel: level })));
  for (let i = 1; i < radii.length; i++) assert.ok(radii[i] > radii[i - 1], `tier ${i} should exceed tier ${i - 1}`);
});

test('citywide buildings have no radius', () => {
  assert.equal(getServiceRadius(building(BuildingType.GOV_CITY_HALL, 0, 0)), 0);
  assert.equal(getServiceRadius(building(BuildingType.TRANS_AIRPORT, 0, 0)), 0);
  assert.ok(isCellInServiceRadius(building(BuildingType.GOV_CITY_HALL, 0, 0), 60, 60));
});

test('radius is measured from the footprint centre', () => {
  const station = building(BuildingType.POLICE_STATION, 10, 10); // 2x2, centre (11, 11), radius 10
  assert.ok(isCellInServiceRadius(station, 20, 10));
  assert.ok(!isCellInServiceRadius(station, 22, 11));
});

test('evaluateServiceCoverage reports which homes each series reaches', () => {
  const report = evaluateServiceCoverage({
    buildings: [
      building(BuildingType.POLICE_STATION, 10, 10),
      building(BuildingType.ZONE_RESIDENTIAL, 12, 12),
      building(BuildingType.ZONE_RESIDENTIAL, 50, 50),
    ],
    resources: {
      zonePopulations: [
        { buildingId: `${BuildingType.ZONE_RESIDENTIAL}-12-12`, population: 30 },
        { buildingId: `${BuildingType.ZONE_RESIDENTIAL}-50-50`, population: 70 },
      ],
    },
  });
  assert.equal(report.totalResidents, 100);
  assert.equal(report.series.police.buildings, 1);
  assert.equal(report.series.police.coveredResidents, 30);
  assert.equal(report.series.fire.coveredResidents, 0);
});

test('local targets: residents outside a radius get no service from it', () => {
  const profile = emptyProfile();
  profile[MaslowNeed.SAFETY].providers.push({ value: 12, capacity: 1000, center: { x: 11, z: 11 }, radius: 10 });
  const result = calculateLocalMaslowTargets(profile, [
    { zoneId: 'near', x: 12, z: 12, population: 100 },
    { zoneId: 'far', x: 50, z: 50, population: 100 },
  ], 5000); // large city: no small-town floor

  assert.ok(result.byZone.get('near')![MaslowNeed.SAFETY] > 0);
  assert.equal(result.byZone.get('far')![MaslowNeed.SAFETY], 0);
});

test('local targets: citywide providers serve every zone and the unhoused', () => {
  const profile = emptyProfile();
  profile[MaslowNeed.SELF_ACTUALIZATION].providers.push({ value: 15, capacity: 10_000 });
  const result = calculateLocalMaslowTargets(profile, [
    { zoneId: 'a', x: 0, z: 0, population: 100 },
    { zoneId: 'b', x: 60, z: 60, population: 100 },
  ], 5000);
  const a = result.byZone.get('a')![MaslowNeed.SELF_ACTUALIZATION];
  assert.ok(a > 0);
  assert.equal(result.byZone.get('b')![MaslowNeed.SELF_ACTUALIZATION], a);
  assert.equal(result.unhoused[MaslowNeed.SELF_ACTUALIZATION], a);
});

test('local targets: a provider never serves more than its capacity', () => {
  const profile = emptyProfile();
  profile[MaslowNeed.SAFETY].providers.push({ value: 12, capacity: 50, center: { x: 11, z: 11 }, radius: 10 });
  const result = calculateLocalMaslowTargets(profile, [
    { zoneId: 'a', x: 12, z: 12, population: 100 },
    { zoneId: 'b', x: 13, z: 12, population: 100 },
  ], 5000);
  // 50 of 200 reachable residents served → each zone gets a quarter of the full satisfaction.
  const a = result.byZone.get('a')![MaslowNeed.SAFETY];
  const b = result.byZone.get('b')![MaslowNeed.SAFETY];
  assert.equal(a, b);
  const full = calculateLocalMaslowTargets(profile, [{ zoneId: 'x', x: 12, z: 12, population: 50 }], 5000)
    .byZone.get('x')![MaslowNeed.SAFETY];
  assert.ok(Math.abs(a - full / 4) < 1e-9);
});
