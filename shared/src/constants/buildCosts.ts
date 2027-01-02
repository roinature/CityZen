import { FARM_USES } from './agriculture.js';
import { BuildingType } from '../types/building.js';
import { CAPACITY_ESTIMATES, PUBLIC_FLOOR_SPACE } from './capacity.js';
import { VEHICLE_COST, perTick } from './money.js';
import { REAL_DERIVED, REAL_WORLD, dollars2025, perCell } from './realWorld.js';

/**
 * What each building costs to put up and to keep standing, in 2025 dollars.
 * Figures come from realWorld.ts, or from BUILD_ESTIMATES when no source was found.
 */

interface Estimate {
  value: number;
  unit: string;
  /** Why this number, since there is no source to point to. */
  why: string;
}

const est = (value: number, unit: string, why: string): Estimate => ({ value, unit, why });

/** Judgement calls. Replace one with a sourced figure in realWorld.ts whenever a source turns up. */
export const BUILD_ESTIMATES = {
  school: est(430, '$ per square foot', 'The North Carolina elementary average over a typical 120,000 square foot school.'),
  campus: est(600, '$ per square foot', 'Offices, laboratories and halls mixed.'),
  laboratory: est(900, '$ per square foot', 'Dearer than a hospital ward.'),
  transitHall: est(600, '$ per square foot', 'Finished like an office, with platforms or berths.'),
  garage: est(300, '$ per square foot', 'A plain vehicle building with lifts and fuel.'),
  shed: est(170, '$ per square foot', 'Warehouse construction.'),

  lowLot: est(10_000, '$ per lot', "The city's share of survey, sidewalks and connections. Developers pay for the building."),
  mediumLot: est(20_000, '$ per lot', 'As above, with larger connections.'),
  highLot: est(40_000, '$ per lot', 'As above, sized for towers.'),

  dirtRoad: est(300_000, '$ per mile', 'Graded gravel, two lanes.'),
  dirtRoadShare: est(0.1, 'share of the paved price', 'A gravel roundabout.'),
  grading: est(5_000, '$ per cell', 'Moving about 3 m of earth.'),
  resurfacingYears: est(15, 'years between overlays', 'Common for asphalt streets.'),
  roadCare: est(2, 'times the cost of resurfacing', 'Adds plowing, patching, signs and lights.'),
  electrification: est(3e6, '$ per mile', 'Overhead wire and feeders on existing track.'),
  railCrossing: est(400_000, '$', 'Gates, signals and the road surface.'),
  parkingCell: est(60_000, '$', 'Paving, drainage and lights for a few cars.'),
  cityWall: est(30_000, '$', 'Ten metres of rubble-cored wall, raised with local stone, brick or timber.'),
  parkCell: est(25_000, '$', 'About $1M an acre for lawns, paths and planting.'),

  powerPole: est(7_500, '$', 'One span of overhead line.'),
  dynamoPlant: est(3_000, '$ per kW', 'Boiler, steam engine, dynamo and a timber shed. Small and early, so dear for its size.'),
  dynamoCare: est(80, '$ per kW per year', 'Stokers and an engineer. Excludes fuel.'),
  dieselPlant: est(1_400, '$ per kW', 'Engine, generator, fuel tank and a plain hall.'),
  dieselCare: est(35, '$ per kW per year', 'A small crew and regular engine overhauls. Excludes fuel.'),
  substation: est(3e6, '$', 'A small distribution substation.'),
  waterMain: est(200, '$ per foot', 'An 8-inch main in a street trench. Guides give $100-350.'),
  sewer: est(250, '$ per foot', 'Deeper than a water main, with manholes.'),
  pipeLife: est(75, 'years', 'How long a main lasts before it is replaced.'),
  well: est(2e6, '$', 'One municipal well and its pump.'),
  towerTank: est(1, 'million gallons', 'A typical town tank.'),
  wellField: est(8e6, '$', 'Three wells, a pump house and an intake.'),

  fireHq: est(2, 'fire stations', 'Twice the engines and crews.'),
  helicopter: est(12e6, '$', 'A mid-sized rescue helicopter.'),
  cemetery: est(3e6, '$', 'Land, roads, walls and a chapel.'),
  monument: est(2e6, '$', 'One large bronze and its plaza.'),
  sculpturePark: est(5e6, '$', 'Four cells of park and a dozen works.'),
  amusementPark: est(150e6, '$', 'A regional park with a few large rides.'),
  runway: est(70e6, '$', 'One runway, taxiway and apron for small jets.'),
  freightTracks: est(6e6, '$', 'Sidings and a crane.'),
  harborBerths: est(25e6, '$', 'Quay wall, dredging and a breakwater.'),
  dock: est(3e6, '$', 'A timber pier and an ice house.'),
  marina: est(15e6, '$', 'Floating berths, a breakwater and a clubhouse.'),
  ferryTerminal: est(25e6, '$', 'A hall, ramps and floating docks.'),
  cargoPort: est(120e6, '$', 'One container berth with two cranes and a yard.'),

  departmentUpkeep: est(0.01, 'share of replacement cost per year', 'Half the guideline, since these buildings have budgets of their own for day-to-day care.'),
} as const satisfies Record<string, Estimate>;

const B = BUILD_ESTIMATES;
const T = BuildingType;
const { buildings, leisure, power, roads, safety, transport, water } = REAL_WORLD;
const D = REAL_DERIVED;
const FEET_PER_CELL = 10 / 0.3048;

/** Rounds to `digits` significant digits, so derived prices don't claim precision they lack. */
const tidy = (value: number, digits = 2): number => Number(value.toPrecision(digits));

const floorCost = (type: keyof typeof PUBLIC_FLOOR_SPACE, perSqFt: number): number =>
  PUBLIC_FLOOR_SPACE[type].squareFeet * perSqFt;
const ratedKw = (megawatts: number): number => megawatts * 1000;
const cellsWide = (cells: number): number => Math.PI / 4 * (cells * FEET_PER_CELL) ** 2 * roads.roundaboutBuild.value;
const sewageWorks = (perMgd: number): number =>
  dollars2025(water.sewagePlantPerMgd) * perMgd + dollars2025(water.sewagePlantBase);
const MGD_PER_M3_HOUR = 24 / 3785.411784;

const office = dollars2025(buildings.officeBuild);
const police = dollars2025(buildings.policeBuild);
const culture = dollars2025(buildings.cultureBuild);
const rail = perCell(dollars2025(transport.railTrackBuild));
const E = CAPACITY_ESTIMATES;

/** Pole, pipe and lot prices that have no building of their own to hang on. */
export const LOT_COST = { low: B.lowLot.value, medium: B.mediumLot.value, high: B.highLot.value } as const;
export const GRADING_COST = B.grading.value;
/** Deck over one cell of water. */
export const BRIDGE_COST = tidy(FEET_PER_CELL ** 2 * roads.bridgeBuild.value);

const UNROUNDED_BUILD_COST: Record<BuildingType, number> = {
  [T.ZONE_RESIDENTIAL]: B.mediumLot.value,
  [T.ZONE_COMMERCIAL]: B.mediumLot.value,
  [T.ZONE_INDUSTRIAL]: B.mediumLot.value,
  [T.ZONE_AGRICULTURE]: FARM_USES.crops.cost,

  [T.ROAD_DIRT]: perCell(B.dirtRoad.value),
  [T.ROAD_STREET]: D.streetBuildPerCell,
  [T.ROAD_AVENUE]: D.avenueBuildPerCell,
  [T.ROAD_HIGHWAY]: D.highwayBuildPerCell,
  [T.ROAD_ROUNDABOUT]: cellsWide(3),
  [T.ROAD_ROUNDABOUT_DIRT]: cellsWide(3) * B.dirtRoadShare.value,
  [T.ROAD_ROUNDABOUT_AVENUE]: cellsWide(5),
  [T.ROAD_ROUNDABOUT_HIGHWAY]: cellsWide(7),
  [T.RAIL_TRACK]: rail,
  [T.RAIL_ELECTRIFIED]: rail + perCell(B.electrification.value),
  [T.RAIL_CROSSING]: B.railCrossing.value,
  [T.RAIL_DEPOT]: floorCost(T.RAIL_DEPOT, B.garage.value),
  [T.RAIL_FREIGHT_YARD]: floorCost(T.RAIL_FREIGHT_YARD, B.shed.value) + B.freightTracks.value,

  [T.CITY_WALL]: B.cityWall.value,
  [T.PARK]: B.parkCell.value,
  [T.PARKING]: B.parkingCell.value,
  [T.AUTO_GARAGE]: floorCost(T.AUTO_GARAGE, B.garage.value),
  [T.GAS_STATION]: floorCost(T.GAS_STATION, office),
  // A paved cell with a steel deck on it.
  [T.STUNT_RAMP]: B.parkingCell.value,
  // Track pieces: steel deck on trestles; the inverting ones are a rolled tube of it.
  [T.STUNT_STRAIGHT]: B.parkingCell.value,
  [T.STUNT_CLIMB]: B.parkingCell.value * 1.5,
  [T.STUNT_LANDING]: B.parkingCell.value * 1.5,
  [T.STUNT_TURN_LEFT]: B.parkingCell.value * 2,
  [T.STUNT_TURN_RIGHT]: B.parkingCell.value * 2,
  [T.STUNT_WALL_RIDE]: B.parkingCell.value * 2.5,
  [T.STUNT_LOOP]: B.parkingCell.value * 4,
  [T.STUNT_CORKSCREW]: B.parkingCell.value * 4,

  [T.UTILITY_POWER_LINE]: B.powerPole.value,
  [T.UTILITY_WATER_PIPE]: B.waterMain.value * FEET_PER_CELL,
  [T.UTILITY_WATER_CANAL]: B.waterMain.value * FEET_PER_CELL * 0.45,
  [T.UTILITY_SEWAGE_PIPE]: B.sewer.value * FEET_PER_CELL,

  [T.ENERGY_SUBSTATION]: B.substation.value,
  [T.ENERGY_WIND_TURBINE]: ratedKw(power.windTurbineSize.value) * dollars2025(power.windBuild),
  [T.ENERGY_SOLAR_FARM]: ratedKw(E.solarRating.value) * dollars2025(power.solarBuild),
  [T.ENERGY_STEAM_DYNAMO]: ratedKw(E.dynamoRating.value) * B.dynamoPlant.value,
  [T.ENERGY_DIESEL_GENERATOR]: ratedKw(E.dieselRating.value) * B.dieselPlant.value,
  [T.ENERGY_COAL_PLANT]: ratedKw(E.coalRating.value) * dollars2025(power.coalBuild),
  [T.ENERGY_NUCLEAR_PLANT]: ratedKw(E.nuclearRating.value) * dollars2025(power.smallNuclearBuild),

  [T.WATER_TOWER]: D.tankBuildPerMillionGallons * B.towerTank.value + B.well.value,
  [T.WATER_PUMP_STATION]: B.wellField.value,
  [T.WATER_TREATMENT]: dollars2025(water.treatmentPlantBuild),
  [T.SEWAGE_PUMP_STATION]: sewageWorks(E.sewageStation.value * MGD_PER_M3_HOUR),
  [T.WATER_SEWAGE_PLANT]: sewageWorks(E.sewagePlant.value),

  [T.POLICE_STATION]: floorCost(T.POLICE_STATION, police),
  [T.POLICE_HQ]: dollars2025(safety.policeHqBuild),
  [T.POLICE_JAIL]: dollars2025(safety.jailBuild),
  [T.POLICE_ACADEMY]: floorCost(T.POLICE_ACADEMY, B.school.value),
  [T.FIRE_STATION]: dollars2025(safety.fireStationBuild),
  [T.FIRE_HQ]: dollars2025(safety.fireStationBuild) * B.fireHq.value,
  [T.FIRE_HELICOPTER]: floorCost(T.FIRE_HELICOPTER, B.garage.value) + B.helicopter.value,
  [T.FIRE_TRAINING]: floorCost(T.FIRE_TRAINING, police),

  [T.HEALTH_CLINIC]: floorCost(T.HEALTH_CLINIC, dollars2025(buildings.clinicBuild)),
  [T.HEALTH_HOSPITAL]: floorCost(T.HEALTH_HOSPITAL, dollars2025(buildings.hospitalBuild)),
  [T.HEALTH_RESEARCH_CENTER]: floorCost(T.HEALTH_RESEARCH_CENTER, B.laboratory.value),
  [T.HEALTH_CEMETERY]: B.cemetery.value,

  [T.EDU_ELEMENTARY]: floorCost(T.EDU_ELEMENTARY, B.school.value),
  [T.EDU_HIGH_SCHOOL]: floorCost(T.EDU_HIGH_SCHOOL, B.school.value),
  [T.EDU_UNIVERSITY]: floorCost(T.EDU_UNIVERSITY, B.campus.value),
  [T.EDU_LIBRARY]: floorCost(T.EDU_LIBRARY, dollars2025(buildings.libraryBuild)),

  [T.GOV_CITY_HALL]: floorCost(T.GOV_CITY_HALL, office),
  [T.GOV_COURTHOUSE]: floorCost(T.GOV_COURTHOUSE, office),
  [T.GOV_PARLIAMENT]: floorCost(T.GOV_PARLIAMENT, culture),
  [T.GOV_MONUMENT]: B.monument.value,

  [T.TOUR_LANDMARK]: floorCost(T.TOUR_LANDMARK, culture),
  [T.TOUR_REICHSTAG]: floorCost(T.TOUR_REICHSTAG, culture),
  [T.TOUR_MUSEUM]: floorCost(T.TOUR_MUSEUM, culture),
  [T.TOUR_STADIUM]: dollars2025(leisure.stadiumBuild),
  [T.TOUR_AMUSEMENT]: B.amusementPark.value,

  [T.TRANS_BUS_DEPOT]: floorCost(T.TRANS_BUS_DEPOT, B.garage.value),
  [T.TRANS_TAXI_STATION]: floorCost(T.TRANS_TAXI_STATION, B.garage.value),
  [T.TRANS_TRAIN_STATION]: floorCost(T.TRANS_TRAIN_STATION, B.transitHall.value),
  [T.TRANS_SMALL_AIRPORT]: (dollars2025(transport.airportTerminalBuild) + B.runway.value) * 0.25,
  [T.TRANS_AIRPORT]: dollars2025(transport.airportTerminalBuild) + B.runway.value,
  [T.TRANS_HARBOR]: floorCost(T.TRANS_HARBOR, B.shed.value) + B.harborBerths.value,

  [T.ART_GALLERY]: floorCost(T.ART_GALLERY, culture),
  [T.ART_THEATER]: floorCost(T.ART_THEATER, culture),
  [T.ART_CONCERT_HALL]: floorCost(T.ART_CONCERT_HALL, culture),
  [T.ART_SCULPTURE_PARK]: B.sculpturePark.value,

  [T.WATERFRONT_DOCK]: B.dock.value,
  [T.WATERFRONT_MARINA]: B.marina.value,
  [T.WATERFRONT_FERRY]: B.ferryTerminal.value,
  [T.WATERFRONT_PORT]: B.cargoPort.value,

  [T.MIL_MINE]: 95_000,
  [T.MIL_GRANARY]: 75_000,
  [T.MIL_BARRACKS]: 120_000,
  [T.MIL_ARCHERY_RANGE]: 110_000,
  [T.MIL_STABLES]: 145_000,
  [T.MIL_BLACKSMITH]: 135_000,
  [T.MIL_WATCHTOWER]: 65_000,
};

const mapTypes = (value: (type: BuildingType) => number): Record<BuildingType, number> =>
  Object.fromEntries(Object.values(BuildingType).map(type => [type, value(type)])) as Record<BuildingType, number>;

/** $ to build one, or one cell of a road, track or pipe. */
export const BUILD_COST = mapTypes(type => tidy(UNROUNDED_BUILD_COST[type]));

const overlayPerCell = (lanes: number): number =>
  perCell(dollars2025(roads.resurfacing)) * lanes * B.roadCare.value / B.resurfacingYears.value;
/** Lane-cells of surface in a roundabout: its area in 12-foot lanes. */
const roundaboutOverlay = (cells: number): number => overlayPerCell((cells * 10) ** 2 / 3.6576 / 10);
const plantCare = (megawatts: number, perKw: number): number => ratedKw(megawatts) * perKw;

/** Buildings with a budget of their own for staff and caretakers: DEPARTMENT_COST in money.ts, or what patients pay. */
const DEPARTMENT_BUILDINGS: ReadonlySet<BuildingType> = new Set([
  T.POLICE_STATION, T.POLICE_HQ, T.POLICE_JAIL, T.POLICE_ACADEMY,
  T.FIRE_STATION, T.FIRE_HQ, T.FIRE_HELICOPTER, T.FIRE_TRAINING,
  T.EDU_ELEMENTARY, T.EDU_HIGH_SCHOOL, T.EDU_LIBRARY,
  T.HEALTH_CLINIC, T.HEALTH_HOSPITAL, T.HEALTH_RESEARCH_CENTER,
]);

/** $ per year where upkeep is not simply a share of the price. */
const YEARLY_UPKEEP: Partial<Record<BuildingType, number>> = {
  // Empty lots are free, and parks are kept by the parks department.
  [T.ZONE_RESIDENTIAL]: 0, [T.ZONE_COMMERCIAL]: 0, [T.ZONE_INDUSTRIAL]: 0, [T.ZONE_AGRICULTURE]: 0, [T.PARK]: 0,
  [T.ROAD_DIRT]: 0, [T.ROAD_ROUNDABOUT_DIRT]: 0,
  [T.ROAD_STREET]: overlayPerCell(2),
  [T.ROAD_AVENUE]: overlayPerCell(4),
  [T.ROAD_HIGHWAY]: overlayPerCell(4) * 1.5, // Heavier traffic.
  [T.ROAD_ROUNDABOUT]: roundaboutOverlay(3),
  [T.ROAD_ROUNDABOUT_AVENUE]: roundaboutOverlay(5),
  [T.ROAD_ROUNDABOUT_HIGHWAY]: roundaboutOverlay(7),
  [T.UTILITY_WATER_PIPE]: UNROUNDED_BUILD_COST[T.UTILITY_WATER_PIPE] / B.pipeLife.value,
  [T.UTILITY_WATER_CANAL]: UNROUNDED_BUILD_COST[T.UTILITY_WATER_CANAL] / B.pipeLife.value,
  [T.UTILITY_SEWAGE_PIPE]: UNROUNDED_BUILD_COST[T.UTILITY_SEWAGE_PIPE] / B.pipeLife.value,
  // Standing cost of a plant. Fuel is charged by what it generates.
  [T.ENERGY_WIND_TURBINE]: plantCare(power.windTurbineSize.value, dollars2025(power.windFixedOperating)),
  [T.ENERGY_SOLAR_FARM]: plantCare(E.solarRating.value, dollars2025(power.solarFixedOperating)),
  [T.ENERGY_STEAM_DYNAMO]: plantCare(E.dynamoRating.value, B.dynamoCare.value),
  [T.ENERGY_DIESEL_GENERATOR]: plantCare(E.dieselRating.value, B.dieselCare.value),
  [T.ENERGY_COAL_PLANT]: plantCare(E.coalRating.value, dollars2025(power.coalFixedOperating)),
  [T.ENERGY_NUCLEAR_PLANT]: plantCare(E.nuclearRating.value, dollars2025(power.nuclearFixedOperating)),
};

/** Vehicles that come with a building, $ per tick. */
const INCLUDED_VEHICLES: Partial<Record<BuildingType, number>> = {
  [T.POLICE_STATION]: VEHICLE_COST.cruiser,
  [T.POLICE_HQ]: 2 * VEHICLE_COST.cruiser,
  [T.FIRE_STATION]: VEHICLE_COST.fireEngine,
  [T.FIRE_HQ]: 2 * VEHICLE_COST.fireEngine,
  [T.HEALTH_CLINIC]: VEHICLE_COST.ambulance,
  [T.HEALTH_HOSPITAL]: 2 * VEHICLE_COST.ambulance,
  [T.SEWAGE_PUMP_STATION]: VEHICLE_COST.garbageTruck,
  [T.WATER_SEWAGE_PLANT]: 2 * VEHICLE_COST.garbageTruck,
  [T.TRANS_TAXI_STATION]: 2 * VEHICLE_COST.taxi,
  [T.TRANS_TRAIN_STATION]: VEHICLE_COST.bus,
};

/** $ per tick to keep one standing, with the vehicles it comes with. */
export const UPKEEP = mapTypes(type => {
  const share = DEPARTMENT_BUILDINGS.has(type) ? B.departmentUpkeep.value : buildings.yearlyUpkeep.value;
  const perYear = YEARLY_UPKEEP[type] ?? UNROUNDED_BUILD_COST[type] * share;
  return Number((tidy(perTick(perYear)) + (INCLUDED_VEHICLES[type] ?? 0)).toPrecision(4));
});
