import { BuildingType, ZoneDensity, type BuildingDef, type ZoneType } from '../types/building.js';
import { MaslowNeed } from '../types/person.js';
import { CELL_POWER_MW, PLANT_OUTPUT_MW, RESIDENTS_SERVED, WATERWORKS_M3, WATERWORKS_POWER_MW } from './capacity.js';

/** Treasury cost of repairing a car from wrecked (damage 1) to new at an Auto Repair Garage. */
export const CAR_REPAIR_FULL_COST = 600;
/** The least a garage charges for any job. */
export const CAR_REPAIR_MIN_COST = 25;

/** Treasury cost of filling a car's tank from empty at a Gas Station. */
export const CAR_FUEL_FULL_COST = 90;
/** The least a gas station charges for any fill-up. */
export const CAR_FUEL_MIN_COST = 5;

/** Services an explore-mode driver can buy, and the building that sells each. */
export type CarService = 'repair' | 'fuel';
export const CAR_SERVICE_BUILDINGS: Record<CarService, BuildingType> = {
  repair: BuildingType.AUTO_GARAGE,
  fuel: BuildingType.GAS_STATION,
};

const serviceCost = (amount: number, full: number, min: number): number => {
  const a = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
  return a <= 0 ? 0 : Math.max(min, Math.round(a * full));
};

/** What a garage charges to repair `damage` (0..1) of crash damage. */
export function carRepairCost(damage: number): number {
  return serviceCost(damage, CAR_REPAIR_FULL_COST, CAR_REPAIR_MIN_COST);
}

/** What a gas station charges for `fuel` (0..1 of a tank). */
export function carFuelCost(fuel: number): number {
  return serviceCost(fuel, CAR_FUEL_FULL_COST, CAR_FUEL_MIN_COST);
}

/** Price of `amount` (0..1) of a car service. */
export function carServiceCost(service: CarService, amount: number): number {
  return service === 'fuel' ? carFuelCost(amount) : carRepairCost(amount);
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  // === ZONES ===
  [BuildingType.ZONE_RESIDENTIAL]: {
    type: BuildingType.ZONE_RESIDENTIAL,
    label: 'Residential Zone',
    cost: 50,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0 }, // Empty lots are free; upkeep comes from what gets built (ZONE_LEVELS)
    color: '#66BB6A',
    height: 0.05,
  },
  [BuildingType.ZONE_COMMERCIAL]: {
    type: BuildingType.ZONE_COMMERCIAL,
    label: 'Commercial Zone',
    cost: 50,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0 }, // Empty lots are free; upkeep comes from what gets built (ZONE_LEVELS)
    color: '#42A5F5',
    height: 0.05,
  },
  [BuildingType.ZONE_INDUSTRIAL]: {
    type: BuildingType.ZONE_INDUSTRIAL,
    label: 'Industrial Zone',
    cost: 50,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0 }, // Empty lots are free; upkeep comes from what gets built (ZONE_LEVELS)
    color: '#FFA726',
    height: 0.05,
  },

  // === ROADS ===
  [BuildingType.ROAD_DIRT]: {
    type: BuildingType.ROAD_DIRT,
    label: 'Dirt Road',
    cost: 5,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0 },
    color: '#8D6E63',
    height: 0.1,
    speedMultiplier: 0.5,
  },
  [BuildingType.ROAD_STREET]: {
    type: BuildingType.ROAD_STREET,
    label: 'Street',
    cost: 15,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.1 },
    color: '#424242',
    height: 0.1,
    speedMultiplier: 1.0,
  },
  [BuildingType.ROAD_AVENUE]: {
    type: BuildingType.ROAD_AVENUE,
    label: 'Avenue',
    cost: 40,
    size: { w: 1, d: 2 },
    effects: { maintenance: 0.25 },
    color: '#616161',
    height: 0.1,
    speedMultiplier: 1.5,
  },
  [BuildingType.ROAD_HIGHWAY]: {
    type: BuildingType.ROAD_HIGHWAY,
    label: 'Highway',
    cost: 75,
    size: { w: 1, d: 3 },
    effects: { maintenance: 0.5 },
    color: '#37474F',
    height: 0.15,
    speedMultiplier: 2.5,
  },
  [BuildingType.ROAD_ROUNDABOUT]: {
    type: BuildingType.ROAD_ROUNDABOUT,
    label: 'Roundabout',
    cost: 120,
    size: { w: 3, d: 3 },
    effects: { maintenance: 0.3 },
    color: '#4a4a4a',
    height: 0.1,
    speedMultiplier: 0.8,
  },

  [BuildingType.ROAD_ROUNDABOUT_DIRT]: {
    type: BuildingType.ROAD_ROUNDABOUT_DIRT, label: 'Dirt Roundabout',
    cost: 60, size: { w: 3, d: 3 }, effects: { maintenance: 0 },
    color: '#8D6E63', height: 0.1, speedMultiplier: 0.5,
  },
  [BuildingType.ROAD_ROUNDABOUT_AVENUE]: {
    type: BuildingType.ROAD_ROUNDABOUT_AVENUE, label: 'Avenue Roundabout',
    cost: 300, size: { w: 5, d: 5 }, effects: { maintenance: 0.75 },
    color: '#616161', height: 0.1, speedMultiplier: 0.8,
  },
  [BuildingType.ROAD_ROUNDABOUT_HIGHWAY]: {
    type: BuildingType.ROAD_ROUNDABOUT_HIGHWAY, label: 'Highway Roundabout',
    cost: 600, size: { w: 7, d: 7 }, effects: { maintenance: 1.5 },
    color: '#37474F', height: 0.1, speedMultiplier: 0.8,
  },

  // === RAILROADS ===
  [BuildingType.RAIL_TRACK]: {
    type: BuildingType.RAIL_TRACK,
    label: 'Railroad Track',
    cost: 25,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.15 },
    color: '#6D655E',
    height: 0.12,
    speedMultiplier: 1.5,
  },
  [BuildingType.RAIL_ELECTRIFIED]: {
    type: BuildingType.RAIL_ELECTRIFIED,
    label: 'Electrified Rail',
    cost: 50,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.3, powerDemandMW: CELL_POWER_MW.electrifiedRail },
    color: '#546E7A',
    height: 0.9,
    speedMultiplier: 2.4,
  },
  [BuildingType.RAIL_CROSSING]: {
    type: BuildingType.RAIL_CROSSING,
    label: 'Level Crossing',
    cost: 60,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.25, powerDemandMW: CELL_POWER_MW.railCrossing },
    color: '#D84315',
    height: 0.4,
    speedMultiplier: 1.0,
  },
  [BuildingType.RAIL_DEPOT]: {
    type: BuildingType.RAIL_DEPOT,
    label: 'Train Depot',
    cost: 1800,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 12,
      jobs: 16,
      happiness: 3,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 8, capacityServed: RESIDENTS_SERVED[BuildingType.RAIL_DEPOT] },
      ],
    },
    color: '#8D4E3B',
    height: 3.2,
  },
  [BuildingType.RAIL_FREIGHT_YARD]: {
    type: BuildingType.RAIL_FREIGHT_YARD,
    label: 'Freight Yard',
    cost: 2500,
    size: { w: 3, d: 2 },
    effects: {
      maintenance: 15,
      jobs: 32,
      happiness: -1,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.RAIL_FREIGHT_YARD] },
      ],
    },
    color: '#E65100',
    height: 3.5,
  },

  // === STANDALONE ===
  [BuildingType.PARK]: {
    type: BuildingType.PARK,
    label: 'Park',
    cost: 50,
    size: { w: 1, d: 1 },
    effects: {
      happiness: 10, maintenance: 3,
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 8, capacityServed: RESIDENTS_SERVED[BuildingType.PARK] },
        { need: MaslowNeed.LOVE_BELONGING, value: 5, capacityServed: RESIDENTS_SERVED[BuildingType.PARK] },
      ],
    },
    color: '#8BC34A',
    height: 0.2,
  },

  [BuildingType.PARKING]: {
    type: BuildingType.PARKING,
    label: 'Parking Lot',
    cost: 40,
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: 0.5 },
    color: '#55585e',
    height: 0.1,
  },

  [BuildingType.AUTO_GARAGE]: {
    type: BuildingType.AUTO_GARAGE,
    label: 'Auto Repair Garage',
    cost: 120,
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: 1 },
    color: '#c75b2a',
    height: 0.2,
  },

  [BuildingType.GAS_STATION]: {
    type: BuildingType.GAS_STATION,
    label: 'Gas Station',
    cost: 150,
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: 1 },
    color: '#1f8a4c',
    height: 0.15,
  },

  // === UTILITY CONDUITS ===
  [BuildingType.UTILITY_POWER_LINE]: {
    type: BuildingType.UTILITY_POWER_LINE,
    label: 'Power Line',
    cost: 5,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.05 },
    color: '#FFD54F',
    height: 2.2,
  },
  [BuildingType.UTILITY_WATER_PIPE]: {
    type: BuildingType.UTILITY_WATER_PIPE,
    label: 'Water Pipe',
    cost: 4,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.04 },
    color: '#29B6F6',
    height: 0.1,
  },
  [BuildingType.UTILITY_SEWAGE_PIPE]: {
    type: BuildingType.UTILITY_SEWAGE_PIPE,
    label: 'Sewage Pipe',
    cost: 4,
    size: { w: 1, d: 1 },
    effects: { maintenance: 0.04 },
    color: '#26A69A',
    height: 0.1,
  },

  // === ENERGY → Maslow: PHYSIOLOGICAL ===
  [BuildingType.ENERGY_SUBSTATION]: {
    type: BuildingType.ENERGY_SUBSTATION,
    label: 'Substation',
    cost: 200,
    size: { w: 1, d: 1 },
    effects: {
      maintenance: 2,
      happiness: -1,
    },
    color: '#FFB300',
    height: 2,
  },
  [BuildingType.ENERGY_WIND_TURBINE]: {
    type: BuildingType.ENERGY_WIND_TURBINE,
    label: 'Wind Turbine',
    cost: 500,
    size: { w: 1, d: 1 },
    effects: {
      maintenance: 5, happiness: 2,
      powerGenerationMW: PLANT_OUTPUT_MW.wind,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_WIND_TURBINE] },
      ],
    },
    color: '#E0E0E0',
    height: 6,
  },
  [BuildingType.ENERGY_SOLAR_FARM]: {
    type: BuildingType.ENERGY_SOLAR_FARM,
    label: 'Solar Farm',
    cost: 800,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 8, happiness: 1,
      powerGenerationMW: PLANT_OUTPUT_MW.solar,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_SOLAR_FARM] },
      ],
    },
    color: '#1565C0',
    height: 0.5,
  },
  [BuildingType.ENERGY_COAL_PLANT]: {
    type: BuildingType.ENERGY_COAL_PLANT,
    label: 'Coal Plant',
    cost: 2000,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 25, happiness: -10,
      powerGenerationMW: PLANT_OUTPUT_MW.coal,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_COAL_PLANT] },
      ],
    },
    color: '#424242',
    height: 5,
  },
  [BuildingType.ENERGY_NUCLEAR_PLANT]: {
    type: BuildingType.ENERGY_NUCLEAR_PLANT,
    label: 'Nuclear Plant',
    cost: 10000,
    size: { w: 4, d: 4 },
    effects: {
      maintenance: 50, happiness: -5,
      powerGenerationMW: PLANT_OUTPUT_MW.nuclear,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_NUCLEAR_PLANT] },
      ],
    },
    color: '#7B1FA2',
    height: 7,
  },

  // === WATER & SEWAGE → Maslow: PHYSIOLOGICAL ===
  [BuildingType.WATER_TOWER]: {
    type: BuildingType.WATER_TOWER,
    label: 'Water Tower',
    cost: 300,
    size: { w: 1, d: 1 },
    effects: {
      maintenance: 3,
      powerDemandMW: WATERWORKS_POWER_MW.tower,
      waterSupplyM3: WATERWORKS_M3.tower,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.WATER_TOWER] },
      ],
    },
    color: '#4FC3F7',
    height: 5,
  },
  [BuildingType.WATER_PUMP_STATION]: {
    type: BuildingType.WATER_PUMP_STATION,
    label: 'Pump Station',
    cost: 600,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 8,
      powerDemandMW: WATERWORKS_POWER_MW.pumpStation,
      waterSupplyM3: WATERWORKS_M3.pumpStation,
      requiresWaterSource: true,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 14, capacityServed: RESIDENTS_SERVED[BuildingType.WATER_PUMP_STATION] },
      ],
    },
    color: '#0288D1',
    height: 2,
  },
  [BuildingType.WATER_TREATMENT]: {
    type: BuildingType.WATER_TREATMENT,
    label: 'Treatment Plant',
    cost: 2500,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 20,
      powerDemandMW: WATERWORKS_POWER_MW.treatmentPlant,
      waterSupplyM3: WATERWORKS_M3.treatmentPlant,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 20, capacityServed: RESIDENTS_SERVED[BuildingType.WATER_TREATMENT] },
      ],
    },
    color: '#00ACC1',
    height: 3,
  },
  [BuildingType.SEWAGE_PUMP_STATION]: {
    type: BuildingType.SEWAGE_PUMP_STATION,
    label: 'Sewage Station',
    cost: 450,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 6, happiness: -4,
      powerDemandMW: WATERWORKS_POWER_MW.sewageStation,
      sewageCapacityM3: WATERWORKS_M3.sewageStation,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 11, capacityServed: RESIDENTS_SERVED[BuildingType.SEWAGE_PUMP_STATION] },
      ],
    },
    color: '#6D4C41',
    height: 2,
  },
  [BuildingType.WATER_SEWAGE_PLANT]: {
    type: BuildingType.WATER_SEWAGE_PLANT,
    label: 'Sewage Plant',
    cost: 3000,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 25, happiness: -8,
      powerDemandMW: WATERWORKS_POWER_MW.sewagePlant,
      sewageCapacityM3: WATERWORKS_M3.sewagePlant,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.WATER_SEWAGE_PLANT] },
      ],
    },
    color: '#5D4037',
    height: 3,
  },

  // === POLICE → Maslow: SAFETY ===
  [BuildingType.POLICE_STATION]: {
    type: BuildingType.POLICE_STATION,
    label: 'Police Station',
    cost: 500,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 10, happiness: 5,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.POLICE_STATION] },
      ],
    },
    color: '#1E88E5',
    height: 3,
  },
  [BuildingType.POLICE_HQ]: {
    type: BuildingType.POLICE_HQ,
    label: 'Police HQ',
    cost: 2000,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 25, happiness: 10,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 20, capacityServed: RESIDENTS_SERVED[BuildingType.POLICE_HQ] },
      ],
    },
    color: '#1565C0',
    height: 5,
  },
  [BuildingType.POLICE_JAIL]: {
    type: BuildingType.POLICE_JAIL,
    label: 'Jail',
    cost: 1500,
    size: { w: 2, d: 3 },
    effects: {
      maintenance: 20, happiness: -3,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 8, capacityServed: RESIDENTS_SERVED[BuildingType.POLICE_JAIL] },
      ],
    },
    color: '#546E7A',
    height: 4,
  },
  [BuildingType.POLICE_ACADEMY]: {
    type: BuildingType.POLICE_ACADEMY,
    label: 'Police Academy',
    cost: 1200,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 15, happiness: 3,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.POLICE_ACADEMY] },
      ],
    },
    color: '#283593',
    height: 3,
  },

  // === FIRE DEPARTMENT → Maslow: SAFETY ===
  [BuildingType.FIRE_STATION]: {
    type: BuildingType.FIRE_STATION,
    label: 'Fire Station',
    cost: 500,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 10, happiness: 5,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.FIRE_STATION] },
      ],
    },
    color: '#E53935',
    height: 3,
  },
  [BuildingType.FIRE_HQ]: {
    type: BuildingType.FIRE_HQ,
    label: 'Fire HQ',
    cost: 2000,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 25, happiness: 8,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.FIRE_HQ] },
      ],
    },
    color: '#C62828',
    height: 5,
  },
  [BuildingType.FIRE_HELICOPTER]: {
    type: BuildingType.FIRE_HELICOPTER,
    label: 'Helicopter Pad',
    cost: 3000,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 30, happiness: 4,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 15, capacityServed: RESIDENTS_SERVED[BuildingType.FIRE_HELICOPTER] },
      ],
    },
    color: '#FF7043',
    height: 2,
  },
  [BuildingType.FIRE_TRAINING]: {
    type: BuildingType.FIRE_TRAINING,
    label: 'Training Center',
    cost: 1000,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 12, happiness: 2,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 8, capacityServed: RESIDENTS_SERVED[BuildingType.FIRE_TRAINING] },
      ],
    },
    color: '#D84315',
    height: 3,
  },

  // === HEALTH → Maslow: LOVE/BELONGING ===
  [BuildingType.HEALTH_CLINIC]: {
    type: BuildingType.HEALTH_CLINIC,
    label: 'Clinic',
    cost: 400,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 8, happiness: 6,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.HEALTH_CLINIC] },
      ],
    },
    color: '#80CBC4',
    height: 2,
  },
  [BuildingType.HEALTH_HOSPITAL]: {
    type: BuildingType.HEALTH_HOSPITAL,
    label: 'Hospital',
    cost: 3000,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 25, happiness: 15,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 20, capacityServed: RESIDENTS_SERVED[BuildingType.HEALTH_HOSPITAL] },
      ],
    },
    color: '#009688',
    height: 5,
  },
  [BuildingType.HEALTH_RESEARCH_CENTER]: {
    type: BuildingType.HEALTH_RESEARCH_CENTER,
    label: 'Research Center',
    cost: 8000,
    size: { w: 4, d: 4 },
    effects: {
      maintenance: 50, happiness: 20,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.HEALTH_RESEARCH_CENTER] },
      ],
    },
    color: '#004D40',
    height: 6,
  },
  [BuildingType.HEALTH_CEMETERY]: {
    type: BuildingType.HEALTH_CEMETERY,
    label: 'Cemetery',
    cost: 200,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 3, happiness: -2,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 5, capacityServed: RESIDENTS_SERVED[BuildingType.HEALTH_CEMETERY] },
      ],
    },
    color: '#455A64',
    height: 0.5,
  },

  // === EDUCATION → Maslow: COGNITIVE ===
  [BuildingType.EDU_ELEMENTARY]: {
    type: BuildingType.EDU_ELEMENTARY,
    label: 'Elementary School',
    cost: 400,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 8, happiness: 8,
      maslowContributions: [
        { need: MaslowNeed.COGNITIVE, value: 15, capacityServed: RESIDENTS_SERVED[BuildingType.EDU_ELEMENTARY] },
      ],
    },
    color: '#FDD835',
    height: 2,
  },
  [BuildingType.EDU_HIGH_SCHOOL]: {
    type: BuildingType.EDU_HIGH_SCHOOL,
    label: 'High School',
    cost: 800,
    size: { w: 3, d: 2 },
    effects: {
      maintenance: 15, happiness: 10,
      maslowContributions: [
        { need: MaslowNeed.COGNITIVE, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.EDU_HIGH_SCHOOL] },
      ],
    },
    color: '#F9A825',
    height: 3,
  },
  [BuildingType.EDU_UNIVERSITY]: {
    type: BuildingType.EDU_UNIVERSITY,
    label: 'University',
    cost: 5000,
    size: { w: 4, d: 4 },
    effects: {
      maintenance: 40, happiness: 20,
      maslowContributions: [
        { need: MaslowNeed.COGNITIVE, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.EDU_UNIVERSITY] },
      ],
    },
    color: '#F57F17',
    height: 5,
  },
  [BuildingType.EDU_LIBRARY]: {
    type: BuildingType.EDU_LIBRARY,
    label: 'Library',
    cost: 300,
    size: { w: 1, d: 1 },
    effects: {
      maintenance: 5, happiness: 6,
      maslowContributions: [
        { need: MaslowNeed.COGNITIVE, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.EDU_LIBRARY] },
      ],
    },
    color: '#FFB300',
    height: 3,
  },

  // === GOVERNMENT → Maslow: SELF_ACTUALIZATION ===
  [BuildingType.GOV_CITY_HALL]: {
    type: BuildingType.GOV_CITY_HALL,
    label: 'City Hall',
    cost: 2000,
    size: { w: 3, d: 3 },
    effects: {
      maintenance: 20, happiness: 15,
      maslowContributions: [
        { need: MaslowNeed.SELF_ACTUALIZATION, value: 15, capacityServed: RESIDENTS_SERVED[BuildingType.GOV_CITY_HALL] },
      ],
    },
    color: '#ECEFF1',
    height: 5,
  },
  [BuildingType.GOV_COURTHOUSE]: {
    type: BuildingType.GOV_COURTHOUSE,
    label: 'Courthouse',
    cost: 1500,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 15, happiness: 8,
      maslowContributions: [
        { need: MaslowNeed.SELF_ACTUALIZATION, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.GOV_COURTHOUSE] },
      ],
    },
    color: '#CFD8DC',
    height: 4,
  },
  [BuildingType.GOV_PARLIAMENT]: {
    type: BuildingType.GOV_PARLIAMENT,
    label: 'Parliament',
    cost: 8000,
    size: { w: 4, d: 4 },
    effects: {
      maintenance: 50, happiness: 25,
      maslowContributions: [
        { need: MaslowNeed.SELF_ACTUALIZATION, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.GOV_PARLIAMENT] },
      ],
    },
    color: '#B0BEC5',
    height: 7,
  },
  [BuildingType.GOV_MONUMENT]: {
    type: BuildingType.GOV_MONUMENT,
    label: 'Monument',
    cost: 1000,
    size: { w: 1, d: 1 },
    effects: {
      maintenance: 5, happiness: 12,
      maslowContributions: [
        { need: MaslowNeed.SELF_ACTUALIZATION, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.GOV_MONUMENT] },
      ],
    },
    color: '#90A4AE',
    height: 8,
  },

  // === TOURISM → Maslow: ESTEEM ===
  [BuildingType.TOUR_LANDMARK]: {
    type: BuildingType.TOUR_LANDMARK,
    label: 'Landmark',
    cost: 3000,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 15, happiness: 20,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_LANDMARK] },
      ],
    },
    color: '#FF8A65',
    height: 6,
  },
  [BuildingType.TOUR_MUSEUM]: {
    type: BuildingType.TOUR_MUSEUM,
    label: 'Museum',
    cost: 2500,
    size: { w: 3, d: 2 },
    effects: {
      maintenance: 20, happiness: 18,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 16, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_MUSEUM] },
      ],
    },
    color: '#A1887F',
    height: 4,
  },
  [BuildingType.TOUR_STADIUM]: {
    type: BuildingType.TOUR_STADIUM,
    label: 'Stadium',
    cost: 8000,
    size: { w: 4, d: 4 },
    effects: {
      maintenance: 40, happiness: 30,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_STADIUM] },
      ],
    },
    color: '#4DB6AC',
    height: 4,
  },
  [BuildingType.TOUR_AMUSEMENT]: {
    type: BuildingType.TOUR_AMUSEMENT,
    label: 'Amusement Park',
    cost: 6000,
    size: { w: 4, d: 3 },
    effects: {
      maintenance: 35, happiness: 35,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 22, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_AMUSEMENT] },
      ],
    },
    color: '#FF4081',
    height: 5,
  },

  // === TRANSPORTATION → Maslow: LOVE/BELONGING ===
  [BuildingType.TRANS_BUS_DEPOT]: {
    type: BuildingType.TRANS_BUS_DEPOT,
    label: 'Bus Depot',
    cost: 400,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 8, happiness: 5,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 8, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_BUS_DEPOT] },
      ],
    },
    color: '#66BB6A',
    height: 2,
  },
  [BuildingType.TRANS_TAXI_STATION]: {
    type: BuildingType.TRANS_TAXI_STATION,
    label: 'Taxi Station',
    cost: 600,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 6, happiness: 4,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 6, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_TAXI_STATION] },
      ],
    },
    color: '#F6C324',
    height: 2,
  },
  [BuildingType.TRANS_TRAIN_STATION]: {
    type: BuildingType.TRANS_TRAIN_STATION,
    label: 'Train Station',
    cost: 3000,
    size: { w: 3, d: 2 },
    effects: {
      maintenance: 20, happiness: 12,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 15, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_TRAIN_STATION] },
      ],
    },
    color: '#78909C',
    height: 4,
  },
  [BuildingType.TRANS_AIRPORT]: {
    type: BuildingType.TRANS_AIRPORT,
    label: 'Airport',
    cost: 15000,
    size: { w: 10, d: 7 },
    effects: {
      maintenance: 60, happiness: 15,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 20, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_AIRPORT] },
      ],
    },
    color: '#B0BEC5',
    height: 3,
  },
  [BuildingType.TRANS_HARBOR]: {
    type: BuildingType.TRANS_HARBOR,
    label: 'Harbor',
    cost: 5000,
    size: { w: 4, d: 3 },
    effects: {
      maintenance: 25, happiness: 10,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_HARBOR] },
      ],
    },
    color: '#0097A7',
    height: 3,
  },

  // === ART & CULTURE → Maslow: AESTHETIC ===
  [BuildingType.ART_GALLERY]: {
    type: BuildingType.ART_GALLERY,
    label: 'Art Gallery',
    cost: 1500,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 12, happiness: 12,
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 15, capacityServed: RESIDENTS_SERVED[BuildingType.ART_GALLERY] },
      ],
    },
    color: '#E040FB',
    height: 3,
  },
  [BuildingType.ART_THEATER]: {
    type: BuildingType.ART_THEATER,
    label: 'Theater',
    cost: 2500,
    size: { w: 3, d: 2 },
    effects: {
      maintenance: 18, happiness: 16,
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 20, capacityServed: RESIDENTS_SERVED[BuildingType.ART_THEATER] },
      ],
    },
    color: '#CE93D8',
    height: 4,
  },
  [BuildingType.ART_CONCERT_HALL]: {
    type: BuildingType.ART_CONCERT_HALL,
    label: 'Concert Hall',
    cost: 6000,
    size: { w: 4, d: 3 },
    effects: {
      maintenance: 35, happiness: 25,
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.ART_CONCERT_HALL] },
      ],
    },
    color: '#AB47BC',
    height: 5,
  },
  [BuildingType.ART_SCULPTURE_PARK]: {
    type: BuildingType.ART_SCULPTURE_PARK,
    label: 'Sculpture Park',
    cost: 800,
    size: { w: 2, d: 2 },
    effects: {
      maintenance: 5, happiness: 8,
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.ART_SCULPTURE_PARK] },
      ],
    },
    color: '#BA68C8',
    height: 1,
  },

  // === WATERFRONT ===
  [BuildingType.WATERFRONT_DOCK]: {
    type: BuildingType.WATERFRONT_DOCK,
    label: 'Fishing Dock',
    cost: 600,
    size: { w: 2, d: 2 },
    effects: {
      jobs: 8,
      maintenance: 6,
      happiness: 5,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_DOCK] },
      ],
    },
    color: '#8D6E63',
    height: 2,
  },
  [BuildingType.WATERFRONT_MARINA]: {
    type: BuildingType.WATERFRONT_MARINA,
    label: 'Marina',
    cost: 1800,
    size: { w: 3, d: 2 },
    effects: {
      jobs: 10,
      maintenance: 14,
      happiness: 16,
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 16, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_MARINA] },
        { need: MaslowNeed.ESTEEM, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_MARINA] },
      ],
    },
    color: '#0288D1',
    height: 2,
  },
  [BuildingType.WATERFRONT_FERRY]: {
    type: BuildingType.WATERFRONT_FERRY,
    label: 'Ferry Terminal',
    cost: 2800,
    size: { w: 3, d: 2 },
    effects: {
      jobs: 15,
      maintenance: 18,
      happiness: 14,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_FERRY] },
      ],
    },
    color: '#00897B',
    height: 3,
  },
  [BuildingType.WATERFRONT_PORT]: {
    type: BuildingType.WATERFRONT_PORT,
    label: 'Cargo Port',
    cost: 5500,
    size: { w: 4, d: 3 },
    effects: {
      jobs: 35,
      maintenance: 30,
      happiness: 6,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_PORT] },
        { need: MaslowNeed.PHYSIOLOGICAL, value: 14, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_PORT] },
      ],
    },
    color: '#006064',
    height: 4,
  },
};

export interface ZoneLevelDef {
  populationCapacity: number;
  jobs: number;
  happiness: number;
  maintenance: number;
  height: number;
  color: string;
  ticksRequired: number;
  maxBuildings: number;
}

export const ZONE_LEVELS: Record<ZoneType, Record<ZoneDensity, ZoneLevelDef[]>> = {
  [BuildingType.ZONE_RESIDENTIAL]: {
    [ZoneDensity.LOW]: [
      { populationCapacity: 4, jobs: 0, happiness: 1, maintenance: 1, height: 1.5, color: '#4CAF50', ticksRequired: 5, maxBuildings: 4 },
      { populationCapacity: 8, jobs: 0, happiness: 2, maintenance: 1, height: 2, color: '#388E3C', ticksRequired: 10, maxBuildings: 4 },
      { populationCapacity: 12, jobs: 0, happiness: 3, maintenance: 2, height: 2.5, color: '#2E7D32', ticksRequired: 20, maxBuildings: 4 },
    ],
    [ZoneDensity.MEDIUM]: [
      { populationCapacity: 10, jobs: 0, happiness: 0, maintenance: 2, height: 3, color: '#4CAF50', ticksRequired: 5, maxBuildings: 3 },
      { populationCapacity: 25, jobs: 0, happiness: 1, maintenance: 3, height: 5, color: '#388E3C', ticksRequired: 15, maxBuildings: 3 },
      { populationCapacity: 45, jobs: 0, happiness: 2, maintenance: 5, height: 7, color: '#2E7D32', ticksRequired: 30, maxBuildings: 3 },
    ],
    [ZoneDensity.HIGH]: [
      { populationCapacity: 20, jobs: 0, happiness: -1, maintenance: 3, height: 5, color: '#4CAF50', ticksRequired: 8, maxBuildings: 2 },
      { populationCapacity: 50, jobs: 0, happiness: -1, maintenance: 6, height: 10, color: '#388E3C', ticksRequired: 20, maxBuildings: 2 },
      { populationCapacity: 100, jobs: 0, happiness: -2, maintenance: 10, height: 15, color: '#2E7D32', ticksRequired: 40, maxBuildings: 2 },
    ],
  },
  [BuildingType.ZONE_COMMERCIAL]: {
    [ZoneDensity.LOW]: [
      { populationCapacity: 0, jobs: 2, happiness: 1, maintenance: 1, height: 2, color: '#2196F3', ticksRequired: 5, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 5, happiness: 2, maintenance: 2, height: 3, color: '#1976D2', ticksRequired: 10, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 8, happiness: 3, maintenance: 3, height: 3.5, color: '#1565C0', ticksRequired: 20, maxBuildings: 4 },
    ],
    [ZoneDensity.MEDIUM]: [
      { populationCapacity: 0, jobs: 5, happiness: 2, maintenance: 2, height: 3, color: '#2196F3', ticksRequired: 5, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 12, happiness: 3, maintenance: 4, height: 5, color: '#1976D2', ticksRequired: 15, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 20, happiness: 5, maintenance: 7, height: 8, color: '#1565C0', ticksRequired: 30, maxBuildings: 3 },
    ],
    [ZoneDensity.HIGH]: [
      { populationCapacity: 0, jobs: 10, happiness: 3, maintenance: 4, height: 6, color: '#2196F3', ticksRequired: 8, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 25, happiness: 4, maintenance: 8, height: 12, color: '#1976D2', ticksRequired: 20, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 45, happiness: 6, maintenance: 14, height: 18, color: '#1565C0', ticksRequired: 40, maxBuildings: 2 },
    ],
  },
  [BuildingType.ZONE_INDUSTRIAL]: {
    [ZoneDensity.LOW]: [
      { populationCapacity: 0, jobs: 5, happiness: -1, maintenance: 2, height: 2, color: '#FF9800', ticksRequired: 5, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 10, happiness: -2, maintenance: 3, height: 3, color: '#F57C00', ticksRequired: 10, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 16, happiness: -3, maintenance: 5, height: 3.5, color: '#E65100', ticksRequired: 20, maxBuildings: 4 },
    ],
    [ZoneDensity.MEDIUM]: [
      { populationCapacity: 0, jobs: 10, happiness: -2, maintenance: 3, height: 3, color: '#FF9800', ticksRequired: 5, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 22, happiness: -4, maintenance: 6, height: 5, color: '#F57C00', ticksRequired: 15, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 35, happiness: -6, maintenance: 10, height: 7, color: '#E65100', ticksRequired: 30, maxBuildings: 3 },
    ],
    [ZoneDensity.HIGH]: [
      { populationCapacity: 0, jobs: 18, happiness: -3, maintenance: 5, height: 5, color: '#FF9800', ticksRequired: 8, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 40, happiness: -5, maintenance: 10, height: 8, color: '#F57C00', ticksRequired: 20, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 65, happiness: -8, maintenance: 16, height: 12, color: '#E65100', ticksRequired: 40, maxBuildings: 2 },
    ],
  },
};

export const ZONE_DENSITY_COSTS: Record<ZoneDensity, number> = {
  [ZoneDensity.LOW]: 30,
  [ZoneDensity.MEDIUM]: 50,
  [ZoneDensity.HIGH]: 100,
};

/** Zone tint per density: light for low, the zone's base colour for medium, dark for high. */
export const ZONE_DENSITY_COLORS: Record<ZoneType, Record<ZoneDensity, string>> = {
  [BuildingType.ZONE_RESIDENTIAL]: {
    [ZoneDensity.LOW]: '#A5D6A7',
    [ZoneDensity.MEDIUM]: '#66BB6A',
    [ZoneDensity.HIGH]: '#2E7D32',
  },
  [BuildingType.ZONE_COMMERCIAL]: {
    [ZoneDensity.LOW]: '#90CAF9',
    [ZoneDensity.MEDIUM]: '#42A5F5',
    [ZoneDensity.HIGH]: '#1565C0',
  },
  [BuildingType.ZONE_INDUSTRIAL]: {
    [ZoneDensity.LOW]: '#FFCC80',
    [ZoneDensity.MEDIUM]: '#FFA726',
    [ZoneDensity.HIGH]: '#E65100',
  },
};

/** Tint for a zone at `density` (missing density means medium, matching placement defaults). */
export function getZoneColor(type: ZoneType, density?: ZoneDensity): string {
  return ZONE_DENSITY_COLORS[type][density ?? ZoneDensity.MEDIUM];
}

/** Extra earthwork cost per steep-slope cell leveled when building a road or rail track. */
export const ROAD_GRADING_COST = 10;

/** Extra bridge construction cost per water cell spanned by a road or rail track. */
export const BRIDGE_COST_PER_CELL = 45;

/** Extra cells graded on each side of a road so fronting zones/buildings can be placed. */
export const ROAD_GRADING_MARGIN = 1;

/** Backward-compatible helper: gets zone level def, defaulting density to MEDIUM. */
export function getZoneLevelDef(type: ZoneType, density: ZoneDensity | undefined, level: number): ZoneLevelDef {
  const d = density ?? ZoneDensity.MEDIUM;
  return ZONE_LEVELS[type][d][level - 1];
}
