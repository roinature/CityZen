// An officer shoots the player: a flinch, then the fall, the fade and the hospital, in the real game.
// With Vite running: node scripts/check-player-hurt.mjs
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
      window.__hurtQA = {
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
        start: () => exploreMode.start('walk', cityState, { x: 25.5, z: 25.2 }, { yaw: 0 }),
        ready2: () => exploreMode.traveller?.avatar?.figure,
        officer: () => {
          const t = exploreMode.traveller, p = exploreMode.pursuit;
          t.x = 25.5; t.z = 25.5; t.yaw = t.heading = Math.PI / 2;
          p.officers.length = 0; // Afresh, and from far enough off to shoot before he can make an arrest.
          for (let i = 0; i < 4; i++) exploreMode.wanted.crime();
          p.random = () => 0.3; // Every shot at this range hits.
          window.__officer = p.spawn(27, 25.5, Math.PI);
          return exploreMode.wanted.stars;
        },
        health: n => { if (n !== undefined) exploreMode.pursuit.health = n; return exploreMode.pursuit.health; },
        shootOfficer: () => exploreMode.pursuit.shoot(window.__officer),
        state: () => { const t = exploreMode.traveller; return { dying: t.isDying, gesture: t.avatar.gestureKind, clip: t.avatar.actionClip?.kind ?? null,
          head: t.avatar.figure.getObjectByName('Bip01_Head').getWorldPosition(t.object.position.clone()).y - t.object.position.y,
          fade: Number(exploreMode.doorFadeEl.style.opacity), x: t.x, z: t.z, health: exploreMode.pursuit.health, stars: exploreMode.wanted.stars, cash: exploreMode.wallet.cash }; },
      };
    ` });
  });
  const shot = name => process.env.QA_OUTPUT ? page.screenshot({ path: `${process.env.QA_OUTPUT}/${name}.png` }) : null;
  await page.goto(`${process.env.QA_URL || 'http://127.0.0.1:5173'}?world=player-hurt-qa`);
  await page.waitForFunction(() => window.__hurtQA?.ready());
  await page.evaluate(() => window.__hurtQA.seed());
  assert.ok(await page.evaluate(() => window.__hurtQA.start()), 'the trip starts');
  await page.waitForFunction(() => window.__hurtQA.ready2());
  await page.waitForTimeout(2500);
  const state = () => page.evaluate(() => window.__hurtQA.state());

  // Shot, but alive: a flinch.
  assert.ok(await page.evaluate(() => window.__hurtQA.officer()) >= 2, 'the police shoot');
  await page.waitForFunction(() => window.__hurtQA.state().gesture === 'hit');
  assert.equal((await state()).dying, false);
  await shot('flinch');

  // The last of their health: down, fade to black, then up again in hospital's care.
  await page.evaluate(() => { window.__hurtQA.officer(); window.__hurtQA.health(1); });
  await page.waitForFunction(() => window.__hurtQA.state().clip === 'death');
  const fell = await state();
  await page.waitForTimeout(700);
  await shot('falling');
  await page.waitForTimeout(1500);
  await shot('lying');
  const lying = await state();
  assert.equal(lying.x, fell.x, 'they lie where they fell');
  assert.ok(lying.head < fell.head * 0.35, `they stay down: head at ${lying.head}, from ${fell.head}`);
  await page.waitForFunction(() => window.__hurtQA.state().fade > 0.6);
  await page.waitForFunction(() => !window.__hurtQA.state().dying);
  const after = await state();
  assert.equal(after.clip, null, 'back on their feet');
  assert.equal(after.health, 100);
  assert.equal(after.stars, 0);
  await page.waitForFunction(() => window.__hurtQA.state().fade === 0);

  // And an officer goes down the same way.
  await page.evaluate(() => { window.__hurtQA.officer(); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { window.__hurtQA.health(100); window.__hurtQA.shootOfficer(); });
  await page.waitForTimeout(900);
  await shot('officer');
  assert.deepEqual(errors, []);
  console.log('The player flinches, goes down and wakes up patched up.');
} finally {
  await browser.close();
}
