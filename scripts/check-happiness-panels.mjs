// Happiness advisor and City Needs: stable live updates, background surveys, and migration timers.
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
    const NativeWorker = Worker, later = setTimeout, cancel = clearTimeout;
    window.workers = []; window.migrationTimers = [];
    window.Worker = class extends NativeWorker {
      constructor(...args) { super(...args); this.requests = []; this.stopped = false; workers.push(this); }
      postMessage(data, ...args) { this.requests.push({ id: data.id, cityId: data.city.id, zone: data.zone }); return super.postMessage(data, ...args); }
      terminate() { this.stopped = true; return super.terminate(); }
    };
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 5000) return later(callback, delay, ...args);
      const run = () => callback(...args), id = later(run, 1e7);
      migrationTimers.push({ id, run, cleared: false }); return id;
    };
    window.clearTimeout = id => { const timer = migrationTimers.find(timer => timer.id === id); if (timer) timer.cleared = true; cancel(id); };
  });
  await page.route('**/advisorWorker.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      const handle = self.onmessage;
      self.onmessage = event => { const until = performance.now() + 350; while (performance.now() < until) {} handle(event); };
    ` });
  });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { CityRoom, DEFAULT_TOWN, createDefaultMaslow } from '/@fs${shared}';
    import { CityAdvisor } from '/src/ui/CityAdvisor.ts';
    import { MaslowPanel } from '/src/ui/MaslowPanel.ts';
    document.body.style.background = '#12231c';
    const room = new CityRoom('mood-panel-qa', 'Bloomford', 'p1', 'Mayor');
    room.generateTown({ ...DEFAULT_TOWN, services: false, built: .5, seed: 5 });
    room.state.resources.population = 1200; room.state.resources.happiness = 37; room.state.resources.money = 70e6;
    const summary = { total: 1200, children: 200, teens: 150, youngAdults: 250, adults: 450, elders: 150, averageHappiness: 37,
      averageMaslow: { ...createDefaultMaslow(), physiological: 32, safety: 41, love_belonging: 61, esteem: 50, cognitive: 71, aesthetic: 63, self_actualization: 35 } };
    room.state.resources.populationSummary = summary;
    const actions = [];
    const needs = new MaslowPanel(document.getElementById('ui-root')); needs.update(summary);
    const advisor = new CityAdvisor(document.getElementById('ui-root'), action => { actions.push(action); if (action.kind === 'needs') needs.show(); });
    window.qa = { room, summary, needs, advisor, actions };
    advisor.show(room.state);
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  const ready = () => page.getByText('Town report', { exact: true }).waitFor();
  const flush = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await ready();
  const advisorLayout = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return { panel: rect('.advisor-game'), overview: rect('.advisor-overview'), list: rect('.advisor-recommendations'), pause: rect('.advisor-pause-slot'), footer: rect('.advisor-game footer'), scroll: document.querySelector('.advisor-recommendations').scrollTop };
  });
  if (process.env.SHOT_DIR) { await mkdir(process.env.SHOT_DIR, { recursive: true }); await page.screenshot({ path: `${process.env.SHOT_DIR}/happiness-desktop.png` }); }
  const initial = await advisorLayout();
  const first = page.locator('.advisor-recommendations button').first();
  await first.focus();
  await page.evaluate(() => { window.keptCard = document.querySelector('.advisor-recommendations li'); window.keptAction = document.activeElement; window.surveyFrames = 0; const tick = () => { surveyFrames++; if (surveyFrames < 180) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  const requestCount = await page.evaluate(() => workers.at(-1).requests.length);
  await page.evaluate(() => { for (let i = 0; i < 25; i++) { qa.room.state.resources.money++; qa.advisor.update(qa.room.state); } });
  await ready();
  assert.ok(await page.evaluate(() => surveyFrames > 10), 'the page animates during a slow service survey');
  assert.equal(await page.evaluate(() => workers.at(-1).requests.length), requestCount + 1, 'bursts coalesce into one survey');
  assert.equal(await page.evaluate(() => keptCard.isConnected && keptAction === document.activeElement), true, 'recommendations and keyboard focus survive live updates');
  assert.deepEqual(await advisorLayout(), initial);
  await page.evaluate(() => { qa.room.state.clock.speed = 0; qa.advisor.update(qa.room.state); });
  await ready();
  assert.deepEqual(await advisorLayout(), initial, 'pause notice has a reserved slot');
  await page.evaluate(() => { qa.room.state.clock.speed = 1; qa.room.state.resources.happiness = 88; qa.advisor.update(qa.room.state); });
  await ready();
  assert.deepEqual(await advisorLayout(), initial, 'new happiness and recommendations keep the window steady');

  // Continuous simulation updates must not starve a slower survey of results.
  await page.evaluate(() => {
    qa.advisor.hide(); qa.room.state.resources.happiness = 37; qa.advisor.show(qa.room.state);
    window.liveTicks = setInterval(() => { qa.room.state.resources.money++; qa.advisor.update(qa.room.state); }, 40);
  });
  await page.waitForFunction(() => document.querySelector('.advisor-recommendations li:not(.advisor-empty)'));
  await page.evaluate(() => clearInterval(liveTicks));
  await ready();
  await page.evaluate(() => qa.advisor.update(qa.room.state));
  await page.waitForFunction(() => document.querySelector('.advisor-recommendations').getAttribute('aria-busy') === 'true');
  await page.evaluate(() => qa.advisor.show({ ...qa.room.state, id: 'other-mood-town', name: 'New Bloomford', resources: { ...qa.room.state.resources, population: 0 } }));
  await ready();
  assert.equal(await page.locator('.advisor-recommendations .advisor-empty').count(), 1, 'old-town recommendations cannot overwrite the empty town');
  assert.equal(await page.evaluate(() => workers.slice(0, -1).every(worker => worker.stopped)), true);
  await page.evaluate(() => qa.advisor.show(qa.room.state, 'residential'));
  await ready();
  assert.match(await page.locator('#city-advisor-title').textContent(), /Residential Demand Advisor/);
  await page.evaluate(() => workers.at(-1).dispatchEvent(new ErrorEvent('error', { message: 'Deliberate QA survey failure' })));
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await ready();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/happiness-mobile.png` });
  await page.getByRole('button', { name: 'Open City Needs', exact: true }).last().click();
  assert.equal(await page.evaluate(() => qa.advisor.isOpen()), false);
  assert.equal(await page.evaluate(() => workers.every(worker => worker.stopped)), true, 'closing releases the advisor worker');

  await page.setViewportSize({ width: 1440, height: 1000 });
  const needsLayout = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return { panel: rect('.maslow-game'), body: rect('.maslow-body'), notice: rect('.maslow-migration'), footer: rect('.maslow-game footer'), rows: [...document.querySelectorAll('.maslow-row')].map(el => el.getBoundingClientRect().height) };
  });
  const needsInitial = await needsLayout();
  assert.equal(await page.getByRole('meter').count(), 7);
  await page.evaluate(() => { window.keptNeed = document.querySelector('[data-need="safety"]'); window.needChanges = 0; new MutationObserver(records => needChanges += records.filter(record => record.type === 'childList').length).observe(document.querySelector('.maslow-body'), { childList: true }); });
  await page.evaluate(() => {
    for (let i = 0; i < 100; i++) { qa.summary.averageMaslow.safety = i; qa.summary.averageHappiness = i; qa.needs.update(qa.summary); }
  });
  await flush();
  assert.equal(await page.evaluate(() => keptNeed.isConnected && needChanges === 0), true, 'need rows are never rebuilt');
  assert.equal(await page.getByRole('meter', { name: 'Safety', exact: true }).getAttribute('aria-valuenow'), '99');
  assert.deepEqual(await needsLayout(), needsInitial);
  await page.evaluate(() => qa.needs.showMigrationWarning(40, 'out', 'A neighbouring town with a very long and rather self-important name. '.repeat(8)));
  assert.deepEqual(await needsLayout(), needsInitial, 'long migration alerts cannot resize the panel');
  await page.evaluate(() => qa.needs.showMigrationWarning(12, 'in', 'Newford'));
  assert.equal(await page.evaluate(() => migrationTimers.at(-2).cleared), true, 'a newer notice cancels the previous expiry timer');
  assert.match(await page.locator('.maslow-migration').textContent(), /12 people arriving from Newford/);
  await page.evaluate(() => migrationTimers.at(-1).run());
  assert.deepEqual(await needsLayout(), needsInitial, 'expired migration notice keeps its space');
  await page.evaluate(() => qa.needs.update(null));
  await flush();
  assert.equal(await page.locator('.maslow-score').textContent(), '—');
  assert.equal(await page.getByRole('meter', { name: 'Safety', exact: true }).getAttribute('aria-valuenow'), null);
  assert.deepEqual(await needsLayout(), needsInitial, 'empty towns show no invented scores or size change');
  await page.evaluate(() => { qa.summary.averageMaslow.safety = 41; qa.summary.averageHappiness = 37; qa.needs.update(qa.summary); });
  await flush();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/needs-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-need="self_actualization"]').scrollIntoViewIfNeeded();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/needs-mobile.png` });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.needs.isVisible()), false);
  await page.evaluate(() => { qa.advisor.dispose(); qa.needs.dispose(); });
  assert.deepEqual(errors, []);
  console.log('PASS: background advice, coalescing, continuous ticks, stable focus/layout/needs, stale-town cancellation, demand mode, retry, migration expiry, mobile');
} finally { await browser.close(); }
