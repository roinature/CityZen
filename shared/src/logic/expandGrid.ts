import { DEFAULT_GRID_SIZE, MAX_TOWN_GRID_SIZE, cityGridSize } from '../constants/grid.js';
import type { CityState } from '../types/city.js';
import { createEmptyGrid } from './placement.js';
import { SCULPT_SUBDIVISIONS, sculptSideCount } from '../terrain/sculpt.js';
import { getSite, hasSiteRegion, terrainCell } from '../terrain/sites.js';
import { HOME_TILE } from '../terrain/regions.js';

export interface ExpandGridResult {
  changed: boolean;
  oldSize: number;
  newSize: number;
  offset: number;
}

const SITE_SIZE = DEFAULT_GRID_SIZE;

function mirrorHome(v: number): number {
  const period = 2 * (SITE_SIZE - 1);
  let m = ((v % period) + period) % period;
  if (m >= SITE_SIZE) m = period - m;
  return m;
}

/**
 * Enlarge an existing town's square grid outward to `targetSize`, keeping all
 * existing cells, buildings, freeform roads, road parcels, terrain edits,
 * bus lines, street names, and emergencies centered.
 * Shrinking is not supported (returns changed: false).
 */
export function expandCityGrid(city: CityState, targetSize: number): ExpandGridResult {
  const oldSize = cityGridSize(city);
  const newSize = Math.round(targetSize);
  if (!Number.isFinite(newSize) || newSize <= oldSize || newSize > MAX_TOWN_GRID_SIZE) {
    return { changed: false, oldSize, newSize: oldSize, offset: 0 };
  }

  const offset = Math.floor((newSize - oldSize) / 2);
  const newGrid = createEmptyGrid(newSize);

  // Copy existing cells into centered interior.
  for (let x = 0; x < oldSize; x++) {
    const srcCol = city.grid[x];
    if (!srcCol) continue;
    const dstCol = newGrid[x + offset];
    for (let z = 0; z < oldSize; z++) {
      if (srcCol[z]) dstCol[z + offset] = srcCol[z];
    }
  }

  // Fill newly exposed outer ring with site terrain if this town sits on an Earth site.
  const site = getSite(city.siteId);
  if (site) {
    const { tx, tz } = city.tile ?? HOME_TILE;
    const regionLoaded = hasSiteRegion(site.id);
    for (let x = 0; x < newSize; x++) {
      for (let z = 0; z < newSize; z++) {
        const insideOld = x >= offset && x < offset + oldSize && z >= offset && z < offset + oldSize;
        if (insideOld) continue;
        const rx = x + tx * SITE_SIZE;
        const rz = z + tz * SITE_SIZE;
        const inHome = rx >= 0 && rx < SITE_SIZE && rz >= 0 && rz < SITE_SIZE;
        const { water, steep } = (inHome || regionLoaded)
          ? terrainCell(site.id, rx, rz)
          : terrainCell(site.id, mirrorHome(rx), mirrorHome(rz));
        if (water) newGrid[x][z].terrain = 'water';
        else if (steep) newGrid[x][z].terrain = 'steep';
      }
    }
  }

  const shiftPt = (p: { x: number; z: number }) => ({ x: p.x + offset, z: p.z + offset });

  // Shift all buildings, freeform segments, and road parcels.
  for (const b of city.buildings) {
    b.position = shiftPt(b.position);
    if (b.freeformSegments) {
      b.freeformSegments = b.freeformSegments.map((seg) => ({
        ...seg,
        a: shiftPt(seg.a),
        b: shiftPt(seg.b),
      }));
    }
    if (b.parcel) {
      b.parcel = {
        ...b.parcel,
        boundary: b.parcel.boundary.map(shiftPt),
        front: b.parcel.front.map(shiftPt),
        back: b.parcel.back.map(shiftPt),
        centre: shiftPt(b.parcel.centre),
        access: shiftPt(b.parcel.access),
      };
    }
  }

  // Shift terrain edits (sculpt deltas, trees, cleared zones, flooded/reclaimed cell indices).
  if (city.terrainEdits) {
    const edits = city.terrainEdits;
    const sub = edits.subdivisions ?? SCULPT_SUBDIVISIONS;
    if (edits.deltas && edits.deltas.length >= 2) {
      const oldSide = sculptSideCount(oldSize, sub);
      const newSide = sculptSideCount(newSize, sub);
      const shiftV = offset * sub;
      const nextDeltas: number[] = [];
      for (let i = 0; i + 1 < edits.deltas.length; i += 2) {
        const idx = edits.deltas[i];
        const q = edits.deltas[i + 1];
        const ix = idx % oldSide;
        const iz = Math.floor(idx / oldSide);
        const nx = ix + shiftV;
        const nz = iz + shiftV;
        if (nx >= 0 && nx < newSide && nz >= 0 && nz < newSide) {
          nextDeltas.push(nz * newSide + nx, q);
        }
      }
      edits.deltas = nextDeltas;
    }
    if (edits.trees) {
      edits.trees = edits.trees.map((t) => ({ ...t, x: t.x + offset, z: t.z + offset }));
    }
    if (edits.clearedTreeZones) {
      edits.clearedTreeZones = edits.clearedTreeZones.map((z) => ({ ...z, x: z.x + offset, z: z.z + offset }));
    }
    const remapCells = (cells?: number[]) => {
      if (!cells) return undefined;
      return cells
        .map((idx) => {
          const cx = idx % oldSize;
          const cz = Math.floor(idx / oldSize);
          return (cz + offset) * newSize + (cx + offset);
        })
        .sort((a, b) => a - b);
    };
    if (edits.floodedCells) edits.floodedCells = remapCells(edits.floodedCells);
    if (edits.reclaimedCells) edits.reclaimedCells = remapCells(edits.reclaimedCells);
  }

  // Shift bus lines.
  if (city.busLines) {
    city.busLines = city.busLines.map((line) => ({
      ...line,
      stops: line.stops.map(shiftPt),
    }));
  }

  // Shift custom street naming cell keys ("x,z").
  if (city.streetNaming?.names) {
    const shifted: Record<string, string> = {};
    for (const [k, v] of Object.entries(city.streetNaming.names)) {
      const parts = k.split(',');
      if (parts.length === 2) {
        const cx = Number(parts[0]);
        const cz = Number(parts[1]);
        if (Number.isFinite(cx) && Number.isFinite(cz)) {
          shifted[`${cx + offset},${cz + offset}`] = v;
          continue;
        }
      }
      shifted[k] = v;
    }
    city.streetNaming.names = shifted;
  }

  // Shift emergencies.
  if (city.emergencies) {
    city.emergencies = city.emergencies.map((e) => ({
      ...e,
      position: shiftPt(e.position),
    }));
  }

  city.grid = newGrid;
  city.gridSize = newSize;
  city.updatedAt = Date.now();
  return { changed: true, oldSize, newSize, offset };
}
