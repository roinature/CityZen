// Isolated browser context and harness: no player saves or running game are touched.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [{ StreetFurniture }, { Streetlights }, { CITY_STYLES }, roads, { ModelGallery }] = await Promise.all([
    import('/src/world/StreetFurniture.ts'), import('/src/world/Streetlights.ts'),
    import('/src/world/CityStyle.ts'), import('/src/world/RoadSurface.ts'), import('/src/ui/ModelGallery.ts')
  ]);
  window.qa = { StreetFurniture, Streetlights, CITY_STYLES, ...roads, ModelGallery };
` }));
try {
  await page.route('**/models/streetlight/streetlight.glb', route => route.abort());
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const initial = await page.evaluate(() => {
    const q = window.qa;
    const lot = (type, x, z) => ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0 });
    q.lots = Array.from({ length: 30 }, (_, x) => [lot('road_street', x + 1, 5), lot('park', x + 1, 4), lot('park', x + 1, 6)]).flat();
    q.roads = q.indexRoads(q.lots);
    q.furniture = new q.StreetFurniture(false);
    q.rebuild = () => q.furniture.rebuild(q.lots, q.roads, 40, q.CITY_STYLES.classic, false);
    q.furniture.setNight(0.8);
    q.rebuild();
    return q.furniture.group.children.filter(c => c.name === 'procedural-streetlight').map(c => ({ visible: c.visible, count: c.count }));
  });
  assert.equal(initial.length, 2, 'All procedural streetlight parts exist while loading');
  assert.ok(initial.every(part => part.visible && part.count > 0), 'Fallback is visible');
  await page.waitForFunction(() => !window.qa.furniture.streetlights.loading);
  assert.equal(await page.evaluate(() => window.qa.furniture.streetlights.group.children.length), 0, 'Failed load keeps fallback');
  assert.ok(await page.evaluate(() => window.qa.furniture.group.children.filter(c => c.name === 'procedural-streetlight').every(c => c.visible)));
  await page.unroute('**/models/streetlight/streetlight.glb');
  // Hold the retry so a city rebuild occurs while loading.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/models/streetlight/streetlight.glb', async route => { await held; await route.continue(); });
  await page.evaluate(() => {
    const q = window.qa;
    q.rebuild();
    q.furniture.rebuild([], new Map(), 40, q.CITY_STYLES.classic, false);
  });
  release();
  await page.waitForFunction(() => !window.qa.furniture.streetlights.loading);
  assert.equal(await page.evaluate(() => window.qa.furniture.streetlights.group.children.length), 0, 'Clearing during load creates no stale instances');
  await page.evaluate(() => window.qa.rebuild());
  const loaded = await page.evaluate(() => {
    const q = window.qa;
    const meshes = q.furniture.streetlights.group.children;
    return { batches: meshes.length, counts: meshes.map(m => m.count), fallbackHidden: q.furniture.group.children.filter(c => c.name === 'procedural-streetlight').every(c => !c.visible), matricesFinite: meshes.every(m => Array.from(m.instanceMatrix.array).every(Number.isFinite)), emissive: q.furniture.streetlights.diffusers[0].emissiveIntensity, poolOpacity: q.furniture.glow.opacity, poolVisible: q.furniture.glow.visible };
  });
  assert.equal(loaded.batches, 3, 'One instanced draw per material');
  assert.ok(loaded.counts.every(n => n === initial[0].count), 'All streetlights placed');
  assert.ok(loaded.fallbackHidden && loaded.matricesFinite);
  assert.ok(Math.abs(loaded.emissive - 1.2) < 1e-6 && loaded.poolVisible && Math.abs(loaded.poolOpacity - 0.48) < 1e-6, 'Night state survives loading and rebuilds');
  assert.ok(await page.evaluate(() => {
    const q = window.qa;
    const pools = q.furniture.group.getObjectByName('streetlight-glow-pools');
    return q.furniture.streetlights.placements.every((p, i) => {
      const matrix = pools.instanceMatrix.array;
      return Math.abs(matrix[i * 16 + 12] - (p.x + p.dx * 0.142)) < 1e-5 && Math.abs(matrix[i * 16 + 14] - (p.z + p.dz * 0.142)) < 1e-5;
    });
  }), 'Ground glow sits under each new lamp head');
  const placements = await page.evaluate(async () => {
    const q = window.qa;
    q.lights = new q.Streetlights(() => {});
    q.lights.rebuild([{ x: 2, z: 3, dx: 0, dz: 1 }]);
    q.lights.rebuild([{ x: 4, z: 5, dx: 1, dz: 0 }, { x: 6, z: 7, dx: 0, dz: -1 }, { x: 8, z: 9, dx: -1, dz: 0 }, { x: 10, z: 11, dx: 0, dz: 1 }]);
    while (q.lights.loading) await new Promise(resolve => setTimeout(resolve, 10));
    return q.lights.group.children.map(m => ({ count: m.count, matrix: Array.from(m.instanceMatrix.array) }));
  });
  assert.ok(placements.every(p => p.count === 4 && p.matrix[12] === 4 && p.matrix[14] === 5 && Math.abs(p.matrix[13] - 0.06) < 1e-6), 'Latest placements, sidewalk grounding and orientation survive async load');
  assert.ok(placements.every(p => Math.abs(p.matrix[8] - 0.2) < 1e-6), 'Forward axis rotates toward the road');
  for (const p of placements) for (const [i, dx, dz] of [[0, 1, 0], [1, 0, -1], [2, -1, 0], [3, 0, 1]]) {
    assert.ok(Math.abs(p.matrix[i * 16 + 8] - dx * 0.2) < 1e-6 && Math.abs(p.matrix[i * 16 + 10] - dz * 0.2) < 1e-6, 'All four street directions orient correctly');
  }
  await page.evaluate(() => {
    const q = window.qa;
    q.nightIndependent = q.lights.diffusers[0].emissiveIntensity === 0 && Math.abs(q.furniture.streetlights.diffusers[0].emissiveIntensity - 1.2) < 1e-6;
    q.lights.setNight(1);
    q.fullNight = q.lights.diffusers[0].emissiveIntensity === 1.5;
    q.furniture.setNight(0);
    q.dayOff = q.furniture.streetlights.diffusers[0].emissiveIntensity === 0 && !q.furniture.glow.visible && q.furniture.glow.opacity === 0;
    q.disposedDiffusers = 0;
    q.lights.diffusers[0].addEventListener('dispose', () => q.disposedDiffusers++);
    q.furniture.clear(); q.lights.clear();
    q.gallery = new q.ModelGallery(document.body, () => {});
    q.gallery.selected = q.gallery.models.find(m => m.id === 'streetlight/streetlight');
    q.gallery.show();
  });
  await page.waitForFunction(() => window.qa.gallery.model || document.querySelector('.gallery-error'));
  assert.equal(await page.locator('.gallery-error').count(), 0);
  const gallery = await page.evaluate(() => {
    const q = window.qa;
    let triangles = 0;
    q.gallery.model.traverse(c => { if (c.isMesh) triangles += (c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3; });
    q.gallery.update(0);
    return { triangles, nightIndependent: q.nightIndependent, fullNight: q.fullNight, dayOff: q.dayOff, disposedDiffusers: q.disposedDiffusers, cleared: q.furniture.streetlights.group.children.length === 0 && q.lights.group.children.length === 0 };
  });
  assert.equal(gallery.triangles, 412, 'Gallery loads the complete streetlight GLB');
  assert.ok(gallery.cleared, 'Clearing releases instance batches');
  assert.ok(gallery.nightIndependent && gallery.fullNight && gallery.dayOff, 'Night materials are independent per city and switch off in daylight');
  assert.equal(gallery.disposedDiffusers, 1, 'Owned diffuser material is disposed on clear');
  const credits = await page.locator('.gallery-credit a').getAttribute('href');
  const creditsResponse = await page.request.get(new URL(credits, page.url()).href);
  assert.ok(creditsResponse.ok() && (await creditsResponse.text()).includes('Original procedural model'), 'Gallery credits resolve');
  const output = process.env.QA_OUTPUT || '/tmp/cityzen-streetlight-qa';
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: `${output}/gallery.png` });
  await page.evaluate(() => window.qa.gallery.hide());
  assert.deepEqual(errors, [], 'No browser exceptions');
  const result = { ...loaded, ...gallery, loadFailureFallback: true, retry: true, clearDuringLoad: true, latestPlacements: true, errors };
  await fs.writeFile(`${output}/results.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
