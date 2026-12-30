// Isolated browser context and harness: no player saves or running game are touched.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [{ StreetFurniture }, { FireHydrants }, { CITY_STYLES }, roads, { ModelGallery }, { CELL_SIZE }] = await Promise.all([
    import('/src/world/StreetFurniture.ts'), import('/src/world/FireHydrants.ts'),
    import('/src/world/CityStyle.ts'), import('/src/world/RoadSurface.ts'), import('/src/ui/ModelGallery.ts'), import('/@id/@cityzen/shared')
  ]);
  window.qa = { StreetFurniture, FireHydrants, CITY_STYLES, ...roads, ModelGallery, CELL_SIZE };
` }));
try {
  await page.route('**/models/fire-hydrant/fire-hydrant.glb', route => route.abort());
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const initial = await page.evaluate(() => {
    const q = window.qa;
    const lot = (type, x, z) => ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0 });
    q.lots = Array.from({ length: 30 }, (_, x) => [lot('road_street', x + 1, 5), lot('zone_commercial', x + 1, 4), lot('zone_commercial', x + 1, 6), lot('road_street', x + 1, 10), lot('zone_industrial', x + 1, 9), lot('zone_industrial', x + 1, 11)]).flat();
    q.roads = q.indexRoads(q.lots);
    q.furniture = new q.StreetFurniture(true);
    q.rebuild = () => q.furniture.rebuild(q.lots, q.roads, 40, q.CITY_STYLES.classic, false);
    q.rebuild();
    return q.furniture.group.children.filter(c => c.name === 'procedural-fire-hydrant').map(c => ({ visible: c.visible, count: c.count }));
  });
  assert.equal(initial.length, 3, 'All procedural hydrant parts exist while loading');
  assert.ok(initial.every(part => part.visible && part.count > 0), 'Fallback is visible');
  await page.waitForFunction(() => !window.qa.furniture.hydrants.loading && !window.qa.furniture.nvidia.loading);
  assert.equal(await page.evaluate(() => window.qa.furniture.hydrants.group.children.length), 0, 'Failed load keeps fallback');
  assert.ok(await page.evaluate(() => window.qa.furniture.group.children.filter(c => c.name === 'procedural-fire-hydrant').every(c => c.visible)));
  const logistics = await page.evaluate(() => [...new Set(window.qa.furniture.nvidia.group.children.map(mesh => mesh.name))].sort());
  assert.deepEqual(logistics, ['nvidia-storage-crate', 'nvidia-wood-pallet'], 'Crates and pallets still load while hydrants are unavailable');
  await page.unroute('**/models/fire-hydrant/fire-hydrant.glb');
  // Hold the retry so a city rebuild occurs while loading.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/models/fire-hydrant/fire-hydrant.glb', async route => { await held; await route.continue(); });
  await page.evaluate(() => {
    const q = window.qa;
    q.rebuild();
    q.furniture.rebuild([], new Map(), 40, q.CITY_STYLES.classic, false);
  });
  release();
  await page.waitForFunction(() => !window.qa.furniture.hydrants.loading);
  assert.equal(await page.evaluate(() => window.qa.furniture.hydrants.group.children.length), 0, 'Clearing during load creates no stale instances');
  await page.evaluate(() => window.qa.rebuild());
  const loaded = await page.evaluate(() => {
    const q = window.qa;
    const meshes = q.furniture.hydrants.group.children;
    return { batches: meshes.length, counts: meshes.map(m => m.count), fallbackHidden: q.furniture.group.children.filter(c => c.name === 'procedural-fire-hydrant').every(c => !c.visible), matricesFinite: meshes.every(m => Array.from(m.instanceMatrix.array).every(Number.isFinite)) };
  });
  assert.equal(loaded.batches, 3, 'One instanced draw per material');
  assert.ok(loaded.counts.every(n => n === initial[0].count), 'All hydrants placed');
  assert.ok(loaded.fallbackHidden && loaded.matricesFinite);
  const placements = await page.evaluate(async () => {
    const q = window.qa;
    q.hydrants = new q.FireHydrants(() => {});
    q.hydrants.rebuild([{ x: 2, z: 3, fx: 0, fz: 1 }]);
    q.hydrants.rebuild([{ x: 4, z: 5, fx: 1, fz: 0 }, { x: 6, z: 7, fx: 0, fz: -1 }, { x: 8, z: 9, fx: -1, fz: 0 }, { x: 10, z: 11, fx: 0, fz: 1 }]);
    while (q.hydrants.loading) await new Promise(resolve => setTimeout(resolve, 10));
    return q.hydrants.group.children.map(m => ({ count: m.count, matrix: Array.from(m.instanceMatrix.array) }));
  });
  const { cell, walkY } = await page.evaluate(() => ({ cell: window.qa.CELL_SIZE, walkY: window.qa.WALK_Y }));
  const scale = 0.057 * cell / 0.82;
  assert.ok(placements.every(p => p.count === 4 && Math.abs(p.matrix[12] - 4 * cell) < 1e-5 && Math.abs(p.matrix[14] - 5 * cell) < 1e-5 && Math.abs(p.matrix[13] - walkY) < 1e-6), 'Latest placements, sidewalk grounding and orientation survive async load');
  assert.ok(placements.every(p => Math.abs(p.matrix[8] - scale) < 1e-6), 'Forward axis rotates toward the road');
  for (const p of placements) for (const [i, fx, fz] of [[0, 1, 0], [1, 0, -1], [2, -1, 0], [3, 0, 1]]) {
    assert.ok(Math.abs(p.matrix[i * 16 + 8] - fx * scale) < 1e-6 && Math.abs(p.matrix[i * 16 + 10] - fz * scale) < 1e-6, 'All four street directions orient correctly');
  }
  await page.evaluate(() => {
    const q = window.qa;
    q.furniture.clear(); q.hydrants.clear();
    q.gallery = new q.ModelGallery(document.body, () => {});
    q.gallery.selected = q.gallery.models.find(m => m.id === 'fire-hydrant/fire-hydrant');
    q.gallery.show();
  });
  await page.waitForFunction(() => window.qa.gallery.model || document.querySelector('.gallery-error'));
  assert.equal(await page.locator('.gallery-error').count(), 0);
  const gallery = await page.evaluate(() => {
    const q = window.qa;
    let triangles = 0;
    q.gallery.model.traverse(c => { if (c.isMesh) triangles += (c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3; });
    q.gallery.update(0);
    return { triangles, cleared: q.furniture.hydrants.group.children.length === 0 && q.hydrants.group.children.length === 0 };
  });
  assert.equal(gallery.triangles, 1540, 'Gallery loads the complete fire hydrant GLB');
  assert.ok(gallery.cleared, 'Clearing releases instance batches');
  const credits = await page.locator('.gallery-credit a').getAttribute('href');
  const creditsResponse = await page.request.get(new URL(credits, page.url()).href);
  assert.ok(creditsResponse.ok() && (await creditsResponse.text()).includes('Original procedural model'), 'Gallery credits resolve');
  const output = process.env.QA_OUTPUT || '/tmp/cityzen-fire-hydrant-qa';
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/gallery.png` });
  await page.evaluate(() => window.qa.gallery.hide());
  assert.deepEqual(errors, [], 'No browser exceptions');
  const result = { ...loaded, ...gallery, loadFailureFallback: true, retry: true, clearDuringLoad: true, latestPlacements: true, logisticsIndependent: true, errors };
  await fs.writeFile(`${output}/results.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
