import { BuildingType } from '../types/building.js';
import { HOURS_PER_YEAR, M3_PER_GALLON, REAL_DERIVED, REAL_WORLD } from './realWorld.js';

/**
 * What buildings use, produce and serve, worked out from real US figures.
 *
 * Everything here comes from realWorld.ts, or from CAPACITY_ESTIMATES when no
 * source was found. Power is average draw and average output: a generator is
 * counted at what it delivers over a year, not at its rated maximum, so supply
 * and demand are on the same footing. Daily and seasonal peaks are not modelled.
 */

export interface Estimate {
  value: number;
  unit: string;
  /** Why this number, since there is no source to point to. */
  why: string;
}

const est = (value: number, unit: string, why: string): Estimate => ({ value, unit, why });

/** Judgement calls. Replace one with a sourced figure in realWorld.ts whenever a source turns up. */
export const CAPACITY_ESTIMATES = {
  solarRating: est(22, 'MW', 'Design choice: a mid-sized solar farm.'),
  dynamoRating: est(0.5, 'MW', 'Design choice: about the size of the first public lighting stations of the 1880s.'),
  dynamoCapacityFactor: est(0.5, 'average output as a share of rated output', 'Busiest in the evening, when the lamps are lit.'),
  dieselRating: est(2, 'MW', 'Design choice: one engine house, as early town power stations had.'),
  dieselCapacityFactor: est(0.6, 'average output as a share of rated output', 'Run as the main supply of a small town, not as a backup.'),
  coalRating: est(80, 'MW', 'Design choice: a small, older coal unit.'),
  nuclearRating: est(280, 'MW', 'Design choice: one small modern reactor.'),

  factoryWater: est(130, 'gallons per job per day', 'Factories vary by 100 times; this is between light assembly and food processing.'),
  homeSewage: est(0.8, 'share of water drained', 'The rest goes on gardens and evaporates.'),
  workSewage: est(0.75, 'share of water drained', 'The rest goes on cooling and landscaping.'),
  factorySewage: est(0.85, 'share of water drained', 'The rest leaves in products and steam.'),

  waterTower: est(150, 'm³ per hour', 'One municipal well of about 660 gallons per minute.'),
  pumpStation: est(450, 'm³ per hour', 'Three such wells.'),
  sewageStation: est(300, 'm³ per hour', 'A package plant for a small town, about 1.9 million gallons per day.'),
  sewagePlant: est(5, 'million gallons per day', "The top of the range EPA's cost curve covers."),

  streetLight: est(0.02, 'kW per 10 m', 'A 120 W LED lamp every 30 m, lit half the time.'),
  avenueLight: est(0.04, 'kW per 10 m', 'Lamps on both sides.'),
  highwayLight: est(0.06, 'kW per 10 m', 'Taller, brighter lamps on both sides.'),
  railPower: est(0.3, 'kW per 10 m', 'An electric train every half hour or so.'),
  crossingPower: est(0.2, 'kW', 'Lights, bells and barriers.'),
  openSpacePower: est(0.5, 'kW', 'Path and floodlights.'),
  openSpaceWater: est(0.02, 'm³ per hour', 'Watering one cell of lawn.'),

  truckLoad: est(10, 'tonnes per working day', 'One full load, five days a week.'),

  fireHq: est(2, 'fire stations', 'Runs twice the engines of a station.'),
  fireHelicopter: est(100_000, 'residents', 'Shared by a county.'),
  fireTraining: est(50_000, 'residents', 'Trains crews for several stations.'),
  policeHq: est(4, 'police stations', 'Covers a city that also has local stations.'),
  policeAcademy: est(100_000, 'residents', 'Shared by a county.'),
  clinicPatientShare: est(0.2, 'patients per resident', 'Design choice: a fifth of the town visits its clinic in a year, so one serves a small town.'),
  researchCenter: est(250_000, 'residents', 'A teaching hospital serving a region.'),
  cemetery: est(20_000, 'residents', 'About one per town.'),
  university: est(100_000, 'residents', 'A campus of about 6,000 students.'),
  cityHall: est(20_000, 'residents', 'One per town.'),
  courthouse: est(50_000, 'residents', 'One per county.'),
  parliament: est(1_000_000, 'residents', 'One per state.'),
  monument: est(20_000, 'residents', 'One per town.'),
  landmark: est(20_000, 'residents', 'One per town.'),
  reichstag: est(100_000, 'residents', 'A national landmark that draws the whole city.'),
  museum: est(30_000, 'residents', 'A town museum.'),
  stadium: est(100_000, 'residents', 'Fills 11,500 seats from about a tenth of the city.'),
  amusement: est(250_000, 'residents', 'Draws on a region.'),
  gallery: est(20_000, 'residents', 'One per town.'),
  theater: est(30_000, 'residents', 'A few hundred seats, several nights a week.'),
  concertHall: est(100_000, 'residents', 'One per city.'),
  sculpturePark: est(10_000, 'residents', 'A park people travel across town for.'),
  busDepot: est(25_000, 'residents', 'Ten buses.'),
  bus: est(2_500, 'residents per bus', 'A bus on a small-city line.'),
  taxiStation: est(5_000, 'residents', 'A couple of cars on call.'),
  trainStation: est(50_000, 'residents', 'A commuter station.'),
  smallAirport: est(40_000, 'residents', 'A compact regional airstrip serving a small town.'),
  airport: est(200_000, 'residents', 'One trip a year each, at the passenger count of a 4-gate terminal.'),
  harbor: est(50_000, 'residents', 'One per coastal town.'),
  trainDepot: est(25_000, 'residents', 'Half a commuter station.'),
  freightYard: est(50_000, 'residents', 'One per town on a main line.'),
  fishingDock: est(5_000, 'residents', 'A handful of boats.'),
  marina: est(10_000, 'residents', 'A few hundred berths.'),
  ferryTerminal: est(20_000, 'residents', 'A commuter ferry.'),
  cargoPort: est(100_000, 'residents', 'A small regional port.'),
} as const satisfies Record<string, Estimate>;

const E = CAPACITY_ESTIMATES;
const { power, water, education, safety } = REAL_WORLD;

const HOURS_PER_DAY = 24;
const KW_PER_MW = 1000;

/** Rounds to `digits` significant digits, so derived numbers don't claim precision they lack. */
function tidy(value: number, digits = 2): number {
  return value === 0 ? 0 : Number(value.toPrecision(digits));
}

// ── Air travel ───────────────────────────────────────────────

/** People an airport can fly out and back again each day, before upgrades. */
export const AIR_TRAVELLERS_PER_DAY = tidy(REAL_WORLD.transport.airportTerminalPassengers.value / 365 / 2);
/** People a small regional airport can fly out and back each day, before upgrades. */
export const SMALL_AIRPORT_TRAVELLERS_PER_DAY = tidy(AIR_TRAVELLERS_PER_DAY * 0.25);

// ── Homes and jobs ───────────────────────────────────────────

/** Average MW drawn per resident or job, at home and at work. */
export const POWER_PER_RESIDENT_MW = REAL_DERIVED.homePowerKwPerResident / KW_PER_MW;
export const POWER_PER_COMMERCIAL_JOB_MW = REAL_DERIVED.workPowerKwPerJob / KW_PER_MW;
export const POWER_PER_INDUSTRIAL_JOB_MW = REAL_DERIVED.factoryPowerKwPerJob / KW_PER_MW;

/** Average m³ of water per hour, per resident or job. */
export const WATER_PER_RESIDENT_M3 = REAL_DERIVED.homeWaterM3PerResidentDay / HOURS_PER_DAY;
export const WATER_PER_COMMERCIAL_JOB_M3 = REAL_DERIVED.workWaterM3PerJobDay / HOURS_PER_DAY;
export const WATER_PER_INDUSTRIAL_JOB_M3 = E.factoryWater.value * M3_PER_GALLON / HOURS_PER_DAY;

/** Share of the water a building uses that goes down the drain. */
export const SEWAGE_SHARE = {
  residential: E.homeSewage.value,
  commercial: E.workSewage.value,
  industrial: E.factorySewage.value,
} as const;

// ── Plants ───────────────────────────────────────────────────

/** Average MW delivered: rated size × the share of it plants of that kind really run at. */
export const PLANT_OUTPUT_MW = {
  wind: tidy(power.windTurbineSize.value * power.windCapacityFactor.value, 3),
  solar: tidy(E.solarRating.value * power.solarCapacityFactor.value, 3),
  dynamo: tidy(E.dynamoRating.value * E.dynamoCapacityFactor.value, 3),
  diesel: tidy(E.dieselRating.value * E.dieselCapacityFactor.value, 3),
  coal: tidy(E.coalRating.value * power.coalCapacityFactor.value, 3),
  nuclear: tidy(E.nuclearRating.value * power.nuclearCapacityFactor.value, 3),
} as const;

const M3_PER_HOUR_PER_MGD = 1e6 * M3_PER_GALLON / HOURS_PER_DAY;

/** m³ per hour handled by each water and sewage facility, before pump levels and upgrades. */
export const WATERWORKS_M3 = {
  tower: E.waterTower.value,
  pumpStation: E.pumpStation.value,
  treatmentPlant: tidy(water.treatmentPlantCapacity.value * M3_PER_HOUR_PER_MGD),
  sewageStation: E.sewageStation.value,
  sewagePlant: tidy(E.sewagePlant.value * M3_PER_HOUR_PER_MGD),
} as const;

const pumpingMW = (m3PerHour: number, kwhPerMillionGallons: number): number =>
  tidy(m3PerHour / M3_PER_GALLON / 1e6 * kwhPerMillionGallons / KW_PER_MW);

/** MW needed to run each facility. */
export const WATERWORKS_POWER_MW = {
  tower: pumpingMW(WATERWORKS_M3.tower, water.groundWaterPower.value),
  pumpStation: pumpingMW(WATERWORKS_M3.pumpStation, water.groundWaterPower.value),
  treatmentPlant: pumpingMW(WATERWORKS_M3.treatmentPlant, water.surfaceWaterPower.value),
  sewageStation: pumpingMW(WATERWORKS_M3.sewageStation, water.sewagePower.value),
  sewagePlant: pumpingMW(WATERWORKS_M3.sewagePlant, water.activatedSludgePower.value),
} as const;

/** MW drawn by each cell of road lighting, railway and open space. */
export const CELL_POWER_MW = {
  street: E.streetLight.value / KW_PER_MW,
  avenue: E.avenueLight.value / KW_PER_MW,
  highway: E.highwayLight.value / KW_PER_MW,
  electrifiedRail: E.railPower.value / KW_PER_MW,
  railCrossing: E.crossingPower.value / KW_PER_MW,
  openSpace: E.openSpacePower.value / KW_PER_MW,
} as const;
export const OPEN_SPACE_WATER_M3 = E.openSpaceWater.value;

// ── Waste ────────────────────────────────────────────────────

/** Tonnes a resident throws away per hour. */
export const WASTE_PER_RESIDENT_T = REAL_DERIVED.wasteKgPerResidentDay / 1000 / HOURS_PER_DAY;
/** Tonnes a sanitation truck collects per hour, averaged over the week. */
export const WASTE_PER_TRUCK_T = tidy(E.truckLoad.value * 5 / 7 / HOURS_PER_DAY);

// ── Residents served ─────────────────────────────────────────

const homesPowered = (mw: number): number => tidy(mw / POWER_PER_RESIDENT_MW);
const homesWatered = (m3: number): number => tidy(m3 / WATER_PER_RESIDENT_M3);
const homesDrained = (m3: number): number => tidy(m3 / (WATER_PER_RESIDENT_M3 * SEWAGE_SHARE.residential));

const perFireStation = tidy(REAL_DERIVED.residentsPerFireStation);
const perPoliceStation = tidy(REAL_DERIVED.residentsPerPoliceAgency);

/** Residents one building can serve, before upgrades. */
export const RESIDENTS_SERVED = {
  // Utilities: residents whose homes it could supply, with no industry on the network.
  [BuildingType.ENERGY_WIND_TURBINE]: homesPowered(PLANT_OUTPUT_MW.wind),
  [BuildingType.ENERGY_SOLAR_FARM]: homesPowered(PLANT_OUTPUT_MW.solar),
  [BuildingType.ENERGY_STEAM_DYNAMO]: homesPowered(PLANT_OUTPUT_MW.dynamo),
  [BuildingType.ENERGY_DIESEL_GENERATOR]: homesPowered(PLANT_OUTPUT_MW.diesel),
  [BuildingType.ENERGY_COAL_PLANT]: homesPowered(PLANT_OUTPUT_MW.coal),
  [BuildingType.ENERGY_NUCLEAR_PLANT]: homesPowered(PLANT_OUTPUT_MW.nuclear),
  [BuildingType.WATER_TOWER]: homesWatered(WATERWORKS_M3.tower),
  [BuildingType.WATER_PUMP_STATION]: homesWatered(WATERWORKS_M3.pumpStation),
  [BuildingType.WATER_TREATMENT]: homesWatered(WATERWORKS_M3.treatmentPlant),
  [BuildingType.SEWAGE_PUMP_STATION]: homesDrained(WATERWORKS_M3.sewageStation),
  [BuildingType.WATER_SEWAGE_PLANT]: homesDrained(WATERWORKS_M3.sewagePlant),

  // Counts one station per police agency, so big-city forces with many precincts make it a little high.
  [BuildingType.POLICE_STATION]: perPoliceStation,
  [BuildingType.POLICE_HQ]: perPoliceStation * E.policeHq.value,
  [BuildingType.POLICE_JAIL]: tidy(safety.jailBeds.value * REAL_DERIVED.residentsPerJailBed),
  [BuildingType.POLICE_ACADEMY]: E.policeAcademy.value,
  [BuildingType.FIRE_STATION]: perFireStation,
  [BuildingType.FIRE_HQ]: perFireStation * E.fireHq.value,
  [BuildingType.FIRE_HELICOPTER]: E.fireHelicopter.value,
  [BuildingType.FIRE_TRAINING]: E.fireTraining.value,

  [BuildingType.HEALTH_CLINIC]: tidy(REAL_DERIVED.patientsPerClinic / E.clinicPatientShare.value),
  [BuildingType.HEALTH_HOSPITAL]: tidy(REAL_DERIVED.residentsPerHospital),
  [BuildingType.HEALTH_RESEARCH_CENTER]: E.researchCenter.value,
  [BuildingType.HEALTH_CEMETERY]: E.cemetery.value,

  [BuildingType.EDU_ELEMENTARY]: tidy(REAL_DERIVED.residentsPerElementary),
  [BuildingType.EDU_HIGH_SCHOOL]: tidy(REAL_DERIVED.residentsPerHighSchool),
  [BuildingType.EDU_UNIVERSITY]: E.university.value,
  [BuildingType.EDU_LIBRARY]: tidy(REAL_DERIVED.residentsPerLibrary),

  [BuildingType.GOV_CITY_HALL]: E.cityHall.value,
  [BuildingType.GOV_COURTHOUSE]: E.courthouse.value,
  [BuildingType.GOV_PARLIAMENT]: E.parliament.value,
  [BuildingType.GOV_MONUMENT]: E.monument.value,

  [BuildingType.TOUR_LANDMARK]: E.landmark.value,
  [BuildingType.TOUR_REICHSTAG]: E.reichstag.value,
  [BuildingType.TOUR_MUSEUM]: E.museum.value,
  [BuildingType.TOUR_STADIUM]: E.stadium.value,
  [BuildingType.TOUR_AMUSEMENT]: E.amusement.value,

  [BuildingType.PARK]: tidy(REAL_WORLD.leisure.residentsPerPark.value),
  [BuildingType.ART_GALLERY]: E.gallery.value,
  [BuildingType.ART_THEATER]: E.theater.value,
  [BuildingType.ART_CONCERT_HALL]: E.concertHall.value,
  [BuildingType.ART_SCULPTURE_PARK]: E.sculpturePark.value,

  [BuildingType.TRANS_BUS_DEPOT]: E.busDepot.value,
  [BuildingType.TRANS_TAXI_STATION]: E.taxiStation.value,
  [BuildingType.TRANS_TRAIN_STATION]: E.trainStation.value,
  [BuildingType.TRANS_SMALL_AIRPORT]: E.smallAirport.value,
  [BuildingType.TRANS_AIRPORT]: E.airport.value,
  [BuildingType.TRANS_HARBOR]: E.harbor.value,
  [BuildingType.RAIL_DEPOT]: E.trainDepot.value,
  [BuildingType.RAIL_FREIGHT_YARD]: E.freightYard.value,

  [BuildingType.WATERFRONT_DOCK]: E.fishingDock.value,
  [BuildingType.WATERFRONT_MARINA]: E.marina.value,
  [BuildingType.WATERFRONT_FERRY]: E.ferryTerminal.value,
  [BuildingType.WATERFRONT_PORT]: E.cargoPort.value,
} as const satisfies Partial<Record<BuildingType, number>>;

export const RESIDENTS_PER_BUS = E.bus.value;

// ── What public buildings use ────────────────────────────────

interface FloorSpace {
  squareFeet: number;
  /** Where the area comes from. */
  basis: 'sourced' | 'estimate';
  kwhPerSqFt: number;
  gallonsPerSqFt: number;
}

const { buildingUse, hospitalUse, publicOrderUse, warehouseUse } = water;

const floor = (
  squareFeet: number, basis: FloorSpace['basis'], electricity: { value: number }, use: { value: number } = buildingUse,
): FloorSpace => ({ squareFeet, basis, kwhPerSqFt: electricity.value, gallonsPerSqFt: use.value });

/**
 * Floor area of each public building and how much it uses per square foot.
 * `sourced` areas are averages from EIA's building survey (Table C22) unless noted.
 */
export const PUBLIC_FLOOR_SPACE = {
  [BuildingType.POLICE_STATION]: floor(9_500, 'sourced', power.stationIntensity, publicOrderUse),
  [BuildingType.POLICE_HQ]: floor(96_000, 'sourced', power.stationIntensity, publicOrderUse), // Lynchburg, see policeHqBuild
  [BuildingType.POLICE_JAIL]: floor(100_000, 'estimate', power.jailIntensity, publicOrderUse),
  [BuildingType.POLICE_ACADEMY]: floor(60_000, 'estimate', power.educationIntensity),
  [BuildingType.FIRE_STATION]: floor(9_500, 'sourced', power.stationIntensity, publicOrderUse),
  [BuildingType.FIRE_HQ]: floor(30_000, 'estimate', power.stationIntensity, publicOrderUse),
  [BuildingType.FIRE_HELICOPTER]: floor(10_000, 'estimate', power.vehicleIntensity),
  [BuildingType.FIRE_TRAINING]: floor(20_000, 'estimate', power.stationIntensity, publicOrderUse),

  [BuildingType.HEALTH_CLINIC]: floor(17_500, 'sourced', power.clinicIntensity),
  [BuildingType.HEALTH_HOSPITAL]: floor(264_800, 'sourced', power.hospitalIntensity, hospitalUse),
  [BuildingType.HEALTH_RESEARCH_CENTER]: floor(500_000, 'estimate', power.laboratoryIntensity, hospitalUse),

  [BuildingType.EDU_ELEMENTARY]: floor(70_000, 'estimate', power.educationIntensity),
  [BuildingType.EDU_HIGH_SCHOOL]: floor(125_000, 'estimate', power.educationIntensity),
  [BuildingType.EDU_UNIVERSITY]: floor(2_000_000, 'estimate', power.collegeIntensity),
  [BuildingType.EDU_LIBRARY]: floor(Math.round(education.libraryArea.value), 'sourced', power.libraryIntensity),

  [BuildingType.GOV_CITY_HALL]: floor(19_600, 'sourced', power.officeIntensity),
  [BuildingType.GOV_COURTHOUSE]: floor(51_200, 'sourced', power.courthouseIntensity),
  [BuildingType.GOV_PARLIAMENT]: floor(300_000, 'estimate', power.officeIntensity),

  [BuildingType.TOUR_LANDMARK]: floor(18_600, 'sourced', power.cultureIntensity),
  [BuildingType.TOUR_REICHSTAG]: floor(120_000, 'estimate', power.cultureIntensity),
  [BuildingType.TOUR_MUSEUM]: floor(60_000, 'estimate', power.cultureIntensity),
  [BuildingType.TOUR_STADIUM]: floor(400_000, 'estimate', power.recreationIntensity),
  [BuildingType.TOUR_AMUSEMENT]: floor(300_000, 'estimate', power.recreationIntensity),
  [BuildingType.ART_GALLERY]: floor(18_600, 'sourced', power.cultureIntensity),
  [BuildingType.ART_THEATER]: floor(40_000, 'estimate', power.cultureIntensity),
  [BuildingType.ART_CONCERT_HALL]: floor(150_000, 'estimate', power.cultureIntensity),

  [BuildingType.TRANS_BUS_DEPOT]: floor(50_000, 'estimate', power.vehicleIntensity),
  [BuildingType.TRANS_TAXI_STATION]: floor(7_500, 'sourced', power.vehicleIntensity),
  [BuildingType.TRANS_TRAIN_STATION]: floor(30_000, 'estimate', power.recreationIntensity),
  [BuildingType.TRANS_SMALL_AIRPORT]: floor(12_000, 'estimate', power.otherIntensity),
  [BuildingType.TRANS_AIRPORT]: floor(46_000, 'sourced', power.otherIntensity), // McKinney, see airportTerminalBuild
  [BuildingType.TRANS_HARBOR]: floor(50_000, 'estimate', power.warehouseIntensity, warehouseUse),
  [BuildingType.RAIL_DEPOT]: floor(50_000, 'estimate', power.vehicleIntensity),
  [BuildingType.RAIL_FREIGHT_YARD]: floor(49_700, 'sourced', power.warehouseIntensity, warehouseUse),

  [BuildingType.WATERFRONT_DOCK]: floor(7_500, 'estimate', power.vehicleIntensity),
  [BuildingType.WATERFRONT_MARINA]: floor(15_000, 'estimate', power.recreationIntensity),
  [BuildingType.WATERFRONT_FERRY]: floor(20_000, 'estimate', power.recreationIntensity),
  [BuildingType.WATERFRONT_PORT]: floor(200_000, 'estimate', power.warehouseIntensity, warehouseUse),

  [BuildingType.AUTO_GARAGE]: floor(7_200, 'sourced', power.repairIntensity),
  [BuildingType.GAS_STATION]: floor(3_100, 'sourced', power.convenienceIntensity),
} as const satisfies Partial<Record<BuildingType, FloorSpace>>;

/** For a building added without a floor area: a small office. */
const DEFAULT_FLOOR = floor(10_000, 'estimate', power.officeIntensity);

/** Average MW and m³ per hour a public building uses, before upgrades. */
export function getPublicBuildingUse(type: BuildingType): { powerMW: number; waterM3: number } {
  const space: FloorSpace = (PUBLIC_FLOOR_SPACE as Partial<Record<BuildingType, FloorSpace>>)[type] ?? DEFAULT_FLOOR;
  return {
    powerMW: tidy(space.squareFeet * space.kwhPerSqFt / HOURS_PER_YEAR / KW_PER_MW),
    waterM3: tidy(space.squareFeet * space.gallonsPerSqFt * M3_PER_GALLON / HOURS_PER_YEAR),
  };
}
