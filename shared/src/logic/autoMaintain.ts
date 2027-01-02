import { BUILDING_DEFS, getZoneLevelDef } from '../constants/buildings.js';
import {
  getBuildingTotalInvestedCost,
  getNextUpgradeTier,
  getUpgradeOutputMultiplier,
  getUpgradeTierCost,
} from '../constants/upgrades.js';
import {
  BuildingType,
  UTILITY_PUMP_LEVELS,
  ZoneDensity,
  getEffectivePumpLevel,
  getPumpCapacityMultiplier,
  getPumpPowerMultiplier,
  isRailTrack,
  isRoad,
  isRoadDrivable,
  isRoundabout,
  isUtilityConduit,
  isZone,
  type PlacedBuilding,
  type RoadOrientation,
  type ZoneType,
} from '../types/building.js';
import type { CityState } from '../types/city.js';
import { isBuildingAllowedInEra, type CityEra } from '../types/culture.js';
import { countFreeCrews } from './builders.js';
import type { Grid, Position } from '../types/grid.js';
import { UTILITY_CONTRACT_MAX_AMOUNT } from '../constants/economy.js';
import type { WaterImport } from '../types/resources.js';
import { MIN_DEMAND_TO_GROW, ZONE_DENSIFY_WAIT_TICKS } from '../constants/simulation.js';
import { calculateGrowthBudget, getZoneLevelHappinessRequirement } from './demand.js';
import { EMERGENCY_MIN_DEVELOPED_ZONES } from './emergencies.js';
import { CARDINAL, searchField, type Field, type Offset } from './gridSearch.js';
import { canPlaceBuilding, clearGridBuilding, getEffectiveSize, setGridBuilding } from './placement.js';
import { calculateNetIncome, getBuildingMaintenance } from './resources.js';
import { BUDGET_YEAR_TICKS, FUEL_COST, WATER_RUNNING_COST, getCurrencySymbol } from '../constants/money.js';
import { getServiceCenter, getServiceRadius, getServiceRadiusAtLevel, getServiceSeries, type ServiceSeries } from './serviceCoverage.js';
import {
  CELL_FLAG_POWER,
  CELL_FLAG_SEWAGE,
  CELL_FLAG_WATER,
  POWER_GENERATOR_RADIUS,
  POWER_LINE_RADIUS,
  POWER_MAX_SPAN,
  AQUEDUCT_TRUNK_RADIUS,
  SEWAGE_PIPE_RADIUS,
  WATER_CANAL_RADIUS,
  WATER_PIPE_RADIUS,
  conductsDistrictPower,
  edgeCellPosition,
  evaluateCityUtilities,
  getBuildingUtilityProfile,
  getWaterSourceInfo,
  isGeneratorBuilding,
  isSewageFacilityBuilding,
  isWaterFacilityBuilding,
  type UtilityGridReport,
  type UtilityNetworkInfo,
} from './utilities.js';
import { DENSIFIED_ZONE_LEVEL, MATURE_ZONE_LEVEL, getDensifyCost, getNextZoneDensity, hasStoodFor, summarizeZoning } from './zoning.js';
import { planZoneStreets } from './zoneStreets.js';
import { waterCost, waterImportCost, type WaterSupplier } from './waterImports.js';

// ── Public types ─────────────────────────────────────────────

export const MAINTENANCE_CATEGORIES = [
  'power', 'water', 'sewage', 'police', 'fire', 'health', 'education', 'culture', 'parks', 'zoning', 'zones',
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

/** What a run covers unless the player opts into the extras (schools, arts, parks and denser zones). */
export const DEFAULT_MAINTENANCE_CATEGORIES: readonly MaintenanceCategory[] = [
  'power', 'water', 'sewage', 'police', 'fire', 'health', 'zoning',
];

interface ActionBase {
  category: MaintenanceCategory;
  /** The building acted on. For `place`, an id that later actions in the same plan may refer to. */
  buildingId: string;
  type: BuildingType;
  cost: number;
}

export type MaintenanceAction =
  /** `density` for a zoned lot, `orientation` for a street. */
  | (ActionBase & { kind: 'place'; position: Position; density?: ZoneDensity; orientation?: RoadOrientation })
  | (ActionBase & { kind: 'upgrade'; tier: number })
  | (ActionBase & { kind: 'pump'; level: number })
  /** Moves a fully grown lot up to the next density, with everyone in it staying. */
  | (ActionBase & { kind: 'densify'; density: ZoneDensity })
  /** Takes down an outdated building once what replaces it is running. */
  | (ActionBase & { kind: 'retire'; refund: number })
  /** Buys water from a neighbouring town. `cost` is the pipe the neighbour needs to reach the shared edge. */
  | (ActionBase & { kind: 'import' } & Pick<WaterImport, 'cityId' | 'cityName' | 'along' | 'amount' | 'price'>);

/** What to do when Auto maintain runs by itself in all of a player's towns. */
export interface AutoMaintenance {
  categories: readonly MaintenanceCategory[];
  modernize: boolean;
  /** Share of a town's treasury (0..1) that one run may spend. */
  budgetShare: number;
  unlimitedMoney: boolean;
}

/** Auto maintain for each of the player's towns: its own settings, or `others` for a town without any (none if left out). */
export interface AutoMaintenanceSchedule {
  towns: Readonly<Record<string, AutoMaintenance>>;
  others?: AutoMaintenance | null;
}

/** The settings Auto maintain runs by in one town, if it runs there at all. */
export function autoMaintenanceFor(schedule: AutoMaintenanceSchedule | null | undefined, cityId: string): AutoMaintenance | null {
  const settings = schedule ? schedule.towns[cityId] ?? schedule.others ?? null : null;
  return settings?.categories.length ? settings : null;
}

export interface MaintenancePlan {
  actions: MaintenanceAction[];
  cost: number;
  /** Money that comes back from retired buildings. Not counted towards the budget. */
  refund: number;
  /** Net income per tick as the city stands, with anything under construction finished. */
  incomeBefore: number;
  /** Net income per tick once the plan is built. */
  incomeAfter: number;
  /** Empty zoned lots built over. Lots that have grown are never touched. */
  clearedLots: number;
  /** True if the budget left something out. */
  limitedByBudget: boolean;
  /** Problems the planner could not solve, per category. */
  notes: Partial<Record<MaintenanceCategory, string>>;
}

export interface MaintenanceOptions {
  categories?: readonly MaintenanceCategory[];
  /** Most the plan may spend. */
  budget: number;
  /** Replace old or small plants with modern ones. On unless turned off. */
  modernize?: boolean;
  /** Neighbouring towns that water can be bought from; see findWaterSuppliers. */
  waterSuppliers?: readonly WaterSupplier[];
}

// ── Tuning ───────────────────────────────────────────────────

/** Expand a network once its load passes this share of capacity... */
const LOAD_TRIGGER = 0.9;
/** ...until load is back down to this share. */
const LOAD_TARGET = 0.8;
/** Ticks of upkeep counted alongside the purchase price when comparing options: 20 budget years. */
const UPKEEP_HORIZON = 20 * BUDGET_YEAR_TICKS;
/** What a point of happiness is worth, in dollars like the prices below. */
const HAPPINESS_PRICE = 500_000;
/** What a tile of land is worth: room that small plants would take from the city's growth. */
const LAND_PRICE = 1_500_000;
/** Each building of a kind a network already has makes another one this much less attractive. */
const SPRAWL_PENALTY = 0.25;
/** Growth to build for, as a share of today's demand: a plant bigger than that is only worth what will be used. */
const GROWTH_HORIZON = 0.5;
/** Most of the money left that may go on a plant far larger than today's shortfall. */
const INVEST_SHARE = 0.85;
/** Buying this many small power plants at once is worth a word about saving for a big one. */
const MANY_SMALL_PLANTS = 3;
/** A grid moves to a big plant once it would use this share of one, though small plants cost less per MW. */
const BIG_PLANT_USE = 0.5;
const BIG_PLANT = BuildingType.ENERGY_NUCLEAR_PLANT;
/** Old plants go when the rest can carry the load at this share of capacity, leaving room to grow. */
const RETIRE_LOAD = 0.7;
/** What being rid of a coal plant is worth, beyond its land, upkeep and effect on happiness. */
const CLEAN_AIR_WORTH = 15_000_000;
/** Rough price of generating one more MW, charged to pumps that draw it. */
const MW_PRICE = 7_000_000;
/** A new service must reach this many unserved residents, and one for each this many $ of its price unless the town has none yet. An upgrade must too. */
const MIN_NEW_SERVICE_GAIN = 30;
const MAX_PRICE_PER_SERVED = 100_000;
const MIN_UPGRADE_SERVICE_GAIN = 15;
/** What reaching a lot that nothing covers yet is worth when siting a service. */
const NEW_COVERAGE_WORTH = 1.5;
/** What reaching every lot still without a required service is worth when siting one. */
const REQUIRED_COVERAGE_WORTH = 300;
/** What covering a lot in the very centre a second, third and fourth time is worth; fades to nothing at the edge. */
const OVERLAP_WORTH = [3, 2, 1] as const;
/** Services of one kind want to be this share of their reach apart: scattered, with reaches that still overlap. */
const SPACING = 0.8;
const CROWDING_PENALTY = 300;
/** Tiles to keep between services of different kinds. */
const MIXED_SPACING = 7;
const MIXED_PENALTY = 60;
/** Times a set of new services is gone over, moving each to suit the others. */
const SITING_PASSES = 4;
/** Times the count is revisited once the sites have settled. */
const SITING_ROUNDS = 3;
const MAX_STEPS = 40;
/** A neighbour must cover this share of the water a network lacks to be worth a deal. */
const MIN_IMPORT_SHARE = 0.1;
/** Clean plants are small, so a big city needs many of them. */
const MAX_POWER_STEPS = 250;

/** Clean power plants, then dirty ones, which are only for what the clean ones can't supply. */
const GENERATOR_TIERS: ReadonlyArray<readonly BuildingType[]> = [
  [BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_NUCLEAR_PLANT],
  [BuildingType.ENERGY_DIESEL_GENERATOR, BuildingType.ENERGY_COAL_PLANT],
];

/** Plants that a modern one can take over from, the first to go listed first. */
const MODERN_TECH: ReadonlyArray<{
  category: 'power' | 'water' | 'sewage'; old: readonly BuildingType[]; modern: readonly BuildingType[];
  /** The new plants are the smaller ones, so it takes several to stand in for an old one. */
  several?: true;
}> = [
  {
    category: 'power',
    old: [BuildingType.ENERGY_DIESEL_GENERATOR, BuildingType.ENERGY_COAL_PLANT, BuildingType.ENERGY_WIND_TURBINE, BuildingType.ENERGY_SOLAR_FARM],
    modern: [BuildingType.ENERGY_NUCLEAR_PLANT],
  },
  {
    category: 'power',
    old: [BuildingType.ENERGY_DIESEL_GENERATOR, BuildingType.ENERGY_COAL_PLANT],
    modern: [BuildingType.ENERGY_SOLAR_FARM, BuildingType.ENERGY_WIND_TURBINE],
    several: true,
  },
  { category: 'water', old: [BuildingType.WATER_TOWER], modern: [BuildingType.WATER_PUMP_STATION, BuildingType.WATER_TREATMENT] },
  { category: 'sewage', old: [BuildingType.SEWAGE_PUMP_STATION], modern: [BuildingType.WATER_SEWAGE_PLANT] },
];

/** What standing wholly on industrial lots, or right beside some, is worth to a plant, against distance to its network. */
const INDUSTRIAL_WORTH = 60;
const BESIDE_INDUSTRY_WORTH = 35;
/** Share of a city's industrial lots that plants must leave for factories, so there are still jobs. */
const INDUSTRY_KEPT = 0.5;
/** Plots by industry that power plants leave for sewage works, which pollute more than clean power does. */
const SEWAGE_PLOTS = 3;

/** Most of the budget that zoning new land may take, so the utilities and services it needs are still paid for. */
const ZONING_SHARE = 0.25;
/** Most of the free land one run may zone... */
const ZONING_LAND_SHARE = 0.1;
/** ...and the share of the whole map always left free for plants, services and later growth. */
const ZONING_LAND_RESERVE = 0.15;
/** How far ahead of the demand to zone, at full demand, since new lots take a while to grow. */
const ZONING_LOOKAHEAD = 1;
/** Lots are served by a street at most this many cells away (as with painted zones). */
const ZONING_LOT_REACH = 2;
/** Neighbourhood, in cells, that a new lot looks at to fit in with what is around it. */
const ZONING_NEIGHBOURHOOD = 4;
/** Worth of each lot of the same kind nearby, and price of each one that doesn't belong beside it (homes and industry). */
const ZONING_LIKE_WORTH = 0.1;
const ZONING_CLASH_PRICE = 0.4;
/** Worth of land that power and water already reach. */
const ZONING_SERVED_WORTH = 1;
/** How much each kind wants to be near the middle of town: shops most, industry hardly. */
const ZONING_CENTRAL = { commercial: 1.5, residential: 1, industrial: 0.3 } as const;
/** New blocks of streets one run may lay out once the roadside land is used up. */
const ZONING_BLOCKS = 3;
/** How far from the streets a new block may start: as far as its link to them can run. */
const ZONING_BLOCK_REACH = 4;
/** Extra land a new block takes for its own streets. */
const ZONING_STREET_SHARE = 0.35;
/** Zoned in this order: shops take the middle, industry sets itself apart, then homes keep away from the factories. */
const ZONING_ORDER = ['commercial', 'industrial', 'residential'] as const;
type ZoningKind = (typeof ZONING_ORDER)[number];
const ZONE_OF: Record<ZoningKind, ZoneType> = {
  residential: BuildingType.ZONE_RESIDENTIAL,
  commercial: BuildingType.ZONE_COMMERCIAL,
  industrial: BuildingType.ZONE_INDUSTRIAL,
};

function servesAutomaticZoning(type: BuildingType): boolean {
  return isRoadDrivable(type) && type !== BuildingType.ROAD_DIRT && type !== BuildingType.ROAD_ROUNDABOUT_DIRT;
}

const SERVICE_PLANS: ReadonlyArray<{ category: MaintenanceCategory & ServiceSeries; types: readonly BuildingType[]; emergency?: true;
  /** Every zoned lot must be in reach of one, whatever its kind and even with nobody living there. */
  everyZone?: true;
}> = [
  { category: 'police', types: [BuildingType.POLICE_STATION, BuildingType.POLICE_HQ], emergency: true, everyZone: true },
  { category: 'fire', types: [BuildingType.FIRE_STATION, BuildingType.FIRE_HQ], emergency: true, everyZone: true },
  { category: 'health', types: [BuildingType.HEALTH_CLINIC, BuildingType.HEALTH_HOSPITAL], emergency: true },
  { category: 'education', types: [BuildingType.EDU_ELEMENTARY, BuildingType.EDU_LIBRARY, BuildingType.EDU_HIGH_SCHOOL] },
  { category: 'culture', types: [BuildingType.ART_SCULPTURE_PARK, BuildingType.ART_GALLERY, BuildingType.ART_THEATER] },
  { category: 'parks', types: [BuildingType.PARK] },
];

interface PipeSystem {
  category: 'water' | 'sewage';
  pipe: BuildingType;
  slot: 'waterPipeId' | 'sewagePipeId';
  radius: number;
  flag: number;
  /** Facilities that can start or extend a network, cheapest first. */
  facilities: readonly BuildingType[];
  isFacility: (type: BuildingType) => boolean;
  network: (report: UtilityGridReport) => UtilityNetworkInfo;
  demand: (b: PlacedBuilding) => number;
  noSite: string;
}

const WATER: PipeSystem = {
  category: 'water',
  pipe: BuildingType.UTILITY_WATER_PIPE,
  slot: 'waterPipeId',
  radius: WATER_PIPE_RADIUS,
  flag: CELL_FLAG_WATER,
  facilities: [BuildingType.WATER_PUMP_STATION, BuildingType.WATER_TOWER, BuildingType.WATER_TREATMENT],
  isFacility: isWaterFacilityBuilding,
  network: r => r.networks.water,
  demand: b => getBuildingUtilityProfile(b).waterDemandM3,
  noSite: 'No free water source can reach some lots',
};

const SEWAGE: PipeSystem = {
  category: 'sewage',
  pipe: BuildingType.UTILITY_SEWAGE_PIPE,
  slot: 'sewagePipeId',
  radius: SEWAGE_PIPE_RADIUS,
  flag: CELL_FLAG_SEWAGE,
  facilities: [BuildingType.SEWAGE_PUMP_STATION, BuildingType.WATER_SEWAGE_PLANT],
  isFacility: isSewageFacilityBuilding,
  network: r => r.networks.sewage,
  demand: b => getBuildingUtilityProfile(b).sewageOutputM3,
  noSite: 'No free land for sewage treatment can reach some lots',
};

// ── Reaches ──────────────────────────────────────────────────

function circleOffsets(radius: number): Offset[] {
  const out: Offset[] = [];
  const reach = Math.floor(radius);
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dz = -reach; dz <= reach; dz++) {
      if (dx * dx + dz * dz <= radius * radius + 1e-6) out.push([dx, dz]);
    }
  }
  return out;
}

function squareOffsets(radius: number): Offset[] {
  const out: Offset[] = [];
  for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) out.push([dx, dz]);
  return out;
}

// The grid's own coverage circles reach 0.35 tiles past their nominal radius.
const POLE_REACH = circleOffsets(POWER_LINE_RADIUS + 0.35);
const GENERATOR_REACH = circleOffsets(POWER_GENERATOR_RADIUS + 0.35);
const SPAN = circleOffsets(POWER_MAX_SPAN);

// ── Pipe layout ──────────────────────────────────────────────

/** How strongly a branch's reach counts against its length; the cheapest resulting network wins. */
const BRANCH_GREED = [1, 1.25, 1.6] as const;

/**
 * Plans the fewest pipes that bring every target within reach of a live network.
 *
 * Grows the network one branch at a time, always taking the branch that serves the most new
 * targets for its cost, then removes every pipe the rest can do without. Returns the cells to
 * lay, each joined to the network by those before it, and the targets no pipe can get to.
 */
function layoutPipes(
  size: number,
  live: readonly number[],
  costs: Float64Array,
  targets: readonly (readonly number[])[],
  reach: readonly Offset[],
): { cells: number[]; stranded: number[] } {
  // Which targets a pipe in each cell would serve.
  const serves: number[][] = Array.from({ length: size * size }, () => []);
  targets.forEach((footprint, t) => {
    for (const cell of footprint) {
      const x = Math.floor(cell / size), z = cell % size;
      for (const [dx, dz] of reach) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const near = serves[nx * size + nz];
        if (near[near.length - 1] !== t) near.push(t);
      }
    }
  });

  let best: { cells: number[]; stranded: number[]; cost: number } | null = null;
  for (const greed of BRANCH_GREED) {
    const network = new Map(live.map(c => [c, 0]));
    const laid: number[] = [];
    const servedBy = new Int32Array(targets.length);
    for (;;) {
      const route = bestBranch(size, network, costs, serves, servedBy, greed);
      if (!route) break;
      for (const c of route) {
        network.set(c, 0);
        laid.push(c);
        for (const t of serves[c]) servedBy[t]++;
      }
    }
    const kept = prunePipes(size, live, laid, costs, serves, servedBy);
    const cost = kept.reduce((sum, c) => sum + costs[c], 0);
    const stranded = targets.flatMap((_, t) => servedBy[t] ? [] : [t]);
    if (!best || cost < best.cost) best = { cells: kept, stranded, cost };
  }
  return best!;
}

/** The run of new cells that serves the most unserved targets for its cost, or null when none does. */
function bestBranch(
  size: number,
  network: ReadonlyMap<number, number>,
  costs: Float64Array,
  serves: readonly number[][],
  servedBy: Int32Array,
  greed: number,
): number[] | null {
  const { dist, prev } = searchField(size, network, CARDINAL, costs);
  const children = new Map<number, number[]>();
  for (let c = 0; c < prev.length; c++) {
    if (prev[c] < 0) continue;
    const siblings = children.get(prev[c]);
    if (siblings) siblings.push(c);
    else children.set(prev[c], [c]);
  }
  // Walk the shortest-path tree, keeping count of what the path down to here would serve.
  const hits = new Int32Array(servedBy.length);
  let gain = 0;
  let goal = -1;
  let goalScore = 0;
  const stack: number[] = [];
  for (const root of network.keys()) for (const c of children.get(root) ?? []) stack.push(c);
  while (stack.length) {
    const c = stack.pop()!;
    if (c < 0) {
      for (const t of serves[~c]) if (!servedBy[t] && --hits[t] === 0) gain--;
      continue;
    }
    for (const t of serves[c]) if (!servedBy[t] && hits[t]++ === 0) gain++;
    if (gain > 0) {
      const score = gain ** greed / Math.max(0.01, dist[c]);
      if (score > goalScore) {
        goalScore = score;
        goal = c;
      }
    }
    stack.push(~c);
    for (const child of children.get(c) ?? []) stack.push(child);
  }
  if (goal < 0) return null;
  const route: number[] = [];
  for (let c = goal; c >= 0 && !network.has(c); c = prev[c]) route.push(c);
  return route.reverse();
}

/** Drops pipes that serve nobody alone and that nothing depends on, and orders the rest from the source out. */
function prunePipes(
  size: number,
  live: readonly number[],
  laid: readonly number[],
  costs: Float64Array,
  serves: readonly number[][],
  servedBy: Int32Array,
): number[] {
  const rank = new Map(laid.map((c, i) => [c, i]));
  const sources = new Set(live);
  /** Cells still joined to a source without `missing`, earliest branches first. */
  const joined = (missing: number): number[] => {
    const seen = new Set<number>();
    const frontier: number[] = [];
    const visit = (cell: number) => {
      const x = Math.floor(cell / size), z = cell % size;
      for (const [dx, dz] of CARDINAL) {
        const nx = x + dx, nz = z + dz;
        const next = nx * size + nz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size || next === missing || seen.has(next) || !rank.has(next)) continue;
        seen.add(next);
        frontier.push(next);
      }
    };
    for (const c of sources) visit(c);
    const order: number[] = [];
    while (frontier.length) {
      let first = 0;
      if (missing < 0) for (let i = 1; i < frontier.length; i++) if (rank.get(frontier[i])! < rank.get(frontier[first])!) first = i;
      const [c] = frontier.splice(first, 1);
      order.push(c);
      visit(c);
    }
    return order;
  };

  for (let changed = true; changed;) {
    changed = false;
    for (const c of [...rank.keys()].reverse()) {
      if (costs[c] === 0 || serves[c].some(t => servedBy[t] < 2)) continue;
      if (joined(c).length < rank.size - 1) continue;
      rank.delete(c);
      for (const t of serves[c]) servedBy[t]--;
      changed = true;
    }
  }
  return joined(-1);
}

// ── Draft city ───────────────────────────────────────────────

interface OpenSite {
  /** Cells covered, the building's own position first. */
  cells: number[];
  position: Position;
  penalty: number;
}

/** A scratch copy of the city that the planner builds on, recording each action it takes. */
class Draft {
  readonly size: number;
  grid: Grid;
  buildings: PlacedBuilding[];
  actions: MaintenanceAction[] = [];
  spent = 0;
  limitedByBudget = false;
  clearedLots = 0;
  /** Water bought from neighbours, counting deals signed but not yet delivering. */
  imports: readonly WaterImport[];
  /** Lots this plan zones, which nothing else in it may build over. */
  readonly zoned = new Set<string>();
  private byId: Map<string, PlacedBuilding>;
  private nextId = 0;
  private cachedReport: UtilityGridReport | null = null;
  private terrainReport?: UtilityGridReport;
  private industryOf: PlacedBuilding[] | null = null;
  private industry = 0;

  constructor(readonly city: CityState, private budget: number, readonly suppliers?: readonly WaterSupplier[]) {
    this.size = city.grid.length;
    this.grid = city.grid.map(column => column.map(cell => ({ ...cell })));
    // Work already under way counts as finished, so a second run doesn't order it again.
    // Buildings already due to be retired are as good as gone, though their land is still taken.
    this.buildings = city.buildings.filter(b => b.retireAt === undefined).map(b => b.construction ? { ...b, construction: undefined } : b);
    this.byId = new Map(this.buildings.map(b => [b.id, b]));
    this.imports = suppliers
      ? suppliers.flatMap(s => s.current ? [{ cityId: s.cityId, cityName: s.name, direction: s.direction, price: s.price, ...s.current }] : [])
      : city.resources.waterImports ?? [];
  }

  /** Whether the town's era has this building. */
  allowed(type: BuildingType): boolean {
    return isBuildingAllowedInEra(type, this.city);
  }

  /** Industrial lots, built on or not. */
  industrialLots(): number {
    if (this.industryOf !== this.buildings) {
      this.industryOf = this.buildings;
      this.industry = this.buildings.filter(b => b.type === BuildingType.ZONE_INDUSTRIAL).length;
    }
    return this.industry;
  }

  state(): CityState {
    return {
      ...this.city, grid: this.grid, buildings: this.buildings,
      resources: { ...this.city.resources, waterImports: [...this.imports] },
    };
  }

  report(): UtilityGridReport {
    // Nothing the planner builds changes the terrain.
    this.cachedReport ??= this.withExports(evaluateCityUtilities(this.state(), this.terrainReport));
    return this.terrainReport = this.cachedReport;
  }

  /** Counts water promised to neighbouring towns as demand, so their supply is never planned away. */
  private withExports(report: UtilityGridReport): UtilityGridReport {
    const promised = (this.city.resources.utilityContracts ?? []).filter(c => c.entry && c.kind === 'water');
    if (!promised.length) return report;
    const { water } = report.networks;
    const demand = water.demand.slice();
    for (const { entry, amount } of promised) {
      const cid = this.waterNetworkAt(report, edgeCellPosition(entry!.direction, entry!.along, this.size));
      if (cid !== undefined) demand[cid] += amount;
    }
    return { ...report, networks: { ...report.networks, water: { ...water, demand } } };
  }

  waterNetworkAt(report: UtilityGridReport, { x, z }: Position): number | undefined {
    const { waterPipeId, buildingId } = this.grid[x][z];
    const { componentOf } = report.networks.water;
    return componentOf.get(waterPipeId ?? '') ?? componentOf.get(buildingId ?? '');
  }

  /** Signs a water deal with a neighbour, or raises the one already held, to `amount` m³ per tick. */
  signImport(category: MaintenanceCategory, supplier: WaterSupplier, along: number, amount: number): boolean {
    const { cityId, name: cityName, direction, price } = supplier;
    const pipes = this.imports.some(i => i.cityId === cityId) ? 0 : supplier.pipeCost[along];
    if (!this.afford(pipes)) return false;
    amount = Math.ceil(amount * 1e4) / 1e4;
    this.imports = [...this.imports.filter(i => i.cityId !== cityId), { cityId, cityName, direction, along, amount, price }];
    // One deal per town, however many times it was raised.
    const earlier = this.actions.find(a => a.kind === 'import' && a.cityId === cityId)?.cost ?? 0;
    this.actions = this.actions.filter(a => a.kind !== 'import' || a.cityId !== cityId);
    this.spent -= earlier;
    this.record({
      kind: 'import', category, buildingId: `import-${cityId}`, type: BuildingType.UTILITY_WATER_PIPE,
      cityId, cityName, along, amount, price, cost: earlier + pipes,
    });
    return true;
  }

  get(id: string | null | undefined): PlacedBuilding | undefined {
    return id ? this.byId.get(id) : undefined;
  }

  remaining(): number {
    return this.budget - this.spent;
  }

  afford(cost: number): boolean {
    if (this.spent + cost <= this.budget) return true;
    this.limitedByBudget = true;
    return false;
  }

  /** Runs `work` with at most `share` to spend, and returns whether that held it back. */
  within(share: number, work: () => void): boolean {
    const { budget, limitedByBudget } = this;
    this.budget = Math.min(budget, this.spent + share);
    this.limitedByBudget = false;
    work();
    const heldBack = this.limitedByBudget;
    this.budget = budget;
    this.limitedByBudget = limitedByBudget;
    return heldBack;
  }

  /** What `work` would spend if money were no object. Nothing it does is kept. */
  quote(work: () => void): number {
    const { budget, limitedByBudget, spent } = this;
    let cost = 0;
    this.budget = Infinity;
    this.attempt(() => {
      work();
      cost = this.spent - spent;
      return false;
    });
    this.budget = budget;
    this.limitedByBudget = limitedByBudget;
    return cost;
  }

  /** Runs `work`; if it returns false everything it did is undone. */
  attempt(work: () => boolean): boolean {
    const saved = {
      grid: this.grid.map(column => column.map(cell => ({ ...cell }))),
      buildings: this.buildings.slice(),
      actions: this.actions.slice(),
      spent: this.spent,
      clearedLots: this.clearedLots,
      imports: this.imports,
      report: this.cachedReport,
    };
    if (work()) return true;
    this.grid = saved.grid;
    this.buildings = saved.buildings;
    this.byId = new Map(this.buildings.map(b => [b.id, b]));
    this.actions = saved.actions;
    this.spent = saved.spent;
    this.clearedLots = saved.clearedLots;
    this.imports = saved.imports;
    this.cachedReport = saved.report;
    for (const id of this.zoned) if (!this.byId.has(id)) this.zoned.delete(id);
    return false;
  }

  place(
    category: MaintenanceCategory, type: BuildingType, cell: number,
    { density, orientation }: { density?: ZoneDensity; orientation?: RoadOrientation } = {},
  ): PlacedBuilding | null {
    const position = { x: Math.floor(cell / this.size), z: cell % this.size };
    const { cost } = BUILDING_DEFS[type];
    if (!this.allowed(type) || !this.afford(cost)) return null;
    if (!canPlaceBuilding(this.grid, position, type, this.city.resources, true, this.buildings, density, orientation).valid) return null;

    const building: PlacedBuilding = {
      id: `plan-${this.nextId++}`, type, position, placedBy: this.city.ownerId, placedAt: this.city.tick,
      ...(isZone(type) ? { developmentLevel: 0, density: density ?? ZoneDensity.MEDIUM } : {}),
      ...(orientation ? { orientation } : {}),
    };
    if (!isUtilityConduit(type)) {
      const replaced = new Set(this.footprint(building).map(c => this.surfaceId(c)));
      for (const id of replaced) {
        const lot = this.get(id);
        if (!lot) continue;
        clearGridBuilding(this.grid, lot);
        this.buildings = this.buildings.filter(b => b !== lot);
        this.byId.delete(lot.id);
        // A lot this plan zoned (a street's link may cross one) is simply not zoned after all.
        const zoning = this.actions.find(a => a.kind === 'place' && a.buildingId === lot.id);
        if (zoning) {
          this.actions = this.actions.filter(a => a !== zoning);
          this.spent -= zoning.cost;
          this.zoned.delete(lot.id);
        } else this.clearedLots++;
      }
    }
    setGridBuilding(this.grid, building);
    this.buildings.push(building);
    this.byId.set(building.id, building);
    this.record({
      kind: 'place', category, buildingId: building.id, type, position, cost,
      ...(isZone(type) ? { density: building.density } : {}), ...(orientation ? { orientation } : {}),
    });
    if (isZone(type)) this.zoned.add(building.id);
    return building;
  }

  upgrade(category: MaintenanceCategory, building: PlacedBuilding): boolean {
    const tier = getNextUpgradeTier(building);
    if (!tier) return false;
    const cost = getUpgradeTierCost(building.type, tier.tier);
    if (!this.afford(cost)) return false;
    this.swap(building, { ...building, upgradeLevel: tier.tier });
    this.record({ kind: 'upgrade', category, buildingId: building.id, type: building.type, tier: tier.tier, cost });
    return true;
  }

  /**
   * Does without a building. Whatever this plan was going to spend on it is called off, and if
   * it already stands it is taken down. Its land stays taken, since it runs until its
   * replacement does.
   */
  retire(category: MaintenanceCategory, building: PlacedBuilding): void {
    const calledOff = this.actions.filter(a => a.buildingId === building.id);
    this.actions = this.actions.filter(a => a.buildingId !== building.id);
    this.spent -= calledOff.reduce((sum, a) => sum + a.cost, 0);
    this.buildings = this.buildings.filter(b => b.id !== building.id);
    this.byId.delete(building.id);
    this.cachedReport = null;

    const standing = this.city.buildings.find(b => b.id === building.id);
    if (standing) {
      const refund = Math.floor(getBuildingTotalInvestedCost(standing) / 2);
      this.record({ kind: 'retire', category, buildingId: building.id, type: building.type, cost: 0, refund });
      return;
    }
    // Never built, so the empty lots it would have replaced are still there.
    clearGridBuilding(this.grid, building);
    const kept = new Set(this.footprint(building)
      .map(c => this.city.grid[Math.floor(c / this.size)][c % this.size].buildingId));
    for (const lot of this.city.buildings) {
      if (!kept.has(lot.id)) continue;
      setGridBuilding(this.grid, lot);
      this.buildings.push(lot);
      this.byId.set(lot.id, lot);
      this.clearedLots--;
    }
  }

  /** Moves a fully grown lot up to the next density. */
  densify(category: MaintenanceCategory, building: PlacedBuilding): boolean {
    const density = getNextZoneDensity(building);
    if (!density) return false;
    const cost = getDensifyCost(building, density);
    if (!this.afford(cost)) return false;
    this.swap(building, { ...building, density, developmentLevel: DENSIFIED_ZONE_LEVEL });
    this.record({ kind: 'densify', category, buildingId: building.id, type: building.type, density, cost });
    return true;
  }

  raisePump(category: MaintenanceCategory, building: PlacedBuilding): boolean {
    const level = getEffectivePumpLevel(building) + 1;
    this.swap(building, { ...building, pumpLevel: level });
    this.record({ kind: 'pump', category, buildingId: building.id, type: building.type, level, cost: 0 });
    return true;
  }

  footprint(b: Pick<PlacedBuilding, 'type' | 'position' | 'orientation'>): number[] {
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    const cells: number[] = [];
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (x >= 0 && z >= 0 && x < this.size && z < this.size) cells.push(x * this.size + z);
      }
    }
    return cells;
  }

  cell(index: number) {
    return this.grid[Math.floor(index / this.size)][index % this.size];
  }

  surface(index: number): PlacedBuilding | undefined {
    return this.get(this.surfaceId(index));
  }

  /** Every cell `offsets` reaches from `cells`. */
  spread(cells: Iterable<number>, offsets: readonly Offset[]): Uint8Array {
    const mask = new Uint8Array(this.size * this.size);
    for (const c of cells) this.stamp(mask, c, offsets);
    return mask;
  }

  stamp(mask: Uint8Array, cell: number, offsets: readonly Offset[]): void {
    const x = Math.floor(cell / this.size), z = cell % this.size;
    for (const [dx, dz] of offsets) {
      const nx = x + dx, nz = z + dz;
      if (nx >= 0 && nz >= 0 && nx < this.size && nz < this.size) mask[nx * this.size + nz] = 1;
    }
  }

  /** The open site with the lowest score, or -1. */
  findSite(type: BuildingType, score: (cells: number[], position: Position) => number): number {
    let best = -1;
    let bestScore = Infinity;
    for (const site of this.openSites(type)) {
      const total = score(site.cells, site.position) + site.penalty;
      if (total < bestScore) {
        best = site.cells[0];
        bestScore = total;
      }
    }
    return best;
  }

  /**
   * Everywhere a building fits. Only vacant land and empty zoned lots qualify (lots at a
   * penalty): nothing that has grown is ever cleared.
   */
  openSites(type: BuildingType, needsRoad = false): OpenSite[] {
    if (!this.allowed(type)) return [];
    const { w, d } = getEffectiveSize(type);
    const sites: OpenSite[] = [];
    for (let x = 0; x + w <= this.size; x++) {
      for (let z = 0; z + d <= this.size; z++) {
        const cells: number[] = [];
        let lots = 0;
        let open = true;
        for (let cx = x; cx < x + w && open; cx++) {
          for (let cz = z; cz < z + d; cz++) {
            const cell = this.grid[cx][cz];
            const occupant = this.get(cell.buildingId);
            const emptyLot = occupant !== undefined && isZone(occupant.type) && !occupant.developmentLevel
              && !this.zoned.has(occupant.id);
            if (cell.terrain || cell.railId || (cell.buildingId && !emptyLot)) {
              open = false;
              break;
            }
            if (emptyLot) lots++;
            cells.push(cx * this.size + cz);
          }
        }
        if (!open) continue;
        const onRoad = this.touchesRoad(x, z, w, d);
        if (needsRoad && !onRoad) continue;
        if (!canPlaceBuilding(this.grid, { x, z }, type, this.city.resources, true, this.buildings).valid) continue;
        sites.push({ cells, position: { x, z }, penalty: lots * 3 + (onRoad ? 0 : 2) });
      }
    }
    return sites;
  }

  private touchesRoad(x: number, z: number, w: number, d: number): boolean {
    const road = (cx: number, cz: number) => {
      const b = this.get(this.grid[cx]?.[cz]?.buildingId);
      return b !== undefined && isRoadDrivable(b.type) && !isRoundabout(b.type);
    };
    for (let i = 0; i < w; i++) if (road(x + i, z - 1) || road(x + i, z + d)) return true;
    for (let i = 0; i < d; i++) if (road(x - 1, z + i) || road(x + w, z + i)) return true;
    return false;
  }

  private surfaceId(index: number): string | null {
    return this.cell(index).buildingId;
  }

  private swap(old: PlacedBuilding, next: PlacedBuilding): void {
    this.buildings = this.buildings.map(b => b.id === old.id ? next : b);
    this.byId.set(next.id, next);
  }

  private record(action: MaintenanceAction): void {
    this.actions.push(action);
    this.spent += action.cost;
    this.cachedReport = null;
  }
}

// ── Planner ──────────────────────────────────────────────────

interface Option {
  gain: number;
  /** What it can be turned up to later, if more than `gain`. */
  potential?: number;
  price: number;
  /** Money to pay now, without the upkeep and drawbacks that `price` counts too. */
  cost?: number;
  /** Can't be repeated: an upgrade or pump setting rather than a new building. */
  once?: true;
  run: () => boolean;
}

/** Price of owning something for a while, not just buying it. */
function ownershipPrice(type: BuildingType): number {
  const { cost, effects, size } = BUILDING_DEFS[type];
  return cost + LAND_PRICE * size.w * size.d + UPKEEP_HORIZON * (effects.maintenance ?? 0)
    + HAPPINESS_PRICE * Math.max(0, -(effects.happiness ?? 0))
    + MW_PRICE * (effects.powerDemandMW ?? 0) + fuelPrice(type);
}

/** Fuel a plant burns over the same while, running at the load networks are built for. */
function fuelPrice(type: BuildingType): number {
  const perMW = type === BuildingType.ENERGY_DIESEL_GENERATOR ? FUEL_COST.diesel
    : type === BuildingType.ENERGY_COAL_PLANT ? FUEL_COST.coal
    : type === BuildingType.ENERGY_NUCLEAR_PLANT ? FUEL_COST.nuclear : 0;
  return UPKEEP_HORIZON * perMW * LOAD_TARGET * (BUILDING_DEFS[type].effects.powerGenerationMW ?? 0);
}

/** What taking a building down gives back over the same while: money, land, upkeep and cleaner air. */
function releasedWorth(b: PlacedBuilding): number {
  const { effects, size } = BUILDING_DEFS[b.type];
  return Math.floor(getBuildingTotalInvestedCost(b) / 2) + LAND_PRICE * size.w * size.d
    + UPKEEP_HORIZON * getBuildingMaintenance(b) + fuelPrice(b.type)
    + HAPPINESS_PRICE * Math.max(0, -(effects.happiness ?? 0))
    + (b.type === BuildingType.ENERGY_COAL_PLANT ? CLEAN_AIR_WORTH : 0);
}

function upgradeCost(b: PlacedBuilding): number {
  const tier = getNextUpgradeTier(b);
  return tier ? getUpgradeTierCost(b.type, tier.tier) : Infinity;
}

function upgradePrice(b: PlacedBuilding): number {
  return upgradeCost(b) + UPKEEP_HORIZON * 0.3 * (BUILDING_DEFS[b.type].effects.maintenance ?? 0);
}

class Planner {
  readonly notes: MaintenancePlan['notes'] = {};
  private readonly industrialLots: number;
  private readonly sewagePlots = new Set<number>();
  private powerCanWait = false;
  /** How much more budget a big plant would have taken, where one was wanted. */
  private bigPlantShortfall = 0;
  /** Pipe layouts are slow to work out, and planning on a tight budget asks for the same ones again. */
  private readonly layouts = new Map<string, ReturnType<typeof layoutPipes>>();

  constructor(private readonly draft: Draft, private readonly selected: ReadonlySet<MaintenanceCategory>, private readonly modernizing: boolean, private readonly budget: number) {
    this.industrialLots = draft.industrialLots();
  }

  run(): void {
    if (this.selected.has('sewage')) this.reserveSewagePlots();
    this.planUtilities();
    // Each service gets its share first, so one can't use up what the others need.
    const services = SERVICE_PLANS.filter(plan => this.selected.has(plan.category));
    const heldBack = services.filter((plan, i) =>
      this.draft.within(this.draft.remaining() / (services.length - i), () => this.planService(plan)));
    for (const plan of heldBack) this.planService(plan);
    // After the services, which need roadside land more than any one lot does.
    if (this.selected.has('zoning')) this.zoneNewLand();
    // Before replacing plants, so the new ones are sized for the denser city.
    if (this.selected.has('zones')) this.planZones();
    if (this.modernizing) this.modernize();
    const small = this.draft.actions.filter(a =>
      a.kind === 'place' && a.category === 'power' && isGeneratorBuilding(a.type) && a.type !== BIG_PLANT);
    if (this.bigPlantShortfall > 0 && small.length >= MANY_SMALL_PLANTS
      && this.draft.report().networks.power.demand.some((_, cid) => this.needsBigPlant(cid))
      && this.draft.openSites(BIG_PLANT).length) {
      const enough = Math.ceil((this.budget + this.bigPlantShortfall) / 1e8) / 10;
      this.note('power', `With ${getCurrencySymbol()}${enough} billion or more to spend, this could start on a ${BUILDING_DEFS[BIG_PLANT].label} instead of small plants`);
    }
    const dirty = this.draft.actions.find(a => a.kind !== 'retire'
      && (a.type === BuildingType.ENERGY_COAL_PLANT || a.type === BuildingType.ENERGY_DIESEL_GENERATOR));
    if (dirty && GENERATOR_TIERS[0].some(type => this.draft.allowed(type))) this.note(dirty.category, `Cleaner power did not fit the budget or the land, so this uses ${dirty.type === BuildingType.ENERGY_COAL_PLANT ? 'coal' : 'diesel'}`);
  }

  /**
   * Power, water and sewage. When there isn't the money for all of it, power leaves enough for
   * the water and sewage work, or half the budget if that is less, rather than starving them.
   */
  private planUtilities(): void {
    const { draft } = this;
    const power = () => {
      if (!this.selected.has('power')) return;
      this.connectPower('power', this.powerTargets());
      this.growPower('power');
    };
    const pipes = () => {
      // Both networks reach everyone before either gets more capacity.
      const systems = [WATER, SEWAGE].filter(system => this.selected.has(system.category));
      for (const system of systems) this.extendPipes(system, system.category, this.pipeTargets(system));
      for (const system of systems) this.growPipes(system, system.category);
    };
    const all = () => { power(); pipes(); };
    if (!this.selected.has('power') || !(this.selected.has('water') || this.selected.has('sewage'))) return all();

    const notes = { ...this.notes };
    if (draft.attempt(() => !draft.within(Infinity, power) && !draft.within(Infinity, pipes))) return;
    this.restoreNotes(notes);

    // Pumps are served before homes, so they are worth boosting even while power is short.
    this.powerCanWait = true;
    const money = draft.remaining();
    const reserve = draft.quote(pipes);
    this.restoreNotes(notes);
    draft.within(Math.max(money / 2, money - reserve), power);
    pipes();
    this.powerCanWait = false;
    power();
    draft.limitedByBudget = true;
  }

  private restoreNotes(notes: MaintenancePlan['notes']): void {
    for (const category of MAINTENANCE_CATEGORIES) delete this.notes[category];
    Object.assign(this.notes, notes);
  }

  private note(category: MaintenanceCategory, text: string): void {
    this.notes[category] ??= text;
  }

  /**
   * Takes the option with the lowest price for what the city will use of it: `need` now, and
   * up to `horizon` as it grows.
   */
  private choose(options: Option[], need: number, horizon: number): boolean {
    const total = (o: Option) => o.price / Math.min(o.potential ?? o.gain, Math.max(need, horizon));
    const ranked = options.filter(o => o.gain > 0 && Number.isFinite(o.price)).sort((a, b) => total(a) - total(b));
    return ranked.some(option => this.draft.attempt(option.run));
  }

  /**
   * Takes from the cleanest tier that can meet the whole need with the money left. If none can,
   * the cleanest that can be built at all does what it can.
   */
  private chooseCleanest(tiers: Option[][], need: number, horizon: number): boolean {
    const money = this.draft.remaining();
    const split = tiers.map(options => {
      // Safe options leave enough money to meet the rest of the need from the same tier.
      const safe = options.filter(o => {
        if (o.gain <= 0 || o.cost! > money) return false;
        if (o.gain > 2 * need && o.cost! > money * INVEST_SHARE) return false;
        const rest = Math.max(0, need - o.gain);
        return rest === 0 || options.some(r => !r.once && o.cost! + Math.ceil(rest / r.gain) * r.cost! <= money);
      });
      return { safe, all: options };
    });
    // Without the money to meet the need, what counts is how far the money goes.
    return split.some(({ safe }) => this.choose(safe, need, horizon))
      || split.some(({ all }) => this.choose(all.map(o => ({ ...o, price: o.cost! })), 0, Infinity));
  }

  // ── Power ──

  /** Every lot and consumer that should have electricity. Street lamps go without. */
  private powerTargets(): Set<string> {
    return new Set(this.draft.buildings.filter(b =>
      isZone(b.type) || (!isRoad(b.type) && !isRailTrack(b.type) && getBuildingUtilityProfile(b).powerDemandMW > 0),
    ).map(b => b.id));
  }

  private unserved(ids: ReadonlySet<string>, flag: number): PlacedBuilding[] {
    const { cellFlags } = this.draft.report();
    return this.draft.buildings.filter(b => ids.has(b.id) && !this.draft.footprint(b).some(c => cellFlags[c] & flag));
  }

  private poleCosts(): Float64Array {
    const costs = new Float64Array(this.draft.size ** 2);
    for (let i = 0; i < costs.length; i++) {
      const cell = this.draft.cell(i);
      const surface = this.draft.get(cell.buildingId);
      costs[i] = cell.powerLineId || (surface && isGeneratorBuilding(surface.type)) || surface?.type === BuildingType.ENERGY_SUBSTATION ? 0
        : cell.terrain === 'water' && !(surface && isRoad(surface.type)) ? Infinity
          : 10 + (surface ? (isRoad(surface.type) ? 1 : 5) : 0) + (cell.railId ? 5 : 0);
    }
    return costs;
  }

  /** Where a pole line can start from electricity grid `cid` (or any live grid). */
  private powerSources(costs: Float64Array, cid?: number): Map<number, number> {
    const { draft } = this;
    const report = draft.report();
    const sources = new Map<number, number>();
    const liveDistrict: number[] = [];
    const { capacity, componentOf } = report.networks.power;
    for (const b of draft.buildings) {
      const own = componentOf.get(b.id);
      if (own !== undefined) {
        if (capacity[own] > 0 && (cid === undefined || own === cid)) for (const c of draft.footprint(b)) sources.set(c, 0);
      } else if (conductsDistrictPower(b.type)) {
        const sub = report.buildings.get(b.id)?.subgridId ?? null;
        if (sub !== null && (cid === undefined || sub === cid)) liveDistrict.push(...draft.footprint(b));
      }
    }
    // A pole standing close to a live district picks up its electricity.
    draft.spread(liveDistrict, POLE_REACH).forEach((near, c) => {
      if (near && !sources.has(c) && Number.isFinite(costs[c])) sources.set(c, costs[c]);
    });
    return sources;
  }

  private connectPower(category: MaintenanceCategory, ids: ReadonlySet<string>): boolean {
    const { draft } = this;
    const given = new Set<string>();
    for (let step = 0; step < MAX_STEPS; step++) {
      const targets = this.unserved(ids, CELL_FLAG_POWER).filter(b => !given.has(b.id));
      if (!targets.length) break;
      const costs = this.poleCosts();
      const sources = this.powerSources(costs);
      if (!sources.size) {
        if (this.buildFirstGenerator(category, targets)) continue;
        if (!draft.limitedByBudget) this.note(category, 'No free land for a power plant');
        return false;
      }
      const { dist, prev } = searchField(draft.size, sources, SPAN, costs);
      const goal = nearest(draft.spread(targets.flatMap(b => draft.footprint(b)), POLE_REACH), dist);
      if (goal < 0) {
        this.note(category, 'Some lots are too far across water for a power line');
        return false;
      }
      if (!draft.attempt(() => this.layPath(category, BuildingType.UTILITY_POWER_LINE, goal, prev, c => costs[c] === 0))) return false;
      // Never retry a lot that its own line failed to reach.
      const left = this.unserved(ids, CELL_FLAG_POWER);
      if (left.length >= targets.length + given.size) for (const b of left) given.add(b.id);
    }
    return this.unserved(ids, CELL_FLAG_POWER).length === 0;
  }

  /** Places the cells of a route that don't already carry this conduit. */
  private layPath(category: MaintenanceCategory, type: BuildingType, goal: number, prev: Int32Array, existing: (cell: number) => boolean): boolean {
    const route: number[] = [];
    for (let c = goal; c >= 0; c = prev[c]) if (!existing(c)) route.push(c);
    if (!this.draft.afford(route.length * BUILDING_DEFS[type].cost)) return false;
    return route.reverse().every(c => this.draft.place(category, type, c) !== null);
  }

  /** Whether a grid uses enough, beyond what its big plants supply, to be worth another. */
  private needsBigPlant(cid: number): boolean {
    if (!this.draft.allowed(BIG_PLANT)) return false;
    const { demand, componentOf } = this.draft.report().networks.power;
    const output = BUILDING_DEFS[BIG_PLANT].effects.powerGenerationMW!;
    const supplied = this.draft.buildings
      .filter(b => b.type === BIG_PLANT && componentOf.get(b.id) === cid)
      .reduce((sum, b) => sum + output * getUpgradeOutputMultiplier(b), 0);
    return demand[cid] - supplied >= output * BIG_PLANT_USE;
  }

  /** Whether a big plant leaves enough money for the rest of the work. Notes what is missing if not. */
  private canFundBigPlant(): boolean {
    const { draft } = this;
    const short = BUILDING_DEFS[BIG_PLANT].cost / INVEST_SHARE - draft.remaining();
    if (short <= 0) return true;
    // The big plant would have been bought instead of the small ones, not on top of them.
    const instead = draft.actions.filter(a => isGeneratorBuilding(a.type)).reduce((sum, a) => sum + a.cost, 0);
    this.bigPlantShortfall = Math.max(this.bigPlantShortfall, short - instead);
    return false;
  }

  private buildFirstGenerator(category: MaintenanceCategory, targets: PlacedBuilding[]): boolean {
    const { draft } = this;
    const demand = draft.buildings.reduce((sum, b) => sum + getBuildingUtilityProfile(b).powerDemandMW, 0);
    const near = draft.spread(targets.flatMap(b => draft.footprint(b)), GENERATOR_REACH);
    const center = centroid(targets);
    const build = (type: BuildingType) => {
      const site = draft.findSite(type, (cells, p) =>
        (cells.some(c => near[c]) ? 0 : 100) + Math.hypot(p.x - center.x, p.z - center.z) + this.siting(type, cells, p));
      return site >= 0 && draft.place(category, type, site) !== null;
    };
    if (draft.allowed(BIG_PLANT) && demand >= BUILDING_DEFS[BIG_PLANT].effects.powerGenerationMW! * BIG_PLANT_USE
      && this.canFundBigPlant() && draft.attempt(() => build(BIG_PLANT))) return true;
    return this.chooseCleanest(GENERATOR_TIERS.map(types => types.map(type => ({
      gain: BUILDING_DEFS[type].effects.powerGenerationMW!,
      price: ownershipPrice(type),
      cost: BUILDING_DEFS[type].cost,
      run: () => build(type),
    }))), Math.max(0.1, demand / LOAD_TARGET), 0);
  }

  /** Adds generation to every overloaded grid. */
  private growPower(category: MaintenanceCategory): boolean {
    const { draft } = this;
    for (let step = 0; step < MAX_POWER_STEPS; step++) {
      const { capacity, demand, componentOf } = draft.report().networks.power;
      const cid = capacity.findIndex((mw, i) => mw > 0 && demand[i] > mw * LOAD_TRIGGER);
      if (cid < 0) return true;
      if (this.needsBigPlant(cid) && this.canFundBigPlant()
        && draft.attempt(() => this.addGenerator(category, BIG_PLANT, cid))) continue;
      const tiers = GENERATOR_TIERS.map(types => {
        const options: Option[] = draft.buildings
          .filter(b => componentOf.get(b.id) === cid && types.includes(b.type))
          .map(b => ({
            gain: upgradeGain(b, BUILDING_DEFS[b.type].effects.powerGenerationMW!),
            price: upgradePrice(b),
            cost: upgradeCost(b),
            once: true,
            run: () => draft.upgrade(category, b),
          }));
        for (const type of types) {
          options.push({
            gain: BUILDING_DEFS[type].effects.powerGenerationMW!,
            price: ownershipPrice(type) * this.sprawl(type, componentOf, cid),
            cost: BUILDING_DEFS[type].cost,
            run: () => this.addGenerator(category, type, cid),
          });
        }
        return options;
      });
      if (!this.chooseCleanest(tiers, demand[cid] / LOAD_TARGET - capacity[cid], demand[cid] * GROWTH_HORIZON)) {
        if (!draft.limitedByBudget) this.note(category, 'No free land for another power plant');
        return false;
      }
    }
    return false;
  }

  /** How much dearer another building of a kind gets with those the network already has. */
  private sprawl(type: BuildingType, componentOf: ReadonlyMap<string, number>, cid: number): number {
    return 1 + SPRAWL_PENALTY * this.draft.buildings.filter(b => b.type === type && componentOf.get(b.id) === cid).length;
  }

  private addGenerator(category: MaintenanceCategory, type: BuildingType, cid: number): boolean {
    const { draft } = this;
    const costs = this.poleCosts();
    const field = searchField(draft.size, this.powerSources(costs, cid), SPAN, costs);
    const site = draft.findSite(type, (cells, p) => Math.min(...cells.map(c => field.dist[c])) + this.siting(type, cells, p));
    if (site < 0 || !Number.isFinite(Math.min(...draft.footprint({ type, position: { x: Math.floor(site / draft.size), z: site % draft.size } }).map(c => field.dist[c])))) return false;
    const anchor = draft.buildings.find(b => draft.report().networks.power.componentOf.get(b.id) === cid)!;
    const plant = draft.place(category, type, site);
    if (!plant) return false;

    const joined = () => {
      const { componentOf } = draft.report().networks.power;
      return componentOf.get(plant.id) === componentOf.get(anchor.id);
    };
    if (joined()) return true;
    // Too far to join by itself: run poles from the grid to within one span of the plant.
    const goal = nearest(draft.spread(draft.footprint(plant), SPAN), field.dist);
    return goal >= 0
      && this.layPath(category, BuildingType.UTILITY_POWER_LINE, goal, field.prev, c => costs[c] === 0)
      && joined();
  }

  /** Sewage works are sited after power plants, so plots by industry are set aside for them first. */
  private reserveSewagePlots(): void {
    const { draft } = this;
    for (const type of [BuildingType.WATER_SEWAGE_PLANT, BuildingType.SEWAGE_PUMP_STATION]) {
      const plots = draft.openSites(type)
        .map(site => ({ cells: site.cells, score: this.siting(type, site.cells, site.position) + site.penalty }))
        .filter(plot => plot.score < 0)
        .sort((a, b) => a.score - b.score);
      let found = 0;
      for (const { cells } of plots) {
        if (cells.some(c => this.sewagePlots.has(c))) continue;
        for (const c of cells) this.sewagePlots.add(c);
        if (++found === SEWAGE_PLOTS) break;
      }
      if (found) return;
    }
  }

  /** Puts power plants and anything that pollutes in or beside industrial zones, and away from homes. */
  private siting(type: BuildingType, cells: readonly number[], p: Position): number {
    if (!isGeneratorBuilding(type) && (BUILDING_DEFS[type].effects.happiness ?? 0) >= 0) return 0;
    const { draft } = this;
    const industrial = (cell: number) => draft.surface(cell)?.type === BuildingType.ZONE_INDUSTRIAL;
    const taken = cells.filter(industrial).length;
    const held = isGeneratorBuilding(type) ? this.sewagePlots : null;
    if (held && cells.some(c => held.has(c))) return 2 * INDUSTRIAL_WORTH;
    const spoken = held ? [...held].filter(industrial).length : 0;
    let worth = 0;
    if (taken && draft.industrialLots() - taken - spoken >= this.industrialLots * INDUSTRY_KEPT) {
      worth = INDUSTRIAL_WORTH * taken / cells.length;
    } else if (taken) {
      worth = -INDUSTRIAL_WORTH;
    }
    if (worth >= 0 && worth < BESIDE_INDUSTRY_WORTH) {
      const own = new Set(cells);
      const beside = cells.some(c => {
        const x = Math.floor(c / draft.size), z = c % draft.size;
        // Two tiles out, so across the street counts.
        return CARDINAL.some(([dx, dz]) => [1, 2].some(k => {
          const nx = x + dx * k, nz = z + dz * k;
          const next = nx * draft.size + nz;
          return nx >= 0 && nz >= 0 && nx < draft.size && nz < draft.size && !own.has(next) && industrial(next);
        }));
      });
      if (beside) worth = BESIDE_INDUSTRY_WORTH;
    }
    return this.nuisance(type, p) - worth;
  }

  /** Keeps smokestacks and treatment works away from homes where there's a choice. */
  private nuisance(type: BuildingType, p: Position): number {
    if ((BUILDING_DEFS[type].effects.happiness ?? 0) >= 0) return 0;
    const reach = 4;
    const { w, d } = getEffectiveSize(type);
    let homes = 0;
    for (let x = Math.max(0, p.x - reach); x < Math.min(this.draft.size, p.x + w + reach); x++) {
      for (let z = Math.max(0, p.z - reach); z < Math.min(this.draft.size, p.z + d + reach); z++) {
        if (this.draft.get(this.draft.grid[x][z].buildingId)?.type === BuildingType.ZONE_RESIDENTIAL) homes++;
      }
    }
    return Math.min(8, homes * 0.5);
  }

  // ── Water & sewage ──

  private pipeTargets(system: PipeSystem): Set<string> {
    return new Set(this.draft.buildings.filter(b => isZone(b.type) || system.demand(b) > 0).map(b => b.id));
  }

  private pipeCosts(system: PipeSystem): Float64Array {
    const costs = new Float64Array(this.draft.size ** 2);
    for (let i = 0; i < costs.length; i++) {
      const cell = this.draft.cell(i);
      const surface = this.draft.get(cell.buildingId);
      costs[i] = cell[system.slot] || (surface && system.isFacility(surface.type)) ? 0
        : cell.terrain === 'water' ? Infinity
          : surface && isRoad(surface.type) ? 4 : 5;
    }
    return costs;
  }

  private liveCells(system: PipeSystem, cid?: number): number[] {
    const { capacity, componentOf } = system.network(this.draft.report());
    return this.draft.buildings.flatMap(b => {
      const own = componentOf.get(b.id);
      return own !== undefined && capacity[own] > 0 && (cid === undefined || own === cid) ? this.draft.footprint(b) : [];
    });
  }

  /** Runs pipes from working networks until every given building is in reach. */
  private extendPipes(system: PipeSystem, category: MaintenanceCategory, ids: ReadonlySet<string>, mayFound = true): boolean {
    const { draft } = this;
    const useAqueductCanals = system.category === 'water'
      && Boolean(draft.city.eraRules?.aqueducts)
      && draft.allowed(BuildingType.UTILITY_WATER_CANAL);
    for (let round = 0; round < MAX_STEPS; round++) {
      let targets = this.unserved(ids, system.flag);
      if (!targets.length) return true;
      const before = targets.length;
      const live = this.liveCells(system);
      if (live.length) {
        // In aqueduct eras, lay a Main Aqueduct trunk first if none exists yet, then splinter Side Canals.
        const hasMainTrunk = useAqueductCanals && draft.buildings.some(b => b.type === BuildingType.UTILITY_WATER_PIPE);
        const conduitType = useAqueductCanals && hasMainTrunk ? BuildingType.UTILITY_WATER_CANAL : system.pipe;
        const effectiveRadius = useAqueductCanals
          ? (hasMainTrunk ? WATER_CANAL_RADIUS : AQUEDUCT_TRUNK_RADIUS)
          : system.radius;
        const reach = squareOffsets(effectiveRadius);
        const costs = this.pipeCosts(system);
        const footprints = targets.map(b => draft.footprint(b));
        const key = [system.category, conduitType, effectiveRadius, live.join(), costs.join(), footprints.join(';')].join('|');
        const layout = this.layouts.get(key) ?? layoutPipes(draft.size, live, costs, footprints, reach);
        this.layouts.set(key, layout);
        const { cells, stranded } = layout;
        // Laid from the source out, so stopping at the budget still leaves working pipes.
        for (const c of cells) {
          if (costs[c] > 0 && !draft.place(category, conduitType, c)) return false;
        }
        targets = stranded.map(t => targets[t]);
      }

      if (targets.length) {
        if (!mayFound) return false;
        if (!draft.attempt(() => this.foundNetwork(system, category, targets))) {
          if (!draft.limitedByBudget) this.note(category, system.noSite + this.noDeal(system));
          return false;
        }
      } else if (this.unserved(ids, system.flag).length >= before) {
        return false;
      }
    }
    return false;
  }

  /** Builds a working water source or treatment site within pipe reach of `targets`. */
  private foundNetwork(system: PipeSystem, category: MaintenanceCategory, targets: PlacedBuilding[]): boolean {
    const { draft } = this;
    const costs = this.pipeCosts(system);
    const search = (buildings: PlacedBuilding[]) =>
      searchField(draft.size, new Map(buildings.flatMap(b => draft.footprint(b)).map(c => [c, 0])), CARDINAL, costs).dist;
    // Only count targets on this side of the water.
    const mainland = search([targets[0]]);
    const served = targets.filter(b => draft.footprint(b).some(c => Number.isFinite(mainland[c])));
    const center = centroid(served);
    // Close to the lots: water works central among them, sewage works out toward the edge of town.
    const pull = system.category === 'water' ? 1 : -0.25;
    const dist = search(served).map((d, c) =>
      d + pull * Math.hypot(Math.floor(c / draft.size) - center.x, c % draft.size - center.z));
    // A neighbour that can spare all of it saves building waterworks; one that can't is the last resort.
    const need = Math.max(1, served.reduce((sum, b) => sum + system.demand(b), 0) / LOAD_TARGET);
    const deals = system === WATER
      ? this.importOptions(category, searchField(draft.size, new Map(served.flatMap(b => draft.footprint(b)).map(c => [c, 0])), CARDINAL, costs), costs, need)
      : [];
    if (this.choose(deals.filter(o => o.gain >= need - 1e-6), need, 0)) return true;
    return system.facilities.some(type => draft.attempt(() => {
      const plant = this.placePipeFacility(system, category, type, dist, true);
      if (!plant) return false;
      const { capacity, componentOf } = system.network(draft.report());
      return capacity[componentOf.get(plant.id)!] > 0;
    })) || this.choose(deals, need, 0);
  }

  /**
   * Ways to buy up to `need` m³ per tick from neighbouring towns, piped in along `field`:
   * from water network `cid`, or from lots that have none yet.
   */
  private importOptions(category: MaintenanceCategory, field: Field, costs: Float64Array, need: number, cid?: number): Option[] {
    const { draft } = this;
    return (draft.suppliers ?? []).flatMap((supplier): Option[] => {
      const cellAt = (along: number) => {
        const p = edgeCellPosition(supplier.direction, along, draft.size);
        return p.x * draft.size + p.z;
      };
      const held = draft.imports.find(i => i.cityId === supplier.cityId);
      let along = held?.along ?? -1;
      // Undefined for a new deal, or one whose pipe on this side has gone and must be laid again.
      const feeds = held && draft.waterNetworkAt(draft.report(), edgeCellPosition(supplier.direction, along, draft.size));
      // Each town sells through one pipe, so it can't feed a second network.
      if (feeds !== undefined && feeds !== cid) return [];
      if (!held) {
        const price = (a: number) => field.dist[cellAt(a)] + supplier.pipeCost[a];
        for (let a = 0; a < draft.size; a++) if (price(a) < (along < 0 ? Infinity : price(along))) along = a;
        if (along < 0) return [];
      }
      const most = Math.min(UTILITY_CONTRACT_MAX_AMOUNT, (supplier.current?.amount ?? 0) + supplier.available);
      const used = held && feeds !== undefined ? held.amount : 0;
      const gain = Math.min(need, most - used);
      if (gain <= 1e-6 || gain < need * MIN_IMPORT_SHARE) return [];
      const goal = cellAt(along);
      const route = feeds !== undefined ? 0 : field.dist[goal] + (held ? 0 : supplier.pipeCost[along]);
      if (!Number.isFinite(route)) return [];
      return [{
        gain,
        // Its own waterworks would have to pump and treat the water too, so only the difference counts.
        price: UPKEEP_HORIZON * Math.max(0, waterCost(gain, supplier.price) - gain * WATER_RUNNING_COST) + route,
        once: true,
        run: () => (feeds !== undefined || this.layPath(category, WATER.pipe, goal, field.prev, c => costs[c] === 0))
          && draft.signImport(category, supplier, along, Math.max(held?.amount ?? 0, used + gain)),
      }];
    });
  }

  private placePipeFacility(system: PipeSystem, category: MaintenanceCategory, type: BuildingType, dist: Float64Array, needsSource: boolean): PlacedBuilding | null {
    const { draft } = this;
    const reachable = (cells: number[]) => Math.min(...cells.map(c => dist[c]));
    const site = draft.findSite(type, (cells, p) => {
      if (system.category === 'water' && (needsSource || type === BuildingType.WATER_PUMP_STATION) && !this.richness(cells)) return Infinity;
      return reachable(cells) + this.siting(type, cells, p);
    });
    if (site < 0) return null;
    const plant = draft.place(category, type, site);
    if (!plant || !this.connectPower(category, new Set([plant.id]))) return null;
    return this.settlePower() ? plant : null;
  }

  private noDeal(system: PipeSystem): string {
    return system === WATER && this.draft.suppliers ? ', and no neighbouring town of yours can spare enough' : '';
  }

  /** Best yield of a pumpable water source under these cells, or 0. */
  private richness(cells: number[]): number {
    const { draft } = this;
    return Math.max(0, ...cells.map(c => {
      const info = getWaterSourceInfo(draft.grid, Math.floor(c / draft.size), c % draft.size, draft.city.siteId);
      return info.isWaterSource && info.kind !== 'open_water' ? info.richness : 0;
    }));
  }

  /** Rated output of a facility before pump level and upgrades. */
  private baseOutput(b: PlacedBuilding): number {
    const { effects } = BUILDING_DEFS[b.type];
    if (isSewageFacilityBuilding(b.type)) return effects.sewageCapacityM3 ?? 0;
    const richness = this.richness(this.draft.footprint(b));
    if (b.type === BuildingType.WATER_PUMP_STATION) return (effects.waterSupplyM3 ?? 0) * richness;
    return (effects.waterSupplyM3 ?? 0) * (richness ? 1 : b.type === BuildingType.WATER_TREATMENT ? 0.9 : 0.8);
  }

  /** Raises pumps, upgrades or adds facilities on every overloaded network. */
  private growPipes(system: PipeSystem, category: MaintenanceCategory): boolean {
    const { draft } = this;
    // Works without electricity give little or nothing, so wire them up before buying more.
    this.connectPower(category, new Set(draft.buildings.filter(b => system.isFacility(b.type)).map(b => b.id)));
    for (let step = 0; step < MAX_STEPS; step++) {
      const { capacity, demand, componentOf } = system.network(draft.report());
      const cid = capacity.findIndex((m3, i) => m3 > 0 && demand[i] > m3 * LOAD_TRIGGER);
      if (cid < 0) return true;
      const options: Option[] = [];
      for (const b of draft.buildings) {
        if (componentOf.get(b.id) !== cid || !system.isFacility(b.type)) continue;
        const base = this.baseOutput(b);
        const pump = UTILITY_PUMP_LEVELS[b.type]!;
        const level = getEffectivePumpLevel(b);
        if (level < pump.maxLevel) {
          const raised = { ...b, pumpLevel: level + 1 };
          options.push({
            gain: base * getUpgradeOutputMultiplier(b) * (getPumpCapacityMultiplier(raised) - getPumpCapacityMultiplier(b)),
            price: UPKEEP_HORIZON * pump.upkeepPerLevel
              + MW_PRICE * (BUILDING_DEFS[b.type].effects.powerDemandMW ?? 0) * (getPumpPowerMultiplier(raised) - getPumpPowerMultiplier(b)),
            once: true,
            run: () => draft.raisePump(category, b) && this.settlePower(),
          });
        }
        options.push({
          gain: upgradeGain(b, base * getPumpCapacityMultiplier(b)),
          price: upgradePrice(b), once: true,
          run: () => draft.upgrade(category, b) && this.settlePower(),
        });
      }
      const need = demand[cid] / LOAD_TARGET - capacity[cid];
      if (system === WATER && draft.suppliers?.length) {
        const costs = this.pipeCosts(system);
        const field = searchField(draft.size, new Map(this.liveCells(system, cid).map(c => [c, 0])), CARDINAL, costs);
        options.push(...this.importOptions(category, field, costs, need, cid));
      }
      for (const type of system.facilities) {
        const { effects } = BUILDING_DEFS[type];
        const gain = 0.8 * (effects.waterSupplyM3 ?? effects.sewageCapacityM3 ?? 0);
        const pump = UTILITY_PUMP_LEVELS[type]!;
        options.push({
          gain,
          potential: gain * pump.capacityMultipliers[pump.maxLevel - 1],
          price: this.sprawl(type, componentOf, cid) * (ownershipPrice(type)
            + UPKEEP_HORIZON * pump.upkeepPerLevel * (pump.maxLevel - 1)
            + MW_PRICE * (effects.powerDemandMW ?? 0) * (pump.powerMultipliers[pump.maxLevel - 1] - 1)),
          run: () => this.addPipeFacility(system, category, type, cid),
        });
      }
      if (!this.choose(options, need, demand[cid] * GROWTH_HORIZON)) {
        if (!draft.limitedByBudget) this.note(category, `No free land for more ${system.category} capacity${this.noDeal(system)}`);
        return false;
      }
    }
    return false;
  }

  private addPipeFacility(system: PipeSystem, category: MaintenanceCategory, type: BuildingType, cid: number): boolean {
    const { draft } = this;
    const costs = this.pipeCosts(system);
    const { dist, prev } = searchField(draft.size, new Map(this.liveCells(system, cid).map(c => [c, 0])), CARDINAL, costs);
    const plant = this.placePipeFacility(system, category, type, dist, false);
    if (!plant) return false;
    const own = new Set(draft.footprint(plant));
    const goal = [...own].reduce((a, b) => dist[b] < dist[a] ? b : a);
    return Number.isFinite(dist[goal])
      && this.layPath(category, system.pipe, goal, prev, c => costs[c] === 0 || own.has(c));
  }

  /** Makes sure something just built doesn't black out its neighbours. */
  private settlePower(): boolean {
    return this.powerCanWait || !this.selected.has('power') || this.growPower('power');
  }

  // ── Modernisation ──

  /**
   * Lets modern plants take over from old and small ones. A network that has spare modern
   * capacity just sheds the old plants; otherwise a modern plant is built when the land,
   * upkeep and refunds it frees up are worth its price. A city big enough for a nuclear plant
   * gets one whatever it frees up, to stop small plants taking over its land.
   */
  private modernize(): void {
    const { draft } = this;
    for (const tech of MODERN_TECH) {
      if (!this.selected.has(tech.category)) continue;
      const system = tech.category === 'water' ? WATER : tech.category === 'sewage' ? SEWAGE : null;
      const network = () => system ? system.network(draft.report()) : draft.report().networks.power;

      const done = new Set<number>();
      for (const b of draft.buildings.filter(x => tech.modern.includes(x.type))) {
        const cid = network().componentOf.get(b.id);
        if (cid === undefined || done.has(cid)) continue;
        this.retireOld(tech, b.id, RETIRE_LOAD);
        done.add(network().componentOf.get(b.id)!);
      }

      for (let step = 0; step < MAX_STEPS; step++) {
        const { capacity, demand, componentOf } = network();
        const replaced = capacity.some((total, cid) => {
          if (total <= 0) return false;
          const old = this.outdated(tech, cid);
          const worth = old.reduce((sum, b) => sum + releasedWorth(b), 0);
          // Never let the network end up more heavily loaded than it already is.
          const load = Math.max(RETIRE_LOAD, Math.min(LOAD_TRIGGER, demand[cid] / total));
          return tech.modern.some(type => {
            if (!draft.allowed(type)) return false;
            const { label, size, effects } = BUILDING_DEFS[type];
            const count = !tech.several ? 1 : old.length
              ? Math.max(1, Math.ceil((demand[cid] / load - total + BUILDING_DEFS[old[0].type].effects.powerGenerationMW! * getUpgradeOutputMultiplier(old[0])) / effects.powerGenerationMW!)) : 0;
            const price = ownershipPrice(type) * count;
            const outgrown = type === BIG_PLANT && old.length > 0 && this.needsBigPlant(cid);
            if (!count || (!outgrown && worth < price)) return false;
            if (outgrown && !this.canFundBigPlant()) return false;
            const cost = BUILDING_DEFS[type].cost * count;
            if (!draft.afford(cost)) return false;
            if (!draft.openSites(type).length) {
              this.note(tech.category, `A ${label} could replace older plants, but needs ${size.w}×${size.d} open tiles`);
              return false;
            }
            return draft.attempt(() => {
              const before = draft.actions.length;
              for (let i = 0; i < count; i++) {
                const built = system ? this.addPipeFacility(system, tech.category, type, cid) : this.addGenerator(tech.category, type, cid);
                if (!built) return false;
              }
              const plant = draft.actions.slice(before).find(a => a.kind === 'place' && a.type === type)!;
              const extras = draft.actions.slice(before).reduce((sum, a) => sum + a.cost, 0) - cost;
              const freed = this.retireOld(tech, plant.buildingId, load);
              return outgrown ? freed > 0 : freed >= price + extras;
            });
          });
        });
        if (!replaced) break;
      }
    }
  }

  /** Old plants on a network, the least worth keeping first. */
  private outdated({ old }: (typeof MODERN_TECH)[number], cid: number): PlacedBuilding[] {
    const { draft } = this;
    const { power, water, sewage } = draft.report().networks;
    return draft.buildings
      .filter(b => old.includes(b.type)
        && (power.componentOf.get(b.id) ?? water.componentOf.get(b.id) ?? sewage.componentOf.get(b.id)) === cid)
      .sort((a, b) => old.indexOf(a.type) - old.indexOf(b.type)
        || getUpgradeOutputMultiplier(a) * getPumpCapacityMultiplier(a) - getUpgradeOutputMultiplier(b) * getPumpCapacityMultiplier(b));
  }

  /**
   * Retires the old plants that the network of `anchorId` can do without at `load`, turning up
   * modern pumps and patching lines where that is all it takes. Returns what that is worth.
   */
  private retireOld(tech: (typeof MODERN_TECH)[number], anchorId: string, load: number): number {
    const { draft } = this;
    const { category } = tech;
    const system = category === 'water' ? WATER : category === 'sewage' ? SEWAGE : null;
    const network = () => system ? system.network(draft.report()) : draft.report().networks.power;
    const overloaded = () => Object.values(draft.report().networks)
      .reduce((sum, { capacity, demand }) => sum + capacity.filter((c, i) => demand[i] > c * LOAD_TRIGGER + 1e-6).length, 0);
    const targets = () => system ? this.pipeTargets(system) : this.powerTargets();
    const flag = system?.flag ?? CELL_FLAG_POWER;

    const start = network().componentOf.get(anchorId);
    if (start === undefined) return 0;
    let worth = 0;
    for (const b of this.outdated(tech, start)) {
      const notes = { ...this.notes };
      const { limitedByBudget } = draft;
      const missing = this.unserved(targets(), flag).length;
      const strained = overloaded();
      const gone = draft.attempt(() => {
        draft.retire(category, b);
        // Its going may cut off some lots: run new lines or pipes to them.
        if (this.unserved(targets(), flag).length > missing) {
          if (system) this.extendPipes(system, category, targets(), false);
          else this.connectPower(category, targets());
          if (this.unserved(targets(), flag).length > missing) return false;
        }
        for (;;) {
          const { capacity, demand, componentOf } = network();
          const cid = componentOf.get(anchorId)!;
          if (demand[cid] <= capacity[cid] * load + 1e-6) break;
          const pump = draft.buildings.find(p => tech.modern.includes(p.type) && componentOf.get(p.id) === cid
            && getEffectivePumpLevel(p) < (UTILITY_PUMP_LEVELS[p.type]?.maxLevel ?? 1));
          if (!pump || !draft.raisePump(category, pump)) return false;
        }
        return overloaded() <= strained;
      });
      if (gone) {
        worth += releasedWorth(b);
      } else {
        // Keeping an old plant is not a problem to report.
        this.restoreNotes(notes);
        draft.limitedByBudget = limitedByBudget;
      }
    }
    return worth;
  }

  // ── Neighbourhood services ──

  /**
   * Decides how many services of a kind the city needs, then settles where they go as a set:
   * reaches spread to cover the whole town and overlap toward its centre. Police and fire must
   * reach every zone, lived in or not; beyond that, residents decide how many are worth having.
   */
  private planService({ category, types, emergency, everyZone }: (typeof SERVICE_PLANS)[number]): void {
    const { draft } = this;
    if (!types.some(type => draft.allowed(type))) return;
    const populations = new Map((draft.city.resources.zonePopulations ?? []).map(e => [e.buildingId, e.population]));
    const lots = draft.buildings
      .filter(b => everyZone ? isZone(b.type) : b.type === BuildingType.ZONE_RESIDENTIAL)
      .map(b => ({ x: b.position.x + 0.5, z: b.position.z + 0.5, residents: b.developmentLevel ? populations.get(b.id) ?? 0 : 0 }));
    if (!lots.length) return;
    const centrality = centralityOf(lots);
    const otherKinds = draft.buildings
      .filter(b => getServiceSeries(b.type) !== null && getServiceSeries(b.type) !== category && b.type !== BuildingType.PARK)
      .map(b => getServiceCenter(b));
    const sites = new Map(types.map(type => [type, draft.openSites(type, true)]));

    const providers: Provider[] = draft.buildings
      .filter(b => getServiceSeries(b.type) === category)
      .map(building => ({ building, planned: false }));

    const reaches = new Map<string, number[]>();
    /** Indices of the lots a service reaches. */
    const reachOf = (building: PlacedBuilding): number[] => {
      const { x, z } = getServiceCenter(building), radius = getServiceRadius(building);
      const key = `${x},${z},${radius}`;
      let reached = reaches.get(key);
      if (!reached) {
        reached = [];
        for (let i = 0; i < lots.length; i++) if ((lots[i].x - x) ** 2 + (lots[i].z - z) ** 2 <= radius * radius) reached.push(i);
        reaches.set(key, reached);
      }
      return reached;
    };

    /** Residents still without this service, per lot, once `active` have filled up. */
    const unserved = (active: readonly Provider[]): number[] => {
      const left = lots.map(lot => lot.residents);
      for (const { building } of active) {
        const reached = reachOf(building);
        const total = reached.reduce((sum, i) => sum + left[i], 0);
        const share = total > 0 ? Math.min(1, serviceCapacity(building) / total) : 0;
        for (const i of reached) left[i] -= left[i] * share;
      }
      return left;
    };

    /** For each lot, 1 if it must have this service but no station among `active` reaches it. */
    const uncovered = (active: readonly Provider[]): Uint8Array => {
      const open = new Uint8Array(lots.length).fill(everyZone ? 1 : 0);
      if (!everyZone) return open;
      for (const { building } of active) if (types.includes(building.type)) for (const i of reachOf(building)) open[i] = 0;
      return open;
    };
    const count = (flags: Uint8Array) => flags.reduce((a, b) => a + b, 0);

    /**
     * The best place for `building` beside `others`, how many unserved residents it would take on,
     * and how many lots that must be covered it would be the first to reach.
     */
    const bestSite = (building: PlacedBuilding, others: readonly Provider[], minGain: number, minCovers = 0) => {
      const open = uncovered(others);
      const fullCovers = count(open) || 1;
      const radius = getServiceRadius(building);
      const capacity = serviceCapacity(building);
      const left = unserved(others);
      const circles = others.map(o => ({ ...getServiceCenter(o.building), radius: getServiceRadius(o.building) }));
      const times = new Uint8Array(lots.length);
      for (const o of others) for (const i of reachOf(o.building)) times[i]++;
      const worth = lots.map((_, i) =>
        times[i] === 0 ? NEW_COVERAGE_WORTH + centrality[i] : (OVERLAP_WORTH[times[i] - 1] ?? 0) * centrality[i]);
      // Scores are out of 100 for coverage and 100 for residents, whatever the building's size.
      const fullWorth = [...worth].sort((a, b) => b - a).slice(0, Math.ceil(radius * radius)).reduce((a, b) => a + b, 0) || 1;
      const fullGain = Math.min(capacity, left.reduce((a, b) => a + b, 0)) || 1;
      const taken = new Set(others.filter(o => o.planned).flatMap(o => draft.footprint(o.building)));
      const { w, d } = getEffectiveSize(building.type);

      let best: { position: Position; gain: number; covers: number; score: number } | null = null;
      for (const site of sites.get(building.type) ?? []) {
        if (site.cells.some(c => taken.has(c))) continue;
        const x = site.position.x + w / 2, z = site.position.z + d / 2;
        let reached = 0, value = 0, covers = 0;
        for (let i = 0; i < lots.length; i++) {
          const dx = lots[i].x - x, dz = lots[i].z - z;
          if (dx * dx + dz * dz > radius * radius) continue;
          reached += left[i];
          value += worth[i];
          covers += open[i];
        }
        const gain = Math.min(capacity, reached);
        if (gain < minGain || covers < minCovers) continue;
        let score = site.penalty - 100 * gain / fullGain - 100 * value / fullWorth - REQUIRED_COVERAGE_WORTH * covers / fullCovers;
        for (const c of circles) {
          const wanted = SPACING * (radius + c.radius) / 2;
          score += CROWDING_PENALTY * Math.max(0, 1 - Math.hypot(c.x - x, c.z - z) / wanted);
        }
        for (const c of otherKinds) score += MIXED_PENALTY * Math.max(0, 1 - Math.hypot(c.x - x, c.z - z) / MIXED_SPACING);
        if (!best || score < best.score) best = { position: site.position, gain, covers, score };
      }
      return best;
    };

    const jobs: Array<{ provider: Provider; upgrade: boolean }> = [];
    let blocked = false;
    /** Adds the cheapest service or upgrade for each lot newly covered. False if no more lots can be. */
    const coverMore = (id: string): boolean => {
      const open = count(uncovered(providers));
      if (!open) return false;
      let pick: { value: number; commit: () => void } | undefined;
      for (const type of types) {
        const building: PlacedBuilding = { id, type, position: { x: 0, z: 0 }, placedBy: '', placedAt: 0 };
        const site = bestSite(building, providers, 0, 1);
        if (!sites.get(type)!.length) blocked = true;
        if (!site) continue;
        const value = site.covers / ownershipPrice(type);
        if (pick && value <= pick.value) continue;
        pick = { value, commit: () => {
          const provider = { building: { ...building, position: site.position }, planned: true };
          providers.push(provider);
          jobs.push({ provider, upgrade: false });
        } };
      }
      for (const provider of providers) {
        const tier = getNextUpgradeTier(provider.building);
        if (!tier) continue;
        const upgraded = { ...provider.building, upgradeLevel: tier.tier };
        const covers = open - count(uncovered(providers.map(p => p === provider ? { ...p, building: upgraded } : p)));
        const value = covers / upgradePrice(provider.building);
        if (covers <= 0 || (pick && value <= pick.value)) continue;
        pick = { value, commit: () => {
          provider.building = upgraded;
          jobs.push({ provider, upgrade: true });
        } };
      }
      pick?.commit();
      return pick !== undefined;
    };
    /** Adds services and upgrades until every lot that must be is covered, and nobody worth reaching is left out. */
    const addMissing = () => {
      for (let step = jobs.length; step < MAX_STEPS; step++) {
        if (coverMore(`site-${step}`)) continue;
        const missing = unserved(providers).reduce((a, b) => a + b, 0);
        // The first station answers emergencies as well, so it doesn't have to pay its way.
        const none = !providers.some(p => types.includes(p.building.type));
        const first = emergency && none
          && draft.buildings.filter(b => isZone(b.type) && b.developmentLevel).length >= EMERGENCY_MIN_DEVELOPED_ZONES;
        if (!first && missing < MIN_UPGRADE_SERVICE_GAIN) break;

        let pick: { value: number; commit: () => void } | null = null;
        const consider = (gain: number, price: number, commit: () => void) => {
          if (!pick || gain / price > pick.value) pick = { value: gain / price, commit };
        };
        for (const type of types) {
          const building: PlacedBuilding = { id: `site-${step}`, type, position: { x: 0, z: 0 }, placedBy: '', placedAt: 0 };
          const site = bestSite(building, providers, first ? 0 : Math.max(MIN_NEW_SERVICE_GAIN, none ? 0 : BUILDING_DEFS[type].cost / MAX_PRICE_PER_SERVED));
          if (!sites.get(type)!.length) blocked = true;
          if (!site) continue;
          consider(Math.max(1, site.gain), ownershipPrice(type), () => {
            const provider = { building: { ...building, position: site.position }, planned: true };
            providers.push(provider);
            jobs.push({ provider, upgrade: false });
          });
        }
        if (!first) {
          for (const provider of providers) {
            const tier = getNextUpgradeTier(provider.building);
            if (!tier) continue;
            const upgraded = { ...provider.building, upgradeLevel: tier.tier };
            const gain = missing - unserved(providers.map(p => p === provider ? { ...p, building: upgraded } : p)).reduce((a, b) => a + b, 0);
            if (gain < Math.max(MIN_UPGRADE_SERVICE_GAIN, upgradeCost(provider.building) / MAX_PRICE_PER_SERVED)) continue;
            consider(gain, upgradePrice(provider.building), () => {
              provider.building = upgraded;
              jobs.push({ provider, upgrade: true });
            });
          }
        }
        if (!pick) break;
        (pick as { commit: () => void }).commit();
      }
    };
    /** Moves every new service to suit the rest until none wants to move. */
    const settleSites = () => {
      for (let pass = 0; pass < SITING_PASSES; pass++) {
        let moved = false;
        for (const provider of providers) {
          if (!provider.planned) continue;
          const others = providers.filter(p => p !== provider);
          // A move must not leave more lots without a service they must have.
          const covers = count(uncovered(others)) - count(uncovered(providers));
          const site = bestSite(provider.building, others, 0, covers);
          if (!site || (site.position.x === provider.building.position.x && site.position.z === provider.building.position.z)) continue;
          provider.building = { ...provider.building, position: site.position };
          moved = true;
        }
        if (!moved) break;
      }
    };
    // Moving services can leave someone out, so count again until the plan stops growing.
    addMissing();
    for (let round = 0; round < SITING_ROUNDS; round++) {
      const before = jobs.length;
      settleSites();
      addMissing();
      if (jobs.length === before) break;
    }
    if (!jobs.length) {
      if (blocked) this.note(category, 'No open land beside a road');
      else if (count(uncovered(providers))) this.note(category, 'Some zones have no open land beside a road in reach');
      return;
    }

    for (const { provider, upgrade } of jobs) {
      const done = draft.attempt(() => {
        if (upgrade) {
          const target = draft.get(provider.builtId ?? provider.building.id);
          return target !== undefined && draft.upgrade(category, target) && this.hookUp(category, draft.get(target.id)!);
        }
        const { type, position } = provider.building;
        const built = draft.place(category, type, position.x * draft.size + position.z);
        if (!built || !this.hookUp(category, built)) return false;
        provider.builtId = built.id;
        return true;
      });
      if (!done && draft.limitedByBudget) return;
    }
  }

  // ── Zones ──

  /**
   * Moves fully grown lots up to the next density, from the centre of town outwards. Like any
   * growth it takes demand, a reasonably happy city, and power, water and sewage. Utilities that
   * are part of the run grow to carry the extra load; otherwise only what they can spare is used.
   */
  // ── Zoning ──

  /**
   * Zones new land for the homes and jobs the city wants and that its zoned lots won't hold once
   * grown. The stronger the demand, the further ahead it zones; no run takes more than a share of
   * the free land, and some of the map is always left for plants and services. Land along the
   * roads goes first; when that runs out, new blocks of streets are laid out beside the town.
   */
  private planZoning(): void {
    const { draft } = this;
    const lots = this.lotsToZone();
    if (!lots) return;
    const size = draft.size;
    const roads = draft.buildings.filter(b => servesAutomaticZoning(b.type));
    if (!roads.length) {
      this.note('zoning', 'Zoning needs a paved road to start from');
      return;
    }

    const zones = draft.buildings.filter(b => isZone(b.type));
    const middle = centroid(zones.length ? zones : roads);
    const spread = Math.max(4, Math.sqrt((zones.length ? zones : roads)
      .reduce((sum, b) => sum + (b.position.x - middle.x) ** 2 + (b.position.z - middle.z) ** 2, 0) / (zones.length || roads.length)));
    const { cellFlags } = draft.report();
    const near: Record<ZoningKind, Float32Array> = {
      residential: new Float32Array(size * size), commercial: new Float32Array(size * size), industrial: new Float32Array(size * size),
    };
    const reach = squareOffsets(ZONING_NEIGHBOURHOOD);
    const mark = (kind: ZoningKind, { x, z }: Position) => {
      for (const [dx, dz] of reach) {
        const nx = x + dx, nz = z + dz;
        if (nx >= 0 && nz >= 0 && nx < size && nz < size) near[kind][nx * size + nz]++;
      }
    };
    for (const b of zones) mark(zoningKind(b.type), b.position);

    const score = (kind: ZoningKind, cell: number) => {
      const x = Math.floor(cell / size), z = cell % size;
      const clash = kind === 'residential' ? near.industrial[cell] : kind === 'industrial' ? near.residential[cell] : 0;
      const served = (cellFlags[cell] & CELL_FLAG_POWER ? 1 : 0) + (cellFlags[cell] & CELL_FLAG_WATER ? 1 : 0);
      return ZONING_CENTRAL[kind] * Math.hypot(x - middle.x, z - middle.z) / spread
        - ZONING_LIKE_WORTH * near[kind][cell] + ZONING_CLASH_PRICE * clash - ZONING_SERVED_WORTH * served / 2;
    };

    /** Zones up to `count` lots of `kind` on land the streets already serve, best first. Returns how many. */
    const zoneRoadside = (kind: ZoningKind, count: number): number => {
      const open = this.roadsideLand();
      let placed = 0;
      while (placed < count && open.length) {
        let best = 0;
        for (let i = 1; i < open.length; i++) if (score(kind, open[i]) < score(kind, open[best])) best = i;
        const [cell] = open.splice(best, 1);
        if (!draft.place('zoning', ZONE_OF[kind], cell, { density: ZoneDensity.MEDIUM })) {
          if (draft.limitedByBudget) break;
          continue;
        }
        mark(kind, { x: Math.floor(cell / size), z: cell % size });
        placed++;
      }
      return placed;
    };

    const tried = new Set<number>();
    let blocks = 0;
    let enclosed = false;
    for (const kind of ZONING_ORDER) {
      let left = lots[kind] - zoneRoadside(kind, lots[kind]);
      while (left > 0 && blocks < ZONING_BLOCKS && !draft.limitedByBudget) {
        const block = this.blockSite(Math.ceil(left * (1 + ZONING_STREET_SHARE)), middle, tried);
        if (!block) {
          enclosed = true;
          break;
        }
        blocks++;
        let placed = 0;
        draft.attempt(() => {
          if (!this.layStreets(block)) return false;
          placed = zoneRoadside(kind, left);
          return placed > 0;
        });
        left -= placed;
      }
    }
    if (enclosed && !draft.limitedByBudget) {
      // Says more than that demand outruns one run.
      this.notes.zoning = 'All the land the paved roads can reach is zoned. Build a paved street into open land for more';
    }
  }

  /** Zones new land, then brings the selected utilities out to the new lots. */
  private zoneNewLand(): void {
    const { draft } = this;
    const before = draft.zoned.size;
    draft.within(draft.remaining() * ZONING_SHARE, () => this.planZoning());
    if (draft.zoned.size === before) return;
    const lots = new Set([...draft.zoned].filter(id => draft.get(id)));
    // New lots grow without them too, only more slowly, so they keep whatever can't be afforded.
    if (this.selected.has('power')) draft.attempt(() => this.connectPower('power', lots) && this.growPower('power'));
    for (const system of [WATER, SEWAGE]) {
      if (!this.selected.has(system.category)) continue;
      draft.attempt(() => this.extendPipes(system, system.category, lots) && this.growPipes(system, system.category));
    }
  }

  /** Lots of each kind to zone this run, or null (with a note) when none are wanted. */
  private lotsToZone(): Record<ZoningKind, number> | null {
    const { draft } = this;
    const { demand } = draft.city.resources;
    const wanted = calculateGrowthBudget(draft.state());
    const room = (type: ZoneType, density: ZoneDensity | undefined, level: number) => {
      if (level <= 0) return 0;
      const def = getZoneLevelDef(type, density, Math.min(level, MATURE_ZONE_LEVEL));
      return type === BuildingType.ZONE_RESIDENTIAL ? def.populationCapacity : def.jobs;
    };
    // What the lots zoned already will add once grown counts towards the demand.
    for (const b of draft.buildings) {
      if (!isZone(b.type)) continue;
      const type = b.type as ZoneType;
      wanted[zoningKind(type)] -= room(type, b.density, MATURE_ZONE_LEVEL) - room(type, b.density, b.developmentLevel ?? 0);
    }

    const lots: Record<ZoningKind, number> = { residential: 0, commercial: 0, industrial: 0 };
    let total = 0;
    for (const kind of ZONING_ORDER) {
      if (demand[kind] <= MIN_DEMAND_TO_GROW || wanted[kind] <= 0) continue;
      const perLot = room(ZONE_OF[kind], ZoneDensity.MEDIUM, MATURE_ZONE_LEVEL);
      lots[kind] = Math.ceil(wanted[kind] / perLot * (1 + ZONING_LOOKAHEAD * Math.min(1, demand[kind])));
      total += lots[kind];
    }
    if (!total) {
      const anyDemand = ZONING_ORDER.some(kind => demand[kind] > MIN_DEMAND_TO_GROW);
      this.note('zoning', anyDemand ? 'The lots zoned already can take the demand there is' : 'There is no demand for more homes or jobs yet');
      return null;
    }

    const free = summarizeZoning(draft).unzoned;
    const most = Math.floor(Math.max(0, free - ZONING_LAND_RESERVE * draft.size ** 2) * ZONING_LAND_SHARE);
    if (!most) {
      this.note('zoning', 'There is no free land left to zone');
      return null;
    }
    if (total > most) {
      for (const kind of ZONING_ORDER) lots[kind] = lots[kind] && Math.max(1, Math.floor(lots[kind] * most / total));
      this.note('zoning', 'Demand wants more lots than one run zones, so more will follow');
    }
    return lots;
  }

  /** Vacant, flat land within reach of a street, that nothing else in the plan has spoken for. */
  private roadsideLand(): number[] {
    const { draft } = this;
    const size = draft.size;
    const road = (x: number, z: number) => {
      const b = draft.get(draft.grid[x]?.[z]?.buildingId);
      return b !== undefined && servesAutomaticZoning(b.type);
    };
    const cells: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let z = 0; z < size; z++) {
        const cell = x * size + z;
        if (!this.zoneable(cell)) continue;
        if (CARDINAL.some(([dx, dz]) => {
          for (let i = 1; i <= ZONING_LOT_REACH; i++) if (road(x + dx * i, z + dz * i)) return true;
          return false;
        })) cells.push(cell);
      }
    }
    return cells;
  }

  private zoneable(cell: number): boolean {
    const { buildingId, railId, terrain } = this.draft.cell(cell);
    return !buildingId && !railId && !terrain && !this.sewagePlots.has(cell);
  }

  /**
   * Vacant land for a new block of about `cells` cells: a square starting just past the land the
   * streets serve, nearest the middle of town. Null when there is none. The way there may cross
   * lots nothing has been built on, as the block's link to the streets can.
   */
  private blockSite(cells: number, middle: Position, tried: Set<number>): Position[] | null {
    const { draft } = this;
    const size = draft.size;
    const passable = (c: number) => {
      if (this.zoneable(c)) return true;
      const lot = draft.get(draft.cell(c).buildingId);
      return lot !== undefined && isZone(lot.type) && !lot.developmentLevel;
    };
    const distance = new Int16Array(size * size).fill(-1);
    const queue: number[] = [];
    for (const b of draft.buildings) {
      if (!servesAutomaticZoning(b.type)) continue;
      for (const c of draft.footprint(b)) if (distance[c] < 0) { distance[c] = 0; queue.push(c); }
    }
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      if (distance[c] > ZONING_BLOCK_REACH) continue;
      const x = Math.floor(c / size), z = c % size;
      for (const [dx, dz] of CARDINAL) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
        const next = nx * size + nz;
        if (distance[next] >= 0 || !passable(next)) continue;
        distance[next] = distance[c] + 1;
        queue.push(next);
      }
    }
    let seed = -1;
    let bestAway = Infinity;
    for (let c = 0; c < distance.length; c++) {
      if (distance[c] <= ZONING_LOT_REACH || tried.has(c) || !this.zoneable(c)) continue;
      const away = Math.hypot(Math.floor(c / size) - middle.x, c % size - middle.z);
      if (away < bestAway) { seed = c; bestAway = away; }
    }
    if (seed < 0) return null;

    const sx = Math.floor(seed / size), sz = seed % size;
    const target = Math.max(25, cells);
    let block: Position[] = [];
    for (let r = 2; r <= 12 && block.length < target; r++) {
      block = [];
      for (let x = Math.max(1, sx - r); x <= Math.min(size - 2, sx + r); x++) {
        for (let z = Math.max(1, sz - r); z <= Math.min(size - 2, sz + r); z++) {
          if (this.zoneable(x * size + z)) block.push({ x, z });
        }
      }
    }
    for (const { x, z } of block) tried.add(x * size + z);
    tried.add(seed);
    return block;
  }

  /** Lays the streets a block needs, all or none, and only if they join existing paved roads. */
  private layStreets(block: readonly Position[]): boolean {
    const { draft } = this;
    const size = draft.size;
    const streets = planZoneStreets(draft.grid, block, draft.buildings, servesAutomaticZoning);
    if (!streets.length) return false;
    const laid = new Set<string>();
    for (const { positions, orientation } of streets) {
      for (const { x, z } of positions) {
        const occupant = draft.get(draft.grid[x][z].buildingId);
        if (occupant && isRoad(occupant.type)) continue;
        const street = draft.place('zoning', BuildingType.ROAD_STREET, x * size + z, { orientation });
        if (!street) return false;
        laid.add(street.id);
      }
    }
    // Every new street must lead to an old road, or nobody could drive to the lots.
    const roadAt = (x: number, z: number) => {
      const b = draft.get(draft.grid[x]?.[z]?.buildingId);
      return b !== undefined && servesAutomaticZoning(b.type) ? b : undefined;
    };
    const joined = new Set<string>();
    const queue = draft.buildings.filter(b => servesAutomaticZoning(b.type) && !laid.has(b.id));
    for (const b of queue) joined.add(b.id);
    for (let i = 0; i < queue.length; i++) {
      for (const c of draft.footprint(queue[i])) {
        const x = Math.floor(c / size), z = c % size;
        for (const [dx, dz] of CARDINAL) {
          const next = roadAt(x + dx, z + dz);
          if (!next || joined.has(next.id)) continue;
          joined.add(next.id);
          queue.push(next);
        }
      }
    }
    return [...laid].every(id => joined.has(id));
  }

  private planZones(): void {
    const { draft } = this;
    const zones = draft.buildings.filter(b => isZone(b.type));
    if (!zones.length) return;
    // New buildings are left standing for a good while: nobody wants their street under scaffolding for ever.
    const settled = new Set(draft.city.buildings
      .filter(b => isZone(b.type) && hasStoodFor(b, ZONE_DENSIFY_WAIT_TICKS, draft.city)).map(b => b.id));
    const grown = zones.filter(b => getNextZoneDensity(b) !== null);
    const ready = grown.filter(b => settled.has(b.id));
    if (!ready.length) {
      if (grown.length) this.note('zones', 'Fully grown lots stand for a while before they are rebuilt bigger');
      else if (!zones.some(b => (b.developmentLevel ?? 0) >= MATURE_ZONE_LEVEL)) this.note('zones', 'No lots are fully grown yet');
      return;
    }
    const { demand, happiness } = draft.city.resources;
    if (happiness < getZoneLevelHappinessRequirement(DENSIFIED_ZONE_LEVEL)) {
      this.note('zones', 'The city is too unhappy for bigger buildings');
      return;
    }

    const centrality = centralityOf(zones.map(b => b.position));
    const central = new Map(zones.map((b, i) => [b.id, centrality[i]]));
    // Lots beside one that has moved up already go first. Neighbours of the same density share a
    // building, so a block half way up is drawn as several small ones.
    const densities = Object.values(ZoneDensity);
    const at = new Map(zones.map(b => [`${b.position.x},${b.position.z}`, b]));
    const begun = new Set(ready.filter(b => CARDINAL.some(([dx, dz]) => {
      const beside = at.get(`${b.position.x + dx},${b.position.z + dz}`);
      return beside?.type === b.type
        && densities.indexOf(beside.density ?? ZoneDensity.MEDIUM) > densities.indexOf(b.density ?? ZoneDensity.MEDIUM);
    })).map(b => b.id));
    ready.sort((a, b) => Number(begun.has(b.id)) - Number(begun.has(a.id)) || central.get(b.id)! - central.get(a.id)!);

    const wanted = calculateGrowthBudget(draft.state());
    const { buildings: served } = draft.report();
    const lots: PlacedBuilding[] = [];
    let unserved = 0;
    for (const lot of ready) {
      const kind = lot.type === BuildingType.ZONE_RESIDENTIAL ? 'residential'
        : lot.type === BuildingType.ZONE_COMMERCIAL ? 'commercial' : 'industrial';
      if (demand[kind] <= MIN_DEMAND_TO_GROW || wanted[kind] <= 0) continue;
      const status = served.get(lot.id);
      if (!status?.powered || !status.watered || !status.drained) {
        unserved++;
        continue;
      }
      const room = (density: ZoneDensity | undefined, level: number) => {
        const { populationCapacity, jobs } = getZoneLevelDef(lot.type as ZoneType, density, level);
        return kind === 'residential' ? populationCapacity : jobs;
      };
      wanted[kind] -= room(getNextZoneDensity(lot)!, DENSIFIED_ZONE_LEVEL) - room(lot.density, lot.developmentLevel!);
      lots.push(lot);
    }
    if (!lots.length) {
      this.note('zones', unserved ? 'Fully grown lots need power, water and sewage first'
        : 'Lots are ready, but there is no demand for more homes or jobs yet');
      return;
    }

    // Only as many as there are crews to start on now; the others are found again next time.
    const crews = countFreeCrews(draft.city);
    if (!crews) {
      this.note('zones', 'Every building crew is busy');
      return;
    }
    if (crews < lots.length) lots.length = crews;

    let affordable = 0;
    for (let cost = 0; affordable < lots.length; affordable++) {
      cost += getDensifyCost(lots[affordable], getNextZoneDensity(lots[affordable])!);
      if (!draft.afford(cost)) break;
    }

    const before = this.strain();
    const upgrade = (count: number, grow: boolean) => {
      const notes = { ...this.notes };
      const done = draft.attempt(() => {
        for (const lot of lots.slice(0, count)) if (!draft.densify('zones', lot)) return false;
        if (grow) {
          if (this.selected.has('power') && !this.growPower('power')) return false;
          for (const system of [WATER, SEWAGE]) {
            if (this.selected.has(system.category) && !this.growPipes(system, system.category)) return false;
          }
        }
        const after = this.strain();
        return after.short <= before.short && after.load <= Math.max(LOAD_TRIGGER, before.load);
      });
      if (!done) this.restoreNotes(notes);
      return done;
    };
    for (const share of [1, 0.5, 0.25]) {
      const count = Math.floor(affordable * share);
      if (!count || !upgrade(count, true)) continue;
      if (count < affordable) this.note('zones', 'More lots are ready, but the utilities cannot carry them yet');
      return;
    }
    // No room to grow the utilities, so take as many lots as they can carry as they are.
    let fits = 0;
    for (let low = 1, high = affordable; low <= high;) {
      const count = (low + high) >> 1;
      let carried = false;
      draft.attempt(() => {
        carried = upgrade(count, false);
        return false;
      });
      if (carried) {
        fits = count;
        low = count + 1;
      } else high = count - 1;
    }
    if (fits) upgrade(fits, false);
    if (affordable) {
      this.note('zones', fits ? 'More lots are ready, but the utilities cannot carry them yet'
        : 'Lots are ready, but the utilities cannot carry them yet');
    }
  }

  /** How hard the utilities are working: the load on the busiest network, and buildings going short. */
  private strain(): { load: number; short: number } {
    const { networks, summary } = this.draft.report();
    let load = 0;
    for (const { capacity, demand } of [networks.power, networks.water, networks.sewage]) {
      capacity.forEach((most, i) => { if (most > 0) load = Math.max(load, demand[i] / most); });
    }
    const { unpoweredBuildings, brownoutBuildings, unwateredBuildings, backedUpBuildings } = summary;
    return { load, short: unpoweredBuildings + brownoutBuildings + unwateredBuildings + backedUpBuildings };
  }

  /** Connects a new building to whichever networks exist, and keeps them within capacity. */
  private hookUp(category: MaintenanceCategory, building: PlacedBuilding): boolean {
    const ids = new Set([building.id]);
    const { powerDemandMW } = getBuildingUtilityProfile(building);
    if (powerDemandMW > 0 && !this.connectPower(category, ids)) return false;
    if (!this.settlePower()) return false;
    for (const system of [WATER, SEWAGE]) {
      if (system.demand(building) <= 0) continue;
      // With no network to join, the building still opens, just below full efficiency.
      this.extendPipes(system, category, ids, false);
      if (this.selected.has(system.category) && !this.growPipes(system, system.category)) return false;
    }
    return true;
  }
}

interface Provider {
  building: PlacedBuilding;
  /** Still only an idea, so free to move. */
  planned: boolean;
  /** Its id in the draft once placed. */
  builtId?: string;
}

function serviceCapacity(b: PlacedBuilding): number {
  return (BUILDING_DEFS[b.type].effects.maslowContributions?.[0]?.capacityServed ?? 0) * getUpgradeOutputMultiplier(b);
}

/** 1 in the middle of the given lots, fading towards 0 on the outskirts. */
function centralityOf(lots: readonly Position[]): number[] {
  const x = lots.reduce((sum, lot) => sum + lot.x, 0) / lots.length;
  const z = lots.reduce((sum, lot) => sum + lot.z, 0) / lots.length;
  const away = lots.map(lot => (lot.x - x) ** 2 + (lot.z - z) ** 2);
  const spread = Math.max(1, away.reduce((a, b) => a + b, 0) / lots.length);
  return away.map(d => Math.exp(-d / spread));
}

function upgradeGain(b: PlacedBuilding, base: number): number {
  const tier = getNextUpgradeTier(b);
  return tier ? base * (tier.outputMultiplier - getUpgradeOutputMultiplier(b)) : 0;
}

/** The masked cell with the lowest finite distance, or -1. */
function nearest(mask: Uint8Array, dist: Float64Array): number {
  let best = -1;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && dist[i] < (best < 0 ? Infinity : dist[best])) best = i;
  }
  return best;
}

function zoningKind(type: BuildingType): ZoningKind {
  return type === BuildingType.ZONE_RESIDENTIAL ? 'residential' : type === BuildingType.ZONE_COMMERCIAL ? 'commercial' : 'industrial';
}

function centroid(buildings: readonly PlacedBuilding[]): Position {
  return {
    x: buildings.reduce((s, b) => s + b.position.x, 0) / buildings.length,
    z: buildings.reduce((s, b) => s + b.position.z, 0) / buildings.length,
  };
}

/** The categories a town of this era has any use for: without electricity there is no power to look after. */
export function categoriesInEra(categories: readonly MaintenanceCategory[], era?: Pick<CityEra, 'eraRules'>): MaintenanceCategory[] {
  const { requiresPower, requiresWater, requiresSewage } = era?.eraRules ?? {};
  return categories.filter(c => !(c === 'power' && requiresPower === false) && !(c === 'water' && requiresWater === false) && !(c === 'sewage' && requiresSewage === false));
}

/**
 * Works out what the city is missing (electricity, water, sewage, emergency services and
 * optionally schools, arts and parks) and the cheapest sensible way to provide it within
 * `budget`, optionally moves fully grown lots up a density, then replaces outdated plants with modern ones where that pays. Pure: the city passed in is left alone. Each step is all or nothing, so a tight
 * budget never leaves a plant without its connection.
 */
export function planMaintenance(city: CityState, options: MaintenanceOptions): MaintenancePlan {
  const draft = new Draft(city, Math.max(0, options.budget), options.waterSuppliers);
  const income = () => calculateNetIncome(draft.state()) - waterImportCost(draft.state());
  const incomeBefore = income();
  const planner = new Planner(draft, new Set(categoriesInEra(options.categories ?? DEFAULT_MAINTENANCE_CATEGORIES, city)), options.modernize ?? true, options.budget);
  planner.run();
  return {
    actions: draft.actions,
    cost: draft.spent,
    refund: draft.actions.reduce((sum, a) => sum + (a.kind === 'retire' ? a.refund : 0), 0),
    incomeBefore,
    incomeAfter: income(),
    clearedLots: draft.clearedLots,
    limitedByBudget: draft.limitedByBudget,
    notes: planner.notes,
  };
}
