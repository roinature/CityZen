import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BuildingType,
  createInitialHistoryProgress,
  evaluateAllMissions,
  getActiveScenario,
  getApplicableMissions,
  getApplicableStoryEvents,
  validateCultureConfig,
  type CityState,
  type CultureConfig,
} from '../dist/index.js';

const dlcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dlc/early-israel-1933-1950');
const culture = (JSON.parse(readFileSync(path.join(dlcDir, 'pack.json'), 'utf8')).cultures[0]) as CultureConfig;
const validTypes = new Set<string>(Object.values(BuildingType));
const files = [
  ...readdirSync(path.join(dlcDir, 'models')).map(f => `models/${f}`),
  ...readdirSync(path.join(dlcDir, 'icons')).map(f => `icons/${f}`),
];

const PROLOGUE_ID = 'early-israel-1933-1950-prologue';

test('Germany 1933-1938 prologue validates cleanly with history engine and has no external prerequisites', () => {
  assert.deepEqual(validateCultureConfig(culture, validTypes, files), []);

  const scenario = getActiveScenario(culture, PROLOGUE_ID);
  assert.ok(scenario, 'Prologue scenario must exist');
  assert.equal(scenario.title, 'Prologue: Leaving Germany');
  assert.equal(scenario.yearLabel, '1933–1938');
  assert.equal(scenario.startYear, 1933);
  assert.equal(scenario.nextScenarioId, 'early-israel-1933-1950-scenario-1');
  assert.ok(getActiveScenario(culture, scenario.nextScenarioId), 'nextScenarioId must resolve to Mandate Years');

  const missions = getApplicableMissions(culture, PROLOGUE_ID);
  assert.equal(missions.length, 4);
  const missionIds = new Set(missions.map(m => m.id));
  for (const m of missions) {
    assert.equal(m.scenarioId, PROLOGUE_ID);
    for (const prereq of m.prerequisiteMissionIds ?? []) {
      assert.ok(missionIds.has(prereq), `Mission ${m.id} has prerequisite ${prereq} outside prologue`);
    }
  }

  const events = getApplicableStoryEvents(culture, PROLOGUE_ID);
  assert.equal(events.length, 8);
  assert.ok(events.some(e => e.trigger.kind === 'on_start'), 'Must have on_start torchlight event');
  assert.ok(events.some(e => e.id.includes('boycott')));
  assert.ok(events.some(e => e.id.includes('nuremberg')));
  assert.ok(events.some(e => e.id.includes('kristallnacht')));
  assert.ok(events.some(e => e.id.includes('departure')));

  const factIds = new Set((culture.facts ?? []).map(f => f.id));
  for (const fid of scenario.factIds ?? []) {
    assert.ok(factIds.has(fid), `Scenario fact ${fid} must exist`);
  }
  for (const e of events) {
    for (const fid of e.factIds ?? []) {
      assert.ok(factIds.has(fid), `Event ${e.id} fact ${fid} must exist`);
    }
  }

  // Evaluate initial state against history engine
  const progress = createInitialHistoryProgress(culture, PROLOGUE_ID);
  const stubCity = {
    id: 'test-grindel',
    name: 'Hamburg (Grindel)',
    grid: Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => ({ terrain: 'grass' }))),
    buildings: [],
    stats: { population: 0, happiness: 60 },
    budget: { money: scenario.startingMoney ?? 80000000 },
    clock: { gameYear: 1, gameMonth: 1, gameDay: 1, tick: 0 },
    historyProgress: progress,
  } as unknown as CityState;
  const evals = evaluateAllMissions(stubCity, culture, progress);
  assert.equal(evals.length, 4);
  assert.equal(evals[0].status, 'active');
  assert.equal(evals[1].status, 'locked');
});

test('No Nazi building appears in the player toolbar or buildable models', () => {
  const forbidden = /nazi|swastika|gestapo|ss_|nsdap|reichskanzlei|sa_barracks/i;
  for (const b of culture.buildings ?? []) {
    assert.ok(!forbidden.test(b.name ?? ''), `Unexpected Nazi building in pack: ${b.name}`);
    assert.ok(!forbidden.test(b.file ?? ''), `Unexpected Nazi model file: ${b.file}`);
  }
  const toolbarJson = JSON.stringify(culture.toolbar ?? {});
  assert.ok(!forbidden.test(toolbarJson), 'Toolbar must not contain any Nazi buildings or categories');
  const overridesJson = JSON.stringify(culture.buildingOverrides ?? {});
  assert.ok(!forbidden.test(overridesJson), 'Building overrides must not contain Nazi buildings');
});
