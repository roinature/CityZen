// Compare the live factories at the same distance, and verify scale survives traffic updates.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.routeWebSocket('**', socket => socket.close());
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as T from '/node_modules/.vite/deps/three.js';
    import { loadDafTruck, createDafTruck } from '/src/world/DafTruck.ts';
    import { loadMiniCountryman, createMiniCountryman } from '/src/world/MiniCountryman.ts';
    import { createServiceVehicleMesh } from '/src/world/ServiceVehicles.ts';
    import { CarManager, createContactShadow } from '/src/world/CarManager.ts';
    import { CityRoom, createEmptyGrid, BuildingType } from '/@fs${root}/shared/src/index.ts';
    await Promise.all([loadDafTruck(), loadMiniCountryman()]);
    const scene = new T.Scene(); scene.background = new T.Color('#bfcbd3');
    scene.add(new T.HemisphereLight(0xffffff, 0x667080, 3));
    const sun = new T.DirectionalLight(0xffffff, 3); sun.position.set(2, 4, 3); scene.add(sun);
    const truck = createDafTruck(createContactShadow), mini = createMiniCountryman(0x2f6477, createContactShadow);
    const garbage = createServiceVehicleMesh('garbage').group;
    truck.position.set(0, .03, 0); mini.position.set(.35, .03, .43); garbage.position.set(.23, .03, -.46);
    garbage.scale.setScalar(1); scene.add(truck, mini, garbage);
    const floor = new T.Mesh(new T.PlaneGeometry(8, 8), new T.MeshStandardMaterial({color:'#58636a'}));
    floor.rotation.x = -Math.PI / 2; floor.position.y = .028; scene.add(floor);
    const camera = new T.PerspectiveCamera(36, 1.5, .001, 20); camera.position.set(1.9, 1.1, 2); camera.lookAt(0, .12, 0);
    const renderer = new T.WebGLRenderer({antialias:true}); renderer.setSize(1200, 800);
    document.body.replaceChildren(renderer.domElement); renderer.render(scene, camera);
    const dimensions = model => {
      model.updateWorldMatrix(true, true);
      const bounds = new T.Box3(); model.traverse(node => { if (node.isMesh && node.name !== 'contact-shadow') bounds.expandByObject(node, false); });
      return {size: bounds.getSize(new T.Vector3()).toArray(), minY: bounds.min.y};
    };
    const state = new CityRoom('daf-scale', 'Scale QA', 'qa', 'QA').state;
    state.grid = createEmptyGrid(); state.buildings = [];
    for (let x = 4; x < 60; x++) state.buildings.push({id:'r'+x, type:BuildingType.ROAD_STREET, position:{x,z:10}, placedBy:'qa', placedAt:0});
    const manager = new CarManager(new T.Scene()); manager.setMaxCars(1);
    manager.createAmbientMesh = () => createDafTruck(createContactShadow);
    manager.update(1/60, state);
    const car = manager.cars[0], initialScale = car.mesh.scale.x;
    for (let i = 0; i < 120; i++) manager.update(1/60, state);
    window.qa = {truck:dimensions(truck), mini:dimensions(mini), garbage:dimensions(garbage), initialScale, trafficScale:car.mesh.scale.x};
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa);
  const result = await page.evaluate(() => window.qa);
  const [length, height, width] = result.truck.size;
  assert.ok(length > result.mini.size[0] * 3.7 && length < result.mini.size[0] * 4, 'tractor and trailer are almost four car lengths');
  assert.ok(height > result.mini.size[1] * 2.2 && height > result.garbage.size[1], 'freight cab has full truck height');
  assert.ok(width > result.mini.size[2] * 1.4 && width < .3, 'truck has freight width while fitting a traffic lane');
  assert.ok(Math.abs(result.truck.minY - .03) < .002, 'tyres stay on the road');
  assert.equal(result.initialScale, 1.3); assert.equal(result.trafficScale, 1.3, 'traffic updates retain the larger model');
  assert.deepEqual(errors, []);
  await page.screenshot({ path: process.env.QA_OUTPUT || '/tmp/cityzen-daf-scale.png' });
  console.log(JSON.stringify({ ...result, errors }, null, 2));
} finally { await browser.close(); }
