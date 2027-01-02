import { BuildingType, ZoneDensity, type BuildingDef, type ZoneType, type PlacedBuilding } from '../types/building.js';
import { MaslowNeed } from '../types/person.js';
import { BRIDGE_COST, BUILD_COST, GRADING_COST, LOT_COST, UPKEEP } from './buildCosts.js';
import { MONEY_ESTIMATES } from './money.js';
import { CELL_POWER_MW, PLANT_OUTPUT_MW, RESIDENTS_SERVED, WATERWORKS_M3, WATERWORKS_POWER_MW } from './capacity.js';

/** Treasury cost of repairing a car from wrecked (damage 1) to new at an Auto Repair Garage. */
export const CAR_REPAIR_FULL_COST = MONEY_ESTIMATES.carRepair.value;
/** The least a garage charges for any job. */
export const CAR_REPAIR_MIN_COST = 100;

/** Treasury cost of filling a car's tank from empty at a Gas Station. */
export const CAR_FUEL_FULL_COST = MONEY_ESTIMATES.fullTank.value;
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
    cost: BUILD_COST[BuildingType.ZONE_RESIDENTIAL],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.ZONE_RESIDENTIAL] },
    color: '#66BB6A',
    height: 0.05,
  },
  [BuildingType.ZONE_COMMERCIAL]: {
    type: BuildingType.ZONE_COMMERCIAL,
    label: 'Commercial Zone',
    cost: BUILD_COST[BuildingType.ZONE_COMMERCIAL],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.ZONE_COMMERCIAL] },
    color: '#42A5F5',
    height: 0.05,
  },
  [BuildingType.ZONE_INDUSTRIAL]: {
    type: BuildingType.ZONE_INDUSTRIAL,
    label: 'Industrial Zone',
    cost: BUILD_COST[BuildingType.ZONE_INDUSTRIAL],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.ZONE_INDUSTRIAL] },
    color: '#FFA726',
    height: 0.05,
  },

  [BuildingType.ZONE_AGRICULTURE]: {
    type: BuildingType.ZONE_AGRICULTURE,
    label: 'Agriculture',
    cost: BUILD_COST[BuildingType.ZONE_AGRICULTURE],
    size: { w: 1, d: 1 },
    effects: {},
    color: '#b69243',
    height: 0.05,
  },

  // === ROADS ===
  [BuildingType.ROAD_DIRT]: {
    type: BuildingType.ROAD_DIRT,
    label: 'Dirt Road',
    cost: BUILD_COST[BuildingType.ROAD_DIRT],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.ROAD_DIRT] },
    color: '#8D6E63',
    height: 0.1,
    speedMultiplier: 0.5,
  },
  [BuildingType.ROAD_STREET]: {
    type: BuildingType.ROAD_STREET,
    label: 'Street',
    cost: BUILD_COST[BuildingType.ROAD_STREET],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.ROAD_STREET] },
    color: '#424242',
    height: 0.1,
    speedMultiplier: 1.0,
  },
  [BuildingType.ROAD_AVENUE]: {
    type: BuildingType.ROAD_AVENUE,
    label: 'Avenue',
    cost: BUILD_COST[BuildingType.ROAD_AVENUE],
    size: { w: 1, d: 2 },
    effects: { maintenance: UPKEEP[BuildingType.ROAD_AVENUE] },
    color: '#616161',
    height: 0.1,
    speedMultiplier: 1.5,
  },
  [BuildingType.ROAD_HIGHWAY]: {
    type: BuildingType.ROAD_HIGHWAY,
    label: 'Highway',
    cost: BUILD_COST[BuildingType.ROAD_HIGHWAY],
    size: { w: 1, d: 3 },
    effects: { maintenance: UPKEEP[BuildingType.ROAD_HIGHWAY] },
    color: '#37474F',
    height: 0.15,
    speedMultiplier: 2.5,
  },
  [BuildingType.ROAD_ROUNDABOUT]: {
    type: BuildingType.ROAD_ROUNDABOUT,
    label: 'Roundabout',
    cost: BUILD_COST[BuildingType.ROAD_ROUNDABOUT],
    size: { w: 3, d: 3 },
    effects: { maintenance: UPKEEP[BuildingType.ROAD_ROUNDABOUT] },
    color: '#4a4a4a',
    height: 0.1,
    speedMultiplier: 0.8,
  },

  [BuildingType.ROAD_ROUNDABOUT_DIRT]: {
    type: BuildingType.ROAD_ROUNDABOUT_DIRT, label: 'Dirt Roundabout',
    cost: BUILD_COST[BuildingType.ROAD_ROUNDABOUT_DIRT], size: { w: 3, d: 3 }, effects: { maintenance: UPKEEP[BuildingType.ROAD_ROUNDABOUT_DIRT] },
    color: '#8D6E63', height: 0.1, speedMultiplier: 0.5,
  },
  [BuildingType.ROAD_ROUNDABOUT_AVENUE]: {
    type: BuildingType.ROAD_ROUNDABOUT_AVENUE, label: 'Avenue Roundabout',
    cost: BUILD_COST[BuildingType.ROAD_ROUNDABOUT_AVENUE], size: { w: 5, d: 5 }, effects: { maintenance: UPKEEP[BuildingType.ROAD_ROUNDABOUT_AVENUE] },
    color: '#616161', height: 0.1, speedMultiplier: 0.8,
  },
  [BuildingType.ROAD_ROUNDABOUT_HIGHWAY]: {
    type: BuildingType.ROAD_ROUNDABOUT_HIGHWAY, label: 'Highway Roundabout',
    cost: BUILD_COST[BuildingType.ROAD_ROUNDABOUT_HIGHWAY], size: { w: 7, d: 7 }, effects: { maintenance: UPKEEP[BuildingType.ROAD_ROUNDABOUT_HIGHWAY] },
    color: '#37474F', height: 0.1, speedMultiplier: 0.8,
  },

  // === RAILROADS ===
  [BuildingType.RAIL_TRACK]: {
    type: BuildingType.RAIL_TRACK,
    label: 'Railroad Track',
    cost: BUILD_COST[BuildingType.RAIL_TRACK],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.RAIL_TRACK] },
    color: '#6D655E',
    height: 0.12,
    speedMultiplier: 1.5,
  },
  [BuildingType.RAIL_ELECTRIFIED]: {
    type: BuildingType.RAIL_ELECTRIFIED,
    label: 'Electrified Rail',
    cost: BUILD_COST[BuildingType.RAIL_ELECTRIFIED],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.RAIL_ELECTRIFIED], powerDemandMW: CELL_POWER_MW.electrifiedRail },
    color: '#546E7A',
    height: 0.9,
    speedMultiplier: 2.4,
  },
  [BuildingType.RAIL_CROSSING]: {
    type: BuildingType.RAIL_CROSSING,
    label: 'Level Crossing',
    cost: BUILD_COST[BuildingType.RAIL_CROSSING],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.RAIL_CROSSING], powerDemandMW: CELL_POWER_MW.railCrossing },
    color: '#D84315',
    height: 0.4,
    speedMultiplier: 1.0,
  },
  [BuildingType.RAIL_DEPOT]: {
    type: BuildingType.RAIL_DEPOT,
    label: 'Train Depot',
    cost: BUILD_COST[BuildingType.RAIL_DEPOT],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.RAIL_DEPOT],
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
    cost: BUILD_COST[BuildingType.RAIL_FREIGHT_YARD],
    size: { w: 3, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.RAIL_FREIGHT_YARD],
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
    cost: BUILD_COST[BuildingType.PARK],
    size: { w: 1, d: 1 },
    effects: {
      happiness: 10, maintenance: UPKEEP[BuildingType.PARK],
      maslowContributions: [
        { need: MaslowNeed.AESTHETIC, value: 8, capacityServed: RESIDENTS_SERVED[BuildingType.PARK] },
        { need: MaslowNeed.LOVE_BELONGING, value: 5, capacityServed: RESIDENTS_SERVED[BuildingType.PARK] },
      ],
    },
    color: '#8BC34A',
    height: 0.2,
  },

  [BuildingType.CITY_WALL]: {
    type: BuildingType.CITY_WALL,
    label: 'City Wall',
    cost: BUILD_COST[BuildingType.CITY_WALL],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.CITY_WALL] },
    color: '#a59c8a',
    height: 0.6,
  },

  [BuildingType.PARKING]: {
    type: BuildingType.PARKING,
    label: 'Parking Lot',
    cost: BUILD_COST[BuildingType.PARKING],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.PARKING] },
    color: '#55585e',
    height: 0.1,
  },

  [BuildingType.AUTO_GARAGE]: {
    type: BuildingType.AUTO_GARAGE,
    label: 'Auto Repair Garage',
    cost: BUILD_COST[BuildingType.AUTO_GARAGE],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.AUTO_GARAGE] },
    color: '#c75b2a',
    height: 0.2,
  },

  [BuildingType.GAS_STATION]: {
    type: BuildingType.GAS_STATION,
    label: 'Gas Station',
    cost: BUILD_COST[BuildingType.GAS_STATION],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.GAS_STATION] },
    color: '#1f8a4c',
    height: 0.15,
  },

  [BuildingType.STUNT_RAMP]: {
    type: BuildingType.STUNT_RAMP,
    label: 'Stunt Ramp',
    cost: BUILD_COST[BuildingType.STUNT_RAMP],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_RAMP] },
    color: '#d8362b',
    height: 0.25,
  },

  [BuildingType.STUNT_STRAIGHT]: {
    type: BuildingType.STUNT_STRAIGHT,
    label: 'Stunt Track',
    cost: BUILD_COST[BuildingType.STUNT_STRAIGHT],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_STRAIGHT] },
    color: '#5d6269',
    height: 0.1,
  },

  [BuildingType.STUNT_CLIMB]: {
    type: BuildingType.STUNT_CLIMB,
    label: 'Stunt Climb',
    cost: BUILD_COST[BuildingType.STUNT_CLIMB],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_CLIMB] },
    color: '#d8362b',
    height: 0.3,
  },

  [BuildingType.STUNT_LANDING]: {
    type: BuildingType.STUNT_LANDING,
    label: 'Landing Ramp',
    cost: BUILD_COST[BuildingType.STUNT_LANDING],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_LANDING] },
    color: '#d8362b',
    height: 0.3,
  },

  [BuildingType.STUNT_TURN_LEFT]: {
    type: BuildingType.STUNT_TURN_LEFT,
    label: 'Banked Left Turn',
    cost: BUILD_COST[BuildingType.STUNT_TURN_LEFT],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_TURN_LEFT] },
    color: '#f2c230',
    height: 0.2,
  },

  [BuildingType.STUNT_TURN_RIGHT]: {
    type: BuildingType.STUNT_TURN_RIGHT,
    label: 'Banked Right Turn',
    cost: BUILD_COST[BuildingType.STUNT_TURN_RIGHT],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_TURN_RIGHT] },
    color: '#f2c230',
    height: 0.2,
  },

  [BuildingType.STUNT_LOOP]: {
    type: BuildingType.STUNT_LOOP,
    label: 'Loop-the-Loop',
    cost: BUILD_COST[BuildingType.STUNT_LOOP],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_LOOP] },
    color: '#d8362b',
    height: 0.8,
  },

  [BuildingType.STUNT_CORKSCREW]: {
    type: BuildingType.STUNT_CORKSCREW,
    label: 'Corkscrew',
    cost: BUILD_COST[BuildingType.STUNT_CORKSCREW],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_CORKSCREW] },
    color: '#f2c230',
    height: 0.5,
  },

  [BuildingType.STUNT_WALL_RIDE]: {
    type: BuildingType.STUNT_WALL_RIDE,
    label: 'Wall Ride',
    cost: BUILD_COST[BuildingType.STUNT_WALL_RIDE],
    size: { w: 1, d: 1 },
    effects: { happiness: 1, maintenance: UPKEEP[BuildingType.STUNT_WALL_RIDE] },
    color: '#5d6269',
    height: 0.4,
  },

  // === UTILITY CONDUITS ===
  [BuildingType.UTILITY_POWER_LINE]: {
    type: BuildingType.UTILITY_POWER_LINE,
    label: 'Power Line',
    cost: BUILD_COST[BuildingType.UTILITY_POWER_LINE],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.UTILITY_POWER_LINE] },
    color: '#FFD54F',
    height: 2.2,
  },
  [BuildingType.UTILITY_WATER_PIPE]: {
    type: BuildingType.UTILITY_WATER_PIPE,
    label: 'Water Pipe',
    cost: BUILD_COST[BuildingType.UTILITY_WATER_PIPE],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.UTILITY_WATER_PIPE] },
    color: '#29B6F6',
    height: 0.1,
  },
  [BuildingType.UTILITY_WATER_CANAL]: {
    type: BuildingType.UTILITY_WATER_CANAL,
    label: 'Side Canal',
    cost: BUILD_COST[BuildingType.UTILITY_WATER_CANAL],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.UTILITY_WATER_CANAL] },
    color: '#4FC3F7',
    height: 0.25,
  },
  [BuildingType.UTILITY_SEWAGE_PIPE]: {
    type: BuildingType.UTILITY_SEWAGE_PIPE,
    label: 'Sewage Pipe',
    cost: BUILD_COST[BuildingType.UTILITY_SEWAGE_PIPE],
    size: { w: 1, d: 1 },
    effects: { maintenance: UPKEEP[BuildingType.UTILITY_SEWAGE_PIPE] },
    color: '#26A69A',
    height: 0.1,
  },

  // === ENERGY → Maslow: PHYSIOLOGICAL ===
  [BuildingType.ENERGY_SUBSTATION]: {
    type: BuildingType.ENERGY_SUBSTATION,
    label: 'Substation',
    cost: BUILD_COST[BuildingType.ENERGY_SUBSTATION],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_SUBSTATION],
      happiness: -1,
    },
    color: '#FFB300',
    height: 2,
  },
  [BuildingType.ENERGY_WIND_TURBINE]: {
    type: BuildingType.ENERGY_WIND_TURBINE,
    label: 'Wind Turbine',
    cost: BUILD_COST[BuildingType.ENERGY_WIND_TURBINE],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_WIND_TURBINE], happiness: 2,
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
    cost: BUILD_COST[BuildingType.ENERGY_SOLAR_FARM],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_SOLAR_FARM], happiness: 1,
      powerGenerationMW: PLANT_OUTPUT_MW.solar,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 12, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_SOLAR_FARM] },
      ],
    },
    color: '#1565C0',
    height: 0.5,
  },
  // Only in eras that can do without electricity, where its light is a comfort and not a need.
  [BuildingType.ENERGY_STEAM_DYNAMO]: {
    type: BuildingType.ENERGY_STEAM_DYNAMO,
    label: 'Steam Dynamo',
    cost: BUILD_COST[BuildingType.ENERGY_STEAM_DYNAMO],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_STEAM_DYNAMO], happiness: -1,
      powerGenerationMW: PLANT_OUTPUT_MW.dynamo,
      maslowContributions: [
        { need: MaslowNeed.SAFETY, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_STEAM_DYNAMO] },
        { need: MaslowNeed.ESTEEM, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_STEAM_DYNAMO] },
      ],
    },
    color: '#7C5C3E',
    height: 2,
  },
  [BuildingType.ENERGY_DIESEL_GENERATOR]: {
    type: BuildingType.ENERGY_DIESEL_GENERATOR,
    label: 'Diesel Generator',
    cost: BUILD_COST[BuildingType.ENERGY_DIESEL_GENERATOR],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_DIESEL_GENERATOR], happiness: -2,
      powerGenerationMW: PLANT_OUTPUT_MW.diesel,
      maslowContributions: [
        { need: MaslowNeed.PHYSIOLOGICAL, value: 10, capacityServed: RESIDENTS_SERVED[BuildingType.ENERGY_DIESEL_GENERATOR] },
      ],
    },
    color: '#8D6E63',
    height: 2,
  },
  [BuildingType.ENERGY_COAL_PLANT]: {
    type: BuildingType.ENERGY_COAL_PLANT,
    label: 'Coal Plant',
    cost: BUILD_COST[BuildingType.ENERGY_COAL_PLANT],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_COAL_PLANT], happiness: -10,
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
    cost: BUILD_COST[BuildingType.ENERGY_NUCLEAR_PLANT],
    size: { w: 4, d: 4 },
    effects: {
      maintenance: UPKEEP[BuildingType.ENERGY_NUCLEAR_PLANT], happiness: -5,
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
    cost: BUILD_COST[BuildingType.WATER_TOWER],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.WATER_TOWER],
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
    cost: BUILD_COST[BuildingType.WATER_PUMP_STATION],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.WATER_PUMP_STATION],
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
    cost: BUILD_COST[BuildingType.WATER_TREATMENT],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.WATER_TREATMENT],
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
    cost: BUILD_COST[BuildingType.SEWAGE_PUMP_STATION],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.SEWAGE_PUMP_STATION], happiness: -4,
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
    cost: BUILD_COST[BuildingType.WATER_SEWAGE_PLANT],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.WATER_SEWAGE_PLANT], happiness: -8,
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
    cost: BUILD_COST[BuildingType.POLICE_STATION],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.POLICE_STATION], happiness: 5,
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
    cost: BUILD_COST[BuildingType.POLICE_HQ],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.POLICE_HQ], happiness: 10,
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
    cost: BUILD_COST[BuildingType.POLICE_JAIL],
    size: { w: 2, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.POLICE_JAIL], happiness: -3,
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
    cost: BUILD_COST[BuildingType.POLICE_ACADEMY],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.POLICE_ACADEMY], happiness: 3,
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
    cost: BUILD_COST[BuildingType.FIRE_STATION],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.FIRE_STATION], happiness: 5,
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
    cost: BUILD_COST[BuildingType.FIRE_HQ],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.FIRE_HQ], happiness: 8,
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
    cost: BUILD_COST[BuildingType.FIRE_HELICOPTER],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.FIRE_HELICOPTER], happiness: 4,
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
    cost: BUILD_COST[BuildingType.FIRE_TRAINING],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.FIRE_TRAINING], happiness: 2,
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
    cost: BUILD_COST[BuildingType.HEALTH_CLINIC],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.HEALTH_CLINIC], happiness: 6,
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
    cost: BUILD_COST[BuildingType.HEALTH_HOSPITAL],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.HEALTH_HOSPITAL], happiness: 15,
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
    cost: BUILD_COST[BuildingType.HEALTH_RESEARCH_CENTER],
    size: { w: 4, d: 4 },
    effects: {
      maintenance: UPKEEP[BuildingType.HEALTH_RESEARCH_CENTER], happiness: 20,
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
    cost: BUILD_COST[BuildingType.HEALTH_CEMETERY],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.HEALTH_CEMETERY], happiness: -2,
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
    cost: BUILD_COST[BuildingType.EDU_ELEMENTARY],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.EDU_ELEMENTARY], happiness: 8,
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
    cost: BUILD_COST[BuildingType.EDU_HIGH_SCHOOL],
    size: { w: 3, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.EDU_HIGH_SCHOOL], happiness: 10,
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
    cost: BUILD_COST[BuildingType.EDU_UNIVERSITY],
    size: { w: 4, d: 4 },
    effects: {
      maintenance: UPKEEP[BuildingType.EDU_UNIVERSITY], happiness: 20,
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
    cost: BUILD_COST[BuildingType.EDU_LIBRARY],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.EDU_LIBRARY], happiness: 6,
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
    cost: BUILD_COST[BuildingType.GOV_CITY_HALL],
    size: { w: 3, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.GOV_CITY_HALL], happiness: 15,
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
    cost: BUILD_COST[BuildingType.GOV_COURTHOUSE],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.GOV_COURTHOUSE], happiness: 8,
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
    cost: BUILD_COST[BuildingType.GOV_PARLIAMENT],
    size: { w: 4, d: 4 },
    effects: {
      maintenance: UPKEEP[BuildingType.GOV_PARLIAMENT], happiness: 25,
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
    cost: BUILD_COST[BuildingType.GOV_MONUMENT],
    size: { w: 1, d: 1 },
    effects: {
      maintenance: UPKEEP[BuildingType.GOV_MONUMENT], happiness: 12,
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
    cost: BUILD_COST[BuildingType.TOUR_LANDMARK],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.TOUR_LANDMARK], happiness: 20,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_LANDMARK] },
      ],
    },
    color: '#FF8A65',
    height: 6,
  },
  [BuildingType.TOUR_REICHSTAG]: {
    type: BuildingType.TOUR_REICHSTAG,
    label: 'Reichstag',
    cost: BUILD_COST[BuildingType.TOUR_REICHSTAG],
    size: { w: 5, d: 4 },
    effects: {
      maintenance: UPKEEP[BuildingType.TOUR_REICHSTAG], happiness: 28,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 24, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_REICHSTAG] },
      ],
    },
    color: '#C9B79C',
    height: 6,
  },
  [BuildingType.TOUR_MUSEUM]: {
    type: BuildingType.TOUR_MUSEUM,
    label: 'Museum',
    cost: BUILD_COST[BuildingType.TOUR_MUSEUM],
    size: { w: 3, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.TOUR_MUSEUM], happiness: 18,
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
    cost: BUILD_COST[BuildingType.TOUR_STADIUM],
    size: { w: 12, d: 10 },
    effects: {
      maintenance: UPKEEP[BuildingType.TOUR_STADIUM], happiness: 30,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 25, capacityServed: RESIDENTS_SERVED[BuildingType.TOUR_STADIUM] },
      ],
    },
    color: '#4DB6AC',
    height: 16,
  },
  [BuildingType.TOUR_AMUSEMENT]: {
    type: BuildingType.TOUR_AMUSEMENT,
    label: 'Amusement Park',
    cost: BUILD_COST[BuildingType.TOUR_AMUSEMENT],
    size: { w: 4, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.TOUR_AMUSEMENT], happiness: 35,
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
    cost: BUILD_COST[BuildingType.TRANS_BUS_DEPOT],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.TRANS_BUS_DEPOT], happiness: 5,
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
    cost: BUILD_COST[BuildingType.TRANS_TAXI_STATION],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.TRANS_TAXI_STATION], happiness: 4,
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
    cost: BUILD_COST[BuildingType.TRANS_TRAIN_STATION],
    size: { w: 3, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.TRANS_TRAIN_STATION], happiness: 12,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 15, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_TRAIN_STATION] },
      ],
    },
    color: '#78909C',
    height: 4,
  },
  [BuildingType.TRANS_SMALL_AIRPORT]: {
    type: BuildingType.TRANS_SMALL_AIRPORT,
    label: 'Small Airport',
    cost: BUILD_COST[BuildingType.TRANS_SMALL_AIRPORT],
    size: { w: 5, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.TRANS_SMALL_AIRPORT], happiness: 10,
      maslowContributions: [
        { need: MaslowNeed.LOVE_BELONGING, value: 14, capacityServed: RESIDENTS_SERVED[BuildingType.TRANS_SMALL_AIRPORT] },
      ],
    },
    color: '#90A4AE',
    height: 2,
  },
  [BuildingType.TRANS_AIRPORT]: {
    type: BuildingType.TRANS_AIRPORT,
    label: 'Airport',
    cost: BUILD_COST[BuildingType.TRANS_AIRPORT],
    size: { w: 10, d: 7 },
    effects: {
      maintenance: UPKEEP[BuildingType.TRANS_AIRPORT], happiness: 15,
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
    cost: BUILD_COST[BuildingType.TRANS_HARBOR],
    size: { w: 4, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.TRANS_HARBOR], happiness: 10,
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
    cost: BUILD_COST[BuildingType.ART_GALLERY],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.ART_GALLERY], happiness: 12,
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
    cost: BUILD_COST[BuildingType.ART_THEATER],
    size: { w: 3, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.ART_THEATER], happiness: 16,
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
    cost: BUILD_COST[BuildingType.ART_CONCERT_HALL],
    size: { w: 4, d: 3 },
    effects: {
      maintenance: UPKEEP[BuildingType.ART_CONCERT_HALL], happiness: 25,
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
    cost: BUILD_COST[BuildingType.ART_SCULPTURE_PARK],
    size: { w: 2, d: 2 },
    effects: {
      maintenance: UPKEEP[BuildingType.ART_SCULPTURE_PARK], happiness: 8,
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
    cost: BUILD_COST[BuildingType.WATERFRONT_DOCK],
    size: { w: 2, d: 2 },
    effects: {
      jobs: 8,
      maintenance: UPKEEP[BuildingType.WATERFRONT_DOCK],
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
    cost: BUILD_COST[BuildingType.WATERFRONT_MARINA],
    size: { w: 3, d: 2 },
    effects: {
      jobs: 10,
      maintenance: UPKEEP[BuildingType.WATERFRONT_MARINA],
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
    cost: BUILD_COST[BuildingType.WATERFRONT_FERRY],
    size: { w: 3, d: 2 },
    effects: {
      jobs: 15,
      maintenance: UPKEEP[BuildingType.WATERFRONT_FERRY],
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
    cost: BUILD_COST[BuildingType.WATERFRONT_PORT],
    size: { w: 4, d: 3 },
    effects: {
      jobs: 35,
      maintenance: UPKEEP[BuildingType.WATERFRONT_PORT],
      happiness: 6,
      maslowContributions: [
        { need: MaslowNeed.ESTEEM, value: 18, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_PORT] },
        { need: MaslowNeed.PHYSIOLOGICAL, value: 14, capacityServed: RESIDENTS_SERVED[BuildingType.WATERFRONT_PORT] },
      ],
    },
    color: '#006064',
    height: 4,
  },

  // === MILITARY & WARFARE ===
  [BuildingType.MIL_MINE]: {
    type: BuildingType.MIL_MINE,
    label: 'Iron & Stone Mine',
    cost: BUILD_COST[BuildingType.MIL_MINE],
    size: { w: 2, d: 2 },
    effects: {
      jobs: 14,
      maintenance: UPKEEP[BuildingType.MIL_MINE],
      happiness: -2,
    },
    color: '#6d655b',
    height: 2,
  },
  [BuildingType.MIL_GRANARY]: {
    type: BuildingType.MIL_GRANARY,
    label: 'Granary & Storehouse',
    cost: BUILD_COST[BuildingType.MIL_GRANARY],
    size: { w: 2, d: 2 },
    effects: {
      jobs: 8,
      maintenance: UPKEEP[BuildingType.MIL_GRANARY],
      happiness: 3,
    },
    color: '#b89456',
    height: 2.4,
  },
  [BuildingType.MIL_BARRACKS]: {
    type: BuildingType.MIL_BARRACKS,
    label: 'Barracks',
    cost: BUILD_COST[BuildingType.MIL_BARRACKS],
    size: { w: 3, d: 2 },
    effects: {
      jobs: 12,
      maintenance: UPKEEP[BuildingType.MIL_BARRACKS],
      happiness: 2,
    },
    color: '#7c5240',
    height: 2.8,
  },
  [BuildingType.MIL_ARCHERY_RANGE]: {
    type: BuildingType.MIL_ARCHERY_RANGE,
    label: 'Archery Range',
    cost: BUILD_COST[BuildingType.MIL_ARCHERY_RANGE],
    size: { w: 3, d: 2 },
    effects: {
      jobs: 10,
      maintenance: UPKEEP[BuildingType.MIL_ARCHERY_RANGE],
      happiness: 2,
    },
    color: '#6b7d4c',
    height: 2.0,
  },
  [BuildingType.MIL_STABLES]: {
    type: BuildingType.MIL_STABLES,
    label: 'Stables',
    cost: BUILD_COST[BuildingType.MIL_STABLES],
    size: { w: 3, d: 2 },
    effects: {
      jobs: 12,
      maintenance: UPKEEP[BuildingType.MIL_STABLES],
      happiness: 3,
    },
    color: '#8f653c',
    height: 2.2,
  },
  [BuildingType.MIL_BLACKSMITH]: {
    type: BuildingType.MIL_BLACKSMITH,
    label: 'Blacksmith',
    cost: BUILD_COST[BuildingType.MIL_BLACKSMITH],
    size: { w: 2, d: 2 },
    effects: {
      jobs: 10,
      maintenance: UPKEEP[BuildingType.MIL_BLACKSMITH],
      happiness: 1,
    },
    color: '#574c46',
    height: 2.4,
  },
  [BuildingType.MIL_WATCHTOWER]: {
    type: BuildingType.MIL_WATCHTOWER,
    label: 'Watchtower',
    cost: BUILD_COST[BuildingType.MIL_WATCHTOWER],
    size: { w: 1, d: 1 },
    effects: {
      jobs: 4,
      maintenance: UPKEEP[BuildingType.MIL_WATCHTOWER],
      happiness: 2,
    },
    color: '#9b9180',
    height: 3.8,
  },
};

export interface ZoneLevelDef {
  populationCapacity: number;
  jobs: number;
  happiness: number;
  height: number;
  color: string;
  ticksRequired: number;
  maxBuildings: number;
}

const FARM_LEVEL: ZoneLevelDef = {
  populationCapacity: 0, jobs: 0, happiness: 0, height: 0.4, color: '#b69243', ticksRequired: 2, maxBuildings: 1,
};

export const ZONE_LEVELS: Record<ZoneType, Record<ZoneDensity, ZoneLevelDef[]>> = {
  [BuildingType.ZONE_RESIDENTIAL]: {
    [ZoneDensity.LOW]: [
      { populationCapacity: 4, jobs: 0, happiness: 1, height: 1.5, color: '#4CAF50', ticksRequired: 5, maxBuildings: 4 },
      { populationCapacity: 8, jobs: 0, happiness: 2, height: 2, color: '#388E3C', ticksRequired: 10, maxBuildings: 4 },
      { populationCapacity: 12, jobs: 0, happiness: 3, height: 2.5, color: '#2E7D32', ticksRequired: 20, maxBuildings: 4 },
    ],
    [ZoneDensity.MEDIUM]: [
      { populationCapacity: 10, jobs: 0, happiness: 0, height: 3, color: '#4CAF50', ticksRequired: 5, maxBuildings: 3 },
      { populationCapacity: 25, jobs: 0, happiness: 1, height: 5, color: '#388E3C', ticksRequired: 15, maxBuildings: 3 },
      { populationCapacity: 45, jobs: 0, happiness: 2, height: 7, color: '#2E7D32', ticksRequired: 30, maxBuildings: 3 },
    ],
    [ZoneDensity.HIGH]: [
      { populationCapacity: 20, jobs: 0, happiness: -1, height: 5, color: '#4CAF50', ticksRequired: 8, maxBuildings: 2 },
      { populationCapacity: 50, jobs: 0, happiness: -1, height: 10, color: '#388E3C', ticksRequired: 20, maxBuildings: 2 },
      { populationCapacity: 100, jobs: 0, happiness: -2, height: 15, color: '#2E7D32', ticksRequired: 40, maxBuildings: 2 },
    ],
  },
  [BuildingType.ZONE_COMMERCIAL]: {
    [ZoneDensity.LOW]: [
      { populationCapacity: 0, jobs: 2, happiness: 1, height: 2, color: '#2196F3', ticksRequired: 5, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 5, happiness: 2, height: 3, color: '#1976D2', ticksRequired: 10, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 8, happiness: 3, height: 3.5, color: '#1565C0', ticksRequired: 20, maxBuildings: 4 },
    ],
    [ZoneDensity.MEDIUM]: [
      { populationCapacity: 0, jobs: 5, happiness: 2, height: 3, color: '#2196F3', ticksRequired: 5, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 12, happiness: 3, height: 5, color: '#1976D2', ticksRequired: 15, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 20, happiness: 5, height: 8, color: '#1565C0', ticksRequired: 30, maxBuildings: 3 },
    ],
    [ZoneDensity.HIGH]: [
      { populationCapacity: 0, jobs: 10, happiness: 3, height: 6, color: '#2196F3', ticksRequired: 8, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 25, happiness: 4, height: 12, color: '#1976D2', ticksRequired: 20, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 45, happiness: 6, height: 18, color: '#1565C0', ticksRequired: 40, maxBuildings: 2 },
    ],
  },
  [BuildingType.ZONE_AGRICULTURE]: {
    [ZoneDensity.LOW]: [FARM_LEVEL, FARM_LEVEL, FARM_LEVEL],
    [ZoneDensity.MEDIUM]: [FARM_LEVEL, FARM_LEVEL, FARM_LEVEL],
    [ZoneDensity.HIGH]: [FARM_LEVEL, FARM_LEVEL, FARM_LEVEL],
  },
  [BuildingType.ZONE_INDUSTRIAL]: {
    [ZoneDensity.LOW]: [
      { populationCapacity: 0, jobs: 5, happiness: -1, height: 2, color: '#FF9800', ticksRequired: 5, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 10, happiness: -2, height: 3, color: '#F57C00', ticksRequired: 10, maxBuildings: 4 },
      { populationCapacity: 0, jobs: 16, happiness: -3, height: 3.5, color: '#E65100', ticksRequired: 20, maxBuildings: 4 },
    ],
    [ZoneDensity.MEDIUM]: [
      { populationCapacity: 0, jobs: 10, happiness: -2, height: 3, color: '#FF9800', ticksRequired: 5, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 22, happiness: -4, height: 5, color: '#F57C00', ticksRequired: 15, maxBuildings: 3 },
      { populationCapacity: 0, jobs: 35, happiness: -6, height: 7, color: '#E65100', ticksRequired: 30, maxBuildings: 3 },
    ],
    [ZoneDensity.HIGH]: [
      { populationCapacity: 0, jobs: 18, happiness: -3, height: 5, color: '#FF9800', ticksRequired: 8, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 40, happiness: -5, height: 8, color: '#F57C00', ticksRequired: 20, maxBuildings: 2 },
      { populationCapacity: 0, jobs: 65, happiness: -8, height: 12, color: '#E65100', ticksRequired: 40, maxBuildings: 2 },
    ],
  },
};

export const ZONE_DENSITY_COSTS: Record<ZoneDensity, number> = {
  [ZoneDensity.LOW]: LOT_COST.low,
  [ZoneDensity.MEDIUM]: LOT_COST.medium,
  [ZoneDensity.HIGH]: LOT_COST.high,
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
  [BuildingType.ZONE_AGRICULTURE]: {
    [ZoneDensity.LOW]: '#b69243',
    [ZoneDensity.MEDIUM]: '#b69243',
    [ZoneDensity.HIGH]: '#b69243',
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
export const ROAD_GRADING_COST = GRADING_COST;

/** Extra bridge construction cost per water cell spanned by a road or rail track. */
export const BRIDGE_COST_PER_CELL = BRIDGE_COST;

/** Extra cells graded on each side of a road so fronting zones/buildings can be placed. */
export const ROAD_GRADING_MARGIN = 1;

/** Backward-compatible helper: gets zone level def, defaulting density to MEDIUM. */
export function getZoneLevelDef(type: ZoneType, density: ZoneDensity | undefined, level: number): ZoneLevelDef {
  const d = density ?? ZoneDensity.MEDIUM;
  return ZONE_LEVELS[type][d][level - 1];
}

/** A polygon lot is measured in actual land area; a legacy one-cell zone keeps its old capacity. */
export function getBuildingZoneLevelDef(building: Pick<PlacedBuilding, 'type' | 'density' | 'developmentLevel' | 'parcel'>, level = building.developmentLevel ?? 0): ZoneLevelDef {
  const def = getZoneLevelDef(building.type as ZoneType, building.density, level);
  if (!def || !building.parcel) return def;
  return { ...def, populationCapacity: Math.floor(def.populationCapacity * building.parcel.area), jobs: Math.floor(def.jobs * building.parcel.area) };
}
