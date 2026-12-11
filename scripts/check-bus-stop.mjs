// Isolated browser context and harness: no player saves or running game are touched.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [{ StreetFurniture }, { BusStops }, { CITY_STYLES }, roads, { ModelGallery }] = await Promise.all([
    import('/src/world/StreetFurniture.ts'), import('/src/world/BusStops.ts'),
    import('/src/world/CityStyle.ts'), import('/src/world/RoadSurface.ts'), import('/src/ui/ModelGallery.ts')
  ]);
  window.qa = { StreetFurniture, BusStops, CITY_STYLES, ...roads, ModelGallery };
` }));
const GLB = '**/models/bus-stop/bus-stop.glb';
const SCALE = 0.12 / 1.8; // cells per metre, shared with the park bench
try {
  await page.route(GLB, route => route.abort());
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const initial = await page.evaluate(() => {
    const q = window.qa;
    const lot = (type, x, z) => ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0 });
    // Two long shop-front streets, so the one-in-five rule has plenty of slots to pick from.
    q.lots = Array.from({ length: 38 }, (_, x) => [lot('road_street', x + 1, 5), lot('zone_commercial', x + 1, 4), lot('zone_commercial', x + 1, 6), lot('road_street', x + 1, 10), lot('zone_commercial', x + 1, 9), lot('zone_commercial', x + 1, 11)]).flat();
    q.roads = q.indexRoads(q.lots);
    q.furniture = new q.StreetFurniture(false);
    q.rebuild = () => q.furniture.rebuild(q.lots, q.roads, 40, q.CITY_STYLES.classic, false);
    q.rebuild();
    const slots = q.furniture.stopSlots;
    return { stopBenches: slots.benches.length, stopBins: slots.bins.length, keptBenches: slots.keptBenches.length, keptBins: slots.keptBins.length };
  });
  assert.ok(initial.stopBenches > 0, 'Some shop-front bench slots are reserved for bus stops');
  await page.waitForFunction(() => !window.qa.furniture.busStops.loading);
  const failed = await page.evaluate(() => {
    const q = window.qa;
    return { shelters: q.furniture.busStops.group.children.length, benches: q.furniture.benches.placements.length, bins: q.furniture.bins.placements.length };
  });
  assert.equal(failed.shelters, 0, 'Failed load builds no shelters');
  assert.equal(failed.benches, initial.keptBenches + initial.stopBenches, 'Failed load keeps the benches the stops would replace');
  assert.equal(failed.bins, initial.keptBins + initial.stopBins, 'Failed load keeps the bins the stops would replace');
  await page.unroute(GLB);
  // Hold the retry so a city rebuild occurs while loading.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(GLB, async route => { await held; await route.continue(); });
  await page.evaluate(() => {
    const q = window.qa;
    q.rebuild();
    q.furniture.rebuild([], new Map(), 40, q.CITY_STYLES.classic, false);
  });
  release();
  await page.waitForFunction(() => !window.qa.furniture.busStops.loading);
  assert.equal(await page.evaluate(() => window.qa.furniture.busStops.group.children.length), 0, 'Clearing during load creates no stale instances');
  await page.evaluate(() => window.qa.rebuild());
  await page.waitForFunction(() => window.qa.furniture.busStops.group.children.length > 0);
  const loaded = await page.evaluate(() => {
    const q = window.qa;
    const meshes = q.furniture.busStops.group.children;
    const slots = q.furniture.stopSlots;
    return {
      batches: meshes.length, counts: [...new Set(meshes.map(m => m.count))],
      transparentBatches: meshes.filter(m => m.material.transparent).length,
      benchesNow: q.furniture.benches.placements.length, binsNow: q.furniture.bins.placements.length,
      keptBenches: slots.keptBenches.length, keptBins: slots.keptBins.length,
      matricesFinite: meshes.every(m => Array.from(m.instanceMatrix.array).every(Number.isFinite)),
    };
  });
  assert.equal(loaded.batches, 10, 'One instanced draw per material');
  assert.equal(loaded.counts.length, 1, 'Every batch places the same shelters');
  const stopCount = await page.evaluate(() => window.qa.furniture.busStops.placements.length);
  assert.ok(stopCount > 0 && loaded.counts[0] === stopCount, 'One shelter per placement');
  assert.equal(loaded.transparentBatches, 4, 'Four glass materials are transparent');
  assert.equal(loaded.benchesNow, loaded.keptBenches, 'Once loaded, the replaced benches are gone');
  assert.equal(loaded.binsNow, loaded.keptBins, 'Once loaded, the replaced bins are gone');
  assert.ok(loaded.matricesFinite);
  const placements = await page.evaluate(async () => {
    const q = window.qa;
    q.stops = new q.BusStops(() => {});
    q.stops.rebuild([{ x: 2, z: 3, fx: 0, fz: 1 }]);
    q.stops.rebuild([{ x: 4, z: 5, fx: 1, fz: 0 }, { x: 6, z: 7, fx: 0, fz: -1 }, { x: 8, z: 9, fx: -1, fz: 0 }, { x: 10, z: 11, fx: 0, fz: 1 }]);
    while (q.stops.loading) await new Promise(resolve => setTimeout(resolve, 10));
    return q.stops.group.children.map(m => ({ count: m.count, matrix: Array.from(m.instanceMatrix.array) }));
  });
  assert.ok(placements.every(p => p.count === 4 && p.matrix[12] === 4 && p.matrix[14] === 5), 'Latest placements survive async load');
  for (const p of placements) for (const [i, fx, fz] of [[0, 1, 0], [1, 0, -1], [2, -1, 0], [3, 0, 1]]) {
    assert.ok(Math.abs(p.matrix[i * 16 + 8] - fx * SCALE) < 1e-6 && Math.abs(p.matrix[i * 16 + 10] - fz * SCALE) < 1e-6, 'All four street directions orient the open side toward the road');
  }
  await page.evaluate(() => {
    const q = window.qa;
    q.furniture.clear(); q.stops.clear();
    q.gallery = new q.ModelGallery(document.body, () => {});
    q.gallery.selected = q.gallery.models.find(m => m.id === 'bus-stop/bus-stop');
    q.gallery.show();
  });
  await page.waitForFunction(() => window.qa.gallery.model || document.querySelector('.gallery-error'));
  assert.equal(await page.locator('.gallery-error').count(), 0);
  const gallery = await page.evaluate(() => {
    const q = window.qa;
    let triangles = 0;
    q.gallery.model.traverse(c => { if (c.isMesh) triangles += (c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3; });
    q.gallery.update(0);
    return { triangles, cleared: q.furniture.busStops.group.children.length === 0 && q.stops.group.children.length === 0 };
  });
  assert.equal(gallery.triangles, 6240, 'Gallery loads the complete bus stop GLB');
  assert.ok(gallery.cleared, 'Clearing releases instance batches');
  const credits = await page.locator('.gallery-credit a').getAttribute('href');
  const creditsResponse = await page.request.get(new URL(credits, page.url()).href);
  const creditsText = await creditsResponse.text();
  assert.ok(creditsResponse.ok() && creditsText.includes('Michal Klajban') && creditsText.includes('CC BY-SA 4.0'), 'Gallery credits name the photo author and license');
  const output = process.env.QA_OUTPUT || '/tmp/cityzen-bus-stop-qa';
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/gallery.png` });
  await page.evaluate(() => window.qa.gallery.hide());
  assert.deepEqual(errors, [], 'No browser exceptions');
  const result = { initial, failed, stopCount, ...loaded, ...gallery, loadFailureKeepsBenchesAndBins: true, retry: true, clearDuringLoad: true, latestPlacements: true, errors };
  await fs.writeFile(`${output}/results.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
