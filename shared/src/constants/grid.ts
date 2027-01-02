export const DEFAULT_GRID_SIZE = 64;
export const CELL_SIZE = 1;

/**
 * Supported square town grid sizes (cells per side).
 * At 12 m/cell: 32 = 384 m, 48 = 576 m, 64 = 768 m (classic 1 region tile),
 * 96 = 1.15 km, 128 = 1.54 km (2x2 tiles), 192 = 2.30 km (3x3 tiles), 256 = 3.07 km (4x4 tiles).
 */
export const TOWN_GRID_SIZES = [32, 48, 64, 96, 128, 192, 256] as const;
export type TownGridSize = (typeof TOWN_GRID_SIZES)[number];
export const MIN_TOWN_GRID_SIZE: TownGridSize = TOWN_GRID_SIZES[0];
export const MAX_TOWN_GRID_SIZE: TownGridSize = TOWN_GRID_SIZES[TOWN_GRID_SIZES.length - 1];

/**
 * Normalize an arbitrary grid size value to a valid square town size.
 * Absent or invalid values fall back to DEFAULT_GRID_SIZE (64) for backward compatibility.
 */
export function normalizeTownGridSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_GRID_SIZE;
  const n = Math.round(value);
  if (n < MIN_TOWN_GRID_SIZE) return MIN_TOWN_GRID_SIZE;
  if (n > MAX_TOWN_GRID_SIZE) return MAX_TOWN_GRID_SIZE;
  return n;
}

/** Snap a desired cell count to the nearest supported TOWN_GRID_SIZES preset. */
export function nearestTownGridSize(cells: number): TownGridSize {
  if (!Number.isFinite(cells)) return DEFAULT_GRID_SIZE;
  let best: TownGridSize = DEFAULT_GRID_SIZE;
  let bestDist = Infinity;
  for (const s of TOWN_GRID_SIZES) {
    const d = Math.abs(s - cells);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

/** Resolve a town's grid size, preferring live grid length and falling back to 64 for legacy saves. */
export function cityGridSize(city?: { gridSize?: number; grid?: { length: number } } | null): number {
  if (!city) return DEFAULT_GRID_SIZE;
  if (city.grid && city.grid.length > 0) return city.grid.length;
  if (typeof city.gridSize === 'number' && Number.isFinite(city.gridSize) && city.gridSize > 0) {
    return Math.round(city.gridSize);
  }
  return DEFAULT_GRID_SIZE;
}

/**
 * Metres in one cell: the game's single scale. People, cars and sidewalks are
 * drawn at this scale (a 1.70 m adult is 0.142 cells tall), and everything
 * else measured in metres converts through it. See docs/realistic-scale-plan.md.
 */
export const CELL_METRES = 12;
/** World units per metre at street level. */
export const UNITS_PER_METRE = CELL_SIZE / CELL_METRES;
