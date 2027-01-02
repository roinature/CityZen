import { DEFAULT_GRID_SIZE } from '../constants/grid.js';
import type { CityState } from '../types/city.js';
import type { Grid } from '../types/grid.js';
import type { TilePosition } from '../types/world.js';
import {
  TRUE_TERRAIN_SCALE,
  buildHeightField,
  type HeightField,
} from './height.js';
import { HOME_TILE, isHomeTile } from './regions.js';
import {
  applyTerrainSculpt,
  hasSculptDeltas,
  type TerrainEdits,
} from './sculpt.js';
import { getSite, hasSiteRegion, terrainCell } from './sites.js';

/** World Y coordinate where the water surface rests (matches Ocean & boats). */
export const WATER_SURFACE_Y = 0.012;

/**
 * Sculpted tile-center elevation at or below which a non-natural-water cell
 * becomes eligible to flood when connected to a natural water source.
 */
export const WATER_FLOOD_THRESHOLD = -0.08;

/**
 * Sculpted tile-center elevation above which a natural water cell is
 * considered raised/reclaimed to dry land (and stops seeding flood-fill).
 */
export const WATER_RECLAIM_THRESHOLD = 0.12;

export interface WaterFloodingOptions {
  /** Live city grid (used for building occupation checks and fallback natural water). */
  grid: Grid;
  /** Sculpted height field covering the tile; when null, no sculpted flooding occurs. */
  field: HeightField | null;
  /** Optional site id for authoritative original terrain lookup. */
  siteId?: string | null;
  /** Optional tile offset within the site region (defaults to HOME_TILE). */
  tile?: TilePosition | null;
  /** Previously applied terrain edits (used to recover natural water on no-site cities). */
  previousEdits?: TerrainEdits | null;
}

export interface WaterFloodingResult {
  gridSize: number;
  /** 1 for cells that are currently water (natural or sculpt-flooded), 0 for dry land. */
  waterMask: Uint8Array;
  /** 1 for cells whose original unedited terrain is water. */
  naturalWaterMask: Uint8Array;
  /**
   * BFS hop distance from the nearest active natural water source:
   * -1 = dry land, 0 = active natural water source, 1+ = carved/flooded channel & basin tiles.
   */
  hopDistance: Int16Array;
  /** Sorted cell indices (z * gridSize + x) of non-natural-water cells now flooded. */
  floodedCells: number[];
  /** Sorted cell indices (z * gridSize + x) of natural-water cells raised above water. */
  reclaimedCells: number[];
  /** Highest hop distance reached (0 if no cells are sculpt-flooded). */
  maxHop: number;
}

export interface ApplyWaterFloodingResult {
  /** True if at least one grid cell's terrain changed. */
  changed: boolean;
  /** Cell indices (z * gridSize + x) that transitioned from dry -> water. */
  newlyFlooded: number[];
  /** Cell indices (z * gridSize + x) that transitioned from water -> dry. */
  newlyDrained: number[];
}

function canReadSiteTerrain(siteId?: string | null, tile?: TilePosition | null): boolean {
  const site = getSite(siteId);
  if (!site) return false;
  return isHomeTile(tile) || hasSiteRegion(site.id);
}

/**
 * Resolve the natural (unedited) water mask for a grid.
 * Prefers authoritative `terrainCell(siteId, ...)` when available, and otherwise
 * reconstructs natural water by undoing `previousEdits.floodedCells` / `reclaimedCells`.
 */
export function resolveNaturalWaterMask(
  grid: Grid,
  siteId?: string | null,
  tile?: TilePosition | null,
  previousEdits?: TerrainEdits | null,
): Uint8Array {
  const n = grid.length || DEFAULT_GRID_SIZE;
  const mask = new Uint8Array(n * n);

  if (canReadSiteTerrain(siteId, tile)) {
    const site = getSite(siteId)!;
    const { tx, tz } = tile ?? HOME_TILE;
    const regionLoaded = hasSiteRegion(site.id);
    const mirrorHome = (v: number) => {
      const period = 2 * (DEFAULT_GRID_SIZE - 1);
      let m = ((v % period) + period) % period;
      if (m >= DEFAULT_GRID_SIZE) m = period - m;
      return m;
    };
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const rx = x + tx * DEFAULT_GRID_SIZE;
        const rz = z + tz * DEFAULT_GRID_SIZE;
        const inHome = rx >= 0 && rx < DEFAULT_GRID_SIZE && rz >= 0 && rz < DEFAULT_GRID_SIZE;
        const cell = (inHome || regionLoaded)
          ? terrainCell(site.id, rx, rz)
          : terrainCell(site.id, mirrorHome(rx), mirrorHome(rz));
        if (cell.water) {
          mask[z * n + x] = 1;
        }
      }
    }
    return mask;
  }

  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      if (grid[x]?.[z]?.terrain === 'water') {
        mask[z * n + x] = 1;
      }
    }
  }
  if (previousEdits?.floodedCells) {
    for (const idx of previousEdits.floodedCells) {
      if (idx >= 0 && idx < mask.length) mask[idx] = 0;
    }
  }
  if (previousEdits?.reclaimedCells) {
    for (const idx of previousEdits.reclaimedCells) {
      if (idx >= 0 && idx < mask.length) mask[idx] = 1;
    }
  }
  return mask;
}

/**
 * Compute connected water flooding & damming from natural water sources using 4-connected BFS.
 *
 * Rules:
 * 1. Any natural water cell whose sculpted center height <= WATER_RECLAIM_THRESHOLD seeds the BFS (hop 0).
 *    Natural water cells raised above WATER_RECLAIM_THRESHOLD are reclaimed as dry land.
 * 2. From active natural water sources, water streams into 4-connected non-building land cells
 *    whose sculpted center height <= WATER_FLOOD_THRESHOLD.
 * 3. Isolated inland depressions with no connected path to an active natural water source stay dry.
 * 4. Raising land across a carved channel breaks connectivity so any cut-off carved basin drains.
 */
export function computeWaterFlooding(opts: WaterFloodingOptions): WaterFloodingResult {
  const { grid, field, siteId, tile, previousEdits } = opts;
  const n = grid.length || DEFAULT_GRID_SIZE;
  const total = n * n;
  const naturalWaterMask = resolveNaturalWaterMask(grid, siteId, tile, previousEdits);
  const waterMask = new Uint8Array(total);
  const hopDistance = new Int16Array(total).fill(-1);
  const floodedCells: number[] = [];
  const reclaimedCells: number[] = [];

  // Fast path when no height field is available: preserve natural water as-is.
  if (!field) {
    for (let idx = 0; idx < total; idx++) {
      if (naturalWaterMask[idx] === 1) {
        waterMask[idx] = 1;
        hopDistance[idx] = 0;
      }
    }
    return { gridSize: n, waterMask, naturalWaterMask, hopDistance, floodedCells, reclaimedCells, maxHop: 0 };
  }

  // Ring-free flat BFS queue (at most n * n entries).
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const idx = z * n + x;
      if (naturalWaterMask[idx] !== 1) continue;
      const y = field.heightAt(x + 0.5, z + 0.5);
      if (y <= WATER_RECLAIM_THRESHOLD) {
        waterMask[idx] = 1;
        hopDistance[idx] = 0;
        queue[tail++] = idx;
      } else {
        reclaimedCells.push(idx);
      }
    }
  }

  let maxHop = 0;
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ] as const;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % n;
    const cz = (cur - cx) / n;
    const nextHop = hopDistance[cur] + 1;

    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0];
      const nz = cz + dirs[d][1];
      if (nx < 0 || nx >= n || nz < 0 || nz >= n) continue;
      const nIdx = nz * n + nx;
      if (waterMask[nIdx] === 1) continue;
      // Reclaimed natural water cell was raised above water — do not re-flood it.
      if (naturalWaterMask[nIdx] === 1) continue;
      const cell = grid[nx]?.[nz];
      if (!cell || cell.buildingId !== null) continue;

      const ny = field.heightAt(nx + 0.5, nz + 0.5);
      if (ny <= WATER_FLOOD_THRESHOLD) {
        waterMask[nIdx] = 1;
        hopDistance[nIdx] = nextHop;
        if (nextHop > maxHop) maxHop = nextHop;
        floodedCells.push(nIdx);
        queue[tail++] = nIdx;
      }
    }
  }

  floodedCells.sort((a, b) => a - b);
  reclaimedCells.sort((a, b) => a - b);

  return {
    gridSize: n,
    waterMask,
    naturalWaterMask,
    hopDistance,
    floodedCells,
    reclaimedCells,
    maxHop,
  };
}

/**
 * Apply a computed WaterFloodingResult onto a city's Grid in-place.
 * Newly flooded cells become `terrain = 'water'`; drained or reclaimed cells
 * are restored to their natural non-water terrain (`'steep'` or `undefined`).
 */
export function applyWaterFloodingToGrid(
  grid: Grid,
  result: WaterFloodingResult,
  siteId?: string | null,
  tile?: TilePosition | null,
): ApplyWaterFloodingResult {
  const n = result.gridSize;
  const useSite = canReadSiteTerrain(siteId, tile);
  const site = useSite ? getSite(siteId)! : null;
  const { tx, tz } = tile ?? HOME_TILE;

  let changed = false;
  const newlyFlooded: number[] = [];
  const newlyDrained: number[] = [];

  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const cell = grid[x]?.[z];
      if (!cell) continue;
      const idx = z * n + x;
      const shouldBeWater = result.waterMask[idx] === 1;
      const wasWater = cell.terrain === 'water';

      if (shouldBeWater && !wasWater) {
        cell.terrain = 'water';
        changed = true;
        newlyFlooded.push(idx);
      } else if (!shouldBeWater && wasWater) {
        const naturalSteep = site ? terrainCell(site.id, x + tx * n, z + tz * n).steep : false;
        if (naturalSteep) {
          cell.terrain = 'steep';
        } else {
          delete cell.terrain;
        }
        changed = true;
        newlyDrained.push(idx);
      }
    }
  }

  return { changed, newlyFlooded, newlyDrained };
}

export interface SyncCityTerrainWaterOptions {
  /** Previously committed edits on the city (used to recover natural water when no siteId). */
  previousEdits?: TerrainEdits | null;
  /** Optional pre-built natural (unsculpted) height field. */
  baseField?: HeightField | null;
  /** Terrain height scale in world units/metre (defaults to TRUE_TERRAIN_SCALE). */
  terrainScale?: number;
}

/**
 * Recompute connected water flooding for `edits`, update `state.grid` in-place,
 * and return normalized `edits` carrying the resulting `floodedCells` / `reclaimedCells`.
 */
export function syncCityTerrainWater(
  state: Pick<CityState, 'grid' | 'siteId' | 'tile' | 'terrainEdits'>,
  edits: TerrainEdits | undefined,
  options: SyncCityTerrainWaterOptions = {},
): { edits: TerrainEdits | undefined; flooding: WaterFloodingResult; applied: ApplyWaterFloodingResult } {
  const n = state.grid.length || DEFAULT_GRID_SIZE;
  const previousEdits = options.previousEdits !== undefined ? options.previousEdits : state.terrainEdits;
  const baseField = options.baseField !== undefined
    ? options.baseField
    : buildHeightField(state.siteId, state.tile, { scale: options.terrainScale ?? TRUE_TERRAIN_SCALE });

  const sculptedField = hasSculptDeltas(edits)
    ? applyTerrainSculpt(baseField, edits, n)
    : baseField;

  const flooding = computeWaterFlooding({
    grid: state.grid,
    field: sculptedField,
    siteId: state.siteId,
    tile: state.tile,
    previousEdits,
  });

  const applied = applyWaterFloodingToGrid(state.grid, flooding, state.siteId, state.tile);

  let nextEdits = edits;
  if (nextEdits) {
    const floodedCells = flooding.floodedCells.length > 0 ? flooding.floodedCells : undefined;
    const reclaimedCells = flooding.reclaimedCells.length > 0 ? flooding.reclaimedCells : undefined;
    nextEdits = {
      ...nextEdits,
      ...(floodedCells ? { floodedCells } : { floodedCells: undefined }),
      ...(reclaimedCells ? { reclaimedCells } : { reclaimedCells: undefined }),
    };
    if (!nextEdits.floodedCells) delete nextEdits.floodedCells;
    if (!nextEdits.reclaimedCells) delete nextEdits.reclaimedCells;
  }

  return { edits: nextEdits, flooding, applied };
}
