// Real page reloads in an isolated browser context; existing saves are untouched.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.routeWebSocket('**', socket => socket.close());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      window.__sessionQA = {
        ready: () => !!gameClient,
        seed: async () => {
          const { CityRoom, createEmptyGrid } = await import('/@fs${root}/shared/src/index.ts');
          const city = new CityRoom('session-qa', 'Session QA', playerId, 'QA').state;
          city.grid = createEmptyGrid(); city.buildings = []; city.clock.speed = 0;
          gameClient.callbacks.onCityState(city, []);
        },
        start: () => {
          if (!exploreMode.start('walk', cityState, { x: 25.123, z: 26.789 },
            { yaw: 1.2 })) throw new Error('Could not walk');
          mapInput.enabled = false;
          saveExploreSession();
        },
        session: () => exploreMode.getSession(cityState.id),
        stop: () => stopExploring(true),
        mapEnabled: () => mapInput.enabled,
      };
    ` });
  });
  const open = async () => {
    await page.waitForFunction(() => window.__sessionQA?.ready());
    await page.evaluate(() => window.__sessionQA.seed());
  };
  await page.goto(`${process.env.QA_URL || 'http://127.0.0.1:5173'}?world=explore-session-qa`);
  await open();
  await page.evaluate(() => window.__sessionQA.start());
  const before = await page.evaluate(() => window.__sessionQA.session());
  await page.reload();
  await open();
  await page.waitForFunction(() => window.__sessionQA.session()?.kind === 'walk');
  const after = await page.evaluate(() => ({ session: window.__sessionQA.session(), map: window.__sessionQA.mapEnabled() }));
  for (const key of ['cityId', 'kind', 'x', 'z', 'yaw', 'view']) assert.equal(after.session[key], before[key], key);
  assert.equal(after.map, false, 'map editing is disabled after resuming');
  await page.evaluate(() => window.__sessionQA.stop());
  await page.reload();
  await open();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__sessionQA.session()), null, 'an ended trip stays ended');
  assert.deepEqual(errors, []);
  console.log('Explore mode and exact position survive reload; exiting clears the saved trip.');
} finally {
  await browser.close();
}
