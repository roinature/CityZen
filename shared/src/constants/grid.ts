export const DEFAULT_GRID_SIZE = 64;
export const CELL_SIZE = 1;

/**
 * Metres in one cell: the game's single scale. People, cars and sidewalks are
 * drawn at this scale (a 1.70 m adult is 0.142 cells tall), and everything
 * else measured in metres converts through it. See docs/realistic-scale-plan.md.
 */
export const CELL_METRES = 12;
/** World units per metre at street level. */
export const UNITS_PER_METRE = CELL_SIZE / CELL_METRES;
