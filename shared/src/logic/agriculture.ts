import { FARM_USES, getFarmCost, isFarmUse, type FarmParcel } from '../constants/agriculture.js';
import { BuildingType, isRoadDrivable, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Grid, Position } from '../types/grid.js';
import { calculateEdgeConnections } from './edgeConnections.js';
import { findUnconnectedRoadCells, roadCellKey } from './unconnectedRoads.js';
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

type FarmQuote =
  | { valid: true; position: Position; farm: FarmParcel; cost: number; entrance: FarmEntrance; existing?: PlacedBuilding }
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

  for (const { x, z } of positions) {
    const cell = state.grid[x]?.[z];
    if (!cell) return fail('Out of bounds', cost);
    if (cell.terrain === 'water') return fail('Open water', cost);
    if (cell.terrain === 'steep') return fail('Slope too steep', cost);
    if (cell.railId || (cell.buildingId && cell.buildingId !== existing?.id)) {
      const occupant = cell.buildingId ? byId.get(cell.buildingId) : undefined;
      return fail(occupant?.farm ? 'Redraw the entire farm to change its use' : 'Parcel must be clear of buildings and tracks', cost);
    }
  }

  if (existing?.farm?.use === use) return fail('This parcel already has that farm use');
  const netCost = Math.max(0, cost - (existing?.farm ? Math.floor(getFarmCost(existing.farm) / 2) : 0));
  const entrance = getFarmEntrance(state.grid, byId, position, farm);
  if (!entrance) return fail('Place a road along the parcel edge', netCost);
  if (!unlimitedMoney && state.resources.money < netCost) return fail('Not enough money', netCost);
  return { valid: true, position, farm, cost: netCost, entrance, existing };
}

/** Food units are comparable across products and measured per city tick. */
export function getFarmOutput(
  state: CityState, building: PlacedBuilding, utilities: UtilityGridReport,
  byId = new Map(state.buildings.map(b => [b.id, b])),
): number {
  const farm = building.farm;
  if (!farm || !building.developmentLevel || isUnderConstruction(building, state.clock.gameTimeMs)) return 0;
  if (!getFarmEntrance(state.grid, byId, building.position, farm,
    (_x, _z, road) => !isUnderConstruction(road, state.clock.gameTimeMs))) return 0;
  const efficiency = utilities.buildings.get(building.id)?.efficiency ?? 0;
  // Open fields can produce a rain-fed crop, while enclosed and livestock farms rely on services.
  const yieldShare = farm.use === 'crops' ? 0.55 + 0.45 * efficiency : efficiency;
  return Math.round(farm.w * farm.d * FARM_USES[farm.use].food * yieldShare);
}

export function getFoodBalance(state: CityState, utilities: UtilityGridReport) {
  const farms = state.buildings.filter(b => b.farm);
  const demand = state.resources.population;
  if (!farms.length) return { produced: 0, demand, localSales: 0, exports: 0 };
  const byId = new Map(state.buildings.map(b => [b.id, b]));
  const yields = farms.map(farm => getFarmOutput(state, farm, utilities, byId));
  const produced = yields.reduce((total, output) => total + output, 0);
  const localSales = Math.min(produced, demand);
  const surplus = produced - localSales;
  const size = state.grid.length;
  let exports = 0;
  const roads = surplus > 0 ? state.buildings.filter(b => isRoadDrivable(b.type)
    && !isUnderConstruction(b, state.clock.gameTimeMs)) : [];
  if (roads.length && calculateEdgeConnections(roads, size).some(edge => edge.positions.length)) {
    const inland = findUnconnectedRoadCells(roads, size);
    const exportable = farms.reduce((total, b, i) => total + (yields[i] && getFarmEntrance(
      state.grid, byId, b.position, b.farm!,
      (x, z, road) => !inland.has(roadCellKey(x, z, size)) && !isUnderConstruction(road, state.clock.gameTimeMs),
    ) ? yields[i] : 0), 0);
    exports = Math.min(surplus, exportable);
  }
  return { produced, demand, localSales, exports };
}
