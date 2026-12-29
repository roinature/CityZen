// Isolated browser context: no player save data is read or modified.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-model-gallery-qa';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', async route => {
  const response = await route.fetch();
  await route.fulfill({ response, body: await response.text() + '\nwindow.__galleryQA = { gallery: modelGallery, menu: gameMenu };' });
});
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.__galleryQA);
  await page.evaluate(() => window.__galleryQA.menu.show());
  await page.getByRole('button', { name: 'Model Gallery', exact: true }).click();
  const gallery = page.getByRole('dialog', { name: 'Model gallery' });
  await gallery.waitFor();
  await page.waitForFunction(() => !!window.__galleryQA.gallery.model);
  const catalog = await page.evaluate(() => window.__galleryQA.gallery.models.map(({ id, file }) => ({ id, file })));
  assert.ok(!catalog.some(model => model.id === 'city-car'), 'The retired City car is absent');
  assert.equal(new Set(catalog.map(model => model.id)).size, catalog.length, 'Catalog IDs are unique');
  const files = (await fs.readdir('client/public/models', { recursive: true })).filter(file => file.endsWith('.glb')).map(file => 'models/' + file);
  // The chickens share one file.
  assert.deepEqual([...new Set(catalog.filter(model => model.file).map(model => model.file))].sort(), files.sort(), 'Every imported GLB is catalogued');
  const results = [];
  for (const entry of catalog) {
    await gallery.locator(`[data-model-id="${entry.id}"]`).click();
    await page.waitForFunction(() => window.__galleryQA.gallery.model || document.querySelector('.gallery-error'), { timeout: 20000 });
    assert.equal(await page.locator('.gallery-error').count(), 0, `Loads ${entry.id}`);
    const result = await page.evaluate(() => {
      const g = window.__galleryQA.gallery;
      let meshes = 0; g.model.traverse(child => { if (child.isMesh) meshes++; });
      return { id: g.selected.id, meshes, description: document.querySelector('.gallery-description').textContent };
    });
    assert.ok(result.meshes > 0 && result.description.length > 15, entry.id);
    results.push(result);
  }
  await gallery.locator('[data-model-id="cheetah/cheetah"]').click();
  await page.waitForFunction(() => !!window.__galleryQA.gallery.model);
  const rotate = gallery.getByRole('button', { name: 'Auto-rotate', exact: true });
  await rotate.click();
  assert.equal(await rotate.getAttribute('aria-pressed'), 'false');
  const camera = () => page.evaluate(() => {
    const g = window.__galleryQA.gallery; return { distance: g.camera.position.distanceTo(g.controls.target), position: g.camera.position.toArray() };
  });
  const before = await camera();
  const stageBox = await gallery.locator('canvas').boundingBox();
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(100);
  assert.ok((await camera()).distance < before.distance, 'Wheel zooms stage');
  await gallery.getByRole('button', { name: 'Reset view', exact: true }).click();
  await gallery.getByRole('button', { name: 'Zoom in', exact: true }).click();
  assert.ok((await camera()).distance < before.distance);
  await gallery.getByRole('button', { name: 'Reset view', exact: true }).click();
  assert.ok(Math.abs((await camera()).distance - before.distance) < 0.02);
  const canvas = gallery.locator('canvas');
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 15 }); await page.mouse.up();
  await page.waitForTimeout(300);
  assert.notDeepEqual((await camera()).position, before.position, 'Drag rotates camera');
  await page.screenshot({ path: `${output}/desktop.png` });
  await gallery.getByRole('searchbox').fill('seahawk');
  assert.equal(await gallery.locator('[data-model-id]').count(), 1);
  await gallery.getByRole('searchbox').fill('no-such-model-xyz');
  assert.equal(await gallery.locator('[data-model-id]').count(), 0);
  await gallery.getByRole('searchbox').fill('');
  await gallery.getByRole('combobox', { name: 'Filter model category' }).selectOption('Boats');
  assert.equal(await gallery.locator('[data-model-id]').count(), 5);
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => window.__galleryQA.gallery.selected.id), 'ferry', 'Arrow keys browse filtered models');
  await page.keyboard.press('Escape');
  assert.equal(await gallery.isVisible(), false);
  assert.equal(await page.evaluate(() => window.__galleryQA.menu.isVisible()), true);
  assert.equal(await page.locator('.model-gallery canvas').count(), 0, 'Closing releases WebGL canvas');
  // Simulate a failed GLB request, then verify retry and rapid selection recovery.
  await page.route('**/models/chevrolet-pickup/pickup.glb', route => route.abort());
  await page.evaluate(() => { const g = window.__galleryQA.gallery; g.selected = g.models[0]; g.category.value = 'All'; g.filter(); });
  await page.getByRole('button', { name: 'Model Gallery', exact: true }).click();
  await gallery.getByRole('button', { name: 'Retry', exact: true }).waitFor();
  await page.unroute('**/models/chevrolet-pickup/pickup.glb');
  await gallery.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.waitForFunction(() => !!window.__galleryQA.gallery.model);
  await page.evaluate(() => { const g = window.__galleryQA.gallery; void g.select(g.models[1]); void g.select(g.models[2]); void g.select(g.models.find(m => m.id === 'ambulance')); });
  await page.waitForFunction(() => window.__galleryQA.gallery.model && window.__galleryQA.gallery.selected.id === 'ambulance');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__galleryQA.gallery.scene.children.filter(child => child === window.__galleryQA.gallery.model).length), 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await gallery.getByRole('combobox', { name: 'Filter model category' }).selectOption('Aircraft');
  await page.waitForFunction(() => !!window.__galleryQA.gallery.model);
  await page.screenshot({ path: `${output}/mobile.png` });
  assert.ok(await canvas.isVisible());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'No mobile overflow');
  for (let i = 0; i < 3; i++) {
    await gallery.getByRole('button', { name: 'Close model gallery' }).click();
    await page.getByRole('button', { name: 'Model Gallery', exact: true }).click();
    await page.waitForFunction(() => !!window.__galleryQA.gallery.model);
  }
  assert.equal(await gallery.locator('canvas').count(), 1);
  // Let a request finish after closing; it must not resurrect the stage.
  let finishRequest;
  const requestGate = new Promise(resolve => { finishRequest = resolve; });
  await page.route('**/models/civic/civic.glb', async route => { await requestGate; await route.continue(); });
  await page.evaluate(() => { const g = window.__galleryQA.gallery; void g.select(g.models.find(model => model.id === 'civic/civic')); });
  await gallery.getByRole('button', { name: 'Close model gallery' }).click();
  finishRequest();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__galleryQA.gallery.model === undefined && window.__galleryQA.gallery.renderer === undefined), true);
  assert.deepEqual(errors, []);
  await fs.writeFile(`${output}/results.json`, JSON.stringify({ models: catalog.length, checked: results.length, errors, results }, null, 2));
  console.log(JSON.stringify({ models: catalog.length, checked: results.length, errors, screenshots: output }));
} finally { await browser.close(); }
