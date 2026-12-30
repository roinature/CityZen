import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, createDefaultMaslow } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { advisorReport } = await import('../src/ui/advisorCalculation.ts');
const { getHappinessAdvice } = await import('../src/ui/happinessAdvice.ts');
const { getDemandAdvice } = await import('../src/ui/demandAdvice.ts');

test('background advisor report preserves happiness and demand recommendations', () => {
  const room = new CityRoom('advisor-qa', 'Bloomford', 'p1', 'Mayor');
  room.state.resources.population = 200;
  room.state.resources.happiness = 28;
  room.state.resources.populationSummary = { total: 200, children: 30, teens: 20, youngAdults: 40, adults: 80, elders: 30, averageHappiness: 28, averageMaslow: createDefaultMaslow() };
  room.state.clock.speed = 0;
  const report = advisorReport(room.state);
  assert.deepEqual(report.advice, getHappinessAdvice(room.state));
  assert.match(report.status, /Happiness is at 28%/);
  assert.equal(report.paused, report.advice.length > 0);
  for (const kind of ['residential', 'commercial', 'industrial'] as const) {
    const expected = getDemandAdvice(room.state, kind);
    const result = advisorReport(room.state, kind);
    assert.equal(result.cityId, room.state.id);
    assert.equal(result.zone, kind);
    assert.deepEqual(result.advice, expected.advice);
    assert.equal(result.status, expected.status);
  }
});

test('an empty town gets an explicit waiting state with no invented happiness advice', () => {
  const room = new CityRoom('empty-qa', 'Emptyford', 'p1', 'Mayor');
  room.state.resources.population = 0;
  const result = advisorReport(room.state);
  assert.equal(result.status, 'Advice will appear when residents move in.');
  assert.deepEqual(result.advice, []);
  assert.equal(result.paused, false);
});
