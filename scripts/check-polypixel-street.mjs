// Isolated browser context and harness: no player saves or running game are touched.
// Needs the dev server (npm run dev). Checks the PolyPixel street kit in the game's own loaders:
// newspaper boxes and sandwich boards outside shops, the brick corner block on medium-density lots,
// and every kit model in the gallery. Writes screenshots and results.json to QA_OUTPUT.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
// Hold the dev server's reload socket open and silent: a file saved elsewhere must not reload the harness mid-check.
await page.routeWebSocket(/.*/, () => {});
const base = process.env.QA_URL || 'http://localhost:5173';
// The page cannot resolve a bare 'three': take the address Vite rewrote it to in one of the game's modules.
const three = /from "([^"]*\/deps\/three\.js[^"]*)"/.exec(await (await page.request.get(`${base}/src/world/StreetFurniture.ts`)).text())?.[1];
assert.ok(three, 'Vite serves three');
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [THREE, { StreetFurniture }, { CityBuildings }, { CITY_STYLES }, roads, { ModelGallery }] = await Promise.all([
    import('${three}'), import('/src/world/StreetFurniture.ts'), import('/src/world/CityBuildings.ts'),
    import('/src/world/CityStyle.ts'), import('/src/world/RoadSurface.ts'), import('/src/ui/ModelGallery.ts')
  ]);
  window.qa = { THREE, StreetFurniture, CityBuildings, CITY_STYLES, ...roads, ModelGallery };
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-polypixel-street-qa';
await fs.mkdir(output, { recursive: true });
try {
  await page.goto(base);
  await page.waitForFunction(() => window.qa);
  // A shopping street (z = 5) with shops on both sides, and 3×3 groups of medium-density lots (z = 20 to 22), each
  // with one road tile at its front as in residentialModels.test.ts, until one of them anchors a brick corner block.
  const street = await page.evaluate(async () => {
    const q = window.qa, THREE = q.THREE;
    const lot = (type, x, z, more = {}) => ({ id: `${type}-${x}-${z}`, type, position: { x, z }, placedBy: 'qa', placedAt: 0, ...more });
    const homes = { density: 'medium', developmentLevel: 3 };
    q.lots = Array.from({ length: 40 }, (_, i) => [
      lot('road_street', i + 1, 5), lot('zone_commercial', i + 1, 4, { developmentLevel: 2 }), lot('zone_commercial', i + 1, 6, { developmentLevel: 2 }),
    ]).flat();
    const options = { style: q.CITY_STYLES.classic, skyline: 1 };
    const siteAt = x => {
      const site = [lot('road_street', x, 23)];
      for (let dx = 0; dx < 3; dx++) for (let dz = 0; dz < 3; dz++) site.push(lot('zone_residential', x + dx, 20 + dz, homes));
      return site;
    };
    q.city = new q.CityBuildings();
    q.city.rebuild(siteAt(0), q.indexRoads(siteAt(0)), options); // Medium-density homes send for the complexes.
    while (q.city.loading.size) await Promise.all(q.city.loading.values());
    for (let x = 0; x < 300; x += 3) {
      const site = siteAt(x);
      if (q.city.layOut(site, q.indexRoads(site), options).some(u => u.importedResidential === 'brick-block')) { q.lots.push(...site); break; }
    }
    q.roads = q.indexRoads(q.lots);
    q.furniture = new q.StreetFurniture(false);
    q.furniture.rebuild(q.lots, q.roads, 320, q.CITY_STYLES.classic, false);
    const props = q.furniture.sidewalkProps;
    while (props.loading.size) await new Promise(resolve => setTimeout(resolve, 20));
    q.city.rebuild(q.lots, q.roads, options);
    await q.city.whenDrawn();
    q.city.update(10);
    const instances = mesh => Array.from({ length: mesh.count }, (_, i) => {
      const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m);
      return { x: m.elements[12], y: m.elements[13], z: m.elements[14], forwardX: m.elements[8], forwardZ: m.elements[10], scale: Math.hypot(m.elements[0], m.elements[1], m.elements[2]) };
    });
    const kinds = {};
    for (const mesh of props.group.children) {
      const kind = mesh.name.startsWith('newspaper-box') ? 'newspaper-box' : 'sandwich-board';
      (kinds[kind] ??= []).push({ name: mesh.name, instances: instances(mesh), finite: Array.from(mesh.instanceMatrix.array).every(Number.isFinite) });
    }
    const blocks = [];
    q.city.group.traverse(child => { if (child.isInstancedMesh && child.name.includes('brick-block')) blocks.push({ name: child.name, instances: instances(child), transparent: child.material.transparent, opacity: child.material.opacity }); });
    return { kinds, blocks, walkY: q.WALK_Y, sidewalk: q.SIDEWALK };
  });
  for (const kind of ['newspaper-box', 'sandwich-board']) {
    const batches = street.kinds[kind];
    assert.ok(batches?.length, `${kind}: instanced`);
    assert.ok(batches.every(batch => batch.finite && batch.instances.length === batches[0].instances.length && batch.instances.length > 2), `${kind}: one batch per material, several placed`);
    for (const p of batches[0].instances) {
      assert.ok(Math.abs(p.y - street.walkY) < 1e-6, `${kind}: stands on the sidewalk`);
      // The shopping street's carriageway is the row z = 5: its sidewalks are the first 0.26 of the rows either side.
      const inset = p.z < 5 ? 5 - p.z : p.z - 6;
      assert.ok(inset > 0.02 && inset < street.sidewalk, `${kind}: on the shop sidewalk (${inset.toFixed(3)} from the kerb)`);
      assert.ok(Math.abs(p.forwardX) < 1e-6 && Math.sign(p.forwardZ) === (p.z < 5 ? 1 : -1), `${kind}: faces the road`);
      assert.ok(Math.abs(p.scale - 0.12 / 1.8) < 1e-6, `${kind}: real-metre scale`);
    }
  }
  const kerbInset = kind => { const p = street.kinds[kind][0].instances[0]; return p.z < 5 ? 5 - p.z : p.z - 6; };
  assert.ok(kerbInset('newspaper-box') < 0.1 && kerbInset('sandwich-board') > 0.18, 'Boxes at the kerb, boards by the shop fronts');
  assert.ok(street.blocks.length > 0 && street.blocks.every(block => block.instances.length === 1), 'A brick corner block stands on its 3×3 medium-density site');
  const footing = street.blocks[0].instances[0];
  assert.ok(footing.scale > 2.5 && footing.scale <= 3, `The block fills its three cells inside the sidewalk (${footing.scale.toFixed(2)})`);

  // Screenshots of the street and of one block, drawn with a plain renderer.
  const shots = await page.evaluate(async () => {
    const q = window.qa, THREE = q.THREE;
    document.body.innerHTML = '';
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(1280, 800);
    renderer.shadowMap.enabled = true;
    document.body.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xbfd4e6);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f96, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(6, 10, 12); scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8f9296 }));
    ground.position.y = q.WALK_Y - 0.001; scene.add(ground);
    scene.add(q.furniture.group, q.city.group);
    const camera = new THREE.PerspectiveCamera(40, 1280 / 800, 0.01, 200);
    q.shoot = (from, to) => { camera.position.set(...from); camera.lookAt(...to); q.furniture.prepareDraw(camera); renderer.render(scene, camera); };
    const at = name => { let found; q.furniture.group.traverse(c => { if (!found && c.isInstancedMesh && c.name.startsWith(name)) { const m = new THREE.Matrix4(); c.getMatrixAt(0, m); found = [m.elements[12], m.elements[13], m.elements[14]]; } }); return found; };
    let block; q.city.group.traverse(c => { if (!block && c.isInstancedMesh && c.name.includes('brick-block')) { const m = new THREE.Matrix4(); c.getMatrixAt(0, m); block = [m.elements[12], m.elements[13], m.elements[14]]; } });
    return { box: at('newspaper-box'), board: at('sandwich-board'), block };
  });
  const shoot = async (name, from, to) => {
    await page.evaluate(([from, to]) => window.qa.shoot(from, to), [from, to]);
    await page.waitForTimeout(600); // textures decode after the first draw
    await page.evaluate(([from, to]) => window.qa.shoot(from, to), [from, to]);
    await page.locator('canvas').screenshot({ path: `${output}/${name}.png` });
  };
  const toward = (p, dz) => [[p[0] + 0.35, p[1] + 0.16, p[2] + dz], [p[0], p[1] + 0.05, p[2]]];
  await shoot('newspaper-box', ...toward(shots.box, shots.box[2] < 5 ? 0.45 : -0.45));
  await shoot('sandwich-board', ...toward(shots.board, shots.board[2] < 5 ? 0.45 : -0.45));
  await shoot('street', [8, 0.6, 5.5], [14, 0.05, 5.5]);
  const b = shots.block;
  await shoot('brick-block', [b[0] + 3.2, 0.9, b[2] + 4.2], [b[0], 0.9, b[2]]);
  await shoot('brick-block-street', [b[0] + 0.4, 0.15, b[2] + 2.3], [b[0] + 1.2, 0.5, b[2] + 1.2]);
  await shoot('brick-block-above', [b[0] - 3, 4.5, b[2] - 3.5], [b[0], 0.5, b[2]]);

  // Every kit model opens in the gallery, with its credits.
  await page.evaluate(() => { const q = window.qa; q.gallery = new q.ModelGallery(document.body, () => {}); });
  const gallery = [];
  for (const id of ['brick-block/brick-block', ...['newspaper-box', 'sandwich-board', 'bus-shelter', 'fire-hydrant', 'street-tree', 'manhole-cover', 'sewer-grate'].map(name => `polypixel-street/${name}`)]) {
    await page.evaluate(id => {
      const q = window.qa;
      q.gallery.hide?.();
      q.gallery.selected = q.gallery.models.find(m => m.id === id);
      q.gallery.model = undefined;
      q.gallery.show();
    }, id);
    await page.waitForFunction(id => (window.qa.gallery.model && window.qa.gallery.selected.id === id) || document.querySelector('.gallery-error'), id, { timeout: 20000 });
    assert.equal(await page.locator('.gallery-error').count(), 0, `Gallery loads ${id}`);
    const triangles = await page.evaluate(() => {
      let n = 0;
      window.qa.gallery.model.traverse(c => { if (c.isMesh) n += (c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3; });
      window.qa.gallery.update(0);
      return n;
    });
    assert.ok(triangles > 0, `${id} has geometry`);
    gallery.push({ id, triangles });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${output}/gallery-${id.split('/')[1]}.png` });
  }
  const credits = await page.locator('.gallery-credit a').getAttribute('href');
  const creditsResponse = await page.request.get(new URL(credits, page.url()).href);
  assert.ok(creditsResponse.ok() && (await creditsResponse.text()).includes('PolyPixel'), 'Gallery credits resolve');
  assert.deepEqual(errors, [], 'No browser exceptions');
  const result = {
    newspaperBoxes: street.kinds['newspaper-box'][0].instances.length, sandwichBoards: street.kinds['sandwich-board'][0].instances.length,
    brickBlocks: street.blocks[0].instances.length, brickBlockBatches: street.blocks.length, gallery, errors,
  };
  await fs.writeFile(`${output}/results.json`, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
