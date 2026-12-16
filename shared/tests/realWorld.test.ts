import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REAL_DERIVED,
  REAL_SOURCES,
  REAL_WORLD,
  annualDebtService,
  dollars2025,
  perCell,
  type RealFigure,
} from '../dist/constants/realWorld.js';

const figures = Object.entries(REAL_WORLD).flatMap(([group, entries]) =>
  Object.entries(entries as Record<string, RealFigure>).map(([name, f]) => ({ id: `${group}.${name}`, ...f })));

const near = (actual: number, expected: number, tolerance: number) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test('every figure is a positive number, and every source is used', () => {
  for (const f of figures) assert.ok(Number.isFinite(f.value) && f.value > 0, f.id);
  const used = new Set<string>(figures.map(f => f.source));
  // The CPI table is the one source that is not a figure.
  const unused = Object.keys(REAL_SOURCES).filter(id => id !== 'fredCpi' && !used.has(id));
  assert.deepEqual(unused, []);
});

test('money is restated in 2025 dollars', () => {
  assert.equal(dollars2025(REAL_WORLD.roads.streetBuild), 4_000_000);
  near(dollars2025(REAL_WORLD.power.nuclearBuild), 8_306, 1);
  assert.throws(() => dollars2025(REAL_WORLD.water.homeUse));
});

test('derived figures agree with independently published ones', () => {
  near(REAL_DERIVED.residents2020 / 1e6, 331.4, 0.5); // 2020 Census
  // Urban Institute: $407 per resident on police in 2021, in 2021 dollars.
  near(REAL_WORLD.safety.policeSpending.value / REAL_DERIVED.residents2021, 407, 1);
});

test('debt service pays a loan off exactly', () => {
  const payment = annualDebtService(40e6, 0.04, 30);
  let owed = 40e6;
  for (let year = 0; year < 30; year++) owed = owed * 1.04 - payment;
  near(owed, 0, 1);
  assert.equal(annualDebtService(300, 0, 3), 100);
  near(perCell(1_609_344), 10_000, 0.001);
});
