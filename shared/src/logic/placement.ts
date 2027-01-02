import { parcelCells } from './roadParcels.js';
import { polygonsOverlap, rectanglePolygon, pointInPolygon } from './parcelGeometry.js';
import { resolveRoundaboutPlacement } from './roundabouts.js';
import type { Grid, GridCell, Position, UtilityLayer } from '../types/grid.js';
import type { ResourceState } from '../types/resources.js';
import type { PlacedBuilding } from '../types/building.js';
import { isBuildingAllowedInEra, type CityEra } from '../types/culture.js';
import {
  BuildingType,
  type RoadOrientation,
  ZoneDensity,
  canCrossRail,
  getBuildingUtilityLayer,
  isPark,
  isRailStation,
  isRailTrack,
  isRoad,
  isRoundabout,
  isCityWall,
  isUtilityConduit,
  isWaterConduit,
  isWaterfront,
  isZone,
  normalizeRoadElevation,
  upgradesRoad,
} from '../types/building.js';
import { BRIDGE_COST_PER_CELL, BUILDING_DEFS, ROAD_GRADING_COST, ROAD_GRADING_MARGIN, ZONE_DENSITY_COSTS } from '../constants/buildings.js';
import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import { hasWaterSourceInFootprint } from './utilities.js';
import { getBuildingTotalInvestedCost } from '../constants/upgrades.js';
import { getBridgeUpgradeSpend } from './bridges.js';

export type WaterfrontFacing = 'N' | 'S' | 'E' | 'W';

export function getEffectiveSize(
  type: BuildingType,
  orientation?: RoadOrientation,
  farm?: PlacedBuilding['farm'],
): { w: number; d: number } {
  if (type === BuildingType.ZONE_AGRICULTURE && farm) return { w: farm.w, d: farm.d };
  const def = BUILDING_DEFS[type];
  if (!orientation || orientation === 'EW') {
    return { w: def.size.w, d: def.size.d };
  }
  return { w: def.size.d, d: def.size.w };
}

/**
 * Steep-slope cells a road placement will grade flat: the road's own footprint
 * plus `ROAD_GRADING_MARGIN` tile(s) around it so fronting lots can be zoned.
 * Water cells are never leveled.
 */
export function getRoadGradingCells(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  orientation?: RoadOrientation,
): Position[] {
  if (!isRoad(type) && !isRailTrack(type)) return [];
  const { w, d } = getEffectiveSize(type, orientation);
  const cells: Position[] = [];
  const sizeX = grid.length;
  for (let dx = -ROAD_GRADING_MARGIN; dx < w + ROAD_GRADING_MARGIN; dx++) {
    const cx = pos.x + dx;
    if (cx < 0 || cx >= sizeX) continue;
    const col = grid[cx];
    const sizeZ = col.length;
    for (let dz = -ROAD_GRADING_MARGIN; dz < d + ROAD_GRADING_MARGIN; dz++) {
      const cz = pos.z + dz;
      if (cz < 0 || cz >= sizeZ) continue;
      if (col[cz]?.terrain === 'steep') {
        cells.push({ x: cx, z: cz });
      }
    }
  }
  return cells;
}

/**
 * Levels steep terrain along a road's footprint and 1-tile shoulders.
 * Returns the number of steep cells that were leveled.
 */
export function levelRoadTerrain(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  orientation?: RoadOrientation,
): number {
  const cells = getRoadGradingCells(grid, pos, type, orientation);
  for (const { x, z } of cells) {
    delete grid[x][z].terrain;
  }
  return cells.length;
}

/**
 * Water cells inside a road or rail track's footprint that will be spanned by a bridge.
 * Water terrain itself is preserved beneath the bridge.
 */
export function getBridgeCells(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  orientation?: RoadOrientation,
): Position[] {
  if (!isRoad(type) && !isRailTrack(type)) return [];
  const { w, d } = getEffectiveSize(type, orientation);
  const cells: Position[] = [];
  const sizeX = grid.length;
  for (let dx = 0; dx < w; dx++) {
    const cx = pos.x + dx;
    if (cx < 0 || cx >= sizeX) continue;
    const col = grid[cx];
    const sizeZ = col.length;
    for (let dz = 0; dz < d; dz++) {
      const cz = pos.z + dz;
      if (cz < 0 || cz >= sizeZ) continue;
      if (col[cz]?.terrain === 'water') {
        cells.push({ x: cx, z: cz });
      }
    }
  }
  return cells;
}

export interface PlacementCostQuote {
  baseCost: number;
  gradingCost: number;
  bridgeCost: number;
  totalCost: number;
  gradedCells: Position[];
  bridgeCells: Position[];
}

/**
 * Computes the cost of placing one building/segment, including earthwork fees
 * for any steep cells leveled by a road/rail (excluding cells in `alreadyLeveled`
 * when quoting a multi-segment drag stroke) and bridge fees over water cells.
 */
export function getPlacementCost(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  density?: ZoneDensity,
  orientation?: RoadOrientation,
  alreadyLeveled?: ReadonlySet<string>,
): PlacementCostQuote {
  const def = BUILDING_DEFS[type];
  const baseCost = isZone(type) && density ? ZONE_DENSITY_COSTS[density] : def.cost;
  const gradedCells = getRoadGradingCells(grid, pos, type, orientation).filter(
    c => !alreadyLeveled?.has(`${c.x},${c.z}`),
  );
  const gradingCost = gradedCells.length * ROAD_GRADING_COST;
  const bridgeCells = getBridgeCells(grid, pos, type, orientation);
  const bridgeCost = bridgeCells.length * BRIDGE_COST_PER_CELL;
  return {
    baseCost,
    gradingCost,
    bridgeCost,
    totalCost: baseCost + gradingCost + bridgeCost,
    gradedCells,
    bridgeCells,
  };
}

/** Types that may be dropped onto existing roads, replacing them (e.g. a roundabout on a crossing). */
export function replacesRoads(type: BuildingType): boolean {
  return isRoundabout(type);
}

/**
 * Whether placing `type` may clear an existing `occupant` out of the way:
 * a roundabout replaces plain roads, and any non-zone building (roads, parks,
 * parking, services) may be built over zoned tiles (the zone, and whatever
 * grew on it, is removed). Roads and rail tracks also run over parks, clearing
 * their planting; roundabouts only take the place of roads and zones.
 */
export function canReplace(type: BuildingType, occupant: BuildingType): boolean {
  if (occupant === BuildingType.ZONE_AGRICULTURE) return false;
  if (isZone(occupant) && !isZone(type)) return true;
  if (replacesRoads(type)) return isRoad(occupant) && !replacesRoads(occupant);
  // A road or railway through a town wall opens a gate in it.
  if ((isRoad(type) || isRailTrack(type)) && (isPark(occupant) || isCityWall(occupant))) return true;
  if (type === BuildingType.RAIL_CROSSING && occupant === BuildingType.RAIL_TRACK) {
    return true;
  }
  if (type === BuildingType.RAIL_ELECTRIFIED && occupant === BuildingType.RAIL_TRACK) {
    return true;
  }
  return false;
}

/**
 * Whether a `type` road at `pos` may be built over the smaller `occupant` road: it must be
 * a bigger road, and cover the old road's whole footprint so no piece of it is left cut off.
 */
export function canUpgradeRoad(
  pos: Position, type: BuildingType, orientation: RoadOrientation | undefined, occupant: PlacedBuilding,
): boolean {
  if (!upgradesRoad(type, occupant.type)) return false;
  const { w, d } = getEffectiveSize(type, orientation);
  const old = getEffectiveSize(occupant.type, occupant.orientation);
  return occupant.position.x >= pos.x && occupant.position.z >= pos.z
    && occupant.position.x + old.w <= pos.x + w && occupant.position.z + old.d <= pos.z + d;
}

/**
 * Whether a `type` road or rail track at `pos` may replace an identical `occupant` strictly
 * to change its elevation tier (lifting a ground road onto piers or dropping an elevated road).
 */
export function canReelevateRoad(
  pos: Position,
  type: BuildingType,
  orientation: RoadOrientation | undefined,
  occupant: PlacedBuilding,
  elevation?: number,
): boolean {
  if (elevation === undefined) return false;
  const isLinearRoad = isRoad(type) && !isRoundabout(type);
  const isLinearRail = isRailTrack(type) && type !== BuildingType.RAIL_CROSSING;
  if (!isLinearRoad && !isLinearRail) return false;
  if (occupant.type !== type) return false;
  if (occupant.position.x !== pos.x || occupant.position.z !== pos.z) return false;
  const { w, d } = getEffectiveSize(type, orientation);
  if ((w > 1 || d > 1) && (occupant.orientation ?? 'EW') !== (orientation ?? 'EW')) return false;
  return normalizeRoadElevation(elevation) !== normalizeRoadElevation(occupant.elevation);
}

/**
 * The smaller roads a `type` road at `pos` is built over, and what was paid for them: an
 * upgrade costs only the difference, so this comes off the price of the new road.
 */
export function getRoadUpgradeCredit(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  buildings: readonly PlacedBuilding[] | undefined,
  orientation?: RoadOrientation,
  elevation?: number,
): { roads: PlacedBuilding[]; credit: number } {
  if (!buildings || (!isRoad(type) && !isRailTrack(type)) || isRoundabout(type)) return { roads: [], credit: 0 };
  const { w, d } = getEffectiveSize(type, orientation);
  const ids = new Set<string>();
  for (let dx = 0; dx < w; dx++) {
    for (let dz = 0; dz < d; dz++) {
      const cell = grid[pos.x + dx]?.[pos.z + dz];
      const id = isRailTrack(type) ? cell?.railId : cell?.buildingId;
      if (id) ids.add(id);
    }
  }
  const roads = buildings.filter(b =>
    ids.has(b.id)
    && (canUpgradeRoad(pos, type, orientation, b) || canReelevateRoad(pos, type, orientation, b, elevation)),
  );
  const credit = roads.reduce(
    (sum, b) => sum + getBuildingTotalInvestedCost(b) + getBridgeUpgradeSpend(grid, b), 0,
  );
  return { roads, credit };
}

/**
 * Whether painting zone `type` at `density` over an existing zone rezones it:
 * true when the zone type or density differs (repainting an identical zone is a no-op).
 */
export function canRezone(type: BuildingType, density: ZoneDensity | undefined, occupant: PlacedBuilding): boolean {
  if (!isZone(type) || !isZone(occupant.type) || occupant.type === BuildingType.ZONE_AGRICULTURE) return false;
  const newDensity = density ?? ZoneDensity.MEDIUM;
  const oldDensity = occupant.density ?? ZoneDensity.MEDIUM;
  return occupant.type !== type || oldDensity !== newDensity;
}

/**
 * Cells of a rail station's built-in track row: the north row when laid out EW, the west
 * column when NS, or the south row / east column when `flipped` to the other side of the
 * line. The station is built over existing track there, and its model's tracks line up
 * with the rails either side.
 */
export function getRailStationTrackRow(
  type: BuildingType, pos: Position, orientation?: RoadOrientation, flipped = false,
): Position[] {
  if (!isRailStation(type)) return [];
  const { w, d } = getEffectiveSize(type, orientation);
  const cells: Position[] = [];
  if (orientation === 'NS') {
    const x = pos.x + (flipped ? w - 1 : 0);
    for (let dz = 0; dz < d; dz++) cells.push({ x, z: pos.z + dz });
  } else {
    const z = pos.z + (flipped ? d - 1 : 0);
    for (let dx = 0; dx < w; dx++) cells.push({ x: pos.x + dx, z });
  }
  return cells;
}

/** The rail track tile on a cell (its rail slot, or a legacy save's surface slot). */
function railTrackAt(
  grid: Grid,
  buildings: readonly PlacedBuilding[] | undefined,
  x: number,
  z: number,
  ignoreBuildingId?: string,
): PlacedBuilding | undefined {
  const cell = grid[x]?.[z];
  if (!cell || !buildings) return undefined;
  for (const id of [cell.railId, cell.buildingId]) {
    if (!id || id === ignoreBuildingId) continue;
    const b = buildings.find(item => item.id === id);
    if (b && isRailTrack(b.type)) return b;
  }
  return undefined;
}

/** Cells of the track row a station being moved already stands on, as `x,z` keys. */
function ownTrackRow(buildings: readonly PlacedBuilding[] | undefined, stationId?: string): Set<string> {
  const own = stationId ? buildings?.find(b => b.id === stationId) : undefined;
  return new Set(
    own ? getRailStationTrackRow(own.type, own.position, own.orientation, own.flipped).map(c => `${c.x},${c.z}`) : [],
  );
}

/**
 * Which side of the line a rail station placed here stands on: flipped when the track runs
 * along the far (south / east) edge of its footprint rather than the near one. A valid spot
 * has track along only one of the two, so the position alone settles it.
 */
export function isRailStationFlipped(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  orientation: RoadOrientation | undefined,
  buildings: readonly PlacedBuilding[] | undefined,
  ignoreBuildingId?: string,
): boolean {
  if (!isRailStation(type)) return false;
  const ownRow = ownTrackRow(buildings, ignoreBuildingId);
  const tracked = (flipped: boolean) => getRailStationTrackRow(type, pos, orientation, flipped)
    .filter(c => ownRow.has(`${c.x},${c.z}`) || railTrackAt(grid, buildings, c.x, c.z, ignoreBuildingId)).length;
  return tracked(true) > tracked(false);
}

export const STATION_NEEDS_TRACK = 'Build stations on a railway: lay a straight track, then place the station over it';

/**
 * Why a rail station can't go here, or null when its track row sits on a straight run of
 * existing track (no level crossings, no branches leaving the platform sideways). A station
 * being moved counts its own current track row as track.
 */
function railStationTrackProblem(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  orientation: RoadOrientation | undefined,
  flipped: boolean,
  buildings: readonly PlacedBuilding[] | undefined,
  ignoreBuildingId?: string,
): string | null {
  const key = (x: number, z: number) => `${x},${z}`;
  const ownRow = ownTrackRow(buildings, ignoreBuildingId);
  const { w, d } = getEffectiveSize(type, orientation);
  const inside = (x: number, z: number) => x >= pos.x && x < pos.x + w && z >= pos.z && z < pos.z + d;
  const [px, pz] = orientation === 'NS' ? [1, 0] : [0, 1];
  for (const c of getRailStationTrackRow(type, pos, orientation, flipped)) {
    const rail = railTrackAt(grid, buildings, c.x, c.z, ignoreBuildingId);
    if (!rail && !ownRow.has(key(c.x, c.z))) return STATION_NEEDS_TRACK;
    if (rail && (rail.type === BuildingType.RAIL_CROSSING || isLevelCrossingCell(grid, buildings, c.x, c.z))) {
      return 'A station platform cannot sit on a level crossing';
    }
    for (const side of [-1, 1]) {
      const nx = c.x + px * side;
      const nz = c.z + pz * side;
      if (inside(nx, nz) || ownRow.has(key(nx, nz))) continue;
      if (railTrackAt(grid, buildings, nx, nz, ignoreBuildingId)) {
        return 'Stations need a straight run of track: move it clear of the junction';
      }
    }
  }
  return null;
}

function isLevelCrossingCell(grid: Grid, buildings: readonly PlacedBuilding[] | undefined, x: number, z: number): boolean {
  const id = grid[x]?.[z]?.buildingId;
  if (!id || !buildings) return false;
  const surface = buildings.find(b => b.id === id);
  return Boolean(surface && isRoad(surface.type));
}

/** Existing buildings (roads under a roundabout, smaller roads under a bigger one, zones or parks under a road, service building or rezoned tile, or standard rail upgraded in-place) a placement would replace. */
export function getReplacedBuildings(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  buildings: PlacedBuilding[],
  orientation?: RoadOrientation,
  ignoreBuildingId?: string,
  density?: ZoneDensity,
  elevation?: number,
): PlacedBuilding[] {
  if (type === BuildingType.ROAD_ROUNDABOUT && !ignoreBuildingId) {
    const resolved = resolveRoundaboutPlacement(pos, buildings);
    type = resolved.type;
    pos = resolved.pos;
  }
  if (isUtilityConduit(type)) return [];
  if (isZone(type)) {
    // Moving a zone never rezones what it lands on.
    if (ignoreBuildingId) return [];
    const id = grid[pos.x]?.[pos.z]?.buildingId;
    const occupant = id ? buildings.find(b => b.id === id) : undefined;
    return occupant && canRezone(type, density, occupant) ? [occupant] : [];
  }
  const { w, d } = getEffectiveSize(type, orientation);
  const surfaceIds = new Set<string>();
  const railIds = new Set<string>();
  for (let dx = 0; dx < w; dx++) {
    for (let dz = 0; dz < d; dz++) {
      const cell = grid[pos.x + dx]?.[pos.z + dz];
      if (cell?.buildingId && cell.buildingId !== ignoreBuildingId) surfaceIds.add(cell.buildingId);
      if (isRailTrack(type) && cell?.railId && cell.railId !== ignoreBuildingId) railIds.add(cell.railId);
    }
  }
  // A station is built over the track on its track row; those rails become its platform track.
  const stationRails = new Set<string>();
  const flipped = isRailStationFlipped(grid, pos, type, orientation, buildings, ignoreBuildingId);
  for (const c of getRailStationTrackRow(type, pos, orientation, flipped)) {
    const rail = railTrackAt(grid, buildings, c.x, c.z, ignoreBuildingId);
    if (rail) stationRails.add(rail.id);
  }
  return buildings.filter(b => {
    if (b.id === ignoreBuildingId) return false;
    if (stationRails.has(b.id)) return true;
    if (surfaceIds.has(b.id) && canReplace(type, b.type)) return true;
    if (surfaceIds.has(b.id) && canUpgradeRoad(pos, type, orientation, b)) return true;
    if (surfaceIds.has(b.id) && canReelevateRoad(pos, type, orientation, b, elevation)) return true;
    if (railIds.has(b.id)) {
      if (canReplace(type, b.type)) return true;
      if (canReelevateRoad(pos, type, orientation, b, elevation)) return true;
      if (
        type === BuildingType.RAIL_ELECTRIFIED
        && b.type === BuildingType.RAIL_CROSSING
        && Boolean(grid[b.position.x]?.[b.position.z]?.buildingId)
      ) {
        return true;
      }
    }
    return false;
  });
}

export const getReplacedRoads = getReplacedBuildings;

function getConduitCellId(cell: GridCell, type: BuildingType): string | null {
  if (type === BuildingType.UTILITY_POWER_LINE) return cell.powerLineId ?? null;
  if (isWaterConduit(type)) return cell.waterPipeId ?? null;
  if (type === BuildingType.UTILITY_SEWAGE_PIPE) return cell.sewagePipeId ?? null;
  return cell.buildingId;
}

/** Registers a placed building, rail track, or utility conduit onto the appropriate layer slot(s) of `grid`. */
export function setGridBuilding(grid: Grid, building: PlacedBuilding): void {
  if (building.parcel) {
    for (const p of parcelCells(building.parcel.boundary, grid.length)) {
      const cell = grid[p.x][p.z]; cell.parcelIds ??= [];
      if (!cell.parcelIds.includes(building.id)) cell.parcelIds.push(building.id);
    }
    return;
  }
  const { x, z } = building.position;
  if (building.type === BuildingType.UTILITY_POWER_LINE) {
    if (grid[x]?.[z]) grid[x][z].powerLineId = building.id;
    return;
  }
  if (isWaterConduit(building.type)) {
    if (grid[x]?.[z]) grid[x][z].waterPipeId = building.id;
    return;
  }
  if (building.type === BuildingType.UTILITY_SEWAGE_PIPE) {
    if (grid[x]?.[z]) grid[x][z].sewagePipeId = building.id;
    return;
  }
  if (isRailTrack(building.type)) {
    if (grid[x]?.[z]) grid[x][z].railId = building.id;
    return;
  }
  const { w, d } = getEffectiveSize(building.type, building.orientation, building.farm);
  for (let dx = 0; dx < w; dx++) {
    for (let dz = 0; dz < d; dz++) {
      const cell = grid[x + dx]?.[z + dz];
      if (cell) cell.buildingId = building.id;
    }
  }
}

/** Clears a building, rail track, or utility conduit from its layer slot(s) in `grid`. */
export function clearGridBuilding(grid: Grid, building: PlacedBuilding): void {
  if (building.parcel) {
    for (const p of parcelCells(building.parcel.boundary, grid.length)) {
      const cell = grid[p.x][p.z]; cell.parcelIds = cell.parcelIds?.filter(id => id !== building.id);
      if (!cell.parcelIds?.length) delete cell.parcelIds;
    }
    return;
  }
  const { x, z } = building.position;
  if (building.type === BuildingType.UTILITY_POWER_LINE) {
    if (grid[x]?.[z]?.powerLineId === building.id) grid[x][z].powerLineId = null;
    return;
  }
  if (isWaterConduit(building.type)) {
    if (grid[x]?.[z]?.waterPipeId === building.id) grid[x][z].waterPipeId = null;
    return;
  }
  if (building.type === BuildingType.UTILITY_SEWAGE_PIPE) {
    if (grid[x]?.[z]?.sewagePipeId === building.id) grid[x][z].sewagePipeId = null;
    return;
  }
  if (isRailTrack(building.type)) {
    if (grid[x]?.[z]?.railId === building.id) grid[x][z].railId = null;
    if (grid[x]?.[z]?.buildingId === building.id) grid[x][z].buildingId = null;
    return;
  }
  const { w, d } = getEffectiveSize(building.type, building.orientation, building.farm);
  for (let dx = 0; dx < w; dx++) {
    for (let dz = 0; dz < d; dz++) {
      const cell = grid[x + dx]?.[z + dz];
      if (cell && cell.buildingId === building.id) cell.buildingId = null;
    }
  }
}

/**
 * Resolves which building at `position` should be demolished given the active editor `layer`.
 * Dedicated utility layers target their own conduit first, then matching utility buildings,
 * without accidentally bulldozing surface roads, zones, or buildings above underground pipes.
 */
export function findGridBuildingToDemolish(
  grid: Grid,
  buildings: readonly PlacedBuilding[],
  position: Position,
  layer: UtilityLayer = 'surface',
): PlacedBuilding | undefined {
  const cell = grid[position.x]?.[position.z];
  if (!cell) return undefined;

  const byId = (id: string | null | undefined) => (id ? buildings.find(b => b.id === id) : undefined);

  if (layer === 'water') {
    const pipe = byId(cell.waterPipeId);
    if (pipe) return pipe;
    const surface = byId(cell.buildingId);
    return surface && getBuildingUtilityLayer(surface.type) === 'water' ? surface : undefined;
  }
  if (layer === 'sewage') {
    const pipe = byId(cell.sewagePipeId);
    if (pipe) return pipe;
    const surface = byId(cell.buildingId);
    return surface && getBuildingUtilityLayer(surface.type) === 'sewage' ? surface : undefined;
  }
  if (layer === 'power') {
    const line = byId(cell.powerLineId);
    if (line) return line;
    const surface = byId(cell.buildingId);
    return surface && getBuildingUtilityLayer(surface.type) === 'power' ? surface : undefined;
  }

  // Surface mode: a power pole stands above the road or track it is strung over, so it is
  // removed on its own first and the road/track takes a second pass. Otherwise rail
  // track/crossing first (so a 1x1 crossing can be removed without tearing up a multi-lane
  // road), then the surface building, then the overhead line.
  const rail = byId(cell.railId);
  const surface = byId(cell.buildingId);
  const line = byId(cell.powerLineId);
  if (line && (!surface || isRoad(surface.type))) return line;
  const parcel = cell.parcelIds?.map(id => byId(id)).find(b => b?.parcel && pointInPolygon({ x: position.x + .5, z: position.z + .5 }, b.parcel.boundary));
  return rail ?? surface ?? parcel ?? line;
}

/**
 * Reconciles `grid` layer slots (`buildingId`, `railId`, `powerLineId`, `waterPipeId`, `sewagePipeId`)
 * from `buildings`, migrating any legacy saves where rail tracks were stored in `cell.buildingId`
 * so roads and rail tracks can intersect cleanly in existing cities.
 */
export function normalizeGridSlots(grid: Grid, buildings: readonly PlacedBuilding[]): void {
  const byId = new Map(buildings.map(b => [b.id, b]));
  for (let x = 0; x < grid.length; x++) {
    const col = grid[x];
    if (!col) continue;
    for (let z = 0; z < col.length; z++) {
      const cell = col[z];
      if (!cell) continue;
      delete cell.parcelIds;
      if (cell.buildingId) {
        const b = byId.get(cell.buildingId);
        if (!b) {
          cell.buildingId = null;
        } else if (b.parcel) {
          cell.buildingId = null;
        } else if (isRailTrack(b.type)) {
          cell.railId = b.id;
          cell.buildingId = null;
        }
      }
      if (cell.railId && !byId.has(cell.railId)) {
        cell.railId = null;
      }
    }
  }
  for (const b of buildings) {
    setGridBuilding(grid, b);
  }
}

export interface PlacementResult {
  valid: boolean;
  reason?: string;
}

/**
 * Determines which cardinal direction ('N' = -z, 'S' = +z, 'W' = -x, 'E' = +x)
 * a waterfront building faces toward open water, or null if the footprint does
 * not sit on a valid shoreline.
 */
export function getWaterfrontFacing(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  orientation?: RoadOrientation,
  ignoreWaterOccupants = false,
): WaterfrontFacing | null {
  const def = BUILDING_DEFS[type];
  const { w, d } = getEffectiveSize(type, orientation);
  const sizeX = grid.length;
  const sizeZ = grid[0]?.length ?? DEFAULT_GRID_SIZE;
  if (pos.x < 0 || pos.z < 0 || pos.x + w > sizeX || pos.z + d > sizeZ) return null;

  const candidates: WaterfrontFacing[] = orientation === 'NS'
    ? ['W', 'E']
    : orientation === 'EW'
      ? ['N', 'S']
      : def.size.w === def.size.d
        ? ['N', 'S', 'W', 'E']
        : ['N', 'S'];

  const cellAt = (x: number, z: number) =>
    x >= 0 && x < sizeX && z >= 0 && z < sizeZ ? grid[x][z] : undefined;

  let bestFacing: WaterfrontFacing | null = null;
  let bestScore = -Infinity;

  for (const facing of candidates) {
    const ns = facing === 'N' || facing === 'S';
    const span = ns ? w : d;
    let openWater = 0;
    let waterEdge = 0;
    let frontWater = 0;
    let backWater = 0;
    let shoreBuildable = 0;

    for (let i = 0; i < span; i++) {
      const outsideWater = facing === 'N'
        ? cellAt(pos.x + i, pos.z - 1)
        : facing === 'S'
          ? cellAt(pos.x + i, pos.z + d)
          : facing === 'W'
            ? cellAt(pos.x - 1, pos.z + i)
            : cellAt(pos.x + w, pos.z + i);

      const frontInner = facing === 'N'
        ? cellAt(pos.x + i, pos.z)
        : facing === 'S'
          ? cellAt(pos.x + i, pos.z + d - 1)
          : facing === 'W'
            ? cellAt(pos.x, pos.z + i)
            : cellAt(pos.x + w - 1, pos.z + i);

      const backInner = facing === 'N'
        ? cellAt(pos.x + i, pos.z + d - 1)
        : facing === 'S'
          ? cellAt(pos.x + i, pos.z)
          : facing === 'W'
            ? cellAt(pos.x + w - 1, pos.z + i)
            : cellAt(pos.x, pos.z + i);

      const outsideShore = facing === 'N'
        ? cellAt(pos.x + i, pos.z + d)
        : facing === 'S'
          ? cellAt(pos.x + i, pos.z - 1)
          : facing === 'W'
            ? cellAt(pos.x + w, pos.z + i)
            : cellAt(pos.x - 1, pos.z + i);

      if (outsideWater?.terrain === 'water') {
        waterEdge++;
        frontWater++;
        if (ignoreWaterOccupants || (outsideWater.buildingId === null && !outsideWater.railId)) openWater++;
      }
      if (frontInner?.terrain === 'water') frontWater++;
      if (backInner?.terrain === 'water') backWater++;
      if (outsideShore?.terrain === 'water') backWater++;

      const innerLand = backInner && backInner.terrain !== 'water' && backInner.terrain !== 'steep';
      const outerLand = outsideShore && outsideShore.terrain !== 'water' && outsideShore.terrain !== 'steep';
      if (innerLand || outerLand) shoreBuildable++;
    }

    const gradient = frontWater - backWater;
    if (openWater < 1 || waterEdge < Math.ceil(span / 2) || shoreBuildable < 1 || gradient <= 0) {
      continue;
    }

    const score = gradient * 10 + openWater;
    if (score > bestScore) {
      bestScore = score;
      bestFacing = facing;
    }
  }

  return bestFacing;
}

/** Cells set aside for the offshore pier and both vessel approaches. */
export function getWaterfrontBasin(
  pos: Position, type: BuildingType, facing: WaterfrontFacing, orientation?: RoadOrientation,
): { x: number; z: number; w: number; d: number } | undefined {
  const marina = type === BuildingType.WATERFRONT_MARINA;
  if (!marina && type !== BuildingType.WATERFRONT_PORT) return undefined;
  const { w, d } = getEffectiveSize(type, orientation);
  const length = marina ? 14 : 13;
  const extra = marina ? 1 : 2;
  switch (facing) {
    case 'N': return { x: pos.x - extra, z: pos.z - length, w: w + extra * 2, d: length };
    case 'S': return { x: pos.x - extra, z: pos.z + d, w: w + extra * 2, d: length };
    case 'W': return { x: pos.x - length, z: pos.z - extra, w: length, d: d + extra * 2 };
    case 'E': return { x: pos.x + w, z: pos.z - extra, w: length, d: d + extra * 2 };
  }
}

export function waterfrontBasinIsClear(
  grid: Grid, basin: ReturnType<typeof getWaterfrontBasin>, ignoreBuildingId?: string,
): boolean {
  if (!basin) return true;
  for (let x = basin.x; x < basin.x + basin.w; x++) {
    for (let z = basin.z; z < basin.z + basin.d; z++) {
      const cell = grid[x]?.[z];
      if (cell?.terrain !== 'water') return false;
      if ((cell.buildingId && cell.buildingId !== ignoreBuildingId) || (cell.railId && cell.railId !== ignoreBuildingId)) return false;
    }
  }
  return true;
}

/** A saved marina keeps its original slips if its offshore extension would be obstructed. */
export function hasMarinaSuperyachtAccess(grid: Grid, building: PlacedBuilding): boolean {
  if (building.type !== BuildingType.WATERFRONT_MARINA) return false;
  const { position, type, orientation } = building;
  const facing = getWaterfrontFacing(grid, position, type, orientation, true);
  return !!facing && waterfrontBasinIsClear(grid, getWaterfrontBasin(position, type, facing, orientation), building.id);
}

/**
 * Picks the orientation ('EW' or 'NS') that lets a waterfront building align
 * cleanly with the shoreline at `pos`, preferring `preferred` when valid.
 */
export function resolveWaterfrontOrientation(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  buildings?: PlacedBuilding[],
  preferred: RoadOrientation = 'EW',
  ignoreBuildingId?: string,
): RoadOrientation {
  const alt: RoadOrientation = preferred === 'EW' ? 'NS' : 'EW';
  const dummyRes: ResourceState = {
    money: 1e9, population: 0, happiness: 50, taxRate: 10,
    demand: { residential: 0, commercial: 0, industrial: 0 },
  };
  if (canPlaceBuilding(grid, pos, type, dummyRes, true, buildings, undefined, preferred, ignoreBuildingId).valid
    && getWaterfrontFacing(grid, pos, type, preferred)) {
    return preferred;
  }
  if (canPlaceBuilding(grid, pos, type, dummyRes, true, buildings, undefined, alt, ignoreBuildingId).valid
    && getWaterfrontFacing(grid, pos, type, alt)) {
    return alt;
  }
  if (getWaterfrontFacing(grid, pos, type, preferred)) return preferred;
  if (getWaterfrontFacing(grid, pos, type, alt)) return alt;
  return preferred;
}

function classifyWaterfrontFailure(grid: Grid, pos: Position, w: number, d: number): string {
  const sizeX = grid.length;
  const sizeZ = grid[0]?.length ?? DEFAULT_GRID_SIZE;
  let hasWater = false;
  let hasLand = false;
  for (let dx = -1; dx <= w; dx++) {
    for (let dz = -1; dz <= d; dz++) {
      const cx = pos.x + dx;
      const cz = pos.z + dz;
      if (cx < 0 || cx >= sizeX || cz < 0 || cz >= sizeZ) continue;
      if ((dx === -1 || dx === w) && (dz === -1 || dz === d)) continue;
      const t = grid[cx][cz].terrain;
      if (t === 'water') hasWater = true;
      else if (t !== 'steep') hasLand = true;
    }
  }
  if (!hasWater) return 'Must be placed on waterfront';
  if (!hasLand) return 'Must connect to shore';
  return 'Needs open water access';
}

export function canPlaceBuilding(
  grid: Grid,
  pos: Position,
  type: BuildingType,
  resources: ResourceState,
  unlimitedMoney = false,
  buildings?: PlacedBuilding[],
  density?: ZoneDensity,
  orientation?: RoadOrientation,
  ignoreBuildingId?: string,
  era?: Pick<CityEra, 'cultureId' | 'disabledBuildings' | 'eraRules'> | null,
  elevation?: number,
  surfaceShapes?: readonly (readonly Position[])[],
): PlacementResult {
  if (era && !isBuildingAllowedInEra(type, era)) {
    return { valid: false, reason: 'Not available in this era' };
  }
  if (type === BuildingType.ZONE_AGRICULTURE) return { valid: false, reason: 'Drag to define a farm parcel' };
  if (type === BuildingType.ROAD_ROUNDABOUT && buildings && !ignoreBuildingId) {
    const resolved = resolveRoundaboutPlacement(pos, buildings);
    type = resolved.type;
    pos = resolved.pos;
  }
  const conduit = isUtilityConduit(type);
  if (conduit) {
    const sizeX = grid.length;
    const sizeZ = grid[0]?.length ?? DEFAULT_GRID_SIZE;
    if (pos.x < 0 || pos.x >= sizeX || pos.z < 0 || pos.z >= sizeZ) {
      return { valid: false, reason: 'Out of bounds' };
    }
    const cell = grid[pos.x][pos.z];
    if (cell.terrain === 'water') {
      // Power poles can stand on a road bridge; pipes have no ground to run through.
      const surface = cell.buildingId ? buildings?.find(b => b.id === cell.buildingId) : undefined;
      if (type !== BuildingType.UTILITY_POWER_LINE || !surface || !isRoad(surface.type)) {
        return { valid: false, reason: 'Open water' };
      }
    }
    const conduitOccupant = getConduitCellId(cell, type);
    if (conduitOccupant !== null && conduitOccupant !== ignoreBuildingId) {
      return { valid: false, reason: 'Cell occupied' };
    }
    const { totalCost } = getPlacementCost(grid, pos, type, density, orientation);
    if (!unlimitedMoney && resources.money < totalCost) {
      return { valid: false, reason: 'Not enough money' };
    }
    return { valid: true };
  }

  const waterfront = isWaterfront(type);
  const resolvedOrientation = waterfront && !orientation
    ? (getWaterfrontFacing(grid, pos, type, 'EW') ? 'EW' : getWaterfrontFacing(grid, pos, type, 'NS') ? 'NS' : undefined)
    : orientation;
  const { w, d } = getEffectiveSize(type, resolvedOrientation);
  const roadOrRail = isRoad(type) || isRailTrack(type);
  if (buildings?.some(b => b.parcel && b.id !== ignoreBuildingId)) {
    const shapes = surfaceShapes ?? [rectanglePolygon(pos.x, pos.z, w, d)];
    const owners = new Set<string>();
    for (let x = Math.max(0, Math.floor(pos.x)); x < Math.min(grid.length, Math.ceil(pos.x + w)); x++) {
      for (let z = Math.max(0, Math.floor(pos.z)); z < Math.min(grid.length, Math.ceil(pos.z + d)); z++) for (const id of grid[x]?.[z]?.parcelIds ?? []) owners.add(id);
    }
    for (const b of buildings) if (b.parcel && b.id !== ignoreBuildingId && owners.has(b.id)
      && shapes.some(shape => polygonsOverlap(shape, b.parcel!.boundary))) return { valid: false, reason: 'Site intersects a road-following lot' };
  }
  const canStraddleShore = waterfront || type === BuildingType.TRANS_HARBOR;
  const canSpanWater = canStraddleShore || roadOrRail;
  let hasWaterInFootprint = false;
  const flipped = isRailStationFlipped(grid, pos, type, resolvedOrientation, buildings, ignoreBuildingId);
  const stationTrackCells = isRailStation(type)
    ? new Set(getRailStationTrackRow(type, pos, resolvedOrientation, flipped).map(c => `${c.x},${c.z}`))
    : null;

  for (let dx = 0; dx < w; dx++) {
    for (let dz = 0; dz < d; dz++) {
      const cx = pos.x + dx;
      const cz = pos.z + dz;

      const sizeX = grid.length;
      const sizeZ = grid[0]?.length ?? DEFAULT_GRID_SIZE;
      if (cx < 0 || cx >= sizeX || cz < 0 || cz >= sizeZ) {
        return { valid: false, reason: 'Out of bounds' };
      }

      const terrain = grid[cx][cz].terrain;
      if (terrain === 'water') {
        if (!canSpanWater) return { valid: false, reason: 'Open water' };
        hasWaterInFootprint = true;
      }
      if (terrain === 'steep' && !roadOrRail && !isCityWall(type)) return { valid: false, reason: 'Slope too steep' };

      const cell = grid[cx][cz];
      const cellSurfaceId = cell.buildingId === ignoreBuildingId ? null : cell.buildingId;
      const cellRailId = cell.railId === ignoreBuildingId ? null : (cell.railId ?? null);
      const rawSurface = cellSurfaceId ? buildings?.find(b => b.id === cellSurfaceId) : undefined;
      const legacyRailInSurface = rawSurface && isRailTrack(rawSurface.type) ? rawSurface : undefined;
      const occupantId = legacyRailInSurface ? null : cellSurfaceId;
      const railOccupantId = cellRailId ?? (legacyRailInSurface ? legacyRailInSurface.id : null);

      if (isZone(type)) {
        if (railOccupantId !== null) {
          return { valid: false, reason: 'Cell occupied' };
        }
        if (occupantId !== null) {
          const rezonable = !ignoreBuildingId && rawSurface && canRezone(type, density, rawSurface);
          if (!rezonable) return { valid: false, reason: 'Cell occupied' };
        }
      } else if (isRailTrack(type)) {
        if (railOccupantId !== null) {
          const railOccupant = legacyRailInSurface ?? buildings?.find(b => b.id === railOccupantId);
          const canUpgradeCrossing = type === BuildingType.RAIL_ELECTRIFIED
            && railOccupant?.type === BuildingType.RAIL_CROSSING
            && occupantId !== null;
          if (
            !railOccupant
            || (!canReplace(type, railOccupant.type)
              && !canUpgradeCrossing
              && !canReelevateRoad(pos, type, resolvedOrientation, railOccupant, elevation))
          ) {
            return { valid: false, reason: 'Cell occupied' };
          }
        }
        if (occupantId !== null) {
          const occupant = rawSurface;
          if (!occupant || (!canCrossRail(occupant.type) && !canReplace(type, occupant.type))) {
            if (occupant && isRoundabout(occupant.type)) {
              return { valid: false, reason: 'Cannot cross a roundabout' };
            }
            return { valid: false, reason: 'Cell occupied' };
          }
        }
      } else {
        const onStationTrack = stationTrackCells?.has(`${cx},${cz}`) ?? false;
        if (railOccupantId !== null && !canCrossRail(type) && !onStationTrack) {
          if (isRoundabout(type)) {
            return { valid: false, reason: 'Cannot place roundabout on railroad' };
          }
          return { valid: false, reason: 'Cell occupied' };
        }
        if (occupantId !== null) {
          const occupant = rawSurface;
          if (
            !occupant
            || (!canReplace(type, occupant.type)
              && !canUpgradeRoad(pos, type, resolvedOrientation, occupant)
              && !canReelevateRoad(pos, type, resolvedOrientation, occupant, elevation))
          ) {
            if (occupant && upgradesRoad(type, occupant.type)) {
              return { valid: false, reason: 'Cover the whole road to upgrade it' };
            }
            if (onStationTrack && railOccupantId !== null && occupant && isRoad(occupant.type)) {
              return { valid: false, reason: 'A station platform cannot sit on a level crossing' };
            }
            return { valid: false, reason: 'Cell occupied' };
          }
        }
      }
    }
  }

  if (stationTrackCells) {
    const problem = railStationTrackProblem(grid, pos, type, resolvedOrientation, flipped, buildings, ignoreBuildingId);
    if (problem) return { valid: false, reason: problem };
  }

  let basin: ReturnType<typeof getWaterfrontBasin>;
  if (waterfront || (type === BuildingType.TRANS_HARBOR && hasWaterInFootprint)) {
    const facing = getWaterfrontFacing(grid, pos, type, resolvedOrientation);
    if (!facing) {
      return { valid: false, reason: classifyWaterfrontFailure(grid, pos, w, d) };
    }
    basin = getWaterfrontBasin(pos, type, facing, resolvedOrientation);
    if (!waterfrontBasinIsClear(grid, basin, ignoreBuildingId)) {
      return { valid: false, reason: 'Needs clear water for the pier and vessel approaches' };
    }
  }

  if (basin || hasWaterInFootprint) {
    for (const waterfront of buildings ?? []) {
      if (waterfront.id === ignoreBuildingId) continue;
      if (waterfront.type !== BuildingType.WATERFRONT_MARINA && waterfront.type !== BuildingType.WATERFRONT_PORT) continue;
      const facing = getWaterfrontFacing(grid, waterfront.position, waterfront.type, waterfront.orientation, true);
      if (!facing) continue;
      const reserved = getWaterfrontBasin(waterfront.position, waterfront.type, facing, waterfront.orientation);
      if (!reserved) continue;
      const overlaps = (rect: { x: number; z: number; w: number; d: number }) =>
        rect.x < reserved.x + reserved.w && rect.x + rect.w > reserved.x
        && rect.z < reserved.z + reserved.d && rect.z + rect.d > reserved.z;
      if (overlaps({ ...pos, w, d }) || (basin && overlaps(basin))) {
        return { valid: false, reason: 'Keep the waterfront vessel approaches clear' };
      }
    }
  }

  if (BUILDING_DEFS[type]?.effects?.requiresWaterSource) {
    if (!hasWaterSourceInFootprint(grid, pos, w, d)) {
      return { valid: false, reason: 'Requires a water source (coastline or aquifer — open Water layer)' };
    }
  }

  const { totalCost } = getPlacementCost(grid, pos, type, density, resolvedOrientation);
  const { credit } = getRoadUpgradeCredit(grid, pos, type, buildings, resolvedOrientation, elevation);
  if (!unlimitedMoney && resources.money < Math.max(0, totalCost - credit)) {
    return { valid: false, reason: 'Not enough money' };
  }

  return { valid: true };
}

export function createEmptyGrid(size: number = DEFAULT_GRID_SIZE): Grid {
  const grid: Grid = [];
  for (let x = 0; x < size; x++) {
    grid[x] = [];
    for (let z = 0; z < size; z++) {
      grid[x][z] = { buildingId: null };
    }
  }
  return grid;
}

/** Apply an accepted edit as one ownership change, clearing all old slots before reserving new ones. */
export function applyBuildingChanges(grid:Grid,buildings:readonly PlacedBuilding[],updates:readonly PlacedBuilding[],removedIds:readonly string[]=[]):PlacedBuilding[]{
  const changed=new Map(updates.map(b=>[b.id,b])),removed=new Set(removedIds);
  for(const b of buildings)if(changed.has(b.id)||removed.has(b.id))clearGridBuilding(grid,b);
  const next=buildings.filter(b=>!removed.has(b.id)).map(b=>changed.get(b.id)??b),known=new Set(next.map(b=>b.id));
  for(const b of updates)if(!known.has(b.id)){next.push(b);known.add(b.id);}
  for(const b of updates)setGridBuilding(grid,b);
  return next;
}
