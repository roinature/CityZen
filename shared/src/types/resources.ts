import type { MaslowState } from './person.js';
import type { EdgeDirection } from './world.js';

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
  /** Yearly interest (0.04 = 4%). On loans from before prices were real, flat interest over the whole term. */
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
  /** Buildings with electric light, in eras where it is a comfort that none of them need. */
  electrifiedBuildings?: number;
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

/** 'alert' when buildings go without a utility, 'warn' when it is close to running short. */
export type UtilityWarningLevel = 'warn' | 'alert';

/** The utilities a town has trouble with; one that is fine is left out. */
export type UtilityWarnings = Partial<Record<'power' | 'water' | 'sewage', UtilityWarningLevel>>;

/**
 * A service a city can sell to a neighbouring town: power over a line, water
 * and sewage treatment through a pipe, and waste collection by truck over a road.
 */
export type UtilityExportKind = 'power' | 'water' | 'sewage' | 'waste';

/**
 * A standing agreement to supply a neighbouring town with one service.
 * The player signs it at a connection point on the map edge and sets how much
 * to deliver each tick and at what price.
 */
export interface UtilityContract {
  id: string;
  kind: UtilityExportKind;
  /** The buying town. */
  cityId: string;
  /** The buying town's name, for display; refreshed from the world each tick. */
  cityName: string;
  /** Amount committed each tick: MW of power, m³ of water or sewage, tonnes of waste. */
  amount: number;
  /** Agreed price per unit. */
  price: number;
  signedAtTick: number;
  /** Missing on contracts saved before quantities were made real; those are converted when the city loads. */
  realUnits?: true;
  /** Missing on contracts whose price was set before prices were real dollars; converted on load too. */
  realMoney?: true;
  /**
   * Where the pipe crosses into the buying town, as seen from the seller. Set on deals the
   * buying town asked for: it really receives the water and pays for it. Any other contract
   * sells to the buyer's residents at large, and changes nothing in that town.
   */
  entry?: UtilityEntry;
}

/** A cell on a town's map edge: x along north and south edges, z along west and east ones. */
export interface UtilityEntry {
  direction: 'north' | 'south' | 'east' | 'west';
  along: number;
}

/** Water a town is receiving from a neighbour, through its pipe on the edge they share. */
export interface WaterImport {
  cityId: string;
  cityName: string;
  /** Edge of the receiving town, and the cell on it, where the water comes in. */
  direction: UtilityEntry['direction'];
  along: number;
  /** m³ per tick. */
  amount: number;
  /** Price per m³. */
  price: number;
}

/**
 * How a contract went in the last tick.
 *  - delivering: the buyer took the whole amount and the city supplied it.
 *  - buyer-limited: the buyer wanted less than the contracted amount at this price; all of it was supplied.
 *  - short: the city could not supply everything the buyer took, and pays a penalty on the shortfall.
 *  - no-connection: no line, pipe or road reaches the edge facing the buyer; the whole order is short.
 *  - no-buyer: the price is so high the buyer takes nothing.
 *  - no-town: the buying town is no longer next to this one.
 */
export type UtilityContractStatus =
  | 'delivering' | 'buyer-limited' | 'short' | 'no-connection' | 'no-buyer' | 'no-town';

/** One contract's result in the last tick. */
export interface UtilityExportDeal {
  contractId: string;
  kind: UtilityExportKind;
  cityId: string;
  cityName: string;
  /** Edge of this city's map facing the buyer; absent when the buyer is no longer a neighbour. */
  direction?: 'north' | 'south' | 'east' | 'west';
  /** Amount the contract commits to. */
  contracted: number;
  /** Agreed price per unit. */
  price: number;
  /** What the buyer takes this tick: the contracted amount, or less if it wants less at this price. */
  requested: number;
  /** Amount actually delivered (MW, m³ or t). */
  amount: number;
  /** What the buyer would take of this service at the agreed price, with no contract limit. */
  neighborDemand: number;
  /** Money earned per tick from what was delivered, before the penalty. */
  income: number;
  /** Penalty paid per tick for what was requested but not delivered. */
  penalty: number;
  status: UtilityContractStatus;
  /** Set when the buying town really receives this; see UtilityContract. */
  entry?: UtilityEntry;
}

export interface UtilityExportSummary {
  deals: UtilityExportDeal[];
  /** Money earned per tick from all contracts, after penalties (can be negative). */
  income: number;
  /** Total shortfall penalties per tick, already taken out of `income`. */
  penalties?: number;
  /** City-wide waste collection: truck capacity and what the city's own residents produce, t/tick. */
  waste?: { capacity: number; generated: number };
}

/** People travelling between this town and one other: to work by road, train or plane, and as tourists by plane. */
export interface CommuteLink {
  cityId: string;
  cityName: string;
  /** Residents of the other town who work here. */
  incoming: number;
  /** Residents of this town who work there. */
  outgoing: number;
  /** How many of them come by train; absent when no train runs between the towns. */
  incomingByRail?: number;
  outgoingByRail?: number;
  /** How many of them fly; absent when no planes fly between the towns. */
  incomingByAir?: number;
  outgoingByAir?: number;
  /** Tourists in this town today from the other one, and the other way round; absent when no planes fly. */
  touristsIn?: number;
  touristsOut?: number;
  /** Edge of this town the road to the other one crosses; absent when no road joins them. */
  roadDirection?: EdgeDirection;
  /** Edge of this town the train to the other one leaves by, which may first cross other towns. */
  railDirection?: EdgeDirection;
  /** Jobless residents of the other town who would work here if there were more jobs; absent when none. */
  available?: number;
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

export interface FarmShipment {
  yardId: string;
  units: number;
}

export interface ResourceState {
  money: number;
  /** Missing on cities saved before money was in real dollars; those are converted when the city loads. */
  realMoney?: true;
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
  /** Supply contracts with neighbouring towns, signed at connection points on the map edge. */
  utilityContracts?: UtilityContract[];
  /** How each supply contract went in the last tick. */
  utilityExports?: UtilityExportSummary;
  /** Produce loaded at freight yards during the last tick. */
  farmShipments?: FarmShipment[];
  /** Water coming in from neighbouring towns this tick. */
  waterImports?: WaterImport[];
  /** Commuters and tourists to and from each town connected by road, rail or air. */
  commuting?: CommuteLink[];
}
