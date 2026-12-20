// Real ExploreMode handoffs in an isolated browser context; existing saves are untouched.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  // Ignore development hot reloads while the workspace is being edited.
  await page.routeWebSocket('**', socket => socket.close());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      window.__takeoverQA = { carManager, exploreMode, sceneManager, seed: async () => {
        const { CityRoom, createEmptyGrid, BuildingType: BT, setGridBuilding } = await import('/@fs${root}/shared/src/index.ts');
        const { createServiceVehicleMesh } = await import('/src/world/ServiceVehicles.ts');
        const { disposeCarMesh } = await import('/src/world/CarManager.ts');
        const city = new CityRoom('takeover-qa', 'Takeover QA', 'qa', 'QA').state;
        city.grid = createEmptyGrid(); city.buildings = []; city.clock.speed = 0;
        for (let x = 0; x < 64; x++) {
          const road = { id: 'r' + x, type: BT.ROAD_STREET, position: { x, z: 20 }, placedBy: 'qa', placedAt: 0 };
          city.buildings.push(road); setGridBuilding(city.grid, road);
        }
        normalizeGridSlots(city.grid, city.buildings); setSite(undefined, city.grid); cityState = city;
        cityRenderer.syncState(city); buildMode.setCityState(city);
        lobby.hide(); worldMap.hide(); cityLoading.hide(); setInCity(true);
        const q = window.__takeoverQA; q.city = city; q.createServiceVehicleMesh = createServiceVehicleMesh; q.disposeCarMesh = disposeCarMesh;
        for (let i = 0; i < 200; i++) carManager.update(1 / 60, city);
      } };
    ` });
  });
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.__takeoverQA);
  await page.evaluate(() => window.__takeoverQA.seed());
  await page.waitForFunction(() => ['pickup', 'cheetah', 'mini', 'civic', 'fiesta', 'kansai', 'kawasaki', 'dafTruck'].every(n => window.__takeoverQA.carManager[n + 'Status'] === 'ready'));
  const results = await page.evaluate(async () => {
    const { updateVehicleDoors } = await import('/src/world/VehicleDoors.ts');
    const q = window.__takeoverQA, m = q.carManager, e = q.exploreMode;
    m.clear(); m.syncNetwork(q.city, 0); m.adjustCarCount = () => {};
    const results = [];
    const frame = (dt = .05) => { updateVehicleDoors(dt); e.update(dt, q.city); m.update(dt, q.city); };
    const settle = () => { for (let i = 0; i < 36; i++) frame(); };
    for (const service of [null, null, null, null, null, null, null, 'police', 'fire', 'ambulance', 'garbage', 'bus']) {
      let car;
      for (let i = 0; i < 100 && !car; i++) car = m.spawnCar(m.network);
      if (!car) throw new Error('No test route');
      if (service) {
        q.disposeCarMesh(car.mesh); car.mesh.removeFromParent();
        const { group, flashers } = q.createServiceVehicleMesh(service);
        car.mesh = group; q.sceneManager.scene.add(group);
        car.service = { kind: service, home: 'test-home', stopsLeft: 2, returning: false, dwell: 0, flashers };
      }
      Object.assign(car, { x: 30.5, z: 20.75, yaw: 0, v: .2, age: 2 });
      car.mesh.position.set(car.x, .03, car.z); car.mesh.rotation.y = 0;
      m.cars.push(car);
      const mesh = car.mesh, name = service || mesh.name, id = car.id;
      if (!e.start('walk', q.city, { x: 30.5, z: 20.4 })) throw new Error('Could not start walking');
      e.traveller.x = 30.5; e.traveller.z = 20.4;
      e.usePending = true; frame(1 / 60); settle();
      if (e.traveller.kind !== 'drive' || e.traveller.target?.mesh !== mesh) throw new Error('E did not take control of ' + name);
      if (e.traveller.object.children[0].children[0] !== mesh) throw new Error('Model swapped on entry');
      e.keys.forward = true; e.keys.left = true;
      for (let i = 0; i < 40; i++) { frame(); }
      e.keys.forward = e.keys.left = false;
      if (Math.hypot(car.x - 30.5, car.z - 20.75) < .2 || Math.abs(car.yaw) < .05) throw new Error('No player control for ' + name);
      if (car.mesh !== mesh || car.id !== id) throw new Error('Vehicle identity changed');
      e.usePending = true; frame(1 / 60); settle();
      if (e.traveller.kind !== 'walk' || car.manual !== 'parked') throw new Error('E did not park ' + name);
      const parked = [car.x, car.z, car.yaw];
      for (let i = 0; i < 60; i++) m.update(1 / 60, q.city);
      if (parked.some((v, i) => v !== [car.x, car.z, car.yaw][i])) throw new Error('AI moved parked car');
      e.traveller.x = car.x; e.traveller.z = car.z - .3;
      e.usePending = true; frame(1 / 60); settle();
      if (e.traveller.kind !== 'drive' || e.traveller.target?.mesh !== mesh) throw new Error('Cannot re-enter ' + name);
      e.exitEl.click(); settle();
      if (e.traveller.kind !== 'walk' || car.manual !== 'parked') throw new Error('Exit button did not step out');
      results.push({ name, drove: true, parked: true, reenteredSameVehicle: true });
      e.stop(); m.removeMesh(car); m.cars = [];
    }
    return results;
  });
  assert.equal(results.length, 12);
  assert.equal(new Set(results.slice(0, 7).map(r => r.name)).size, 7);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ results, errors }, null, 2));
} finally { await browser.close(); }
