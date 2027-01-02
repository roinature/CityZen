// Isolated browser context and harness: no player saves or running game are touched.
// Mounts the Ancient India pack, builds a River Ghat on a shore with the town's boats, and lets it run: pictures, what can
// be walked on, how often a boat lies at the steps, and its place on the explore map.
// node scripts/check-river-ghat.mjs   Needs a running client dev server (or QA_URL). QA_OUTPUT: where the pictures go.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const output = process.env.QA_OUTPUT ?? '/tmp/cityzen-river-ghat';
await mkdir(output, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 850 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Failed to load|stays empty|Could not|validation|shader/i.test(message.text())) errors.push(message.text()); });
  const home = process.env.QA_URL || 'http://localhost:5173/';
  const main = await (await page.request.get(new URL('src/main.ts', home).href)).text();
  const from = file => main.match(new RegExp(`"([^"]*${file.replace(/[.]/g, '[.]')}[^"]*)"`))?.[1] ?? assert.fail(`main.ts does not import ${file}`);
  const modules = ['/three.js', '/shared/', '/src/world/Terrain.ts', '/src/world/CityRenderer.ts', '/src/world/BoatManager.ts', '/src/world/DLCBoatModels.ts', '/src/cart/dlcManager.ts', '/src/cart/cultureRegistry.ts'].map(from);
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    const [THREE, ...rest] = await Promise.all(${JSON.stringify(modules)}.map(url => import(url)));
    window.qa = Object.assign({ THREE }, ...rest);
  ` }));
  await page.goto(home);
  await page.waitForFunction(() => window.qa);
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => window.qa);
  await page.evaluate(async () => {
    const q = window.qa, { THREE, BuildingType: T } = q;
    const dlc = (await (await fetch('/__dev_dlc/manifest.json')).json()).find(d => d.base === '/__dev_dlc/ancient-india/');
    await new q.DLCManager().mount(dlc);
    const culture = q.getCulture((await (await fetch(dlc.base + 'pack.json')).json()).cultures[0].id);
    q.setActiveCulture(culture.id);
    const scene = new THREE.Scene(), terrain = q.createTerrain(scene);
    await terrain.countrysideReady;
    const { state } = new q.CityRoom('ghat-qa', 'Ghat QA', 'qa', 'QA', undefined, 'kochi-coast');
    q.applyCultureToCity(state, culture);
    // A lot on dry land with open water before it, on the real coast.
    const grid = state.grid, type = T.WATERFRONT_DOCK, at = (x, z) => grid[x]?.[z] ? grid[x][z].terrain ?? 'flat' : undefined;
    let lot;
    for (let x = 2; x < grid.length - 3; x++) for (let z = 2; z < grid.length - 3; z++) for (const [facing, orientation, nx, nz] of [['S', 'EW', 0, 1], ['N', 'EW', 0, -1], ['W', 'NS', -1, 0], ['E', 'NS', 1, 0]]) {
      const cell = (along, out) => [Math.floor(x + 1 + nx * out + nz * along), Math.floor(z + 1 + nz * out - nx * along)];
      let score = 0;
      for (const along of [-.5, .5]) for (const out of [-.5, .5]) if (['water', 'steep', undefined].includes(at(...cell(along, out)))) score -= 99;
      for (const along of [-1.5, -.5, .5, 1.5]) for (const out of [1.5, 2.5, 3.5, 4.5, 5.5]) score += at(...cell(along, out)) === 'water' ? 1 : Math.abs(along) < 1 && out < 3 ? -30 : 0;
      for (const along of [-1.5, -.5, .5, 1.5]) if (at(...cell(along, -1.5)) !== 'water') score++;
      if (score > (lot?.score ?? 0) && q.getWaterfrontFacing(grid, { x, z }, type, orientation) === facing) lot = { score, x, z, facing, orientation, nx, nz, cell };
    }
    if (!lot) throw new Error('no shore');
    q.lot = lot;
    // Places below are given as if the lot were at (25, 28) and faced +Z.
    q.at = (x, z) => [lot.x + 1 + lot.nx * (z - 29) + lot.nz * (x - 26), lot.z + 1 + lot.nz * (z - 29) - lot.nx * (x - 26)];
    for (const column of grid) for (const c of column) c.buildingId = c.railId = null;
    state.buildings = [{ id: 'ghat', type, position: { x: lot.x, z: lot.z }, orientation: lot.orientation, placedBy: 'qa', placedAt: 0 }];
    for (const along of [-.5, .5]) for (const out of [-.5, .5]) { const [x, z] = lot.cell(along, out); grid[x][z].buildingId = 'ghat'; }
    for (let along = -5.5; along < 6; along++) { const [x, z] = lot.cell(along, -1.5); if (['water', 'steep', undefined].includes(at(x, z))) continue; state.buildings.push({ id: `r${x},${z}`, type: T.ROAD_STREET, position: { x, z }, orientation: lot.orientation, placedBy: 'qa', placedAt: 0 }); grid[x][z].buildingId = `r${x},${z}`; }
    terrain.setSite(state.siteId, grid);
    const boats = q.boats = new q.BoatManager(scene);
    const city = q.city = new q.CityRenderer(scene, terrain.entranceRoad);
    terrain.onHeightFieldChange(field => city.setGround(field));
    city.syncState(state);
    city.update(1 / 30, false);
    await city.whenModelsReady();
    await Promise.all(q.getActiveDLCBoatSpecs(culture.id).map(q.loadDLCBoatModel));
    city.setCrewedBoats(() => boats.getCrewed());
    const field = city.getGradedGround() ?? terrain.getNaturalHeightField();
    terrain.syncWaterFlooding(q.computeWaterFlooding({ grid: state.grid, field, siteId: state.siteId }), field, true);
    q.state = state; q.culture = culture; q.terrain = terrain;
    scene.background = new THREE.Color(0xbfd3e0);
    scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
    { const [x, z] = q.at(16, 46), [tx, tz] = q.at(26, 29); sun.position.set(x, 24, z); sun.target.position.set(tx, 0, tz); } sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = .02;
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, far: 90 });
    scene.add(sun, sun.target);
    const renderer = q.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement); document.body.style.cssText = 'margin:0';
    renderer.domElement.style.cssText = 'position:fixed;inset:0';
    q.scene = scene;
    q.run = seconds => { for (let t = 0; t < seconds; t += 1 / 30) { city.update(1 / 30, false); boats.update(1 / 30, state); } terrain.updateWater(seconds); };
    // The boats alone, for long stretches.
    q.sail = seconds => { for (let t = 0; t < seconds; t += 1 / 30) boats.update(1 / 30, state); };
    // Looks at a water carrier from ahead and to one side.
    q.shootCarrier = () => {
      const e = city.river.ghats[0].walkers[1].person.matrix.elements, camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .01, 400);
      camera.position.set(e[12] + e[8] * .3 + e[0] * .15, e[13] + .15, e[14] + e[10] * .3 + e[2] * .15); camera.lookAt(e[12], e[13] + .08, e[14]); camera.updateMatrixWorld();
      city.prepareDraw(camera); renderer.render(scene, camera);
    };
    q.shoot = (eye, look, fov = 45) => {
      eye = [q.at(eye[0], eye[2])[0], eye[1], q.at(eye[0], eye[2])[1]]; look = [q.at(look[0], look[2])[0], look[1], q.at(look[0], look[2])[1]];
      const ground = city.models.get('ghat').group.position.y, camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, .01, 400);
      camera.position.set(eye[0], eye[1] + ground, eye[2]); camera.lookAt(look[0], look[1] + ground, look[2]); camera.updateMatrixWorld();
      city.prepareDraw(camera); renderer.render(scene, camera);
      const people = {};
      scene.getObjectByName('river-life').traverse(o => { if (o.isInstancedMesh && o.visible) people[o.name] = o.count; });
      return { people, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    };
  });
  await page.waitForFunction(() => { window.qa.run(0.1); window.qa.shoot([26, 1, 33], [26, 0, 29]); let n = 0; window.qa.scene.getObjectByName('river-life').traverse(o => { if (o.isInstancedMesh) n++; }); return n > 5; }, null, { polling: 250, timeout: 10000 }).catch(error => assert.fail(`nobody came: ${errors.join('; ') || error.message}`));
  const walk = await page.evaluate(() => {
    const map = window.qa.city.getObstacles(), STEP = .06, R = .035;
    const go = (x, z, dx, dz, far) => {
      [dx, dz] = [window.qa.lot.nx * dz + window.qa.lot.nz * dx, window.qa.lot.nz * dz - window.qa.lot.nx * dx]; [x, z] = window.qa.at(x, z);
      const ground = window.qa.city.models.get('ghat').group.position.y + .035;
      let y = ground, d = 0, top = 0;
      for (; d < far; d += .01) {
        const nx = x + dx * d, nz = z + dz * d;
        if (map.hits(nx, nz, R, y + STEP, y + .156)) break;
        const at = map.walkableTopAt(nx, nz, y + STEP);
        y = Math.max(ground, at); top = Math.max(top, y - ground);
      }
      return { went: +d.toFixed(2), y: +(y - ground).toFixed(3), top: +top.toFixed(3) };
    };
    return { through: go(26, 27.95, 0, 1, 2.05), side: go(25.85, 30.1, 0, -1, 1.2) };
  });
  const moored = await page.evaluate(() => {
    const q = window.qa, n = [0, 0, 0], kinds = new Set();
    for (let t = 0; t < 600; t += 1) { q.sail(1); const at = q.boats.getBoats().filter(b => b.phase === 'docked' && b.berthId?.startsWith('ghat')); n[at.length]++; at.forEach(b => kinds.add(b.kind)); }
    return { berths: q.boats.getBerths().map(b => b.id), secondsWithBoats: n, kinds: [...kinds], crewed: q.boats.getCrewed().length, boats: q.boats.getBoats().length };
  });
  const pois = await page.evaluate(async url => (await import(url)).outdoorPois(window.qa.state.grid, () => 'waterfront_dock', 0, 0, 'Ghat QA', window.qa.culture).filter(p => p.key === 'ghat'), '/src/world/explore/PointsOfInterest.ts');
  console.log(walk, moored, pois);
  // On to when two boats lie at the steps.
  await page.evaluate(() => { const q = window.qa; for (let i = 0; i < 2000 && q.boats.getBoats().filter(b => b.phase === 'docked' && b.berthId).length < 2; i++) q.sail(.3); });
  const shots = { boat: [0, [27.3, .3, 31.1], [26.74, .07, 30.4]], boat2: [0, [26.2, .25, 30.9], [26.74, .07, 30.4]], hood: [0, [26.1, .16, 30.15], [26.74, .09, 30.4]],
    town: [0, [28.6, 2, 33.4], [26, 0, 29.6]], river: [.5, [26.3, .55, 31.9], [26, .12, 29]], bathers: [1, [26.5, .17, 30.75], [25.9, .04, 30.1]], steps: [1, [26.95, .42, 30.2], [25.4, .1, 29.3]], street: [0, [26.4, .35, 27.3], [26, .25, 29]], terrace: [1, [26.25, .42, 29.1], [25.2, .28, 28.55]],
    pavilion: [1, [26.1, .4, 29.1], [26.65, .28, 28.5]], washers: [1, [26.25, .2, 30.35], [26.5, .05, 29.9]], pot: ['carrier', [0, 0, 0], [0, 0, 0]] };
  for (const [name, [wait, ...shot]] of Object.entries(shots)) {
    const info = await page.evaluate(([wait, shot]) => { if (wait === 'carrier') return window.qa.shootCarrier(); window.qa.run(wait); return window.qa.shoot(...shot); }, [wait, shot]);
    if (name === 'town' || name === 'river') console.log(name, JSON.stringify(info));
    await page.screenshot({ path: `${output}/${name}.png` });
  }
  const cost = await page.evaluate(() => { const q = window.qa, t = performance.now(); for (let i = 0; i < 200; i++) q.city.river.update(1 / 60); const u = performance.now(), camera = new q.THREE.PerspectiveCamera(); const [x, z] = q.at(26, 31); camera.position.set(x, .3, z); for (let i = 0; i < 200; i++) q.city.river.prepareDraw(camera); return { updateMs: (u - t) / 200, prepareMs: (performance.now() - u) / 200 }; });
  console.log(cost);
  assert.ok(walk.through.went >= 2 && walk.through.top > .2, 'an explorer can walk from the street over the terrace to the water');
  assert.ok(walk.side.top > .2, 'the steps can be climbed from the water');
  assert.equal(moored.berths.length, 2);
  assert.ok(moored.secondsWithBoats[0] < 300, 'a boat lies at the steps most of the time');
  assert.equal(pois[0]?.name, 'River Ghat');
  // The land round the town is not loaded here.
  assert.deepEqual(errors.filter(e => !e.startsWith('Terrain around this town')), []);
} finally {
  await browser.close();
}
