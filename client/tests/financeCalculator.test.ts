import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CityRoom, LOAN_MIN_AMOUNT, LOAN_AMOUNT_STEP, LOAN_TERMS, calculateTaxBreakdown, calculateExpenseBreakdown, calculateLaborStats, calculateCreditRating, quoteLoan, validateLoanRequest } from '@cityzen/shared';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
const { FinanceCalculator } = await import('../src/ui/financeCalculator.ts');
const { financeSnapshot, financeQuote } = await import('../src/ui/financeCalculation.ts');
import type { FinanceRequest, FinanceReply } from '../src/ui/financeCalculation.ts';
const pause = () => new Promise(resolve => setTimeout(resolve, 25));

test('finance worker data and quotes agree with the game calculations', () => {
  const { state } = new CityRoom('finance-test', 'Coinford', 'p1', 'Mayor');
  const data = financeSnapshot(state);
  assert.deepEqual(data.taxes, calculateTaxBreakdown(state));
  assert.deepEqual(data.expenses, calculateExpenseBreakdown(state));
  assert.deepEqual(data.labor, calculateLaborStats(state));
  assert.deepEqual(data.credit, calculateCreditRating(state));
  for (const amount of [LOAN_MIN_AMOUNT, LOAN_MIN_AMOUNT + 3 * LOAN_AMOUNT_STEP, 1e12]) {
    for (const term of LOAN_TERMS) {
      const offer = financeQuote(state, amount, term.days);
      assert.deepEqual(offer.quote, quoteLoan(amount, term.days, state));
      assert.deepEqual(offer.check, validateLoanRequest(state, amount, term.days));
    }
  }
});

test('finance calculations keep only the latest town and quote; disposed and stale replies are ignored', async () => {
  const workers: FakeWorker[] = [];
  class FakeWorker {
    onmessage: ((event: { data: FinanceReply }) => void) | null = null;
    onerror: (() => void) | null = null;
    requests: FinanceRequest[] = [];
    stopped = false;
    constructor() { workers.push(this); }
    postMessage(request: FinanceRequest) { this.requests.push(structuredClone(request)); }
    terminate() { this.stopped = true; }
    answer(index: number) {
      const request = this.requests[index];
      const state = this.requests.slice(0, index + 1).findLast(r => r.kind === 'snapshot')!;
      assert.equal(state.kind, 'snapshot');
      this.onmessage?.({ data: { id: request.id, ...(request.kind === 'snapshot' ? { snapshot: financeSnapshot(state.state) } : {}), quote: financeQuote(state.state, request.amount, request.termDays) } });
    }
  }
  const previous = globalThis.Worker;
  Object.assign(globalThis, { Worker: FakeWorker });
  const snapshots: string[] = [], quotes: number[] = [];
  let failures = 0;
  const calc = new FinanceCalculator({ snapshot: data => snapshots.push(data.cityId), quote: data => quotes.push(data.amount), busy() {}, error: () => failures++ });
  const a = new CityRoom('a', 'A', 'p1', 'Mayor').state;
  const b = new CityRoom('b', 'B', 'p1', 'Mayor').state;
  try {
    calc.update(a, LOAN_MIN_AMOUNT, LOAN_TERMS[0].days);
    await pause();
    const worker = workers[0];
    assert.equal(worker.requests.length, 1);
    calc.update(b, LOAN_MIN_AMOUNT + LOAN_AMOUNT_STEP, LOAN_TERMS[1].days);
    calc.quote(LOAN_MIN_AMOUNT + 2 * LOAN_AMOUNT_STEP, LOAN_TERMS[2].days);
    worker.answer(0);
    assert.deepEqual(snapshots, []);
    assert.deepEqual(quotes, []);
    await pause();
    assert.equal(worker.requests.length, 2, 'one latest snapshot waits behind the in-flight work');
    worker.answer(1);
    assert.deepEqual(snapshots, ['b']);
    assert.deepEqual(quotes, [LOAN_MIN_AMOUNT + 2 * LOAN_AMOUNT_STEP]);
    calc.quote(LOAN_MIN_AMOUNT + 3 * LOAN_AMOUNT_STEP, LOAN_TERMS[0].days);
    calc.quote(LOAN_MIN_AMOUNT + 4 * LOAN_AMOUNT_STEP, LOAN_TERMS[0].days);
    await pause();
    assert.equal(worker.requests[2].kind, 'quote', 'slider changes reuse the worker town instead of cloning it');
    assert.equal(worker.requests[2].amount, LOAN_MIN_AMOUNT + 4 * LOAN_AMOUNT_STEP);
    calc.dispose();
    assert.equal(worker.stopped, true);
    worker.answer(2);
    assert.equal(quotes.length, 1);
    assert.equal(failures, 0);
  } finally { calc.dispose(); Object.assign(globalThis, { Worker: previous }); }
});
