import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, createEmptyGrid, type CityState } from '@cityzen/shared';
import { getDemandAdvice } from '../src/ui/demandAdvice.ts';

function city(): CityState {
  return {
    id: 'demand-test', name: 'Demand test', ownerId: 'player',
    grid: createEmptyGrid(), buildings: [], tick: 50, createdAt: 0, updatedAt: 0,
    clock: { gameTimeMs: 0, speed: 1, gameDay: 1, gameYear: 1 },
    resources: { money: 10000, population: 100, happiness: 70, taxRate: 10,
      demand: { residential: 0, commercial: 0, industrial: 0 } },
  };
}
function addZone(state: CityState, type: BuildingType, level = 3) {
  state.buildings.push({ id: `zone-${state.buildings.length}`, type,
    position: { x: state.buildings.length, z: 0 }, placedBy: 'player', placedAt: 0,
    density: 'high', developmentLevel: level });
}

test('excess housing is explained without recommending more residential zoning', () => {
  const state = city();
  state.resources.population = 1;
  addZone(state, BuildingType.ZONE_RESIDENTIAL);
  const report = getDemandAdvice(state, 'residential');
  assert.ok(report.advice.some(a => a.title === 'The city already has enough housing'));
  assert.ok(!report.advice.some(a => a.action?.kind === 'build' && a.action.building === BuildingType.ZONE_RESIDENTIAL));
});

for (const [kind, type] of [['commercial', BuildingType.ZONE_COMMERCIAL], ['industrial', BuildingType.ZONE_INDUSTRIAL]] as const) {
  test(`${kind} surplus explains the workforce limit and links to residential zoning`, () => {
    const state = city();
    addZone(state, type);
    const report = getDemandAdvice(state, kind);
    const surplus = report.advice.find(a => a.title.includes('current workforce'));
    assert.ok(surplus);
    assert.deepEqual(surplus.action, { kind: 'build', building: BuildingType.ZONE_RESIDENTIAL });
    assert.ok(!report.advice.some(a => a.title.includes('housing')));
  });
}

test('tax advice uses only the selected sector and the actual neutral tax band', () => {
  const state = city();
  state.resources.taxRates = { residential: 10, commercial: 20, industrial: 10 };
  assert.ok(getDemandAdvice(state, 'commercial').advice.some(a => a.action?.kind === 'finance'));
  assert.ok(!getDemandAdvice(state, 'industrial').advice.some(a => a.action?.kind === 'finance'));
  assert.ok(!getDemandAdvice(state, 'residential').advice.some(a => a.action?.kind === 'finance'));
});

test('unemployment and low happiness are separate residential causes', () => {
  const state = city();
  state.resources.happiness = 20;
  const report = getDemandAdvice(state, 'residential');
  assert.ok(report.advice.some(a => a.title.includes('Too few jobs')));
  assert.ok(report.advice.some(a => a.title.includes('Low happiness')));
  assert.ok(!report.advice.some(a => a.title.includes('Housing supply is close')));
});

test('positive demand explains delayed growth and upgrade blockers for only this zone', () => {
  const state = city();
  state.resources.demand.commercial = 0.1;
  state.resources.happiness = 10;
  addZone(state, BuildingType.ZONE_COMMERCIAL, 1);
  const report = getDemandAdvice(state, 'commercial');
  assert.match(report.status, /low/);
  assert.ok(report.advice.some(a => a.title === 'Development check: happiness'));
  assert.ok(report.advice.some(a => a.action?.kind === 'layer' && a.action.layer === 'power'));
  assert.ok(!report.advice.some(a => a.action?.kind === 'layer' && a.action.layer === 'sewage'));
  assert.ok(!getDemandAdvice(state, 'industrial').advice.some(a => a.title.startsWith('Development check')));
});

test('startup cities receive useful sector guidance before residents arrive', () => {
  const state = city();
  state.resources.population = 0;
  for (const kind of ['residential', 'commercial', 'industrial'] as const) {
    const report = getDemandAdvice(state, kind);
    assert.ok(report.advice.length > 0);
    assert.doesNotMatch(report.status, /NaN|Infinity/);
  }
});
