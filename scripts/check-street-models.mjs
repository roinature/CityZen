// Draws the imported traffic lights, road rollers, off-road pickup and tank in a small modern town, and drives the tank
// out of its barracks. Isolated page: no player saves or running game are touched.
// node scripts/check-street-models.mjs   Needs a Vite development server started since the last edit to client/src (or QA_URL). Writes /tmp/cityzen-street-*.png (or QA_OUTPUT).
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { MOUNT_EXTRAS } from './lib/extrasInPage.mjs';

const out = process.env.QA_OUTPUT || '/tmp';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 860 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Could not load|Failed to load/.test(message.text())) errors.push(message.text()); });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `${MOUNT_EXTRAS}
    const source = await (await fetch('/src/world/FarmModels.ts')).text();
    const url = name => source.match(new RegExp('from\\\\s+"([^"]*' + name + '[^"]*)"'))[1];
    const [THREE, shared, ...mods] = await Promise.all([import(url('/three\\\\.js')), import(url('shared')),
      ...['world/CityRenderer', 'world/CarManager', 'world/ConstructionSites', 'world/StreetModels', 'world/TripoVehicles', 'world/explore/CarTraveller', 'world/ground', 'world/CarDamage', 'ui/ModelGalleryCatalog', 'cart/cultureRegistry'].map(f => import('/src/' + f + '.ts'))]);
    window.qa = Object.assign({ THREE }, shared, ...mods);
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.waitForFunction(() => window.qa);
  await page.waitForTimeout(3000); // The server reloads the page once if it meets new dependencies.
  await page.waitForFunction(() => window.qa);
  const shot = name => page.screenshot({ path: `${out}/cityzen-street-${name}.png` });

  const town = await page.evaluate(async () => {
    const q = window.qa, { THREE, BuildingType: BT } = q;
    const room = new q.CityRoom('street-qa', 'Street QA', 'qa', 'QA'), { state } = room;
    state.grid = q.createEmptyGrid(); state.buildings = [];
    const add = (type, x, z, more = {}) => {
      const b = { id: `b${x},${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0, ...more };
      state.buildings.push(b);
      const { w, d } = q.getEffectiveSize(type, more.orientation);
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) state.grid[x + i][z + j].buildingId = b.id;
    };
    // A street crossing at (20, 20), and two avenues, each two cells wide, that cross at (30..31, 20..21).
    for (let x = 12; x <= 40; x++) for (let z = 12; z <= 30; z++) {
      const street = z === 20 || x === 20, avenue = x === 30 || x === 31 || (z === 21 && x > 29);
      if (avenue || (z === 20 && x > 29)) {
        if (x === 30) add(BT.ROAD_AVENUE, x, z, { orientation: 'NS' });
        else if (x > 31 && z === 20) add(BT.ROAD_AVENUE, x, z, { orientation: 'EW' });
      } else if (street) add(BT.ROAD_STREET, x, z);
      else if (Math.abs(z - 20) < 4 && x > 15 && x < 36 && !(x < 20 && z < 20)) add(BT.ZONE_COMMERCIAL, x, z, { density: 'medium', developmentLevel: 2 });
    }
    add(BT.MIL_BARRACKS, 16, 18);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#cfdde8');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x77806a, 2.2));
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.6); sun.position.set(30, 60, 50); scene.add(sun);
    const city = new q.CityRenderer(scene), cars = new q.CarManager(scene);
    cars.setMaxCars(0);
    city.syncState(state);
    const camera = new THREE.PerspectiveCamera(40, 1300 / 860, 0.01, 500);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(1300, 860); renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement); document.body.style.margin = '0';
    q.view = (from, at) => {
      camera.position.set(...from); camera.lookAt(...at); camera.updateMatrixWorld();
      city.prepareDraw(camera); cars.prepareDraw(camera); renderer.render(scene, camera);
      return renderer.info.render.triangles;
    };
    q.run = seconds => { for (let t = 0; t < seconds; t += 1 / 30) { city.update(1 / 30, false); cars.update(1 / 30, state, state); } };
    Object.assign(q, { scene, city, cars, state, camera });
    // Rollers at three places of their own.
    const sites = new q.ConstructionSites();
    scene.add(sites.group);
    sites.start([0, 1, 2].map(i => ({ id: 's' + i, type: BT.ROAD_STREET, position: { x: 22 + i, z: 20 }, placedBy: 'qa', placedAt: 0, construction: { start: 0, end: 100, dx: 1, crewStarted: true } })),
      b => ({ rect: { ...b.position, w: 1, d: 1 }, height: 0, base: 0 }));
    sites.update(50, 50);
    const until = performance.now() + 40000;
    const tank = () => cars.cars.find(car => car.mesh.name === 'abrams-tank');
    const lights = scene.getObjectByName('traffic-lights');
    while (!tank() || !lights.getObjectByName('signal-arm') || sites.group.children.some(p => p.children.length !== 1)) {
      if (performance.now() > until) throw new Error('Not loaded: ' + JSON.stringify({ tank: !!tank(), lights: lights.children.map(c => c.name), junctions: cars.network?.junctions.map(j => [j.minX, j.minZ, j.control]), rollers: sites.group.children.map(p => p.children.length) }));
      q.run(0.5);
      await new Promise(done => setTimeout(done, 50));
    }
    await new Promise(done => setTimeout(done, 1500));
    q.sites = sites; q.tank = tank;
    const gallery = q.createGalleryCatalog().map(entry => entry.file).filter(Boolean);
    return {
      missing: [...q.STREET_MODELS.map(m => 'tripo-street/' + m.id)].filter(f => !gallery.some(g => g.endsWith(f + '.glb'))),
      poles: Object.fromEntries(q.STREET_MODELS.slice(3).map(({ id }) => [id, lights.children.find(c => c.name === id)?.count])),
      junctions: cars.network.junctions.filter(j => j.control === 'signal').map(j => [j.minX, j.minZ, j.maxX, j.maxZ]),
      rollers: sites.group.children.map(p => p.children[0].name).sort(),
      positions: q.streetModel('signal-post').geometry.getAttribute('position').array.constructor.name,
      tank: (({ x, z, yaw }) => ({ x, z, yaw }))(tank()),
    };
  });
  console.log(JSON.stringify(town));
  assert.deepEqual(town.missing, [], 'every model is in the gallery');
  assert.deepEqual(town.rollers, ['cab-roller', 'canopy-roller', 'open-roller']);

  // As a driver heading east sees the crossing, then the big junction, then from above.
  await page.evaluate(() => { const q = window.qa; q.run(1); q.view([18.6, .25, 20.35], [21, .25, 20.35]); }); await shot('crossing');
  await page.evaluate(() => window.qa.view([32.9, .3, 20.3], [30, .45, 20])); await shot('junction-west');
  await page.evaluate(() => window.qa.view([19.4, .3, 19.5], [20.2, .22, 21.3])); await shot('walk');
  await page.evaluate(() => window.qa.view([28.6, .3, 20.7], [30, .42, 20.85])); await shot('junction');
  await page.evaluate(() => window.qa.view([23.4, 1, 22], [23.4, .1, 20.4])); await shot('rollers');
  const far = await page.evaluate(() => window.qa.view([26, 16, 34], [26, 0, 20])); await shot('above');
  await page.evaluate(() => window.qa.view([18.9, .75, 21.3], [17.5, .15, 19.6])); await shot('barracks');

  const drive = await page.evaluate(async () => {
    const q = window.qa, { THREE } = q, tank = q.tank(), from = { x: tank.x, z: tank.z };
    const idle = { forward: false, back: false, left: false, right: false, action: false, shift: false, use: false, lookX: 0, lookY: 0 };
    const world = { traffic: q.cars, state: q.state, obstacles: q.city.getObstacles(), surfaceAt: () => 'road', roadSpeedAt: () => 1, groundY: () => .03, groundAt: () => .03, townAt: () => ({ cityId: 'c', name: 'T' }) };
    const driver = new q.CarTraveller(false);
    if (!driver.board(world, tank)) throw new Error('Could not board the tank');
    q.scene.add(driver.object);
    const go = (seconds, input, stop = () => false) => { for (let t = 0; t < seconds && !stop(); t += 1 / 60) { driver.update(1 / 60, { ...idle, ...input }, world); q.cars.update(1 / 60, q.state); } };
    go(6, { forward: true }, () => driver.z > 20.3);
    const out = { x: driver.x, z: driver.z };
    go(2, { action: true });
    const yaw = driver.yaw;
    go(6, { left: true }, () => driver.yaw > -.02);
    const spun = { by: driver.yaw - yaw, moved: Math.hypot(driver.x - out.x, driver.z - out.z) };
    // A car left standing in its way.
    let blocker = null;
    for (let tries = 0; !blocker; tries++) {
      if (tries > 200) throw new Error('No parked car loaded');
      blocker = q.cars.createParkedCar({ key: 'qa', lotId: 'qa', x: driver.x + 1.3, z: driver.z, yaw: Math.PI / 2, roll: .05 });
      if (!blocker) await new Promise(done => setTimeout(done, 50));
    }
    blocker.lotSlot = undefined;
    q.cars.cars.push(blocker);
    const was = blocker.x;
    go(3, { forward: true }, () => driver.x > was + .5);
    q.driver = driver;
    return { from, out, spun, shoved: blocker.x - was, speed: driver.v * 36, carDamage: q.vehicleDamage(blocker.mesh), tankDamage: q.vehicleDamage(tank.mesh) };
  });
  console.log(JSON.stringify({ ...drive, far }));
  await page.evaluate(() => { const q = window.qa, { x, z } = q.driver; q.view([x + 1.5, .55, z + .3], [x + .2, .1, z]); }); await shot('tank');
  assert.ok(drive.out.z > 20.25, 'the tank drives out of its yard into the street');
  assert.ok(drive.spun.by > 1 && drive.spun.moved < .3, 'it turns on the spot');
  assert.ok(drive.shoved > .2 && drive.carDamage > 0 && drive.tankDamage === 0, 'it shoves and dents a car without a mark of its own');
  assert.deepEqual(errors, []);
  console.log('Street models check passed');
} finally {
  await browser.close();
}
