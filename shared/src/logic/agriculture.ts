import { CROP_SEASONS, FARM_FREIGHT_CAPACITY, FARM_USES, getCropSeason, getFarmCost, isFarmUse, type FarmParcel } from '../constants/agriculture.js';
import { BuildingType, isRoadDrivable, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Grid, Position } from '../types/grid.js';
import { getUpgradeOutputMultiplier } from '../constants/upgrades.js';
import { getRoadComponents, roadCellKey } from './unconnectedRoads.js';
import { getEffectiveSize } from './placement.js';
import { evaluateRailNetwork } from './rail.js';
import { isUnderConstruction } from './construction.js';
import type { UtilityGridReport } from './utilities.js';

const MAX_FARM_SIDE = 16;

export interface FarmEntrance extends Position {
  dx: number;
  dz: number;
}

/** The gate sits beside an existing road, with a preference for the middle of an edge. */
export function getFarmEntrance(
  grid: Grid, buildings: ReadonlyMap<string, PlacedBuilding>, position: Position, farm: FarmParcel,
  acceptsRoad?: (x: number, z: number, road: PlacedBuilding) => boolean,
): FarmEntrance | undefined {
  const { x, z } = position;
  const { w, d } = farm;
  let best: FarmEntrance | undefined;
  let distance = Infinity;
  const consider = (roadX: number, roadZ: number, dx: number, dz: number, offset: number) => {
    if (offset >= distance) return;
    const id = grid[roadX]?.[roadZ]?.buildingId;
    const road = id ? buildings.get(id) : undefined;
    if (!road || !isRoadDrivable(road.type) || (acceptsRoad && !acceptsRoad(roadX, roadZ, road))) return;
    distance = offset;
    best = { x: roadX + 0.5 - dx * 0.5, z: roadZ + 0.5 - dz * 0.5, dx, dz };
  };
  for (let i = 0; i < w; i++) {
    consider(x + i, z - 1, 0, -1, Math.abs(i + 0.5 - w / 2));
    consider(x + i, z + d, 0, 1, Math.abs(i + 0.5 - w / 2));
  }
  for (let i = 0; i < d; i++) {
    consider(x - 1, z + i, -1, 0, Math.abs(i + 0.5 - d / 2));
    consider(x + w, z + i, 1, 0, Math.abs(i + 0.5 - d / 2));
  }
  return best;
}

/** Can this tile be part of a farm parcel, regardless of the size of the stroke? */
export function getFarmTileProblem(grid: Grid, { x, z }: Position, existingId?: string): string | undefined {
  const cell = grid[x]?.[z];
  if (!cell) return 'Out of bounds';
  if (cell.terrain === 'water') return 'Open water';
  if (cell.terrain === 'steep') return 'Slope too steep';
  if (cell.railId || (cell.buildingId && cell.buildingId !== existingId)) return 'Cell occupied';
  return undefined;
}

type FarmQuote =
  | { valid: true; position: Position; farm: FarmParcel; cost: number; entrance?: FarmEntrance; existing?: PlacedBuilding }
  | { valid: false; reason: string; cost: number };

/** A stroke is atomic. Only an exact redraw can change the use of an existing parcel. */
export function quoteFarmParcel(
  state: Pick<CityState, 'grid' | 'buildings' | 'resources'>,
  positions: readonly Position[], use: unknown = 'crops', unlimitedMoney = false,
): FarmQuote {
  const fail = (reason: string, cost = 0): FarmQuote => ({ valid: false, reason, cost });
  if (!isFarmUse(use) || !positions.length) return fail('Choose a farm use');
  const xs = positions.map(p => p.x), zs = positions.map(p => p.z);
  const position = { x: Math.min(...xs), z: Math.min(...zs) };
  const farm = { use, w: Math.max(...xs) - position.x + 1, d: Math.max(...zs) - position.z + 1 };
  const { w, d } = farm;
  const area = w * d;
  const def = FARM_USES[use];
  const cost = getFarmCost(farm);
  if (area !== positions.length || positions.some(p => !Number.isInteger(p.x) || !Number.isInteger(p.z))
    || new Set(positions.map(p => `${p.x},${p.z}`)).size !== area) return fail('Draw one rectangular parcel');
  if (w < def.minSide || d < def.minSide || area < def.minArea) {
    return fail(`Needs at least ${def.minArea} tiles and ${def.minSide} tiles on each side`, cost);
  }
  if (w > MAX_FARM_SIDE || d > MAX_FARM_SIDE) return fail(`Maximum parcel size is ${MAX_FARM_SIDE} × ${MAX_FARM_SIDE} tiles`, cost);

  const byId = new Map(state.buildings.map(b => [b.id, b]));
  const id = state.grid[position.x]?.[position.z]?.buildingId;
  const candidate = id ? byId.get(id) : undefined;
  const existing = candidate?.type === BuildingType.ZONE_AGRICULTURE && candidate.farm?.w === w
    && candidate.farm.d === d && candidate.position.x === position.x && candidate.position.z === position.z
    ? candidate : undefined;

  for (const tile of positions) {
    const reason = getFarmTileProblem(state.grid, tile, existing?.id);
    if (!reason) continue;
    if (reason !== 'Cell occupied') return fail(reason, cost);
    const id = state.grid[tile.x]?.[tile.z]?.buildingId;
    return fail(id && byId.get(id)?.farm
      ? 'Redraw the entire farm to change its use' : 'Parcel must be clear of buildings and tracks', cost);
  }

  if (existing?.farm?.use === use) return fail('This parcel already has that farm use');
  const netCost = Math.max(0, cost - (existing?.farm ? Math.floor(getFarmCost(existing.farm) / 2) : 0));
  const entrance = getFarmEntrance(state.grid, byId, position, farm);
  if (!unlimitedMoney && state.resources.money < netCost) return fail('Not enough money', netCost);
  return { valid: true, position, farm, cost: netCost, entrance, existing };
}

export function getOperatingFarmEntrance(
  state: Pick<CityState, 'grid' | 'clock'>, building: PlacedBuilding, byId: ReadonlyMap<string, PlacedBuilding>,
): FarmEntrance | undefined {
  if (!building.farm) return undefined;
  return getFarmEntrance(state.grid, byId, building.position, building.farm,
    (_x, _z, road) => !isUnderConstruction(road, state.clock.gameTimeMs));
}

/** Food units are comparable across products and measured per city tick. */
export function getFarmOutput(
  state: CityState, building: PlacedBuilding, utilities: UtilityGridReport,
  byId = new Map(state.buildings.map(b => [b.id, b])),
): number {
  const farm = building.farm;
  if (!farm || !building.developmentLevel || isUnderConstruction(building, state.clock.gameTimeMs)) return 0;
  if (!getOperatingFarmEntrance(state, building, byId)) return 0;
  const efficiency = utilities.buildings.get(building.id)?.efficiency ?? 0;
  // Open fields can produce a rain-fed crop, while enclosed and livestock farms rely on services.
  const yieldShare = farm.use === 'crops' ? 0.55 + 0.45 * efficiency : efficiency;
  const seasonalYield = farm.use === 'crops' ? CROP_SEASONS[getCropSeason(state.clock.gameDay)].yield : 1;
  return Math.round(farm.w * farm.d * FARM_USES[farm.use].food * yieldShare * seasonalYield);
}

export interface FarmFreightYard {
  id: string;
  roadAccess: boolean;
  outboundTrack: boolean;
  capacity: number;
  shipped: number;
}

export interface FoodBalance {
  produced: number;
  demand: number;
  localSales: number;
  exports: number;
  roadExports: number;
  railExports: number;
  freightYards: FarmFreightYard[];
}

/** Local demand is reserved before allocating surplus to rail and then direct road sales. */
export function getFoodBalance(state: CityState, utilities: UtilityGridReport, includeIdleYards = false): FoodBalance {
  const farms = state.buildings.filter(b => b.farm);
  const demand = state.resources.population;
  const balance: FoodBalance = {
    produced: 0, demand, localSales: 0, exports: 0, roadExports: 0, railExports: 0, freightYards: [],
  };
  const now = state.clock.gameTimeMs;
  const yards = state.buildings.filter(b => b.type === BuildingType.RAIL_FREIGHT_YARD && !isUnderConstruction(b, now));
  if (!farms.length && !includeIdleYards) return balance;

  const byId = new Map(state.buildings.map(b => [b.id, b]));
  const harvests = farms.map(farm => ({ farm, output: getFarmOutput(state, farm, utilities, byId) }));
  balance.produced = harvests.reduce((total, harvest) => total + harvest.output, 0);
  balance.localSales = Math.min(balance.produced, demand);
  let surplus = balance.produced - balance.localSales;
  if (!surplus && !includeIdleYards) return balance;

  const size = state.grid.length;
  const roads = state.buildings.filter(b => isRoadDrivable(b.type) && !isUnderConstruction(b, now));
  const components = getRoadComponents(roads, size);
  const componentAt = new Map<number, number>();
  components.forEach(({ cells }, index) => {
    for (const cell of cells) componentAt.set(cell, index);
  });
  const access = (building: PlacedBuilding) => {
    const { x, z } = building.position;
    const { w, d } = getEffectiveSize(building.type, building.orientation, building.farm);
    const adjacent = new Set<number>();
    const visit = (rx: number, rz: number) => {
      if (rx < 0 || rz < 0 || rx >= size || rz >= size) return;
      const component = componentAt.get(roadCellKey(rx, rz, size));
      if (component !== undefined) adjacent.add(component);
    };
    for (let i = 0; i < w; i++) { visit(x + i, z - 1); visit(x + i, z + d); }
    for (let i = 0; i < d; i++) { visit(x - 1, z + i); visit(x + w, z + i); }
    return adjacent;
  };

  const stations = yards.length ? evaluateRailNetwork(state).stations : undefined;
  const yardsByRoad = new Map<number, FarmFreightYard[]>();
  for (const yard of yards) {
    const connections = access(yard);
    const report: FarmFreightYard = {
      id: yard.id, roadAccess: connections.size > 0,
      outboundTrack: stations?.get(yard.id)?.hasOutboundTrack ?? false,
      capacity: Math.round(FARM_FREIGHT_CAPACITY * getUpgradeOutputMultiplier(yard)),
      shipped: 0,
    };
    balance.freightYards.push(report);
    if (!report.outboundTrack) continue;
    for (const road of connections) {
      const reachable = yardsByRoad.get(road) ?? [];
      reachable.push(report);
      yardsByRoad.set(road, reachable);
    }
  }

  const routes = harvests.filter(h => h.output > 0).map(({ farm, output }) => {
    const roads = [...access(farm)];
    return {
      output,
      yards: new Set(roads.flatMap(road => yardsByRoad.get(road) ?? [])),
      direct: roads.some(road => components[road].reachesEdge),
    };
  });
  // Serve farms that have fewer choices first. A shipment always consumes both
  // its farm's available output and the receiving yard's remaining capacity.
  routes.sort((a, b) => a.yards.size - b.yards.size);
  for (const route of routes) {
    for (const yard of route.yards) {
      const units = Math.min(route.output, surplus, yard.capacity - yard.shipped);
      yard.shipped += units;
      balance.railExports += units;
      route.output -= units;
      surplus -= units;
      if (!surplus || !route.output) break;
    }
    if (!surplus) break;
  }
  balance.roadExports = Math.min(surplus, routes.reduce((total, route) => total + (route.direct ? route.output : 0), 0));
  balance.exports = balance.railExports + balance.roadExports;
  return balance;
}
