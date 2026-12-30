// Game menu: stable feedback and confirmations, large city lists, and preserved action wiring.
// Needs the dev server (QA_URL). SHOT_DIR saves desktop and mobile screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import('playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const later = setTimeout, cancel = clearTimeout;
    window.statusTimers = [];
    window.setTimeout = (callback, delay, ...args) => {
      if (delay !== 3000) return later(callback, delay, ...args);
      const run = () => callback(...args), id = later(run, 1e7); statusTimers.push({ id, run, cleared: false }); return id;
    };
    window.clearTimeout = id => { const timer = statusTimers.find(timer => timer.id === id); if (timer) timer.cleared = true; cancel(id); };
  });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { GameMenu } from '/src/ui/GameMenu.ts';
    document.body.style.background = '#12231c';
    const calls = [], requests = [];
    let towns = ['Bloomford', 'Coinford'], exportReply;
    const record = name => () => calls.push(name);
    const callbacks = {
      onSave() { calls.push('save'); menu.showStatus('Game saved!'); }, onLoadCity: id => calls.push('load:' + id),
      onRestart: record('restart'), onEndGame: record('end'), onOptions: record('options'), onPlanTown: record('plan'),
      onIntroduction: record('introduction'), onStreetNames: record('street-names'), onGallery: record('gallery'), onInvite: record('invite'), onResume: record('resume'),
      onExportBackup() { calls.push('export-backup'); return new Promise((resolve, reject) => { exportReply = { resolve, reject }; }); },
      onImportBackup: text => calls.push('import-backup:' + text), pickNativeBackup: () => Promise.resolve('test-backup'),
      onExportCart: record('export-cart'), onImportCart: record('import-cart'),
      fetchCities: () => new Promise((resolve, reject) => requests.push({ resolve, reject })), getOwnTownNames: () => towns, onResetMap: record('reset'),
    };
    const menu = new GameMenu(document.getElementById('ui-root'), callbacks);
    window.qa = { menu, calls, requests, exported: fail => fail ? exportReply.reject(new Error('QA failure')) : exportReply.resolve(),
      towns: value => { towns = value; }, cities: count => Array.from({ length: count }, (_, i) => ({ id: 'city-' + i, name: i === 0 ? '<img src=x onerror=alert(1)>' : 'City ' + i, buildingCount: 100 + i, playerCount: i % 3, ownerName: 'Mayor' })),
    };
    menu.show();
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.locator('#menu-main-panel:visible').waitFor();
  const layout = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return { panel: rect('#menu-main-panel'), resume: rect('.game-menu-resume'), shortcuts: rect('.game-menu-sections'), danger: rect('.game-menu-departures'), status: rect('#menu-status'), footer: rect('#menu-main-panel footer') };
  });
  if (process.env.SHOT_DIR) { await mkdir(process.env.SHOT_DIR, { recursive: true }); await page.screenshot({ path: `${process.env.SHOT_DIR}/game-menu-desktop.png` }); }
  const initial = await layout();
  await page.getByRole('button', { name: 'Save Game', exact: true }).click();
  assert.equal(await page.locator('#menu-status').textContent(), 'Game saved!');
  assert.deepEqual(await layout(), initial, 'save feedback cannot resize the menu');
  await page.evaluate(() => qa.menu.showStatus('A long status message from a very busy town hall. '.repeat(20)));
  assert.deepEqual(await layout(), initial, 'long feedback stays in its reserved slot');
  await page.evaluate(() => { qa.menu.showStatus('Saved'); qa.menu.showStatus('Saved'); });
  assert.equal(await page.evaluate(() => statusTimers.at(-2).cleared), true, 'identical newer messages reset their expiry');
  await page.evaluate(() => statusTimers.at(-1).run());
  assert.deepEqual(await layout(), initial);

  await page.getByRole('button', { name: 'Restart City', exact: true }).click();
  assert.equal(await page.evaluate(() => qa.calls.includes('restart')), false);
  assert.deepEqual(await layout(), initial, 'restart confirmation cannot move buttons');
  await page.getByRole('button', { name: 'Confirm Restart', exact: true }).click();
  assert.equal(await page.evaluate(() => qa.calls.filter(call => call === 'restart').length), 1);
  await page.evaluate(() => qa.menu.show());
  await page.getByRole('button', { name: 'Exit to Earth', exact: true }).click();
  await page.getByRole('button', { name: 'Save Game', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Exit to Earth', exact: true }).isVisible(), true, 'other actions cancel a pending exit');
  assert.deepEqual(await layout(), initial);

  await page.getByRole('button', { name: 'Load City', exact: true }).click();
  const loadBounds = await page.locator('#menu-load-panel').boundingBox();
  await page.getByRole('button', { name: 'Back to menu', exact: true }).click();
  await page.evaluate(() => qa.requests[0].resolve(qa.cities(100)));
  assert.equal(await page.locator('.load-city-item').count(), 0, 'late load response cannot update an abandoned screen');
  await page.getByRole('button', { name: 'Load City', exact: true }).click();
  await page.evaluate(() => {
    window.loadFrames = 0;
    const tick = () => { loadFrames++; if (loadFrames < 180) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    qa.requests[1].resolve(qa.cities(1800));
  });
  await page.waitForFunction(() => document.querySelectorAll('.load-city-item').length === 1800 && document.querySelector('#load-city-list').getAttribute('aria-busy') === 'false');
  assert.ok(await page.evaluate(() => loadFrames > 10), 'large city libraries render across frames');
  assert.deepEqual(await page.locator('#menu-load-panel').boundingBox(), loadBounds, 'results keep the load window steady');
  assert.equal(await page.locator('.load-city-item').first().locator('img').count(), 1, 'city names remain plain text');
  await page.locator('.load-city-item').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => qa.calls.includes('load:city-0')), true, 'saved cities work from the keyboard');
  await page.evaluate(() => qa.menu.show());

  await page.getByRole('button', { name: 'Export Backup', exact: true }).click();
  await page.evaluate(() => document.querySelector('#menu-main-panel [data-action="export-backup"]').click());
  assert.equal(await page.evaluate(() => qa.calls.filter(call => call === 'export-backup').length), 1);
  assert.deepEqual(await layout(), initial, 'backup progress keeps icons and card geometry');
  await page.evaluate(() => qa.exported(true));
  await page.getByText('Could not export backup. Try again.', { exact: true }).waitFor();
  assert.deepEqual(await layout(), initial);
  await page.getByRole('button', { name: 'Import Backup', exact: true }).click();
  await page.waitForFunction(() => qa.calls.includes('import-backup:test-backup'));

  await page.getByRole('button', { name: 'Reset Map…', exact: true }).click();
  assert.match(await page.locator('#reset-towns').textContent(), /Bloomford, Coinford/);
  assert.equal(await page.evaluate(() => qa.calls.includes('reset')), false, 'opening the reset screen does not reset anything');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/game-menu-reset.png` });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.deepEqual(await layout(), initial);
  await page.evaluate(() => qa.towns([]));
  await page.getByRole('button', { name: 'Reset Map…', exact: true }).click();
  assert.equal(await page.locator('#menu-main-panel').isVisible(), true);
  await page.evaluate(() => qa.towns(['Bloomford']));
  await page.getByRole('button', { name: 'Reset Map…', exact: true }).click();
  await page.getByRole('button', { name: 'Delete All Towns', exact: true }).click();
  assert.equal(await page.evaluate(() => qa.calls.filter(call => call === 'reset').length), 1);

  for (const [name, action] of [['Town Planner', 'plan'], ['Play Introduction', 'introduction'], ['Options', 'options'], ['Street Atelier', 'street-names'], ['Model Gallery', 'gallery'], ['Invite Friends', 'invite'], ['Export Cart…', 'export-cart'], ['Import Cart…', 'import-cart']]) {
    await page.evaluate(() => qa.menu.show());
    await page.getByRole('button', { name, exact: true }).click();
    assert.equal(await page.evaluate(value => qa.calls.includes(value), action), true);
  }
  await page.evaluate(() => qa.menu.show());
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/game-menu-mobile.png` });
  await page.getByRole('button', { name: 'Reset Map…', exact: true }).scrollIntoViewIfNeeded();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.menu.isVisible()), false);
  await page.evaluate(() => qa.menu.show());
  await page.getByRole('button', { name: 'Resume Game', exact: true }).last().click();
  assert.equal(await page.evaluate(() => qa.calls.includes('resume')), true);
  await page.evaluate(() => qa.menu.dispose());
  assert.deepEqual(errors, []);
  console.log('PASS: stable save/status/confirmations, batched city libraries, stale loads, keyboard cities, backups, reset guards, action wiring, mobile');
} finally { await browser.close(); }
