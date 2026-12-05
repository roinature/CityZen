// Requires Vite on port 5173; set PLAYWRIGHT_MODULE if Playwright is not local.
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = process.env.QA_OUTPUT || '/tmp/cityzen-cargo-qa';
await fs.mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const errors = [];
async function prepare(page) {
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/');
  await page.evaluate(async () => {
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const { BoatManager } = await import('/src/world/BoatManager.ts');
    const { CityRoom, createEmptyGrid, BuildingType } = await import('/@fs/Users/roibenhaim/Documents/GitHub/CityZen/shared/src/index.ts');
    const room = new CityRoom('cargo-qa', 'Cargo QA', 'qa', 'QA');
    room.state.grid = createEmptyGrid(); room.state.buildings = []; room.state.resources.money = 500000;
    for (let x = 0; x < 22; x++) for (let z = 0; z < 64; z++) room.state.grid[x][z].terrain = 'water';
    if (!room.placeBuilding('qa', { x: 20, z: 14 }, BuildingType.WATERFRONT_PORT).success) throw Error('Port placement failed');
    const scene = new THREE.Scene();
    const manager = new BoatManager(scene);
    manager.syncNetwork(room.state);
    for (const berth of manager.network.berths) berth.allowedKinds = ['cargo'];
    if (!manager.dispatchVesselToBuilding(room.state.buildings[0].id, room.state)) throw Error('Cargo dispatch failed');
    window.cargoQA = { THREE, scene, manager, room };
  });
}
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  await prepare(page);
  await page.waitForFunction(() => window.cargoQA.scene.children.some(c => c.name === 'cargo-ship-09-variant-b'));
  const results = await page.evaluate(async () => {
    const { THREE, scene, manager, room } = window.cargoQA;
    const ship = scene.children.find(c => c.name === 'cargo-ship-09-variant-b');
    const phases = new Set();
    for (let i = 0; i < 1800; i++) { manager.update(.05, room.state); for (const b of manager.getBoats()) if (b.kind === 'cargo') phases.add(b.phase); }
    if (!phases.has('docked') || !(phases.has('departing') || phases.has('undocking'))) throw Error('Cargo lifecycle incomplete: ' + [...phases]);
    const { createBoatMesh } = await import('/src/world/BoatManager.ts');
    const { group, wake } = createBoatMesh('cargo'); group.remove(wake);
    const bounds = new THREE.Box3().setFromObject(group); const size = bounds.getSize(new THREE.Vector3());
    if (Math.abs(size.x - 1.32) > .02 || bounds.min.y >= 0 || bounds.max.y <= 0) throw Error('Incorrect scale/waterline ' + JSON.stringify({ size: size.toArray(), min: bounds.min.toArray(), max: bounds.max.toArray() }));
    const stage = new THREE.Scene(); stage.background = new THREE.Color('#b9d6df');
    stage.add(new THREE.HemisphereLight(0xffffff, 0x43535f, 2.7));
    const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(2, 4, 3); stage.add(sun); stage.add(group);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x247b9c, roughness: .5 })); sea.rotation.x = -Math.PI / 2; sea.position.y = -.003; stage.add(sea);
    const camera = new THREE.PerspectiveCamera(35, 1100/760, .01, 100); camera.position.set(1.4, .85, 1.4); camera.lookAt(0, .09, 0);
    const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setSize(1100, 760); renderer.render(stage, camera);
    document.body.replaceChildren(renderer.domElement); document.body.style.margin = '0';
    const triangles = renderer.info.render.triangles;
    manager.clear(); if (manager.getBoats().length || scene.children.length) throw Error('Cleanup failed');
    return { name: ship.name, size: size.toArray(), boundsY: [bounds.min.y, bounds.max.y], phases: [...phases], triangles, cleared: true };
  });
  await page.screenshot({ path: `${output}/cargo-ship.png` });
  const failed = await browser.newPage(); await failed.route('**/models/cargo-ship/cargo-ship.glb', r => r.abort()); await prepare(failed);
  await failed.waitForFunction(() => window.cargoQA.manager.cargoStatus === 'failed');
  results.loadFailureFallback = await failed.evaluate(() => window.cargoQA.scene.children.length > 0 && window.cargoQA.manager.getBoats().length > 0);
  const cleared = await browser.newPage(); await cleared.route('**/models/cargo-ship/cargo-ship.glb', async r => { await new Promise(resolve => setTimeout(resolve, 300)); await r.continue(); }); await prepare(cleared);
  await cleared.evaluate(() => window.cargoQA.manager.clear()); await cleared.waitForFunction(() => window.cargoQA.manager.cargoStatus === 'ready');
  results.clearDuringLoad = await cleared.evaluate(() => window.cargoQA.scene.children.length === 0 && window.cargoQA.manager.getBoats().length === 0);
  if (!results.loadFailureFallback || !results.clearDuringLoad || errors.length) throw Error(JSON.stringify({ results, errors }));
  await fs.writeFile(`${output}/results.json`, JSON.stringify({ ...results, errors }, null, 2) + '\n'); console.log(JSON.stringify(results, null, 2));
} finally { await browser.close(); }
