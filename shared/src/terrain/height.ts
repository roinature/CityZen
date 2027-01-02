import { getEffectiveSize } from '../logic/placement.js';
import type { PlacedBuilding } from '../types/building.js';
import type { TilePosition } from '../types/world.js';
import { HOME_TILE, isHomeTile, isTileInRegion } from './regions.js';
import { TERRAIN_SAMPLE_METRES, getSite, hasSiteRegion, terrainCell, type SiteId } from './sites.js';

/**
 * Ground heights for drawing a town on its real terrain.
 *
 * Everything here is a pure function of the site, the tile and the buildings,
 * which every peer already has, so heights never need to be sent or stored.
 * They only affect drawing: placement and simulation still read the terrain
 * flags that applySiteTerrain sets.
 */

const TILE_CELLS = 64;
/** Corners per side of a tile: one more than its cells. */
export const TILE_CORNERS = TILE_CELLS + 1;

/** One world unit per elevation sample spacing, the same both ways: slopes look as steep as they are. */
export const TRUE_TERRAIN_SCALE = 1 / TERRAIN_SAMPLE_METRES;
/**
 * World units per metre of elevation when buildHeightField is given no scale:
 * flat. The client passes the player's Terrain Height setting instead.
 */
export const DEFAULT_TERRAIN_SCALE = 0;

const datums = new Map<string, number>();

/**
 * The elevation, in metres, that sits at world y = 0. Coast sites keep sea
 * level there, so water and boats stay where they are. Inland sites use the
 * lowest point of the home tile. Every tile of a region shares its site's
 * datum, so neighbouring towns line up.
 */
export function siteDatum(id: SiteId): number {
  let datum = datums.get(id);
  if (datum !== undefined) return datum;
  if (getSite(id)?.coast) {
    datum = 0;
  } else {
    datum = Infinity;
    for (let x = 0; x < TILE_CELLS; x++) {
      for (let z = 0; z < TILE_CELLS; z++) datum = Math.min(datum, terrainCell(id, x, z).elevation);
    }
    datum = Math.floor(datum);
  }
  datums.set(id, datum);
  return datum;
}

/** Whether the elevation of a region cell can be read now. */
function cellLoaded(id: SiteId, x: number, z: number): boolean {
  const tile = { tx: Math.floor(x / TILE_CELLS), tz: Math.floor(z / TILE_CELLS) };
  return isHomeTile(tile) || (hasSiteRegion(id) && isTileInRegion(tile));
}

/**
 * Elevation in metres at each corner of a tile's cells, row by row along x:
 * index `z * TILE_CORNERS + x`, with corner (x, z) at world position (x, z).
 * A corner is the mean of the cells that touch it. On the tile's edge that
 * includes the neighbouring tile's cells once its terrain has loaded, so two
 * neighbouring tiles agree along the edge they share and their ground meets
 * without a step. Before that, only the tile's own cells count. Tiles beyond
 * home need their region loaded first (loadSiteRegion).
 */
export function tileCornerElevations(id: SiteId, tile: TilePosition = HOME_TILE, gridSize: number = TILE_CELLS): Float32Array {
  const ox = tile.tx * TILE_CELLS;
  const oz = tile.tz * TILE_CELLS;
  const n = Math.max(1, Math.round(gridSize));
  const cornerSide = n + 1;
  // The town's cells and a ring one cell wide around them; NaN where not loaded.
  const span = n + 2;
  const cells = new Float32Array(span * span).fill(NaN);
  const mirrorHome = (v: number) => {
    const period = 2 * (TILE_CELLS - 1);
    let m = ((v % period) + period) % period;
    if (m >= TILE_CELLS) m = period - m;
    return m;
  };
  for (let z = -1; z <= n; z++) {
    for (let x = -1; x <= n; x++) {
      const own = x >= 0 && z >= 0 && x < n && z < n;
      const rx = ox + x;
      const rz = oz + z;
      if (cellLoaded(id, rx, rz)) {
        cells[(z + 1) * span + x + 1] = terrainCell(id, rx, rz).elevation;
      } else if (own) {
        // Fallback when a >64 town sits on an unloaded region: smoothly mirror home tile.
        cells[(z + 1) * span + x + 1] = terrainCell(id, mirrorHome(rx), mirrorHome(rz)).elevation;
      }
    }
  }
  const corners = new Float32Array(cornerSide * cornerSide);
  for (let z = 0; z < cornerSide; z++) {
    for (let x = 0; x < cornerSide; x++) {
      let sum = 0;
      let count = 0;
      for (let cz = z - 1; cz <= z; cz++) {
        for (let cx = x - 1; cx <= x; cx++) {
          const elevation = cells[(cz + 1) * span + cx + 1];
          if (Number.isNaN(elevation)) continue;
          sum += elevation;
          count++;
        }
      }
      corners[z * cornerSide + x] = count > 0 ? sum / count : 0;
    }
  }
  return corners;
}

export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** The cells a building covers, in tile cells. */
export function buildingFootprint(building: Pick<PlacedBuilding, 'type' | 'position' | 'orientation' | 'farm' | 'parcel'>): Footprint {
  if (building.parcel) {
    const p = building.parcel.boundary, x = Math.min(...p.map(v => v.x)), z = Math.min(...p.map(v => v.z));
    return { x, z, w: Math.max(...p.map(v => v.x)) - x, d: Math.max(...p.map(v => v.z)) - z };
  }
  const { w, d } = getEffectiveSize(building.type, building.orientation, building.farm);
  return { x: building.position.x, z: building.position.z, w, d };
}

export interface HeightField {
  /** World units per metre this field was built with. */
  readonly scale: number;
  /** Town grid size (cells per side) this field covers; defaults to 64. */
  readonly gridSize?: number;
  /** Ground y at each cell corner, in world units; indexed like tileCornerElevations. */
  readonly cornerY: Float32Array;
  /**
   * Lowest and highest ground y that heightAt gives anywhere, for a field
   * that reaches past its tile (see the client's extended ground). Without
   * it, the extremes of cornerY.
   */
  readonly range?: { min: number; max: number };
  /**
   * Ground y at any point of the tile; clamped to the tile outside it. Each
   * cell is two flat triangles split along the diagonal from its south-west
   * corner to its north-east one, the way the drawn ground mesh is, so things
   * placed with it sit exactly on the ground.
   */
  heightAt(x: number, z: number): number;
  /** Lowest and highest ground y under a footprint. */
  footprintRange(footprint: Footprint): { min: number; max: number };
  /**
   * The y a building's flat pad stands at: the highest ground under it, so no
   * corner of the building is buried. A foundation fills the gap down to the
   * lowest ground.
   */
  padY(footprint: Footprint): number;
}

export interface HeightFieldOptions {
  /** World units per metre of elevation; defaults to DEFAULT_TERRAIN_SCALE. */
  scale?: number;
  /** Town grid size in cells per side; defaults to 64. */
  gridSize?: number;
}

/** A flat field, for towns with no site and for scale 0. */
function flatField(scale: number, gridSize: number = TILE_CELLS): HeightField {
  const cornerSide = Math.max(1, Math.round(gridSize)) + 1;
  return {
    scale,
    gridSize,
    cornerY: new Float32Array(cornerSide * cornerSide),
    heightAt: () => 0,
    footprintRange: () => ({ min: 0, max: 0 }),
    padY: () => 0,
  };
}

/**
 * The ground of one town. Towns without a site, and scale 0, give a flat field
 * without reading any terrain.
 */
export function buildHeightField(
  siteId: string | null | undefined,
  tile: TilePosition | null | undefined,
  options: HeightFieldOptions = {},
): HeightField {
  const scale = options.scale ?? DEFAULT_TERRAIN_SCALE;
  const gridSize = Math.max(1, Math.round(options.gridSize ?? TILE_CELLS));
  const cornerSide = gridSize + 1;
  const site = getSite(siteId);
  if (!site || scale === 0) return flatField(scale, gridSize);

  const datum = siteDatum(site.id);
  const cornerY = tileCornerElevations(site.id, tile ?? HOME_TILE, gridSize);
  for (let i = 0; i < cornerY.length; i++) cornerY[i] = (cornerY[i] - datum) * scale;

  const corner = (x: number, z: number) => cornerY[z * cornerSide + x];

  function heightAt(x: number, z: number): number {
    const cx = Math.max(0, Math.min(gridSize, x));
    const cz = Math.max(0, Math.min(gridSize, z));
    const x0 = Math.min(gridSize - 1, Math.floor(cx));
    const z0 = Math.min(gridSize - 1, Math.floor(cz));
    const fx = cx - x0;
    const fz = cz - z0;
    const nw = corner(x0, z0);
    const ne = corner(x0 + 1, z0);
    const sw = corner(x0, z0 + 1);
    if (fx + fz <= 1) return nw + (ne - nw) * fx + (sw - nw) * fz;
    const se = corner(x0 + 1, z0 + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  }

  function footprintRange({ x, z, w, d }: Footprint): { min: number; max: number } {
    const x0 = Math.max(0, Math.min(gridSize, Math.floor(x)));
    const z0 = Math.max(0, Math.min(gridSize, Math.floor(z)));
    const x1 = Math.max(x0, Math.min(gridSize, Math.ceil(x + w)));
    const z1 = Math.max(z0, Math.min(gridSize, Math.ceil(z + d)));
    let min = Infinity;
    let max = -Infinity;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const y = corner(cx, cz);
        if (y < min) min = y;
        if (y > max) max = y;
      }
    }
    return { min, max };
  }

  return {
    scale,
    gridSize,
    cornerY,
    heightAt,
    footprintRange,
    padY: footprint => footprintRange(footprint).max,
  };
}
