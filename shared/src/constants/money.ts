import { HOURS_PER_YEAR, REAL_DERIVED, REAL_WORLD, dollars2025 } from './realWorld.js';

/**
 * The city's budget in real 2025 dollars, worked out from realWorld.ts, or from
 * MONEY_ESTIMATES when no source was found. What things cost to build is in buildCosts.ts.
 *
 * Prices and yearly budgets are real, but the calendar is not: a town that grows
 * from 10 people to 1,000 in a few game weeks can't wait decades for its taxes.
 * So a game day is settled as one budget year, and everything charged per tick is
 * a yearly figure spread over BUDGET_YEAR_TICKS.
 */

export const BUDGET_YEAR_TICKS = 24;

interface Estimate {
  value: number;
  unit: string;
  /** Why this number, since there is no source to point to. */
  why: string;
}

const est = (value: number, unit: string, why: string): Estimate => ({ value, unit, why });

/** Judgement calls. Replace one with a sourced figure in realWorld.ts whenever a source turns up. */
export const MONEY_ESTIMATES = {
  dynamoFuel: est(4, 'times the coal a modern plant burns', 'Early steam engines turned under a tenth of their fuel into power.'),
  dieselHeatRate: est(10, 'million Btu per MWh', 'A small engine turning about a third of its fuel into power.'),
  generalServices: est(2_200, '$ per resident per year', 'Administration, courts, welfare, health and pensions: what real local governments have left after the departments priced here, construction, and utilities.'),
  businessShare: est(0.3, 'share of local taxes paid by businesses', 'Property and sales taxes fall on both; homes pay most.'),
  waterOperating: est(0.9, '$ per m³', 'Same as sewage treatment. Plant studies give $0.6 and up.'),
  wholesaleWater: est(0.5, 'share of the retail price', 'The buying town still pays for its own pipes and billing.'),
  wasteCollection: est(120, '$ per tonne', 'Crew and truck, on top of the landfill fee.'),

  cruiser: est(30_000, '$ per year', 'A $75,000 car over four years, with fuel and repairs. Officers are in the police budget.'),
  fireEngine: est(100_000, '$ per year', 'A $1M engine over 15 years, with repairs. Crews are in the fire budget.'),
  ambulance: est(60_000, '$ per year', 'A $300,000 vehicle over seven years, with fuel and repairs.'),
  garbageTruck: est(200_000, '$ per year', 'A $400,000 truck over ten years, with fuel, repairs and its crew.'),
  taxi: est(20_000, '$ per year', 'The car itself; fares pay the driver.'),
  bus: est(400_000, '$ per year', 'About 3,000 hours of service at $160 an hour, less fares.'),
  busStop: est(1_500, '$ per year', 'Cleaning and repairs.'),
  busStopBuild: est(15_000, '$', 'Pad, sign and shelter.'),

  touristSpending: est(200, '$ per visitor per day', 'Room, meals, shopping and tickets.'),

  foundingCapital: est(75e6, '$', 'Design choice: enough for the first streets, wind power, a well, sewage works, police, fire and a clinic.'),
  smallTownAid: est(1.5e6, '$ per year', 'Design choice: carries the standing cost of the first public buildings until there are enough taxpayers.'),
  creditBase: est(20e6, '$', 'Design choice: what lenders allow a town with no track record.'),
  debtFloor: est(5e6, '$', 'Design choice: short-term notes a city can run up before services fail.'),
  robberyLoss: est(250_000, '$ at most', 'Design choice.'),
  sewageCleanup: est(250_000, '$', 'Pumping out, disinfecting and repairs.'),
  carRepair: est(6_000, '$', 'Bodywork on a badly damaged car.'),
  fullTank: est(45, '$', '14 gallons at about $3.20.'),
} as const satisfies Record<string, Estimate>;

const E = MONEY_ESTIMATES;
const { education, finance, leisure, power, waste } = REAL_WORLD;
const D = REAL_DERIVED;

/** A yearly sum as what is charged each tick. */
export const perTick = (perYear: number): number => Math.round(perYear / BUDGET_YEAR_TICKS * 100) / 100;

/** Hours of real time one tick of budget stands for. */
const HOURS_PER_TICK = HOURS_PER_YEAR / BUDGET_YEAR_TICKS;

// ── Income ───────────────────────────────────────────────────

/** Tax rate (%) at which a city raises what real local governments do. */
const TYPICAL_TAX_RATE = 9;
/** Jobs in the city for each resident, in the typical city the figures below are set for. */
const TYPICAL_JOBS_PER_RESIDENT = 0.5;
/** Workers of working age earn most of a town's income, so the average resident is taxed on less. */
const TYPICAL_RESIDENT_WEIGHT = 7 / 11;

const taxBase = D.localOwnRevenuePerResident / (TYPICAL_TAX_RATE / 100);
/** Yearly taxable income of a working adult, which comes out close to what one earns. */
const ADULT_TAX_BASE = taxBase * (1 - E.businessShare.value) / TYPICAL_RESIDENT_WEIGHT;
const JOB_TAX_BASE = taxBase * E.businessShare.value / TYPICAL_JOBS_PER_RESIDENT;

/** Taxable $ per tick. */
export const TAXABLE = {
  youngAdult: perTick(ADULT_TAX_BASE * 8 / 11),
  adult: perTick(ADULT_TAX_BASE),
  elder: perTick(ADULT_TAX_BASE * 4 / 11),
  averageResident: perTick(ADULT_TAX_BASE * TYPICAL_RESIDENT_WEIGHT),
  commercialJob: perTick(JOB_TAX_BASE * 1.08),
  industrialJob: perTick(JOB_TAX_BASE * 0.92),
  /** What one visitor, there all year round, spends. */
  tourist: perTick(E.touristSpending.value * 365),
} as const;

/** State and federal money for each resident, $ per tick. */
export const AID_PER_RESIDENT = perTick(D.localTransfersPerResident);

/** What customers pay the city for utilities, $ per tick for each resident or filled job. */
const KWH_PER_JOB = power.commercialUsePerWorker.value;
const electricity = (kwh: number, price: typeof power.homePrice | typeof power.commercialPrice | typeof power.industrialPrice): number =>
  perTick(kwh * dollars2025(price));
export const POWER_BILL = {
  resident: electricity(D.homeKwhPerResident, power.homePrice),
  commercialJob: electricity(KWH_PER_JOB, power.commercialPrice),
  industrialJob: electricity(D.factoryKwhPerJob, power.industrialPrice),
} as const;
/** $ per tick for each m³ per hour used. */
export const WATER_PRICE = D.waterPricePerM3 * HOURS_PER_TICK;
export const SEWER_PRICE = D.sewerPricePerM3 * HOURS_PER_TICK;

// ── Running costs ────────────────────────────────────────────

/**
 * Yearly cost of each department for every resident it serves: wages, mostly. It
 * depends on how many people there are, not on how many stations they have.
 */
export const DEPARTMENT_COST = {
  police: perTick(D.policeSpendingPerResident),
  fire: perTick(D.fireSpendingPerResident),
  elementary: perTick(dollars2025(education.spendingPerStudent) * D.youngerStudentsPerResident),
  highSchool: perTick(dollars2025(education.spendingPerStudent) * D.olderStudentsPerResident),
  library: perTick(dollars2025(education.librarySpending)),
  parks: perTick(leisure.parkSpending.value),
} as const;
export const GENERAL_SERVICES_COST = perTick(E.generalServices.value);

/** $ per tick for each MW delivered: lines and billing, and fuel by the kind of plant. */
const perMW = (dollarsPerMWh: number): number => dollarsPerMWh * HOURS_PER_TICK;
export const POWER_DELIVERY_COST = perMW(power.deliveryShare.value * dollars2025(power.averagePrice) * 1000);
export const FUEL_COST = {
  coal: perMW(dollars2025(power.coalFuel) + dollars2025(power.coalVariableOperating)),
  dynamo: perMW(dollars2025(power.coalFuel) * E.dynamoFuel.value),
  diesel: perMW(dollars2025(power.petroleumFuel) * E.dieselHeatRate.value),
  nuclear: perMW(dollars2025(power.nuclearFuel) + dollars2025(power.nuclearVariableOperating)),
} as const;
/** $ per tick for each m³ per hour treated. */
export const WATER_RUNNING_COST = E.waterOperating.value * HOURS_PER_TICK;
export const SEWAGE_RUNNING_COST = D.sewageOperatingPerM3 * HOURS_PER_TICK;

/** $ per tick of one vehicle. */
export const VEHICLE_COST = {
  cruiser: perTick(E.cruiser.value),
  fireEngine: perTick(E.fireEngine.value),
  ambulance: perTick(E.ambulance.value),
  garbageTruck: perTick(E.garbageTruck.value),
  taxi: perTick(E.taxi.value),
  bus: perTick(E.bus.value),
} as const;

/** $ per tick for each pump level above the first: wear and repairs. Electricity is counted in MW. */
export const PUMP_LEVEL_COST = {
  tower: perTick(60_000),
  pumpStation: perTick(80_000),
  treatmentPlant: perTick(450_000),
  sewageStation: perTick(170_000),
  sewagePlant: perTick(330_000),
} as const;

// ── Trade with neighbouring towns ────────────────────────────

const TONNES_PER_US_TON = 0.90718474;

/** Going rate: $ per MWh, per m³ and per tonne. */
export const TRADE_PRICE = {
  power: Math.round((1 - power.deliveryShare.value) * dollars2025(power.averagePrice) * 1000),
  water: Math.round(D.waterPricePerM3 * E.wholesaleWater.value * 100) / 100,
  sewage: Math.round(D.sewerPricePerM3 * E.wholesaleWater.value * 100) / 100,
  waste: Math.round(dollars2025(waste.tipFee) / TONNES_PER_US_TON + E.wasteCollection.value),
} as const;

/** $ paid each tick for a steady supply of `amount` (MW, or m³ or tonnes per hour) at `price` per MWh, m³ or tonne. */
export function contractValue(amount: number, price: number): number {
  return Math.round(amount * price * HOURS_PER_TICK * 100) / 100;
}

// ── Borrowing ────────────────────────────────────────────────

/** Real years are game days here, so a 30-year bond runs for 30 days. Rates are yearly, for an AAA city. */
export const BOND_RATES = [
  { days: 5, interestRate: finance.municipalBondYield5.value },
  { days: 10, interestRate: finance.municipalBondYield10.value },
  // No 20-year yield was found: two thirds of the way from the 10-year to the 30-year.
  { days: 20, interestRate: 0.0375 },
  { days: 30, interestRate: finance.municipalBondYield30.value },
] as const;
export const LOCAL_DEBT_PER_RESIDENT = Math.round(D.localDebtPerResident / 100) * 100;

/** What $1 from a save made before prices were real is worth now: the same share of a founding treasury. */
export const OLD_FOUNDING_CAPITAL = 15_000;
export const OLD_MONEY_WORTH = E.foundingCapital.value / OLD_FOUNDING_CAPITAL;

let currency = '$';

/** Sets what money is counted in, `$` when left out. Symbols come from DLC carts and end up in markup, so they are kept short and plain. */
export function setCurrencySymbol(symbol?: string): void {
  currency = [...(symbol ?? '').replace(/[<>&"'`\s]/g, '')].slice(0, 4).join('') || '$';
}

export function getCurrencySymbol(): string {
  return currency;
}

/** "$45", "$25,000", "$9.7M", "$2.6B": sums from a tank of petrol to a nuclear plant, to three digits or so. */
export function formatMoney(amount: number, digits = 3): string {
  const size = Math.abs(amount);
  const sign = amount < 0 && size >= 0.005 ? '−' : '';
  for (const [scale, suffix] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']] as const) {
    // Anything under $100,000 reads better written out.
    if (size >= (suffix === 'k' ? 1e5 : scale) * 0.9995) return `${sign}${currency}${Number((size / scale).toPrecision(digits)).toLocaleString('en-US')}${suffix}`;
  }
  return `${sign}${currency}${size.toLocaleString('en-US', { maximumFractionDigits: size < 100 ? 2 : 0 })}`;
}

/** A sum charged every tick, as the yearly budget it adds up to. */
export function formatYearly(amountPerTick: number): string {
  return `${formatMoney(amountPerTick * BUDGET_YEAR_TICKS)}/yr`;
}
