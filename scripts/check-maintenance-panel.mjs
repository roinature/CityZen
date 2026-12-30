// Regression check for Auto Maintain's background previews and stable panel layout.
// Needs the dev server (QA_URL). SHOT_DIR saves desktop and mobile screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright-core');
const shared = fileURLToPath(new URL('../shared/src/index.ts', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(60_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Give the worker a reliably slow job, without slowing the UI thread.
  await page.route('**/maintenanceWorker.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      const handle = self.onmessage;
      self.onmessage = event => {
        const until = performance.now() + 600;
        while (performance.now() < until) {}
        handle(event);
      };
    ` });
  });
  await page.addInitScript(() => {
    window.workers = [];
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        this.requests = [];
        this.stopped = false;
        window.workers.push(this);
      }
      postMessage(message, ...args) { this.requests.push({ budget: message.options.budget, categories: message.options.categories }); return super.postMessage(message, ...args); }
      terminate() { this.stopped = true; return super.terminate(); }
    };
  });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { BuildingType, CityRoom, DEFAULT_TOWN } from '/@fs${shared}';
    import { MaintenancePanel } from '/src/ui/MaintenancePanel.ts';
    document.body.style.background = '#12231c';
    localStorage.removeItem('cityzen_maintenance_towns');
    const room = new CityRoom('maintenance-qa', 'Fixford', 'p1', 'Mayor');
    room.generateTown({ ...DEFAULT_TOWN, services: false, built: .5, seed: 5 });
    const homes = room.state.buildings.filter(b => b.type === BuildingType.ZONE_RESIDENTIAL && b.developmentLevel);
    room.state.resources.population = homes.length * 6;
    room.state.resources.zonePopulations = homes.map(b => ({ buildingId: b.id, population: 6, x: b.position.x, z: b.position.z }));
    room.state.resources.money = 5e9;
    const orders = [];
    let supplierCalls = 0;
    const panel = new MaintenancePanel(document.getElementById('ui-root'), async (...args) => { orders.push(args); });
    const show = (city = room.state, unlimited = false) => panel.show(city, unlimited, () => { supplierCalls++; return []; });
    window.qa = { panel, room, orders, show, supplierCalls: () => supplierCalls };
    show();
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.waitForFunction(() => window.qa && !document.querySelector('.maintenance-panel.is-loading'));
  assert.ok(Number(await page.locator('[data-total="jobs"]').textContent()) > 0, 'populated town needs work');
  assert.ok(await page.evaluate(() => workers.length > 0 && workers[0].requests.length > 0), 'preview used a worker');
  const measure = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return {
      panel: rect('.maintenance-panel'), cards: [...document.querySelectorAll('.maintenance-service')].map(el => { const r = el.getBoundingClientRect(); return [r.y, r.height]; }),
      scroll: document.querySelector('.town-planner-settings').scrollTop,
    };
  });
  if (process.env.SHOT_DIR) {
    await mkdir(process.env.SHOT_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/maintenance-desktop.png` });
  }
  const before = await measure();
  const preview = await page.locator('canvas[aria-label="Map of the planned work"]').evaluate(canvas => canvas.toDataURL());
  const requestCount = await page.evaluate(() => workers.reduce((n, worker) => n + worker.requests.length, 0));
  // A burst should produce one new survey, and checkbox changes must not move the rows.
  await page.evaluate(() => {
    document.querySelector('.town-planner-settings').scrollTop = 100;
    for (const category of ['police', 'fire', 'education']) document.querySelector(`[data-category="${category}"]`).click();
    window.framesDuringSurvey = 0;
    const tick = () => { if (document.querySelector('.maintenance-panel.is-loading')) { framesDuringSurvey++; requestAnimationFrame(tick); } };
    requestAnimationFrame(tick);
  });
  const whileLoading = await measure();
  assert.deepEqual(whileLoading.panel, before.panel, 'dialog does not resize when planning');
  assert.equal(whileLoading.scroll, 100, 'scroll position is preserved');
  assert.equal(await page.locator('canvas[aria-label="Map of the planned work"]').evaluate(canvas => canvas.toDataURL()), preview, 'last preview stays visible');
  assert.equal(await page.locator('#maintenance-build').isDisabled(), true, 'stale plan cannot be built');
  await page.waitForFunction(count => workers.reduce((n, worker) => n + worker.requests.length, 0) > count, requestCount);
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading'));
  assert.deepEqual(await measure(), whileLoading, 'results do not change row geometry or scroll');
  assert.ok(await page.evaluate(() => framesDuringSurvey > 10), 'the page keeps animating during the slow survey');
  assert.equal(await page.evaluate(() => qa.supplierCalls()), 1, 'supplier lookup is cached across checkbox changes');
  const added = await page.evaluate(count => workers.reduce((n, worker) => n + worker.requests.length, 0) - count, requestCount);
  assert.ok(added <= 2, 'rapid changes coalesce (at most one budgeted plan plus full estimate)');

  // Cancel an in-flight survey and change town: obsolete work must stop and never overwrite it.
  const beforeCancel = await page.evaluate(() => workers.reduce((n, worker) => n + worker.requests.length, 0));
  await page.evaluate(() => document.querySelector('[data-category="power"]').click());
  await page.waitForFunction(count => workers.reduce((n, worker) => n + worker.requests.length, 0) > count, beforeCancel);
  const active = await page.evaluate(() => workers.length - 1);
  await page.evaluate(() => qa.show({ ...qa.room.state, id: 'other-town', name: 'Newford' }));
  assert.equal(await page.evaluate(index => workers[index].stopped, active), true, 'previous town survey is terminated');
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading'));
  assert.equal(await page.locator('.maintenance-town').textContent(), 'Newford');

  // Worker failure is recoverable and cannot enable building with stale data.
  const beforeFailure = await page.evaluate(() => workers.reduce((n, worker) => n + worker.requests.length, 0));
  await page.evaluate(() => {
    document.querySelector('[data-category="power"]').click();
  });
  await page.waitForFunction(count => workers.reduce((n, worker) => n + worker.requests.length, 0) > count, beforeFailure);
  await page.evaluate(() => workers.at(-1).dispatchEvent(new ErrorEvent('error', { message: 'Deliberate QA worker failure' })));
  await page.locator('#maintenance-retry:visible').waitFor();
  assert.equal(await page.locator('#maintenance-build').isDisabled(), true);
  await page.locator('#maintenance-retry').click();
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading') && document.querySelector('#maintenance-retry').hidden);
  await page.locator('#maintenance-automatic').check();
  assert.equal(await page.evaluate(() => qa.panel.getAutomatic(false)['other-town'].categories.includes('power')), false);
  await page.locator('#maintenance-build').click();
  await page.waitForFunction(() => qa.orders.length === 1);
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  assert.ok(await page.evaluate(() => workers.every(worker => worker.stopped)), 'closing releases every preview worker');

  await page.evaluate(() => qa.show());
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading'));
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'mobile has no horizontal overflow');
  await page.locator('.maintenance-service').last().scrollIntoViewIfNeeded();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/maintenance-mobile.png` });
  await page.locator('.maintenance-work-order summary').click();
  assert.equal(await page.getByRole('region', { name: 'Full work order' }).isVisible(), true, 'full descriptions remain available on mobile');
  // A constrained budget makes the second, unlimited estimate use the worker too.
  await page.setViewportSize({ width: 1440, height: 1000 });
  const beforeBudget = await page.evaluate(() => workers.reduce((n, worker) => n + worker.requests.length, 0));
  await page.evaluate(() => { qa.room.state.resources.money = 2e6; qa.show(); });
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading'));
  const budgetRequests = await page.evaluate(count => workers.flatMap(worker => worker.requests).slice(count).map(request => request.budget), beforeBudget);
  assert.equal(budgetRequests.length, 2, 'budgeted plan and unlimited estimate both ran');
  assert.equal(budgetRequests[1], Infinity, 'full estimate ran in the worker');
  await page.evaluate(() => {
    for (const box of document.querySelectorAll('[data-category]:checked')) box.click();
  });
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading'));
  assert.equal(await page.locator('[data-total="jobs"]').textContent(), '0');
  assert.equal(await page.locator('#maintenance-build').isDisabled(), true, 'no selected work cannot be built');
  await page.evaluate(() => qa.show(qa.room.state, true));
  await page.waitForFunction(() => !document.querySelector('.maintenance-panel.is-loading'));
  assert.equal(await page.locator('#maintenance-budget-row').isVisible(), false, 'unlimited mode hides budget control');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  assert.deepEqual(errors, []);
  console.log('PASS: worker previews, responsive frames, debounce, stable rows/scroll, cancellation, retry, town settings, build, mobile');
} finally {
  await browser.close();
}
