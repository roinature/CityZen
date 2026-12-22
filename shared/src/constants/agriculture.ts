/** Per-tile price, jobs, food per tick, MW and water m³/h. */
export const FARM_USES = {
  crops: {
    label: 'Crop Fields', icon: '🌾', product: 'crops', color: '#b69243',
    minSide: 3, minArea: 12, cost: 450, jobs: 0.18, food: 4,
    power: 0.00003, water: 0.006, sewageShare: 0.05,
  },
  greenhouse: {
    label: 'Greenhouses', icon: '🌱', product: 'produce', color: '#73a99a',
    minSide: 3, minArea: 12, cost: 1400, jobs: 0.55, food: 10,
    power: 0.00055, water: 0.020, sewageShare: 0.15,
  },
  cattle: {
    label: 'Cattle Barn & Pasture', icon: '🐄', product: 'milk', color: '#8a9b4e',
    minSide: 4, minArea: 24, cost: 950, jobs: 0.25, food: 5,
    power: 0.00015, water: 0.018, sewageShare: 0.40,
  },
  chicken: {
    label: 'Chicken Houses', icon: '🐔', product: 'eggs', color: '#c39668',
    minSide: 3, minArea: 9, cost: 800, jobs: 0.35, food: 7,
    power: 0.00025, water: 0.010, sewageShare: 0.25,
  },
} as const;

export type FarmUse = keyof typeof FARM_USES;

export interface FarmParcel {
  use: FarmUse;
  w: number;
  d: number;
}

export function isFarmUse(use: unknown): use is FarmUse {
  return typeof use === 'string' && Object.hasOwn(FARM_USES, use);
}

export function getFarmCost({ use, w, d }: FarmParcel): number {
  return FARM_USES[use].cost * w * d;
}

export function getFarmJobs({ use, w, d }: FarmParcel): number {
  return Math.max(1, Math.round(FARM_USES[use].jobs * w * d));
}
