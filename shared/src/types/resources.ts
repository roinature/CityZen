import type { MaslowState } from './person.js';

export interface DemandState {
  residential: number;
  commercial: number;
  industrial: number;
}

export interface PopulationSummary {
  total: number;
  children: number;
  teens: number;
  youngAdults: number;
  adults: number;
  elders: number;
  averageHappiness: number;
  averageMaslow: MaslowState;
}

export interface ZonePopulationEntry {
  buildingId: string;
  population: number;
  capacity: number;
}

export interface Loan {
  id: string;
  /** Amount paid into the treasury when the loan was taken. */
  principal: number;
  /** Flat interest over the whole term (0.1 = 10%). */
  interestRate: number;
  termDays: number;
  /** principal + interest. */
  totalDue: number;
  /** Still owed. Falls by paymentPerTick each tick the city can pay. */
  remaining: number;
  paymentPerTick: number;
  takenAtTick: number;
}

export interface UtilitySummary {
  powerGenerationMW: number;
  powerDemandMW: number;
  powerLoadPct: number;
  poweredBuildings: number;
  unpoweredBuildings: number;
  brownoutBuildings: number;
  powerSubgrids: number;

  waterSupplyM3: number;
  waterDemandM3: number;
  waterLoadPct: number;
  wateredBuildings: number;
  unwateredBuildings: number;
  activeWaterSources: number;

  sewageCapacityM3: number;
  sewageDemandM3: number;
  sewageLoadPct: number;
  drainedBuildings: number;
  backedUpBuildings: number;
}

export type UtilityExportKind = 'power' | 'water' | 'sewage';

/** One utility service sold to a neighbouring town this tick. */
export interface UtilityExportDeal {
  kind: UtilityExportKind;
  cityId: string;
  cityName: string;
  /** Edge of this city's map that the selling line or pipe crosses. */
  direction: 'north' | 'south' | 'east' | 'west';
  /** Amount sold: MW for power, m³ for water and for treated sewage. */
  amount: number;
  /** What the neighbour wants of this service; `amount` is below it when the surplus runs short. */
  neighborDemand: number;
  /** Money earned per tick. */
  income: number;
}

export interface UtilityExportSummary {
  deals: UtilityExportDeal[];
  /** Total money earned per tick from all deals. */
  income: number;
}

export interface TaxRates {
  residential: number;
  commercial: number;
  industrial: number;
}

export type CreditRating = 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'B';

export interface CityMilestone {
  id: string;
  label: string;
  population: number;
  grant: number;
}

export interface ResourceState {
  money: number;
  population: number;
  happiness: number;
  /** Average / legacy unified tax rate (1-25). Kept in sync with taxRates. */
  taxRate: number;
  /** Per-sector tax rates (1-25 each). Optional for backward compatibility with older saves. */
  taxRates?: TaxRates;
  /** IDs of population milestones whose one-time charter grants have been awarded. */
  claimedMilestones?: string[];
  demand: DemandState;
  populationSummary?: PopulationSummary;
  zonePopulations?: ZonePopulationEntry[];
  loans?: Loan[];
  utilities?: UtilitySummary;
  /** Power, water and sewage service sold to neighbouring towns in the last tick. */
  utilityExports?: UtilityExportSummary;
}
