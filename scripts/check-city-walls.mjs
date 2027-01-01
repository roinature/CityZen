// Isolated browser context and harness: no player saves or running game are touched.
// Mounts an era's pack, builds a walled town with a street, an avenue and corners, and renders its walls and gates.
// node scripts/check-city-walls.mjs [pack]   Needs a running client dev server (or QA_URL). QA_SITE: an Earth site for
// its land, flat without one. Writes /tmp/cityzen-walls-<pack>-*.png.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const pack = process.argv[2] ?? 'roman-times', site = process.env.QA_SITE ?? '';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 850 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Failed to load|validation|shader/i.test(message.text())) errors.push(message.text()); });
  const home = process.env.QA_URL || 'http://localhost:5173/';
  // Where the game itself finds these modules: the dev server gives edited ones a new address, and there must be one copy.
  const main = await (await page.request.get(new URL('src/main.ts', home).href)).text();
  const from = file => main.match(new RegExp(`"([^"]*${file.replace(/[.]/g, '[.]')}[^"]*)"`))?.[1] ?? assert.fail(`main.ts does not import ${file}`);
  const modules = ['/three.js', '/shared/', '/src/world/Terrain.ts', '/src/world/CityRenderer.ts', '/src/cart/dlcManager.ts', '/src/world/WallKit.ts', '/src/cart/cultureRegistry.ts'].map(from);
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    const [THREE, ...rest] = await Promise.all(${JSON.stringify(modules)}.map(url => import(url)));
    window.qa = Object.assign({ THREE }, ...rest);
  ` }));
  await page.goto(home);
  await page.waitForFunction(() => window.qa);
  // The dev server reloads the page once if these modules bring in dependencies it had not prepared.
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => window.qa);
  const report = await page.evaluate(async ({ pack, site }) => {
    const q = window.qa, { THREE, BuildingType: T } = q;
    const dlc = (await (await fetch('/__dev_dlc/manifest.json')).json()).find(d => d.base === `/__dev_dlc/${pack}/`);
    await new q.DLCManager().mount(dlc);
    const culture = q.getCulture((await (await fetch(dlc.base + 'pack.json')).json()).cultures[0].id);
    q.setActiveCulture(culture.id);
    const scene = new THREE.Scene(), terrain = q.createTerrain(scene);
    await terrain.countrysideReady;
    const { state } = new q.CityRoom('walls-qa', 'Walls QA', 'qa', 'QA');
    q.applyCultureToCity(state, culture);
    if (site) { state.siteId = site; q.applySiteTerrain(state.grid, site); }
    terrain.setSite(site || undefined, state.grid);
    let id = 0;
    const put = (type, x, z, more = {}) => state.buildings.push({ id: `w${id++}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0, ...more });
    const [x0, x1, z0, z1] = [20, 36, 20, 32], street = 25, avenue = [30, 31];
    for (let z = z0 - 5; z <= z1 + 5; z++) { put(T.ROAD_STREET, street, z, { orientation: 'NS' }); for (const x of avenue) put(T.ROAD_STREET, x, z, { orientation: 'NS' }); }
    for (let x = x0; x <= x1; x++) for (const z of [z0, z1]) if (x !== street && !avenue.includes(x)) put(T.CITY_WALL, x, z);
    for (let z = z0 + 1; z < z1; z++) for (const x of [x0, x1]) put(T.CITY_WALL, x, z);
    const city = new q.CityRenderer(scene, terrain.entranceRoad);
    terrain.onHeightFieldChange(field => city.setGround(field));
    city.syncState(state);
    city.update(1 / 30, false);
    await city.whenModelsReady();
    await new Promise(done => setTimeout(done, 300));
    const started = performance.now();
    city.update(1 / 30, false); city.getObstacles();
    const rebuildMs = performance.now() - started;
    const walls = scene.getObjectByName('city-walls');
    scene.background = new THREE.Color(0xbfd3e0);
    scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
    sun.position.set(10, 30, 55); sun.target.position.set(28, 0, 26); sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = .02;
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 120 });
    scene.add(sun, sun.target);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement); document.body.style.cssText = 'margin:0';
    renderer.domElement.style.cssText = 'position:fixed;inset:0';
    const map = city.getObstacles(), at = (x, z) => map.hits(x, z, .03, city.deck?.heightAt(x, z) ?? 0, (city.deck?.heightAt(x, z) ?? 0) + .15);
    q.shoot = (eye, look, fov = 40) => {
      const y = city.deck?.heightAt(look[0], look[2]) ?? 0, camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, .02, 400);
      camera.position.set(eye[0], eye[1] + y, eye[2]); camera.lookAt(look[0], look[1] + y, look[2]);
      renderer.render(scene, camera);
    };
    return { kit: Boolean(q.getWallKit(culture.id)), rebuildMs, cells: state.buildings.filter(b => b.type === T.CITY_WALL).length,
      meshes: walls.children.map(m => ({ textured: Boolean(m.material.map), triangles: m.geometry.index?.count / 3 })),
      wallBlocks: at(22.5, 32.5), streetOpen: [-.38, -.2, 0, .2, .38].every(a => !at(street + .5 + a, 32.5)), jambBlocks: at(street - .1, 32.5),
      avenueOpen: [30.2, 31, 31.8].every(x => !at(x, 32.5)) };
  }, { pack, site });
  const shots = { town: [[14, 11, 44], [28, 0, 27]], gate: [[24, .9, 36], [25.5, .55, 32.5]], walker: [[25.86, .16, 33.9], [25.5, .45, 32.5], 65], avenue: [[32.5, 1.4, 35.5], [31, .4, 32.5]],
    wall: [[21.8, .5, 34.2], [22.8, .35, 32.5], 50], inside: [[23.9, .55, 30.2], [25.3, .5, 32.5]], corner: [[18.6, 1.9, 34.8], [20.5, .4, 32.3]], above: [[25.5, 3, 30], [25.5, .3, 32.5]] };
  for (const [name, shot] of Object.entries(shots)) {
    await page.evaluate(shot => window.qa.shoot(...shot), shot);
    await page.screenshot({ path: `/tmp/cityzen-walls-${pack}${site && '-' + site}-${name}.png` });
  }
  console.log(pack, site, JSON.stringify(report));
  assert.deepEqual(errors, []);
  assert.ok(report.kit && report.meshes.length && report.meshes.every(m => m.textured), 'the walls are drawn with the pack\'s model');
  assert.ok(report.wallBlocks && report.jambBlocks, 'walls and gate jambs stop a walker');
  assert.ok(report.streetOpen && report.avenueOpen, 'the ways through the gates are clear');
} finally {
  await browser.close();
}
