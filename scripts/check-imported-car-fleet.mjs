// Isolated browser fixture: no player saves or running game are changed.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { CarManager } from '/src/world/CarManager.ts';
    import { CarTraveller } from '/src/world/explore/CarTraveller.ts';
    import { createGalleryCatalog } from '/src/ui/ModelGalleryCatalog.ts';
    import { CityRoom, createEmptyGrid, BuildingType } from '/@fs${root}/shared/src/index.ts';
    const state = new CityRoom('fleet-qa', 'Fleet QA', 'qa', 'QA').state;
    state.grid = createEmptyGrid(); state.buildings = [];
    for (let x = 0; x < 64; x++) state.buildings.push({ id: 'road-' + x, type: BuildingType.ROAD_STREET, position: { x, z: 10 }, placedBy: 'qa', placedAt: 0 });
    const manager = new CarManager(new THREE.Scene());
    manager.setMaxCars(14);
    window.qa = { state, manager, CarTraveller, createGalleryCatalog };
  ` }));
  await page.route('**/models/**/*.glb', async route => {
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const initial = await page.evaluate(() => {
    const q = window.qa;
    q.manager.update(1 / 60, q.state);
    return { cars: q.manager.cars.length, oldCatalogEntry: q.createGalleryCatalog().some(m => m.id === 'city-car') };
  });
  assert.equal(initial.cars, 0, 'No simple or invisible cars spawn while models load');
  assert.equal(initial.oldCatalogEntry, false, 'City car is absent from the gallery');
  await page.waitForFunction(() => ['pickup', 'cheetah', 'mini', 'civic', 'fiesta', 'kansai', 'kawasaki', 'dafTruck'].every(name => window.qa.manager[name + 'Status'] === 'ready'));
  const result = await page.evaluate(() => {
    const q = window.qa, m = q.manager;
    const models = [];
    for (let i = 0; i < 14; i++) {
      let car;
      for (let attempt = 0; attempt < 100 && !car; attempt++) car = m.spawnCar(m.network);
      if (!car) throw new Error('No route for test car');
      models.push(car.mesh.name);
      car.mesh.traverse(c => { if (c.isMesh && c.geometry.getAttribute('position').count < 1) throw new Error('Empty model'); });
      m.removeMesh(car);
    }
    q.driver = new q.CarTraveller();
    q.disposed = new q.CarTraveller(); q.disposed.dispose();
    return { models, catalogRemoved: !q.createGalleryCatalog().some(m => m.id === 'city-car') };
  });
  assert.equal(new Set(result.models).size, 8, 'All eight detailed models are selected');
  assert.ok(result.models.every(name => name.length > 0), 'No unnamed procedural fallback remains');
  await page.waitForFunction(() => window.qa.driver.object.children[0].children[0]?.name === 'honda-civic-dx');
  const player = await page.evaluate(() => {
    const q = window.qa;
    const name = q.driver.object.children[0].children[0].name;
    q.driver.dispose();
    return { name, disposedChildren: q.disposed.object.children[0].children.length };
  });
  assert.equal(player.disposedChildren, 0, 'A disposed driver cannot acquire a late model');
  await page.route('**/models/civic/civic-doors.glb', route => route.abort());
  await page.reload();
  await page.waitForFunction(() => window.qa);
  await page.evaluate(() => window.qa.manager.update(1 / 60, window.qa.state));
  await page.waitForFunction(() => window.qa.manager.civicStatus === 'failed'
    && ['pickup', 'cheetah', 'mini', 'fiesta', 'kansai', 'kawasaki', 'dafTruck'].every(name => window.qa.manager[name + 'Status'] === 'ready'));
  const fallback = await page.evaluate(() => {
    const m = window.qa.manager;
    m.ambientSpawnCount = 3; // The unavailable Civic's slot.
    for (let i = 0; i < 100; i++) {
      const car = m.spawnCar(m.network);
      if (car) { const name = car.mesh.name; m.removeMesh(car); return name; }
    }
    return null;
  });
  assert.equal(fallback, 'ford-fiesta-zetec-s', 'A failed model uses the next detailed vehicle');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ...result, player, fallback, errors }, null, 2));
} finally {
  await browser.close();
}
