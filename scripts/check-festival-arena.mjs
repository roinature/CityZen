// Isolated browser context and harness: no player saves or running game are touched.
// Mounts the Ancient India pack, builds a Festival Arena, lets it run and walks in: pictures, and what can be walked on.
// node scripts/check-festival-arena.mjs   Needs a running client dev server (or QA_URL). QA_OUTPUT: where the pictures go.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const output = process.env.QA_OUTPUT ?? '/tmp/cityzen-festival-arena';
await mkdir(output, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 850 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Failed to load|stays empty|Could not|validation|shader/i.test(message.text())) errors.push(message.text()); });
  const home = process.env.QA_URL || 'http://localhost:5173/';
  const main = await (await page.request.get(new URL('src/main.ts', home).href)).text();
  const from = file => main.match(new RegExp(`"([^"]*${file.replace(/[.]/g, '[.]')}[^"]*)"`))?.[1] ?? assert.fail(`main.ts does not import ${file}`);
  const modules = ['/three.js', '/shared/', '/src/world/Terrain.ts', '/src/world/CityRenderer.ts', '/src/cart/dlcManager.ts', '/src/cart/cultureRegistry.ts'].map(from);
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
    const { state } = new q.CityRoom('arena-qa', 'Arena QA', 'qa', 'QA');
    q.applyCultureToCity(state, culture);
    terrain.setSite(undefined, state.grid);
    state.buildings = [{ id: 'arena', type: T.TOUR_STADIUM, position: { x: 20, z: 20 }, placedBy: 'qa', placedAt: 0 }];
    for (let x = 20; x < 32; x++) for (let z = 20; z < 30; z++) state.grid[x][z].buildingId = 'arena';
    for (let x = 16; x < 36; x++) state.buildings.push({ id: `r${x}`, type: T.ROAD_STREET, position: { x, z: 30 }, orientation: 'EW', placedBy: 'qa', placedAt: 0 });
    const city = q.city = new q.CityRenderer(scene, terrain.entranceRoad);
    terrain.onHeightFieldChange(field => city.setGround(field));
    city.syncState(state);
    city.update(1 / 30, false);
    await city.whenModelsReady();
    scene.background = new THREE.Color(0xbfd3e0);
    scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
    sun.position.set(14, 24, 44); sun.target.position.set(26, 0, 25); sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = .02;
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, far: 90 });
    scene.add(sun, sun.target);
    const renderer = q.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement); document.body.style.cssText = 'margin:0';
    renderer.domElement.style.cssText = 'position:fixed;inset:0';
    q.scene = scene;
    q.run = seconds => { for (let t = 0; t < seconds; t += 1 / 30) city.update(1 / 30, false); };
    // Runs on to where every trunk is up, and looks at the second elephant from beside it.
    q.salute = () => {
      const [arena] = city.festivals.arenas;
      while (Math.abs(arena.clock % 42 - 37.6) > .05) city.update(1 / 30, false);
      const at = city.festivals.bodies[1], side = at.dz * (at.x - 26) - at.dx * (at.z - 25) > 0 ? 1 : -1;
      return [[at.x + at.dx * .9 + side * at.dz * .8, .3, at.z + at.dz * .9 - side * at.dx * .8], [at.x, .17, at.z]];
    };
    q.shoot = (eye, look, fov = 45) => {
      const ground = city.deck?.heightAt(26, 25) ?? 0, camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, .01, 400);
      camera.position.set(eye[0], eye[1] + ground, eye[2]); camera.lookAt(look[0], look[1] + ground, look[2]); camera.updateMatrixWorld();
      city.prepareDraw(camera); renderer.render(scene, camera);
      const people = {};
      scene.getObjectByName('festival-arenas').traverse(o => { if (o.isInstancedMesh) people[o.name] = o.count; });
      return { people, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    };
  });
  await page.waitForFunction(() => { window.qa.run(0.1); let n = 0; window.qa.scene.getObjectByName('festival-arenas').traverse(o => { if (o.name === 'festival-chariot') n++; }); return n === 2 && window.qa.scene.getObjectByName('festival-elephants'); }, null, { polling: 250, timeout: 8000 }).catch(error => assert.fail(`nobody came: ${errors.join('; ') || error.message}`));
  const walk = await page.evaluate(() => {
    const map = window.qa.city.getObstacles(), STEP = .06, R = .035;
    // Up the front steps of each place on foot, a little at a time, as WalkTraveller does.
    const go = (x, z, dx, dz, far) => {
      let y = (window.qa.city.deck?.heightAt(x, z) ?? 0) + .035, d = 0;
      for (; d < far; d += .01) {
        const nx = x + dx * d, nz = z + dz * d;
        if (map.hits(nx, nz, R, y + STEP, y + .156)) break;
        const top = map.walkableTopAt(nx, nz, y + STEP);
        y = top > -Infinity ? top : y;
      }
      return { went: +d.toFixed(2), y: +y.toFixed(3) };
    };
    return { gate: go(26, 30.1, 0, -1, 9), corner: go(31.95, 29.9, -.7, -.7, 1.5), stand: go(23, 26.5, 0, 1, 3), pavilion: go(26, 24, 0, -1, 4), east: go(28.5, 25, 1, 0, 4) };
  });
  console.log(walk);
  const shots = { town: [20, [26, 7, 37], [26, 0, 25.4]], gate: [0, [26, .22, 30.4], [26, .25, 25]], floor: [3, [27.9, .24, 27.4], [25, .25, 24.6]], elephants: [0, [25.1, .3, 27.5], [26.4, .2, 26.6]], stand: [0, [23.2, .55, 27.2], [23.4, .4, 28.8]], seats: [0, [24, .5, 28], [22.6, .4, 28.5]],
    ring: [0, [26.7, .32, 25.5], [26, .18, 25]], grapple: [7, [26.6, .3, 25.4], [26, .18, 25]], pavilion: [0, [26.3, .5, 23], [26, .38, 21.5]], halt: ['salute', [0, 0, 0], [0, 0, 0]], race: [20, [28.6, .5, 27.9], [26, .15, 27]] };
  for (const [name, [wait, ...shot]] of Object.entries(shots)) {
    const info = await page.evaluate(([wait, shot]) => { if (wait === 'salute') shot = window.qa.salute(); else window.qa.run(wait); return window.qa.shoot(...shot); }, [wait, shot]);
    if (name === 'town' || name === 'floor') console.log(name, JSON.stringify(info));
    await page.screenshot({ path: `${output}/${name}.png` });
  }
  const cost = await page.evaluate(() => { const t = performance.now(); for (let i = 0; i < 100; i++) { window.qa.city.update(1 / 60, false); } const u = performance.now(); for (let i = 0; i < 20; i++) window.qa.shoot([26, .25, 30.4], [26, .25, 25]); return { updateMs: (u - t) / 100, drawMs: (performance.now() - u) / 20 }; });
  console.log(cost);
  assert.ok(walk.gate.went > 5.5, 'the gate leads in and across the ring');
  assert.ok(walk.corner.went > 1.4, 'the corners are open');
  assert.ok(walk.stand.y > .6 && walk.east.y > .6, 'the stands can be climbed');
  assert.ok(walk.pavilion.y > .2, 'the steps lead up to the pavilion');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
