import { BuildingType } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { CultureConfig } from '../types/culture.js';
import type {
  CityHistoryProgress,
  HistoricalFact,
  HistoricalMission,
  HistoricalScenario,
  HistoricalStoryEvent,
  MissionObjective,
  StoryEventChoice,
} from '../types/history.js';
import { isUnderConstruction } from './construction.js';

export interface ObjectiveEvaluation {
  objective: MissionObjective;
  current: number;
  target: number;
  met: boolean;
  progressText: string;
}

export type MissionStatus = 'locked' | 'active' | 'completed';

export interface MissionEvaluation {
  mission: HistoricalMission;
  status: MissionStatus;
  objectives: ObjectiveEvaluation[];
  completedCount: number;
  totalCount: number;
}

export interface HistoryStepResult {
  progress: CityHistoryProgress;
  changed: boolean;
  newlyCompletedMissions: HistoricalMission[];
  newlyUnlockedFacts: HistoricalFact[];
  newlyTriggeredEvents: HistoricalStoryEvent[];
  moneyDelta: number;
}

const ZONE_BUILDING_TYPES: Record<'residential' | 'commercial' | 'industrial' | 'agriculture', BuildingType> = {
  residential: BuildingType.ZONE_RESIDENTIAL,
  commercial: BuildingType.ZONE_COMMERCIAL,
  industrial: BuildingType.ZONE_INDUSTRIAL,
  agriculture: BuildingType.ZONE_AGRICULTURE,
};

/** Returns whether a culture defines any historical facts, missions, scenarios, or story events. */
export function hasCultureHistory(culture?: CultureConfig | null): boolean {
  if (!culture) return false;
  return Boolean(
    culture.facts?.length ||
    culture.missions?.length ||
    culture.scenarios?.length ||
    culture.storyEvents?.length,
  );
}

/** Initializes a fresh CityHistoryProgress for a culture and optional scenario. */
export function createInitialHistoryProgress(
  culture?: CultureConfig | null,
  scenarioId?: string,
): CityHistoryProgress {
  const unlocked = new Set<string>();
  for (const fact of culture?.facts ?? []) {
    if (fact.unlockOnStart) unlocked.add(fact.id);
  }
  return {
    ...(scenarioId ? { scenarioId } : {}),
    completedMissionIds: [],
    unlockedFactIds: [...unlocked],
    triggeredEventIds: [],
    eventChoices: {},
  };
}

/** Normalizes optional/partial persisted progress into a safe CityHistoryProgress copy. */
export function normalizeHistoryProgress(
  progress?: Partial<CityHistoryProgress> | null,
  culture?: CultureConfig | null,
): CityHistoryProgress {
  const base = createInitialHistoryProgress(culture, progress?.scenarioId);
  if (!progress) return base;
  const unlocked = new Set<string>([...base.unlockedFactIds, ...(progress.unlockedFactIds ?? [])]);
  return {
    ...(progress.scenarioId ? { scenarioId: progress.scenarioId } : {}),
    completedMissionIds: [...new Set(progress.completedMissionIds ?? [])],
    unlockedFactIds: [...unlocked],
    triggeredEventIds: [...new Set(progress.triggeredEventIds ?? [])],
    eventChoices: { ...(progress.eventChoices ?? {}) },
  };
}

/** Returns the active scenario object if the city is running one. */
export function getActiveScenario(
  culture?: CultureConfig | null,
  scenarioId?: string,
): HistoricalScenario | undefined {
  if (!culture?.scenarios?.length || !scenarioId) return undefined;
  return culture.scenarios.find(s => s.id === scenarioId);
}

/** Returns the missions applicable to the current culture and optional scenario. */
export function getApplicableMissions(
  culture?: CultureConfig | null,
  scenarioId?: string,
): HistoricalMission[] {
  const all = culture?.missions ?? [];
  if (!all.length) return [];
  const scenario = getActiveScenario(culture, scenarioId);
  if (scenario) {
    const byId = new Map(all.map(m => [m.id, m]));
    const ordered: HistoricalMission[] = [];
    for (const id of scenario.missionIds) {
      const m = byId.get(id);
      if (m) ordered.push(m);
    }
    return ordered;
  }
  // Free play / sandbox: include all non-scenario-exclusive missions.
  return all.filter(m => !m.scenarioId);
}

/** Returns the story events applicable to the current culture and optional scenario. */
export function getApplicableStoryEvents(
  culture?: CultureConfig | null,
  scenarioId?: string,
): HistoricalStoryEvent[] {
  const all = culture?.storyEvents ?? [];
  if (!all.length) return [];
  const scenario = getActiveScenario(culture, scenarioId);
  if (scenario?.eventIds?.length) {
    const allowed = new Set(scenario.eventIds);
    return all.filter(e => allowed.has(e.id));
  }
  return all.filter(e => !e.scenarioId || e.scenarioId === scenarioId);
}

/** Returns all historical facts correlated with a given BuildingType in the culture. */
export function getFactsForBuilding(
  culture: CultureConfig | null | undefined,
  buildingType: BuildingType,
): HistoricalFact[] {
  if (!culture?.facts?.length) return [];
  return culture.facts.filter(f => f.relatedBuildings?.includes(buildingType));
}

/** Returns all historical facts correlated with a given mission. */
export function getFactsForMission(
  culture: CultureConfig | null | undefined,
  mission: HistoricalMission,
): HistoricalFact[] {
  if (!culture?.facts?.length) return [];
  const linked = new Set<string>([
    ...(mission.factIds ?? []),
    ...(mission.reward?.unlockFactIds ?? []),
  ]);
  return culture.facts.filter(
    f => linked.has(f.id) || f.relatedMissionIds?.includes(mission.id),
  );
}

/** Evaluates a single mission objective against the current CityState. */
export function evaluateObjective(
  city: CityState,
  objective: MissionObjective,
  progress?: Partial<CityHistoryProgress> | null,
): ObjectiveEvaluation {
  switch (objective.kind) {
    case 'build': {
      const target = Math.max(1, objective.count ?? 1);
      const now = city.clock?.gameTimeMs ?? 0;
      const current = city.buildings.filter(
        b => b.type === objective.buildingType && (!objective.operational || !isUnderConstruction(b, now)),
      ).length;
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${Math.min(current, target)} / ${target}`,
      };
    }
    case 'zone_count': {
      const target = Math.max(1, objective.count);
      const zoneType = ZONE_BUILDING_TYPES[objective.zone];
      const current = city.buildings.filter(b => b.type === zoneType).length;
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${Math.min(current, target)} / ${target}`,
      };
    }
    case 'population': {
      const target = Math.max(1, objective.target);
      const current = Math.floor(city.resources.populationSummary?.total ?? city.resources.population ?? 0);
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${current.toLocaleString()} / ${target.toLocaleString()}`,
      };
    }
    case 'happiness': {
      const target = Math.max(0, Math.min(100, objective.target));
      const raw = city.resources.populationSummary?.averageHappiness ?? city.resources.happiness ?? 0;
      const current = Math.round(raw);
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${current}% / ${target}%`,
      };
    }
    case 'treasury': {
      const target = objective.target;
      const current = Math.floor(city.resources.money ?? 0);
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${current.toLocaleString()} / ${target.toLocaleString()}`,
      };
    }
    case 'utility_coverage': {
      const target = Math.max(1, Math.min(100, objective.targetPct));
      const minBuildings = Math.max(1, objective.minBuildings ?? 1);
      const u = city.resources.utilities;
      let serviced = 0;
      let unserviced = 0;
      if (u) {
        if (objective.utility === 'water') {
          serviced = u.wateredBuildings;
          unserviced = u.unwateredBuildings;
        } else if (objective.utility === 'sewage') {
          serviced = u.drainedBuildings;
          unserviced = u.backedUpBuildings;
        } else {
          serviced = u.poweredBuildings;
          unserviced = u.unpoweredBuildings + u.brownoutBuildings;
        }
      }
      const total = serviced + unserviced;
      const pct = total >= minBuildings ? Math.round((serviced / total) * 100) : 0;
      return {
        objective,
        current: pct,
        target,
        met: total >= minBuildings && pct >= target,
        progressText: total < minBuildings ? `${total}/${minBuildings} buildings` : `${pct}% / ${target}%`,
      };
    }
    case 'reach_year': {
      const target = Math.max(1, objective.gameYear);
      const current = Math.max(1, Math.floor(city.clock?.gameYear ?? 1));
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `Year ${current} / ${target}`,
      };
    }
    case 'train_units': {
      const target = Math.max(1, objective.count);
      const units = city.warfare?.units ?? [];
      const current = objective.unitType
        ? units.filter(u => u.faction === 'player' && u.type === objective.unitType).length
        : units.filter(u => u.faction === 'player' && u.role !== 'harvester').length;
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${Math.min(current, target)} / ${target}`,
      };
    }
    case 'research_tech': {
      const met = Boolean(city.warfare?.researchedTechs.includes(objective.techId));
      return {
        objective,
        current: met ? 1 : 0,
        target: 1,
        met,
        progressText: met ? 'Researched' : 'Not forged yet',
      };
    }
    case 'defeat_enemies': {
      const target = Math.max(1, objective.count);
      const current = city.warfare?.stats.enemiesDefeated ?? 0;
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${Math.min(current, target)} / ${target}`,
      };
    }
    case 'story_choice': {
      const chosen = (progress ?? city.historyProgress)?.eventChoices?.[objective.eventId];
      const met = chosen !== undefined && (!objective.choiceIds?.length || objective.choiceIds.includes(chosen));
      return {
        objective,
        current: met ? 1 : 0,
        target: 1,
        met,
        progressText: met ? 'Decided' : 'Awaiting your decision',
      };
    }
    case 'destroy_camp': {
      const target = Math.max(1, objective.count ?? 1);
      const current = city.warfare?.stats.campsDestroyed ?? 0;
      return {
        objective,
        current,
        target,
        met: current >= target,
        progressText: `${Math.min(current, target)} / ${target}`,
      };
    }
  }
}

/** Evaluates a mission's status and objective progress. */
export function evaluateMission(
  city: CityState,
  mission: HistoricalMission,
  progress: CityHistoryProgress,
  applicableMissionIds?: ReadonlySet<string>,
): MissionEvaluation {
  const completedSet = new Set(progress.completedMissionIds);
  const objectives = mission.objectives.map(obj => evaluateObjective(city, obj, progress));
  const completedCount = objectives.filter(o => o.met).length;

  if (completedSet.has(mission.id)) {
    return {
      mission,
      status: 'completed',
      objectives,
      completedCount: objectives.length,
      totalCount: objectives.length,
    };
  }

  const applicableIds = applicableMissionIds ?? new Set([mission.id, ...(mission.prerequisiteMissionIds ?? [])]);
  const unlocked = areMissionPrerequisitesMet(mission, completedSet, applicableIds);
  return {
    mission,
    status: unlocked ? 'active' : 'locked',
    objectives,
    completedCount,
    totalCount: objectives.length,
  };
}

/**
 * Returns whether a mission's prerequisites are satisfied.
 *
 * Prerequisites that are not part of the applicable mission set (for example a
 * mission deliberately left out of the active scenario's `missionIds`) can never
 * be completed in this playthrough, so they are skipped instead of locking the
 * dependent mission forever. Prerequisites inside the applicable set still gate.
 */
function areMissionPrerequisitesMet(
  mission: HistoricalMission,
  completedSet: ReadonlySet<string>,
  applicableIds: ReadonlySet<string>,
): boolean {
  return (mission.prerequisiteMissionIds ?? []).every(
    id => !applicableIds.has(id) || completedSet.has(id),
  );
}

/** Evaluates all applicable missions for a city and culture. */
export function evaluateAllMissions(
  city: CityState,
  culture: CultureConfig | null | undefined,
  progress: CityHistoryProgress,
): MissionEvaluation[] {
  const missions = getApplicableMissions(culture, progress.scenarioId);
  const applicableIds = new Set(missions.map(m => m.id));
  return missions.map(m => evaluateMission(city, m, progress, applicableIds));
}

function isStoryEventTriggered(
  city: CityState,
  event: HistoricalStoryEvent,
  completedMissions: ReadonlySet<string>,
  eventChoices?: Readonly<Record<string, string>>,
): boolean {
  const t = event.trigger;
  switch (t.kind) {
    case 'on_start':
      return true;
    case 'game_year':
      return (city.clock?.gameYear ?? 1) >= t.gameYear;
    case 'population':
      return (city.resources.populationSummary?.total ?? city.resources.population ?? 0) >= t.target;
    case 'building_built': {
      const need = Math.max(1, t.count ?? 1);
      const count = city.buildings.filter(b => b.type === t.buildingType).length;
      return count >= need;
    }
    case 'mission_completed':
      return completedMissions.has(t.missionId);
    case 'choice_made': {
      const chosen = eventChoices?.[t.eventId];
      return chosen !== undefined && (t.choiceId === undefined || chosen === t.choiceId)
        && (city.clock?.gameYear ?? 1) >= (t.gameYear ?? 1);
    }
  }
}

/**
 * Purely advances historical progress for a city given its current state and active culture:
 * - Unlocks facts correlated with placed buildings
 * - Completes active missions whose objectives are all satisfied
 * - Unlocks facts correlated with completed missions and triggered events
 * - Evaluates story event triggers
 */
export function stepCityHistory(
  city: CityState,
  culture: CultureConfig | null | undefined,
  rawProgress?: Partial<CityHistoryProgress> | null,
): HistoryStepResult {
  const prev = normalizeHistoryProgress(rawProgress, culture);
  if (!hasCultureHistory(culture) || !culture) {
    return {
      progress: prev,
      changed: false,
      newlyCompletedMissions: [],
      newlyUnlockedFacts: [],
      newlyTriggeredEvents: [],
      moneyDelta: 0,
    };
  }

  const factById = new Map((culture.facts ?? []).map(f => [f.id, f]));
  const completedSet = new Set(prev.completedMissionIds);
  const unlockedSet = new Set(prev.unlockedFactIds);
  const triggeredSet = new Set(prev.triggeredEventIds);

  const newlyCompletedMissions: HistoricalMission[] = [];
  const newlyUnlockedFacts: HistoricalFact[] = [];
  const newlyTriggeredEvents: HistoricalStoryEvent[] = [];
  let moneyDelta = 0;

  const unlockFact = (factId: string) => {
    if (unlockedSet.has(factId)) return;
    const fact = factById.get(factId);
    if (!fact) return;
    unlockedSet.add(factId);
    newlyUnlockedFacts.push(fact);
  };

  // 1. Unlock facts correlated with buildings already present in the city.
  if (culture.facts?.length && city.buildings.length) {
    const builtTypes = new Set(city.buildings.map(b => b.type));
    for (const fact of culture.facts) {
      if (unlockedSet.has(fact.id) || !fact.relatedBuildings?.length) continue;
      if (fact.relatedBuildings.some(bt => builtTypes.has(bt))) {
        unlockFact(fact.id);
      }
    }
  }

  // 2. Evaluate active missions (loop until fixed point in case completing one unlocks a chained mission already met).
  const missions = getApplicableMissions(culture, prev.scenarioId);
  const applicableIds = new Set(missions.map(m => m.id));
  const rewardEventIds: string[] = [];
  let completedAny = true;
  while (completedAny) {
    completedAny = false;
    for (const mission of missions) {
      if (completedSet.has(mission.id)) continue;
      const prereqsMet = areMissionPrerequisitesMet(mission, completedSet, applicableIds);
      if (!prereqsMet) continue;
      if (mission.objectives.length === 0) continue;
      const allMet = mission.objectives.every(obj => evaluateObjective(city, obj, prev).met);
      if (!allMet) continue;

      completedSet.add(mission.id);
      newlyCompletedMissions.push(mission);
      completedAny = true;

      for (const fid of mission.factIds ?? []) unlockFact(fid);
      for (const fid of mission.reward?.unlockFactIds ?? []) unlockFact(fid);
      for (const fact of culture.facts ?? []) {
        if (fact.relatedMissionIds?.includes(mission.id)) unlockFact(fact.id);
      }
      if (mission.reward?.money) moneyDelta += mission.reward.money;
      if (mission.reward?.triggerEventId) rewardEventIds.push(mission.reward.triggerEventId);
    }
  }

  // 3. Evaluate story events (both explicitly triggered by mission rewards and condition-triggered).
  const events = getApplicableStoryEvents(culture, prev.scenarioId);
  const eventById = new Map((culture.storyEvents ?? []).map(e => [e.id, e]));
  const triggerEvent = (ev: HistoricalStoryEvent) => {
    if (triggeredSet.has(ev.id)) return;
    triggeredSet.add(ev.id);
    newlyTriggeredEvents.push(ev);
    for (const fid of ev.factIds ?? []) unlockFact(fid);
    if (!ev.choices?.length && ev.cue?.moneyDelta) {
      moneyDelta += ev.cue.moneyDelta;
    }
  };

  for (const evId of rewardEventIds) {
    const ev = eventById.get(evId);
    if (ev) triggerEvent(ev);
  }
  for (const ev of events) {
    if (triggeredSet.has(ev.id)) continue;
    if (isStoryEventTriggered(city, ev, completedSet, prev.eventChoices)) {
      triggerEvent(ev);
    }
  }

  const changed =
    newlyCompletedMissions.length > 0 ||
    newlyUnlockedFacts.length > 0 ||
    newlyTriggeredEvents.length > 0;

  return {
    progress: {
      ...(prev.scenarioId ? { scenarioId: prev.scenarioId } : {}),
      completedMissionIds: [...completedSet],
      unlockedFactIds: [...unlockedSet],
      triggeredEventIds: [...triggeredSet],
      eventChoices: { ...(prev.eventChoices ?? {}) },
    },
    changed,
    newlyCompletedMissions,
    newlyUnlockedFacts,
    newlyTriggeredEvents,
    moneyDelta,
  };
}

/** Records a player's choice on a story event and returns the updated progress + money/fact effects. */
export function applyStoryEventChoice(
  culture: CultureConfig | null | undefined,
  rawProgress: Partial<CityHistoryProgress> | null | undefined,
  eventId: string,
  choiceId: string,
): {
  progress: CityHistoryProgress;
  choice?: StoryEventChoice;
  newlyUnlockedFacts: HistoricalFact[];
  moneyDelta: number;
} {
  const prev = normalizeHistoryProgress(rawProgress, culture);
  const event = culture?.storyEvents?.find(e => e.id === eventId);
  const choice = event?.choices?.find(c => c.id === choiceId);
  if (!event || !choice) {
    return { progress: prev, newlyUnlockedFacts: [], moneyDelta: 0 };
  }
  if (prev.eventChoices?.[eventId]) {
    return { progress: prev, choice, newlyUnlockedFacts: [], moneyDelta: 0 };
  }

  const factById = new Map((culture?.facts ?? []).map(f => [f.id, f]));
  const unlockedSet = new Set(prev.unlockedFactIds);
  const newlyUnlockedFacts: HistoricalFact[] = [];
  for (const fid of choice.unlockFactIds ?? []) {
    if (!unlockedSet.has(fid) && factById.has(fid)) {
      unlockedSet.add(fid);
      newlyUnlockedFacts.push(factById.get(fid)!);
    }
  }

  const moneyDelta = (choice.moneyDelta ?? 0) + (choice.cue?.moneyDelta ?? 0);
  return {
    progress: {
      ...prev,
      unlockedFactIds: [...unlockedSet],
      eventChoices: { ...(prev.eventChoices ?? {}), [eventId]: choiceId },
    },
    choice,
    newlyUnlockedFacts,
    moneyDelta,
  };
}
