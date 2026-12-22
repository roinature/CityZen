// Isolated browser context and harness: no player saves or running game are touched.
// Builds a town with one farm of each kind, lets the farmhands walk to their work, and renders the crop farm's
// yard with its tractor and each farm's hands. QA_URL: a running client dev server; QA_SITE: the Earth site
// whose land the town stands on; QA_OUTPUT: where the pictures go.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import('playwright-core');
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, headless: true }
  : { channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const warnings = [];
page.on('console', message => { if (message.type() === 'warning' || message.type() === 'error') warnings.push(message.text()); });
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  // The app's own three.js module (a bare 'three' does not resolve here), so there is one copy.
  const source = await (await fetch('/src/world/FarmModels.ts')).text();
  const threeUrl = source.match(/from\\s+"([^"]*\\/three\\.js[^"]*)"/)[1];
  const sharedUrl = source.match(/from\\s+"([^"]*shared[^"]*)"/)[1];
  const [THREE, { createTerrain }, { CityRenderer }, { CarManager }, shared, { setGround }] = await Promise.all([
    import(threeUrl), import('/src/world/Terrain.ts'), import('/src/world/CityRenderer.ts'), import('/src/world/CarManager.ts'), import(sharedUrl), import('/src/world/ground.ts'),
  ]);
  window.qa = { THREE, createTerrain, CityRenderer, CarManager, setGround, ...shared };
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-farm-yard-qa';
await fs.mkdir(output, { recursive: true });
try {
  await page.goto(process.env.QA_URL || 'http://localhost:5173');
  await page.waitForFunction(() => window.qa);
  // The dev server reloads the page once if these modules bring in dependencies it had not prepared.
  await page.waitForTimeout(4000);
  await page.waitForFunction(() => window.qa);
  await page.evaluate(async site => {
    const q = window.qa, { THREE } = q;
    const scene = new THREE.Scene();
    const terrain = q.createTerrain(scene);
    await terrain.countrysideReady;
    const room = new q.CityRoom('farm-qa', 'Farm QA', 'qa', 'QA');
    room.state.resources.money = 1e7;
    room.state.siteId = site;
    q.applySiteTerrain(room.state.grid, site);
    terrain.setSite(site, room.state.grid);
    for (let x = 18; x <= 46; x++) room.placeBuilding('qa', { x, z: 30 }, q.BuildingType.ROAD_STREET);
    const farm = (use, x, z, w, d) => {
      const b = { id: `qa-${use}`, type: q.BuildingType.ZONE_AGRICULTURE, position: { x, z }, developmentLevel: 1, farm: { use, w, d }, placedAt: 0, placedBy: 'qa' };
      room.state.buildings.push(b);
      for (let cx = x; cx < x + w; cx++) for (let cz = z; cz < z + d; cz++) room.state.grid[cx][cz].buildingId = b.id;
      return b;
    };
    q.farms = { crops: farm('crops', 20, 31, 6, 5), greenhouse: farm('greenhouse', 27, 31, 4, 5), cattle: farm('cattle', 32, 31, 6, 6), chicken: farm('chicken', 39, 31, 4, 5) };
    // The street is finished: its crews would otherwise take every place a farmhand could have.
    room.state.buildings = room.state.buildings.map(b => ({ ...b, construction: undefined }));
    const city = new q.CityRenderer(scene, terrain.entranceRoad);
    const cars = new q.CarManager(scene);
    cars.setMaxCars(0);
    terrain.onHeightFieldChange(field => { q.field = field; city.setGround(field); });
    city.syncState(room.state);
    scene.background = new THREE.Color('#dce6ef');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x657853, 2.5));
    const sun = new THREE.DirectionalLight(0xffedcf, 3);
    sun.position.set(-50, 100, 35);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(40, 1280 / 860, 0.01, 1500);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(1280, 860);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement);
    document.body.style.cssText = 'margin:0';
    Object.assign(q, { scene, camera, renderer, city, cars, state: room.state });
    /** Run the town for a while. */
    q.run = seconds => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        city.update(1 / 30, false);
        // As the game's own loop does: traffic stands on the ground as the town draws it.
        q.setGround(city.getDeckGround());
        cars.update(1 / 30, room.state, room.state);
      }
    };
    /** Look from `from` at `at`; heights are above the ground at each end. */
    q.view = (from, at) => {
      const y = ([x, , z]) => q.field?.scale > 0 ? q.field.heightAt(x, z) : 0;
      camera.position.set(from[0], from[1] + y(from), from[2]);
      camera.lookAt(at[0], at[1] + y(at), at[2]);
      camera.updateMatrixWorld();
      city.prepareDraw(camera);
      cars.prepareDraw(camera);
      renderer.render(scene, camera);
    };
    q.hands = () => scene.getObjectByName('city-workers').children.map(hand => ({
      id: hand.name, role: hand.userData.role, phase: hand.userData.phase, loaded: hand.children.length > 0,
      x: hand.position.x, y: hand.position.y, z: hand.position.z,
    }));
    q.tractors = () => cars.getCars().filter(car => car.mesh.name === 'farm-tractor').map(car => ({ x: car.x, z: car.z, y: car.mesh.position.y }));
  }, process.env.QA_SITE || 'san-joaquin');
  // The tractor and the farmhand load on demand; then everyone walks to their first spot.
  await page.waitForFunction(() => { window.qa.run(0.5); return window.qa.tractors().length && window.qa.hands().some(hand => hand.loaded); }, null, { timeout: 60_000, polling: 250 })
    .catch(async error => {
      console.error(await page.evaluate(() => ({ hands: window.qa.hands?.(), tractors: window.qa.tractors?.() })), errors, warnings);
      throw error;
    });
  await page.evaluate(() => window.qa.run(90));
  await page.waitForTimeout(500);

  const found = await page.evaluate(() => ({ hands: window.qa.hands(), tractors: window.qa.tractors() }));
  assert.equal(found.tractors.length, 1, 'One tractor, on the crop farm');
  assert.ok(found.hands.length >= 6, `Every farm has hands (${found.hands.length})`);
  assert.ok(found.hands.every(hand => hand.role === 'farm' && hand.loaded), 'They are all farmhands, drawn');
  const shot = async (name, from, at) => {
    await page.waitForTimeout(300);
    await page.evaluate(([from, at]) => window.qa.view(from, at), [from, at]);
    await page.screenshot({ path: `${output}/${name}.png` });
  };
  await shot('farms', [33, 14, 48], [33, 0, 33]);
  const tractor = found.tractors[0];
  await shot('yard', [tractor.x + 0.9, 0.55, tractor.z + 1.5], [tractor.x - 0.35, 0.08, tractor.z]);
  await shot('tractor', [tractor.x + 0.45, 0.2, tractor.z + 0.6], [tractor.x, 0.09, tractor.z]);
  for (const use of ['crops', 'greenhouse', 'cattle', 'chicken']) {
    const hand = found.hands.find(h => h.id.startsWith(`farm:qa-${use}:`) && h.phase === 'working') ?? found.hands.find(h => h.id.startsWith(`farm:qa-${use}:`));
    assert.ok(hand, `${use}: a hand`);
    // From the open side: the path beside the glasshouses and chicken houses is at the farm's edge.
    const side = use === 'chicken' || use === 'greenhouse' ? -0.45 : 0.42;
    await shot(`hand-${use}`, [hand.x + side, 0.26, hand.z + 0.5], [hand.x, 0.08, hand.z]);
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ...found, output }, null, 2));
} finally {
  await browser.close();
}
