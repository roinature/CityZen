// Builds a modern town with the imported buildings in an isolated page: no player saves or running game are touched.
// node scripts/check-modern-buildings.mjs   Needs a Vite development server started since the last edit to client/src (or QA_URL). Writes /tmp/cityzen-modern-*.png.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { MOUNT_EXTRAS } from './lib/extrasInPage.mjs';

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const errors = [], fetched = new Set();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Failed to load/.test(message.text())) errors.push(message.text()); });
  page.on('request', request => { const file = /(?:tripo-buildings|modern-extras\/models)\/(.+)\.glb/.exec(request.url()); if (file) fetched.add(file[1]); });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { CityBuildings } from '/src/world/CityBuildings.ts';
    import { CITY_STYLES } from '/src/world/CityStyle.ts';
    import { indexRoads } from '/src/world/RoadSurface.ts';
    ${MOUNT_EXTRAS}
    import { MODERN_MODELS } from '/src/world/modernSites.ts';
    import { createServiceModel, modelObstacles } from '/src/world/ServiceModels.ts';
    import { loadBuildingModel } from '/src/world/ImportedBuildings.ts';
    window.qa = { THREE, CityBuildings, CITY_STYLES, indexRoads, MODERN_MODELS, createServiceModel, modelObstacles, loadBuildingModel };
  ` }));
  await page.goto(process.env.QA_URL || 'http://localhost:5173/');
  await page.waitForFunction(() => window.qa);
  // A hamlet of homes first: it must not fetch what it has no use for.
  const hamlet = await page.evaluate(async () => {
    const q = window.qa, lots = [];
    for (let x = 0; x < 8; x++) for (let z = 0; z < 3; z++) lots.push({ id: `h${x},${z}`, placedBy: 'qa', placedAt: 0, position: { x, z },
      ...(z === 1 ? { type: 'road_street' } : { type: 'zone_commercial', density: 'low', developmentLevel: 2 }) });
    const city = new q.CityBuildings();
    city.rebuild(lots, q.indexRoads(lots), { style: q.CITY_STYLES.classic, skyline: 1 });
    await city.whenModelsLoaded();
    return city.drawn.size;
  });
  assert.ok(hamlet > 0);
  assert.deepEqual([...fetched], [], 'a town without sites fetches none of the models');

  const result = await page.evaluate(async () => {
    const q = window.qa, { THREE } = q, lots = [];
    const add = (type, x, z, more = {}) => lots.push({ id: `b${x},${z}`, type, placedBy: 'qa', placedAt: 0, position: { x, z }, ...more });
    // Blocks of six by four between streets: homes, shops, offices, then works.
    const W = 63, D = 120;
    for (let x = 0; x <= W; x++) for (let z = 0; z <= D; z++) {
      if (x % 7 === 0 || z % 5 === 0) add('road_street', x, z);
      else if (z < 15) add('zone_residential', x, z, { density: 'low', developmentLevel: 3 });
      else if (z < 45) add('zone_commercial', x, z, { density: z < 30 ? 'medium' : 'high', developmentLevel: 3 });
      else if (z < 60) add('zone_industrial', x, z, { density: 'medium', developmentLevel: 3 });
      else add('zone_residential', x, z, { density: z < 90 ? 'medium' : 'high', developmentLevel: 3 });
    }
    const city = new q.CityBuildings(), roads = q.indexRoads(lots), options = { style: q.CITY_STYLES.classic, skyline: 1 };
    city.rebuild(lots, roads, options);
    await city.whenModelsLoaded();
    city.update(1);
        const lone = {}, spots = {}, count = {}, land = {};
    for (const { unit: u, parts } of city.drawn.values()) {
      const model = q.MODERN_MODELS.find(m => m.id === u.importedResidential);
      const zone = lots.find(l => l.position.x === u.cells.x && l.position.z === u.cells.z), key = zone.type + ':' + zone.density;
      land[key] ??= { all: 0, modern: 0 };
      land[key].all += u.cells.w * u.cells.d;
      if (!model) continue;
      land[key].modern += u.cells.w * u.cells.d;
      count[model.id] = (count[model.id] ?? 0) + 1;
      if (!lone[model.id]) {
        const m = new THREE.Matrix4(); parts[0].mesh.getMatrixAt(parts[0].index, m);
        lone[model.id] = new THREE.Mesh(parts[0].mesh.geometry, parts[0].mesh.material); lone[model.id].applyMatrix4(m);
      }
      spots[model.id] ??= { x: u.x, z: u.z, w: u.w, h: u.h, d: u.d, facing: u.importedFacing, cells: u.cells };
    }
    const started = performance.now();
    for (let i = 0; i < 5; i++) city.layOut(lots, roads, options);
    const layout = (performance.now() - started) / 5;

    const scene = new THREE.Scene(), renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement);
    renderer.domElement.style.cssText = 'position:fixed;inset:0';
    scene.background = new THREE.Color(0xbfd3e0);
    scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 2.2), city.group);
    const sun = new THREE.DirectionalLight(0xfff0d8, 3);
    sun.position.set(W / 2 + 20, 45, D / 2 + 35); sun.target.position.set(W / 2, 0, D / 2); sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = .03;
    Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, far: 200 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: 0x8f8a7c }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, -.01, D / 2); ground.receiveShadow = true;
    scene.add(sun, sun.target, ground);

    // The gas station with a street on each side in turn: a car can drive in from it.
    await q.loadBuildingModel('gas_station');
    const gas = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dz], i) => {
      const at = { x: 90 + i * 4, z: 10 }, b = { id: 'gas' + i, type: 'gas_station', position: at, placedBy: 'qa', placedAt: 0 };
      const street = [-1, 0, 1].map(k => ({ id: `g${i}${k}`, type: 'road_street', placedBy: 'qa', placedAt: 0, position: { x: at.x + dx + (dz ? k : 0), z: at.z + dz + (dx ? k : 0) } }));
      const model = q.createServiceModel(b, q.CITY_STYLES.classic, undefined, q.indexRoads([b, ...street])), boxes = q.modelObstacles(model);
      scene.add(model);
      if (i === 1) for (const o of boxes) {
        const box = new THREE.Box3(new THREE.Vector3(o.x0, o.bottom ?? 0, o.z0), new THREE.Vector3(o.x1, o.top, o.z1));
        const helper = new THREE.Box3Helper(box, 0xff00ff); helper.name = 'qa'; scene.add(helper);
      }
      // A lane as wide as a car, from the middle of the street side to the middle of the lot.
      const cx = at.x + .5, cz = at.z + .5;
      let open = false;
      for (let off = -.3; off <= .3; off += .02) {
        const x0 = Math.min(cx, cx + dx * .5) - (dz ? .09 : 0) + (dz ? off : 0), x1 = Math.max(cx, cx + dx * .5) + (dz ? .09 : 0) + (dz ? off : 0);
        const z0 = Math.min(cz, cz + dz * .5) - (dx ? .09 : 0) + (dx ? off : 0), z1 = Math.max(cz, cz + dz * .5) + (dx ? .09 : 0) + (dx ? off : 0);
        if (!boxes.some(o => !o.walkable && o.bottom === undefined && o.top > .08 && o.x0 < x1 && o.x1 > x0 && o.z0 < z1 && o.z1 > z0)) open = true;
      }
      return { open, boxes: boxes.length };
    });
    q.shoot = (eye, at, fov = 40) => {
      const camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, .05, 400);
      camera.position.set(...eye); camera.lookAt(...at);
      renderer.render(scene, camera);
    };
    q.tile = spots => { // Each model by itself, from across its street.
      const stage = new THREE.Scene(); stage.background = scene.background;
      const light = new THREE.DirectionalLight(0xfff0d8, 2.5); stage.add(light, light.target, new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 2.4));
      const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]], cols = 6, w = innerWidth / cols, h = innerHeight / Math.ceil(Object.keys(spots).length / cols);
      renderer.setScissorTest(true);
      Object.entries(spots).forEach(([id, s], i) => {
        const [fx, fz] = sides[s.facing], far = Math.max(s.w, s.d, s.h) * 1.25 + .6, camera = new THREE.PerspectiveCamera(45, w / h, .05, 400);
        camera.position.set(s.x + fx * (far + s.w / 2) + fz * far * .45, s.h * .55 + .35, s.z + fz * (far + s.d / 2) - fx * far * .45);
        camera.lookAt(s.x, s.h * .45, s.z);
        light.position.copy(camera.position).add(new THREE.Vector3(0, 6, 0)); light.target.position.set(s.x, 0, s.z);
        stage.add(lone[id]);
        const box = [i % cols * w, innerHeight - (Math.floor(i / cols) + 1) * h, w, h];
        renderer.setViewport(...box); renderer.setScissor(...box); renderer.render(stage, camera);
        stage.remove(lone[id]);
      });
      renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
    };
    return { spots, count, land, gas, layout };
  });
  const shot = async (name, eye, at, fov) => {
    await page.evaluate(a => window.qa.shoot(...a), [eye, at, fov]);
    await page.screenshot({ path: `/tmp/cityzen-modern-${name}.png` });
  };
  await shot('town', [32, 42, 92], [32, 0, 30]);
  await shot('shops', [18, 9, 34], [26, .5, 21]);
  await shot('offices', [20, 10, 50], [32, 2, 36]);
  await shot('worship', [32, 30, 142], [32, 0, 95]);
  await shot('gas', [91.5, 1.6, 13.4], [95.5, .2, 10.5]);
  await shot('gas-above', [94.5, 3, 11.2], [94.5, 0, 10.5], 30);
  await page.evaluate(spots => window.qa.tile(spots), result.spots);
  await page.screenshot({ path: '/tmp/cityzen-modern-each.png' });
  console.log(JSON.stringify(result.count), JSON.stringify(Object.fromEntries(Object.entries(result.spots).map(([id, s]) => [id, +s.h.toFixed(2)]))));
  console.log(Object.entries(result.land).map(([zone, { all, modern }]) => `${zone} ${(modern / all * 100).toFixed(0)}%`).join(', '), `layout ${result.layout.toFixed(1)} ms`, JSON.stringify(result.gas));
  assert.deepEqual(errors, []);
  assert.deepEqual(Object.keys(result.count).sort(), [...fetched].filter(id => id !== 'gas-station').sort(), 'each model fetched is used');
  const worship = await page.evaluate(() => window.qa.MODERN_MODELS.filter(m => m.worship).map(m => m.id));
  const stands = Object.keys(result.count);
  assert.equal(stands.filter(id => !worship.includes(id)).length, 13, 'every other model stands somewhere in a large town');
  assert.ok(stands.filter(id => worship.includes(id)).length >= 5, 'several places of worship stand among the homes');
  assert.ok(result.gas.every(g => g.open), 'a car can drive in from the street');
} finally {
  await browser.close();
}
