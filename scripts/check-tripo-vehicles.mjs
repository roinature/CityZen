// Run against the local Vite server. Uses an isolated scene and never opens a save.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { MOUNT_EXTRAS } from './lib/extrasInPage.mjs';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 2240 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { createServiceVehicleMesh, setBusLineSign } from '/src/world/ServiceVehicles.ts';
    ${MOUNT_EXTRAS}
    import { isInBaseGame } from '/src/world/ExtraModels.ts';
    import { TRIPO_VEHICLES, TRIPO_ROAD_VEHICLES, TRIPO_BUSES, loadTripoVehicle, createTripoVehicle } from '/src/world/TripoVehicles.ts';
    import { loadTripoBike, createTripoBike } from '/src/world/KawasakiNinja.ts';
    import { CarManager, createContactShadow, disposeCarMesh } from '/src/world/CarManager.ts';
    import { createGalleryCatalog } from '/src/ui/ModelGalleryCatalog.ts';
    import { CarTraveller } from '/src/world/explore/CarTraveller.ts';
    import { AirTraffic } from '/src/world/AirTraffic.ts';
    import { advanceVehicleWheels } from '/src/world/VehicleWheels.ts';
    import { UNITS_PER_METRE } from '/src/world/CarScale.ts';
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#d8e0e7');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x647080, 3));
    const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(3, 6, 4); scene.add(sun);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(1400, 2240); renderer.setPixelRatio(1); document.body.replaceChildren(renderer.domElement);
    document.body.style.margin = '0';
    const camera = new THREE.PerspectiveCamera(35, 1, .01, 100);
    camera.position.set(1.6, 1, 1.8); camera.lookAt(0, .25, 0);
    window.qa = { scene, isInBaseGame, TRIPO_VEHICLES, TRIPO_ROAD_VEHICLES, loadTripoVehicle, createTripoVehicle,
      loadTripoBike, createTripoBike, createContactShadow, disposeCarMesh, createGalleryCatalog,
      createServiceVehicleMesh, setBusLineSign, TRIPO_BUSES, CarManager, CarTraveller, AirTraffic, advanceVehicleWheels, THREE, UNITS_PER_METRE };
    await Promise.all(TRIPO_VEHICLES.map(spec => loadTripoVehicle(spec.id)));
    await Promise.all(TRIPO_VEHICLES.filter(spec => 'bike' in spec).map(spec => loadTripoBike(spec.id)));
    renderer.setScissorTest(true);
    for (let i = 0; i < TRIPO_VEHICLES.length; i++) {
      const spec = TRIPO_VEHICLES[i];
      const mesh = createTripoVehicle(spec.id); mesh.scale.setScalar(1); scene.add(mesh);
      const x = (i % 5) * 280, row = Math.floor(i / 5), y = 2240 - (row + 1) * 280;
      renderer.setViewport(x, y, 280, 280); renderer.setScissor(x, y, 280, 280);
      renderer.render(scene, camera); scene.remove(mesh);
      const label = document.createElement('div'); label.textContent = spec.name;
      Object.assign(label.style, { position: 'absolute', left: (x + 18) + 'px', top: (row * 280 + 250) + 'px', font: '16px system-ui', color: '#182838' });
      document.body.appendChild(label);
    }
    window.qa.ready = true;
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa?.ready, { timeout: 180000 });
  await page.screenshot({ path: process.env.QA_SCREENSHOT || '/tmp/cityzen-tripo-vehicles.png' });
  const result = await page.evaluate(async () => {
    const q = window.qa, { THREE } = q;
    const catalog = q.createGalleryCatalog();
    const stats = q.TRIPO_VEHICLES.map(spec => {
      if (q.isInBaseGame(spec.id) && !catalog.some(entry => entry.file?.endsWith('tripo-vehicles/' + spec.id + '.glb'))) throw new Error('Missing gallery entry ' + spec.id);
      const mesh = q.createTripoVehicle(spec.id);
      const bounds = new THREE.Box3().setFromObject(mesh), size = bounds.getSize(new THREE.Vector3());
      if (Math.abs(size.x - spec.metres * q.UNITS_PER_METRE) > .001 || Math.abs(bounds.min.y) > .001) throw new Error('Scale or grounding ' + spec.id);
      return { id: spec.id, length: size.x, height: size.y };
    });
    const manager = new q.CarManager(new THREE.Scene());
    for (let i = 0; i < q.TRIPO_ROAD_VEHICLES.length; i++) manager.createAmbientMesh(10 + i, 0xffffff);
    const deadline = performance.now() + 30000;
    while ([...manager.tripoStatus.values()].some(status => status === 'loading')) {
      if (performance.now() > deadline) throw new Error('Traffic models did not finish loading');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const roadModels = q.TRIPO_ROAD_VEHICLES.map((spec, i) => {
      const mesh = manager.createAmbientMesh(10 + i, 0xffffff, true);
      if (mesh?.name !== spec.id) throw new Error('Missing traffic model ' + spec.id + ': ' + mesh?.name + ' status ' + JSON.stringify([...manager.tripoStatus]));
      if ('bike' in spec && (mesh.userData.hasRider() || !mesh.userData.bikeRig())) throw new Error('Invalid parked motorcycle');
      // Boarding follows the real player path, including handling and motorcycle pose.
      const driver = new q.CarTraveller();
      const traffic = { takeControl: () => true, hasDriver: () => false, setPlayer: () => {}, parkControlled: () => {} };
      const target = { mesh, id: i + 1, x: 0, z: 0, yaw: 0, v: 0 };
      if (!driver.board({ traffic, groundY: () => .02, surfaceAt: () => 'road' }, target)) throw new Error('Could not board ' + spec.id);
      driver.dispose();
      return mesh.name;
    });
    const buses = [];
    for (let i = 0; i < q.TRIPO_BUSES.length; i++) {
      const random = Math.random;
      Math.random = () => (i + .5) / q.TRIPO_BUSES.length;
      const { group } = q.createServiceVehicleMesh('bus');
      Math.random = random;
      q.setBusLineSign(group, { name: 'Line 7', color: '#ff0000' }); // Before its model is in, as a depot does.
      await group.userData.bodyReady;
      if (group.name !== q.TRIPO_BUSES[i].id) throw new Error('Wrong bus ' + group.name);
      const signs = [];
      group.traverse(o => { if (o.name === 'bus-line-sign' && o.visible && o.material.map) signs.push(o); });
      if (signs.length !== 2) throw new Error(group.name + ' shows ' + signs.length + ' line signs');
      const driver = new q.CarTraveller();
      const traffic = { takeControl: () => true, hasDriver: () => false, setPlayer: () => {}, parkControlled: () => {} };
      if (!driver.board({ traffic, groundY: () => .02, surfaceAt: () => 'road' }, { mesh: group, id: 100 + i, x: 0, z: 0, yaw: 0, v: 0 })) throw new Error('Could not board ' + group.name);
      driver.dispose();
      buses.push(group.name);
    }
    const air = new q.AirTraffic(() => 2);
    air.airports.set('fixture', { model: new THREE.Group() });
    air.airship = q.createTripoVehicle('steampunk-airship'); air.group.add(air.airship);
    // The aircraft scheduler has its own tests; only exercise this addition here.
    air.airports.get('fixture').planes = [];
    air.update(.1);
    const from = air.airship.position.clone(); air.update(.1);
    if (air.airship.position.equals(from) || air.airship.position.y < 6) throw new Error('Airship did not fly above terrain');
    air.airports.clear(); air.sync([]);
    if (air.airship !== null) throw new Error('Airship leaked after removing airports');
    return { stats, roadModels, buses, airship: 'moving, clears terrain, removed with airports' };
  });
  assert.deepEqual(errors, []);
  assert.equal(result.roadModels.length, 25);
  assert.equal(result.buses.length, 9);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
