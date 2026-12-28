// Isolated browser context and harness: no player saves or running game are touched.
// Builds a town with a cattle and a horse farm, moves it through the culture packs, and renders the animals each keeps,
// then the Medieval Europe and Wild West coaches on its street. QA_URL: a running client dev server;
// QA_OUTPUT: where the pictures go; QA_PACKS: the packs to look at, comma separated.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import('playwright-core');
const packs = (process.env.QA_PACKS ?? 'age-of-pyramids,medieval-europe,wild-west,polynesian-island').split(',');
const cultures = await Promise.all(packs.map(async pack =>
  JSON.parse(await fs.readFile(new URL(`../dlc/${pack}/pack.json`, import.meta.url), 'utf8')).cultures[0]));
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, headless: true }
  : { channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (/animal|livestock|DLC vehicle/i.test(message.text())) errors.push(message.text()); });
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  // The app's own three.js module (a bare 'three' does not resolve here), so there is one copy.
  const source = await (await fetch('/src/world/FarmModels.ts')).text();
  const threeUrl = source.match(/from\\s+"([^"]*\\/three\\.js[^"]*)"/)[1];
  const sharedUrl = source.match(/from\\s+"([^"]*shared[^"]*)"/)[1];
  const [THREE, { createTerrain }, { CityRenderer }, shared, registry, vehicles] = await Promise.all([
    import(threeUrl), import('/src/world/Terrain.ts'), import('/src/world/CityRenderer.ts'), import(sharedUrl),
    import('/src/cart/cultureRegistry.ts'), import('/src/world/DLCVehicleModels.ts'),
  ]);
  window.qa = { THREE, createTerrain, CityRenderer, ...shared, ...registry, ...vehicles };
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-livestock-qa';
await fs.mkdir(output, { recursive: true });
try {
  await page.goto(process.env.QA_URL || 'http://localhost:5173');
  await page.waitForFunction(() => window.qa);
  // The dev server reloads the page once if these modules bring in dependencies it had not prepared.
  await page.waitForTimeout(4000);
  await page.waitForFunction(() => window.qa);
  await page.evaluate(() => {
    const q = window.qa, { THREE } = q;
    const scene = new THREE.Scene();
    const terrain = q.createTerrain(scene);
    const room = new q.CityRoom('livestock-qa', 'Livestock QA', 'qa', 'QA');
    room.state.resources.money = 1e7;
    for (let x = 18; x <= 40; x++) room.placeBuilding('qa', { x, z: 30 }, q.BuildingType.ROAD_STREET);
    const farm = (use, x) => {
      const b = { id: `qa-${use}`, type: q.BuildingType.ZONE_AGRICULTURE, position: { x, z: 31 }, developmentLevel: 1, farm: { use, w: 5, d: 5 }, placedAt: 0, placedBy: 'qa' };
      room.state.buildings.push(b);
      for (let cx = x; cx < x + 5; cx++) for (let cz = 31; cz < 36; cz++) room.state.grid[cx][cz].buildingId = b.id;
    };
    farm('cattle', 22);
    farm('horse', 28);
    room.state.buildings = room.state.buildings.map(b => ({ ...b, construction: undefined }));
    const city = new q.CityRenderer(scene, terrain.entranceRoad);
    terrain.onHeightFieldChange(field => { q.field = field; city.setGround(field); });
    scene.background = new THREE.Color('#dce6ef');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x657853, 2.5));
    const sun = new THREE.DirectionalLight(0xffedcf, 3);
    sun.position.set(50, 100, 65);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(36, 1280 / 720, 0.01, 1500);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(1280, 720);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement);
    document.body.style.cssText = 'margin:0';
    q.enter = culture => {
      q.registerCulture(culture);
      q.setActiveCulture(culture.id);
      room.state.cultureId = culture.id;
      city.syncState({ ...room.state, buildings: [...room.state.buildings] });
    };
    q.run = seconds => { for (let t = 0; t < seconds; t += 1 / 30) city.update(1 / 30, false); };
    q.view = (from, at) => {
      const y = ([x, , z]) => q.field?.scale > 0 ? q.field.heightAt(x, z) : 0;
      camera.position.set(from[0], from[1] + y(from), from[2]);
      camera.lookAt(at[0], at[1] + y(at), at[2]);
      camera.updateMatrixWorld();
      city.prepareDraw(camera);
      renderer.render(scene, camera);
    };
    q.herds = () => {
      const seen = {};
      scene.traverse(o => { if (o.isInstancedMesh && o.name.startsWith('farm-') && o.morphTexture) seen[o.name] = o.count; });
      return seen;
    };
    q.park = async (url, lengthMeters, x) => {
      const spec = { id: url, url, lengthMeters, speedFactor: 1 };
      if (!await q.loadDLCVehicleModel(spec)) throw new Error(`Could not load ${url}`);
      const coach = q.createDLCVehicleMesh(spec, () => new THREE.Mesh(new THREE.PlaneGeometry(0, 0)));
      coach.position.set(x * q.CELL_SIZE, 0.08, 30.35 * q.CELL_SIZE);
      scene.add(coach);
    };
  });
  const cell = await page.evaluate(() => window.qa.CELL_SIZE);
  const file = { 'dairy-cow': 'farm-cows', 'brown-cow': 'farm-brown-cows', sheep: 'farm-sheep', pig: 'farm-pigs', horse: 'farm-horses', donkey: 'farm-donkeys', camel: 'farm-camels' };
  for (const [i, culture] of cultures.entries()) {
    await page.evaluate(c => window.qa.enter(c), culture);
    const wanted = [...(culture.farmAnimals.cattle ?? ['dairy-cow']), ...(culture.farmAnimals.horse ?? ['horse'])];
    // The first update asks for the models; the boxes stand in until they arrive.
    await page.waitForFunction(names => { window.qa.run(0.1); const herds = window.qa.herds(); return names.every(name => herds[name]); },
      wanted.map(animal => file[animal]), { polling: 250, timeout: 15000 }).catch(() => {});
    const herds = await page.evaluate(() => { window.qa.run(6); return window.qa.herds(); });
    console.log(packs[i], herds);
    for (const animal of wanted) assert.ok(herds[file[animal]] > 0, `${packs[i]} has no ${animal}`);
    for (const [name, x] of [['cattle', 24.5], ['horse', 30.5]]) {
      await page.evaluate(([x, c]) => window.qa.view([(x + 0.8) * c, 0.85 * c, 37.6 * c], [x * c, 0.0, 34.4 * c]), [x, cell]);
      await page.screenshot({ path: `${output}/${packs[i]}-${name}.png` });
    }
  }
  await page.evaluate(() => Promise.all([
    window.qa.park('/__dev_dlc/medieval-europe/models/travelling-coach.glb', 6.4, 24),
    window.qa.park('/__dev_dlc/wild-west/models/overland-coach.glb', 6.4, 25),
  ]));
  await page.evaluate(c => window.qa.view([25.4 * c, 0.6 * c, 31.6 * c], [24.5 * c, 0.05 * c, 30.35 * c]), cell);
  await page.screenshot({ path: `${output}/coaches.png` });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
