import {
  UTILITY_EXPORT_NEIGHBOR_BASE,
  UTILITY_EXPORT_NEIGHBOR_PER_RESIDENT,
  UTILITY_EXPORT_PRICE,
} from '../constants/economy.js';
import { BuildingType, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type {
  UtilityExportDeal,
  UtilityExportKind,
  UtilityExportSummary,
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
}

/** World facts a city needs for one simulation tick. */
export interface CityTickContext {
  neighbors?: UtilityNeighbor[];
}

const KINDS: readonly UtilityExportKind[] = ['power', 'water', 'sewage'];
const DIRECTIONS: readonly EdgeDirection[] = ['north', 'south', 'west', 'east'];

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round1 = (n: number): number => Math.round(n * 10) / 10;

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

/** How much of a service a neighbouring town of `population` will buy each tick. */
export function getNeighborUtilityDemand(kind: UtilityExportKind, population: number): number {
  return UTILITY_EXPORT_NEIGHBOR_BASE[kind]
    + UTILITY_EXPORT_NEIGHBOR_PER_RESIDENT[kind] * Math.max(0, population);
}

function carriesService(kind: UtilityExportKind, type: BuildingType): boolean {
  switch (kind) {
    case 'power': return isPowerConductorBuilding(type);
    case 'water': return type === BuildingType.UTILITY_WATER_PIPE || isWaterFacilityBuilding(type);
    case 'sewage': return type === BuildingType.UTILITY_SEWAGE_PIPE || isSewageFacilityBuilding(type);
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

/** One outermost grid cell where a line, pipe or facility carrying a service touches the map edge. */
export interface UtilityEdgeCell {
  kind: UtilityExportKind;
  direction: EdgeDirection;
  /** Cell index along the edge: x for north/south edges, z for west/east edges. */
  along: number;
}

/** Every edge cell where a power, water or sewage network touches the map edge (deduplicated). */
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
 * sits on the outermost row or column of the grid.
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
  };
  for (const b of state.buildings) {
    for (const kind of KINDS) {
      if (!carriesService(kind, b.type)) continue;
      const comp = report.networks[kind].componentOf.get(b.id);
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

/**
 * Sell spare power, water and sewage treatment to neighbouring towns.
 *
 * A city sells a service to a neighbour when a network carrying that service
 * (power line, water pipe or sewer pipe, or a plant on the edge itself)
 * reaches the map edge that faces the neighbour. Only the network's spare
 * capacity is sold, so selling never takes service away from the city's own
 * buildings. Each neighbour buys up to its own demand, which grows with its
 * population. Networks are shared out between neighbours in a fixed order, so
 * two networks never sell the same spare capacity twice.
 */
export function calculateUtilityExports(
  state: CityState,
  report: UtilityGridReport,
  neighbors: readonly UtilityNeighbor[],
): UtilityExportSummary {
  if (neighbors.length === 0) return { deals: [], income: 0 };

  const edges = getUtilityExportEdges(state, report);
  const sorted = [...neighbors].sort((a, b) =>
    DIRECTIONS.indexOf(a.direction) - DIRECTIONS.indexOf(b.direction)
    || a.cityId.localeCompare(b.cityId));

  const deals: UtilityExportDeal[] = [];
  let income = 0;

  for (const kind of KINDS) {
    const net = report.networks[kind];
    const spare = net.capacity.map((cap, i) => Math.max(0, cap - (net.demand[i] ?? 0)));

    for (const neighbor of sorted) {
      const comps = edges[kind].get(neighbor.direction);
      if (!comps || comps.size === 0) continue;

      const neighborDemand = getNeighborUtilityDemand(kind, neighbor.population);
      let wanted = neighborDemand;
      let sold = 0;
      for (const comp of [...comps].sort((a, b) => a - b)) {
        if (wanted <= 0) break;
        const take = Math.min(spare[comp] ?? 0, wanted);
        if (take <= 0) continue;
        spare[comp] -= take;
        wanted -= take;
        sold += take;
      }
      if (sold <= 1e-6) continue;

      const dealIncome = round2(sold * UTILITY_EXPORT_PRICE[kind]);
      income += dealIncome;
      deals.push({
        kind,
        cityId: neighbor.cityId,
        cityName: neighbor.name,
        direction: neighbor.direction,
        amount: round1(sold),
        neighborDemand: round1(neighborDemand),
        income: dealIncome,
      });
    }
  }

  return { deals, income: round2(income) };
}
