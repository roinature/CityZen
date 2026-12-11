// Real-game check of the explore-mode sea. Requires Vite on port 5173.
// Seeds a town on a coast site (QA_SITE, default tel-aviv-coast), launches the
// boat and walk trips, screenshots day and night views into QA_OUTPUT and
// reports page errors and shader warnings.
import path from 'node:path';
const pwMod = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const chromium = pwMod.chromium ?? pwMod.default?.chromium;
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-ocean-qa';
await (await import('node:fs/promises')).mkdir(output, { recursive: true });
const site = process.env.QA_SITE || 'tel-aviv-coast';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const errors = [], logs = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning' || /THREE|shader|ocean/i.test(t)) logs.push(`[${m.type()}] ${t.slice(0, 1500)}`); });
await page.route('**/src/main.ts*', async route => {
  const response = await route.fetch();
  await route.fulfill({ response, body: await response.text() + `
window.__oceanQA = { sceneManager, exploreMode, ocean, lighting, cameraController,
  seed: async (siteId) => {
    const { CityRoom, createEmptyGrid, applySiteTerrain } = await import('/@fs${root}/shared/src/index.ts');
    const city = new CityRoom('ocean-qa', 'Ocean trial', 'qa', 'QA', undefined, siteId).state;
    city.clock.speed = 0;
    normalizeGridSlots(city.grid, city.buildings); setSite(siteId, city.grid); cityState = city;
    buildMode.setCityState(city); cityRenderer.syncState(city); cameraController.frameCity(city); resourceBar.update(city.resources, city); utilityLayerEditor.update(city);
    lobby.hide(); worldMap.hide(); cityLoading.hide(); setInCity(true); window.__oceanQA.city = city;
    let water = 0, shore = null, land = null;
    const g = city.grid, n = g.length;
    const isW = (x, z) => g[x]?.[z]?.terrain === 'water';
    for (let x = 1; x < n - 1; x++) for (let z = 1; z < n - 1; z++) {
      if (isW(x, z)) { water++; if (!shore && !(isW(x-1,z) && isW(x+1,z) && isW(x,z-1) && isW(x,z+1))) { let open = 0; for (let dx=-3;dx<=3;dx++) for(let dz=-3;dz<=3;dz++) if (isW(x+dx,z+dz)) open++; if (open > 30) shore = { x, z }; } }
      else if (!land && !g[x][z].buildingId && (isW(x-1,z) || isW(x+1,z) || isW(x,z-1) || isW(x,z+1))) land = { x, z };
    }
    return { water, shore, land, site: city.siteId, buildings: city.buildings.length };
  },
  stats: () => ({ kind: exploreMode.getKind(), visible: ocean.isVisible(), key: exploreMode.oceanKey, cam: sceneManager.camera.position.toArray().map(v => +v.toFixed(3)), h: ocean.heightAt(sceneManager.camera.position.x, sceneManager.camera.position.z) }),
  frames: async () => { const frames = []; let last = performance.now(); await new Promise(r => { const f = t => { frames.push(t - last); last = t; if (frames.length < 90) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); }); frames.shift(); frames.sort((a, b) => a - b); return { median: +frames[Math.floor(frames.length / 2)].toFixed(1), p95: +frames[Math.floor(frames.length * .95)].toFixed(1) }; },
};` });
});
const shot = name => page.screenshot({ path: path.join(output, name + '.png') });
try {
  await page.goto(`http://localhost:5173/?world=ocean-qa`);
  await page.waitForFunction(() => window.__oceanQA, null, { timeout: 30000 });
  const seeded = await page.evaluate(s => window.__oceanQA.seed(s), site);
  console.log('seeded', JSON.stringify(seeded));
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => window.__oceanQA.stats());
  console.log('before trip', JSON.stringify(before));
  if (!seeded.shore) throw new Error('no shore water cell on this site');
  const started = await page.evaluate(s => window.__oceanQA.exploreMode.start('boat', window.__oceanQA.city, s), seeded.shore);
  console.log('boat started', started);
  await page.waitForTimeout(1500);
  console.log('boat', JSON.stringify(await page.evaluate(() => window.__oceanQA.stats())));
  await shot('boat-chase');
  await page.keyboard.down('w'); await page.waitForTimeout(2500); await page.keyboard.up('w');
  await shot('boat-moving');
  await page.keyboard.press('v'); await page.waitForTimeout(400); await shot('boat-view2');
  await page.keyboard.press('v'); await page.waitForTimeout(400); await shot('boat-view3');
  console.log('frames ocean on', JSON.stringify(await page.evaluate(() => window.__oceanQA.frames())));
  await page.evaluate(() => window.__oceanQA.lighting.setNight(true)); await page.waitForTimeout(1800); await shot('boat-night');
  await page.evaluate(() => window.__oceanQA.lighting.setNight(false)); await page.waitForTimeout(1800);
  await page.evaluate(() => window.__oceanQA.exploreMode.stop());
  await page.waitForTimeout(300);
  console.log('after stop', JSON.stringify(await page.evaluate(() => window.__oceanQA.stats())));
  await shot('overview-after');
  console.log('frames ocean off', JSON.stringify(await page.evaluate(() => window.__oceanQA.frames())));
  if (seeded.land) {
    await page.evaluate(s => window.__oceanQA.exploreMode.start('walk', window.__oceanQA.city, s), seeded.land);
    await page.waitForTimeout(1200);
    for (let i = 0; i < 4; i++) { await shot('walk-' + i); await page.keyboard.down('a'); await page.waitForTimeout(450); await page.keyboard.up('a'); await page.waitForTimeout(300); }
    console.log('walk', JSON.stringify(await page.evaluate(() => window.__oceanQA.stats())));
    await page.evaluate(() => window.__oceanQA.exploreMode.stop());
  }
} catch (e) { console.log('FAILED', e.message); }
console.log('pageerrors', JSON.stringify(errors));
console.log('console', logs.length ? logs.join('\n') : '(none)');
await browser.close();
