// Isolated browser context and harness: no player saves or running game are touched.
// Builds a small town with parks and gardens, checks the Flora placements and trees per city style,
// renders it, and opens a Flora plant in the model gallery. QA_URL: a running client dev server.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import('playwright-core');
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, headless: true }
  : { channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  // The app's own three.js module (a bare 'three' does not resolve here), so there is one copy.
  const threeUrl = (await (await fetch('/src/world/Flora.ts')).text()).match(/from\\s+"([^"]*\\/three\\.js[^"]*)"/)[1];
  const [THREE, { StreetFurniture }, { CITY_STYLES }, roads, flora, { ModelGallery }] = await Promise.all([
    import(threeUrl), import('/src/world/StreetFurniture.ts'), import('/src/world/CityStyle.ts'),
    import('/src/world/RoadSurface.ts'), import('/src/world/Flora.ts'), import('/src/ui/ModelGallery.ts'),
  ]);
  window.qa = { THREE, StreetFurniture, CITY_STYLES, ...roads, ...flora, ModelGallery };
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-flora-qa';
await fs.mkdir(output, { recursive: true });
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  await page.evaluate(() => {
    const q = window.qa;
    const lot = (type, x, z, extra = {}) => ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0, ...extra });
    q.lots = [];
    // A street along z = 4 with two parks and three houses north of it, parks and shops south of it.
    for (let x = 1; x <= 8; x++) q.lots.push(lot('road_street', x, 4));
    for (const x of [2, 3]) q.lots.push(lot('park', x, 3));
    for (const x of [5, 6, 7]) q.lots.push(lot('zone_residential', x, 3, { density: 'low', developmentLevel: 2 }));
    for (const x of [2, 3, 4]) q.lots.push(lot('park', x, 5));
    for (const x of [6, 7]) q.lots.push(lot('zone_commercial', x, 5));
    q.roads = q.indexRoads(q.lots);
    q.furniture = new q.StreetFurniture(false);
    q.rebuild = style => q.furniture.rebuild(q.lots, q.roads, 12, q.CITY_STYLES[style], true);
    q.rebuild('classic');
  });

  // Every species of every style is fetched once and planted.
  const settled = () => page.waitForFunction(() => {
    const f = window.qa.furniture;
    return f.importedTrees.templates && f.importedTrees.group.children.some(m => m.name === 'imported-tree-foliage')
      && f.flora.group.children.length > 0;
  }, null, { timeout: 120_000 });
  await settled();
  await page.waitForTimeout(1500);
  const classic = await page.evaluate(() => {
    const q = window.qa, f = q.furniture;
    const meshes = f.flora.group.children;
    const instances = Object.fromEntries(meshes.filter(m => m.name.endsWith('foliage')).map(m => [m.name.replace(/^flora-|-foliage$/g, ''), m.count]));
    const roleOf = id => q.FLORA.find(p => p.id === id)?.role;
    const byRole = {};
    for (const [id, n] of Object.entries(instances)) byRole[roleOf(id)] = (byRole[roleOf(id)] ?? 0) + n;
    return {
      instances, byRole,
      finite: meshes.every(m => Array.from(m.instanceMatrix.array).every(Number.isFinite)),
      treeTemplates: f.importedTrees.templates.length,
      floraTreeTemplates: f.importedTrees.templates.filter(t => !t.tint).length,
      expectedFloraTrees: q.floraFor('tree', 'classic').length,
      styleOnly: Object.keys(instances).every(id => {
        const p = q.FLORA.find(x => x.id === id);
        return !p.styles.length || p.styles.includes('classic') || id === 'sculpted-box-hedge';
      }),
    };
  });
  // 5 parks × 4 quarters: a 7-flower bed, a corner shrub or topiary and 2 grass tufts. Each of the 3 houses
  // that gets a back-garden tree (about two in three) also gets a shrub and 3 flowers.
  const gardens = (classic.byRole.flower - 5 * 4 * 7) / 3;
  assert.ok(Number.isInteger(gardens) && gardens >= 1 && gardens <= 3, `Flower beds and garden borders (${classic.byRole.flower})`);
  assert.equal(classic.byRole.grass, 5 * 4 * 2, 'Grass tufts beside park shrubs');
  assert.ok(classic.instances['sculpted-box-hedge'] > 0, 'Hedges line the park sides without a street');
  assert.ok(classic.finite, 'Instance matrices are finite');
  assert.ok(classic.styleOnly, 'Only plants for the classic style are planted');
  assert.equal(classic.floraTreeTemplates, classic.expectedFloraTrees, 'Classic Flora trees join the tree pool');

  const camera = async (file, view = { position: [4.4, 4.2, 7.6], target: [4.2, 0, 4.4] }) => {
    await page.evaluate(view => {
      window.qa.view = view;
      const q = window.qa, T = q.THREE;
      q.renderer ??= new T.WebGLRenderer({ antialias: true });
      q.renderer.setSize(1280, 860);
      q.renderer.shadowMap.enabled = true;
      document.body.replaceChildren(q.renderer.domElement);
      const scene = new T.Scene();
      scene.background = new T.Color(0xbcd4e6);
      scene.add(new T.HemisphereLight(0xe8f0ff, 0x5a6a48, 1.5));
      const sun = new T.DirectionalLight(0xfff0d8, 2.6);
      sun.position.set(2, 6, 3);
      sun.target.position.set(4.5, 0, 4.5);
      sun.castShadow = true;
      Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
      sun.shadow.mapSize.set(2048, 2048);
      scene.add(sun, sun.target);
      const lawn = new T.Mesh(new T.PlaneGeometry(12, 12).rotateX(-Math.PI / 2).translate(6, 0, 6), new T.MeshStandardMaterial({ color: 0x769a50 }));
      lawn.receiveShadow = true;
      const street = new T.Mesh(new T.PlaneGeometry(9, 1).rotateX(-Math.PI / 2).translate(4.5, 0.004, 4.5), new T.MeshStandardMaterial({ color: 0x383d46 }));
      scene.add(lawn, street, q.furniture.group);
      const cam = new T.PerspectiveCamera(32, 1280 / 860, 0.05, 100);
      cam.position.set(...q.view.position);
      cam.lookAt(...q.view.target);
      q.renderer.render(scene, cam);
      scene.remove(q.furniture.group);
    }, view);
    await page.screenshot({ path: `${output}/${file}` });
  };
  await camera('town-classic.png');
  await camera('park-classic.png', { position: [3.3, 1.5, 6.9], target: [3.1, 0, 5.4] });

  await page.evaluate(() => window.qa.rebuild('mediterranean'));
  await page.waitForFunction(() => {
    const f = window.qa.furniture;
    return f.importedTrees.templates?.some(t => !t.tint) && f.flora.group.children.length > 0
      && window.qa.floraFor('tree', 'mediterranean').length === f.importedTrees.templates.filter(t => !t.tint).length;
  }, null, { timeout: 120_000 });
  await page.waitForTimeout(1500);
  const mediterranean = await page.evaluate(() => {
    const f = window.qa.furniture;
    return { floraTreeTemplates: f.importedTrees.templates.filter(t => !t.tint).length, meshes: f.flora.group.children.length };
  });
  await camera('town-mediterranean.png');

  // A rebuild that empties the town leaves no stale plants behind, even with downloads in flight.
  await page.evaluate(() => { window.qa.rebuild('nordic'); window.qa.furniture.rebuild([], new Map(), 12, window.qa.CITY_STYLES.nordic, true); });
  await page.waitForTimeout(3000);
  const emptied = await page.evaluate(() => window.qa.furniture.flora.group.children.length);
  assert.equal(emptied, 0, 'Clearing during load creates no stale instances');

  await page.evaluate(() => {
    const q = window.qa;
    q.gallery = new q.ModelGallery(document.body, () => {});
    q.gallery.selected = q.gallery.models.find(m => m.id === 'flora/cherry-bloom');
    q.gallery.show();
  });
  await page.waitForFunction(() => window.qa.gallery.model || document.querySelector('.gallery-error'));
  assert.equal(await page.locator('.gallery-error').count(), 0);
  const gallery = await page.evaluate(() => ({
    flora: window.qa.gallery.models.filter(m => m.category === 'Flora').length,
    plants: window.qa.FLORA.length,
  }));
  assert.equal(gallery.flora, gallery.plants, 'Every Flora plant is in the gallery');
  const credits = await page.locator('.gallery-credit a').getAttribute('href');
  const creditsText = await (await page.request.get(new URL(credits, page.url()).href)).text();
  assert.ok(creditsText.includes('ProcThreeTree') && creditsText.includes('MIT License'), 'Gallery credits name TreeGen and its licence');
  await page.evaluate(() => window.qa.gallery.update(0));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${output}/gallery.png` });

  assert.deepEqual(errors, [], 'No browser exceptions');
  const result = { classic, mediterranean, emptied, gallery, errors };
  await fs.writeFile(`${output}/results.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
