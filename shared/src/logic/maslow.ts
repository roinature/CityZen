import { operatingCity } from './construction.js';
import type { CityState } from '../types/city.js';
import type { MaslowContribution } from '../types/building.js';
import { MaslowNeed, MASLOW_NEEDS_ORDERED, LifeStage } from '../types/person.js';
import { BUILDING_DEFS } from '../constants/buildings.js';
import {
  getUpgradeOutputMultiplier,
  getUpgradeQualityMultiplier,
} from '../constants/upgrades.js';
import { BuildingType, getPumpCapacityMultiplier, isRailStation, isRailTrack, isUtilityConduit, isZone } from '../types/building.js';
import {
  SERVICE_BASE_SATISFACTION, SERVICE_QUALITY_FACTOR,
  SMALL_TOWN_SATISFACTION, SMALL_TOWN_POPULATION, SMALL_TOWN_FADE_POPULATION,
  HOMELESS_SHELTER_PENALTY, INITIAL_CITY_SEED,
} from '../constants/simulation.js';
import {
  evaluateCityUtilities,
  isGeneratorBuilding,
  isSewageFacilityBuilding,
  isWaterFacilityBuilding,
  type UtilityGridReport,
} from './utilities.js';
import { evaluateRailNetwork } from './rail.js';
import { getServiceCenter, getServiceRadius } from './serviceCoverage.js';
import { BUS_DEPOT_STANDALONE_SHARE, evaluateBusNetwork } from './busLines.js';

// ── City Maslow Capacity ────────────────────────────────────

/** Per-need capacity summary from city infrastructure. */
export interface CityMaslowCapacity {
  totalValue: number;      // Sum of all building values for this need
  totalCapacity: number;   // Sum of all capacityServed for this need
  /** Every building serving this need: how good it is and how many people it reaches. */
  providers: MaslowProvider[];
}

export interface MaslowProvider {
  value: number;
  capacity: number;
  /** Neighbourhood services only reach homes within `radius` tiles of `center`; omitted = citywide. */
  center?: { x: number; z: number };
  radius?: number;
}

export type CityMaslowProfile = Record<MaslowNeed, CityMaslowCapacity>;

/** Sum maslowContributions across all buildings in the city, accounting for utility connectivity & power. */
export function calculateCityMaslowCapacity(state: CityState, utilityReport?: UtilityGridReport): CityMaslowProfile {
  state = operatingCity(state);
  const profile = {} as CityMaslowProfile;
  for (const need of MASLOW_NEEDS_ORDERED) {
    profile[need] = { totalValue: 0, totalCapacity: 0, providers: [] };
  }

  const utilities = utilityReport ?? evaluateCityUtilities(state);
  const railReport = evaluateRailNetwork(state);
  const busReport = evaluateBusNetwork(state);
  const { summary } = utilities;
  const totalConsumers = summary.poweredBuildings + summary.unpoweredBuildings;
  const lit = summary.electrifiedBuildings ?? summary.poweredBuildings;

  for (const building of state.buildings) {
    // Skip zones, rail tracks, and utility conduits — only active buildings contribute
    if (isZone(building.type) || isRailTrack(building.type) || isUtilityConduit(building.type)) continue;

    const def = BUILDING_DEFS[building.type];
    const contributions = def?.effects?.maslowContributions;
    if (!contributions) continue;

    let operationalFactor = 1;

    if (isGeneratorBuilding(building.type)) {
      // Generators must be wired to consumers once the city has developed buildings
      if (totalConsumers > 0 && lit === 0) {
        operationalFactor = 0;
      } else if (totalConsumers > 0) {
        const connectedShare = lit / totalConsumers;
        const overloadPenalty = summary.powerDemandMW > summary.powerGenerationMW && summary.powerGenerationMW > 0
          ? summary.powerGenerationMW / summary.powerDemandMW
          : 1;
        operationalFactor = connectedShare * Math.min(1, overloadPenalty);
      }
    } else if (isWaterFacilityBuilding(building.type)) {
      const pipeState = utilities.waterPipeState.get(building.id);
      if (pipeState === 'dry') {
        operationalFactor = 0;
      } else if (totalConsumers > 0) {
        const connectedShare = (summary.wateredBuildings + summary.unwateredBuildings) > 0
          ? summary.wateredBuildings / (summary.wateredBuildings + summary.unwateredBuildings)
          : 1;
        operationalFactor = connectedShare * (pipeState === 'low_pressure' ? 0.7 : 1);
      }
    } else if (isSewageFacilityBuilding(building.type)) {
      const sewerState = utilities.sewagePipeState.get(building.id);
      if (sewerState === 'disconnected') {
        operationalFactor = 0;
      } else if (totalConsumers > 0) {
        const connectedShare = (summary.drainedBuildings + summary.backedUpBuildings) > 0
          ? summary.drainedBuildings / (summary.drainedBuildings + summary.backedUpBuildings)
          : 1;
        operationalFactor = connectedShare * (sewerState === 'backed_up' ? 0.65 : 1);
      }
    } else {
      const st = utilities.buildings.get(building.id);
      if (st) operationalFactor = st.efficiency;
    }

    if (operationalFactor <= 0) continue;

    const pumpMult = (isWaterFacilityBuilding(building.type) || isSewageFacilityBuilding(building.type))
      ? getPumpCapacityMultiplier(building)
      : 1;
    const upgradeCapMult = getUpgradeOutputMultiplier(building);
    const upgradeQualityMult = getUpgradeQualityMultiplier(building);
    let railCapMult = 1;
    let railQualityMult = 1;
    if (isRailStation(building.type)) {
      const info = railReport.stations.get(building.id);
      if (info?.connected && (info.reachableStations > 0 || info.hasEdgeConnection)) {
        railCapMult = info.electrified ? 1.35 : 1.25;
        railQualityMult = info.electrified ? 1.2 : 1.12;
      }
    }

    // A bus depot does most of its good through its lines' stops (added below);
    // on its own it keeps only a small citywide share.
    const depotMult = building.type === BuildingType.TRANS_BUS_DEPOT ? BUS_DEPOT_STANDALONE_SHARE : 1;

    const radius = getServiceRadius(building);
    const reach = radius > 0 ? { center: getServiceCenter(building), radius } : {};

    for (const mc of contributions) {
      const effectiveCap = Math.round(mc.capacityServed * pumpMult * upgradeCapMult * railCapMult * operationalFactor * depotMult);
      if (effectiveCap <= 0) continue;
      const effectiveValue = mc.value * upgradeQualityMult * railQualityMult;
      profile[mc.need].totalValue += effectiveValue * operationalFactor;
      profile[mc.need].totalCapacity += effectiveCap;
      profile[mc.need].providers.push({ value: effectiveValue, capacity: effectiveCap, ...reach });
    }
  }

  // Stops on running bus lines serve the homes within walking distance.
  for (const stop of busReport.providers) {
    if (stop.capacity <= 0) continue;
    const need = profile[MaslowNeed.LOVE_BELONGING];
    need.totalValue += stop.value;
    need.totalCapacity += stop.capacity;
    need.providers.push({ value: stop.value, capacity: stop.capacity, center: stop.center, radius: stop.radius });
  }

  return profile;
}

// ── Neighbourhood (radius-limited) Targets ───────────────────

/** A residential zone and how many residents live in it. */
export interface ResidentCluster {
  zoneId: string;
  /** Tile coordinates of the zone cell (its top-left corner). */
  x: number;
  z: number;
  population: number;
}

export interface LocalMaslowTargets {
  /** Per residential zone: the targets its residents move toward. */
  byZone: Map<string, Record<MaslowNeed, number>>;
  /** For residents not (yet) housed in a zone — only citywide services reach them. */
  unhoused: Record<MaslowNeed, number>;
  /** Population-weighted average across the whole city. */
  cityAverage: Record<MaslowNeed, number>;
}

function providerReaches(p: MaslowProvider, x: number, z: number): boolean {
  if (!p.center || !p.radius) return true;
  const dx = x + 0.5 - p.center.x;
  const dz = z + 0.5 - p.center.z;
  return dx * dx + dz * dz <= p.radius * p.radius;
}

/**
 * Like calculateBaseMaslowTargets, but neighbourhood services (those with a
 * radius) only serve residents whose zone lies inside their radius.
 *
 * Per need, the best providers are served first. Each provider spreads its
 * capacity over the still-unserved residents it can reach, in proportion to
 * how many are left in each zone. Citywide providers reach every zone and the
 * unhoused. A zone's target is the average satisfaction of its residents.
 */
export function calculateLocalMaslowTargets(
  profile: CityMaslowProfile,
  clusters: ResidentCluster[],
  population: number,
): LocalMaslowTargets {
  const floor = getSmallTownSatisfaction(population);
  const housed = clusters.filter(c => c.population > 0);
  const housedTotal = housed.reduce((sum, c) => sum + c.population, 0);
  const unhousedPop = Math.max(0, population - housedTotal);

  const byZone = new Map<string, Record<MaslowNeed, number>>();
  for (const c of housed) byZone.set(c.zoneId, {} as Record<MaslowNeed, number>);
  const unhoused = {} as Record<MaslowNeed, number>;
  const cityAverage = {} as Record<MaslowNeed, number>;

  // Index n = housed zone n; index housed.length = the unhoused bucket.
  const bucketCount = housed.length + 1;
  const remaining = new Float64Array(bucketCount);
  const score = new Float64Array(bucketCount);

  for (const need of MASLOW_NEEDS_ORDERED) {
    for (let i = 0; i < housed.length; i++) remaining[i] = housed[i].population;
    remaining[housed.length] = unhousedPop;
    score.fill(0);

    const providers = [...profile[need].providers].sort((a, b) => b.value - a.value);
    for (const provider of providers) {
      const satisfaction = getServiceSatisfaction(provider.value);
      const citywide = !provider.center || !provider.radius;
      const reached: number[] = [];
      let reachable = 0;
      for (let i = 0; i < housed.length; i++) {
        if (remaining[i] <= 0) continue;
        if (!citywide && !providerReaches(provider, housed[i].x, housed[i].z)) continue;
        reached.push(i);
        reachable += remaining[i];
      }
      if (citywide && remaining[housed.length] > 0) {
        reached.push(housed.length);
        reachable += remaining[housed.length];
      }
      if (reachable <= 0) continue;

      const share = Math.min(1, provider.capacity / reachable);
      for (const i of reached) {
        const served = remaining[i] * share;
        score[i] += served * satisfaction;
        remaining[i] -= served;
      }
    }

    let total = 0;
    for (let i = 0; i < housed.length; i++) {
      const pop = housed[i].population;
      byZone.get(housed[i].zoneId)![need] = Math.max(floor, score[i] / pop);
      total += score[i];
    }
    const rawUnhoused = Math.max(floor, unhousedPop > 0 ? score[housed.length] / unhousedPop : 0);
    // Residents without housing lack shelter and household utilities, reducing basic needs.
    const lacksShelter = unhousedPop > 0 && (housedTotal > 0 || population > INITIAL_CITY_SEED)
      && (need === MaslowNeed.PHYSIOLOGICAL || need === MaslowNeed.SAFETY);
    unhoused[need] = lacksShelter ? rawUnhoused * HOMELESS_SHELTER_PENALTY : rawUnhoused;
    total += unhousedPop > 0 ? unhoused[need] * unhousedPop : 0;
    cityAverage[need] = population > 0
      ? Math.max(lacksShelter ? floor * HOMELESS_SHELTER_PENALTY : floor, total / Math.max(population, housedTotal))
      : floor;
  }

  return { byZone, unhoused, cityAverage };
}

// ── Life Stage Maslow Weights ───────────────────────────────

/**
 * Life stage weights modify how much each age group benefits from
 * city infrastructure per Maslow need.
 * > 1.0 = this group benefits more (and suffers more from lack)
 * < 1.0 = this group needs less of this
 */
export const LIFE_STAGE_MASLOW_WEIGHTS: Record<LifeStage, Record<MaslowNeed, number>> = {
  [LifeStage.CHILD]: {
    [MaslowNeed.PHYSIOLOGICAL]: 1.2,
    [MaslowNeed.SAFETY]: 1.5,
    [MaslowNeed.LOVE_BELONGING]: 1.3,
    [MaslowNeed.ESTEEM]: 0.5,
    [MaslowNeed.COGNITIVE]: 2.0,      // Children need schools most
    [MaslowNeed.AESTHETIC]: 0.7,
    [MaslowNeed.SELF_ACTUALIZATION]: 0.3,
  },
  [LifeStage.TEEN]: {
    [MaslowNeed.PHYSIOLOGICAL]: 1.0,
    [MaslowNeed.SAFETY]: 1.2,
    [MaslowNeed.LOVE_BELONGING]: 1.3,
    [MaslowNeed.ESTEEM]: 1.2,
    [MaslowNeed.COGNITIVE]: 1.5,      // Teens still need education
    [MaslowNeed.AESTHETIC]: 1.0,
    [MaslowNeed.SELF_ACTUALIZATION]: 0.5,
  },
  [LifeStage.YOUNG_ADULT]: {
    [MaslowNeed.PHYSIOLOGICAL]: 1.0,
    [MaslowNeed.SAFETY]: 1.0,
    [MaslowNeed.LOVE_BELONGING]: 1.2,
    [MaslowNeed.ESTEEM]: 1.3,
    [MaslowNeed.COGNITIVE]: 1.0,
    [MaslowNeed.AESTHETIC]: 1.1,
    [MaslowNeed.SELF_ACTUALIZATION]: 1.0,
  },
  [LifeStage.ADULT]: {
    [MaslowNeed.PHYSIOLOGICAL]: 1.0,
    [MaslowNeed.SAFETY]: 1.0,
    [MaslowNeed.LOVE_BELONGING]: 1.0,
    [MaslowNeed.ESTEEM]: 1.0,
    [MaslowNeed.COGNITIVE]: 1.0,
    [MaslowNeed.AESTHETIC]: 1.0,
    [MaslowNeed.SELF_ACTUALIZATION]: 1.0,
  },
  [LifeStage.ELDER]: {
    [MaslowNeed.PHYSIOLOGICAL]: 1.3,  // Elders need more health services
    [MaslowNeed.SAFETY]: 1.3,
    [MaslowNeed.LOVE_BELONGING]: 1.1,
    [MaslowNeed.ESTEEM]: 0.8,
    [MaslowNeed.COGNITIVE]: 0.7,
    [MaslowNeed.AESTHETIC]: 1.2,
    [MaslowNeed.SELF_ACTUALIZATION]: 1.2,
  },
};

// ── Target Satisfaction Calculation ─────────────────────────

/** Satisfaction (0–100) of someone served by a building of the given quality. */
export function getServiceSatisfaction(value: number): number {
  return Math.min(100, SERVICE_BASE_SATISFACTION + SERVICE_QUALITY_FACTOR * value);
}

/** What every need sits at in a town too small to expect real services (fades with size). */
export function getSmallTownSatisfaction(population: number): number {
  const fade = (SMALL_TOWN_FADE_POPULATION - population) / (SMALL_TOWN_FADE_POPULATION - SMALL_TOWN_POPULATION);
  return SMALL_TOWN_SATISFACTION * Math.max(0, Math.min(1, fade));
}

/**
 * Calculate the base target satisfaction (0–100) for each Maslow need,
 * given the city's infrastructure profile and population count.
 *
 * Per need, residents are served by the best buildings first, each up to its
 * capacity. Someone served gets that building's satisfaction (see
 * getServiceSatisfaction); someone left without service gets 0. The target is
 * the average across the population, so coverage and quality both matter and
 * it no longer takes a dozen buildings to satisfy a village.
 * Small towns never drop below getSmallTownSatisfaction.
 */
export function calculateBaseMaslowTargets(
  profile: CityMaslowProfile,
  population: number,
): Record<MaslowNeed, number> {
  const targets = {} as Record<MaslowNeed, number>;
  const floor = getSmallTownSatisfaction(population);

  for (const need of MASLOW_NEEDS_ORDERED) {
    if (population <= 0) {
      targets[need] = floor;
      continue;
    }

    const providers = [...profile[need].providers].sort((a, b) => b.value - a.value);
    let unserved = population;
    let total = 0;
    for (const provider of providers) {
      if (unserved <= 0) break;
      const served = Math.min(provider.capacity, unserved);
      total += served * getServiceSatisfaction(provider.value);
      unserved -= served;
    }

    targets[need] = Math.max(floor, total / population);
  }

  return targets;
}

/**
 * Adjust the base targets for a specific life stage.
 * Returns per-need target satisfaction for a person of this life stage.
 */
export function adjustTargetsForLifeStage(
  baseTargets: Record<MaslowNeed, number>,
  lifeStage: LifeStage,
): Record<MaslowNeed, number> {
  const weights = LIFE_STAGE_MASLOW_WEIGHTS[lifeStage];
  const adjusted = {} as Record<MaslowNeed, number>;

  for (const need of MASLOW_NEEDS_ORDERED) {
    adjusted[need] = Math.min(baseTargets[need] * weights[need], 100);
  }

  return adjusted;
}
