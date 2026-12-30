import { EMIGRATION_HAPPINESS_THRESHOLD, getZoneLevelHappinessRequirement, type CityState } from '@cityzen/shared';
import { LOW_HAPPINESS, getBlockedZoneLevel, getHappinessAdvice, needsHappinessAdvice } from './happinessAdvice.js';
import { getDemandAdvice, type DemandKind } from './demandAdvice.js';

/** Keep the same simulation-backed advice; only the thread it runs on changes. */
export function advisorReport(city: CityState, zone?: DemandKind) {
  const low = needsHappinessAdvice(city);
  const report = zone ? getDemandAdvice(city, zone) : undefined;
  const advice = report?.advice ?? getHappinessAdvice(city);
  const blockedLevel = getBlockedZoneLevel(city);
  const happiness = Math.floor(city.resources.happiness);
  const migration = happiness < EMIGRATION_HAPPINESS_THRESHOLD
    ? ` Residents can start leaving below ${EMIGRATION_HAPPINESS_THRESHOLD}%.` : '';
  const status = report?.status ?? (city.resources.population === 0
    ? 'Advice will appear when residents move in.'
    : low ? `Happiness is at ${happiness}%, below the ${LOW_HAPPINESS}% alert threshold.${migration}`
      : blockedLevel !== undefined
        ? `Happiness is at ${happiness}%. Zones need ${getZoneLevelHappinessRequirement(blockedLevel)}% happiness to develop to level ${blockedLevel}.`
        : advice.length > 0 ? `Happiness is at ${happiness}%. Ways to improve citizen satisfaction:`
          : `Happiness is at ${happiness}%. Citizens are satisfied and no urgent improvements are needed.`);
  return { cityId: city.id, zone, advice, status, paused: advice.length > 0 && city.clock?.speed === 0 };
}
export type AdvisorReport = ReturnType<typeof advisorReport>;
