import { readFile } from 'node:fs/promises';
// Run against the local Vite server. Uses an isolated scene and never opens a save.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
});
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { TRIPO_VEHICLES, TRIPO_ROAD_VEHICLES, loadTripoVehicle, createTripoVehicle } from '/src/world/TripoVehicles.ts';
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
    renderer.setSize(1400, 800); renderer.setPixelRatio(1); document.body.replaceChildren(renderer.domElement);
    document.body.style.margin = '0';
    const camera = new THREE.PerspectiveCamera(35, 1, .01, 100);
    camera.position.set(1.6, 1, 1.8); camera.lookAt(0, .25, 0);
    window.qa = { scene, TRIPO_VEHICLES, TRIPO_ROAD_VEHICLES, loadTripoVehicle, createTripoVehicle,
      loadTripoBike, createTripoBike, createContactShadow, disposeCarMesh, createGalleryCatalog,
      CarManager, CarTraveller, AirTraffic, advanceVehicleWheels, THREE, UNITS_PER_METRE };
    await Promise.all(TRIPO_VEHICLES.filter(spec => ['adventure-motorcycle', 'ducati-motorcycle', 'race-car', 'haunted-carriage'].includes(spec.id)).map(spec => loadTripoVehicle(spec.id)));
    await Promise.all(['adventure-motorcycle', 'ducati-motorcycle'].map(loadTripoBike));
    renderer.setScissorTest(true);
    for (let i = 0; i < TRIPO_VEHICLES.length; i++) {
      const spec = TRIPO_VEHICLES[i];
      const mesh = createTripoVehicle(spec.id); if (!mesh) continue; mesh.scale.setScalar(1); scene.add(mesh);
      const x = (i % 4) * 350, y = i < 4 ? 400 : 0;
      renderer.setViewport(x, y, 350, 400); renderer.setScissor(x, y, 350, 400);
      renderer.render(scene, camera); scene.remove(mesh);
      const label = document.createElement('div'); label.textContent = spec.name;
      Object.assign(label.style, { position: 'absolute', left: (x + 18) + 'px', top: (i < 4 ? 365 : 765) + 'px', font: '16px system-ui', color: '#182838' });
      document.body.appendChild(label);
    }
    window.qa.ready = true;
  ` }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173');
  await page.waitForFunction(() => window.qa?.ready, { timeout: 180000 });
  await page.screenshot({ path: '/tmp/cityzen-tripo-meshopt-preview.png' });
} finally { await browser.close(); }
