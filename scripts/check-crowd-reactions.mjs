// Waves at and threatens a real pedestrian with real key presses, in the real game.
// With Vite running: node scripts/check-crowd-reactions.mjs
// Env: QA_URL (default http://127.0.0.1:5173), CHROME_PATH, QA_OUTPUT (a folder for screenshots).
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  await page.routeWebSocket('**', socket => socket.close());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      window.__crowdQA = {
        ready: () => !!gameClient,
        seed: async () => {
          const { CityRoom, createEmptyGrid } = await import('/@fs${root}/shared/src/index.ts');
          const city = new CityRoom('crowd-qa', 'Crowd QA', playerId, 'QA').state;
          city.grid = createEmptyGrid(); city.buildings = []; city.clock.speed = 1; city.resources.population = 1500;
          const put = (type, x, z, extra) => {
            const b = { id: type + x + '-' + z, type, position: { x, z }, placedBy: playerId, placedAt: 0, ...extra };
            city.buildings.push(b); Object.assign(city.grid[x][z], { buildingId: b.id });
          };
          for (let x = 14; x <= 36; x++) {
            put('road_street', x, 25);
            for (const z of [24, 26]) put(x % 3 ? 'zone_residential' : 'zone_commercial', x, z, { developmentLevel: 1, density: 'low' });
          }
          gameClient.callbacks.onCityState(city, []);
        },
        people: () => cityRenderer.walkers().length,
        start: () => exploreMode.start('walk', cityState, { x: 25.5, z: 25.2 }, { yaw: 0 }),
        // Stands the player a step in front of someone strolling, looking at them.
        meet: child => {
          const all = cityRenderer.walkers(), t = exploreMode.traveller;
          const w = all.find(w => w.presence >= 1 && !w.idle && !w.onRoad && !w.act && !!w.child === child
            && !all.some(o => o !== w && Math.hypot(o.x - w.x, o.z - w.z) < 0.4));
          if (!w) return false;
          t.x = w.x + w.fx * 0.2; t.z = w.z + w.fz * 0.2;
          t.yaw = t.heading = Math.atan2(w.fz, -w.fx);
          window.__met = w;
          return true;
        },
        met: () => ({ act: window.__met.act?.kind, idle: window.__met.idle, gesture: exploreMode.traveller.avatar.gestureKind,
          far: Math.hypot(window.__met.x - exploreMode.traveller.x, window.__met.z - exploreMode.traveller.z) }),
      };
    ` });
  });
  const shot = name => process.env.QA_OUTPUT ? page.screenshot({ path: `${process.env.QA_OUTPUT}/${name}.png` }) : null;
  await page.goto(`${process.env.QA_URL || 'http://127.0.0.1:5173'}?world=crowd-reactions-qa`);
  await page.waitForFunction(() => window.__crowdQA?.ready());
  await page.evaluate(() => window.__crowdQA.seed());
  await page.waitForFunction(() => window.__crowdQA.people() > 5);
  assert.ok(await page.evaluate(() => window.__crowdQA.start()), 'the trip starts');
  await page.waitForTimeout(4000);

  await page.waitForFunction(() => window.__crowdQA.meet(false));
  await page.keyboard.press('y');
  await page.waitForFunction(() => window.__crowdQA.met().act === 'greet' && window.__crowdQA.met().gesture === 'wave');
  await page.waitForTimeout(1300);
  assert.equal((await page.evaluate(() => window.__crowdQA.met())).idle, true, 'they stop to wave');
  await shot('wave');
  await page.waitForFunction(() => !window.__crowdQA.met().act);

  await page.waitForFunction(() => window.__crowdQA.meet(false));
  await page.keyboard.press('u');
  await page.waitForFunction(() => ['angry', 'flee'].includes(window.__crowdQA.met().act) && window.__crowdQA.met().gesture === 'threaten');
  await page.waitForTimeout(900);
  await shot('threaten');
  console.log('threatened:', (await page.evaluate(() => window.__crowdQA.met())).act);
  assert.deepEqual(errors, []);
  console.log('A pedestrian waves back, and minds being threatened.');
} finally {
  await browser.close();
}
