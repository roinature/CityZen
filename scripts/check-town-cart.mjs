// Exports a town as a cart in one browser and imports it in another, through the real menus.
// Needs the dev server (QA_URL). Saves the cart to CART_OUT, if set, and screenshots beside it.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const { chromium } = await import('playwright-core');
const url = process.env.QA_URL || 'http://127.0.0.1:5173';
const out = process.env.CART_OUT || path.join(await mkdtemp(path.join(tmpdir(), 'town-cart-')), 'town.cart.png');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const errors = [];
async function player(world) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  await page.routeWebSocket('**', socket => socket.close());
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      window.__cartQA = {
        ready: () => !!gameClient && !!worldState,
        found: name => gameClient.claimPlot('tel-aviv-coast', name, 'QA', playerId),
        plan: () => gameClient.runTownCommand(cityState.id, 'generate', { settings: { seed: 7 } }),
        towns: () => gameClient.ownedTownIds().map(id => { const t = gameClient.getTownState(id); return { name: t.name, buildings: t.buildings.length, site: t.siteId, mine: t.ownerId === playerId }; }),
        inCity: () => cityState?.name ?? null,
        menu: () => gameMenu.show(),
        globe: () => { lobby.hide(); showWorldMap(); },
        enter: () => gameClient.joinCity(gameClient.ownedTownIds()[0], 'QA', playerId),
      };
    ` });
  });
  await page.goto(`${url}?world=${world}`);
  await page.waitForFunction(() => window.__cartQA?.ready());
  return page;
}
try {
  const [alice, bob] = await Promise.all([player('cart-qa-alice'), player('cart-qa-bob')]);
  await alice.evaluate(() => window.__cartQA.found('Port Alice'));
  await alice.waitForFunction(() => window.__cartQA.inCity() === 'Port Alice');
  await alice.evaluate(() => window.__cartQA.plan());
  await alice.evaluate(() => window.__cartQA.menu());
  await alice.waitForTimeout(4000); // the town is built over several frames
  await alice.click('[data-action="export-cart"]');
  const shades = await alice.evaluate(() => {
    const photo = document.querySelector('.cart-picture canvas');
    const { data } = photo.getContext('2d').getImageData(0, 0, photo.width, photo.height);
    const seen = new Set();
    for (let i = 0; i < data.length; i += 4) seen.add(data[i] << 16 | data[i + 1] << 8 | data[i + 2]);
    return seen.size;
  });
  assert.ok(shades > 1000, `the photo shows the town (${shades} colours)`);
  assert.equal(await alice.isVisible('.cart-picture'), true);
  await alice.screenshot({ path: out.replace(/(\.cart)?\.png$/, '-export.png') });
  const [download] = await Promise.all([alice.waitForEvent('download'), alice.click('.cart-confirm')]);
  assert.equal(download.suggestedFilename(), 'port-alice.cart.png');
  await download.saveAs(out);
  const [original] = await alice.evaluate(() => window.__cartQA.towns());

  const pick = async (page, button, file) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(button)]);
    await chooser.setFiles(file);
    await page.waitForSelector('.cart-overlay', { state: 'visible' });
  };
  await bob.evaluate(() => window.__cartQA.globe());
  await pick(bob, '.worldmap-import-btn', out);
  await bob.screenshot({ path: out.replace(/(\.cart)?\.png$/, '-import.png') });
  await bob.click('.cart-confirm');
  await bob.waitForFunction(() => window.__cartQA.towns().length === 1);
  const [copy] = await bob.evaluate(() => window.__cartQA.towns());
  assert.deepEqual(copy, original);
  await bob.waitForTimeout(1500);
  await bob.reload();
  await bob.waitForFunction(() => window.__cartQA?.ready());
  assert.deepEqual((await bob.evaluate(() => window.__cartQA.towns())).map(t => t.name), ['Port Alice'], 'the town is saved');
  await bob.evaluate(() => window.__cartQA.enter());
  await bob.waitForFunction(() => window.__cartQA.inCity() === 'Port Alice');

  // The land is taken now, so replacing the town has to be asked for.
  await bob.evaluate(() => window.__cartQA.menu());
  await pick(bob, '[data-action="import-cart"]', out);
  assert.match(await bob.textContent('.cart-warning'), /Replaces your town Port Alice/);
  assert.equal(await bob.isDisabled('.cart-confirm'), true);
  await bob.keyboard.press('Escape');
  assert.equal(await bob.isVisible('.cart-overlay'), false);
  assert.deepEqual(errors, []);
  console.log(`A town of ${original.buildings} buildings survived the trip. Cart: ${out}`);
} finally {
  await browser.close();
}
