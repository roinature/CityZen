import type { BuildingType } from './building.js';

export type HistoricalFactCategory =
  | 'engineering'
  | 'society'
  | 'politics'
  | 'economy'
  | 'culture'
  | 'military'
  | 'daily-life';

/** A historical lesson/fact bundled with a DLC era, optionally correlated to buildings and missions. */
export interface HistoricalFact {
  id: string;
  title: string;
  /** Human-readable date/period tag, e.g. "c. 312 BC", "64 AD", "117 AD". */
  yearLabel?: string;
  /** Short 1–2 sentence takeaway shown in cards and mission summaries. */
  summary: string;
  /** Deeper educational note shown in the Chronicle panel. */
  body: string;
  /** Public source for the historical claim; shown as a link in the Chronicle. */
  sourceUrl?: string;
  category?: HistoricalFactCategory;
  /** Building types whose placement or inspection surfaces/unlocks this fact. */
  relatedBuildings?: BuildingType[];
  /** Mission IDs that teach or correlate with this fact. */
  relatedMissionIds?: string[];
  /** When true, unlocked in the Chronicle from the start of the era. */
  unlockOnStart?: boolean;
}

export type MissionObjective =
  | {
      id: string;
      description: string;
      kind: 'build';
      buildingType: BuildingType;
      /** Number of matching buildings required (defaults to 1). */
      count?: number;
      /** When true, buildings under construction do not count (defaults to false). */
      operational?: boolean;
    }
  | {
      id: string;
      description: string;
      kind: 'population';
      target: number;
    }
  | {
      id: string;
      description: string;
      kind: 'happiness';
      /** Target average happiness (0–100). */
      target: number;
    }
  | {
      id: string;
      description: string;
      kind: 'treasury';
      target: number;
    }
  | {
      id: string;
      description: string;
      kind: 'utility_coverage';
      utility: 'water' | 'sewage' | 'power';
      /** Target percentage of serviced buildings (0–100). */
      targetPct: number;
      /** Minimum number of buildings requiring the utility before coverage counts (defaults to 1). */
      minBuildings?: number;
    }
  | {
      id: string;
      description: string;
      kind: 'reach_year';
      /** 1-based simulation year to reach. */
      gameYear: number;
    }
  | {
      id: string;
      description: string;
      kind: 'zone_count';
      zone: 'residential' | 'commercial' | 'industrial' | 'agriculture';
      count: number;
    }
  | {
      id: string;
      description: string;
      kind: 'train_units';
      /** Optional specific unit type (or any combat unit if omitted). */
      unitType?: import('./warfare.js').UnitType;
      count: number;
    }
  | {
      id: string;
      description: string;
      kind: 'research_tech';
      techId: import('./warfare.js').WarTechId;
    }
  | {
      id: string;
      description: string;
      kind: 'defeat_enemies';
      count: number;
    }
  | {
      id: string;
      description: string;
      /** Completed when the player makes a choice on a story event. Any DLC pack may use it. */
      kind: 'story_choice';
      /** Story event that must have a recorded choice. */
      eventId: string;
      /** Optional subset of choices that complete the objective; omitted means any choice. */
      choiceIds?: string[];
    }
  | {
      id: string;
      description: string;
      kind: 'destroy_camp';
      count?: number;
    };

export interface MissionReward {
  /** Bonus treasury grant when completed. */
  money?: number;
  /** Additional historical facts unlocked on completion. */
  unlockFactIds?: string[];
  /** Optional story event triggered immediately on completion. */
  triggerEventId?: string;
  /** Short title/badge earned on completion. */
  badge?: string;
}

/** A DLC-scoped mission teaching an aspect of the era's history through city-building objectives. */
export interface HistoricalMission {
  id: string;
  title: string;
  subtitle?: string;
  /** Sets the historical stakes and what the player is building toward. */
  briefing: string;
  /** Shown when completed, tying the player's work back to real history. */
  completionText: string;
  /** Historical facts directly correlated to this mission (unlocked on completion). */
  factIds?: string[];
  /** Missions that must be completed before this one becomes active. */
  prerequisiteMissionIds?: string[];
  /** If set, this mission only runs inside the matching scenario. */
  scenarioId?: string;
  objectives: MissionObjective[];
  reward?: MissionReward;
}

export type StoryWeatherCue = 'clear' | 'rain' | 'storm' | 'snow' | 'fog';

export type StoryAnimationCue =
  | 'celebration'
  | 'fire_alert'
  | 'construction_boom'
  | 'parade'
  | 'blackout';

/** Reusable visual/simulation cues so DLCs can relive historical moments without bespoke engine code. */
export interface StoryEventCue {
  weather?: StoryWeatherCue;
  /** Optional building type to focus the camera on when the event fires. */
  focusBuildingType?: BuildingType;
  /** High-level animation/atmosphere cue played by the client renderer. */
  animationCue?: StoryAnimationCue;
  /** Optional treasury adjustment when the event/choice executes. */
  moneyDelta?: number;
  /** Optional emergency kind to dispatch if the city supports it. */
  triggerEmergency?: 'fire' | 'medical' | 'crime';
  /** Optional AI raiding party to dispatch when this story event fires. */
  spawnRaid?: {
    title?: string;
    strength?: number;
    composition?: import('./warfare.js').UnitType[];
  };
  /** Optional AI enemy camp to establish on the city outskirts. */
  spawnEnemyCamp?: {
    name?: string;
    level?: 1 | 2 | 3;
  };
}

export interface StoryEventChoice {
  id: string;
  label: string;
  description?: string;
  outcomeText: string;
  moneyDelta?: number;
  unlockFactIds?: string[];
  cue?: StoryEventCue;
}

export type StoryEventTrigger =
  | { kind: 'on_start' }
  | { kind: 'game_year'; gameYear: number }
  | { kind: 'population'; target: number }
  | { kind: 'building_built'; buildingType: BuildingType; count?: number }
  | { kind: 'mission_completed'; missionId: string }
  /** Follows up on an earlier choice, optionally not before a given game year. Omit choiceId to follow any choice on that event. */
  | { kind: 'choice_made'; eventId: string; choiceId?: string; gameYear?: number };

/** A narrative beat that fires during play to relive a real historical moment. */
export interface HistoricalStoryEvent {
  id: string;
  title: string;
  yearLabel?: string;
  narrative: string;
  factIds?: string[];
  /** If set, only triggers when playing the matching scenario. */
  scenarioId?: string;
  trigger: StoryEventTrigger;
  cue?: StoryEventCue;
  choices?: StoryEventChoice[];
}

export type ScenarioDifficulty = 'story' | 'standard' | 'challenge';

/** A curated historical scenario playable from the world map / lobby for a DLC. */
export interface HistoricalScenario {
  id: string;
  title: string;
  yearLabel: string;
  /** Optional start year override for this scenario (negative = BC). */
  startYear?: number;
  /** Recommended Earth site id from EARTH_SITES (e.g. "tuscan-hills"). */
  siteId?: string;
  /** Suggested historical city name. */
  cityName?: string;
  description: string;
  historicalContext: string;
  /** Optional starting treasury override. */
  startingMoney?: number;
  difficulty?: ScenarioDifficulty;
  /** Ordered mission IDs forming this scenario's campaign arc. */
  missionIds: string[];
  /** Optional story event IDs active in this scenario. */
  eventIds?: string[];
  /** Key historical fact IDs featured in this scenario. */
  factIds?: string[];
  /** Optional next scenario ID to chain into when this scenario's missions are completed. */
  nextScenarioId?: string;
}

/** Per-city persisted progress for DLC missions, facts, scenarios, and story events. */
export interface CityHistoryProgress {
  scenarioId?: string;
  completedMissionIds: string[];
  unlockedFactIds: string[];
  triggeredEventIds: string[];
  /** Choices made by the player for story events (eventId -> choiceId). */
  eventChoices?: Record<string, string>;
}
