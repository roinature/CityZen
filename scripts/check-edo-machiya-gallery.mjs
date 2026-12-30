// Isolated browser check of the Edo shop through the real model gallery.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const modelUrl = `/@fs${path.resolve('dlc/edo-japan/models/edo-machiya-shop.glb')}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [{ ModelGallery }, models] = await Promise.all([
    import('/src/ui/ModelGallery.ts'), import('/src/world/ResidentialModels.ts')
  ]);
  models.registerDLCResidentialModel('edo-japan:edo-machiya-shop',
    ${JSON.stringify(modelUrl)},
    { w: 2, d: 2 }, undefined, 'commercial', ['low', 'medium']);
  window.qa = { gallery: new ModelGallery(document.body, () => {}) };
  window.qa.gallery.show();
  void window.qa.gallery.select(window.qa.gallery.models.find(m => m.id === 'zone_commercial-low-1'));
` }));
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa?.gallery?.model && window.qa.gallery.selected.id === 'zone_commercial-low-1', { timeout: 30000 });
  const result = await page.evaluate(() => {
    const gallery = window.qa.gallery;
    gallery.autoRotate = false;
    gallery.update(0);
    const nodes = [];
    gallery.model.traverse(node => { if (node.name) nodes.push(node.name); });
    return { stats: gallery.stats, nodes, error: document.querySelector('.gallery-error')?.textContent };
  });
  assert.equal(result.error, undefined);
  assert.ok(result.nodes.includes('city-buildings'));
  assert.ok(result.nodes.some(name => name.startsWith('edo-japan:edo-machiya-shop-')));
  assert.deepEqual([...new Set(result.nodes.filter(name => name.startsWith('edo-japan:edo-machiya-shop-')))].sort(),
    Array.from({ length: 6 }, (_, i) => `edo-japan:edo-machiya-shop-1-${i}`));
  assert.deepEqual(errors, []);
  await page.screenshot({ path: 'design/zone-commercial-low-1/gallery-after.png' });
  await writeFile('design/zone-commercial-low-1/gallery-check.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
