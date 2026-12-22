// Isolated browser context and harness: no player saves or running game are touched.
// Builds a town with a street, houses, a railway and open land, checks where the wild grass grows and how
// much of it is drawn from far, middle and near, and renders each view. QA_URL: a running client dev server;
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
  const threeUrl = (await (await fetch('/src/world/WildGrass.ts')).text()).match(/from\\s+"([^"]*\\/three\\.js[^"]*)"/)[1];
  const sharedUrl = (await (await fetch('/src/world/WildGrass.ts')).text()).match(/from\\s+"([^"]*shared[^"]*)"/)[1];
  const [THREE, { createTerrain }, { CityRenderer }, shared] = await Promise.all([
    import(threeUrl), import('/src/world/Terrain.ts'), import('/src/world/CityRenderer.ts'), import(sharedUrl),
  ]);
  window.qa = { THREE, createTerrain, CityRenderer, ...shared };
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-wild-grass-qa';
await fs.mkdir(output, { recursive: true });
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  await page.evaluate(async site => {
    const q = window.qa, { THREE } = q;
    const scene = new THREE.Scene();
    const terrain = q.createTerrain(scene);
    await terrain.countrysideReady;
    const room = new q.CityRoom('grass-qa', 'Grass QA', 'qa', 'QA');
    room.state.resources.money = 1e7;
    room.state.siteId = site;
    q.applySiteTerrain(room.state.grid, site);
    terrain.setSite(site, room.state.grid);
    for (let z = 20; z <= 44; z++) room.placeBuilding('qa', { x: 32, z }, q.BuildingType.ROAD_STREET);
    for (let z = 22; z <= 30; z += 2) room.placeBuilding('qa', { x: 33, z }, q.BuildingType.ZONE_RESIDENTIAL);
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
    const grass = scene.getObjectByName('wild-grass');
    Object.assign(q, { scene, camera, renderer, city, grass, grid: room.state.grid });
    q.roads = new Set(room.state.buildings.filter(b => b.type === q.BuildingType.ROAD_STREET).map(b => `${b.position.x},${b.position.z}`));
    /** Look from `from` at `at`, and say how many tufts are drawn with each model. */
    q.view = (from, at) => {
      // Heights are above the ground at each end.
      const y = ([x, , z]) => q.field?.scale > 0 ? q.field.heightAt(x, z) : 0;
      camera.position.set(from[0], from[1] + y(from), from[2]);
      camera.lookAt(at[0], at[1] + y(at), at[2]);
      camera.updateMatrixWorld();
      city.prepareDraw(camera);
      renderer.render(scene, camera);
      const drawn = { near: 0, far: 0, triangles: 0 };
      for (const mesh of grass.children) {
        if (!mesh.visible) continue;
        const triangles = mesh.geometry.index.count / 3;
        drawn[triangles > 100 ? 'near' : 'far'] += mesh.count;
        drawn.triangles += mesh.count * triangles;
      }
      return drawn;
    };
  }, process.env.QA_SITE || 'san-joaquin');
  await page.waitForFunction(() => window.qa.grass.children.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(500);

  const placed = await page.evaluate(() => {
    const q = window.qa;
    // The meshes the tufts were placed in, which are not themselves drawn.
    const sources = q.grass.children.filter(mesh => !mesh.visible && mesh.count > 0 && mesh.geometry.index.count / 3 > 100);
    let count = 0, onTaken = 0, onSidewalk = 0, finite = true;
    const road = (x, z) => q.roads.has(`${x},${z}`);
    for (const mesh of sources) {
      const m = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++) {
        const x = m[i * 16 + 12], z = m[i * 16 + 14];
        finite &&= Number.isFinite(x + m[i * 16 + 13] + z);
        count++;
        const cell = q.grid[Math.floor(x)]?.[Math.floor(z)];
        if (!cell || cell.buildingId || cell.railId || cell.terrain) onTaken++;
        if ((road(Math.floor(x + 0.26), Math.floor(z)) || road(Math.floor(x - 0.26), Math.floor(z))) && !road(Math.floor(x), Math.floor(z))) onSidewalk++;
      }
    }
    return { sources: sources.length, count, onTaken, onSidewalk, finite, roads: q.roads.size };
  });
  assert.equal(placed.sources, 2, 'Both tufts are planted');
  assert.ok(placed.roads > 10, 'The street was laid');
  assert.ok(placed.count > 5000 && placed.count <= 36000, `Tufts all over the open land (${placed.count})`);
  assert.ok(placed.finite, 'Every tuft has a place');
  assert.equal(placed.onTaken, 0, 'None on a road, a lot or the track');
  assert.equal(placed.onSidewalk, 0, 'None on the sidewalk');

  const shot = async (name, from, at) => {
    // Levels of detail change at most every fifth of a second.
    await page.waitForTimeout(300);
    const drawn = await page.evaluate(([from, at]) => window.qa.view(from, at), [from, at]);
    await page.screenshot({ path: `${output}/${name}.png` });
    return drawn;
  };
  const overview = await shot('overview', [92, 68, 103], [32, 0, 32]);
  assert.equal(overview.near + overview.far, 0, 'Nothing is drawn from the city overview');
  const street = await shot('street', [38, 4.5, 44], [31, 0, 33]);
  assert.ok(street.far > 200 && street.triangles < 400_000, `Simple tufts from above a street (${JSON.stringify(street)})`);
  const walk = await shot('walk', [29.2, 0.16, 36.5], [26, 0.05, 33]);
  assert.ok(walk.near > 0, `Whole tufts at eye level (${JSON.stringify(walk)})`);
  const close = await shot('close', [29.2, 0.12, 36.5], [28.9, 0.03, 36.1]);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ placed, overview, street, walk, close, output }, null, 2));
} finally {
  await browser.close();
}
