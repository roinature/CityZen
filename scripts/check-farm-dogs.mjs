// Isolated browser context and harness: no player saves or running game are touched.
// Builds a town with a cattle farm, checks that its two dogs wait by the barn, run over to someone walking
// past and then keep them company, and renders each moment. QA_URL: a running client dev server;
// QA_SITE: the Earth site whose land the town stands on.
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
  const source = await (await fetch('/src/world/FarmModels.ts')).text();
  const threeUrl = source.match(/from\\s+"([^"]*\\/three\\.js[^"]*)"/)[1];
  const sharedUrl = source.match(/from\\s+"([^"]*shared[^"]*)"/)[1];
  const [THREE, { createTerrain }, { CityRenderer }, shared] = await Promise.all([
    import(threeUrl), import('/src/world/Terrain.ts'), import('/src/world/CityRenderer.ts'), import(sharedUrl),
  ]);
  window.qa = { THREE, createTerrain, CityRenderer, ...shared };
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-farm-dogs-qa';
await fs.mkdir(output, { recursive: true });
const BREEDS = ['farm-retrievers', 'farm-guardian-dogs'];
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  await page.evaluate(async site => {
    const q = window.qa, { THREE } = q;
    const scene = new THREE.Scene();
    const terrain = q.createTerrain(scene);
    await terrain.countrysideReady;
    const room = new q.CityRoom('dog-qa', 'Dog QA', 'qa', 'QA');
    room.state.resources.money = 1e7;
    room.state.siteId = site;
    q.applySiteTerrain(room.state.grid, site);
    terrain.setSite(site, room.state.grid);
    for (let x = 20; x <= 40; x++) room.placeBuilding('qa', { x, z: 23 }, q.BuildingType.ROAD_STREET);
    const positions = Array.from({ length: 64 }, (_, i) => ({ x: 24 + i % 8, z: 24 + Math.floor(i / 8) }));
    const { buildings: [farm] } = room.placeBuildings('qa', { positions, type: q.BuildingType.ZONE_AGRICULTURE, farmUse: 'cattle' });
    farm.developmentLevel = 1;
    const city = new q.CityRenderer(scene, terrain.entranceRoad);
    terrain.onHeightFieldChange(field => { q.field = field; city.setGround(field); });
    city.syncState(room.state);
    city.update(0.016, false);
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
    // A post the height of a person, standing in for the walker.
    const walker = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.116, 4, 12), new THREE.MeshStandardMaterial({ color: '#3c6fb3' }));
    scene.add(walker);
    Object.assign(q, { scene, camera, renderer, city, walker });
    const y = (x, z) => q.field?.scale > 0 ? q.field.heightAt(x, z) : 0;
    /** Where each dog stands, by mesh name. */
    q.dogs = names => names.map(name => {
      const mesh = scene.getObjectByName(name);
      return mesh && { x: mesh.instanceMatrix.array[12], y: mesh.instanceMatrix.array[13] - y(mesh.instanceMatrix.array[12], mesh.instanceMatrix.array[14]), z: mesh.instanceMatrix.array[14] };
    });
    /** Walks the visitor from `from` by `by` over `seconds`, or with no `from` lets time pass with nobody about. */
    q.walk = (from, by, seconds) => {
      let closest = Infinity;
      for (let i = 1; i <= seconds * 60; i++) {
        const at = from && { x: from.x + by.x * i / (seconds * 60), z: from.z + by.z * i / (seconds * 60) };
        city.setVisitor(at);
        city.update(1 / 60, false);
        if (!at) continue;
        walker.position.set(at.x, y(at.x, at.z) + 0.078, at.z);
        for (const dog of q.dogs(['farm-retrievers', 'farm-guardian-dogs'])) closest = Math.min(closest, Math.hypot(dog.x - at.x, dog.z - at.z));
      }
      return closest;
    };
    q.view = (from, at) => {
      camera.position.set(from[0], from[1] + y(from[0], from[2]), from[2]);
      camera.lookAt(at[0], at[1] + y(at[0], at[2]), at[2]);
      camera.updateMatrixWorld();
      city.prepareDraw(camera);
      renderer.render(scene, camera);
    };
  }, process.env.QA_SITE || 'san-joaquin');
  await page.waitForFunction(names => names.every(name => window.qa.scene.getObjectByName(name)), BREEDS, { timeout: 60_000 });
  const shot = async (name, from, at) => {
    await page.evaluate(([from, at]) => window.qa.view(from, at), [from, at]);
    await page.screenshot({ path: `${output}/${name}.png` });
  };
  const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  // Nobody about: the dogs keep to their spot in front of the barn (the farm is at 24,24; the barn's door faces +Z).
  const kennel = { x: 24 + 8 * 0.26, z: 24 + 1.38 };
  await page.evaluate(() => { window.qa.walker.visible = false; window.qa.walk(null, null, 6); });
  const home = await page.evaluate(names => window.qa.dogs(names), BREEDS);
  for (const dog of home) {
    assert.ok(near(dog, kennel) < 0.3, `A dog waits by the barn (${JSON.stringify(dog)})`);
    assert.ok(Math.abs(dog.y) < 0.03, `It stands on the ground (${dog.y})`);
  }
  await shot('home', [kennel.x + 0.5, 0.22, kennel.z + 0.9], [kennel.x, 0.05, kennel.z]);

  // Someone strolls down the street past the farm: both dogs run over and go along, without running into them.
  const closest = await page.evaluate(() => {
    window.qa.walker.visible = true;
    return window.qa.walk({ x: 21, z: 23.3 }, { x: 5.7, z: 0 }, 30);
  });
  const company = await page.evaluate(names => window.qa.dogs(names), BREEDS);
  const walker = { x: 26.7, z: 23.3 };
  for (const dog of company) assert.ok(near(dog, walker) < 0.35, `A dog keeps the walker company (${JSON.stringify(dog)})`);
  assert.ok(near(company[0], company[1]) > 0.06, 'The dogs are side by side, not inside each other');
  assert.ok(closest > 0.05, `Neither dog runs into the walker (${closest})`);
  await shot('company', [walker.x + 0.75, 0.2, walker.z - 0.45], [walker.x - 0.1, 0.07, walker.z]);
  await shot('company-close', [walker.x + 0.38, 0.11, walker.z - 0.12], [walker.x - 0.05, 0.06, walker.z]);

  // They leave the town on foot no more: the dogs trot home.
  await page.evaluate(() => { window.qa.walker.visible = false; window.qa.walk(null, null, 20); });
  const back = await page.evaluate(names => window.qa.dogs(names), BREEDS);
  for (const dog of back) assert.ok(near(dog, kennel) < 0.3, `A dog goes home (${JSON.stringify(dog)})`);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ home, company, closest, back, output }, null, 2));
} finally {
  await browser.close();
}
