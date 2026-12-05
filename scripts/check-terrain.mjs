// Requires Vite on port 5173. Set PLAYWRIGHT_MODULE when Playwright is external.
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-terrain-qa';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const errors = [];
async function prepare() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto('http://127.0.0.1:5173/');
  return page;
}
try {
  const page = await prepare();
  const results = await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { createTerrain } = await import('/src/world/Terrain.ts');
    const { CityRenderer } = await import('/src/world/CityRenderer.ts');
    const { GridRaycaster } = await import('/src/input/Raycaster.ts');
    const { CityRoom, BuildingType, getStarterEntranceX } = await import('/@fs/Users/roibenhaim/Documents/GitHub/CityZen/shared/src/index.ts');
    const assert = (condition, message) => { if (!condition) throw Error(message); };
    const scene = new THREE.Scene();
    const terrain = createTerrain(scene);
    // Select a real Earth site while the asynchronous scenery is still loading.
    terrain.setSite('tel-aviv-coast');
    const plot = scene.getObjectByName('terrain');
    const siteMap = plot.material.map;
    assert(await terrain.countrysideReady, 'Model failed to load');
    assert(plot.material.map === siteMap, 'Loading overwrote the active Earth site');
    terrain.setSite();
    const plainMap = plot.material.map;
    terrain.setSite('judean-hills');
    assert(plot.material.map !== plainMap, 'Site switching failed');
    terrain.setSite();
    assert(plot.material.map === plainMap, 'Returning to the default terrain failed');
    assert(!scene.getObjectByName('countryside-trees'), 'Fallback trees remain');
    const hills = scene.getObjectByName('countryside-hills');
    const ray = new THREE.Raycaster();
    scene.updateMatrixWorld(true);
    const hit = (x, z, object = hills) => {
      ray.set(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(object, false)[0]?.point.y;
    };
    let citySamples = 0;
    for (let x = 0; x <= 64; x++) for (let z = 0; z <= 64; z++) {
      assert(Math.abs(hit(x, z) + .06) < 1e-5, `Uneven city ground at ${x},${z}`);
      assert(Math.abs(hit(x, z, plot)) < 1e-5, 'Build surface moved from y=0');
      citySamples++;
    }
    const entranceX = getStarterEntranceX(64) + .5;
    for (let z = 64; z < 160; z++) for (const dx of [-1, 0, 1]) {
      assert(Math.abs(hit(entranceX + dx, z) + .06) < 1e-5, 'Entrance corridor is buried');
    }
    const positions = hills.geometry.attributes.position;
    let maxHeight = -Infinity;
    for (let i = 0; i < positions.count; i++) {
      maxHeight = Math.max(maxHeight, positions.getY(i));
      assert(positions.getY(i) >= -.061, 'Landscape intersects the fallback ground');
    }
    assert(maxHeight > 15, 'Original hills were lost');
    for (const name of ['countryside-model-trees', 'countryside-model-rocks']) {
      const mesh = scene.getObjectByName(name), p = mesh.geometry.attributes.position, index = mesh.geometry.index;
      assert(index.count > 0, 'All countryside props were removed');
      for (let i = 0; i < index.count; i++) {
        const v = index.getX(i), x = p.getX(v), z = p.getZ(v);
        assert(!(x > -1 && x < 65 && z > -1 && z < 65), 'Prop overlaps the city');
        assert(!(z > 64 && Math.abs(x - entranceX) < 2), 'Prop obstructs the entrance');
      }
    }
    const room = new CityRoom('terrain-qa', 'Terrain QA', 'qa', 'QA');
    room.state.resources.money = 1e7;
    let roads = 0, buildings = 0;
    for (let z = 14; z <= 55; z++) if (room.placeBuilding('qa', { x: 35, z }, BuildingType.ROAD_STREET).success) roads++;
    for (let z = 16; z < 52; z += 7) {
      for (const x of [29, 38]) if (room.placeBuilding('qa', { x, z }, BuildingType.HEALTH_CLINIC).success) buildings++;
    }
    assert(roads > 20 && buildings >= 6, 'Road/building placement regression');
    const city = new CityRenderer(scene, terrain.entranceRoad);
    city.syncState(room.state); city.update(.016, false);
    scene.background = new THREE.Color('#dce6ef');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x657853, 2.5));
    const sun = new THREE.DirectionalLight(0xffedcf, 3); sun.position.set(-50, 100, 35); scene.add(sun);
    const camera = new THREE.PerspectiveCamera(40, 1200 / 850, .1, 1500);
    camera.position.set(170, 145, 185); camera.lookAt(32, 0, 32);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(1200, 850); renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement); document.body.style.cssText = 'margin:0';
    renderer.render(scene, camera);
    // Picking still agrees with the rendered build surface at all four corners.
    const picker = new GridRaycaster(renderer.domElement);
    for (const [x, z] of [[.5, .5], [63.5, .5], [.5, 63.5], [63.5, 63.5], [32.5, 32.5]]) {
      const ndc = new THREE.Vector3(x, 0, z).project(camera);
      const cell = picker.getGridPosition((ndc.x + 1) * 600, (1 - ndc.y) * 425, camera);
      assert(cell?.x === Math.floor(x) && cell?.z === Math.floor(z), 'Build picking no longer matches the city');
    }
    window.terrainQA = { scene, camera, renderer };
    return { citySamples, maxHeight, roads, buildings, siteSwitching: true, picking: true, entranceClear: true, propsClear: true };
  });
  await page.screenshot({ path: `${output}/overview.png` });
  await page.evaluate(() => {
    const { scene, camera, renderer } = window.terrainQA;
    camera.position.set(92, 68, 103); camera.lookAt(32, 0, 32); renderer.render(scene, camera);
  });
  await page.screenshot({ path: `${output}/city.png` });
  const failed = await prepare();
  await failed.route('**/models/terrapoly-plains/plains.glb', route => route.abort());
  results.failureFallback = await failed.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { createTerrain } = await import('/src/world/Terrain.ts');
    const scene = new THREE.Scene(), terrain = createTerrain(scene);
    return !await terrain.countrysideReady && !!scene.getObjectByName('terrain') && !!scene.getObjectByName('countryside-trees');
  });
  if (!results.failureFallback || errors.length) throw Error(JSON.stringify({ results, errors }));
  await fs.writeFile(`${output}/results.json`, JSON.stringify({ ...results, errors }, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
