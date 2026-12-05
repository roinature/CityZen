/**
 * Stall layout of a one-cell parking lot, shared by the painted bay lines
 * and the real cars parked in them. All values in cells, relative to the lot's corner.
 */

/** Centres of the three bays across each row. */
export const PARKING_STALL_XS = [0.31, 0.5, 0.69] as const;
/** Centres of the two facing rows. */
export const PARKING_ROWS = [0.29, 0.71] as const;
export const PARKING_STALL_HALF_WIDTH = 0.095;
export const PARKING_STALL_HALF_DEPTH = 0.17;
