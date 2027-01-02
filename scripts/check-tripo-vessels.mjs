// Renders the imported ships afloat, the three turbines with their blades turned, and the port and harbor cranes, in an isolated page: no player saves or running game are touched.
// node scripts/check-tripo-vessels.mjs   Needs a Vite development server started since the last edit to client/src (or QA_URL). Writes /tmp/cityzen-vessels-*.png.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { MOUNT_EXTRAS } from './lib/extrasInPage.mjs';

const packs = readdirSync('dlc', { withFileTypes: true }).filter(entry => entry.isDirectory()).flatMap(({ name: id }) => {
  const { cultures: [culture] = [] } = JSON.parse(readFileSync(`dlc/${id}/pack.json`, 'utf8'));
  return (culture?.boats ?? []).filter(boat => boat.draft !== undefined).map(boat => ({ ...boat, url: `/qa-dlc/${id}/${boat.file}` }));
});
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Failed to load/.test(message.text())) errors.push(message.text()); });
  await page.route('**/qa-dlc/**', route => route.fulfill({ contentType: 'model/gltf-binary', body: readFileSync('dlc/' + new URL(route.request().url()).pathname.slice('/qa-dlc/'.length)) }));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { CITY_STYLES } from '/src/world/CityStyle.ts';
    import { createServiceModel, modelObstacles } from '/src/world/ServiceModels.ts';
    import { loadBuildingModel } from '/src/world/ImportedBuildings.ts';
    ${MOUNT_EXTRAS}
    import { TRIPO_VESSELS, loadTripoVessel, createTripoVessel } from '/src/world/TripoVessels.ts';
    import * as packs from '/src/world/DLCBoatModels.ts';
    import { createCargoShip, loadCargoShip } from '/src/world/CargoShip.ts';
    window.qa = { THREE, CITY_STYLES, createServiceModel, modelObstacles, loadBuildingModel, TRIPO_VESSELS, loadTripoVessel, createTripoVessel, packs, createCargoShip, loadCargoShip };
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173/');
  await page.waitForFunction(() => window.qa, null, { timeout: 20000 });
  const result = await page.evaluate(async packBoats => {
    const q = window.qa, { THREE } = q;
    await Promise.all([...q.TRIPO_VESSELS.map(v => q.loadTripoVessel(v.id)), q.loadCargoShip(), ...['energy_wind_turbine', 'waterfront_port', 'trans_harbor'].map(q.loadBuildingModel)]);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.replaceChildren(renderer.domElement); renderer.domElement.style.cssText = 'position:fixed;inset:0';
    const stage = ground => {
      const scene = new THREE.Scene(); scene.background = new THREE.Color(0xbfd3e0);
      const sun = new THREE.DirectionalLight(0xfff0d8, 3); sun.position.set(9, 16, 12); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = .02;
      Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12 });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: ground, roughness: .6 }));
      floor.receiveShadow = true;
      scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 2), sun, floor);
      return scene;
    };
    const sea = stage(0x3f7f9c), land = stage(0x8f9a7c), docks = stage(0x3f7f9c);
    q.TRIPO_VESSELS.forEach((vessel, i) => { const boat = q.createTripoVessel(vessel.id); boat.position.set(i % 4 * 3.6 - 5.4, 0, Math.floor(i / 4) * 1.7 - 3.4); sea.add(boat); });
    const packSea = stage(0x3f7f9c);
    for (const [i, { id, url, length, draft }] of packBoats.entries()) {
      q.packs.registerDLCBoatModel(id, url, { roles: ['yacht'], length, draft });
      await q.packs.loadDLCBoatModel(q.packs.getActiveDLCBoatSpecs().at(-1));
      const boat = q.packs.createDLCBoatMesh('yacht', 1); q.packs.unregisterDLCBoatModel(id);
      boat.position.set(i % 5 * 2.2 - 4.4, 0, Math.floor(i / 5) * 1.8 - 2); packSea.add(boat);
    }
    const place = (type, x, z, more = {}) => q.createServiceModel({ id: type + x, type, placedBy: 'qa', placedAt: 0, position: { x, z }, ...more }, q.CITY_STYLES.classic);
    const rotors = [];
    for (let level = 0; level < 4; level++) for (const turn of [0, 1]) {
      const model = place('energy_wind_turbine', level * 3 - 5 + turn * 1.3, turn * -1.4, { upgradeLevel: level }), rotor = model.getObjectByName('rotor');
      rotor.rotation.z -= turn * 1.1; rotors.push(rotor.type); land.add(model);
    }
    const port = place('waterfront_port', -6, 0), harbor = place('trans_harbor', 2, 0);
    docks.add(port, harbor);
    for (const [model, suffix, ship] of [[port, 'quay', q.createCargoShip(5.6)], [port, 'quay-2', q.createCargoShip(5.6)], [harbor, 'quay', q.createTripoVessel('supply-ship')]]) {
      model.updateMatrixWorld(true);
      const berth = model.getObjectByName('berth-' + suffix).getWorldPosition(new THREE.Vector3());
      ship.position.copy(berth); if (model === port) ship.rotation.y = -Math.PI / 2; docks.add(ship);
    }
    const scenes = { sea, packSea, land, docks };
    q.shoot = (name, eye, at, fov) => {
      const camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, .05, 300); camera.position.set(...eye); camera.lookAt(...at);
      renderer.render(scenes[name], camera); return renderer.info.render.triangles;
    };
    return { rotors, port: q.modelObstacles(port).length, turbine: q.modelObstacles(place('energy_wind_turbine', 0, 0)) };
  }, packs);
  const shots = [['sea', [0, 8, 11], [0, 0, 0], 40], ['packSea', [0, 6, 8], [0, 0, .2], 42], ['land', [0, 2.6, 11], [0, 1.7, 0], 42], ['land', [5, 2.6, 5], [3.6, 1.9, -.5], 45, 'slim'], ['land', [-3, 2.6, 3], [-3.8, 2, -1.4], 40, 'striped'], ['docks', [1, 7, -15], [-1, 0, -1], 42], ['docks', [4.5, 2.2, -5.5], [3.5, .8, 0], 45, 'harbor'], ['docks', [1.2, 2.2, -6.5], [-3.5, .9, -3], 48, 'port']];
  for (const [scene, eye, at, fov, name = scene] of shots) {
    console.log(name, await page.evaluate(a => window.qa.shoot(...a), [scene, eye, at, fov]), 'triangles');
    await page.screenshot({ path: `/tmp/cityzen-vessels-${name}.png` });
  }
  assert.deepEqual(errors, []);
  assert.ok(result.rotors.every(type => type === 'Mesh'), 'every turbine is an imported one with blades that turn');
  assert.ok(result.turbine.some(box => !box.walkable && box.top > 1.5 && box.x1 - box.x0 < .4), 'only the tower of a turbine stands in the way');
} finally {
  await browser.close();
}
