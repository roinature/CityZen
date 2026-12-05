// Exercise the real imported assets and procedural service fleets in an isolated browser.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const output = process.env.QA_OUTPUT || '/tmp/cityzen-vehicle-wheels';
await fs.mkdir(output, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1800, height: 1200 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { advanceVehicleWheels } from '/src/world/VehicleWheels.ts';
    import { createServiceVehicleMesh } from '/src/world/ServiceVehicles.ts';
    const entries = [
      ['PickupTruck','loadPickupTruck','createPickupTruck'], ['Cheetah','loadCheetah','createCheetah'],
      ['MiniCountryman','loadMiniCountryman','createMiniCountryman'], ['Civic','loadCivic','createCivic'],
      ['Fiesta','loadFiesta','createFiesta'], ['KansaiSpirit','loadKansaiSpirit','createKansaiSpirit'],
      ['KawasakiNinja','loadKawasakiNinja','createKawasakiNinja']
    ];
    const models = [];
    for (const [name, load, create] of entries) {
      const module = await import('/src/world/' + name + '.ts'); await module[load]();
      const shadow = () => new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
      const factory = () => name === 'KawasakiNinja' ? module[create](shadow) : module[create](0x4285b4, shadow);
      models.push({ name, group: factory(), sibling: factory(), expected: name === 'KawasakiNinja' ? 2 : 4 });
    }
    for (const kind of ['police', 'fire', 'ambulance', 'garbage', 'bus'])
      models.push({ name: kind, group: createServiceVehicleMesh(kind).group, expected: kind === 'garbage' ? 6 : 4 });
    window.qa = { THREE, models, advanceVehicleWheels };
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa && window.qa.models.find(m => m.name === 'police').group.name === 'police-car' && window.qa.models.find(m => m.name === 'fire').group.name === 'fire-truck');
  const results = await page.evaluate(() => {
    const q = window.qa, T = q.THREE;
    const rigs = root => { const wheels = []; root.updateMatrixWorld(true); root.traverse(node => {
      for (const wheel of node.userData.vehicleWheels || []) wheels.push({ ...wheel, scale: node.getWorldScale(new T.Vector3()).x });
    }); return wheels; };
    const results = [];
    for (const { name, group, sibling, expected } of q.models) {
      const wheels = rigs(group), other = sibling && rigs(sibling);
      if (wheels.length !== expected) throw new Error(name + ': incorrect axle count ' + wheels.length);
      const surfaces = wheels.map(w => w.spinner.children.length);
      if (surfaces.some(n => n === 0)) throw new Error(name + ': empty wheel geometry ' + surfaces.join(','));
      if (other) for (let i = 0; i < wheels.length; i++) {
        if (wheels[i].spinner.children[0].geometry !== other[i].spinner.children[0].geometry) throw new Error(name + ': geometry is not shared');
      }
      q.advanceVehicleWheels(group, .03, .25);
      for (const w of wheels) {
        const expectedAngle = (-.03 / (w.radius * w.scale)) % (2 * Math.PI);
        if (Math.abs(w.spinner.rotation.z - expectedAngle) > 1e-8) throw new Error(name + ': incorrect rolling radius');
        if (w.steering.rotation.y !== (w.front ? .25 : 0)) throw new Error(name + ': rear/front steering mismatch');
      }
      if (other?.some(w => w.spinner.rotation.z !== 0)) throw new Error(name + ': instances share animation state');
      const angles = wheels.map(w => w.spinner.rotation.z);
      q.advanceVehicleWheels(group, 0, .25);
      if (wheels.some((w, i) => w.spinner.rotation.z !== angles[i])) throw new Error(name + ': stopped wheels spin');
      q.advanceVehicleWheels(group, -.03, 0);
      if (wheels.some(w => Math.abs(w.spinner.rotation.z) > 1e-8)) throw new Error(name + ': reverse did not unwind rotation');
      q.advanceVehicleWheels(group, .025, .2);
      results.push({ name, wheels: wheels.length, surfaces, independent: true, rollingRadius: true, stopped: true, reverse: true, steering: true });
    }
    // Render a close view of every actual model at a nonzero rolling/steering angle.
    document.body.innerHTML = ''; document.body.style.cssText = 'margin:0;background:#dce3ec;display:grid;grid-template-columns:repeat(4,450px);font:18px sans-serif';
    for (const entry of q.models) {
      const scene = new T.Scene(); scene.background = new T.Color(0xdce3ec); scene.add(entry.group, new T.HemisphereLight(0xffffff, 0x778899, 3));
      const light = new T.DirectionalLight(0xffffff, 3); light.position.set(2, 4, 3); scene.add(light);
      const camera = new T.PerspectiveCamera(35, 450 / 350, .001, 20); camera.position.set(.68, .25, .52); camera.lookAt(0, .08, 0);
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(450, 350); renderer.render(scene, camera);
      const cell = document.createElement('section'); cell.innerHTML = '<div style="padding:8px">' + entry.name + ' — rolling + steering</div>'; cell.append(renderer.domElement); document.body.append(cell);
    }
    return results;
  });
  assert.equal(results.length, 12); assert.deepEqual(errors, []);
  await page.screenshot({ path: `${output}/fleet.png`, fullPage: true });
  await fs.writeFile(`${output}/results.json`, JSON.stringify({ results, errors }, null, 2));
  console.log(JSON.stringify({ results, errors }, null, 2));
} finally { await browser.close(); }
