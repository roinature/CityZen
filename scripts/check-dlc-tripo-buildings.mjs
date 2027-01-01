// Builds a quarter of each pack from its own models in an isolated page: no player saves or running game are touched.
// node scripts/check-dlc-tripo-buildings.mjs [pack ...]   Needs a Vite development server started since the last edit to client/src (or QA_URL). Writes /tmp/cityzen-<pack>-*.png.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const PACKS = process.argv.length > 2 ? process.argv.slice(2) : ['medieval-europe', 'ming-china', 'edo-japan', 'islamic-golden-age', 'ancient-india', 'maya-aztec-inca', 'ancient-greece', 'age-of-pyramids', 'abyssal-reef', 'wild-west'];
/** The pack's buildings that the Tripo importer made. */
async function imported(pack) {
  const dir = new URL(`../dlc/${pack}/`, import.meta.url), found = [];
  for (const b of JSON.parse(await readFile(new URL('pack.json', dir), 'utf8')).cultures[0].buildings) {
    const bytes = await readFile(new URL(b.file, dir));
    if (JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()).asset.generator === 'CityZen import-tripo-cars') found.push(b);
  }
  return found;
}
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=metal'] });
async function check(pack) {
  const buildings = await imported(pack), civic = buildings.filter(b => b.kind === 'building');
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/unavailable|Failed to load/.test(message.text())) errors.push(message.text()); });
  await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
    import * as THREE from '/node_modules/.vite/deps/three.js';
    import { CityBuildings } from '/src/world/CityBuildings.ts';
    import { CITY_STYLES } from '/src/world/CityStyle.ts';
    import { indexRoads } from '/src/world/RoadSurface.ts';
    import { registerDLCResidentialModel, setActiveCultureResidentialFilter } from '/src/world/ResidentialModels.ts';
    import { registerDLCBuildingModel, setActiveCultureBuildingFilter, loadDLCBuildingModel, createDLCBuildingModel } from '/src/world/DLCBuildingModels.ts';
    window.qa = { THREE, CityBuildings, CITY_STYLES, indexRoads, registerDLCResidentialModel, setActiveCultureResidentialFilter,
      registerDLCBuildingModel, setActiveCultureBuildingFilter, loadDLCBuildingModel, createDLCBuildingModel };
  ` }));
  try {
    await page.goto(process.env.QA_URL || 'http://localhost:5173/');
    await page.waitForFunction(() => window.qa);
    const result = await page.evaluate(async ({ era, civicTypes }) => {
      const q = window.qa, { THREE } = q, base = `/__dev_dlc/${era}/`;
      const { BUILDING_DEFS } = await import('/@id/@cityzen/shared');
      const pack = (await (await fetch(base + 'pack.json')).json()).cultures[0];
      for (const b of pack.buildings) {
        if (b.kind === 'building') q.registerDLCBuildingModel(b.id, b.buildingType, base + b.file, era);
        else q.registerDLCResidentialModel(b.id, base + b.file, b.footprint, era, b.zoneType ?? 'residential', b.densities);
      }
      q.setActiveCultureResidentialFilter(era, Boolean(pack.exclusiveResidentialModels));
      q.setActiveCultureBuildingFilter(era);

      // Blocks of six by four between streets: homes, then a row of shops and one of workshops.
      const lots = [];
      const add = (type, x, z, more = {}) => lots.push({ id: `b${x},${z}`, type, placedBy: 'qa', placedAt: 0, position: { x, z }, ...more });
      for (let x = 0; x <= 70; x++) for (let z = 0; z <= 25; z++) {
        if (x % 7 === 0 || z % 5 === 0) add('road_street', x, z);
        else add(z > 20 ? 'zone_industrial' : z > 15 ? 'zone_commercial' : 'zone_residential', x, z, { density: z > 10 && x > 17 ? 'high' : 'medium', developmentLevel: 2 });
      }
      const city = new q.CityBuildings();
      city.rebuild(lots, q.indexRoads(lots), { style: q.CITY_STYLES.classic, skyline: 1, cultureId: era });
      await city.whenModelsLoaded();
      city.update(1);
      const units = [...city.drawn.values()].map(d => d.unit).filter(u => u.importedResidential);
      const drawn = {};
      for (const u of units) {
        const seen = drawn[u.importedResidential] ??= { count: 0, low: Infinity, high: 0 };
        seen.count++; seen.low = Math.min(seen.low, u.h); seen.high = Math.max(seen.high, u.h);
      }

      const civic = {}, scene = new THREE.Scene();
      for (const [i, type] of civicTypes.entries()) {
        const { w, d } = BUILDING_DEFS[type].size;
        const ready = await q.loadDLCBuildingModel(type, era), model = ready && q.createDLCBuildingModel(type, w, d, era);
        if (!model) { civic[type] = null; continue; }
        const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
        civic[type] = { name: model.name, size: size.toArray(), lot: [w, d] };
        model.position.set(75 + i * 5, 0, 8);
        scene.add(model);
      }

      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(innerWidth, innerHeight);
      renderer.shadowMap.enabled = true;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      document.body.replaceChildren(renderer.domElement);
      renderer.domElement.style.cssText = 'position:fixed;inset:0';
      scene.background = new THREE.Color(0xbfd3e0);
      scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x8a8472, 2.2), city.group);
      const sun = new THREE.DirectionalLight(0xfff0d8, 3);
      sun.position.set(40, 45, 50); sun.target.position.set(20, 0, 12); sun.castShadow = true;
      sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = .03;
      Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, far: 150 });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: 0x8f8a7c }));
      ground.rotation.x = -Math.PI / 2; ground.position.set(25, -.01, 12); ground.receiveShadow = true;
      scene.add(sun, sun.target, ground);
      q.shoot = (eye, at, fov = 40) => {
        const camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, .05, 300);
        camera.position.set(...eye); camera.lookAt(...at);
        renderer.render(scene, camera);
        return renderer.info.render.triangles;
      };
      return { drawn, civic };
    }, { era: pack, civicTypes: civic.map(b => b.buildingType) });
    const shots = { town: [[18, 24, 44], [18, 0, 11]], street: [[7.5, .7, 5.5], [14, .75, 4.2], 60], work: [[13, 5, 32], [17, .5, 20]], door: [[12.2, .35, 5.2], [13, .8, 3], 65], civic: [[81, 5, 20], [81, 1, 8]] };
    for (const [name, shot] of Object.entries(shots)) {
      await page.evaluate(shot => window.qa.shoot(...shot), shot);
      await page.screenshot({ path: `/tmp/cityzen-${pack}-${name}.png` });
    }
    console.log(pack, JSON.stringify(Object.fromEntries(Object.entries(result.drawn).map(([id, { count, high }]) => [id, `${count} @ ${high.toFixed(2)}`]))), JSON.stringify(result.civic));
    assert.deepEqual(errors, []);
    for (const { id } of buildings.filter(b => b.kind !== 'building')) {
      assert.ok(result.drawn[id]?.count, `${id} is built somewhere in the quarter`);
      assert.ok(result.drawn[id].high < 2.4, `${id} does not tower over the rest`);
    }
    for (const { id, buildingType } of civic) {
      const built = result.civic[buildingType];
      assert.equal(built?.name, `dlc-building-${id}`);
      assert.ok(built.size[0] <= built.lot[0] && built.size[2] <= built.lot[1], `${id} keeps to its lot`);
    }
  } finally {
    await page.close();
  }
}
try {
  // Three pages at a time: each holds a whole quarter and its textures.
  const waiting = [...PACKS], failed = [];
  await Promise.all([0, 1, 2].map(async () => { for (let pack; (pack = waiting.shift());) await check(pack).catch(reason => failed.push({ reason: new Error(pack, { cause: reason }) })); }));
  for (const { reason } of failed) console.error(reason);
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
