// Exercises the AI mayor with a delayed, scripted model and the real survey worker.
// Needs the dev server (QA_URL). SHOT_DIR saves desktop, plan and mobile screenshots.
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
  const origin = new URL(process.env.QA_URL || 'http://localhost:5173/').origin;
  let failNext = false;
  let plans = 0;
  await page.route('**/mayor-qa/v1/chat/completions', async route => {
    const { messages } = route.request().postDataJSON();
    await new Promise(resolve => setTimeout(resolve, 500));
    if (failNext) {
      failNext = false;
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { message: 'A deliberately long connection error. '.repeat(15) } }) });
      return;
    }
    const content = messages.length === 1 ? 'ready' : JSON.stringify({
      summary: 'A measured plan for a town with opinions. '.repeat(10),
      thought: 'Let us give the budget a little breathing room.',
      steps: Array.from({ length: 8 }, (_, i) => ({ op: 'setTaxes', residential: 8 + i % 3, why: `Budget adjustment ${i + 1}. Keep services funded and the townspeople reasonably cheerful.` })),
    });
    if (messages.length > 1) plans++;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content } }] }) });
  });
  await page.route('**/maintenanceWorker.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      const handle = self.onmessage;
      self.onmessage = event => { const until = performance.now() + 600; while (performance.now() < until) {} handle(event); };
    ` });
  });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { BuildingType, CityRoom, ZoneDensity, createEmptyGrid } from '/@fs${shared}';
    import { AgentPanel } from '/src/ui/AgentPanel.ts';
    import { TownHalls } from '/src/agent/townHall.ts';
    document.body.style.background = '#12231c';
    localStorage.setItem('cityzen_ai_mayor', JSON.stringify({ provider: 'server', serverUrl: ${JSON.stringify(`${origin}/mayor-qa/v1`)}, serverModel: 'Civic Genius', autoLoad: false }));
    const room = new CityRoom('mayor-panel-qa', 'Brightford', 'p1', 'Mayor');
    room.state.grid = createEmptyGrid(); room.state.buildings = []; room.state.clock.speed = 0;
    room.state.resources.money = 5e9;
    room.unlimitedMoney = true;
    for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ROAD_STREET, undefined, 'EW');
    for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 29 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    for (const b of room.state.buildings) delete b.construction;
    room.unlimitedMoney = false;
    const halls = new TownHalls();
    const commands = [];
    let stateReads = 0;
    const panel = new AgentPanel(document.getElementById('ui-root'), {
      ids: () => [room.state.id], state: () => { stateReads++; return room.state; }, unlimitedMoney: () => false,
      command(id, op, args) { commands.push(op); return op === 'tax' ? room.setTaxRates(args.taxRates) : { success: false, error: 'Not a QA command' }; },
    }, { currentCityId: () => room.state.id, onAutopilotChange() {}, toast() {} }, halls);
    window.qa = { panel, room, commands, stateReads: () => stateReads,
      addLog: text => panel.addLog({ at: Date.now(), cityName: 'Brightford', ok: true, text }),
      status: (text, busy) => panel.setStatus(text, busy),
    };
    panel.show();
  ` }));
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => window.qa);
  const measure = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return {
      panel: rect('.ai-mayor-game'), desk: rect('.ai-desk'), mode: rect('.ai-mode'), activity: rect('.ai-activity'),
      provider: rect('.ai-provider-fields'), status: rect('#ai-status'),
      leftScroll: document.querySelector('.ai-mayor-column').scrollTop, rightScroll: document.querySelector('.town-planner-settings').scrollTop,
    };
  });
  if (process.env.SHOT_DIR) {
    await mkdir(process.env.SHOT_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/ai-mayor-desktop.png` });
  }
  const before = await measure();
  await page.locator('#ai-provider').selectOption('webgpu');
  assert.deepEqual(await measure(), before, 'provider fields have a steady slot');
  await page.locator('#ai-provider').selectOption('server');
  const stateReads = await page.evaluate(() => qa.stateReads());
  await page.evaluate(() => {
    for (let i = 0; i < 20; i++) document.querySelector('[data-limit="keepSolvent"]').click();
    const range = document.querySelector('#ai-spend'); range.value = '65'; range.dispatchEvent(new Event('input'));
    for (const category of ['allowTaxes', 'allowLoans']) { const box = document.querySelector(`[data-limit="${category}"]`); if (!box.checked) box.click(); }
  });
  assert.deepEqual(await measure(), before, 'limits and sliders do not move the layout');
  assert.equal(await page.locator('#ai-api').textContent(), '', 'hidden API reference stays unbuilt');
  assert.equal(await page.evaluate(() => qa.stateReads()), stateReads, 'control edits do not rebuild town rules');
  await page.getByRole('button', { name: 'Green city', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Green city', exact: true }).getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#ai-instructions').inputValue(), /clean power/);
  await page.locator('#ai-auto-load').check();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  assert.equal(await page.locator('#ai-provider').isDisabled(), true, 'connection settings stay consistent during loading');
  assert.deepEqual(await measure(), before, 'loading does not resize the panel');
  await page.getByText('Civic Genius is ready.', { exact: true }).waitFor();
  assert.deepEqual(await measure(), before, 'loaded status does not resize the panel');

  await page.evaluate(() => {
    document.querySelector('.ai-mayor-column').scrollTop = 20;
    document.querySelector('.town-planner-settings').scrollTop = 180;
    window.framesWhileThinking = 0;
  });
  const thinkingLayout = await measure();
  await page.locator('#ai-ask').click();
  assert.equal(await page.locator('#ai-ask').isDisabled(), true, 'the first busy event immediately locks duplicate requests');
  await page.evaluate(() => {
    const tick = () => { if (document.querySelector('#ai-plan').getAttribute('aria-busy') === 'true') { framesWhileThinking++; requestAnimationFrame(tick); } };
    requestAnimationFrame(tick);
  });
  await page.waitForFunction(() => !document.querySelector('#ai-apply').disabled);
  assert.equal(plans, 1);
  assert.ok(await page.evaluate(() => framesWhileThinking > 10), 'the UI keeps animating during survey and model response');
  assert.deepEqual(await measure(), thinkingLayout, 'a long plan does not resize the desk or force either column to scroll');
  assert.equal(await page.locator('#ai-plan .ai-steps li').count(), 8);
  assert.equal(await page.evaluate(() => qa.commands.length), 0, 'advisor does nothing without approval');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/ai-mayor-plan.png` });

  // Preserve the same activity entry while new ones arrive, including at the 60-entry cap.
  await page.evaluate(() => {
    for (let i = 0; i < 60; i++) qa.addLog(`Work order ${i}. A reasonably long update about the town and its increasingly demanding residents.`);
    const log = document.querySelector('#ai-log'); log.scrollTop = 150;
    const first = [...log.children].find(item => item.getBoundingClientRect().top >= log.getBoundingClientRect().top);
    window.anchor = { node: first, y: first.getBoundingClientRect().top };
    qa.addLog('A fresh update should leave the earlier update right where the player was reading it.');
  });
  assert.ok(await page.evaluate(() => Math.abs(anchor.node.getBoundingClientRect().top - anchor.y) < 1), 'new activity does not move the reading position');
  assert.equal(await page.locator('#ai-log li').count(), 60);
  await page.locator('#ai-apply').click();
  await page.waitForFunction(() => qa.commands.length === 8);
  assert.equal(await page.locator('#ai-apply').isDisabled(), true);

  await page.locator('#ai-rules summary').click();
  await page.waitForFunction(() => document.querySelector('#ai-api').textContent.length > 1000);
  await page.locator('#ai-rules summary').click();
  await page.evaluate(() => document.querySelector('.town-planner-settings').scrollTop = 0);
  const readyLayout = await measure();
  failNext = true;
  await page.getByRole('button', { name: 'Reload model', exact: true }).click();
  await page.getByText(/Could not load the model:/).waitFor();
  assert.deepEqual(await measure(), readyLayout, 'a long connection error stays within the status slot');
  assert.equal(await page.locator('#ai-ask').isDisabled(), true);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByText('Civic Genius is ready.', { exact: true }).waitFor();
  await page.locator('input[name="ai-mode"][value="autopilot"]').check();
  assert.equal(await page.evaluate(() => qa.panel.isAutopilot()), true);
  await page.locator('input[name="ai-mode"][value="advisor"]').check();
  assert.equal(await page.evaluate(() => qa.panel.isAutopilot()), false);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no mobile horizontal overflow');
  await page.locator('[data-limit="allowLoans"]').scrollIntoViewIfNeeded();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/ai-mayor-mobile.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  await page.evaluate(() => qa.panel.show());
  await page.locator('#ai-dismiss').click();
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  await page.evaluate(() => qa.panel.dispose());
  assert.deepEqual(errors, []);
  console.log('PASS: stable providers/status/controls/plans, lazy rules, responsive thinking, approval, log anchoring, reconnect, modes, mobile');
} finally { await browser.close(); }
