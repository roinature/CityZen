// Stable layout, incremental rendering, and scrolling checks for town hall chat.
// Needs the dev server (QA_URL). SHOT_DIR saves desktop and mobile screenshots.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright-core');
const shared = fileURLToPath(new URL('../shared/src/index.ts', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { applyOfficeStep } from '/@fs${shared}';
    import { TownHalls } from '/src/agent/townHall.ts';
    import { CityChatPanel } from '/src/ui/CityChatPanel.ts';
    document.body.style.background = '#59796d';
    const halls = new TownHalls();
    let town = { id: 'chat-panel-qa', name: 'Brightford' }, model = true, unread = 0, mayorOpens = 0;
    const approvals = [], places = [];
    const post = (text, extra = {}) => halls.post(town.id, { from: 'mayor', name: 'Mayor Fern', title: 'Mayor', text, ...extra });
    const panel = new CityChatPanel(document.getElementById('ui-root'), halls, {
      currentTown: () => town, hasModel: () => model,
      say(id, text) {
        halls.post(id, { from: 'player', name: 'You', text });
        panel.setThinking('The mayor is giving your strongly worded opinion some thought…');
        setTimeout(() => { post('Noted. The paperwork has acquired a sticky note.'); panel.setThinking(null); }, 650);
      },
      settle(id, messageId, accept) {
        approvals.push({ id, messageId, accept });
        const message = halls.chat(id).find(message => message.id === messageId);
        delete message.pending;
        if (accept) message.results = [{ ok: true, text: 'The plan was approved. The paperwork is delighted.' }];
        halls.changed(id);
      },
      openMayor: () => mayorOpens++, show: (x, z) => places.push([x, z]),
    }, { unread: count => unread = count, shown() {} });
    const bubble = panel.bubble.bind(panel);
    let built = 0;
    panel.bubble = (...args) => { built++; return bubble(...args); };
    window.qa = {
      panel, halls, post, approvals, places, built: () => built, resetBuilt: () => { built = 0; }, unread: () => unread, mayorOpens: () => mayorOpens,
      model: value => { model = value; panel.refresh(); }, town: value => { town = value; panel.refresh(); },
      seed: count => { for (let i = 0; i < count; i++) post('Town hall update ' + i + ': The residents have opinions about the budget, the parks, and whose turn it is to make the tea.'); },
      goal: () => { const admin = halls.administration(town.id); applyOfficeStep(admin, admin.mayor, { op: 'goal', goal: 'Reach 5,000 residents without upsetting the ducks' }); halls.changed(town.id); },
      pending: () => post('A modest proposal. The ducks have been consulted.', { pending: { summary: 'A modest proposal', steps: [{ op: 'setTaxes', residential: 8 }] } }),
    };
    panel.show();
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.waitForFunction(() => window.qa);
  const geometry = () => page.evaluate(() => {
    const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    return { panel: rect('.city-chat'), header: rect('.city-chat header'), stream: rect('.city-chat-stream'), status: rect('.city-chat-status'), form: rect('.city-chat form') };
  });
  const flush = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (process.env.SHOT_DIR) {
    await mkdir(process.env.SHOT_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/town-chat-empty.png` });
  }
  const initial = await geometry();
  await page.evaluate(() => qa.seed(120));
  await page.waitForFunction(() => document.querySelectorAll('[data-message-id]').length === 120);
  assert.deepEqual(await geometry(), initial, 'history growth does not resize the panel');
  await page.evaluate(() => {
    const list = document.querySelector('.city-chat-messages');
    list.scrollTop = list.children[55].offsetTop - 20;
    const first = [...list.children].find(node => node.getBoundingClientRect().bottom > list.getBoundingClientRect().top);
    window.anchor = { node: first, y: first.getBoundingClientRect().top };
    window.keptNode = list.children[70];
    window.oldScroll = list.scrollTop;
  });
  await flush();
  await page.evaluate(() => qa.panel.setThinking('A long and unusually detailed typing update from a very busy town hall. '.repeat(6)));
  assert.deepEqual(await geometry(), initial, 'typing occupies reserved space');
  assert.equal(await page.evaluate(() => document.querySelector('.city-chat-messages').scrollTop), await page.evaluate(() => oldScroll), 'typing does not force a scroll');
  await page.evaluate(() => qa.panel.setThinking(null));
  await page.evaluate(() => qa.model(false));
  await flush();
  assert.deepEqual(await geometry(), initial, 'missing-model hint does not squeeze history');
  await page.evaluate(() => qa.model(true));
  await flush();

  await page.evaluate(() => { qa.resetBuilt(); for (let i = 0; i < 20; i++) qa.post('Fresh update ' + i + ': The committee has formed a subcommittee.'); });
  await page.waitForFunction(() => document.querySelectorAll('[data-message-id]').length === 140);
  assert.equal(await page.evaluate(() => qa.built()), 20, 'a burst builds only the 20 new bubbles');
  assert.equal(await page.evaluate(() => keptNode.isConnected), true, 'unchanged message nodes survive');
  assert.ok(await page.evaluate(() => Math.abs(anchor.node.getBoundingClientRect().top - anchor.y) < 1), 'new messages preserve the reading anchor');
  await page.getByRole('button', { name: '20 new messages ↓', exact: true }).waitFor();
  await page.evaluate(() => { qa.resetBuilt(); for (let i = 0; i < 25; i++) qa.post('More committee news ' + i + '.'); });
  await page.waitForFunction(() => document.querySelector('[data-message-id="165"]'));
  assert.equal(await page.locator('[data-message-id]').count(), 150);
  assert.equal(await page.evaluate(() => qa.built()), 25, 'history cap does not rebuild retained messages');
  assert.ok(await page.evaluate(() => Math.abs(anchor.node.getBoundingClientRect().top - anchor.y) < 1), 'history pruning preserves a retained reading anchor');

  // Results added above the reader replace one bubble and preserve the visible message.
  await page.evaluate(() => { qa.resetBuilt(); const message = qa.halls.chat('chat-panel-qa').find(m => m.id === 40); message.results = [{ ok: true, text: 'An unusually long work order. '.repeat(30) }]; qa.halls.changed('chat-panel-qa'); });
  await flush();
  assert.equal(await page.evaluate(() => qa.built()), 1);
  assert.ok(await page.evaluate(() => Math.abs(anchor.node.getBoundingClientRect().top - anchor.y) < 1), 'an edited bubble above the viewport does not move the reader');
  await page.locator('.city-chat-latest').click();
  assert.equal(await page.locator('.city-chat-latest').isVisible(), false);

  // New goals and members keep their fixed strips; opening the agenda is an explicit resize.
  await page.evaluate(() => qa.goal());
  await flush();
  assert.deepEqual(await geometry(), initial, 'new agenda goal does not resize the closed strip');
  await page.locator('.city-chat-agenda summary').click();
  const openAgenda = await geometry();
  await page.evaluate(() => qa.goal());
  await flush();
  assert.deepEqual(await geometry(), openAgenda, 'more goals stay in the open agenda viewport');
  await page.locator('.city-chat-agenda summary').click();

  await page.evaluate(() => qa.pending());
  await page.getByRole('button', { name: 'Go ahead', exact: true }).click();
  await page.evaluate(() => document.querySelector('[data-settle="yes"]')?.click());
  await page.waitForFunction(() => qa.approvals.length === 1 && !document.querySelector('[data-settle]'));
  assert.equal(await page.evaluate(() => qa.approvals[0].accept), true, 'approval fires once');
  await page.evaluate(() => qa.pending());
  await page.getByRole('button', { name: 'Not now', exact: true }).click();
  await page.waitForFunction(() => qa.approvals.length === 2 && !document.querySelector('[data-settle]'));
  assert.equal(await page.evaluate(() => qa.approvals[1].accept), false);

  await page.evaluate(() => qa.post('The place you asked about.', { results: [{ ok: true, text: 'Found the clinic', places: [{ name: 'Clinic', at: { x: 12, z: 25 } }] }] }));
  await page.locator('[data-show-x="12"][data-show-z="25"]').click();
  assert.deepEqual(await page.evaluate(() => qa.places), [[12, 25]]);
  const input = page.getByRole('textbox', { name: 'Message the town hall' });
  await input.fill('Please consider the ducks.\nThey have strong opinions.');
  assert.deepEqual(await geometry(), initial, 'multiline composition does not resize history');
  await page.evaluate(() => { window.replyFrames = 0; const tick = () => { replyFrames++; if (replyFrames < 120) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await input.press('Enter');
  await page.getByText('Noted. The paperwork has acquired a sticky note.', { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => replyFrames > 10), 'the conversation stays responsive while waiting for a reply');
  assert.equal(await input.inputValue(), '');
  await input.fill('A draft worth keeping.');
  await page.evaluate(() => qa.post('One more incoming message.'));
  await flush();
  assert.equal(await input.inputValue(), 'A draft worth keeping.');
  assert.equal(await input.evaluate(el => document.activeElement === el), true, 'incoming messages keep composer focus');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/town-chat-desktop.png` });

  await page.getByRole('button', { name: 'Close chat', exact: true }).click();
  await page.evaluate(() => qa.post('One update while the chat is closed.'));
  assert.equal(await page.evaluate(() => qa.unread()), 1);
  await page.evaluate(() => qa.panel.show());
  assert.equal(await page.evaluate(() => qa.unread()), 0);
  await page.getByRole('button', { name: 'Open AI mayor', exact: true }).click();
  assert.equal(await page.evaluate(() => qa.mayorOpens()), 1);
  await page.evaluate(() => qa.town(null));
  await flush();
  assert.equal(await input.isDisabled(), true);
  assert.deepEqual(await geometry(), initial, 'no-town state reserves the same composer');
  await page.evaluate(() => qa.town({ id: 'other-chat-qa', name: 'Newford with a very long and self-important town name' }));
  await flush();
  assert.equal(await input.inputValue(), '', 'town switch clears the previous town draft');
  assert.equal(await page.locator('[data-message-id]').count(), 0, 'old town history is cleared');
  await page.evaluate(() => { qa.post('Welcome to Newford. There will be paperwork.'); qa.pending(); });
  await flush();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/town-chat-mobile.png` });
  await page.setViewportSize({ width: 740, height: 500 });
  assert.ok(await page.locator('.city-chat').evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'short viewports keep chat within the screen');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => qa.panel.isVisible()), false);
  await page.evaluate(() => qa.panel.dispose());
  assert.equal(await page.locator('.city-chat').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: incremental bursts, reading anchors, history cap, stable typing/goals/composer, approvals, map links, replies, unread, towns, mobile');
} finally { await browser.close(); }
