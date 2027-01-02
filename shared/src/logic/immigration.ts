import {
  IMMIGRATION_RATE,
  IMMIGRATION_MAX_PER_TICK,
  IMMIGRATION_CAP_SHARE,
  IMMIGRATION_MIN_ATTRACTIVENESS,
  IMMIGRATION_MIN_JOB_FACTOR,
  EMIGRATION_HAPPINESS_THRESHOLD,
  EMIGRATION_MAX_RATE,
  HOUSING_DISPLACEMENT_RATE,
} from '../constants/simulation.js';

/**
 * How many people move from the unassigned world pool into a city this tick.
 *
 * Vacant habitable housing pulls people in; happier cities with available jobs
 * fill up faster. The per-tick cap scales with vacant housing so large apartment
 * blocks fill at a realistic pace rather than trickling in 10 at a time.
 */
export function calculateImmigrationCount(
  freeHousing: number,
  averageHappiness: number,
  poolSize: number,
  employmentRate = 1,
): number {
  if (freeHousing <= 0 || poolSize <= 0) return 0;
  // Nobody moves to a city its own residents are fleeing (see calculateEmigrationCount)
  if (averageHappiness < EMIGRATION_HAPPINESS_THRESHOLD) return 0;

  const happiness = Math.max(0, Math.min(100, averageHappiness)) / 100;
  const attractiveness =
    IMMIGRATION_MIN_ATTRACTIVENESS + (1 - IMMIGRATION_MIN_ATTRACTIVENESS) * happiness;
  const employment = Math.max(0, Math.min(1, employmentRate));
  const jobFactor =
    IMMIGRATION_MIN_JOB_FACTOR + (1 - IMMIGRATION_MIN_JOB_FACTOR) * employment;
  const wanted = Math.ceil(freeHousing * IMMIGRATION_RATE * attractiveness * jobFactor);
  const perTickCap = Math.max(IMMIGRATION_MAX_PER_TICK, Math.ceil(freeHousing * IMMIGRATION_CAP_SHARE));

  return Math.min(wanted, perTickCap, freeHousing, poolSize);
}

/**
 * How many unhoused residents leave a city this tick when population exceeds
 * available housing capacity (e.g. after houses or apartments are demolished).
 * `graceFloor` preserves founding pioneers before the first homes are built.
 */
export function calculateHousingDisplacementCount(
  population: number,
  housingCapacity: number,
  graceFloor = 0,
): number {
  const allowed = Math.max(housingCapacity, graceFloor);
  const excess = population - allowed;
  if (excess <= 0) return 0;

  return Math.min(excess, Math.max(1, Math.ceil(excess * HOUSING_DISPLACEMENT_RATE)));
}

/**
 * How many residents give up on a city this game day and return to the world pool.
 *
 * Nobody leaves while happiness is at or above EMIGRATION_HAPPINESS_THRESHOLD.
 * Below it the outflow scales with how bad things are, up to EMIGRATION_MAX_RATE
 * of the population per day.
 */
export function calculateEmigrationCount(population: number, averageHappiness: number): number {
  if (population <= 0 || averageHappiness >= EMIGRATION_HAPPINESS_THRESHOLD) return 0;

  const misery = (EMIGRATION_HAPPINESS_THRESHOLD - Math.max(0, averageHappiness)) / EMIGRATION_HAPPINESS_THRESHOLD;
  return Math.min(population, Math.ceil(population * EMIGRATION_MAX_RATE * misery));
}
