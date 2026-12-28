import { CELL_SIZE, DEFAULT_GRID_SIZE } from '../constants/grid.js';
import type { Grid } from '../types/grid.js';
import type { Footprint, HeightField } from './height.js';
import { TILE_CORNERS } from './height.js';

/**
 * Subdivisions per city grid cell for the continuous terrain sculpting lattice.
 * With 2 subdivisions across 64 cells, the lattice has 129x129 vertices (0.5-cell spacing),
 * allowing smooth, organic circular hills, basins, and valleys that are not snapped to tiles.
 */
export const SCULPT_SUBDIVISIONS = 2;

/** Maximum height offset (world units) a player can raise terrain above natural ground. */
export const SCULPT_MAX_DELTA = 14;

/** Minimum height offset (world units) a player can deepen terrain below natural ground. */
export const SCULPT_MIN_DELTA = -6;

/** Quantization factor for compact sparse storage (100 = 0.01 world-unit precision). */
export const SCULPT_QUANT_SCALE = 100;

/** Elevation below which terrain is considered submerged for tree placement/survival. */
export const TERRAIN_WATER_LEVEL = -0.35;

/** Maximum editor trees allowed per city to keep saves and rendering fast. */
export const MAX_EDITOR_TREES = 12000;

/** Maximum cleared native tree zones stored per city. */
export const MAX_CLEARED_TREE_ZONES = 1024;

export type TerrainSculptMode = 'raise' | 'lower' | 'smooth';
export type TerrainEditorMode = TerrainSculptMode | 'plant' | 'clear';

export interface EditorTree {
  id: string;
  /** Continuous world X coordinate (0..DEFAULT_GRID_SIZE). */
  x: number;
  /** Continuous world Z coordinate (0..DEFAULT_GRID_SIZE). */
  z: number;
  pine: boolean;
  scale: number;
  angle: number;
  color: number;
  roll?: number;
  shade?: number;
}

export interface ClearedTreeZone {
  /** Continuous world X center. */
  x: number;
  /** Continuous world Z center. */
  z: number;
  /** Radius in world units (cells). */
  radius: number;
}

export interface TerrainEdits {
  /** Lattice subdivisions per tile cell (default SCULPT_SUBDIVISIONS = 2). */
  subdivisions?: number;
  /**
   * Sparse quantized height deltas: interleaved [vertexIndex, quantizedDelta, ...],
   * where delta = quantizedDelta / SCULPT_QUANT_SCALE.
   */
  deltas?: number[];
  /** Custom trees planted by the terrain editor. */
  trees?: EditorTree[];
  /** Circular regions where native procedural trees have been cleared. */
  clearedTreeZones?: ClearedTreeZone[];
  /** Sorted sparse cell indices (z * gridSize + x) of land cells flooded by connected sculpting. */
  floodedCells?: number[];
  /** Sorted sparse cell indices (z * gridSize + x) of natural water cells raised to dry land. */
  reclaimedCells?: number[];
}

export const EDITOR_LEAF_COLORS = [0x689351, 0x4f824b, 0x86a95b, 0x728f53] as const;
export const EDITOR_PINE_COLORS = [0x3c714e, 0x538459, 0x5d8c5a] as const;

export function sculptSideCount(gridSize = DEFAULT_GRID_SIZE, subdivisions = SCULPT_SUBDIVISIONS): number {
  return gridSize * subdivisions + 1;
}

/** True if the edits contain any non-empty height deltas. */
export function hasSculptDeltas(edits?: TerrainEdits | null): boolean {
  return Boolean(edits?.deltas && edits.deltas.length >= 2);
}

/** True if the edits contain any terrain deltas, planted trees, or cleared tree zones. */
export function hasAnyTerrainEdits(edits?: TerrainEdits | null): boolean {
  if (!edits) return false;
  return hasSculptDeltas(edits)
    || Boolean(edits.trees && edits.trees.length > 0)
    || Boolean(edits.clearedTreeZones && edits.clearedTreeZones.length > 0);
}

/** Decode sparse TerrainEdits height deltas into a dense Float32Array lattice. */
export function createSculptGrid(
  edits?: TerrainEdits | null,
  gridSize = DEFAULT_GRID_SIZE,
  subdivisions = edits?.subdivisions ?? SCULPT_SUBDIVISIONS,
): Float32Array {
  const side = sculptSideCount(gridSize, subdivisions);
  const grid = new Float32Array(side * side);
  const deltas = edits?.deltas;
  if (!deltas || deltas.length < 2) return grid;

  const srcSub = edits?.subdivisions ?? SCULPT_SUBDIVISIONS;
  if (srcSub === subdivisions) {
    for (let i = 0; i + 1 < deltas.length; i += 2) {
      const idx = deltas[i];
      if (idx >= 0 && idx < grid.length) {
        grid[idx] = Math.max(SCULPT_MIN_DELTA, Math.min(SCULPT_MAX_DELTA, deltas[i + 1] / SCULPT_QUANT_SCALE));
      }
    }
    return grid;
  }

  // Resample if stored with a different subdivision count.
  const srcGrid = createSculptGrid(edits, gridSize, srcSub);
  for (let iz = 0; iz < side; iz++) {
    const z = iz / subdivisions;
    for (let ix = 0; ix < side; ix++) {
      const x = ix / subdivisions;
      grid[iz * side + ix] = sampleSculptGrid(srcGrid, x, z, gridSize, srcSub);
    }
  }
  return grid;
}

/** Encode a dense sculpt lattice into compact sparse [vertexIndex, quantizedDelta, ...] pairs. */
export function encodeSculptDeltas(grid: Float32Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < grid.length; i++) {
    const q = Math.round(grid[i] * SCULPT_QUANT_SCALE);
    if (q !== 0) {
      out.push(i, q);
    }
  }
  return out;
}

/** Bilinearly sample a sculpt delta lattice at any continuous world coordinate (x, z). */
export function sampleSculptGrid(
  grid: Float32Array,
  x: number,
  z: number,
  gridSize = DEFAULT_GRID_SIZE,
  subdivisions = SCULPT_SUBDIVISIONS,
): number {
  if (x <= 0 || z <= 0 || x >= gridSize || z >= gridSize) {
    // Clamp to edge sample (which is 0 when borders are locked).
    const cx = Math.max(0, Math.min(gridSize, x));
    const cz = Math.max(0, Math.min(gridSize, z));
    const side = sculptSideCount(gridSize, subdivisions);
    const gx = Math.min(side - 1, Math.max(0, Math.round(cx * subdivisions)));
    const gz = Math.min(side - 1, Math.max(0, Math.round(cz * subdivisions)));
    return grid[gz * side + gx];
  }
  const side = sculptSideCount(gridSize, subdivisions);
  const gx = x * subdivisions;
  const gz = z * subdivisions;
  const x0 = Math.min(side - 2, Math.floor(gx));
  const z0 = Math.min(side - 2, Math.floor(gz));
  const fx = gx - x0;
  const fz = gz - z0;
  const row0 = z0 * side;
  const row1 = row0 + side;
  const v00 = grid[row0 + x0];
  const v10 = grid[row0 + x0 + 1];
  const v01 = grid[row1 + x0];
  const v11 = grid[row1 + x0 + 1];
  const top = v00 + (v10 - v00) * fx;
  const bot = v01 + (v11 - v01) * fx;
  return top + (bot - top) * fz;
}

export interface CircleBrushOptions {
  /** Continuous world X center of the circular brush. */
  x: number;
  /** Continuous world Z center of the circular brush. */
  z: number;
  /** Radius of the circular brush in world units (cells). */
  radius: number;
  mode: TerrainSculptMode;
  /** Vertical speed in world units per second (raise/lower) or smoothing rate (smooth). */
  strength: number;
  /** Frame step in seconds (default 1). */
  dt?: number;
  /** Underlying natural height field (used by smooth mode to flatten total elevation). */
  baseField?: HeightField | null;
  gridSize?: number;
  subdivisions?: number;
  /** Keep outermost plot boundary vertices at delta 0 so neighboring region tiles meet seamlessly. */
  lockBorder?: boolean;
}

/**
 * Apply a continuous circular brush stroke to the sculpt delta lattice in-place.
 * Uses a smooth cosine dome falloff so hills and basins have natural, organic slopes.
 * Returns true if at least one vertex changed.
 */
export function applyCircleBrush(grid: Float32Array, opts: CircleBrushOptions): boolean {
  const gridSize = opts.gridSize ?? DEFAULT_GRID_SIZE;
  const subdivisions = opts.subdivisions ?? SCULPT_SUBDIVISIONS;
  const side = sculptSideCount(gridSize, subdivisions);
  const radius = Math.max(0.25, opts.radius);
  const dt = opts.dt ?? 1;
  const lockBorder = opts.lockBorder ?? true;

  const minIx = Math.max(lockBorder ? 1 : 0, Math.floor((opts.x - radius) * subdivisions));
  const maxIx = Math.min(lockBorder ? side - 2 : side - 1, Math.ceil((opts.x + radius) * subdivisions));
  const minIz = Math.max(lockBorder ? 1 : 0, Math.floor((opts.z - radius) * subdivisions));
  const maxIz = Math.min(lockBorder ? side - 2 : side - 1, Math.ceil((opts.z + radius) * subdivisions));
  if (minIx > maxIx || minIz > maxIz) return false;

  let changed = false;

  if (opts.mode === 'smooth') {
    // Snapshot the affected region (+1 ring) so smoothing is order-independent.
    const w = maxIx - minIx + 3;
    const h = maxIz - minIz + 3;
    const snap = new Float32Array(w * h);
    for (let dz = 0; dz < h; dz++) {
      const iz = Math.max(0, Math.min(side - 1, minIz - 1 + dz));
      const wz = iz / subdivisions;
      for (let dx = 0; dx < w; dx++) {
        const ix = Math.max(0, Math.min(side - 1, minIx - 1 + dx));
        const wx = ix / subdivisions;
        const baseY = opts.baseField ? opts.baseField.heightAt(wx, wz) : 0;
        snap[dz * w + dx] = baseY + grid[iz * side + ix];
      }
    }
    const rate = Math.min(1, Math.max(0, opts.strength * dt));
    for (let iz = minIz; iz <= maxIz; iz++) {
      const wz = iz / subdivisions;
      const sz = iz - (minIz - 1);
      for (let ix = minIx; ix <= maxIx; ix++) {
        const wx = ix / subdivisions;
        const dist = Math.hypot(wx - opts.x, wz - opts.z);
        if (dist >= radius) continue;
        const t = 1 - dist / radius;
        const falloff = 0.5 * (1 - Math.cos(Math.PI * t));
        const sx = ix - (minIx - 1);
        const avg = (
          snap[(sz - 1) * w + (sx - 1)] + snap[(sz - 1) * w + sx] + snap[(sz - 1) * w + (sx + 1)]
          + snap[sz * w + (sx - 1)] + snap[sz * w + sx] * 2 + snap[sz * w + (sx + 1)]
          + snap[(sz + 1) * w + (sx - 1)] + snap[(sz + 1) * w + sx] + snap[(sz + 1) * w + (sx + 1)]
        ) / 10;
        const baseY = opts.baseField ? opts.baseField.heightAt(wx, wz) : 0;
        const idx = iz * side + ix;
        const curTotal = baseY + grid[idx];
        const nextTotal = curTotal + (avg - curTotal) * falloff * rate;
        const nextDelta = Math.max(SCULPT_MIN_DELTA, Math.min(SCULPT_MAX_DELTA, nextTotal - baseY));
        if (Math.abs(nextDelta - grid[idx]) > 1e-6) {
          grid[idx] = nextDelta;
          changed = true;
        }
      }
    }
    return changed;
  }

  const sign = opts.mode === 'raise' ? 1 : -1;
  const amount = sign * opts.strength * dt;
  for (let iz = minIz; iz <= maxIz; iz++) {
    const wz = iz / subdivisions;
    for (let ix = minIx; ix <= maxIx; ix++) {
      const wx = ix / subdivisions;
      const dist = Math.hypot(wx - opts.x, wz - opts.z);
      if (dist >= radius) continue;
      const t = 1 - dist / radius;
      // Smooth cosine bell: 1 at center, 0 with zero derivative at radius edge.
      const falloff = 0.5 * (1 - Math.cos(Math.PI * t));
      const idx = iz * side + ix;
      const next = Math.max(SCULPT_MIN_DELTA, Math.min(SCULPT_MAX_DELTA, grid[idx] + amount * falloff));
      if (Math.abs(next - grid[idx]) > 1e-6) {
        grid[idx] = next;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Wrap a base HeightField with a dense sculpt Float32Array lattice.
 * Preserves full sub-tile smoothness via bilinear interpolation in heightAt(x, z).
 */
export function wrapHeightFieldWithSculptGrid(
  base: HeightField | null,
  grid: Float32Array,
  gridSize = DEFAULT_GRID_SIZE,
  subdivisions = SCULPT_SUBDIVISIONS,
): HeightField {
  const side = sculptSideCount(gridSize, subdivisions);
  const cornerY = new Float32Array(TILE_CORNERS * TILE_CORNERS);

  let minY = base?.range?.min ?? Infinity;
  let maxY = base?.range?.max ?? -Infinity;

  for (let iz = 0; iz < side; iz++) {
    const z = iz / subdivisions;
    for (let ix = 0; ix < side; ix++) {
      const x = ix / subdivisions;
      const y = (base ? base.heightAt(x, z) : 0) + grid[iz * side + ix];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (ix % subdivisions === 0 && iz % subdivisions === 0) {
        const cx = ix / subdivisions;
        const cz = iz / subdivisions;
        if (cx < TILE_CORNERS && cz < TILE_CORNERS) {
          cornerY[cz * TILE_CORNERS + cx] = y;
        }
      }
    }
  }
  if (!Number.isFinite(minY)) minY = 0;
  if (!Number.isFinite(maxY)) maxY = 0;

  const heightAt = (x: number, z: number): number => {
    const baseY = base ? base.heightAt(x, z) : 0;
    if (x < 0 || z < 0 || x > gridSize || z > gridSize) return baseY;
    return baseY + sampleSculptGrid(grid, x, z, gridSize, subdivisions);
  };

  const footprintRange = ({ x, z, w, d }: Footprint): { min: number; max: number } => {
    const ix0 = Math.max(0, Math.min(side - 1, Math.floor(x * subdivisions)));
    const iz0 = Math.max(0, Math.min(side - 1, Math.floor(z * subdivisions)));
    const ix1 = Math.max(ix0, Math.min(side - 1, Math.ceil((x + w) * subdivisions)));
    const iz1 = Math.max(iz0, Math.min(side - 1, Math.ceil((z + d) * subdivisions)));
    let min = Infinity;
    let max = -Infinity;
    for (let iz = iz0; iz <= iz1; iz++) {
      const wz = iz / subdivisions;
      for (let ix = ix0; ix <= ix1; ix++) {
        const wx = ix / subdivisions;
        const y = (base ? base.heightAt(wx, wz) : 0) + grid[iz * side + ix];
        if (y < min) min = y;
        if (y > max) max = y;
      }
    }
    return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 };
  };

  return {
    scale: base && base.scale > 0 ? base.scale : 1,
    cornerY,
    range: { min: minY, max: maxY },
    heightAt,
    footprintRange,
    padY: (footprint) => footprintRange(footprint).max,
  };
}

/**
 * Wrap a base HeightField with persisted TerrainEdits.
 * Returns `base` unchanged when there are no sculpt deltas (zero overhead).
 */
export function applyTerrainSculpt(
  base: HeightField | null,
  edits?: TerrainEdits | null,
  gridSize = DEFAULT_GRID_SIZE,
): HeightField | null {
  if (!edits || !hasSculptDeltas(edits)) return base;
  const sub = edits.subdivisions ?? SCULPT_SUBDIVISIONS;
  const grid = createSculptGrid(edits, gridSize, sub);
  return wrapHeightFieldWithSculptGrid(base, grid, gridSize, sub);
}

/**
 * True when a continuous (x, z) point cannot hold a tree:
 * out of bounds, on water, on a road/rail/building footprint, or submerged below water level.
 */
export function isTreeBlockedAt(
  grid: Grid,
  x: number,
  z: number,
  heightAt?: (x: number, z: number) => number,
): boolean {
  const n = grid.length;
  if (x < 0.35 || z < 0.35 || x > n - 0.35 || z > n - 0.35) return true;
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  const cell = grid[cx]?.[cz];
  if (!cell) return true;
  if (cell.terrain === 'water') return true;
  if (cell.buildingId !== null) return true;
  if (heightAt && heightAt(x, z) < TERRAIN_WATER_LEVEL) return true;
  return false;
}

/** True if a native procedural tree at (x, z) falls inside any cleared tree circle. */
export function isNativeTreeCleared(
  zones: readonly ClearedTreeZone[] | undefined,
  x: number,
  z: number,
): boolean {
  if (!zones || zones.length === 0) return false;
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i];
    const dx = x - zone.x;
    const dz = z - zone.z;
    if (dx * dx + dz * dz <= zone.radius * zone.radius) return true;
  }
  return false;
}

export interface PlantTreesOptions {
  x: number;
  z: number;
  radius: number;
  /** Target number of new trees to attempt planting in this stroke. */
  count?: number;
  /** Minimum distance between tree trunks in world units (default 0.55). */
  minSpacing?: number;
  grid: Grid;
  heightAt?: (x: number, z: number) => number;
  /** Existing native procedural trees to respect spacing against. */
  existingNativeTrees?: readonly { x: number; z: number }[];
  random?: () => number;
  idPrefix?: string;
}

/**
 * Scatter natural trees inside a continuous circular brush, respecting minimum spacing
 * and skipping water, roads, rail, buildings, and submerged terrain.
 */
export function plantTreesInCircle(
  edits: TerrainEdits | undefined,
  opts: PlantTreesOptions,
): { edits: TerrainEdits; added: number } {
  const rand = opts.random ?? Math.random;
  const radius = Math.max(0.4, opts.radius);
  const minSpacing = opts.minSpacing ?? 0.55;
  const minSpacingSq = minSpacing * minSpacing;
  const existing = edits?.trees ? [...edits.trees] : [];
  const targetCount = opts.count ?? Math.max(2, Math.round(Math.PI * radius * radius * 0.18));
  const maxAttempts = targetCount * 6;
  const prefix = opts.idPrefix ?? 'et';

  // Spatial filter for nearby existing trees so checks stay fast.
  const searchRadiusSq = (radius + minSpacing) * (radius + minSpacing);
  const nearby: { x: number; z: number }[] = [];
  for (const t of existing) {
    const dx = t.x - opts.x;
    const dz = t.z - opts.z;
    if (dx * dx + dz * dz <= searchRadiusSq) nearby.push(t);
  }
  if (opts.existingNativeTrees) {
    for (const t of opts.existingNativeTrees) {
      const dx = t.x - opts.x;
      const dz = t.z - opts.z;
      if (dx * dx + dz * dz <= searchRadiusSq) nearby.push(t);
    }
  }

  let added = 0;
  for (let attempt = 0; attempt < maxAttempts && added < targetCount; attempt++) {
    if (existing.length >= MAX_EDITOR_TREES) break;
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * radius;
    const tx = opts.x + Math.cos(angle) * dist;
    const tz = opts.z + Math.sin(angle) * dist;
    if (isTreeBlockedAt(opts.grid, tx, tz, opts.heightAt)) continue;

    let tooClose = false;
    for (let i = 0; i < nearby.length; i++) {
      const dx = nearby[i].x - tx;
      const dz = nearby[i].z - tz;
      if (dx * dx + dz * dz < minSpacingSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const pine = rand() < 0.37;
    const palette = pine ? EDITOR_PINE_COLORS : EDITOR_LEAF_COLORS;
    const tree: EditorTree = {
      id: `${prefix}-${existing.length}-${Math.floor(rand() * 1e6)}`,
      x: Math.round(tx * 1000) / 1000,
      z: Math.round(tz * 1000) / 1000,
      pine,
      angle: Math.round(rand() * Math.PI * 2 * 1000) / 1000,
      scale: Math.round((0.34 + rand() * 0.3) * CELL_SIZE * 1000) / 1000,
      color: palette[Math.floor(rand() * palette.length)],
      roll: Math.round(rand() * 1000) / 1000,
      shade: Math.round(rand() * 1000) / 1000,
    };
    existing.push(tree);
    nearby.push(tree);
    added++;
  }

  const nextEdits: TerrainEdits = {
    ...(edits ?? {}),
    trees: existing,
  };
  return { edits: nextEdits, added };
}

/**
 * Remove editor-planted trees and mark native procedural trees cleared inside a continuous circle.
 */
export function clearTreesInCircle(
  edits: TerrainEdits | undefined,
  opts: { x: number; z: number; radius: number },
): { edits: TerrainEdits; removedEditorTrees: number } {
  const radius = Math.max(0.25, opts.radius);
  const rSq = radius * radius;
  const prevTrees = edits?.trees ?? [];
  const keptTrees = prevTrees.filter(t => {
    const dx = t.x - opts.x;
    const dz = t.z - opts.z;
    return dx * dx + dz * dz > rSq;
  });
  const removedEditorTrees = prevTrees.length - keptTrees.length;

  const newZone: ClearedTreeZone = {
    x: Math.round(opts.x * 100) / 100,
    z: Math.round(opts.z * 100) / 100,
    radius: Math.round(radius * 100) / 100,
  };
  const prevZones = edits?.clearedTreeZones ?? [];
  // Skip adding if already completely covered by an existing zone; drop smaller zones enclosed by the new one.
  const alreadyCovered = prevZones.some(z => Math.hypot(z.x - newZone.x, z.z - newZone.z) + newZone.radius <= z.radius + 0.05);
  let nextZones = prevZones;
  if (!alreadyCovered) {
    nextZones = prevZones.filter(z => Math.hypot(z.x - newZone.x, z.z - newZone.z) + z.radius > newZone.radius + 0.05);
    nextZones.push(newZone);
    if (nextZones.length > MAX_CLEARED_TREE_ZONES) {
      nextZones = nextZones.slice(nextZones.length - MAX_CLEARED_TREE_ZONES);
    }
  }

  return {
    edits: {
      ...(edits ?? {}),
      trees: keptTrees,
      clearedTreeZones: nextZones,
    },
    removedEditorTrees,
  };
}

/** Validate and normalize untrusted TerrainEdits (e.g. from network or storage). */
export function sanitizeTerrainEdits(input: unknown, gridSize = DEFAULT_GRID_SIZE): TerrainEdits | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Record<string, unknown>;
  const sub = typeof raw.subdivisions === 'number' && Number.isInteger(raw.subdivisions) && raw.subdivisions >= 1 && raw.subdivisions <= 4
    ? raw.subdivisions
    : SCULPT_SUBDIVISIONS;
  const maxVerts = sculptSideCount(gridSize, sub) ** 2;

  let deltas: number[] | undefined;
  if (Array.isArray(raw.deltas) && raw.deltas.length >= 2) {
    const clean: number[] = [];
    const maxQ = Math.round(SCULPT_MAX_DELTA * SCULPT_QUANT_SCALE);
    const minQ = Math.round(SCULPT_MIN_DELTA * SCULPT_QUANT_SCALE);
    for (let i = 0; i + 1 < raw.deltas.length; i += 2) {
      const idx = raw.deltas[i];
      const q = raw.deltas[i + 1];
      if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < maxVerts && typeof q === 'number' && Number.isFinite(q)) {
        const clamped = Math.max(minQ, Math.min(maxQ, Math.round(q)));
        if (clamped !== 0) clean.push(idx, clamped);
      }
    }
    if (clean.length >= 2) deltas = clean;
  }

  let trees: EditorTree[] | undefined;
  if (Array.isArray(raw.trees) && raw.trees.length > 0) {
    const clean: EditorTree[] = [];
    for (const item of raw.trees) {
      if (clean.length >= MAX_EDITOR_TREES) break;
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      if (typeof t.x !== 'number' || typeof t.z !== 'number' || !Number.isFinite(t.x) || !Number.isFinite(t.z)) continue;
      if (t.x < 0 || t.x > gridSize || t.z < 0 || t.z > gridSize) continue;
      clean.push({
        id: typeof t.id === 'string' && t.id ? t.id.slice(0, 48) : `et-${clean.length}`,
        x: Math.round(t.x * 1000) / 1000,
        z: Math.round(t.z * 1000) / 1000,
        pine: Boolean(t.pine),
        scale: typeof t.scale === 'number' && Number.isFinite(t.scale) ? Math.max(0.15, Math.min(1.5, t.scale)) : 0.48,
        angle: typeof t.angle === 'number' && Number.isFinite(t.angle) ? t.angle : 0,
        color: typeof t.color === 'number' && Number.isInteger(t.color) ? t.color : EDITOR_LEAF_COLORS[0],
        roll: typeof t.roll === 'number' && Number.isFinite(t.roll) ? Math.max(0, Math.min(1, t.roll)) : undefined,
        shade: typeof t.shade === 'number' && Number.isFinite(t.shade) ? Math.max(0, Math.min(1, t.shade)) : undefined,
      });
    }
    if (clean.length > 0) trees = clean;
  }

  let clearedTreeZones: ClearedTreeZone[] | undefined;
  if (Array.isArray(raw.clearedTreeZones) && raw.clearedTreeZones.length > 0) {
    const clean: ClearedTreeZone[] = [];
    for (const item of raw.clearedTreeZones) {
      if (clean.length >= MAX_CLEARED_TREE_ZONES) break;
      if (!item || typeof item !== 'object') continue;
      const z = item as Record<string, unknown>;
      if (typeof z.x !== 'number' || typeof z.z !== 'number' || typeof z.radius !== 'number') continue;
      if (!Number.isFinite(z.x) || !Number.isFinite(z.z) || !Number.isFinite(z.radius) || z.radius <= 0) continue;
      clean.push({
        x: Math.round(z.x * 100) / 100,
        z: Math.round(z.z * 100) / 100,
        radius: Math.round(Math.min(gridSize, z.radius) * 100) / 100,
      });
    }
    if (clean.length > 0) clearedTreeZones = clean;
  }

  const sanitizeCellIndexList = (val: unknown): number[] | undefined => {
    if (!Array.isArray(val) || val.length === 0) return undefined;
    const maxCells = gridSize * gridSize;
    const seen = new Set<number>();
    for (const item of val) {
      if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < maxCells) {
        seen.add(item);
      }
    }
    if (seen.size === 0) return undefined;
    return [...seen].sort((a, b) => a - b);
  };

  const floodedCells = deltas ? sanitizeCellIndexList(raw.floodedCells) : undefined;
  const reclaimedCells = deltas ? sanitizeCellIndexList(raw.reclaimedCells) : undefined;

  if (!deltas && !trees && !clearedTreeZones) return undefined;
  return {
    subdivisions: deltas ? sub : undefined,
    deltas,
    trees,
    clearedTreeZones,
    ...(floodedCells ? { floodedCells } : {}),
    ...(reclaimedCells ? { reclaimedCells } : {}),
  };
}
