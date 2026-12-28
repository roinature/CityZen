import { operatingCity } from './construction.js';
import {
  UTILITY_CONTRACT_MAX_AMOUNT,
  UTILITY_CONTRACT_MAX_APPETITE,
  UTILITY_CONTRACT_MAX_PRICE_RATIO,
  UTILITY_CONTRACT_SHORTFALL_PENALTY,
  UTILITY_EXPORT_NEIGHBOR_BASE,
  UTILITY_EXPORT_NEIGHBOR_PER_RESIDENT,
  UTILITY_EXPORT_PRICE,
  WASTE_PER_RESIDENT,
  WASTE_PER_TRUCK,
} from '../constants/economy.js';
import { contractValue, getCurrencySymbol } from '../constants/money.js';
import {
  BuildingType,
  SERVICE_BUILDING_FLEETS,
  getEffectiveFleetSize,
  isRoad,
  type PlacedBuilding,
} from '../types/building.js';
import type { CityState } from '../types/city.js';
import type {
  UtilityContract,
  UtilityContractStatus,
  UtilityExportDeal,
  UtilityExportKind,
  UtilityExportSummary,
  WaterImport,
  CommuteLink,
} from '../types/resources.js';
import type { EdgeDirection, WorldCityEntry } from '../types/world.js';
import { getNeighborDirection } from './edgeConnections.js';
import { getEffectiveSize } from './placement.js';
import {
  isPowerConductorBuilding,
  isSewageFacilityBuilding,
  isWaterFacilityBuilding,
  type UtilityGridReport,
} from './utilities.js';

/** A town on the next world plot, as the selling city sees it. */
export interface UtilityNeighbor {
  cityId: string;
  name: string;
  /** Edge of the selling city's map that faces this town. */
  direction: EdgeDirection;
  population: number;
  /** Cells on the shared edge where its own water pipes are ready to receive; unknown when absent. */
  waterEntries?: readonly number[];
}

/** World facts a city needs for one simulation tick. */
export interface CityTickContext {
  neighbors?: UtilityNeighbor[];
  /** Water neighbouring towns deliver to this one. */
  waterImports?: WaterImport[];
  /** People travelling to work to and from other towns. */
  commuting?: CommuteLink[];
}

/** Every service a city can sell, in the order contracts are served. */
export const UTILITY_EXPORT_KINDS: readonly UtilityExportKind[] = ['power', 'water', 'sewage', 'waste'];
const KINDS = UTILITY_EXPORT_KINDS;
/** Services carried by a utility network; waste goes by truck over the roads instead. */
const NETWORK_KINDS = ['power', 'water', 'sewage'] as const;
const DIRECTIONS: readonly EdgeDirection[] = ['north', 'south', 'west', 'east'];

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Small towns trade a few kilowatts or kilograms, so amounts keep four decimals. */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Towns on the plots directly north, south, east and west of `cityId`. */
export function findUtilityNeighbors(cityId: string, cities: WorldCityEntry[]): UtilityNeighbor[] {
  const self = cities.find(c => c.cityId === cityId);
  if (!self) return [];
  const neighbors: UtilityNeighbor[] = [];
  for (const other of cities) {
    if (other.cityId === cityId) continue;
    const direction = getNeighborDirection(self.position, other.position);
    if (!direction) continue;
    neighbors.push({
      cityId: other.cityId,
      name: other.name,
      direction,
      population: other.population ?? 0,
    });
  }
  return neighbors;
}

/** How much of a service a neighbouring town of `population` will buy each tick at the market price. */
export function getNeighborUtilityDemand(kind: UtilityExportKind, population: number): number {
  return UTILITY_EXPORT_NEIGHBOR_BASE[kind]
    + UTILITY_EXPORT_NEIGHBOR_PER_RESIDENT[kind] * Math.max(0, population);
}

function carriesService(kind: UtilityExportKind, type: BuildingType): boolean {
  switch (kind) {
    case 'power': return isPowerConductorBuilding(type);
    case 'water': return type === BuildingType.UTILITY_WATER_PIPE || isWaterFacilityBuilding(type);
    case 'sewage': return type === BuildingType.UTILITY_SEWAGE_PIPE || isSewageFacilityBuilding(type);
    case 'waste': return isRoad(type);
  }
}

function edgesTouched(b: PlacedBuilding, size: number): EdgeDirection[] {
  const { w, d } = getEffectiveSize(b.type, b.orientation);
  const x0 = b.position.x;
  const z0 = b.position.z;
  const x1 = x0 + w - 1;
  const z1 = z0 + d - 1;
  const edges: EdgeDirection[] = [];
  if (z0 <= 0) edges.push('north');
  if (z1 >= size - 1) edges.push('south');
  if (x0 <= 0) edges.push('west');
  if (x1 >= size - 1) edges.push('east');
  return edges;
}

/**
 * One outermost grid cell where a line, pipe or facility carrying a service
 * (or, for waste, a road) touches the map edge: a connection point.
 */
export interface UtilityEdgeCell {
  kind: UtilityExportKind;
  direction: EdgeDirection;
  /** Cell index along the edge: x for north/south edges, z for west/east edges. */
  along: number;
}

/** Every edge cell where a power, water or sewage network, or a road for waste, touches the map edge (deduplicated). */
export function getUtilityEdgeCells(buildings: readonly PlacedBuilding[], gridSize: number): UtilityEdgeCell[] {
  const seen = new Set<string>();
  const cells: UtilityEdgeCell[] = [];
  for (const b of buildings) {
    for (const kind of KINDS) {
      if (!carriesService(kind, b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (const direction of edgesTouched(b, gridSize)) {
        const horizontal = direction === 'north' || direction === 'south';
        const start = horizontal ? b.position.x : b.position.z;
        const span = horizontal ? w : d;
        for (let along = Math.max(0, start); along < Math.min(gridSize, start + span); along++) {
          const key = `${kind}:${direction}:${along}`;
          if (seen.has(key)) continue;
          seen.add(key);
          cells.push({ kind, direction, along });
        }
      }
    }
  }
  return cells;
}

/**
 * For each service, the network components that reach each map edge.
 * A component reaches an edge when one of its lines, pipes or facilities
 * sits on the outermost row or column of the grid. Waste collection is one
 * city-wide pool (component 0) that reaches every edge a road touches.
 */
export function getUtilityExportEdges(
  state: CityState,
  report: UtilityGridReport,
): Record<UtilityExportKind, Map<EdgeDirection, Set<number>>> {
  const size = report.gridSize;
  const result = {
    power: new Map<EdgeDirection, Set<number>>(),
    water: new Map<EdgeDirection, Set<number>>(),
    sewage: new Map<EdgeDirection, Set<number>>(),
    waste: new Map<EdgeDirection, Set<number>>(),
  };
  for (const b of state.buildings) {
    for (const kind of KINDS) {
      if (!carriesService(kind, b.type)) continue;
      const comp = kind === 'waste' ? 0 : report.networks[kind].componentOf.get(b.id);
      if (comp === undefined) continue;
      for (const edge of edgesTouched(b, size)) {
        let set = result[kind].get(edge);
        if (!set) {
          set = new Set();
          result[kind].set(edge, set);
        }
        set.add(comp);
      }
    }
  }
  return result;
}

/** Waste the city's own residents produce and its sanitation trucks can collect, t/tick. */
export function calculateWasteBalance(state: CityState): { capacity: number; generated: number } {
  state = operatingCity(state);
  let trucks = 0;
  for (const b of state.buildings) {
    if (SERVICE_BUILDING_FLEETS[b.type]?.kind !== 'garbage') continue;
    trucks += getEffectiveFleetSize(b);
  }
  return {
    capacity: trucks * WASTE_PER_TRUCK,
    generated: Math.max(0, state.resources.population) * WASTE_PER_RESIDENT,
  };
}

/**
 * Share of its market-price demand a buyer takes at `price`.
 * 1 at the market price, rising to UTILITY_CONTRACT_MAX_APPETITE as the price
 * falls toward zero, and falling to 0 at UTILITY_CONTRACT_MAX_PRICE_RATIO
 * times the market price.
 */
export function getBuyerAppetite(kind: UtilityExportKind, price: number): number {
  if (!Number.isFinite(price)) return 0;
  const ratio = Math.max(0, price) / UTILITY_EXPORT_PRICE[kind];
  if (ratio >= UTILITY_CONTRACT_MAX_PRICE_RATIO) return 0;
  if (ratio >= 1) return (UTILITY_CONTRACT_MAX_PRICE_RATIO - ratio) / (UTILITY_CONTRACT_MAX_PRICE_RATIO - 1);
  return 1 + (UTILITY_CONTRACT_MAX_APPETITE - 1) * (1 - ratio);
}

/** How much of a service a town of `population` will take each tick at `price`. */
export function getBuyerDemandAtPrice(kind: UtilityExportKind, population: number, price: number): number {
  return getNeighborUtilityDemand(kind, population) * getBuyerAppetite(kind, price);
}

/** The spare capacity of each network component, and for waste the city-wide pool. Water bought in is never spare. */
function spareCapacity(state: CityState, report: UtilityGridReport): Record<UtilityExportKind, number[]> {
  const waste = calculateWasteBalance(state);
  const spare = {} as Record<UtilityExportKind, number[]>;
  for (const kind of NETWORK_KINDS) {
    const net = report.networks[kind];
    spare[kind] = (net.own ?? net.capacity).map((cap, i) => Math.max(0, cap - (net.demand[i] ?? 0)));
  }
  spare.waste = [Math.max(0, waste.capacity - waste.generated)];
  return spare;
}

/** Contracts in the order they are served: by service, then oldest first. */
function serviceOrder(contracts: readonly UtilityContract[]): UtilityContract[] {
  return [...contracts].sort((a, b) =>
    KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)
    || a.signedAtTick - b.signedAtTick
    || a.id.localeCompare(b.id));
}

interface Allocation {
  deals: UtilityExportDeal[];
  /** Spare capacity left per component after the contracts were served. */
  spare: Record<UtilityExportKind, number[]>;
  edges: Record<UtilityExportKind, Map<EdgeDirection, Set<number>>>;
}

export function allocateContracts(
  state: CityState,
  report: UtilityGridReport,
  neighbors: readonly UtilityNeighbor[],
  contracts: readonly UtilityContract[],
): Allocation {
  const edges = getUtilityExportEdges(state, report);
  const spare = spareCapacity(state, report);
  const byCity = new Map(neighbors.map(n => [n.cityId, n]));
  const deals: UtilityExportDeal[] = [];

  for (const contract of serviceOrder(contracts)) {
    const { kind } = contract;
    const neighbor = byCity.get(contract.cityId);
    const base = {
      contractId: contract.id,
      kind,
      cityId: contract.cityId,
      cityName: neighbor?.name ?? contract.cityName,
      contracted: contract.amount,
      price: contract.price,
      ...(contract.entry ? { entry: contract.entry } : {}),
    };
    if (!neighbor) {
      deals.push({ ...base, requested: 0, amount: 0, neighborDemand: 0, income: 0, penalty: 0, status: 'no-town' });
      continue;
    }

    // A town that asked for the water takes all of it, as long as its own pipe is there.
    const { entry } = contract;
    const cut = entry !== undefined && neighbor.waterEntries !== undefined && !neighbor.waterEntries.includes(entry.along);
    const buyerWants = entry ? contract.amount : getBuyerDemandAtPrice(kind, neighbor.population, contract.price);
    const requested = Math.min(contract.amount, buyerWants);
    const comps = cut ? undefined : edges[kind].get(neighbor.direction);

    let delivered = 0;
    if (comps) {
      let wanted = requested;
      for (const comp of [...comps].sort((a, b) => a - b)) {
        if (wanted <= 1e-9) break;
        const take = Math.min(spare[kind][comp] ?? 0, wanted);
        if (take <= 0) continue;
        spare[kind][comp] -= take;
        wanted -= take;
        delivered += take;
      }
    }

    const shortfall = Math.max(0, requested - delivered);
    let status: UtilityContractStatus;
    if (requested <= 1e-6) status = 'no-buyer';
    else if (!comps || comps.size === 0) status = 'no-connection';
    else if (shortfall > 1e-6) status = 'short';
    else if (requested < contract.amount - 1e-6) status = 'buyer-limited';
    else status = 'delivering';

    deals.push({
      ...base,
      direction: neighbor.direction,
      requested: round4(requested),
      amount: round4(delivered),
      neighborDemand: round4(buyerWants),
      income: contractValue(delivered, contract.price),
      // A town that really receives the water simply pays for less of it.
      penalty: entry ? 0 : round2(contractValue(shortfall, contract.price) * UTILITY_CONTRACT_SHORTFALL_PENALTY),
      status,
    });
  }

  return { deals, spare, edges };
}

/**
 * Serve the city's supply contracts with neighbouring towns for one tick.
 *
 * Each contract sends one service to one neighbour, through a network that
 * reaches the map edge facing it (a power line, water pipe or sewer pipe, or a
 * road for waste trucks). The buyer takes the contracted amount, or less when
 * the agreed price is high enough to cut what it wants. Only spare capacity is
 * sold, so a contract never takes service away from the city's own buildings.
 * What the buyer ordered but the city could not deliver costs a penalty.
 * Contracts are served oldest first, so two never sell the same spare twice.
 */
export function calculateUtilityExports(
  state: CityState,
  report: UtilityGridReport,
  neighbors: readonly UtilityNeighbor[],
  contracts: readonly UtilityContract[] = state.resources.utilityContracts ?? [],
): UtilityExportSummary {
  state = operatingCity(state);
  const waste = calculateWasteBalance(state);
  const wasteSummary = { capacity: round4(waste.capacity), generated: round4(waste.generated) };
  if (contracts.length === 0) return { deals: [], income: 0, penalties: 0, waste: wasteSummary };

  const { deals } = allocateContracts(state, report, neighbors, contracts);
  const earned = deals.reduce((sum, d) => sum + d.income, 0);
  const penalties = deals.reduce((sum, d) => sum + d.penalty, 0);
  return {
    deals,
    income: round2(earned - penalties),
    penalties: round2(penalties),
    waste: wasteSummary,
  };
}

/** What a connection point offers for one service to one neighbour, to price a contract against. */
export interface UtilityContractQuote {
  kind: UtilityExportKind;
  cityId: string;
  direction: EdgeDirection;
  /** A line, pipe or road reaches the edge facing the town. */
  connected: boolean;
  /** Spare capacity this contract could draw on, after the city's other contracts are served. */
  available: number;
  /** Market price per unit. */
  marketPrice: number;
  /** What the town takes at the market price. */
  marketDemand: number;
  /** What the town takes at the quoted price. */
  buyerDemand: number;
  /** Highest price at which the town still buys anything. */
  maxPrice: number;
}

/**
 * Quote a contract for `kind` with `neighbor` at `price`, as if the city's
 * other contracts were already served. Pass the contract being amended, if
 * any, as `ignoreContractId` so its own share counts as available.
 */
export function quoteUtilityContract(
  state: CityState,
  report: UtilityGridReport,
  neighbor: UtilityNeighbor,
  neighbors: readonly UtilityNeighbor[],
  kind: UtilityExportKind,
  price: number,
  ignoreContractId?: string,
): UtilityContractQuote {
  const others = (state.resources.utilityContracts ?? []).filter(c =>
    c.id !== ignoreContractId && !(c.kind === kind && c.cityId === neighbor.cityId));
  const { spare, edges } = allocateContracts(state, report, neighbors, others);
  const comps = edges[kind].get(neighbor.direction);
  let available = 0;
  for (const comp of comps ?? []) available += spare[kind][comp] ?? 0;
  const marketPrice = UTILITY_EXPORT_PRICE[kind];
  const held = state.resources.utilityContracts?.find(c => c.kind === kind && c.cityId === neighbor.cityId);
  return {
    kind,
    cityId: neighbor.cityId,
    direction: neighbor.direction,
    connected: !!comps && comps.size > 0,
    available: round4(available),
    marketPrice,
    marketDemand: round4(getNeighborUtilityDemand(kind, neighbor.population)),
    // A town that asked for the water takes whatever the deal says.
    buyerDemand: held?.entry ? UTILITY_CONTRACT_MAX_AMOUNT : round4(getBuyerDemandAtPrice(kind, neighbor.population, price)),
    maxPrice: marketPrice * UTILITY_CONTRACT_MAX_PRICE_RATIO,
  };
}

/** The terms a player asks for when signing or amending a contract. */
export interface UtilityContractRequest {
  kind: UtilityExportKind;
  cityId: string;
  cityName?: string;
  amount: number;
  price: number;
}

/** Check a contract request's terms; returns the reason it is refused, or null when it is fine. */
export function validateUtilityContract(req: UtilityContractRequest): string | null {
  if (!(KINDS as readonly string[]).includes(req.kind)) return 'Unknown service';
  if (typeof req.cityId !== 'string' || req.cityId.length === 0) return 'No buyer selected';
  if (!Number.isFinite(req.amount) || req.amount <= 0) return 'Amount must be more than zero';
  if (req.amount > UTILITY_CONTRACT_MAX_AMOUNT) return `Amount can be at most ${UTILITY_CONTRACT_MAX_AMOUNT.toLocaleString()}`;
  const maxPrice = UTILITY_EXPORT_PRICE[req.kind] * UTILITY_CONTRACT_MAX_PRICE_RATIO;
  if (!Number.isFinite(req.price) || req.price <= 0) return 'Price must be more than zero';
  if (req.price > maxPrice + 1e-9) return `No town pays more than ${getCurrencySymbol()}${maxPrice.toFixed(2)} per unit`;
  return null;
}

/** Amount bought per resident and market price before quantities were made real. */
const OLD_SCALE: Record<UtilityExportKind, { perResident: number; price: number }> = {
  power: { perResident: 0.04, price: 0.15 },
  water: { perResident: 0.25, price: 0.01 },
  sewage: { perResident: 0.2, price: 0.012 },
  waste: { perResident: 0.02, price: 0.25 },
};
/** Market price between then and when prices became real dollars. */
const OLD_PRICE: Record<UtilityExportKind, number> = { power: 12.5, water: 0.19, sewage: 0.23, waste: 54 };

/**
 * Restates a contract signed before quantities or prices were made real: the same share of the
 * buyer's demand, at the same price against the market. Contracts already real are unchanged.
 */
export function toRealUnits(contract: UtilityContract): UtilityContract {
  if (contract.realUnits && contract.realMoney) return contract;
  const { kind } = contract;
  const old = OLD_SCALE[kind];
  return {
    ...contract,
    amount: contract.realUnits ? contract.amount
      : round4(contract.amount * UTILITY_EXPORT_NEIGHBOR_PER_RESIDENT[kind] / old.perResident),
    price: round4(contract.price * UTILITY_EXPORT_PRICE[kind] / (contract.realUnits ? OLD_PRICE[kind] : old.price)),
    realUnits: true,
    realMoney: true,
  };
}
