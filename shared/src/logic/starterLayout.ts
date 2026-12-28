import { isBuildingAllowedInEra, type CityEra } from '../types/culture.js';
import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import { BuildingType, type PlacedBuilding, type RoadOrientation } from '../types/building.js';
import type { Grid, Position } from '../types/grid.js';
import type { ResourceState } from '../types/resources.js';
import {
  canPlaceBuilding,
  createEmptyGrid,
  getEffectiveSize,
  getWaterfrontFacing,
  levelRoadTerrain,
  resolveWaterfrontOrientation,
  setGridBuilding,
} from './placement.js';

import { applySiteTerrain } from '../terrain/sites.js';
import { isHomeTile } from '../terrain/regions.js';
import type { EdgeDirection, TilePosition } from '../types/world.js';

/** Cells of road a new town starts with, running in from its entrance edge. */
const STARTER_STREET_LENGTH = 9;

/** Where a new town's starter street meets the edge of its grid. */
export interface StarterEntrance {
  edge: EdgeDirection;
  /** Cell along the edge: x on the north and south edges, z on the east and west. */
  position: number;
  /**
   * The road to start with, a plain street when absent. An avenue or highway takes
   * the cells from `position` on, as many as it is wide.
   */
  type?: BuildingType;
}

/** Cells across each starter road. */
const STARTER_WIDTH: Partial<Record<BuildingType, number>> = {
  [BuildingType.ROAD_DIRT]: 1,
  [BuildingType.ROAD_STREET]: 1,
  [BuildingType.ROAD_AVENUE]: 2,
  [BuildingType.ROAD_HIGHWAY]: 3,
};

export function getStarterEntranceX(gridSize: number): number {
  return Math.floor(gridSize * 0.56);
}

export function isStarterEntranceRoad(building: PlacedBuilding, gridSize: number): boolean {
  return building.type === BuildingType.ROAD_STREET
    && building.position.x === getStarterEntranceX(gridSize)
    && building.position.z === gridSize - 1;
}

/** The cells of a starter street, from the edge inwards. */
function starterStreetCells({ edge, position }: StarterEntrance, size: number): Array<{ x: number; z: number }> {
  return Array.from({ length: STARTER_STREET_LENGTH }, (_, i) => {
    switch (edge) {
      case 'north': return { x: position, z: i };
      case 'south': return { x: position, z: size - 1 - i };
      case 'west': return { x: i, z: position };
      case 'east': return { x: size - 1 - i, z: position };
    }
  });
}

/**
 * The edge of a town beyond the home tile that faces home, so a town that is
 * reset still opens towards the rest of its region.
 */
function edgeTowardHome(tile: TilePosition): EdgeDirection {
  if (Math.abs(tile.tx) >= Math.abs(tile.tz)) return tile.tx > 0 ? 'west' : 'east';
  return tile.tz > 0 ? 'north' : 'south';
}

/**
 * The starter roads that would carry on a neighbour's border roads at `positions`,
 * as `types` (plain streets where absent): one for each road, its own type and width.
 */
export function starterEntrancesFor(edge: EdgeDirection, positions: readonly number[], types?: readonly BuildingType[]): StarterEntrance[] {
  const typeAt = new Map<number, BuildingType>();
  positions.forEach((p, i) => {
    if (!typeAt.has(p)) typeAt.set(p, STARTER_WIDTH[types?.[i] as BuildingType] ? types![i] : BuildingType.ROAD_STREET);
  });
  const sorted = [...typeAt.keys()].sort((a, b) => a - b);
  const entrances: StarterEntrance[] = [];
  for (let i = 0; i < sorted.length;) {
    const position = sorted[i];
    const type = typeAt.get(position)!;
    const width = STARTER_WIDTH[type]!;
    let run = 1;
    while (run < width && sorted[i + run] === position + run && typeAt.get(sorted[i + run]) === type) run++;
    // A wide road cut short at the edge carries on as a street.
    entrances.push({ edge, position, ...(run === width && type !== BuildingType.ROAD_STREET ? { type } : {}) });
    i += run === width ? run : 1;
  }
  return entrances;
}

/** Starter track carrying on a neighbour's border track at `rails`, each as its own type. */
export function starterTracksFor(edge: EdgeDirection, rails: readonly number[] = [], types?: readonly BuildingType[]): StarterEntrance[] {
  const seen = new Set<number>();
  return rails.flatMap((position, i) => {
    if (seen.has(position)) return [];
    seen.add(position);
    return [{ edge, position, type: types?.[i] === BuildingType.RAIL_ELECTRIFIED ? BuildingType.RAIL_ELECTRIFIED : BuildingType.RAIL_TRACK }];
  });
}

/**
 * Where on `edge` a starter street fits: the first of `preferred` (such as the roads
 * carrying on a neighbour's border roads) that would be on dry land, otherwise, unless
 * `strict`, the dry position nearest the usual entrance. Null if none fits.
 */
export function chooseStarterEntrance(
  grid: Grid, edge: EdgeDirection, preferred: ReadonlyArray<number | StarterEntrance> = [], strict = false,
): StarterEntrance | null {
  const size = grid.length;
  const usual = getStarterEntranceX(size);
  const dry = (entrance: StarterEntrance) => fits(grid, entrance);
  const wanted = preferred.map(p => typeof p === 'number' ? { edge, position: p } : { ...p, edge });
  const byDistance = strict ? [] : Array.from({ length: size }, (_, i) => i)
    .sort((a, b) => Math.abs(a - usual) - Math.abs(b - usual))
    .map(position => ({ edge, position }));
  return [...wanted, ...byDistance].find(dry) ?? null;
}

/** Whether a starter road or track would be on the grid, on dry land, and off `taken` cells. */
function fits(grid: Grid, entrance: StarterEntrance, taken?: ReadonlySet<string>): boolean {
  const size = grid.length;
  return entrance.position >= 0
    && entrance.position + starterWidth(entrance) <= size
    && starterCells(entrance, size).flat().every(({ x, z }) => grid[x][z].terrain !== 'water' && !taken?.has(`${x},${z}`));
}

function starterWidth(entrance: StarterEntrance): number {
  return STARTER_WIDTH[entrance.type ?? BuildingType.ROAD_STREET] ?? 1;
}

/** Each row of a starter road, from the edge inwards: the cells across it, first the one at `position`. */
function starterCells(entrance: StarterEntrance, size: number): Array<Array<{ x: number; z: number }>> {
  const across = Array.from({ length: starterWidth(entrance) }, (_, i) => starterStreetCells({ edge: entrance.edge, position: entrance.position + i }, size));
  return across[0].map((_, row) => across.map(cells => cells[row]));
}

/** Starting hub for an air-unlocked town founded without a connecting road or rail. */
export interface RemoteStarterHub {
  kind: 'ferry' | 'small_airport';
  type: BuildingType;
  position: Position;
  orientation: RoadOrientation;
  /** Short connecting street laid next to the hub so the player can expand from it immediately. */
  street: Array<{ x: number; z: number; orientation: RoadOrientation }>;
}

const REMOTE_DUMMY_RESOURCES: ResourceState = {
  money: 1e9,
  population: 0,
  happiness: 50,
  taxRate: 10,
  demand: { residential: 0, commercial: 0, industrial: 0 },
};

/** Build a short starter street along dry cells starting at `(sx, sz)` moving by `(dx, dz)`. */
function dryStreetRun(
  grid: Grid,
  sx: number,
  sz: number,
  dx: number,
  dz: number,
  maxLen: number,
  orientation: RoadOrientation,
): Array<{ x: number; z: number; orientation: RoadOrientation }> {
  const size = grid.length;
  const cells: Array<{ x: number; z: number; orientation: RoadOrientation }> = [];
  for (let i = 0; i < maxLen; i++) {
    const x = sx + dx * i;
    const z = sz + dz * i;
    if (x < 0 || z < 0 || x >= size || z >= size) break;
    if (grid[x][z].terrain === 'water') break;
    cells.push({ x, z, orientation });
  }
  return cells;
}

/**
 * Pick a starting hub for a town founded by air (with no connecting road/rail):
 * prefers a Ferry Terminal on the coastline when a valid waterfront berth exists,
 * and falls back to a Small Airport on dry inland terrain. Returns null on open sea,
 * and where the era has neither.
 */
export function chooseRemoteStarterHub(grid: Grid, era?: CityEra): RemoteStarterHub | null {
  const size = grid.length;
  const center = size / 2;

  // Candidate positions sorted by proximity to tile center.
  const candidates: Position[] = [];
  for (let x = 1; x < size - 2; x++) {
    for (let z = 1; z < size - 2; z++) {
      candidates.push({ x, z });
    }
  }
  candidates.sort((a, b) =>
    Math.hypot(a.x + 1.5 - center, a.z + 1.5 - center) - Math.hypot(b.x + 1.5 - center, b.z + 1.5 - center)
  );

  // 1. Coastline first: try placing a Ferry Terminal (3×2) with a short landward starter street.
  for (const pos of isBuildingAllowedInEra(BuildingType.WATERFRONT_FERRY, era) ? candidates : []) {
    const orientation = resolveWaterfrontOrientation(grid, pos, BuildingType.WATERFRONT_FERRY, []);
    if (!canPlaceBuilding(grid, pos, BuildingType.WATERFRONT_FERRY, REMOTE_DUMMY_RESOURCES, true, [], undefined, orientation).valid) {
      continue;
    }
    const facing = getWaterfrontFacing(grid, pos, BuildingType.WATERFRONT_FERRY, orientation);
    if (!facing) continue;
    const { w, d } = getEffectiveSize(BuildingType.WATERFRONT_FERRY, orientation);
    // Landward side is opposite the water facing.
    let street: Array<{ x: number; z: number; orientation: RoadOrientation }> = [];
    if (facing === 'N') {
      street = dryStreetRun(grid, pos.x + Math.floor(w / 2), pos.z + d, 0, 1, 6, 'NS');
    } else if (facing === 'S') {
      street = dryStreetRun(grid, pos.x + Math.floor(w / 2), pos.z - 1, 0, -1, 6, 'NS');
    } else if (facing === 'W') {
      street = dryStreetRun(grid, pos.x + w, pos.z + Math.floor(d / 2), 1, 0, 6, 'EW');
    } else {
      street = dryStreetRun(grid, pos.x - 1, pos.z + Math.floor(d / 2), -1, 0, 6, 'EW');
    }
    if (street.length >= 2) {
      return {
        kind: 'ferry',
        type: BuildingType.WATERFRONT_FERRY,
        position: pos,
        orientation,
        street,
      };
    }
  }

  if (!isBuildingAllowedInEra(BuildingType.TRANS_SMALL_AIRPORT, era)) return null;
  // 2. Inland fallback: try placing a Small Airport (5×3) on flat dry land, then any non-water land.
  const airportStreet = (pos: Position, orientation: RoadOrientation): Array<{ x: number; z: number; orientation: RoadOrientation }> => {
    const { w, d } = getEffectiveSize(BuildingType.TRANS_SMALL_AIRPORT, orientation);
    if (orientation === 'EW') {
      // Terminal faces -z; run a street along the terminal frontage or opposite side.
      const north = dryStreetRun(grid, pos.x, pos.z - 1, 1, 0, w, 'EW');
      if (north.length >= 2) return north;
      return dryStreetRun(grid, pos.x, pos.z + d, 1, 0, w, 'EW');
    }
    const west = dryStreetRun(grid, pos.x - 1, pos.z, 0, 1, d, 'NS');
    if (west.length >= 2) return west;
    return dryStreetRun(grid, pos.x + w, pos.z, 0, 1, d, 'NS');
  };

  for (const allowSteep of [false, true]) {
    for (const pos of candidates) {
      for (const orientation of ['EW', 'NS'] as const) {
        const { w, d } = getEffectiveSize(BuildingType.TRANS_SMALL_AIRPORT, orientation);
        if (pos.x < 1 || pos.z < 1 || pos.x + w > size - 1 || pos.z + d > size - 1) continue;
        if (!allowSteep) {
          if (!canPlaceBuilding(grid, pos, BuildingType.TRANS_SMALL_AIRPORT, REMOTE_DUMMY_RESOURCES, true, [], undefined, orientation).valid) {
            continue;
          }
        } else {
          let dry = true;
          for (let dx = 0; dx < w && dry; dx++) {
            for (let dz = 0; dz < d && dry; dz++) {
              if (grid[pos.x + dx][pos.z + dz].terrain === 'water') dry = false;
            }
          }
          if (!dry) continue;
        }
        const street = airportStreet(pos, orientation);
        if (street.length >= 2) {
          return {
            kind: 'small_airport',
            type: BuildingType.TRANS_SMALL_AIRPORT,
            position: pos,
            orientation,
            street,
          };
        }
      }
    }
  }

  return null;
}

/**
 * A new town's grid and buildings: its terrain and a short street to extend.
 * The home town's street comes in from the south as it always has; other
 * towns' from `entrance`, or from the edge facing home. `tracks` lay short
 * starter track too, where they fit beside the road; with track and no
 * `entrance`, the town starts with track alone. When `remoteHub` is given,
 * the town starts with that Ferry Terminal or Small Airport and a short
 * street beside it instead of a border road.
 */
export function createStarterLayout(
  cityId: string, ownerId: string, siteId?: string, tile?: TilePosition, entrance?: StarterEntrance,
  tracks: readonly StarterEntrance[] = [], remoteHub?: RemoteStarterHub,
) {
  const grid = createEmptyGrid();
  applySiteTerrain(grid, siteId, tile);
  const buildings: PlacedBuilding[] = [];
  if (remoteHub) {
    const { w, d } = getEffectiveSize(remoteHub.type, remoteHub.orientation);
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < d; dz++) {
        const cell = grid[remoteHub.position.x + dx]?.[remoteHub.position.z + dz];
        if (cell && cell.terrain === 'steep') delete cell.terrain;
      }
    }
    const hub: PlacedBuilding = {
      id: `${cityId}:starter-hub`,
      type: remoteHub.type,
      position: { ...remoteHub.position },
      placedBy: ownerId,
      placedAt: 0,
      orientation: remoteHub.orientation,
    };
    buildings.push(hub);
    setGridBuilding(grid, hub);
    for (const cell of remoteHub.street) {
      const id = `${cityId}:starter-street:${cell.x}:${cell.z}`;
      buildings.push({
        id,
        type: BuildingType.ROAD_STREET,
        position: { x: cell.x, z: cell.z },
        placedBy: ownerId,
        placedAt: 0,
        orientation: cell.orientation,
      });
      levelRoadTerrain(grid, { x: cell.x, z: cell.z }, BuildingType.ROAD_STREET, cell.orientation);
      grid[cell.x][cell.z].buildingId = id;
    }
    return { grid, buildings };
  }
  const start = entrance
    ?? (tracks.length ? null
      : isHomeTile(tile)
        ? { edge: 'south' as const, position: getStarterEntranceX(DEFAULT_GRID_SIZE) }
        : chooseStarterEntrance(grid, edgeTowardHome(tile!)));
  if (start) layStarterRoad(grid, buildings, cityId, ownerId, start);
  // Track goes only where the road is not.
  const taken = new Set(start ? starterCells(start, grid.length).flat().map(({ x, z }) => `${x},${z}`) : []);
  for (const track of tracks) {
    if (fits(grid, track, taken)) layStarterRoad(grid, buildings, cityId, ownerId, track, 'starter-track');
  }
  return { grid, buildings };
}

/** Lay a starter road or track from `start`, from its inner end out. */
function layStarterRoad(
  grid: Grid, buildings: PlacedBuilding[], cityId: string, ownerId: string, start: StarterEntrance, name = 'starter-street',
): void {
  // Give the player a short road to extend into the open plot, the same road as any it carries on.
  const type = start.type ?? BuildingType.ROAD_STREET;
  const orientation = start.edge === 'north' || start.edge === 'south' ? 'NS' : 'EW';
  // Lay it from the inner end out, the order the home town's street has always had.
  for (const row of starterCells(start, DEFAULT_GRID_SIZE).reverse()) {
    const { x, z } = row[0];
    const id = start.edge === 'south' && !start.type ? `${cityId}:${name}:${z}` : `${cityId}:${name}:${x}:${z}`;
    buildings.push({
      id,
      type,
      position: { x, z },
      placedBy: ownerId,
      placedAt: 0,
      orientation,
    });
    levelRoadTerrain(grid, { x, z }, type, orientation);
    for (const cell of row) grid[cell.x][cell.z].buildingId = id;
  }
}
