import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BuildingType,
  applyStoryEventChoice,
  createEmptyGrid,
  createInitialHistoryProgress,
  evaluateAllMissions,
  getApplicableMissions,
  getFactsForBuilding,
  INITIAL_RESOURCES,
  stepCityHistory,
  validateCultureConfig,
  type CityState,
  type CultureConfig,
  type PlacedBuilding,
} from '../dist/index.js';

function loadRomanCulture(): CultureConfig {
  const packPath = path.resolve(process.cwd(), 'dlc/roman-times/pack.json');
  const raw = JSON.parse(fs.readFileSync(packPath, 'utf8'));
  return raw.cultures[0] as CultureConfig;
}

function makeCity(overrides: Partial<CityState> = {}): CityState {
  return {
    id: 'city-1',
    name: 'Roma Nova',
    ownerId: 'player-1',
    grid: createEmptyGrid(16),
    buildings: [],
    resources: structuredClone(INITIAL_RESOURCES),
    clock: { gameTimeMs: 0, speed: 1, gameDay: 1, gameYear: 1 },
    tick: 1,
    createdAt: 0,
    updatedAt: 0,
    cultureId: 'imperial-rome',
    startYear: 117,
    ...overrides,
  };
}

function b(id: string, type: BuildingType, x = 0, z = 0): PlacedBuilding {
  return { id, type, position: { x, z }, placedAt: 0 };
}

describe('Historical facts, missions, scenarios & story events engine', () => {
  it('validates Roman Times pack.json history cross-references cleanly', () => {
    const roman = loadRomanCulture();
    const validTypes = new Set<string>(Object.values(BuildingType));
    const errors = validateCultureConfig(roman, validTypes);
    assert.deepEqual(errors, []);
    assert.ok((roman.facts?.length ?? 0) >= 8);
    assert.ok((roman.missions?.length ?? 0) >= 5);
    assert.ok((roman.scenarios?.length ?? 0) >= 2);
    assert.ok((roman.storyEvents?.length ?? 0) >= 3);
  });

  it('catches invalid fact, mission, and scenario cross-references in validateCultureConfig', () => {
    const roman = structuredClone(loadRomanCulture());
    roman.missions![0].factIds = ['nonexistent-fact'];
    roman.scenarios![0].missionIds = ['nonexistent-mission'];
    const validTypes = new Set<string>(Object.values(BuildingType));
    const errors = validateCultureConfig(roman, validTypes);
    assert.ok(errors.some(e => e.includes('unknown fact "nonexistent-fact"')));
    assert.ok(errors.some(e => e.includes('unknown mission "nonexistent-mission"')));
  });

  it('correlates buildings with historical facts and auto-unlocks them when built', () => {
    const roman = loadRomanCulture();
    const harbourFacts = getFactsForBuilding(roman, BuildingType.TRANS_HARBOR);
    assert.equal(harbourFacts.length, 1);
    assert.equal(harbourFacts[0].id, 'rome-portus-ostia');

    const city = makeCity({
      buildings: [b('h1', BuildingType.TRANS_HARBOR, 2, 2)],
    });
    const init = createInitialHistoryProgress(roman, 'rome-pax-romana');
    assert.ok(init.unlockedFactIds.includes('rome-aqueducts'));
    assert.ok(!init.unlockedFactIds.includes('rome-portus-ostia'));

    const step = stepCityHistory(city, roman, init);
    assert.ok(step.progress.unlockedFactIds.includes('rome-portus-ostia'));
    assert.ok(step.newlyUnlockedFacts.some(f => f.id === 'rome-portus-ostia'));
  });

  it('completes chained missions, awards treasury bonus, and unlocks correlated facts', () => {
    const roman = loadRomanCulture();
    const city = makeCity({
      buildings: [
        b('wp1', BuildingType.WATER_PUMP_STATION, 1, 1),
        b('p1', BuildingType.UTILITY_WATER_PIPE, 2, 1),
        b('p2', BuildingType.UTILITY_WATER_PIPE, 3, 1),
        b('p3', BuildingType.UTILITY_WATER_PIPE, 4, 1),
        b('p4', BuildingType.UTILITY_WATER_PIPE, 5, 1),
        b('r1', BuildingType.ZONE_RESIDENTIAL, 2, 2),
        b('r2', BuildingType.ZONE_RESIDENTIAL, 3, 2),
        b('r3', BuildingType.ZONE_RESIDENTIAL, 4, 2),
      ],
    });

    const init = createInitialHistoryProgress(roman, 'rome-pax-romana');
    const step1 = stepCityHistory(city, roman, init);
    assert.ok(step1.newlyCompletedMissions.some(m => m.id === 'rome-m1-aqueducts'));
    assert.equal(step1.moneyDelta, 30_000_000);
    assert.ok(step1.progress.unlockedFactIds.includes('rome-insulae-lex-julia'));
    assert.ok(step1.newlyTriggeredEvents.some(e => e.id === 'rome-ev-imperial-charter'));

    // Next missions should now be active instead of locked.
    const evals = evaluateAllMissions(city, roman, step1.progress);
    const m2 = evals.find(e => e.mission.id === 'rome-m2-cloaca');
    const m3 = evals.find(e => e.mission.id === 'rome-m3-vigiles');
    const m4 = evals.find(e => e.mission.id === 'rome-m4-forum');
    assert.equal(m2?.status, 'active');
    assert.equal(m3?.status, 'active');
    assert.equal(m4?.status, 'locked');
  });

  it('triggers year-based story events and applies player choices once', () => {
    const roman = loadRomanCulture();
    const city = makeCity({
      clock: { gameTimeMs: 100000, speed: 1, gameDay: 366, gameYear: 2 },
    });
    const init = createInitialHistoryProgress(roman, 'rome-pax-romana');
    const step = stepCityHistory(city, roman, init);
    assert.ok(step.newlyTriggeredEvents.some(e => e.id === 'rome-ev-summer-drought'));

    const chosen = applyStoryEventChoice(roman, step.progress, 'rome-ev-summer-drought', 'fund-cisterns');
    assert.equal(chosen.moneyDelta, -5_000_000);
    assert.equal(chosen.progress.eventChoices?.['rome-ev-summer-drought'], 'fund-cisterns');

    // Re-applying the same event choice is idempotent.
    const repeat = applyStoryEventChoice(roman, chosen.progress, 'rome-ev-summer-drought', 'ration-fountains');
    assert.equal(repeat.moneyDelta, 0);
    assert.equal(repeat.progress.eventChoices?.['rome-ev-summer-drought'], 'fund-cisterns');
  });

  it('follows up on a story choice a year later, once, with the consequence of that choice', () => {
    const culture = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'dlc/before-the-kings/pack.json'), 'utf8'))
      .cultures[0] as CultureConfig;
    const year = (gameYear: number) => makeCity({
      cultureId: culture.id, clock: { gameTimeMs: 100000, speed: 1, gameDay: 1, gameYear },
    });
    const asked = stepCityHistory(year(2), culture, createInitialHistoryProgress(culture, 'before-the-kings-scenario-1'));
    const chosen = applyStoryEventChoice(culture, asked.progress, 'before-the-kings-event-1', 'share');
    assert.equal(chosen.moneyDelta, -6_000_000);
    assert.equal(stepCityHistory(year(2), culture, chosen.progress).newlyTriggeredEvents.length, 0);

    const later = stepCityHistory(year(3), culture, chosen.progress);
    assert.deepEqual(later.newlyTriggeredEvents.map(e => e.id), ['before-the-kings-event-1-share']);
    assert.equal(later.moneyDelta, 5_000_000);
    assert.equal(stepCityHistory(year(4), culture, later.progress).newlyTriggeredEvents.length, 0);

    const broken = structuredClone(culture);
    broken.storyEvents!.find(e => e.id === 'before-the-kings-event-1')!.choices![0].id = 'renamed';
    assert.ok(validateCultureConfig(broken, new Set<string>(Object.values(BuildingType)))
      .some(e => e.includes('unknown choice "before-the-kings-event-1/share"')));
  });

  it('scopes missions to the active historical scenario', () => {
    const roman = loadRomanCulture();
    const fireMissions = getApplicableMissions(roman, 'rome-great-fire-64');
    assert.deepEqual(
      fireMissions.map(m => m.id),
      ['rome-m1-aqueducts', 'rome-m3-vigiles', 'rome-m4-forum'],
    );
  });

  it('lets the Imperial Rome Great Fire challenge scenario be played through to completion', () => {
    const roman = loadRomanCulture();
    const scenario = roman.scenarios?.find(s => s.id === 'rome-great-fire-64');
    assert.ok(scenario, 'Great Fire scenario exists');
    // The scenario intentionally omits the Cloaca mission, which the Forum mission lists as a prerequisite.
    assert.ok(!scenario!.missionIds.includes('rome-m2-cloaca'));
    assert.deepEqual(
      roman.missions?.find(m => m.id === 'rome-m4-forum')?.prerequisiteMissionIds,
      ['rome-m2-cloaca'],
    );

    const scenarioMissionIds = getApplicableMissions(roman, 'rome-great-fire-64').map(m => m.id);
    let progress = createInitialHistoryProgress(roman, 'rome-great-fire-64');

    // Stage 1: aqueducts, water pipes, and insulae. The Vigiles mission still waits on the aqueducts.
    const stage1 = makeCity({
      buildings: [
        b('wp1', BuildingType.WATER_PUMP_STATION, 1, 1),
        b('p1', BuildingType.UTILITY_WATER_PIPE, 2, 1),
        b('p2', BuildingType.UTILITY_WATER_PIPE, 3, 1),
        b('p3', BuildingType.UTILITY_WATER_PIPE, 4, 1),
        b('p4', BuildingType.UTILITY_WATER_PIPE, 5, 1),
        b('r1', BuildingType.ZONE_RESIDENTIAL, 2, 2),
        b('r2', BuildingType.ZONE_RESIDENTIAL, 3, 2),
        b('r3', BuildingType.ZONE_RESIDENTIAL, 4, 2),
      ],
    });
    const beforeM1 = evaluateAllMissions(makeCity(), roman, progress);
    assert.equal(beforeM1.find(e => e.mission.id === 'rome-m3-vigiles')?.status, 'locked');

    let step = stepCityHistory(stage1, roman, progress);
    progress = step.progress;
    assert.ok(progress.completedMissionIds.includes('rome-m1-aqueducts'));

    // Prerequisites inside the scenario still gate: the Forum is not built yet.
    const afterM1 = evaluateAllMissions(stage1, roman, progress);
    assert.equal(afterM1.find(e => e.mission.id === 'rome-m3-vigiles')?.status, 'active');
    assert.ok(!progress.completedMissionIds.includes('rome-m4-forum'));

    // Stage 2: Vigiles station and 60 citizens.
    const stage2 = makeCity({
      buildings: [
        ...stage1.buildings,
        b('fs1', BuildingType.FIRE_STATION, 6, 1),
      ],
      resources: { ...structuredClone(stage1.resources), population: 60 },
    });
    step = stepCityHistory(stage2, roman, progress);
    progress = step.progress;
    assert.ok(progress.completedMissionIds.includes('rome-m3-vigiles'));

    // Stage 3: Curia & Forum and Thermae, with no Cloaca ever built.
    const stage3 = makeCity({
      buildings: [
        ...stage2.buildings,
        b('ch1', BuildingType.GOV_CITY_HALL, 7, 1),
        b('th1', BuildingType.HEALTH_HOSPITAL, 8, 1),
      ],
      resources: { ...structuredClone(stage2.resources), population: 60 },
    });
    const forumEval = evaluateAllMissions(stage3, roman, progress).find(e => e.mission.id === 'rome-m4-forum');
    assert.notEqual(forumEval?.status, 'locked', 'Forum mission must not stay locked behind the omitted Cloaca mission');

    step = stepCityHistory(stage3, roman, progress);
    progress = step.progress;

    assert.ok(!progress.completedMissionIds.includes('rome-m2-cloaca'));
    for (const id of scenarioMissionIds) {
      assert.ok(progress.completedMissionIds.includes(id), `scenario mission ${id} completed`);
    }
    const finalEvals = evaluateAllMissions(stage3, roman, progress);
    assert.equal(finalEvals.length, scenarioMissionIds.length);
    assert.ok(finalEvals.every(e => e.status === 'completed'), 'every Great Fire scenario mission is completed');

    // Re-stepping a finished scenario changes nothing.
    const again = stepCityHistory(stage3, roman, progress);
    assert.equal(again.newlyCompletedMissions.length, 0);
  });

  it('still requires in-scenario prerequisites and keeps free-play chains intact', () => {
    const roman = loadRomanCulture();
    // Free play (no scenario): the Forum still waits for the Cloaca.
    const freeInit = createInitialHistoryProgress(roman);
    const city = makeCity({
      buildings: [
        b('wp1', BuildingType.WATER_PUMP_STATION, 1, 1),
        b('p1', BuildingType.UTILITY_WATER_PIPE, 2, 1),
        b('p2', BuildingType.UTILITY_WATER_PIPE, 3, 1),
        b('p3', BuildingType.UTILITY_WATER_PIPE, 4, 1),
        b('p4', BuildingType.UTILITY_WATER_PIPE, 5, 1),
        b('r1', BuildingType.ZONE_RESIDENTIAL, 2, 2),
        b('r2', BuildingType.ZONE_RESIDENTIAL, 3, 2),
        b('r3', BuildingType.ZONE_RESIDENTIAL, 4, 2),
        b('ch1', BuildingType.GOV_CITY_HALL, 7, 1),
        b('th1', BuildingType.HEALTH_HOSPITAL, 8, 1),
      ],
    });
    const freeStep = stepCityHistory(city, roman, freeInit);
    assert.ok(freeStep.progress.completedMissionIds.includes('rome-m1-aqueducts'));
    assert.ok(!freeStep.progress.completedMissionIds.includes('rome-m4-forum'));
    const freeEvals = evaluateAllMissions(city, roman, freeStep.progress);
    assert.equal(freeEvals.find(e => e.mission.id === 'rome-m4-forum')?.status, 'locked');

    // Pax Romana includes every mission, so the Cloaca prerequisite still applies there.
    const paxInit = createInitialHistoryProgress(roman, 'rome-pax-romana');
    const paxStep = stepCityHistory(city, roman, paxInit);
    assert.ok(!paxStep.progress.completedMissionIds.includes('rome-m4-forum'));
  });

  it('accepts scenarios that omit a prerequisite mission, since the engine scopes prerequisites', () => {
    const roman = loadRomanCulture();
    const validTypes = new Set<string>(Object.values(BuildingType));
    assert.deepEqual(validateCultureConfig(roman, validTypes), []);
  });
});
