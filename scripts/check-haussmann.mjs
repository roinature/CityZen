import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

// High-density residential lots become Haussmann blocks once the module kit loads:
// full facades on street sides, door on the main facade, grown from the ground.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text()); });
  await page.route('**/src/main.ts*', route => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import * as THREE from '/node_modules/.vite/deps/three.js';
      import { CityBuildings } from '/src/world/CityBuildings.ts';
      import { CITY_STYLES } from '/src/world/CityStyle.ts';
      import { loadHaussmannKit } from '/src/world/Haussmann.ts';
      import { indexRoads } from '/src/world/RoadSurface.ts';
      window.qa = { THREE, CityBuildings, CITY_STYLES, loadHaussmannKit, indexRoads };
    `,
  }));
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173/');
  await page.waitForFunction(() => window.qa);
  const result = await page.evaluate(async () => {
    const { THREE, CityBuildings, CITY_STYLES, loadHaussmannKit, indexRoads } = window.qa;
    await loadHaussmannKit();
    const lots = [];
    let n = 0;
    const add = (type, x, z, extra = {}) => lots.push({ id: 'b' + n++, type, placedAt: n, position: { x, z }, ...extra });
    // A 6 × 4 block of dense homes ringed by streets, levels 1–3.
    for (let x = 0; x < 8; x++) for (let z = 0; z < 6; z++) {
      const edge = x === 0 || x === 7 || z === 0 || z === 5;
      if (edge) add('road_street', x, z);
      else add('zone_residential', x, z, { density: 'high', developmentLevel: 1 + ((x + z) % 3) });
    }
    const city = new CityBuildings();
    city.rebuild(lots, indexRoads(lots), { style: CITY_STYLES.classic, skyline: 1 });
    await new Promise(resolve => {
      const wait = () => city.group.children.some(c => c.name.startsWith('haussmann-')) ? resolve() : setTimeout(wait, 50);
      wait();
    });
    city.update(1);
    const meshes = city.group.children.filter(c => c.name.startsWith('haussmann-'));
    let triangles = 0;
    for (const m of meshes) {
      const g = m.geometry;
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3 * m.count;
    }
    const doors = meshes.filter(m => m.name.startsWith('haussmann-G1_Ground_Door-FR_Stone'))[0]?.count ?? 0;
    const units = city.getFootprints();
    const heights = units.map(u => +u.top.toFixed(2));

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(1200, 800);
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xbfd3e0);
    // A sky-over-street environment for the glass to mirror.
    const sky = new THREE.Scene();
    const dome = new THREE.SphereGeometry(10, 32, 16);
    const tones = [];
    for (let i = 0; i < dome.attributes.position.count; i++) {
      const c = new THREE.Color(dome.attributes.position.getY(i) > 0 ? 0xcfe2f2 : 0x4a4f55);
      tones.push(c.r, c.g, c.b);
    }
    dome.setAttribute('color', new THREE.Float32BufferAttribute(tones, 3));
    sky.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(sky, 0.04).texture;
    scene.environmentIntensity = 0.5;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5a5f66 }));
    ground.receiveShadow = true;
    scene.add(ground, city.group, new THREE.HemisphereLight(0xfff5e2, 0x657366, 1.2));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
    sun.position.set(12, 14, 9);
    sun.target.position.set(4, 0, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
    scene.add(sun, sun.target);
    const camera = new THREE.PerspectiveCamera(40, 1.5, 0.05, 200);
    const captures = {};
    const shot = (name, from, to) => {
      camera.position.set(...from);
      camera.lookAt(...to);
      renderer.render(scene, camera);
      captures[name] = renderer.domElement.toDataURL('image/png');
    };
    shot('overview', [13, 9, 13], [4, 0.5, 3]);
    shot('street', [3.2, 0.25, 7.4], [3.6, 1.2, 4.8]);
    shot('corner', [8.6, 0.9, 7.8], [6, 1.2, 4.6]);
    city.setNight(1);
    scene.background = new THREE.Color(0x0b1424);
    sun.intensity = 0.15;
    scene.environmentIntensity = 0.08;
    scene.children.find(c => c.isHemisphereLight).intensity = 0.15;
    shot('night', [3.2, 0.25, 7.4], [3.6, 1.2, 4.8]);
    renderer.dispose();
    return { meshes: meshes.length, triangles, doors, units: units.length, heights, captures };
  });
  assert.ok(result.meshes > 10, 'kit modules are drawn');
  assert.ok(result.doors >= 1, 'every block has a front door');
  assert.ok(result.heights.every(top => top > 1.8 && top < 5), JSON.stringify(result.heights));
  assert.deepEqual(errors.filter(e => !/GPU stall|THREE.WebGLRenderer: Context Lost/.test(e)), []);
  if (process.env.QA_OUTPUT) {
    await mkdir(process.env.QA_OUTPUT, { recursive: true });
    for (const [name, png] of Object.entries(result.captures)) {
      await writeFile(`${process.env.QA_OUTPUT}/haussmann-${name}.png`, Buffer.from(png.split(',')[1], 'base64'));
    }
  }
  console.log(JSON.stringify({ meshes: result.meshes, triangles: result.triangles, doors: result.doors, units: result.units, heights: result.heights }));
  console.log('Haussmann blocks: kit modules, doors and heights passed.');
} finally {
  await browser.close();
}
