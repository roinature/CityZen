import { BUILDING_DEFS } from '../constants/buildings.js';
import { UTILITY_CONTRACT_MAX_COUNT, UTILITY_EXPORT_PRICE } from '../constants/economy.js';
import { contractValue } from '../constants/money.js';
import { BuildingType } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import type { WaterImport } from '../types/resources.js';
import type { EdgeDirection, WorldCityEntry } from '../types/world.js';
import { operatingCity } from './construction.js';
import { getOppositeDirection } from './edgeConnections.js';
import { CARDINAL, searchField } from './gridSearch.js';
import { getEffectiveSize } from './placement.js';
import { edgeCellPosition, evaluateCityUtilities } from './utilities.js';
import { allocateContracts, findUtilityNeighbors, getUtilityEdgeCells, type UtilityNeighbor } from './utilityExports.js';

/** Share of its own capacity a town keeps back for itself when a neighbour asks for water. */
const SELLER_RESERVE = 0.2;

/** A town's live state, or null when this game does not run it. */
export type TownSource = (cityId: string) => CityState | null;

/** A neighbouring town that can spare water, as the buying town sees it. */
export interface WaterSupplier {
  cityId: string;
  name: string;
  /** Edge of the buying town that faces the supplier. */
  direction: EdgeDirection;
  price: number;
  /** The deal already in force, with what it can deliver. */
  current?: { along: number; amount: number };
  /** m³ per tick it could deliver on top of that. */
  available: number;
  /** For each cell along the shared edge, what bringing the supplier's own pipe there costs. */
  pipeCost: ArrayLike<number>;
  /** The supplier's cells that still need a pipe to get there, from its network outward. */
  pipesTo(along: number): Position[];
}

/** Terms of a water deal for the supplying town to carry out. */
export interface WaterDeal {
  cityId: string;
  cityName: string;
  /** Edge of the supplying town that faces the buyer. */
  direction: EdgeDirection;
  along: number;
  amount: number;
  price: number;
  pipes: Position[];
}

/** What a steady `amount` m³ per hour of a neighbour's water costs per tick at `price` per m³. */
export function waterCost(amount: number, price: number): number {
  return contractValue(amount, price);
}

/** What a town pays its neighbours for water each tick. */
export function waterImportCost(state: CityState): number {
  const cost = (state.resources.waterImports ?? []).reduce((sum, i) => sum + waterCost(i.amount, i.price), 0);
  return Math.round(cost * 100) / 100;
}

/** Water the neighbours sent this town on their last tick. */
export function collectWaterImports(cityId: string, neighbors: readonly UtilityNeighbor[], getTown: TownSource): WaterImport[] {
  return neighbors.flatMap(n => (getTown(n.cityId)?.resources.utilityExports?.deals ?? [])
    .filter(d => d.entry && d.kind === 'water' && d.cityId === cityId && d.amount > 0)
    .map(d => ({
      cityId: n.cityId, cityName: n.name, direction: n.direction, along: d.entry!.along, amount: d.amount, price: d.price,
    })));
}

/** Adds where each town that buys water from this one has a pipe ready to take it. */
export function withWaterEntries(seller: CityState, neighbors: readonly UtilityNeighbor[], getTown: TownSource): UtilityNeighbor[] {
  const buyers = new Set((seller.resources.utilityContracts ?? []).filter(c => c.entry).map(c => c.cityId));
  return neighbors.map(n => {
    if (!buyers.has(n.cityId)) return n;
    const town = getTown(n.cityId);
    const facing = getOppositeDirection(n.direction);
    const waterEntries = town
      ? getUtilityEdgeCells(operatingCity(town).buildings, town.grid.length)
        .filter(c => c.kind === 'water' && c.direction === facing).map(c => c.along)
      : [];
    return { ...n, waterEntries };
  });
}

/**
 * The player's adjoining towns that have water to spare for `city`, or already send it some.
 * Only what a town produces itself counts, beyond its own demand, its other contracts and a
 * reserve, so a deal never leaves the seller short.
 */
export function findWaterSuppliers(city: CityState, cities: WorldCityEntry[], getTown: TownSource): WaterSupplier[] {
  const size = city.grid.length;
  const suppliers: WaterSupplier[] = [];
  for (const n of findUtilityNeighbors(city.id, cities)) {
    const town = getTown(n.cityId);
    if (!town || town.ownerId !== city.ownerId || town.grid.length !== size) continue;
    const contracts = town.resources.utilityContracts ?? [];
    const existing = contracts.find(c => c.kind === 'water' && c.cityId === city.id);
    if (!existing && contracts.length >= UTILITY_CONTRACT_MAX_COUNT) continue;

    const seller = operatingCity(town);
    const report = evaluateCityUtilities(seller);
    const { own = [], componentOf } = report.networks.water;
    const others = contracts.filter(c => c !== existing);
    const { spare: { water: spare } } = allocateContracts(seller, report, findUtilityNeighbors(town.id, cities), others);
    const toSpare = (cid: number) => (spare[cid] ?? 0) - SELLER_RESERVE * (own[cid] ?? 0);

    const direction = getOppositeDirection(n.direction);
    const cellAt = (along: number) => {
      const p = edgeCellPosition(direction, along, size);
      return p.x * size + p.z;
    };
    const entry = existing?.entry;
    const pipeAt = entry && seller.grid[Math.floor(cellAt(entry.along) / size)][cellAt(entry.along) % size].waterPipeId;
    const joined = pipeAt ? componentOf.get(pipeAt) : undefined;
    const cid = joined ?? spare.reduce((best, _, i) => best < 0 || toSpare(i) > toSpare(best) ? i : best, -1);
    if (cid < 0) continue;
    const delivered = existing && joined !== undefined ? Math.min(existing.amount, spare[cid] ?? 0) : 0;
    const available = Math.max(0, toSpare(cid) - delivered);
    if (available <= 1e-6 && delivered <= 0) continue;

    const network = new Map<number, number>();
    for (const b of seller.buildings) {
      if (componentOf.get(b.id) !== cid) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let x = b.position.x; x < b.position.x + w; x++) {
        for (let z = b.position.z; z < b.position.z + d; z++) network.set(x * size + z, 0);
      }
    }
    const pipe = BUILDING_DEFS[BuildingType.UTILITY_WATER_PIPE].cost;
    const hasPipe = (c: number) => network.has(c) || !!town.grid[Math.floor(c / size)][c % size].waterPipeId;
    const costs = new Float64Array(size * size);
    for (let c = 0; c < costs.length; c++) {
      costs[c] = hasPipe(c) ? 0 : town.grid[Math.floor(c / size)][c % size].terrain === 'water' ? Infinity : pipe;
    }
    const { dist, prev } = searchField(size, network, CARDINAL, costs);
    suppliers.push({
      cityId: n.cityId,
      name: n.name,
      direction: n.direction,
      price: existing?.price ?? UTILITY_EXPORT_PRICE.water,
      ...(delivered > 0 ? { current: { along: entry!.along, amount: delivered } } : {}),
      available,
      pipeCost: Array.from({ length: size }, (_, along) => dist[cellAt(along)]),
      pipesTo(along) {
        const route: Position[] = [];
        for (let c = cellAt(along); c >= 0; c = prev[c]) {
          if (!hasPipe(c)) route.push({ x: Math.floor(c / size), z: c % size });
        }
        return route.reverse();
      },
    });
  }
  return suppliers;
}
