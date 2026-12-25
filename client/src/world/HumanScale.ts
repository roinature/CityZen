/**
 * Baseline adult height in city world units, shared by sidewalk NPCs and Explore.
 * At CELL_METRES (12 m a cell) this is a 1.70 m adult. Kept as the literal that
 * baked models (ambulance, crew props) and asset checks were authored against.
 */
export const HUMAN_HEIGHT = 0.142;

/** The explorer sits near the tall end of the sidewalk crowd’s 0.9–1.12 height range. */
export const EXPLORE_HUMAN_HEIGHT = HUMAN_HEIGHT * 1.1;
