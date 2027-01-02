import { INITIAL_CITY_MONEY, DEFAULT_TAX_RATE } from './economy.js';

export const TICK_INTERVAL_MS = 1000;

export const INITIAL_RESOURCES = {
  money: INITIAL_CITY_MONEY,
  realMoney: true as const,
  population: 0,
  happiness: 50,
  taxRate: DEFAULT_TAX_RATE,
  taxRates: {
    residential: DEFAULT_TAX_RATE,
    commercial: DEFAULT_TAX_RATE,
    industrial: DEFAULT_TAX_RATE,
  },
  claimedMilestones: [] as string[],
  demand: { residential: 0.5, commercial: 0, industrial: 0.3 },
};

export const MIN_TAX_RATE = 1;
export const MAX_TAX_RATE = 25;
export const TAX_RATE_STEP = 1;

export const AUTO_SAVE_INTERVAL_MS = 30000;
/** Ticks between counts of a town's zones for its label: about 10 seconds. */
export const ZONE_SUMMARY_TICKS = 10;

// Game clock
export const GAME_MS_PER_TICK = 3_600_000; // 1 tick = 1 game hour
export const TICKS_PER_GAME_DAY = 24;
export const DAYS_PER_GAME_YEAR = 365;
export const DEFAULT_GAME_SPEED = 1;
export const MAX_GAME_SPEED = 3;

// Builders: how many buildings a town can work on at once
export const BUILDER_SHARE = 0.05;             // Share of a town's workers who are builders
export const BUILDERS_PER_CREW = 5;            // One crew works on one building
export const MIN_BUILDING_CREWS = 2;           // So that an empty town can get started
export const MAX_BUILDING_CREWS = 24;          // As many sites as the game draws workers for (two each, 48 in a town)

// Demand & zone growth
export const DEMAND_GROWTH_RATE = 0.25;        // Per-tick lerp of each demand meter toward its target
export const ZONE_GROWTH_MIN_CHANCE = 0.08;    // Base per-tick growth chance whenever demand > 0
export const ZONE_GROWTH_CHANCE = 0.4;         // Max per-tick growth chance at full demand (1.0)
/** Game hours a built-up lot stands, once its scaffolding is down, before it can grow another level. */
export const ZONE_UPGRADE_WAIT_TICKS = 72;
/** Game hours a fully grown lot stands before Auto maintain moves it up to the next density. */
export const ZONE_DENSIFY_WAIT_TICKS = 240;
export const MIN_DEMAND_TO_GROW = 0;           // Any strictly positive demand (> 0) can actualize
/**
 * Job targets per worker. Zones develop while demand > 0, up to 100% of these
 * targets: 0.45 + 0.60 = 1.05 jobs per worker. That keeps a job for everyone,
 * so residential demand never stalls on unemployment, without leaving a dead
 * zone where the demand bar looks positive while nothing builds.
 */
export const COMMERCIAL_JOBS_PER_WORKER = 0.45;
export const INDUSTRIAL_JOBS_PER_WORKER = 0.60;
/** Jobs in shops, hotels and restaurants that each tourist in town keeps busy. */
export const COMMERCIAL_JOBS_PER_TOURIST = 0.4;
/** Homes get built ahead of demand up to this multiple of the population, plus a few spare. */
export const HOUSING_BUFFER_RATIO = 1.25;
export const HOUSING_BUFFER_MIN = 20;
export const MIN_JOBS_WANTED = 5;              // So the first shop and factory open in a brand-new town
/** City happiness needed before a zone develops to level 1 / 2 / 3 (index = level). */
export const ZONE_LEVEL_MIN_HAPPINESS: readonly number[] = [0, 0, 40, 60];
export const DEMAND_UNHAPPY_BELOW = 35;        // Below this happiness, residential demand is dragged down

// Population lifecycle
export const BIRTH_RATE_PER_YEAR = 0.05;       // 5% of fertile (young_adult + adult) population per year
export const ELDER_MORTALITY_BASE_AGE = 60;     // Mortality starts at this age
export const ELDER_MORTALITY_RATE_PER_YEAR = 0.01; // 1% increase per year over base age
export const MAX_PERSON_AGE = 100;              // Guaranteed death at this age
export const LOW_PHYSIO_DEATH_MULTIPLIER = 3.0; // Death rate multiplier when physiological need is critically low
export const INITIAL_CITY_SEED = 10;            // People seeded from world pool when a city is claimed

// Maslow satisfaction
export const MASLOW_LERP_RATE = 0.1;           // Per-tick lerp speed toward target (0-1). 0.1 ≈ converges in ~20 ticks
/**
 * How well a fully-covered need is met: SERVICE_BASE_SATISFACTION plus
 * SERVICE_QUALITY_FACTOR per point of building quality (`value`), capped at 100.
 * A wind turbine (10) gives 70, a nuclear plant (25) gives 100.
 */
export const SERVICE_BASE_SATISFACTION = 50;
export const SERVICE_QUALITY_FACTOR = 2;
/**
 * A hamlet looks after itself: up to SMALL_TOWN_POPULATION residents every need
 * sits at SMALL_TOWN_SATISFACTION without any buildings. The free ride fades out
 * by SMALL_TOWN_FADE_POPULATION, after which only real services count.
 */
export const SMALL_TOWN_SATISFACTION = 45;
export const SMALL_TOWN_POPULATION = 60;
export const SMALL_TOWN_FADE_POPULATION = 240;

// Migration
export const MIGRATION_HAPPINESS_THRESHOLD = 35; // Person considers leaving when happiness drops below this
export const MIGRATION_HAPPINESS_DELTA = 10;     // Target city must be this much better to attract migrants
export const MIGRATION_MAX_RATE = 0.05;          // Max 5% of city population can leave per game day

// Immigration from the unassigned world pool into vacant housing
export const IMMIGRATION_RATE = 0.08;              // Share of vacant housing filled per tick (before attractiveness)
export const IMMIGRATION_MAX_PER_TICK = 10;        // Minimum per-tick arrival cap for small towns
export const IMMIGRATION_CAP_SHARE = 0.12;         // Larger housing booms can fill up to this share of vacancies per tick
export const IMMIGRATION_MIN_ATTRACTIVENESS = 0.3; // Even a miserable city fills at 30% of the normal rate
export const IMMIGRATION_MIN_JOB_FACTOR = 0.4;     // Jobless cities still draw reduced newcomers for vacant homes; full employment is 1.0x

// Housing displacement & homelessness
export const HOUSING_DISPLACEMENT_RATE = 0.15;     // Share of unhoused residents who leave per tick when homes are demolished/missing
export const HOMELESS_SHELTER_PENALTY = 0.45;      // Physiological & safety satisfaction multiplier for unhoused residents

// Emigration: residents of a miserable city drift back to the countryside
export const EMIGRATION_HAPPINESS_THRESHOLD = 25; // City happiness below this drives people away
export const EMIGRATION_MAX_RATE = 0.04;          // Share of residents leaving per game day at 0 happiness

// The unclaimed countryside population grows by itself, so cities never run out of newcomers
export const WORLD_POOL_RESERVE = 200;            // The pool refills up to this many people...
export const WORLD_POOL_RESERVE_PER_CITY = 40;    // ...plus this many for each city in the world
export const WORLD_POOL_GROWTH_PER_CITY = 6;      // People added per tick for each city, while below the reserve

/** Real combat seconds; independent of town growth and game speed. */
export const BUILDING_COLLAPSE_SECONDS = 1.6;
/** Gives road responders time to drive to a newly ignited structure. */
export const BUILDING_BURN_SECONDS = 45;
/** Bounded grace for firefighters to walk in and work; never freezes a fire indefinitely. */
export const BUILDING_FIRE_RESPONSE_SECONDS = 24;
