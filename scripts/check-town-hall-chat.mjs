// Drives the town hall chat with a scripted model: the mayor answers the player with a plan
// to approve, sets a goal and hires staff, and the new member answers within their department.
// Needs the game's dev server. SHOT=path saves a screenshot of the chat.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const shared = fileURLToPath(new URL('../shared/src/index.ts', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  const asked = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import { BuildingType, CityRoom, ZoneDensity, createEmptyGrid } from '/@fs${shared}';
    import { AgentPanel } from '/src/ui/AgentPanel.ts';
    import { CityChatPanel } from '/src/ui/CityChatPanel.ts';
    import { TownHalls } from '/src/agent/townHall.ts';
    import '/src/ui/styles/main.css';
    document.body.style.background = '#59796d';
    const room = new CityRoom('chat-qa', 'Chatham', 'p1', 'Player');
    room.state.grid = createEmptyGrid();
    room.state.buildings = [];
    room.state.resources.money = 5e9;
    room.unlimitedMoney = true;
    for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 30 }, BuildingType.ROAD_STREET, undefined, 'EW');
    for (let x = 20; x < 40; x++) room.placeBuilding('p1', { x, z: 29 }, BuildingType.ZONE_RESIDENTIAL, ZoneDensity.LOW);
    for (const b of room.state.buildings) delete b.construction;
    room.unlimitedMoney = false;
    const commands = [];
    const halls = new TownHalls();
    let badge = 0;
    const panel = new AgentPanel(document.getElementById('ui-root'), {
      ids: () => ['chat-qa'],
      state: () => room.state,
      command(id, op, args) {
        commands.push(op);
        if (op === 'maintain') return room.autoMaintain('p1', args.categories, Number(args.budget), args.modernize !== false, undefined, args.keepSolvent === true);
        if (op === 'tax') return room.setTaxRates(args.taxRates);
        return { success: false, error: 'unhandled ' + op };
      },
      unlimitedMoney: () => false,
    }, { currentCityId: () => 'chat-qa', onAutopilotChange() {}, toast() {}, onThinking: what => chat.setThinking(what) }, halls);
    const chat = new CityChatPanel(document.getElementById('ui-root'), halls, {
      currentTown: () => ({ id: 'chat-qa', name: 'Chatham' }),
      hasModel: () => panel.hasModel(),
      say: (id, text) => panel.say(id, text),
      settle: (id, message, accept) => panel.settle(id, message, accept),
      openMayor: () => panel.show(),
    }, { unread: count => { badge = count; }, shown() {} });
    window.qa = { panel, chat, halls, room, commands, badge: () => badge };
  ` }));
  await page.route('**/fake-llm/v1/chat/completions', async route => {
    const { messages } = route.request().postDataJSON();
    const [system, user] = messages.map(message => message.content);
    let content = 'ready';
    if (messages.length > 1) {
      asked.push({ system, user });
      content = /^You are .+, the mayor of Chatham/.test(system)
        ? JSON.stringify({
          thought: 'Clean growth it is. I will put it on the agenda, bring in a treasurer to watch the money, and get the power sorted first.',
          summary: 'Sets the agenda and powers the town', note: 'Check power again next turn',
          steps: [
            { op: 'goal', goal: 'Grow to 5,000 residents on clean power' },
            { op: 'hire', title: 'Treasurer', department: 'finance', brief: 'Keep income positive' },
            { op: 'maintain', categories: ['power'], budgetShare: 0.3, why: 'Homes have no power' },
          ],
        })
        : JSON.stringify({
          thought: 'Eight percent it is. Zoning is not mine to touch, but I will try.', summary: 'Lowers the residential tax',
          steps: [{ op: 'setTaxes', residential: 8 }, { op: 'zone', kind: 'residential', lots: 4, density: 'low' }],
        });
    }
    await route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ choices: [{ message: { content } }] }) });
  });
  const origin = new URL(process.env.QA_URL || 'http://localhost:5173/').origin;
  await page.addInitScript(server => {
    localStorage.removeItem('cityzen_town_hall:chat-qa');
    localStorage.setItem('cityzen_ai_mayor', JSON.stringify({ provider: 'server', serverUrl: server, serverModel: 'scripted' }));
  }, `${origin}/fake-llm/v1`);
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => window.qa);

  await page.evaluate(() => window.qa.chat.show());
  const chat = page.getByRole('complementary', { name: 'Town hall chat' });
  await chat.getByText(/is the mayor here/).waitFor();
  const message = chat.getByRole('textbox', { name: 'Message the town hall' });

  // Nobody answers until a model is loaded.
  await message.fill('hello?');
  await message.press('Enter');
  await chat.getByText(/Nobody is in: load a model/).waitFor();
  await chat.getByRole('button', { name: 'Load a model in AI mayor' }).click();
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.getByText('scripted is ready.').waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // The mayor answers with a thought and a plan that waits for the player.
  await message.fill('Grow the town and keep it clean');
  await message.press('Enter');
  await chat.getByText(/Clean growth it is/).waitFor({ timeout: 20000 });
  await chat.getByText('Hire a Treasurer for finance').waitFor();
  assert.equal(await page.evaluate(() => window.qa.commands.length), 0, 'nothing happens before the player agrees');
  await chat.getByRole('button', { name: 'Go ahead' }).click();
  await chat.getByText(/joined the town hall as Treasurer/).waitFor();
  await chat.getByText(/New goal g1 for/).waitFor();
  await chat.getByText('Agenda · 1 goal').waitFor();
  assert.deepEqual(await page.evaluate(() => window.qa.commands), ['maintain']);
  const admin = await page.evaluate(() => window.qa.halls.administration('chat-qa'));
  assert.equal(admin.staff.length, 1);
  assert.deepEqual(admin.mayor.notes, ['Check power again next turn']);
  assert.match((await chat.locator('.city-chat-people').innerText()).replace(/\s+/g, ' '), /· Mayor, .+ · Treasurer, you/);
  assert.match(asked[0].user, /GROUP CHAT \(latest last\)\n- Player: hello\?\n- Player: Grow the town and keep it clean/);

  // A message that names the new member is answered by them, within their department.
  await message.fill('Treasurer, set the residential tax to 8 and zone some homes');
  await message.press('Enter');
  await chat.getByText(/Eight percent it is/).waitFor({ timeout: 20000 });
  assert.match(asked[1].system, new RegExp(`^You are ${admin.staff[0].name}, Treasurer of Chatham`));
  assert.doesNotMatch(asked[1].system, /"op":"zone"/);
  assert.match(asked[1].user, /- g1 \(.+, open for 1 turn\): Grow to 5,000 residents on clean power/);
  assert.match(asked[1].user, /\[did: New goal g1/);
  await chat.getByRole('button', { name: 'Go ahead' }).click();
  await chat.getByText(/Taxes set to residential 8/).waitFor();
  await chat.getByText(/"zone" is not finance's to decide/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.qa.commands), ['maintain', 'tax']);
  assert.equal(await page.evaluate(() => window.qa.room.state.resources.taxRates?.residential ?? window.qa.room.state.resources.taxRate), 8);

  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  // Closed, the chat counts what the town hall says; reloaded, it remembers the town hall.
  await chat.getByRole('button', { name: 'Close chat' }).click();
  await page.evaluate(() => window.qa.halls.post('chat-qa', { from: 'mayor', name: 'Mayor', title: 'Mayor', text: 'One more thing.' }));
  assert.equal(await page.evaluate(() => window.qa.badge()), 1);
  await page.addInitScript(() => { /* keep what the first visit saved */ });
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cityzen_town_hall:chat-qa')));
  assert.equal(saved.administration.staff[0].title, 'Treasurer');
  assert.ok(saved.chat.length >= 8);
  assert.deepEqual(errors, []);
  console.log('ok');
} finally {
  await browser.close();
}
