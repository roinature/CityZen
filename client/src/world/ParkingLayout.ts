/**
 * Stall layout of a one-cell parking lot, shared by the painted bay lines
 * and the real cars parked in them. All values in cells, relative to the lot's corner.
 */

/** Centres of the three bays across each row: far enough apart for a car door to swing open beside the next car. */
export const PARKING_STALL_XS = [0.2, 0.5, 0.8] as const;
/** Centres of the two rows, back to back with room for the longest pickup in each. */
export const PARKING_ROWS = [0.25, 0.75] as const;
export const PARKING_STALL_HALF_WIDTH = 0.15;
export const PARKING_STALL_HALF_DEPTH = 0.2;
