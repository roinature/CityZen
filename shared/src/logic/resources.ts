import type { UtilityGridReport } from './utilities.js';
import { getFoodBalance } from './agriculture.js';
import { operatingCity } from './construction.js';
import type { CityState } from '../types/city.js';
import type { CityMilestone, FarmShipment, ResourceState, TaxRates } from '../types/resources.js';
import { BUILDING_DEFS, getBuildingZoneLevelDef } from '../constants/buildings.js';
import {
  getUpgradeHappinessBonus,
  getUpgradeOutputMultiplier,
  getUpgradeUpkeepMultiplier,
} from '../constants/upgrades.js';
import {
  BuildingType, SERVICE_BUILDING_FLEETS, UTILITY_PUMP_LEVELS, ZoneDensity,
  getEffectiveFleetSize, getEffectivePumpLevel, isRailStation, isRailTrack, isRoad, isUtilityConduit, isZone,
  INFRA_ENERGY_TYPES, INFRA_WATER_TYPES, INFRA_SEWAGE_TYPES,
  INFRA_POLICE_TYPES, INFRA_FIRE_TYPES, INFRA_TRANS_TYPES,
  type PlacedBuilding, type ZoneType,
} from '../types/building.js';
import {
  TAX_PER_PERSON, TAX_PER_PERSON_FALLBACK, DEFICIT_MASLOW_PENALTY_RATE, MIN_BUDGET_MULTIPLIER,
  TAX_COMFORT_RATE, TAX_MASLOW_PENALTY_PER_POINT, TAX_MASLOW_BONUS_PER_POINT, MAX_TAX_MASLOW_BONUS,
  UNEMPLOYED_INCOME_SHARE, COMMERCIAL_INCOME_PER_JOB, INDUSTRIAL_INCOME_PER_JOB, TOURIST_SPENDING,
  ZONE_LEVEL_TAX_MULTIPLIER, ZONE_DENSITY_TAX_MULTIPLIER,
  TAX_LAFFER_THRESHOLD, TAX_LAFFER_DECAY, MIN_TAX_COMPLIANCE,
  TAX_DEMAND_BOOST_PER_POINT, TAX_DEMAND_DRAG_PER_POINT,
  SMALL_TOWN_SUBSIDY_MAX, SMALL_TOWN_SUBSIDY_FULL_POP, SMALL_TOWN_SUBSIDY_FADE_POP,
  CITY_MILESTONES,
  PLANNED_TOWN_MIN_MONEY, PLANNED_TOWN_MAX_MONEY, PLANNED_TOWN_RUNWAY_TICKS,
  MAX_DEBT,
} from '../constants/economy.js';
import {
  SEWAGE_SHARE, WATER_PER_COMMERCIAL_JOB_M3, WATER_PER_INDUSTRIAL_JOB_M3, WATER_PER_RESIDENT_M3,
} from '../constants/capacity.js';
import {
  COMMERCIAL_JOBS_PER_TOURIST, HOUSING_DISPLACEMENT_RATE, MIN_JOBS_WANTED,
} from '../constants/simulation.js';
import {
  AID_PER_RESIDENT, DEPARTMENT_COST, FUEL_COST, GENERAL_SERVICES_COST, OLD_MONEY_WORTH, POWER_BILL, POWER_DELIVERY_COST,
  SEWAGE_RUNNING_COST, SEWER_PRICE, WATER_PRICE, WATER_RUNNING_COST,
} from '../constants/money.js';
import { LifeStage } from '../types/person.js';
import { calculateLaborStats, countTourists } from './labor.js';
import { evaluateCityUtilities } from './utilities.js';
import { getBusLineUpkeep } from './busLines.js';

const round2 = (n: number): number => Math.round(n * 100) / 100;

const UTILITY_BUILDING_SET = new Set<BuildingType>([
  ...INFRA_ENERGY_TYPES,
  ...INFRA_WATER_TYPES,
  ...INFRA_SEWAGE_TYPES,
]);
const SAFETY_BUILDING_SET = new Set<BuildingType>([
  ...INFRA_POLICE_TYPES,
  ...INFRA_FIRE_TYPES,
]);
const TRANSIT_BUILDING_SET = new Set<BuildingType>([
  ...INFRA_TRANS_TYPES,
  BuildingType.PARKING,
]);

/** Restates the treasury and loans of a city saved before money was in real dollars. */
export function toRealMoney(resources: ResourceState): ResourceState {
  if (resources.realMoney) return resources;
  const worth = (amount: number): number => round2(amount * OLD_MONEY_WORTH);
  return {
    ...resources,
    money: Math.max(-MAX_DEBT, worth(resources.money)),
    ...(resources.loans ? {
      loans: resources.loans.map(loan => ({
        ...loan,
        principal: worth(loan.principal),
        totalDue: worth(loan.totalDue),
        remaining: worth(loan.remaining),
        paymentPerTick: worth(loan.paymentPerTick),
      })),
    } : {}),
    realMoney: true,
  };
}

export interface TaxBreakdown {
  /** Income + property-value tax paid by residents. */
  residents: number;
  /** Tax paid by commercial businesses (shops/offices). */
  commercial: number;
  /** Tax paid by industrial businesses (factories/warehouses). */
  industrial: number;
  /** Tax on farm sales, at the commercial rate. */
  agriculture: number;
  farmShipments: FarmShipment[];
  /** Sales and hotel tax on what visiting tourists spend, at the commercial rate. */
  tourists: number;
  /** Combined commercial, industrial and agriculture business taxes. */
  businesses: number;
  /** What residents and businesses pay for the electricity, water and sewer service they get. */
  utilityBills: number;
  /** State and federal aid, paid for each resident. */
  aid: number;
  /** Extra aid that carries small towns, tapering to nothing as they grow. */
  subsidy: number;
  /** Effective Laffer-curve collection efficiency (0.45–1.0) per sector. */
  compliance: TaxRates;
  /** Exact total per-tick revenue. */
  total: number;
}

export interface ExpenseBreakdown {
  /** Plants, lines and pipes, with fuel and treatment. */
  utilities: number;
  safety: number;
  civic: number;
  roads: number;
  /** General services to residents: administration, welfare, courts. */
  zones: number;
  total: number;
}

export interface MilestoneEvaluation {
  newlyClaimed: CityMilestone[];
  nextMilestone: CityMilestone | null;
  totalGrant: number;
}

/** Resolve per-sector tax rates, falling back to legacy unified `taxRate`. */
export function getEffectiveTaxRates(
  resources: Pick<ResourceState, 'taxRate' | 'taxRates'>,
): TaxRates {
  const fallback = resources.taxRate;
  return {
    residential: resources.taxRates?.residential ?? fallback,
    commercial: resources.taxRates?.commercial ?? fallback,
    industrial: resources.taxRates?.industrial ?? fallback,
  };
}

/** Integer average tax rate for legacy display & DB column compatibility. */
export function getAverageTaxRate(rates: TaxRates): number {
  return Math.round((rates.residential + rates.commercial + rates.industrial) / 3);
}

/**
 * Laffer curve collection efficiency (0.45–1.0).
 * Rates up to 12% collect at 100% efficiency; higher rates trigger avoidance
 * and capital flight, creating diminishing returns at punitive levels.
 */
export function calculateTaxCompliance(rate: number): number {
  if (rate <= TAX_LAFFER_THRESHOLD) return 1.0;
  const excess = rate - TAX_LAFFER_THRESHOLD;
  return Math.max(MIN_TAX_COMPLIANCE, 1.0 - TAX_LAFFER_DECAY * excess * excess);
}

/**
 * Signed demand modifier from a sector's tax rate.
 * Below TAX_COMFORT_RATE (9%): positive incentive boost.
 * 9%–10%: neutral band (no drag on default/legacy cities).
 * Above 10%: negative tax drag that suppresses demand.
 */
export function calculateTaxDemandEffect(rate: number): number {
  if (rate < TAX_COMFORT_RATE) {
    return (TAX_COMFORT_RATE - rate) * TAX_DEMAND_BOOST_PER_POINT;
  }
  if (rate <= TAX_COMFORT_RATE + 1) return 0;
  return -(rate - (TAX_COMFORT_RATE + 1)) * TAX_DEMAND_DRAG_PER_POINT;
}

/**
 * Tapering municipal startup subsidy ($/tick) for small towns.
 * Cushions starter utilities & services until the town can pay for them itself.
 */
export function calculateSmallTownSubsidy(state: CityState): number {
  const pop = state.resources.population;
  if (pop <= 0 || pop >= SMALL_TOWN_SUBSIDY_FADE_POP) return 0;
  if (pop <= SMALL_TOWN_SUBSIDY_FULL_POP) return SMALL_TOWN_SUBSIDY_MAX;
  const fade = (SMALL_TOWN_SUBSIDY_FADE_POP - pop) / (SMALL_TOWN_SUBSIDY_FADE_POP - SMALL_TOWN_SUBSIDY_FULL_POP);
  return round2(SMALL_TOWN_SUBSIDY_MAX * fade);
}

/** Economic value multiplier for a developed zone building based on level and density. */
export function getZoneTaxValueMultiplier(building: PlacedBuilding): number {
  const level = building.developmentLevel ?? 0;
  if (level <= 0) return 1.0;
  const levelMult = ZONE_LEVEL_TAX_MULTIPLIER[Math.min(level, ZONE_LEVEL_TAX_MULTIPLIER.length) - 1] ?? 1.0;
  const densityMult = ZONE_DENSITY_TAX_MULTIPLIER[building.density ?? ZoneDensity.MEDIUM] ?? 1.0;
  return levelMult * densityMult;
}

/** Evaluate which population milestones are newly reached and which milestone comes next. */
export function evaluateMilestones(
  population: number,
  claimedIds: readonly string[] = [],
): MilestoneEvaluation {
  const claimed = new Set(claimedIds);
  const newlyClaimed: CityMilestone[] = [];
  let nextMilestone: CityMilestone | null = null;
  let totalGrant = 0;

  for (const m of CITY_MILESTONES) {
    if (claimed.has(m.id)) continue;
    if (population >= m.population) {
      newlyClaimed.push(m);
      totalGrant += m.grant;
    } else if (!nextMilestone) {
      nextMilestone = m;
    }
  }

  return { newlyClaimed, nextMilestone, totalGrant };
}

/**
 * Where the city's per-tick revenue comes from:
 * - Residents pay income & property-value taxes (scaled by employment, zone tier, & compliance).
 * - Commercial & Industrial zones pay per filled job (scaled by sector rate, zone tier, utility efficiency, & compliance).
 * - Everyone with working power, water and sewers pays for what they use.
 * - Tourists who flew in pay tax on what they spend.
 * - State and federal aid comes per resident, with more for small towns.
 */
export function calculateTaxBreakdown(state: CityState, utilityReport?: UtilityGridReport): TaxBreakdown {
  state = operatingCity(state);
  const rates = getEffectiveTaxRates(state.resources);
  const compliance: TaxRates = {
    residential: calculateTaxCompliance(rates.residential),
    commercial: calculateTaxCompliance(rates.commercial),
    industrial: calculateTaxCompliance(rates.industrial),
  };

  const { employed, employmentRate, commercialJobs, industrialJobs, jobs, commutersIn } = calculateLaborStats(state);
  const incomeFactor = UNEMPLOYED_INCOME_SHARE + (1 - UNEMPLOYED_INCOME_SHARE) * employmentRate;

  const summary = state.resources.populationSummary;
  const residentBaseIncome = summary
    ? (summary.youngAdults * TAX_PER_PERSON[LifeStage.YOUNG_ADULT] +
        summary.adults * TAX_PER_PERSON[LifeStage.ADULT]) * incomeFactor +
      summary.elders * TAX_PER_PERSON[LifeStage.ELDER]
    : state.resources.population * TAX_PER_PERSON_FALLBACK * incomeFactor;

  const utilities = utilityReport ?? evaluateCityUtilities(state);
  const zonePopMap = new Map((state.resources.zonePopulations ?? []).map(z => [z.buildingId, z.population] as const));
  let hasActualResOccupants = false;
  for (const b of state.buildings) {
    if (b.type === BuildingType.ZONE_RESIDENTIAL && (b.developmentLevel ?? 0) > 0 && (zonePopMap.get(b.id) ?? 0) > 0) {
      hasActualResOccupants = true;
      break;
    }
  }

  // Compute occupancy/job-weighted average value multipliers & utility efficiency per zone sector
  let resTotalCapacity = 0;
  let resWeight = 0;
  let resValueSum = 0;
  let resEffSum = 0;
  let comWeight = 0;
  let comValueEffSum = 0;
  let indWeight = 0;
  let indValueEffSum = 0;
  // Share of each sector that gets power, water and sewer service, weighted like its taxes.
  const served = {
    residential: { power: 0, water: 0, sewage: 0 },
    commercial: { power: 0, water: 0, sewage: 0 },
    industrial: { power: 0, water: 0, sewage: 0 },
  };
  const addServed = (sector: keyof typeof served, weight: number, b: PlacedBuilding) => {
    const status = utilities.buildings.get(b.id);
    if (!status) return;
    // A building that needs no electricity or sewer counts as served, but has nothing to pay for.
    if (status.powered && status.powerDemandMW > 0) served[sector].power += weight * status.powerRatio;
    if (status.watered) served[sector].water += weight * status.waterRatio;
    if (status.drained && status.sewageOutputM3 > 0) served[sector].sewage += weight * status.sewageRatio;
  };

  for (const b of state.buildings) {
    if (!isZone(b.type) || (b.developmentLevel ?? 0) <= 0) continue;
    const levelDef = getBuildingZoneLevelDef(b);
    const valMult = getZoneTaxValueMultiplier(b);
    const eff = utilities.buildings.get(b.id)?.efficiency ?? 1;

    if (b.type === BuildingType.ZONE_RESIDENTIAL) {
      const cap = Math.max(0, levelDef.populationCapacity);
      resTotalCapacity += cap;
      const w = hasActualResOccupants ? (zonePopMap.get(b.id) ?? 0) : Math.max(1, cap);
      if (w > 0) {
        resWeight += w;
        resValueSum += w * valMult;
        resEffSum += w * (0.5 + 0.5 * eff);
        addServed('residential', w, b);
      }
    } else if (b.type === BuildingType.ZONE_COMMERCIAL) {
      const w = Math.max(1, levelDef.jobs);
      comWeight += w;
      comValueEffSum += w * valMult * eff;
      addServed('commercial', w, b);
    } else if (b.type === BuildingType.ZONE_INDUSTRIAL) {
      const w = Math.max(1, levelDef.jobs);
      indWeight += w;
      indValueEffSum += w * valMult * eff;
      addServed('industrial', w, b);
    }
  }

  const resValueFactor = resWeight > 0 ? resValueSum / resWeight : 1.0;
  const resEffFactor = resWeight > 0 ? resEffSum / resWeight : 1.0;
  const comValueEffFactor = comWeight > 0 ? comValueEffSum / comWeight : 1.0;
  const indValueEffFactor = indWeight > 0 ? indValueEffSum / indWeight : 1.0;

  // Split filled city jobs between commercial and industrial proportionally to offered jobs
  const comShare = jobs > 0 ? commercialJobs / jobs : 0;
  const indShare = jobs > 0 ? industrialJobs / jobs : 0;
  const employedCom = employed * comShare;
  const employedInd = employed * indShare;

  const population = Math.max(0, state.resources.population);
  const touristsCount = countTourists(state);
  const housedPopulation = resTotalCapacity > 0 ? Math.min(population, resTotalCapacity) : 0;
  const housedShare = population > 0 ? housedPopulation / population : (resTotalCapacity > 0 ? 1 : 0);
  // 45% income tax (scales with earners & neighborhood tier) + 55% property tax (scales with occupied housing & utilities)
  const resHousingFactor = 0.45 + 0.55 * housedShare * resEffFactor;

  // Commercial zone utilization also depends on having customers (residents, inbound commuters, tourists).
  const supportedComJobs = Math.max(MIN_JOBS_WANTED, (population + commutersIn) * 0.30 + touristsCount * COMMERCIAL_JOBS_PER_TOURIST);
  const comCustomerUsage = employedCom > 0 ? clamp(supportedComJobs / employedCom, 0.3, 1.0) : 1.0;

  const residents = round2(residentBaseIncome * resValueFactor * resHousingFactor * (rates.residential / 100) * compliance.residential);
  const commercial = round2(
    employedCom * COMMERCIAL_INCOME_PER_JOB * comValueEffFactor * comCustomerUsage * (rates.commercial / 100) * compliance.commercial,
  );
  const industrial = round2(
    employedInd * INDUSTRIAL_INCOME_PER_JOB * indValueEffFactor * (rates.industrial / 100) * compliance.industrial,
  );
  const tourists = round2(touristsCount * TOURIST_SPENDING * (rates.commercial / 100) * compliance.commercial);
  const food = getFoodBalance(state, utilities);
  const agriculture = round2((food.localSales * 6 + food.exports * 3) * (rates.commercial / 100) * compliance.commercial);
  const farmShipments = food.freightYards.filter(yard => yard.shipped > 0)
    .map(yard => ({ yardId: yard.id, units: yard.shipped }));
  const businesses = round2(commercial + industrial + agriculture);
  const users = [
    { of: served.residential, weight: resWeight, count: housedPopulation, power: POWER_BILL.resident, water: WATER_PER_RESIDENT_M3, drained: SEWAGE_SHARE.residential },
    { of: served.commercial, weight: comWeight, count: employedCom, power: POWER_BILL.commercialJob, water: WATER_PER_COMMERCIAL_JOB_M3, drained: SEWAGE_SHARE.commercial },
    { of: served.industrial, weight: indWeight, count: employedInd, power: POWER_BILL.industrialJob, water: WATER_PER_INDUSTRIAL_JOB_M3, drained: SEWAGE_SHARE.industrial },
  ];
  const utilityBills = round2(users.reduce((sum, u) => u.weight === 0 ? sum : sum + u.count / u.weight
    * (u.of.power * u.power + u.of.water * u.water * WATER_PRICE + u.of.sewage * u.water * u.drained * SEWER_PRICE), 0));
  const aid = round2(population * AID_PER_RESIDENT);
  const subsidy = calculateSmallTownSubsidy(state);
  const total = round2(residents + businesses + tourists + utilityBills + aid + subsidy);

  return { residents, commercial, industrial, agriculture, farmShipments, tourists, businesses, utilityBills, aid, subsidy, compliance, total };
}

export function calculateTaxRevenue(state: CityState): number {
  return calculateTaxBreakdown(state).total;
}

/**
 * Calculate budget penalty multiplier (0.5–1.0).
 * When money hits 0, infrastructure starts degrading.
 * Deeper deficit = lower multiplier = lower Maslow targets.
 */
export function calculateBudgetPenalty(money: number): number {
  if (money > 0) return 1.0;
  const deficit = Math.abs(money);
  const multiplier = 1.0 - deficit * DEFICIT_MASLOW_PENALTY_RATE;
  return Math.max(multiplier, MIN_BUDGET_MULTIPLIER);
}

/**
 * Residential tax happiness multiplier (0.55–1.04) applied to Maslow targets.
 * Rates below TAX_COMFORT_RATE (9%) grant a mild happiness bonus;
 * rates above it reduce citizen satisfaction across all needs.
 */
export function calculateTaxPenalty(
  taxRateOrResources: number | Pick<ResourceState, 'taxRate' | 'taxRates'>,
): number {
  const resRate = typeof taxRateOrResources === 'number'
    ? taxRateOrResources
    : getEffectiveTaxRates(taxRateOrResources).residential;
  if (resRate < TAX_COMFORT_RATE) {
    const bonus = Math.min(MAX_TAX_MASLOW_BONUS, (TAX_COMFORT_RATE - resRate) * TAX_MASLOW_BONUS_PER_POINT);
    return 1.0 + bonus;
  }
  const excess = resRate - TAX_COMFORT_RATE;
  return Math.max(0.5, 1.0 - excess * TAX_MASLOW_PENALTY_PER_POINT);
}

export function getBuildingMaintenance(b: PlacedBuilding): number {
  const def = BUILDING_DEFS[b.type];
  let maint = (def?.effects?.maintenance ?? 0) * (b.parcel?.area ?? 1);

  if (isZone(b.type) && b.developmentLevel && b.developmentLevel > 0) {
  }

  const upgradeUpkeepMult = getUpgradeUpkeepMultiplier(b);
  if (upgradeUpkeepMult !== 1) {
    maint = round2(maint * upgradeUpkeepMult);
  }

  const fleetCfg = SERVICE_BUILDING_FLEETS[b.type];
  if (fleetCfg) {
    const effective = getEffectiveFleetSize(b);
    const delta = (effective - fleetCfg.defaultFleet) * fleetCfg.upkeepPerUnit;
    maint = Math.max(round2(maint * 0.4), maint + delta);
  }

  const pumpCfg = UTILITY_PUMP_LEVELS[b.type];
  if (pumpCfg) {
    const level = getEffectivePumpLevel(b);
    maint += (level - pumpCfg.defaultLevel) * pumpCfg.upkeepPerLevel;
  }

  return round2(maint);
}

/** Categorized per-tick maintenance breakdown for transparent budgeting. */
export function calculateExpenseBreakdown(state: CityState): ExpenseBreakdown {
  state = operatingCity(state);
  let utilities = 0;
  let safety = 0;
  let civic = 0;
  let roads = 0;

  for (const b of state.buildings) {
    const maint = getBuildingMaintenance(b);
    if (maint <= 0) continue;

    if (isRoad(b.type) || isRailTrack(b.type) || isRailStation(b.type) || TRANSIT_BUILDING_SET.has(b.type)) {
      roads += maint;
    } else if (isUtilityConduit(b.type) || UTILITY_BUILDING_SET.has(b.type)) {
      utilities += maint;
    } else if (SAFETY_BUILDING_SET.has(b.type)) {
      safety += maint;
    } else {
      civic += maint;
    }
  }

  // Buses and stops of the city's bus lines count as transport.
  roads += getBusLineUpkeep(state);

  const departments = calculateDepartmentCosts(state);
  safety += departments.police + departments.fire;
  civic += departments.education + departments.parks;
  utilities += calculateUtilityRunningCost(state);
  const zones = Math.max(0, state.resources.population) * GENERAL_SERVICES_COST;

  const total = round2(utilities + safety + civic + roads + zones);
  return {
    utilities: round2(utilities),
    safety: round2(safety),
    civic: round2(civic),
    roads: round2(roads),
    zones: round2(zones),
    total,
  };
}

/** Residents the buildings of one department have room for, up to the whole city. */
function residentsServed(state: CityState, types: readonly BuildingType[]): number {
  let room = 0;
  for (const b of state.buildings) {
    if (!types.includes(b.type)) continue;
    const capacity = BUILDING_DEFS[b.type].effects.maslowContributions?.[0]?.capacityServed ?? 0;
    room += capacity * getUpgradeOutputMultiplier(b);
  }
  return Math.min(Math.max(0, state.resources.population), room);
}

/**
 * What the departments spend per tick on the people they serve. It is the same however
 * many stations they share: an extra one adds its own upkeep, not another full crew.
 */
export function calculateDepartmentCosts(state: CityState): { police: number; fire: number; education: number; parks: number } {
  state = operatingCity(state);
  return {
    police: residentsServed(state, [BuildingType.POLICE_STATION, BuildingType.POLICE_HQ]) * DEPARTMENT_COST.police,
    fire: residentsServed(state, [BuildingType.FIRE_STATION, BuildingType.FIRE_HQ]) * DEPARTMENT_COST.fire,
    education: residentsServed(state, [BuildingType.EDU_ELEMENTARY]) * DEPARTMENT_COST.elementary
      + residentsServed(state, [BuildingType.EDU_HIGH_SCHOOL]) * DEPARTMENT_COST.highSchool
      + residentsServed(state, [BuildingType.EDU_LIBRARY]) * DEPARTMENT_COST.library,
    parks: residentsServed(state, [BuildingType.PARK, BuildingType.ART_SCULPTURE_PARK]) * DEPARTMENT_COST.parks,
  };
}

/** Fuel, delivery and treatment per tick, for what the city uses and what it sells to its neighbours. */
function calculateUtilityRunningCost(state: CityState): number {
  const { summary, buildings } = evaluateCityUtilities(state);
  const labor = calculateLaborStats(state);
  const resOccupancy = labor.housingCapacity > 0 ? Math.min(1, Math.max(0, state.resources.population) / labor.housingCapacity) : 0;
  const comFill = labor.commercialJobs > 0 && labor.jobs > 0 ? Math.min(1, (labor.employed * (labor.commercialJobs / labor.jobs)) / labor.commercialJobs) : 0;
  const indFill = labor.industrialJobs > 0 && labor.jobs > 0 ? Math.min(1, (labor.employed * (labor.industrialJobs / labor.jobs)) / labor.industrialJobs) : 0;

  const civicUsage = (Math.max(0, state.resources.population) > 0 || labor.employed > 0) ? 1 : 0;
  let activePower = 0;
  let activeWater = 0;
  let activeSewage = 0;
  for (const b of state.buildings) {
    const st = buildings.get(b.id);
    if (!st) continue;
    let usage = civicUsage;
    if (b.type === BuildingType.ZONE_RESIDENTIAL) usage = resOccupancy;
    else if (b.type === BuildingType.ZONE_COMMERCIAL) usage = comFill;
    else if (b.type === BuildingType.ZONE_INDUSTRIAL) usage = indFill;
    activePower += st.powerDemandMW * st.powerRatio * usage;
    activeWater += st.waterDemandM3 * st.waterRatio * usage;
    activeSewage += st.sewageOutputM3 * st.sewageRatio * usage;
  }

  const sold = { power: 0, water: 0, sewage: 0 };
  for (const deal of state.resources.utilityExports?.deals ?? []) {
    if (deal.kind !== 'waste') sold[deal.kind] += deal.amount;
  }

  const bought = (state.resources.waterImports ?? []).reduce((sum, i) => sum + i.amount, 0);

  const generated = { dynamo: 0, diesel: 0, coal: 0, nuclear: 0 };
  let capacity = 0;
  for (const b of state.buildings) {
    const mw = buildings.get(b.id) ? (BUILDING_DEFS[b.type].effects.powerGenerationMW ?? 0) * getUpgradeOutputMultiplier(b) : 0;
    capacity += mw;
    if (b.type === BuildingType.ENERGY_STEAM_DYNAMO) generated.dynamo += mw;
    if (b.type === BuildingType.ENERGY_DIESEL_GENERATOR) generated.diesel += mw;
    if (b.type === BuildingType.ENERGY_COAL_PLANT) generated.coal += mw;
    if (b.type === BuildingType.ENERGY_NUCLEAR_PLANT) generated.nuclear += mw;
  }
  const usedPower = Math.min(activePower, summary.powerGenerationMW);
  const usedWater = Math.min(activeWater, summary.waterSupplyM3);
  const usedSewage = Math.min(activeSewage, summary.sewageCapacityM3);
  const running = capacity > 0 ? Math.min(1, (usedPower + sold.power) / capacity) : 0;
  return usedPower * POWER_DELIVERY_COST
    + running * (generated.dynamo * FUEL_COST.dynamo + generated.diesel * FUEL_COST.diesel + generated.coal * FUEL_COST.coal + generated.nuclear * FUEL_COST.nuclear)
    // Bought water comes ready to drink: its price covers pumping and treating it.
    + (Math.max(0, usedWater - bought) + sold.water) * WATER_RUNNING_COST
    + (usedSewage + sold.sewage) * SEWAGE_RUNNING_COST;
}

export function calculateMaintenance(state: CityState): number {
  return calculateExpenseBreakdown(state).total;
}

export function calculateNetIncome(state: CityState, taxRevenue = calculateTaxRevenue(state)): number {
  return round2(taxRevenue - calculateMaintenance(state));
}

/** Compute an appropriate initial treasury for a pre-planned town based on its upkeep. */
export function calculatePlannedTownMoney(buildings: PlacedBuilding[]): number {
  const initialUpkeep = buildings.reduce((sum, b) => sum + getBuildingMaintenance(b), 0);
  const runway = Math.round((initialUpkeep * PLANNED_TOWN_RUNWAY_TICKS) / 1e6) * 1e6;
  return clamp(runway, PLANNED_TOWN_MIN_MONEY, PLANNED_TOWN_MAX_MONEY);
}

export function calculatePopulationGrowth(state: CityState): number {
  state = operatingCity(state);
  // When population is managed by PopulationManager (person entities exist),
  // growth is driven by births/deaths/migration — return 0 to avoid double-counting.
  if (state.resources.populationSummary) return 0;

  // Legacy fallback for cities without person entities
  let capacity = 0;
  let jobs = 0;

  for (const b of state.buildings) {
    const def = BUILDING_DEFS[b.type];
    capacity += def?.effects?.populationCapacity ?? 0;
    jobs += def?.effects?.jobs ?? 0;

    if (isZone(b.type) && b.developmentLevel && b.developmentLevel > 0) {
      const levelDef = getBuildingZoneLevelDef(b);
      capacity += levelDef.populationCapacity;
      jobs += levelDef.jobs;
    }
  }

  if (state.resources.population > capacity) {
    const excess = state.resources.population - capacity;
    return -Math.min(excess, Math.max(1, Math.ceil(excess * HOUSING_DISPLACEMENT_RATE)));
  }
  if (state.resources.population >= capacity) return 0;
  if (state.resources.happiness < 30) return -1;
  if (jobs < state.resources.population * 0.5) return 0;

  return Math.min(5, capacity - state.resources.population);
}

export function calculateHappiness(state: CityState): number {
  state = operatingCity(state);
  // When population summary exists, use Maslow-based average happiness
  if (state.resources.populationSummary) {
    return state.resources.populationSummary.averageHappiness;
  }

  // Legacy fallback: building effects + penalties
  const base = 50;

  let buildingEffect = 0;
  let capacity = 0;

  for (const b of state.buildings) {
    const def = BUILDING_DEFS[b.type];
    buildingEffect += (def?.effects?.happiness ?? 0) + getUpgradeHappinessBonus(b);
    capacity += def?.effects?.populationCapacity ?? 0;

    if (isZone(b.type) && b.developmentLevel && b.developmentLevel > 0) {
      const levelDef = getBuildingZoneLevelDef(b);
      buildingEffect += levelDef.happiness;
      capacity += levelDef.populationCapacity;
    }
  }

  const overcrowdingPenalty = capacity > 0 && state.resources.population > capacity
    ? Math.floor((state.resources.population - capacity) / 5) * -2
    : 0;

  const taxPenalty = state.resources.taxRate > 10
    ? -Math.floor((state.resources.taxRate - 10) / 2)
    : 0;

  return base + buildingEffect + overcrowdingPenalty + taxPenalty;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function calculateHousingCapacity(state: CityState): number {
  state = operatingCity(state);
  let capacity = 0;
  for (const b of state.buildings) {
    const def = BUILDING_DEFS[b.type];
    capacity += def?.effects?.populationCapacity ?? 0;
    if (isZone(b.type) && b.developmentLevel && b.developmentLevel > 0) {
      const levelDef = getBuildingZoneLevelDef(b);
      capacity += levelDef.populationCapacity;
    }
  }
  return capacity;
}

/**
 * Housing capacity adjusted for utility habitability.
 * Level-1 pioneer houses still house half their capacity off-grid, while multi-story
 * L2/L3 apartments require power, water, and sewage to attract full tenancy.
 */
export function calculateHabitableHousingCapacity(state: CityState, utilityReport?: UtilityGridReport): number {
  state = operatingCity(state);
  const utilities = utilityReport ?? evaluateCityUtilities(state);
  let capacity = 0;
  for (const b of state.buildings) {
    const def = BUILDING_DEFS[b.type];
    capacity += def?.effects?.populationCapacity ?? 0;
    if (isZone(b.type) && b.type === BuildingType.ZONE_RESIDENTIAL && b.developmentLevel && b.developmentLevel > 0) {
      const levelDef = getBuildingZoneLevelDef(b);
      const eff = utilities.buildings.get(b.id)?.efficiency ?? 1;
      const habitability = b.developmentLevel <= 1 ? (0.5 + 0.5 * eff) : (0.2 + 0.8 * eff);
      capacity += levelDef.populationCapacity * habitability;
    }
  }
  return Math.floor(capacity);
}

export function calculateCityScore(state: CityState): number {
  // Simple score formula: Population + (Money/$500k) + (Happiness * 10)
  // This provides a growth metric based on overall city health and size
  const popScore = state.resources.population;
  const moneyScore = Math.floor(state.resources.money / 500_000);
  const happinessScore = state.resources.happiness * 10;

  return popScore + moneyScore + happinessScore;
}
