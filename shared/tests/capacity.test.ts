import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STUNT_TRACK_TYPES,
  BUILDING_DEFS,
  BuildingType,
  ZoneDensity,
  getBuildingUtilityProfile,
  isGeneratorBuilding,
  isRailTrack,
  isRoad,
  isSewageFacilityBuilding,
  isUtilityConduit,
  isWaterFacilityBuilding,
  isZone,
  type PlacedBuilding,
} from '../dist/index.js';
import { CAPACITY_ESTIMATES, PUBLIC_FLOOR_SPACE, RESIDENTS_SERVED } from '../dist/constants/capacity.js';

const near = (actual: number, expected: number, share = 0.05) =>
  assert.ok(Math.abs(actual / expected - 1) <= share, `${actual} is not close to ${expected}`);

const zone = (type: BuildingType, density: ZoneDensity, developmentLevel: number): PlacedBuilding =>
  ({ id: 'z', type, density, developmentLevel, position: { x: 0, z: 0 }, placedBy: 'p', placedAt: 0 });

test('homes and workplaces use what real ones do', () => {
  // 100 residents are 40 average households, at 865 kWh a month and 82 gallons per person per day.
  const homes = getBuildingUtilityProfile(zone(BuildingType.ZONE_RESIDENTIAL, ZoneDensity.HIGH, 3));
  near(homes.powerDemandMW * 1000 * 730, 40 * 865);
  near(homes.waterDemandM3 * 24, 100 * 82 * 0.003785);
  assert.ok(homes.sewageOutputM3 < homes.waterDemandM3);

  // 45 shop workers at 13,700 kWh a year; 65 factory workers at about 70,000.
  near(getBuildingUtilityProfile(zone(BuildingType.ZONE_COMMERCIAL, ZoneDensity.HIGH, 3)).powerDemandMW * 1000 * 8760, 45 * 13_700);
  near(getBuildingUtilityProfile(zone(BuildingType.ZONE_INDUSTRIAL, ZoneDensity.HIGH, 3)).powerDemandMW * 1000 * 8760, 65 * 70_160);
});

test('plants count their average output, and services serve real numbers of residents', () => {
  near(BUILDING_DEFS[BuildingType.ENERGY_WIND_TURBINE].effects.powerGenerationMW!, 3.4 * 0.343);
  near(BUILDING_DEFS[BuildingType.ENERGY_NUCLEAR_PLANT].effects.powerGenerationMW!, 280 * 0.908);
  near(RESIDENTS_SERVED[BuildingType.FIRE_STATION], 6_454);
  near(RESIDENTS_SERVED[BuildingType.HEALTH_HOSPITAL], 66_400);
  near(RESIDENTS_SERVED[BuildingType.EDU_ELEMENTARY], 4_440);
  // The water plant in the file handles 4.5 million gallons a day.
  near(BUILDING_DEFS[BuildingType.WATER_TREATMENT].effects.waterSupplyM3! * 24, 4.5e6 * 0.003785);
});

test('every building that serves or uses something has its numbers', () => {
  const open = new Set<BuildingType>([
    BuildingType.PARK, BuildingType.ART_SCULPTURE_PARK, BuildingType.PARKING, BuildingType.CITY_WALL,
    BuildingType.HEALTH_CEMETERY, BuildingType.GOV_MONUMENT, BuildingType.ENERGY_SUBSTATION,
    ...STUNT_TRACK_TYPES,
  ]);
  for (const def of Object.values(BUILDING_DEFS)) {
    for (const c of def.effects.maslowContributions ?? []) assert.ok(c.capacityServed > 0, `${def.type} serves nobody`);
    if (open.has(def.type) || isZone(def.type) || isRoad(def.type) || isRailTrack(def.type) || isUtilityConduit(def.type)
      || isGeneratorBuilding(def.type) || isWaterFacilityBuilding(def.type) || isSewageFacilityBuilding(def.type)) continue;
    assert.ok(def.type in PUBLIC_FLOOR_SPACE, `${def.type} has no floor area`);
    const use = getBuildingUtilityProfile({ id: 'b', type: def.type, position: { x: 0, z: 0 }, placedBy: 'p', placedAt: 0 });
    assert.ok(use.powerDemandMW > 0 && use.waterDemandM3 > 0 && use.sewageOutputM3 > 0, def.type);
  }
  for (const [id, e] of Object.entries(CAPACITY_ESTIMATES)) assert.ok(e.value > 0 && e.why.length > 0, id);
});
