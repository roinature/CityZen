// Finance layout and responsiveness checks with a large town and a deliberately slow worker.
// Needs the dev server (QA_URL). SHOT_DIR saves desktop and mobile screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright-core');
const shared = fileURLToPath(new URL('../shared/src/index.ts', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    window.workers = [];
    window.Worker = class extends NativeWorker {
      constructor(...args) { super(...args); this.requests = []; this.stopped = false; workers.push(this); }
      postMessage(message, ...args) { this.requests.push({ kind: message.kind, amount: message.amount, stateId: message.state?.id }); return super.postMessage(message, ...args); }
      terminate() { this.stopped = true; return super.terminate(); }
    };
  });
  await page.route('**/financeWorker.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      const handle = self.onmessage;
      self.onmessage = event => { const until = performance.now() + 350; while (performance.now() < until) {} handle(event); };
    ` });
  });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { CityRoom, DEFAULT_TOWN, setCurrencySymbol } from '/@fs${shared}';
    import { FinancePanel } from '/src/ui/FinancePanel.ts';
    document.body.style.background = '#12231c';
    const room = new CityRoom('finance-panel-qa', 'Coinford', 'p1', 'Mayor');
    room.generateTown({ ...DEFAULT_TOWN, built: .5, seed: 5 }); room.state.resources.money = 50e6;
    const taxChanges = [], takes = [], repays = [];
    let decline = false;
    const panel = new FinancePanel(document.getElementById('ui-root'), {
      onTaxRateChange(rate) { taxChanges.push(rate); room.setTaxRates({ residential: rate, commercial: rate, industrial: rate }); panel.update(room.state); },
      onTaxRatesChange(rates) { taxChanges.push(rates); room.setTaxRates(rates); panel.update(room.state); },
      async onTakeLoan(amount, term) {
        takes.push({ amount, term }); await new Promise(resolve => setTimeout(resolve, 180));
        const result = decline ? { success: false, error: 'The bank has a very long and strongly worded objection. '.repeat(12) } : room.takeLoan(amount, term);
        panel.update(room.state); return result;
      },
      async onRepayLoan(id) { repays.push(id); await new Promise(resolve => setTimeout(resolve, 180)); const result = room.repayLoan(id); panel.update(room.state); return result; },
    });
    window.qa = { room, panel, taxChanges, takes, repays, update: () => panel.update(room.state), decline: value => { decline = value; }, currency: symbol => setCurrencySymbol(symbol) };
    panel.update(room.state); panel.show();
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  const ready = () => page.getByText('Books up to date', { exact: true }).waitFor();
  await ready();
  const geometry = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return { panel: rect('.finance-panel'), summary: rect('.finance-summary'), ledger: rect('.finance-ledger'), taxes: rect('.finance-tax-controls'), loans: rect('.finance-loans'), status: rect('.finance-loan-status'), footer: rect('.finance-footer'), scroll: document.querySelector('.finance-controls').scrollTop };
  });
  if (process.env.SHOT_DIR) { await mkdir(process.env.SHOT_DIR, { recursive: true }); await page.screenshot({ path: `${process.env.SHOT_DIR}/finance-desktop.png` }); }
  const initial = await geometry();
  await page.getByRole('button', { name: 'Per sector', exact: true }).click();
  assert.deepEqual(await geometry(), initial, 'tax mode has a fixed workbench');
  const tax = page.locator('#tax-slider-residential');
  await tax.focus();
  await tax.evaluate(slider => { slider.value = '11'; slider.dispatchEvent(new Event('input')); });
  await page.evaluate(() => { qa.room.state.resources.money += 100; qa.update(); });
  await ready();
  assert.equal(await tax.inputValue(), '11', 'live updates preserve a focused tax slider');
  await tax.dispatchEvent('change');
  await ready();
  assert.deepEqual(await page.evaluate(() => qa.taxChanges), [{ residential: 11 }]);
  await page.getByRole('button', { name: 'Unified', exact: true }).click();
  await page.evaluate(() => qa.update());
  await ready();
  assert.equal(await page.getByRole('button', { name: 'Per sector', exact: true }).isVisible(), true, 'live rates do not override the chosen tax mode');

  await page.evaluate(() => {
    window.keptRow = document.querySelector('.finance-ledger-row');
    window.keptQuoteRow = document.querySelector('.finance-loan-quote .finance-row');
    window.framesDuringCalculation = 0;
    const tick = () => { framesDuringCalculation++; if (framesDuringCalculation < 200) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    for (let i = 0; i < 25; i++) { qa.room.state.resources.money += 1000; qa.update(); }
  });
  await ready();
  assert.equal(await page.evaluate(() => keptRow.isConnected && keptQuoteRow.isConnected), true, 'updates patch existing rows');
  assert.ok(await page.evaluate(() => framesDuringCalculation > 10), 'the UI keeps drawing while the worker is busy');
  assert.deepEqual(await geometry(), initial, 'live figures leave the panel and controls in place');
  const requests = await page.evaluate(() => workers.at(-1).requests.length);
  const amount = page.getByRole('slider', { name: 'Loan amount', exact: true });
  await amount.scrollIntoViewIfNeeded();
  const loanLayout = await geometry();
  await page.evaluate(() => {
    const slider = document.querySelector('[aria-label="Loan amount"]'); slider.focus({ preventScroll: true });
    for (let i = 1; i <= 20; i++) { slider.value = String(500000 + i * 100000); slider.dispatchEvent(new Event('input')); }
  });
  await ready();
  assert.equal(await amount.inputValue(), '2500000');
  const newRequests = await page.evaluate(count => workers.at(-1).requests.slice(count), requests);
  assert.equal(newRequests.length, 1, 'rapid amount edits coalesce into one quote');
  assert.equal(newRequests[0].kind, 'quote', 'quotes reuse the worker town');
  assert.equal(await page.evaluate(() => keptQuoteRow.isConnected), true, 'quote rows stay in place while dragging');
  assert.deepEqual(await geometry(), loanLayout);
  await page.getByRole('button', { name: /20 yr/ }).scrollIntoViewIfNeeded();
  const termLayout = await geometry();
  await page.getByRole('button', { name: /20 yr/ }).click();
  await ready();
  assert.deepEqual(await geometry(), termLayout, 'term changes do not move the bank form');
  await page.locator('.finance-loan-take').scrollIntoViewIfNeeded();
  const bankLayout = await geometry();
  await page.locator('.finance-loan-take').click();
  await page.evaluate(() => document.querySelector('.finance-loan-take').click());
  await page.waitForFunction(() => qa.takes.length === 1 && qa.room.state.resources.loans?.length === 1);
  await ready();
  assert.equal(await page.evaluate(() => qa.takes.length), 1, 'duplicate loans are prevented');
  assert.deepEqual(await geometry(), bankLayout, 'a new loan stays within the loan-list slot');
  await page.evaluate(() => { window.keptRepay = document.querySelector('.finance-loan-repay'); qa.room.state.resources.loans[0].remaining -= 100; qa.update(); });
  await ready();
  assert.equal(await page.evaluate(() => keptRepay.isConnected), true, 'repay button survives live payments');
  await page.getByRole('button', { name: 'Repay now', exact: true }).click();
  await page.waitForFunction(() => qa.repays.length === 1 && qa.room.state.resources.loans.length === 0);
  await ready();
  assert.deepEqual(await geometry(), bankLayout, 'paying the last loan does not move the form');
  await page.locator('.finance-loan-take').scrollIntoViewIfNeeded();
  const errorLayout = await geometry();
  await page.evaluate(() => qa.decline(true));
  await page.locator('.finance-loan-take').click();
  await page.locator('.finance-loan-status.error').waitFor();
  await ready();
  assert.deepEqual(await geometry(), errorLayout, 'a long bank error stays in the reserved slot');
  assert.match(await page.locator('.finance-loan-status').textContent(), /strongly worded/);

  // A failed calculator can be retried, and stale replies from a previous town are ignored.
  await page.evaluate(() => { qa.update(); });
  await page.waitForFunction(() => document.querySelector('.finance-body-heading .is-updating'));
  await page.evaluate(() => workers.at(-1).dispatchEvent(new ErrorEvent('error', { message: 'Deliberate QA failure' })));
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await ready();
  await page.evaluate(() => { qa.panel.update({ ...qa.room.state, id: 'another-finance-town', name: 'New Coinford', resources: { ...qa.room.state.resources, money: 7e6 } }); });
  await ready();
  assert.match(await page.locator('.finance-body-heading').textContent(), /New Coinford/);
  assert.equal(await page.evaluate(() => workers.slice(0, -1).every(worker => worker.stopped)), true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'mobile has no horizontal overflow');
  await page.locator('.finance-loan-take').scrollIntoViewIfNeeded();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/finance-mobile.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  assert.equal(await page.evaluate(() => workers.every(worker => worker.stopped)), true, 'closing releases the worker');
  await page.evaluate(() => qa.panel.show());
  await ready();
  await page.getByRole('button', { name: 'Back to town', exact: true }).click();
  assert.deepEqual(errors, []);
  console.log('PASS: worker calculations, focused sliders, coalesced quotes, persistent rows/buttons, stable loans/errors, retry, town switching, mobile');
} finally { await browser.close(); }
