import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BuildingType,
  createEmptyGrid,
  createInitialHistoryProgress,
  evaluateAllMissions,
  getApplicableMissions,
  getFactsForBuilding,
  hasCultureHistory,
  INITIAL_RESOURCES,
  isBuildingAllowedInEra,
  stepCityHistory,
  validateCultureConfig,
  type CityState,
  type CultureConfig,
  type PlacedBuilding,
} from '@cityzen/shared';
import { readCartFile } from '../src/cart/cartFile.ts';

const PACK_DIR = path.resolve(process.cwd(), 'dlc/ancient-greece');

function loadGreekCulture(): CultureConfig {
  const raw = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'pack.json'), 'utf8'));
  return raw.cultures[0] as CultureConfig;
}

function makeCity(overrides: Partial<CityState> = {}): CityState {
  return {
    id: 'city-gr',
    name: 'Kallipolis',
    ownerId: 'player-1',
    grid: createEmptyGrid(16),
    buildings: [],
    resources: structuredClone(INITIAL_RESOURCES),
    clock: { gameTimeMs: 0, speed: 1, gameDay: 1, gameYear: 1 },
    tick: 1,
    createdAt: 0,
    updatedAt: 0,
    cultureId: 'ancient-greece',
    startYear: -450,
    ...overrides,
  };
}

let nextId = 0;
function b(type: BuildingType, x = 0, z = 0): PlacedBuilding {
  return { id: `gr-${nextId++}`, type, position: { x, z }, placedAt: 0 };
}

function repeat(type: BuildingType, n: number): PlacedBuilding[] {
  return Array.from({ length: n }, (_, i) => b(type, i, 0));
}

const ZONE_TYPES: Record<string, BuildingType> = {
  residential: BuildingType.ZONE_RESIDENTIAL,
  commercial: BuildingType.ZONE_COMMERCIAL,
  industrial: BuildingType.ZONE_INDUSTRIAL,
  agriculture: BuildingType.ZONE_AGRICULTURE,
};

const FACT_CATEGORIES = new Set(['engineering', 'society', 'politics', 'economy', 'culture', 'military', 'daily-life']);

describe('Ancient Greece (450 BCE) missions, facts, scenarios & story events', () => {
  it('bundles history content that passes validateCultureConfig with zero errors', () => {
    const greece = loadGreekCulture();
    assert.equal(greece.id, 'ancient-greece');
    assert.equal(hasCultureHistory(greece), true);
    const errors = validateCultureConfig(greece, new Set<string>(Object.values(BuildingType)));
    assert.deepEqual(errors, []);
    assert.ok((greece.facts?.length ?? 0) >= 8, 'expected at least as many facts as Imperial Rome');
    assert.ok((greece.missions?.length ?? 0) >= 5, 'expected at least as many missions as Imperial Rome');
    assert.ok((greece.scenarios?.length ?? 0) >= 2);
    assert.ok((greece.storyEvents?.length ?? 0) >= 3);
  });

  it('uses unique, prefixed ids and non-empty player-facing text', () => {
    const greece = loadGreekCulture();
    const ids = [
      ...(greece.facts ?? []).map(f => f.id),
      ...(greece.missions ?? []).map(m => m.id),
      ...(greece.scenarios ?? []).map(s => s.id),
      ...(greece.storyEvents ?? []).map(e => e.id),
    ];
    assert.equal(new Set(ids).size, ids.length, 'history ids must be unique');
    for (const id of ids) assert.match(id, /^greece-[a-z0-9-]+$/, `unexpected id "${id}"`);

    for (const f of greece.facts ?? []) {
      for (const key of ['title', 'summary', 'body', 'yearLabel'] as const) {
        assert.ok((f[key] ?? '').trim().length > 0, `fact "${f.id}" has empty ${key}`);
      }
      assert.ok(f.summary.length <= 240, `fact "${f.id}" summary is too long for cards`);
      assert.ok(f.category && FACT_CATEGORIES.has(f.category), `fact "${f.id}" has invalid category`);
    }
    for (const m of greece.missions ?? []) {
      for (const key of ['title', 'briefing', 'completionText'] as const) {
        assert.ok((m[key] ?? '').trim().length > 0, `mission "${m.id}" has empty ${key}`);
      }
      const objIds = m.objectives.map(o => o.id);
      assert.equal(new Set(objIds).size, objIds.length, `mission "${m.id}" has duplicate objective ids`);
      for (const o of m.objectives) assert.ok(o.description.trim().length > 0, `objective "${o.id}" has empty description`);
      assert.ok((m.reward?.money ?? 0) > 0, `mission "${m.id}" should grant a treasury reward`);
    }
    for (const ev of greece.storyEvents ?? []) {
      assert.ok(ev.narrative.trim().length > 0, `storyEvent "${ev.id}" has empty narrative`);
      for (const ch of ev.choices ?? []) {
        assert.ok(ch.label.trim() && ch.outcomeText.trim(), `storyEvent "${ev.id}" choice "${ch.id}" has empty text`);
      }
    }
  });

  it('references only building types that are enabled in the Classical Age polis', () => {
    const greece = loadGreekCulture();
    const era = { disabledBuildings: greece.disabledBuildings };
    const referenced = new Set<BuildingType>();
    for (const f of greece.facts ?? []) for (const bt of f.relatedBuildings ?? []) referenced.add(bt);
    for (const m of greece.missions ?? []) {
      for (const o of m.objectives) {
        if (o.kind === 'build') referenced.add(o.buildingType);
        if (o.kind === 'zone_count') referenced.add(ZONE_TYPES[o.zone]);
        if (o.kind === 'utility_coverage') {
          assert.notEqual(o.utility, 'sewage', `mission "${m.id}" requires sewage, which the Classical Age does not use`);
          assert.notEqual(o.utility, 'power', `mission "${m.id}" requires power, which the Classical Age does not use`);
        }
      }
    }
    for (const ev of greece.storyEvents ?? []) {
      if (ev.trigger.kind === 'building_built') referenced.add(ev.trigger.buildingType);
      if (ev.cue?.focusBuildingType) referenced.add(ev.cue.focusBuildingType);
      for (const ch of ev.choices ?? []) if (ch.cue?.focusBuildingType) referenced.add(ch.cue.focusBuildingType);
    }
    assert.ok(referenced.size >= 12, 'history content should touch most of the polis buildings');
    for (const bt of referenced) {
      assert.equal(isBuildingAllowedInEra(bt, era), true, `${bt} is disabled in ancient-greece`);
    }
    // Sewage conduits are disabled in this era, so no mission may ask for them.
    assert.equal(isBuildingAllowedInEra(BuildingType.UTILITY_SEWAGE_PIPE, era), false);
  });

  it('keeps every mission prerequisite chain completable inside each scenario', () => {
    const greece = loadGreekCulture();
    const byId = new Map((greece.missions ?? []).map(m => [m.id, m]));
    const check = (ids: string[], label: string) => {
      const set = new Set(ids);
      for (const id of ids) {
        for (const pid of byId.get(id)?.prerequisiteMissionIds ?? []) {
          assert.ok(set.has(pid), `${label}: mission "${id}" requires "${pid}", which is not part of it`);
        }
      }
    };
    check(getApplicableMissions(greece).map(m => m.id), 'free play');
    for (const sc of greece.scenarios ?? []) check(sc.missionIds, `scenario "${sc.id}"`);

    // No prerequisite cycles.
    const state = new Map<string, number>();
    const visit = (id: string) => {
      if (state.get(id) === 1) assert.fail(`prerequisite cycle at "${id}"`);
      if (state.get(id) === 2) return;
      state.set(id, 1);
      for (const pid of byId.get(id)?.prerequisiteMissionIds ?? []) visit(pid);
      state.set(id, 2);
    };
    for (const id of byId.keys()) visit(id);
  });

  it('makes every fact unlockable through the start, a building, a mission, or an event', () => {
    const greece = loadGreekCulture();
    const reachable = new Set<string>();
    for (const f of greece.facts ?? []) {
      if (f.unlockOnStart || f.relatedBuildings?.length) reachable.add(f.id);
    }
    for (const m of greece.missions ?? []) for (const fid of [...(m.factIds ?? []), ...(m.reward?.unlockFactIds ?? [])]) reachable.add(fid);
    for (const ev of greece.storyEvents ?? []) {
      for (const fid of ev.factIds ?? []) reachable.add(fid);
      for (const ch of ev.choices ?? []) for (const fid of ch.unlockFactIds ?? []) reachable.add(fid);
    }
    for (const f of greece.facts ?? []) assert.ok(reachable.has(f.id), `fact "${f.id}" can never be unlocked`);

    const missionIds = new Set((greece.missions ?? []).map(m => m.id));
    const linked = new Set<string>();
    for (const f of greece.facts ?? []) for (const mid of f.relatedMissionIds ?? []) linked.add(mid);
    for (const m of greece.missions ?? []) {
      assert.ok((m.factIds?.length ?? 0) > 0 || linked.has(m.id), `mission "${m.id}" teaches no fact`);
    }
    for (const mid of linked) assert.ok(missionIds.has(mid));
  });

  it('unlocks start facts, correlates the Parthenon and cistern fire watch with facts', () => {
    const greece = loadGreekCulture();
    const init = createInitialHistoryProgress(greece);
    assert.ok(init.unlockedFactIds.includes('greece-polis-oikoi'));
    assert.ok(init.unlockedFactIds.includes('greece-fountain-houses'));
    assert.ok(!init.unlockedFactIds.includes('greece-parthenon'));

    assert.deepEqual(getFactsForBuilding(greece, BuildingType.TOUR_LANDMARK).map(f => f.id), ['greece-parthenon']);
    const city = makeCity({ buildings: [b(BuildingType.FIRE_STATION, 3, 3)] });
    const step = stepCityHistory(city, greece, init);
    assert.ok(step.progress.unlockedFactIds.includes('greece-cisterns-fire'));
  });

  it('plays the founding mission, unlocks the agora & council chain, and awards rewards', () => {
    const greece = loadGreekCulture();
    const city = makeCity({
      buildings: [
        b(BuildingType.WATER_PUMP_STATION, 1, 1),
        ...repeat(BuildingType.UTILITY_WATER_PIPE, 4),
        ...repeat(BuildingType.ZONE_RESIDENTIAL, 3),
      ],
    });
    const init = createInitialHistoryProgress(greece, 'greece-periclean-polis');
    const step1 = stepCityHistory(city, greece, init);
    assert.deepEqual(step1.newlyCompletedMissions.map(m => m.id), ['greece-m1-springs']);
    assert.equal(step1.moneyDelta, 44_000_000);
    assert.ok(step1.newlyTriggeredEvents.some(e => e.id === 'greece-ev-ktisis'));

    let evals = evaluateAllMissions(city, greece, step1.progress);
    assert.equal(evals.find(e => e.mission.id === 'greece-m2-agora')?.status, 'active');
    assert.equal(evals.find(e => e.mission.id === 'greece-m3-boule')?.status, 'locked');

    city.buildings.push(b(BuildingType.TOUR_MUSEUM, 5, 5), ...repeat(BuildingType.ZONE_COMMERCIAL, 2), ...repeat(BuildingType.ZONE_INDUSTRIAL, 2));
    const step2 = stepCityHistory(city, greece, step1.progress);
    assert.deepEqual(step2.newlyCompletedMissions.map(m => m.id), ['greece-m2-agora']);
    assert.equal(step2.moneyDelta, 34_000_000);
    assert.ok(step2.progress.unlockedFactIds.includes('greece-agora'));

    evals = evaluateAllMissions(city, greece, step2.progress);
    assert.equal(evals.find(e => e.mission.id === 'greece-m3-boule')?.status, 'active');
    assert.equal(evals.find(e => e.mission.id === 'greece-m6-games-sea')?.status, 'locked');
  });

  it('completes the full Periclean arc and fires the Panathenaia finale event', () => {
    const greece = loadGreekCulture();
    const city = makeCity({
      buildings: [
        b(BuildingType.WATER_PUMP_STATION),
        ...repeat(BuildingType.UTILITY_WATER_PIPE, 4),
        ...repeat(BuildingType.ZONE_RESIDENTIAL, 3),
        b(BuildingType.TOUR_MUSEUM),
        ...repeat(BuildingType.ZONE_COMMERCIAL, 2),
        ...repeat(BuildingType.ZONE_INDUSTRIAL, 2),
        b(BuildingType.GOV_CITY_HALL),
        b(BuildingType.GOV_COURTHOUSE),
        b(BuildingType.TOUR_LANDMARK),
        ...repeat(BuildingType.PARK, 2),
        b(BuildingType.ART_THEATER),
        b(BuildingType.EDU_ELEMENTARY),
        b(BuildingType.HEALTH_HOSPITAL),
        b(BuildingType.TOUR_STADIUM),
        b(BuildingType.POLICE_STATION),
        b(BuildingType.WATERFRONT_DOCK),
      ],
    });
    city.resources.population = 80;
    city.resources.happiness = 75;
    if (city.resources.populationSummary) {
      city.resources.populationSummary.total = 80;
      city.resources.populationSummary.averageHappiness = 75;
    }

    const init = createInitialHistoryProgress(greece, 'greece-periclean-polis');
    const step = stepCityHistory(city, greece, init);
    assert.deepEqual(
      [...step.progress.completedMissionIds].sort(),
      ['greece-m1-springs', 'greece-m2-agora', 'greece-m3-boule', 'greece-m4-parthenon', 'greece-m5-mousai', 'greece-m6-games-sea'],
    );
    assert.equal(step.moneyDelta, (44 + 34 + 14 + 250 + 130 + 15) * 1e6);
    assert.ok(step.newlyTriggeredEvents.some(e => e.id === 'greece-ev-panathenaia'));
    for (const f of greece.facts ?? []) {
      if (f.id === 'greece-cisterns-fire') continue;
      assert.ok(step.progress.unlockedFactIds.includes(f.id), `fact "${f.id}" not unlocked by the full arc`);
    }
  });

  it('scopes the colony challenge scenario to its own mission chain', () => {
    const greece = loadGreekCulture();
    assert.deepEqual(
      getApplicableMissions(greece, 'greece-apoikia-colony').map(m => m.id),
      ['greece-m1-springs', 'greece-m2-agora', 'greece-m3-boule'],
    );
    assert.equal(getApplicableMissions(greece, 'greece-periclean-polis').length, 6);
  });

  it('ships the history content inside the packed Ancient Greece cart', async () => {
    const cartBytes = fs.readFileSync(path.join(PACK_DIR, 'cityzen-culture-ancient-greece.cart.png'));
    const packBytes = await readCartFile(cartBytes, 'pack.json', 1 << 20);
    assert.ok(packBytes, 'pack.json missing inside packed Ancient Greece cart');
    const packed = JSON.parse(new TextDecoder().decode(packBytes)).cultures[0] as CultureConfig;
    const source = loadGreekCulture();
    assert.deepEqual(packed.missions, source.missions);
    assert.deepEqual(packed.facts, source.facts);
    assert.deepEqual(packed.scenarios, source.scenarios);
    assert.deepEqual(packed.storyEvents, source.storyEvents);
  });
});
