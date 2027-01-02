import type { Position, UtilityLayer } from './grid.js';
import type { MaslowNeed } from './person.js';
import { PUMP_LEVEL_COST, VEHICLE_COST } from '../constants/money.js';

export enum BuildingType {
  // Zones (player places these; buildings grow inside them)
  ZONE_RESIDENTIAL = 'zone_residential',
  ZONE_COMMERCIAL = 'zone_commercial',
  ZONE_INDUSTRIAL = 'zone_industrial',
  ZONE_AGRICULTURE = 'zone_agriculture',

  // Roads (4 tiers)
  ROAD_DIRT = 'road_dirt',
  ROAD_STREET = 'road_street',
  ROAD_AVENUE = 'road_avenue',
  ROAD_HIGHWAY = 'road_highway',
  ROAD_ROUNDABOUT = 'road_roundabout',
  ROAD_ROUNDABOUT_DIRT = 'road_roundabout_dirt',
  ROAD_ROUNDABOUT_AVENUE = 'road_roundabout_avenue',
  ROAD_ROUNDABOUT_HIGHWAY = 'road_roundabout_highway',

  // Railroads & Rail Infrastructure
  RAIL_TRACK = 'rail_track',
  RAIL_ELECTRIFIED = 'rail_electrified',
  RAIL_CROSSING = 'rail_crossing',
  RAIL_DEPOT = 'rail_depot',
  RAIL_FREIGHT_YARD = 'rail_freight_yard',

  // Fortification
  /** One cell of town wall, in eras with `rules.cityWalls`. Roads through it pass under a gate. */
  CITY_WALL = 'city_wall',

  // Standalone
  PARK = 'park',
  PARKING = 'parking',
  /** Workshop where explore-mode drivers get crash damage repaired. */
  AUTO_GARAGE = 'auto_garage',
  /** Forecourt where explore-mode drivers refuel. */
  GAS_STATION = 'gas_station',
  /** Kicker ramp for explore-mode drivers to jump from; it rises away from the road beside it. */
  STUNT_RAMP = 'stunt_ramp',
  /** Stunt-track pieces: each snaps onto the open end of the track before it and carries on at its height. */
  STUNT_STRAIGHT = 'stunt_straight',
  STUNT_CLIMB = 'stunt_climb',
  STUNT_LANDING = 'stunt_landing',
  STUNT_TURN_LEFT = 'stunt_turn_left',
  STUNT_TURN_RIGHT = 'stunt_turn_right',
  STUNT_LOOP = 'stunt_loop',
  STUNT_CORKSCREW = 'stunt_corkscrew',
  STUNT_WALL_RIDE = 'stunt_wall_ride',

  // --- Utility Network Conduits & Substations ---
  UTILITY_POWER_LINE = 'utility_power_line',
  UTILITY_WATER_PIPE = 'utility_water_pipe',
  /** Low ground-level stone distribution/irrigation channel branching off a Roman Main Aqueduct. */
  UTILITY_WATER_CANAL = 'utility_water_canal',
  UTILITY_SEWAGE_PIPE = 'utility_sewage_pipe',

  // --- Infrastructure ---
  // Energy
  ENERGY_SUBSTATION = 'energy_substation',
  ENERGY_WIND_TURBINE = 'energy_wind_turbine',
  ENERGY_SOLAR_FARM = 'energy_solar_farm',
  ENERGY_STEAM_DYNAMO = 'energy_steam_dynamo',
  ENERGY_DIESEL_GENERATOR = 'energy_diesel_generator',
  ENERGY_COAL_PLANT = 'energy_coal_plant',
  ENERGY_NUCLEAR_PLANT = 'energy_nuclear_plant',

  // Water & Sewage
  WATER_TOWER = 'water_tower',
  WATER_PUMP_STATION = 'water_pump_station',
  WATER_TREATMENT = 'water_treatment',
  SEWAGE_PUMP_STATION = 'sewage_pump_station',
  WATER_SEWAGE_PLANT = 'water_sewage_plant',

  // Police
  POLICE_STATION = 'police_station',
  POLICE_HQ = 'police_hq',
  POLICE_JAIL = 'police_jail',
  POLICE_ACADEMY = 'police_academy',

  // Fire Department
  FIRE_STATION = 'fire_station',
  FIRE_HQ = 'fire_hq',
  FIRE_HELICOPTER = 'fire_helicopter',
  FIRE_TRAINING = 'fire_training',

  // Education
  EDU_ELEMENTARY = 'edu_elementary',
  EDU_HIGH_SCHOOL = 'edu_high_school',
  EDU_UNIVERSITY = 'edu_university',
  EDU_LIBRARY = 'edu_library',

  // Government
  GOV_CITY_HALL = 'gov_city_hall',
  GOV_COURTHOUSE = 'gov_courthouse',
  GOV_PARLIAMENT = 'gov_parliament',
  GOV_MONUMENT = 'gov_monument',

  // Tourism
  TOUR_LANDMARK = 'tour_landmark',
  TOUR_MUSEUM = 'tour_museum',
  TOUR_STADIUM = 'tour_stadium',
  TOUR_AMUSEMENT = 'tour_amusement',
  TOUR_REICHSTAG = 'tour_reichstag',

  // Transport
  TRANS_BUS_DEPOT = 'trans_bus_depot',
  /** Cab rank and dispatch office: its taxis are the only yellow cabs in traffic. */
  TRANS_TAXI_STATION = 'trans_taxi_station',
  TRANS_TRAIN_STATION = 'trans_train_station',
  TRANS_SMALL_AIRPORT = 'trans_small_airport',
  TRANS_AIRPORT = 'trans_airport',
  TRANS_HARBOR = 'trans_harbor',

  // Health
  HEALTH_CLINIC = 'health_clinic',
  HEALTH_HOSPITAL = 'health_hospital',
  HEALTH_RESEARCH_CENTER = 'health_research_center',
  HEALTH_CEMETERY = 'health_cemetery',

  // Art & Culture
  ART_GALLERY = 'art_gallery',
  ART_THEATER = 'art_theater',
  ART_CONCERT_HALL = 'art_concert_hall',
  ART_SCULPTURE_PARK = 'art_sculpture_park',

  // Waterfront
  WATERFRONT_DOCK = 'waterfront_dock',
  WATERFRONT_MARINA = 'waterfront_marina',
  WATERFRONT_FERRY = 'waterfront_ferry',
  WATERFRONT_PORT = 'waterfront_port',

  // Military & Warfare (era-gated via rules.warfare.enabled)
  MIL_MINE = 'mil_mine',
  MIL_GRANARY = 'mil_granary',
  MIL_BARRACKS = 'mil_barracks',
  MIL_ARCHERY_RANGE = 'mil_archery_range',
  MIL_STABLES = 'mil_stables',
  MIL_BLACKSMITH = 'mil_blacksmith',
  MIL_WATCHTOWER = 'mil_watchtower',
}

export const ZONE_TYPES = [
  BuildingType.ZONE_RESIDENTIAL,
  BuildingType.ZONE_COMMERCIAL,
  BuildingType.ZONE_INDUSTRIAL,
  BuildingType.ZONE_AGRICULTURE,
] as const;

/** Selectable road tools; roundabout variants are chosen automatically on placement. */
export const ROAD_TYPES = [
  BuildingType.ROAD_DIRT,
  BuildingType.ROAD_STREET,
  BuildingType.ROAD_AVENUE,
  BuildingType.ROAD_HIGHWAY,
  BuildingType.ROAD_ROUNDABOUT,
] as const;

export const RAIL_TRACK_TYPES = [
  BuildingType.RAIL_TRACK,
  BuildingType.RAIL_ELECTRIFIED,
  BuildingType.RAIL_CROSSING,
] as const;

export const RAIL_STATION_TYPES = [
  BuildingType.TRANS_TRAIN_STATION,
  BuildingType.RAIL_DEPOT,
  BuildingType.RAIL_FREIGHT_YARD,
] as const;

export const RAIL_CATALOG_TYPES = [
  BuildingType.RAIL_TRACK,
  BuildingType.RAIL_ELECTRIFIED,
  BuildingType.RAIL_CROSSING,
  BuildingType.TRANS_TRAIN_STATION,
  BuildingType.RAIL_DEPOT,
  BuildingType.RAIL_FREIGHT_YARD,
] as const;

export const UTILITY_CONDUIT_TYPES = [
  BuildingType.UTILITY_POWER_LINE,
  BuildingType.UTILITY_WATER_PIPE,
  BuildingType.UTILITY_WATER_CANAL,
  BuildingType.UTILITY_SEWAGE_PIPE,
] as const;

// Infrastructure category arrays
export const INFRA_ENERGY_TYPES = [
  BuildingType.UTILITY_POWER_LINE, BuildingType.ENERGY_SUBSTATION,
  BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_SOLAR_FARM,
  BuildingType.ENERGY_STEAM_DYNAMO, BuildingType.ENERGY_DIESEL_GENERATOR, BuildingType.ENERGY_COAL_PLANT, BuildingType.ENERGY_NUCLEAR_PLANT,
] as const;

export const INFRA_WATER_TYPES = [
  BuildingType.UTILITY_WATER_PIPE,
  BuildingType.UTILITY_WATER_CANAL,
  BuildingType.WATER_TOWER, BuildingType.WATER_PUMP_STATION,
  BuildingType.WATER_TREATMENT,
] as const;

export const INFRA_SEWAGE_TYPES = [
  BuildingType.UTILITY_SEWAGE_PIPE,
  BuildingType.SEWAGE_PUMP_STATION, BuildingType.WATER_SEWAGE_PLANT,
] as const;

export const INFRA_POLICE_TYPES = [
  BuildingType.POLICE_STATION, BuildingType.POLICE_HQ,
  BuildingType.POLICE_JAIL, BuildingType.POLICE_ACADEMY,
] as const;

export const INFRA_FIRE_TYPES = [
  BuildingType.FIRE_STATION, BuildingType.FIRE_HQ,
  BuildingType.FIRE_HELICOPTER, BuildingType.FIRE_TRAINING,
] as const;

export const INFRA_HEALTH_TYPES = [
  BuildingType.HEALTH_CLINIC, BuildingType.HEALTH_HOSPITAL,
  BuildingType.HEALTH_RESEARCH_CENTER, BuildingType.HEALTH_CEMETERY,
] as const;

export const INFRA_EDU_TYPES = [
  BuildingType.EDU_ELEMENTARY, BuildingType.EDU_HIGH_SCHOOL,
  BuildingType.EDU_UNIVERSITY, BuildingType.EDU_LIBRARY,
] as const;

export const INFRA_GOV_TYPES = [
  BuildingType.GOV_CITY_HALL, BuildingType.GOV_COURTHOUSE,
  BuildingType.GOV_PARLIAMENT, BuildingType.GOV_MONUMENT,
] as const;

export const INFRA_TOUR_TYPES = [
  BuildingType.TOUR_LANDMARK, BuildingType.TOUR_MUSEUM,
  BuildingType.TOUR_STADIUM, BuildingType.TOUR_AMUSEMENT, BuildingType.TOUR_REICHSTAG,
] as const;

export const INFRA_TRANS_TYPES = [
  BuildingType.TRANS_BUS_DEPOT, BuildingType.TRANS_TAXI_STATION, BuildingType.TRANS_TRAIN_STATION,
  BuildingType.TRANS_SMALL_AIRPORT, BuildingType.TRANS_AIRPORT, BuildingType.TRANS_HARBOR,
] as const;

export const INFRA_ART_TYPES = [
  BuildingType.ART_GALLERY, BuildingType.ART_THEATER,
  BuildingType.ART_CONCERT_HALL, BuildingType.ART_SCULPTURE_PARK,
] as const;

export const INFRA_WATERFRONT_TYPES = [
  BuildingType.WATERFRONT_DOCK, BuildingType.WATERFRONT_MARINA,
  BuildingType.WATERFRONT_FERRY, BuildingType.WATERFRONT_PORT,
] as const;

export const INFRA_MILITARY_TYPES = [
  BuildingType.MIL_MINE,
  BuildingType.MIL_GRANARY,
  BuildingType.MIL_BARRACKS,
  BuildingType.MIL_ARCHERY_RANGE,
  BuildingType.MIL_STABLES,
  BuildingType.MIL_BLACKSMITH,
  BuildingType.MIL_WATCHTOWER,
] as const;

export interface InfraCategory {
  id: string;
  label: string;
  icon: string;
  types: readonly BuildingType[];
}

export const INFRA_CATEGORIES: InfraCategory[] = [
  { id: 'energy', label: 'Energy', icon: '\u26A1', types: INFRA_ENERGY_TYPES },
  { id: 'water', label: 'Water', icon: '\uD83D\uDCA7', types: INFRA_WATER_TYPES },
  { id: 'sewage', label: 'Sewage', icon: '\uD83D\uDEB0', types: INFRA_SEWAGE_TYPES },
  { id: 'police', label: 'Police', icon: '\uD83D\uDEA8', types: INFRA_POLICE_TYPES },
  { id: 'fire', label: 'Fire Dept', icon: '\uD83D\uDE92', types: INFRA_FIRE_TYPES },
  { id: 'health', label: 'Health', icon: '\uD83C\uDFE5', types: INFRA_HEALTH_TYPES },
  { id: 'education', label: 'Education', icon: '\uD83C\uDF93', types: INFRA_EDU_TYPES },
  { id: 'government', label: 'Government', icon: '\uD83C\uDFDB', types: INFRA_GOV_TYPES },
  { id: 'tourism', label: 'Tourism', icon: '\uD83C\uDFA1', types: INFRA_TOUR_TYPES },
  { id: 'transport', label: 'Transport', icon: '\uD83D\uDE8C', types: INFRA_TRANS_TYPES },
  { id: 'waterfront', label: 'Waterfront', icon: '\u2693', types: INFRA_WATERFRONT_TYPES },
  { id: 'art_culture', label: 'Art & Culture', icon: '\uD83C\uDFA8', types: INFRA_ART_TYPES },
  { id: 'military', label: 'Military', icon: '\u2694\uFE0F', types: INFRA_MILITARY_TYPES },
];

export type ZoneType = (typeof ZONE_TYPES)[number];
export type WaterfrontType = (typeof INFRA_WATERFRONT_TYPES)[number];
export type UtilityConduitType = (typeof UTILITY_CONDUIT_TYPES)[number];

export enum ZoneDensity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
}
export const ROUNDABOUT_TYPES = [
  BuildingType.ROAD_ROUNDABOUT, BuildingType.ROAD_ROUNDABOUT_DIRT,
  BuildingType.ROAD_ROUNDABOUT_AVENUE, BuildingType.ROAD_ROUNDABOUT_HIGHWAY,
] as const;
export type RoundaboutType = (typeof ROUNDABOUT_TYPES)[number];
export function isRoundabout(type: BuildingType): type is RoundaboutType {
  return (ROUNDABOUT_TYPES as readonly BuildingType[]).includes(type);
}
export type RoadType = (typeof ROAD_TYPES)[number] | RoundaboutType;
export type RailTrackType = (typeof RAIL_TRACK_TYPES)[number];
export type RailStationType = (typeof RAIL_STATION_TYPES)[number];

export type RoadOrientation = 'EW' | 'NS';

/** A compass direction on the grid: N is -z, S is +z, E is +x, W is -x. */
export type Heading = 'N' | 'E' | 'S' | 'W';
export const HEADINGS: readonly Heading[] = ['N', 'E', 'S', 'W'];
export function isHeading(value: unknown): value is Heading {
  return (HEADINGS as readonly unknown[]).includes(value);
}

export function isZone(type: BuildingType): type is ZoneType {
  return (ZONE_TYPES as readonly BuildingType[]).includes(type);
}

export function isRoad(type: BuildingType): type is RoadType {
  return (ROAD_TYPES as readonly BuildingType[]).includes(type) || isRoundabout(type);
}

export function isRailTrack(type: BuildingType): type is RailTrackType {
  return (RAIL_TRACK_TYPES as readonly BuildingType[]).includes(type);
}

export function isRailStation(type: BuildingType): type is RailStationType {
  return (RAIL_STATION_TYPES as readonly BuildingType[]).includes(type);
}

export function isRailBuilding(type: BuildingType): boolean {
  return isRailTrack(type) || isRailStation(type);
}

/** Open green space, which roads and rail tracks may be built straight over. */
export function isPark(type: BuildingType): boolean {
  return type === BuildingType.PARK || type === BuildingType.ART_SCULPTURE_PARK;
}

/** Whether road vehicles can drive across this tile (roads + rail level crossings). */
export function isRoadDrivable(type: BuildingType): boolean {
  return isRoad(type) || type === BuildingType.RAIL_CROSSING;
}

/** Linear roads that can intersect railroad tracks at a level crossing. */
export function canCrossRail(type: BuildingType): boolean {
  return type === BuildingType.ROAD_DIRT
    || type === BuildingType.ROAD_STREET
    || type === BuildingType.ROAD_AVENUE
    || type === BuildingType.ROAD_HIGHWAY;
}

/** Linear roads from smallest to biggest: each may be built over the ones before it. */
export const ROAD_UPGRADE_ORDER = [
  BuildingType.ROAD_DIRT,
  BuildingType.ROAD_STREET,
  BuildingType.ROAD_AVENUE,
  BuildingType.ROAD_HIGHWAY,
] as const;

/** Whether a `type` road may be built over an `occupant` road, replacing it (e.g. a street over a dirt road). */
export function upgradesRoad(type: BuildingType, occupant: BuildingType): boolean {
  const order = ROAD_UPGRADE_ORDER as readonly BuildingType[];
  const from = order.indexOf(occupant);
  return from >= 0 && order.indexOf(type) > from;
}

export function isUtilityConduit(type: BuildingType): type is UtilityConduitType {
  return (UTILITY_CONDUIT_TYPES as readonly BuildingType[]).includes(type);
}

/** Town walls: drawn cell by cell like a road, with no use of their own for people or services. */
export function isCityWall(type: BuildingType): boolean {
  return type === BuildingType.CITY_WALL;
}

/** Military & warfare buildings, available in eras with `rules.warfare.enabled`. */
export function isMilitaryBuilding(type: BuildingType): boolean {
  return (INFRA_MILITARY_TYPES as readonly BuildingType[]).includes(type);
}

/** Whether a conduit carries water (main water pipe / aqueduct trunk, or ground-level side canal). */
export function isWaterConduit(type: BuildingType): boolean {
  return type === BuildingType.UTILITY_WATER_PIPE || type === BuildingType.UTILITY_WATER_CANAL;
}

export const MAX_BUILDING_UPGRADE_LEVEL = 3;
/** Highest player-selected elevation tier for roads and rail tracks (0 = ground-following). */
export const MAX_ROAD_ELEVATION = 3;
/** Height of one player-selected road/rail elevation tier, in world units (~4.3 m). */
export const ROAD_ELEVATION_STEP = 0.36;

/** Clamps a road/rail elevation tier to an integer in 0..MAX_ROAD_ELEVATION. */
export function normalizeRoadElevation(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_ROAD_ELEVATION, Math.round(value)));
}

/** Whether a building supports player-purchased facility upgrades (excludes zones, roads, rail tracks, city walls, and utility conduits). */
export function isUpgradableBuilding(type: BuildingType): boolean {
  return !isZone(type) && !isRoad(type) && !isRailTrack(type) && !isCityWall(type) && !isUtilityConduit(type);
}

export function getBuildingUtilityLayer(type: BuildingType): UtilityLayer {
  if ((INFRA_ENERGY_TYPES as readonly BuildingType[]).includes(type)) return 'power';
  if ((INFRA_WATER_TYPES as readonly BuildingType[]).includes(type)) return 'water';
  if ((INFRA_SEWAGE_TYPES as readonly BuildingType[]).includes(type)) return 'sewage';
  return 'surface';
}

export function isWaterfront(type: BuildingType): type is WaterfrontType {
  return (INFRA_WATERFRONT_TYPES as readonly BuildingType[]).includes(type);
}

export function isAirport(type: BuildingType): boolean {
  return type === BuildingType.TRANS_AIRPORT || type === BuildingType.TRANS_SMALL_AIRPORT;
}

export function canDockBoats(type: BuildingType): boolean {
  return isWaterfront(type) || type === BuildingType.TRANS_HARBOR;
}

export interface MaslowContribution {
  need: MaslowNeed;
  value: number;          // Quality of service (higher = better)
  capacityServed: number; // How many people this building can serve for this need
}

export interface BuildingEffects {
  populationCapacity?: number;
  jobs?: number;
  maintenance?: number;
  happiness?: number;
  powerGenerationMW?: number;
  powerDemandMW?: number;
  waterSupplyM3?: number;
  waterDemandM3?: number;
  sewageCapacityM3?: number;
  sewageOutputM3?: number;
  requiresWaterSource?: boolean;
  maslowContributions?: MaslowContribution[];
}

export interface BuildingDef {
  type: BuildingType;
  label: string;
  cost: number;
  size: { w: number; d: number };
  effects: BuildingEffects;
  color: string;
  height: number;
  speedMultiplier?: number;
}

export type ServiceFleetKind = 'police' | 'fire' | 'ambulance' | 'garbage' | 'bus' | 'taxi';

export interface ServiceFleetConfig {
  kind: ServiceFleetKind;
  defaultFleet: number;
  maxFleet: number;
  unitLabel: string;
  pluralLabel: string;
  /** Upkeep delta ($/tick) per vehicle added or removed relative to `defaultFleet`. */
  upkeepPerUnit: number;
}

export const SERVICE_BUILDING_FLEETS: Partial<Record<BuildingType, ServiceFleetConfig>> = {
  [BuildingType.POLICE_STATION]: {
    kind: 'police', defaultFleet: 1, maxFleet: 4,
    unitLabel: 'Police Cruiser', pluralLabel: 'Police Cruisers', upkeepPerUnit: VEHICLE_COST.cruiser,
  },
  [BuildingType.POLICE_HQ]: {
    kind: 'police', defaultFleet: 2, maxFleet: 6,
    unitLabel: 'Police Cruiser', pluralLabel: 'Police Cruisers', upkeepPerUnit: VEHICLE_COST.cruiser,
  },
  [BuildingType.FIRE_STATION]: {
    kind: 'fire', defaultFleet: 1, maxFleet: 4,
    unitLabel: 'Fire Engine', pluralLabel: 'Fire Engines', upkeepPerUnit: VEHICLE_COST.fireEngine,
  },
  [BuildingType.FIRE_HQ]: {
    kind: 'fire', defaultFleet: 2, maxFleet: 6,
    unitLabel: 'Fire Engine', pluralLabel: 'Fire Engines', upkeepPerUnit: VEHICLE_COST.fireEngine,
  },
  [BuildingType.HEALTH_CLINIC]: {
    kind: 'ambulance', defaultFleet: 1, maxFleet: 4,
    unitLabel: 'Ambulance', pluralLabel: 'Ambulances', upkeepPerUnit: VEHICLE_COST.ambulance,
  },
  [BuildingType.HEALTH_HOSPITAL]: {
    kind: 'ambulance', defaultFleet: 2, maxFleet: 6,
    unitLabel: 'Ambulance', pluralLabel: 'Ambulances', upkeepPerUnit: VEHICLE_COST.ambulance,
  },
  [BuildingType.WATER_SEWAGE_PLANT]: {
    kind: 'garbage', defaultFleet: 2, maxFleet: 6,
    unitLabel: 'Sanitation Truck', pluralLabel: 'Sanitation Trucks', upkeepPerUnit: VEHICLE_COST.garbageTruck,
  },
  [BuildingType.SEWAGE_PUMP_STATION]: {
    kind: 'garbage', defaultFleet: 1, maxFleet: 3,
    unitLabel: 'Sanitation Truck', pluralLabel: 'Sanitation Trucks', upkeepPerUnit: VEHICLE_COST.garbageTruck,
  },
  // A bus depot keeps no roaming fleet: its buses belong to the bus lines run
  // from it (see logic/busLines.ts). It stays here for its garage driveway.
  [BuildingType.TRANS_BUS_DEPOT]: {
    kind: 'bus', defaultFleet: 0, maxFleet: 0,
    unitLabel: 'Transit Bus', pluralLabel: 'Transit Buses', upkeepPerUnit: VEHICLE_COST.bus,
  },
  [BuildingType.TRANS_TAXI_STATION]: {
    kind: 'taxi', defaultFleet: 2, maxFleet: 6,
    unitLabel: 'Taxi', pluralLabel: 'Taxis', upkeepPerUnit: VEHICLE_COST.taxi,
  },
  [BuildingType.TRANS_TRAIN_STATION]: {
    kind: 'bus', defaultFleet: 1, maxFleet: 4,
    unitLabel: 'Shuttle Bus', pluralLabel: 'Shuttle Buses', upkeepPerUnit: VEHICLE_COST.bus,
  },
};

export function getEffectiveFleetSize(building: Pick<PlacedBuilding, 'type' | 'fleetSize'>): number {
  const cfg = SERVICE_BUILDING_FLEETS[building.type];
  if (!cfg) return 0;
  const raw = building.fleetSize ?? cfg.defaultFleet;
  return Math.max(0, Math.min(cfg.maxFleet, Math.round(raw)));
}

export interface UtilityPumpConfig {
  kind: 'water' | 'sewage';
  defaultLevel: number;
  maxLevel: number;
  /** Output / treatment capacity multiplier for each level (index = level - 1). */
  capacityMultipliers: readonly number[];
  /** Electricity draw (MW) multiplier for each level (index = level - 1). */
  powerMultipliers: readonly number[];
  /** Extra maintenance ($/tick) per level above defaultLevel. */
  upkeepPerLevel: number;
}

const STANDARD_PUMP_CAP_MULTS = [1, 1.75, 2.6, 3.6, 4.8] as const;
const STANDARD_PUMP_PWR_MULTS = [1, 1.8, 2.8, 4.0, 5.5] as const;

export const UTILITY_PUMP_LEVELS: Partial<Record<BuildingType, UtilityPumpConfig>> = {
  [BuildingType.WATER_TOWER]: {
    kind: 'water',
    defaultLevel: 1,
    maxLevel: 3,
    capacityMultipliers: [1, 1.6, 2.2],
    powerMultipliers: [1, 1.7, 2.6],
    upkeepPerLevel: PUMP_LEVEL_COST.tower,
  },
  [BuildingType.WATER_PUMP_STATION]: {
    kind: 'water',
    defaultLevel: 1,
    maxLevel: 5,
    capacityMultipliers: STANDARD_PUMP_CAP_MULTS,
    powerMultipliers: STANDARD_PUMP_PWR_MULTS,
    upkeepPerLevel: PUMP_LEVEL_COST.pumpStation,
  },
  [BuildingType.WATER_TREATMENT]: {
    kind: 'water',
    defaultLevel: 1,
    maxLevel: 5,
    capacityMultipliers: STANDARD_PUMP_CAP_MULTS,
    powerMultipliers: STANDARD_PUMP_PWR_MULTS,
    upkeepPerLevel: PUMP_LEVEL_COST.treatmentPlant,
  },
  [BuildingType.SEWAGE_PUMP_STATION]: {
    kind: 'sewage',
    defaultLevel: 1,
    maxLevel: 5,
    capacityMultipliers: STANDARD_PUMP_CAP_MULTS,
    powerMultipliers: STANDARD_PUMP_PWR_MULTS,
    upkeepPerLevel: PUMP_LEVEL_COST.sewageStation,
  },
  [BuildingType.WATER_SEWAGE_PLANT]: {
    kind: 'sewage',
    defaultLevel: 1,
    maxLevel: 5,
    capacityMultipliers: STANDARD_PUMP_CAP_MULTS,
    powerMultipliers: STANDARD_PUMP_PWR_MULTS,
    upkeepPerLevel: PUMP_LEVEL_COST.sewagePlant,
  },
};

export function getEffectivePumpLevel(building: Pick<PlacedBuilding, 'type' | 'pumpLevel'>): number {
  const cfg = UTILITY_PUMP_LEVELS[building.type];
  if (!cfg) return 1;
  const raw = building.pumpLevel ?? cfg.defaultLevel;
  return Math.max(1, Math.min(cfg.maxLevel, Math.round(raw)));
}

export function getPumpCapacityMultiplier(building: Pick<PlacedBuilding, 'type' | 'pumpLevel'>): number {
  const cfg = UTILITY_PUMP_LEVELS[building.type];
  if (!cfg) return 1;
  const lvl = getEffectivePumpLevel(building);
  return cfg.capacityMultipliers[lvl - 1] ?? 1;
}

export function getPumpPowerMultiplier(building: Pick<PlacedBuilding, 'type' | 'pumpLevel'>): number {
  const cfg = UTILITY_PUMP_LEVELS[building.type];
  if (!cfg) return 1;
  const lvl = getEffectivePumpLevel(building);
  return cfg.powerMultipliers[lvl - 1] ?? 1;
}

export interface PlacedBuilding {
  /** Authoritative, non-grid ownership boundary for an urban road-fronting lot. */
  parcel?: import('../logic/roadParcels.js').RoadParcel;
  /** Ground-level freeform road/rail ribbon, clipped to this building’s reserved footprint. */
  freeformSegments?: import('../logic/freeformTransport.js').FreeformSegment[];
  /** Optional real-world street name(s) carried by an imported road piece (multiple at merged junctions). */
  streetNames?: string[];
  /** Host game-time window. Older saves and starter layouts are already complete. */
  construction?: { start: number; end: number; dx?: number; dz?: number;
    /** The occupied part of a zone that stays open while it expands. */
    previousZone?: { developmentLevel: number; density?: ZoneDensity };
    /** A visual construction truck has claimed delivery; work begins when its crew arrives. */
    crewPending?: boolean; crewDeadline?: number; crewStarted?: boolean;
    /** Every building crew is busy: work has not begun, and `start` and `end` only give how long it will take. */
    queued?: boolean };
  id: string;
  type: BuildingType;
  position: Position;
  placedBy: string;
  placedAt: number;
  /** Game time at which this building comes down, when what replaces it is running. */
  retireAt?: number;
  /** Accumulated cannon blast damage, 0..1. Critical structures burn and collapse without a refund. */
  blastDamage?: number;
  /** Combat seconds remaining in the burning or collapsing phase; persisted by the host. */
  blastFire?: { remaining: number; collapsing?: boolean; responseRemaining?: number };
  developmentLevel?: number;
  /** Zones: the tick work last started here or, once the scaffolding is down, finished. */
  developedAt?: number;
  farm?: import('../constants/agriculture.js').FarmParcel;
  density?: ZoneDensity;
  orientation?: RoadOrientation;
  /**
   * Rail stations only: the building stands on the north (EW) or west (NS) side of its
   * track instead of the south / east side. Set by the host from where the track runs.
   */
  flipped?: boolean;
  /**
   * Stunt ramps and track pieces only: the way a car drives onto it, when the
   * player turned it. Without it a ramp rises away from the road beside it.
   */
  heading?: Heading;
  /** Player-configured vehicle fleet count for service depots (overrides defaultFleet). */
  fleetSize?: number;
  /** Player-configured pump power level (1..maxLevel) for water & sewage facilities. */
  pumpLevel?: number;
  /** Player-purchased facility upgrade tier (1..3; omitted when 0). */
  upgradeLevel?: number;
  /** Roads over water only: the bridge's upgrade tier (1..3), look and paint; each is omitted at its default. */
  bridgeLevel?: number;
  bridgeStyle?: import('../constants/bridges.js').BridgeStyle;
  bridgePaint?: import('../constants/bridges.js').BridgePaint;
  /** Roads and rail tracks only: player-chosen elevation tier (1..MAX_ROAD_ELEVATION; omitted when ground-following). */
  elevation?: number;
}
