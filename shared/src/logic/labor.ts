import { getFarmJobs } from '../constants/agriculture.js';
import { getOperatingFarmEntrance } from './agriculture.js';
import { operatingCity } from './construction.js';
import type { CityState } from '../types/city.js';
import { BuildingType, isZone, type ZoneType } from '../types/building.js';
import { BUILDING_DEFS, getBuildingZoneLevelDef } from '../constants/buildings.js';
import { getUpgradeOutputMultiplier } from '../constants/upgrades.js';
import {
  WORKFORCE_PARTICIPATION,
  WORKFORCE_SHARE_FALLBACK,
  COMMUTER_JOBS,
} from '../constants/economy.js';

export interface LaborStats {
  /** Jobs offered by developed zones and operating standalone facilities. */
  jobs: number;
  /** Jobs offered by developed commercial zones. */
  commercialJobs: number;
  /** Jobs offered by developed industrial zones. */
  industrialJobs: number;
  /** Jobs offered by operating agricultural parcels. */
  agricultureJobs: number;
  /** Public/civic jobs offered by standalone municipal facilities (not taxed as private commerce). */
  civicJobs: number;
  /** Residents who want a job. */
  workers: number;
  /** Filled jobs in the city, by residents and commuters (these are the ones businesses pay tax on). */
  employed: number;
  /** Residents who work in the city. */
  employedLocally: number;
  /** Residents of connected towns who work here. */
  commutersIn: number;
  /** Jobless residents of connected towns who would work here if there were more jobs. */
  commutersAvailable: number;
  /** Residents who work in a connected town. */
  commutersOut: number;
  /** Residents who work beyond the player's towns. */
  commutersElsewhere: number;
  /** Share of workers with any job, in the city or out of town (0-1). */
  employmentRate: number;
  housingCapacity: number;
}

/** Tourists in town who flew in from the player's other towns. */
export function countTourists(state: CityState): number {
  return (state.resources.commuting ?? []).reduce((sum, l) => sum + (l.touristsIn ?? 0), 0);
}

/** Residents who want a job. */
export function countWorkers({ resources }: CityState): number {
  const summary = resources.populationSummary;
  return summary
    ? (summary.youngAdults + summary.adults) * WORKFORCE_PARTICIPATION
    : resources.population * WORKFORCE_SHARE_FALLBACK;
}

/** Jobs, workers and housing of a city: the numbers demand and taxes are both built on. */
export function calculateLaborStats(state: CityState, includeConstruction = false): LaborStats {
  if (!includeConstruction) state = operatingCity(state);
  let commercialJobs = 0;
  let industrialJobs = 0;
  let agricultureJobs = 0;
  let civicJobs = 0;
  let housingCapacity = 0;
  const byId = state.buildings.some(b => b.farm) ? new Map(state.buildings.map(b => [b.id, b])) : undefined;

  for (const b of state.buildings) {
    const upgradeMult = getUpgradeOutputMultiplier(b);
    const standalonePop = BUILDING_DEFS[b.type]?.effects?.populationCapacity ?? 0;
    if (standalonePop > 0) housingCapacity += Math.round(standalonePop * upgradeMult);
    const standaloneJobs = BUILDING_DEFS[b.type]?.effects?.jobs ?? 0;
    if (standaloneJobs > 0) civicJobs += Math.round(standaloneJobs * upgradeMult);
    if (!isZone(b.type) || !b.developmentLevel || b.developmentLevel <= 0) continue;

    if (b.farm) {
      if (byId && getOperatingFarmEntrance(state, b, byId)) agricultureJobs += getFarmJobs(b.farm);
      continue;
    }
    const levelDef = getBuildingZoneLevelDef(b);
    housingCapacity += levelDef.populationCapacity;
    if (b.type === BuildingType.ZONE_COMMERCIAL) commercialJobs += levelDef.jobs;
    else if (b.type === BuildingType.ZONE_INDUSTRIAL) industrialJobs += levelDef.jobs;
  }

  const workers = countWorkers(state);

  const jobs = commercialJobs + industrialJobs + agricultureJobs + civicJobs;
  // Commuters were counted at the start of the tick; people and jobs may have gone since.
  const links = state.resources.commuting ?? [];
  const commutersIn = Math.min(jobs, links.reduce((sum, l) => sum + l.incoming, 0));
  const commutersAvailable = links.reduce((sum, l) => sum + (l.available ?? 0), 0);
  const commutersOut = Math.min(workers, links.reduce((sum, l) => sum + l.outgoing, 0));
  const employedLocally = Math.min(workers - commutersOut, jobs - commutersIn);
  const employed = employedLocally + commutersIn;
  const commutersElsewhere = Math.min(COMMUTER_JOBS, workers - commutersOut - employedLocally);
  const employmentRate = workers > 0
    ? Math.min(1, (employedLocally + commutersOut + commutersElsewhere) / workers) : 1;

  return {
    jobs, commercialJobs, industrialJobs, agricultureJobs, civicJobs, workers, employed, employedLocally,
    commutersIn, commutersAvailable, commutersOut, commutersElsewhere, employmentRate, housingCapacity,
  };
}
