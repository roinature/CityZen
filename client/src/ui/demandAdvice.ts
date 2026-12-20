import {
  BuildingType, DEMAND_UNHAPPY_BELOW, HOUSING_BUFFER_RATIO, HOUSING_BUFFER_MIN, TAX_COMFORT_RATE,
  calculateDemandTargets, calculateGrowthBudget, calculateLaborStats,
  calculateTaxDemandEffect, evaluateCityUtilities, getEffectiveTaxRates,
  getZoneLevelHappinessRequirement,
  type CityState, type DemandState,
} from '@cityzen/shared';
import type { AdvisorAction } from './happinessAdvice.js';

export type DemandKind = keyof DemandState;
export const DEMAND_NAMES: Record<DemandKind, string> = {
  residential: 'Residential', commercial: 'Commercial', industrial: 'Industrial',
};
const ZONE_TYPES = {
  residential: BuildingType.ZONE_RESIDENTIAL,
  commercial: BuildingType.ZONE_COMMERCIAL,
  industrial: BuildingType.ZONE_INDUSTRIAL,
};
export interface DemandAdvice {
  title: string;
  detail: string;
  action?: AdvisorAction;
}
export const LOW_DEMAND = 0.25;
const percent = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`;

/** Explain the same capacity, labor and tax constraints used by zone growth. */
export function getDemandAdvice(city: CityState, kind: DemandKind): {
  status: string; advice: DemandAdvice[];
} {
  const current = city.resources.demand[kind];
  const targets = calculateDemandTargets(city);
  const target = targets[kind];
  const budget = calculateGrowthBudget(city)[kind];
  const labor = calculateLaborStats(city);
  const rate = getEffectiveTaxRates(city.resources)[kind];
  const advice: DemandAdvice[] = [];
  const name = DEMAND_NAMES[kind];
  const status = `${name} demand: ${percent(current)} (${current <= 0 ? 'no growth' : current <= LOW_DEMAND ? 'low' : 'positive'}). ` +
    `Current conditions point toward ${percent(target)}; the meter adjusts over simulation ticks.`;

  if (calculateTaxDemandEffect(rate) < 0) advice.push({
    title: `High ${kind} taxes reduce demand`,
    detail: `This sector pays ${rate}%. Rates above ${TAX_COMFORT_RATE + 1}% suppress demand. Review Finance and lower this sector’s rate toward ${TAX_COMFORT_RATE + 1}% if the budget permits. Tax cuts cannot fix excess capacity by themselves.`,
    action: { kind: 'finance' },
  });
  if (kind === 'residential') {
    if (budget <= 0) advice.push({
      title: 'The city already has enough housing',
      detail: `${labor.housingCapacity.toLocaleString()} housing spaces serve ${city.resources.population.toLocaleString()} residents, meeting the city’s housing buffer. Let existing homes fill before zoning more residential land. More jobs and better living conditions can attract residents.`,
    });
    else if (budget / (city.resources.population * (HOUSING_BUFFER_RATIO - 1) + HOUSING_BUFFER_MIN) <= LOW_DEMAND) advice.push({
      title: 'Housing supply is close to its target',
      detail: `The housing growth budget has room for about ${Math.ceil(budget).toLocaleString()} more residents. Let existing homes fill before adding large residential districts.`,
    });
    if (labor.employmentRate < 0.9) advice.push({
      title: 'Too few jobs to attract residents',
      detail: `About ${Math.round((1 - labor.employmentRate) * 100)}% of workers lack employment, including commuting options. Develop commercial or industrial zones where demand is positive to create local jobs, or connect a road or a train line with stations to a town with jobs to spare.`,
      action: { kind: 'build', building: targets.commercial >= targets.industrial
        ? BuildingType.ZONE_COMMERCIAL : BuildingType.ZONE_INDUSTRIAL },
    });
    if (city.resources.happiness < DEMAND_UNHAPPY_BELOW) advice.push({
      title: 'Low happiness discourages newcomers',
      detail: `Happiness is ${Math.floor(city.resources.happiness)}%; below ${DEMAND_UNHAPPY_BELOW}% it directly reduces residential demand. Review City Needs and improve services for existing residents.`,
      action: { kind: 'needs' },
    });
  } else {
    const commuters = Math.max(0, labor.commutersIn - labor.commutersOut) + labor.commutersAvailable;
    const jobs = kind === 'commercial' ? labor.commercialJobs : labor.industrialJobs;
    advice.push(budget <= 0 ? {
      title: `Enough ${kind} jobs for the current workforce`,
      detail: `${jobs.toLocaleString()} ${kind} jobs meet or exceed the current target of about ${Math.ceil(jobs + budget).toLocaleString()} for ${Math.round(labor.workers + commuters).toLocaleString()} workers${commuters > 0 ? ', commuters included' : ''}. Let residents move in and the workforce grow before adding more ${kind} zones. Prepare residential land if housing is needed; adding businesses now will not create more workers. Jobless residents of other towns also count once a road, or a train line with stations, connects you.`,
      action: { kind: 'build', building: BuildingType.ZONE_RESIDENTIAL },
    } : {
      title: `${name} still has room to grow`,
      detail: `${jobs.toLocaleString()} jobs are offered against a target of about ${Math.ceil(jobs + budget).toLocaleString()}. There is room for about ${Math.ceil(budget).toLocaleString()} additional jobs. ${target <= LOW_DEMAND ? 'Only a small share of the target is unfilled, so demand can remain low.' : 'If the meter is still low, let simulation ticks run as it catches up.'}`,
    });
  }
  if (advice.length === 0) advice.push({
    title: target > 0 ? 'Demand supports new development' : 'Wait for the city to rebalance',
    detail: target > 0
      ? `Zone ${kind} land gradually. Positive demand gives eligible lots a chance to develop each tick; growth is not immediate.`
      : 'Allow existing capacity to fill before expanding this sector. Review the other demand indicators to see what the city needs next.',
    ...(target > 0 ? { action: { kind: 'build' as const, building: ZONE_TYPES[kind] } } : {}),
  });

  // These are development requirements, distinct from causes of low demand.
  const zones = city.buildings.filter(b => b.type === ZONE_TYPES[kind] && (b.developmentLevel ?? 0) < 3);
  const blocked = zones.filter(b => city.resources.happiness < getZoneLevelHappinessRequirement((b.developmentLevel ?? 0) + 1));
  if (blocked.length) advice.push({
    title: 'Development check: happiness',
    detail: `${blocked.length} ${kind} lots need higher happiness for their next level. Review City Needs; positive demand alone does not unlock these upgrades.`,
    action: { kind: 'needs' },
  });
  if (zones.some(b => (b.developmentLevel ?? 0) >= 1)) {
    const utilities = evaluateCityUtilities(city);
    for (const [layer, field, label] of [
      ['power', 'powered', 'electricity'], ['water', 'watered', 'water'], ['sewage', 'drained', 'sewage'],
    ] as const) {
      const count = zones.filter(b => (b.developmentLevel ?? 0) >= (layer === 'sewage' ? 2 : 1) && !utilities.buildings.get(b.id)?.[field]).length;
      if (count) advice.push({
        title: `Development check: ${label}`,
        detail: `${count} ${kind} lots need ${label} service before their next upgrade. Open the ${layer} layer to check connections and capacity. This blocks upgrades but does not directly change the demand meter.`,
        action: { kind: 'layer', layer },
      });
    }
  }
  return { status, advice };
}
