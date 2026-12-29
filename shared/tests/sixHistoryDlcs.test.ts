import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BuildingType, validateCultureConfig, type CultureConfig } from '../dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dlc');
const ids = [
  'before-the-kings', 'kingdom-of-israel', 'second-temple-days',
  'hasmonean-crossroads', 'islamic-golden-age', 'early-israel-1933-1950',
];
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
    assert.equal(culture.buildings?.length, 4);
    assert.equal(culture.scenarios?.length, 2);
    assert.equal(culture.missions?.length, 3);
    assert.equal(culture.facts?.length, 3);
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
