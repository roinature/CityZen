import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_COST } from '../dist/constants/buildCosts.js';
import { BuildingType, validateCultureConfig, type CultureConfig } from '../dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dlc');
const ids = [
  'before-the-kings', 'kingdom-of-israel', 'second-temple-days',
  'hasmonean-crossroads', 'islamic-golden-age', 'early-israel-1933-1950',
];
const allTexts = new Map<string, string>();
const validTypes = new Set<string>(Object.values(BuildingType));

for (const id of ids) {
  test(`${id} is a complete mountable DLC`, () => {
    const dir = path.join(root, id);
    const culture = (JSON.parse(readFileSync(path.join(dir, 'pack.json'), 'utf8')).cultures[0]) as CultureConfig;
    const files = [
      ...readdirSync(path.join(dir, 'models')).map(f => `models/${f}`),
      ...readdirSync(path.join(dir, 'icons')).map(f => `icons/${f}`),
    ];
    assert.equal(culture.id, id);
    assert.deepEqual(validateCultureConfig(culture, validTypes, files), []);
    // The Islamic pack also has an imported landmark gate, ziggurat and shrine, and the four Judea and Israel packs
    // share eight homes, shops and workshops (scripts/build-judea-zones.mjs). It has eight of its own.
    assert.equal(culture.buildings?.length, id === 'islamic-golden-age' ? 15 : id === 'early-israel-1933-1950' ? 4 : 12);
    if (culture.buildings!.length > 4) for (const zone of ['commercial', 'industrial'] as const) for (const density of ['low', 'medium', 'high'] as const) {
      assert.ok(culture.buildings!.some(b => b.zoneType === zone && (!b.densities || b.densities.includes(density))), `${zone} ${density} has a building`);
    }
    assert.equal(culture.scenarios?.length, id === 'early-israel-1933-1950' ? 3 : 2);
    assert.ok((culture.missions?.length ?? 0) >= 5);
    assert.ok((culture.facts?.length ?? 0) >= 8);
    assert.ok((culture.storyEvents?.length ?? 0) >= 5);
    const texts = [
      ...culture.missions!.flatMap(m => [m.briefing, m.completionText]),
      ...culture.storyEvents!.map(e => e.narrative),
    ];
    for (const text of texts) {
      assert.ok(!allTexts.has(text) || allTexts.get(text) === id, `"${text}" is also used by ${allTexts.get(text)}`);
      allTexts.set(text, id);
    }
    assert.ok(culture.facts?.every(f => f.sourceUrl?.startsWith('https://')));
    for (const model of culture.buildings ?? []) {
      const glb = readFileSync(path.join(dir, model.file));
      assert.equal(glb.toString('ascii', 0, 4), 'glTF');
      assert.ok(glb.length > 1000);
      assert.ok(!culture.disabledBuildings?.includes(model.buildingType!));
    }
    for (const scenario of culture.scenarios ?? []) {
      const missionIds = new Set(scenario.missionIds);
      assert.ok(missionIds.size > 0);
      for (const missionId of scenario.missionIds) {
        const mission = culture.missions?.find(m => m.id === missionId);
        assert.ok(mission);
        assert.ok(mission.prerequisiteMissionIds?.every(prereq => missionIds.has(prereq)) ?? true);
      }
    }
  });
}

test('1933–1950 pack dates 1948 within the Mandate scenario and explains displacement', () => {
  const culture = (JSON.parse(readFileSync(path.join(root, ids[5], 'pack.json'), 'utf8')).cultures[0]) as CultureConfig;
  assert.equal(culture.startYear, 1933);
  const event = culture.storyEvents?.find(e => e.yearLabel === '1948' && e.trigger.kind === 'game_year');
  assert.ok(event);
  assert.equal(event.trigger.kind, 'game_year');
  assert.equal(event.trigger.gameYear, 16);
  assert.match(event.narrative, /Palestinian.*displaced/i);
  assert.equal(event.scenarioId, 'early-israel-1933-1950-scenario-1');
});

const DEFAULT_CAPITAL = 75e6;
for (const id of [...ids, 'edo-japan', 'ancient-greece', 'roman-times']) {
  test(`${id} scenarios can be paid for and never ask for something already built`, () => {
    const culture = (JSON.parse(readFileSync(path.join(root, id, 'pack.json'), 'utf8')).cultures[0]) as CultureConfig;
    for (const scenario of culture.scenarios ?? []) {
      const events = culture.storyEvents!.filter(e => scenario.eventIds!.includes(e.id));
      const worstChoices = events.flatMap(e => e.choices ? [Math.min(...e.choices.map(c => c.moneyDelta ?? 0))] : [])
        .reduce((a, b) => a + b, 0);
      let money = (scenario.startingMoney ?? DEFAULT_CAPITAL) + worstChoices;
      const built = new Map<string, number>();
      for (const missionId of scenario.missionIds) {
        const mission = culture.missions!.find(m => m.id === missionId)!;
        for (const o of mission.objectives) {
          if (o.kind !== 'build' && o.kind !== 'zone_count') continue;
          const type = (o.kind === 'build' ? o.buildingType : `zone_${o.zone}`) as BuildingType;
          const have = built.get(type) ?? 0;
          const need = o.count ?? 1;
          assert.ok(need > have, `${mission.id}: ${type} is already built by an earlier mission`);
          assert.ok(!culture.disabledBuildings?.includes(type), `${mission.id}: ${type} is disabled`);
          money -= (need - have) * BUILD_COST[type];
          built.set(type, need);
        }
        assert.ok(money > 5e6, `${mission.id}: the treasury runs out`);
        money += mission.reward?.money ?? 0;
      }
      // Greece and Rome have choices without a follow-up event.
      if (id === 'ancient-greece' || id === 'roman-times') continue;
      for (const e of events) {
        for (const choice of e.choices ?? []) {
          assert.ok(events.some(f => f.trigger.kind === 'choice_made' && f.trigger.eventId === e.id && f.trigger.choiceId === choice.id),
            `${scenario.id}: choice "${choice.id}" has no consequence`);
        }
      }
    }
  });
}
