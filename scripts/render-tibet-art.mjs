#!/usr/bin/env node
/**
 * Renders the toolbar icons of the Tibetan Plateau DLC from its own models, one 160×160 .webp per icon that pack.json names.
 * Optionally renders a view of a whole town for the cart cover and catalog preview.
 * The town wall has no model in the pack (the game builds it), so its icon is modelled here.
 *
 * Usage: npm run dlc:tibet-art   (needs Google Chrome and cwebp; run dlc:tibet-models first)
 *        npm run dlc:tibet-art -- --render-town   (also replaces the curated cover and preview)
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const DLC = path.resolve('dlc/tibetan-plateau');
const renderTownArt = process.argv.includes('--render-town');
const culture = JSON.parse(await readFile(path.join(DLC, 'pack.json'), 'utf8')).cultures[0];
const entries = [...Object.values(culture.buildingOverrides), ...Object.values(culture.toolbar.categories), ...culture.toolbar.services];
const ids = [...new Set(entries.map(e => e.icon).filter(Boolean))].map(file => path.basename(file, '.webp'));
/** Camera heading in degrees where the usual one hides the subject, and zoom. */
const VIEWS = { 'yak-caravan': [52, 1.15], 'noble-pony': [58, 1.05], 'yak-hide-coracle': [40, 1.15], 'festival-ground': [15, 1.35], 'town-wall': [28, 1.05], 'butter-lamp-post': [30, 1.05] };

/** Runs in the page: a town under snow peaks, laid out from the pack's models. Returns a PNG. */
async function renderTown() {
  const source = async file => (await fetch(file)).text();
  const T = await import((await source('/src/world/ServiceModels.ts')).match(/from "([^"]*three[^"]*)"/)[1]);
  const { GLTFLoader } = await import((await source('/src/world/DLCBuildingModels.ts')).match(/import\("([^"]*GLTFLoader[^"]*)"\)/)[1]);
  const loader = new GLTFLoader(), cache = new Map();
  const scene = new T.Scene();
  scene.background = new T.Color('#a9cde6'); scene.fog = new T.Fog('#bcd6e6', 190, 620);
  scene.add(new T.HemisphereLight('#e4f0ff', '#b09a78', 1.7));
  const put = async (id, x, z, turn = 0, scale = 1, y = 0) => {
    if (!cache.has(id)) cache.set(id, (await loader.loadAsync(`/__dev_dlc/tibetan-plateau/models/${id}.glb`)).scene);
    const m = cache.get(id).clone();
    m.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    const h = new T.Group(); h.add(m); h.position.set(x, y, z); h.rotation.y = turn * Math.PI / 180; h.scale.setScalar(scale); scene.add(h);
  };
  // Valley floor, river and mountains.
  const river = x => 38 + Math.sin(x / 26) * 6 + x * 0.06, noise = (x, z) => Math.sin(x * 0.05 + 1.3) * Math.cos(z * 0.043) + 0.5 * Math.sin(x * 0.11 + z * 0.09) + 0.25 * Math.sin(x * 0.27 - z * 0.21);
  const height = (x, z) => {
    const far = Math.max(0, (-z - 62) / 60), side = Math.max(0, (Math.abs(x) - 95) / 70), rise = Math.min(1.7, far + side * 0.8);
    const bank = Math.abs(z - river(x));
    return (bank < 9 ? -2.4 * (1 - (bank / 9) ** 2) : 0) + rise * (46 + 26 * noise(x, z)) * (0.6 + 0.4 * Math.abs(Math.sin(x * 0.031 + z * 0.02)));
  };
  const land = new T.PlaneGeometry(700, 460, 280, 184).rotateX(-Math.PI / 2).translate(0, 0, -120), p = land.attributes.position, colours = [];
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  land.computeVertexNormals();
  const meadow = new T.Color('#a7a062'), lush = new T.Color('#8a9a55'), rock = new T.Color('#85776a'), snow = new T.Color('#f3f6fa'), c = new T.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), wobble = noise(p.getX(i) * 3, p.getZ(i) * 3) * 4;
    c.copy(meadow).lerp(lush, Math.min(1, Math.max(0, 0.5 + wobble * 0.12))).lerp(rock, Math.min(1, Math.max(0, (y - 8 + wobble) / 16)));
    if (y + wobble > 36) c.lerp(snow, Math.min(1, (y + wobble - 36) / 6)); colours.push(c.r, c.g, c.b);
  }
  land.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  const ground = new T.Mesh(land, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); ground.receiveShadow = true; scene.add(ground);
  const water = new T.Mesh(new T.PlaneGeometry(700, 60).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#3f8fa8', roughness: 0.25 })); water.position.set(0, -0.9, 38); scene.add(water);
  const lane = (x, z, w, d) => { const m = new T.Mesh(new T.BoxGeometry(w, 0.12, d), new T.MeshStandardMaterial({ color: '#a4977f', roughness: 1 })); m.position.set(x, 0.05, z); m.receiveShadow = true; scene.add(m); };
  lane(0, 17.5, 176, 5); lane(0, -8, 176, 5); lane(0, 5, 5, 26); lane(-46, -10, 5, 58); lane(46, -10, 5, 58);

  await put('potala-palace', -4, -33, 8, 1.55);
  await put('jokhang-temple', -24, 4.5, 0, 1); await put('great-chorten', 13, 5, 0, 1.05); await put('monastic-university', 32, 4, 0, 0.88); await put('dzong-fortress', 64, -26, -20, 1.15);
  await put('medical-college', -66, -26, 22, 1); await put('lhamo-opera-stage', 27, -21, 0, 0.95); await put('thangka-gallery', -33, -20, 10, 1.05); await put('barkhor-market', -6.8, 5, 0, 0.62);
  await put('mani-wall-garden', 14, -17, 0, 0.8); await put('scripture-printing-house', -13, -14.6, 0, 1); await put('noble-mansion', -62, 3, 0, 0.8); await put('spring-house', 58, 4, 0, 1);
  const homes = ['lhasa-stone-house', 'courtyard-house', 'barkhor-shop', 'barley-farmhouse', 'thangka-workshop'];
  let n = 0;
  for (const [z, xs] of [[24.4, [-80, -68, -56, -40, -28, -16, 9, 21, 33, 52, 64, 76]], [5, [-80, 72, 84]], [-16, [-84, -54, 38, 53, 80]], [-33, [-48, -36, 30, 42, 84]], [-48, [-60, -44, -30, 22, 36, 52]]]) {
    for (const x of xs) await put(homes[(n * 3 + (n >> 2)) % 5], x, z, z > 20 ? 180 * (n % 3 === 0) : (n % 3 - 1) * 6, homes[(n * 3 + (n >> 2)) % 5].match(/shop/) ? 0.92 : 0.66, 0), n++;
  }
  for (const [id, x, z, t] of [['yak-caravan', -12, 17, 0], ['yak-caravan', 36, 18.4, 180], ['sedan-chair', 7, 17, 0], ['tea-porters', -36, 18.2, 180], ['mounted-guard', 20, 16.8, 0], ['pilgrim-yaks', -52, 17, 0], ['noble-pony', 2, 8, 90], ['yak-caravan', 1, -8, 0], ['pilgrim-yaks', 22, -8.4, 180], ['timber-yaks', -24, -8, 0], ['yak-caravan', 60, 17, 0]]) await put(id, x, z, t, 1.5);
  await put('coracle-dock', -3, river(-3) - 6.5, 0, 0.95, -0.7);
  for (const [id, x, dz, t] of [['yak-hide-coracle', 10, 0, 20], ['river-barge', 26, 1, -8], ['yak-hide-coracle', -22, 1, 170], ['yak-hide-coracle', -34, -1, 10]]) await put(id, x, river(x) + dz, t, id === 'river-barge' ? 1 : 1.5, -1);
  // Conifers on the lower slopes, and willows along the bank.
  const cone = new T.ConeGeometry(1.5, 5.5, 7).translate(0, 3, 0), ball = new T.IcosahedronGeometry(1.7, 1).translate(0, 2.8, 0);
  for (const [geometry, colour, count, at] of [[cone, '#48663f', 420, i => [Math.sin(i * 91.7) * 190, -58 - Math.abs(Math.sin(i * 37.3)) * 62]], [ball, '#7d9c48', 46, i => { const x = Math.sin(i * 53.1) * 95; return [x, river(x) + (i % 2 ? 13 + (i % 5) : -10.4)]; }]]) {
    const trees = new T.InstancedMesh(geometry, new T.MeshStandardMaterial({ color: colour, roughness: 1, flatShading: true }), count), m = new T.Matrix4();
    for (let i = 0; i < count; i++) { const [x, z] = at(i), y = height(x, z), s = y > 26 ? 0 : 0.6 + (i % 7) * 0.1; m.makeScale(s, s, s).setPosition(x, y - 0.2, z); trees.setMatrixAt(i, m); }
    trees.castShadow = true; scene.add(trees);
  }
  const sun = new T.DirectionalLight('#ffeccc', 3); sun.position.set(-90, 95, 85); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 110, bottom: -110, far: 400 }); sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.12; scene.add(sun);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(2048, 1152); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const camera = new T.PerspectiveCamera(33, 16 / 9, 1, 900); camera.position.set(-20, 50, 112); camera.lookAt(0, 6, -20);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png').split(',')[1];
}

const server = await (await import('../client/node_modules/vite/dist/node/index.js').catch(() => import('vite')))
  .createServer({ root: path.resolve('client'), configFile: path.resolve('client/vite.config.ts'), server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const temp = await mkdtemp(path.join(os.tmpdir(), 'tibet-icons-'));
try {
  const page = await browser.newPage();
  await page.goto(`${server.resolvedUrls.local[0]}__dev_dlc/manifest.json`);
  const images = await page.evaluate(async ({ ids, views }) => {
    const source = async file => (await fetch(file)).text();
    const T = await import((await source('/src/world/ServiceModels.ts')).match(/from "([^"]*three[^"]*)"/)[1]);
    const { GLTFLoader } = await import((await source('/src/world/DLCBuildingModels.ts')).match(/import\("([^"]*GLTFLoader[^"]*)"\)/)[1]);
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(640, 640);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    const sky = document.createElement('canvas');
    sky.width = sky.height = 256;
    const ctx = sky.getContext('2d'), fill = ctx.createRadialGradient(128, 100, 10, 128, 128, 190);
    fill.addColorStop(0, '#d8ecf7'); fill.addColorStop(1, '#5f9bc4');
    ctx.fillStyle = fill; ctx.fillRect(0, 0, 256, 256);
    const background = new T.CanvasTexture(sky);
    background.colorSpace = T.SRGBColorSpace;

    const townWall = () => {
      const g = new T.Group(), m = c => new T.MeshStandardMaterial({ color: c, roughness: 0.95 });
      const stone = m('#8b8379'), dark = m('#67605a'), white = m('#f2ece0'), red = m('#5f1f1d'), black = m('#211c1b');
      const box = (w, h, d, mat, x, y, z) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), mat); b.position.set(x, y + h / 2, z); g.add(b); };
      for (const s of [-1, 1]) {
        box(5, 3.6, 1.6, stone, s * 5, 0, 0); box(5, 0.4, 1.9, dark, s * 5, 3.6, 0);
        for (let i = 0; i < 4; i++) box(0.75, 0.7, 0.5, dark, s * (3.2 + i * 1.25), 4, 0.6);
        for (let i = 0; i < 9; i++) box(0.9, 0.4, 0.1, i % 2 ? dark : white, s * (3.1 + (i % 4) * 1.2), 0.5 + (i * 0.37) % 2.8, 0.8);
      }
      box(5.2, 5.4, 3, white, 0, 0, 0); box(5.4, 0.9, 3.2, red, 0, 5.1, 0); box(5.7, 0.35, 3.5, white, 0, 6, 0);
      box(2.7, 3.4, 0.2, black, 0, 0, 1.5); box(3.3, 0.35, 0.6, red, 0, 3.4, 1.6);
      ['#2f66b0', '#f7f5ee', '#c7372f', '#3a8a4e', '#edc23c'].forEach((c, i) => box(0.6, 0.6, 0.06, m(c), (i - 2) * 0.9, 4.2, 1.7));
      return g;
    };

    const out = {};
    for (const id of ids) {
      const model = id === 'town-wall' ? townWall() : (await new GLTFLoader().loadAsync(`/__dev_dlc/tibetan-plateau/models/${id}.glb`)).scene;
      const scene = new T.Scene();
      scene.background = background;
      scene.add(model, new T.HemisphereLight('#e6f1ff', '#b39d7c', 1.8));
      model.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      const box = new T.Box3().setFromObject(model), centre = box.getCenter(new T.Vector3());
      const [yaw, zoom] = views[id] ?? [28, 1], a = yaw * Math.PI / 180, tilt = 0.46;
      const camera = new T.PerspectiveCamera(24, 1, 0.1, 2000);
      const direction = new T.Vector3(Math.sin(a) * Math.cos(tilt), Math.sin(tilt), Math.cos(a) * Math.cos(tilt));
      // Step back until every corner is inside the frame, with a margin of about a tenth.
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
      const size = box.getSize(new T.Vector3()).length();
      for (let far = size * 0.8; far < size * 8; far *= 1.02) {
        camera.position.copy(centre).addScaledVector(direction, far); camera.lookAt(centre); camera.updateMatrixWorld();
        if (corners.every(c => { const p = c.clone().project(camera); return Math.max(Math.abs(p.x), Math.abs(p.y)) < 0.84 * zoom; })) break;
      }
      const sun = new T.DirectionalLight('#fff0d6', 2.7), r = size / 2;
      sun.position.copy(centre).add(new T.Vector3(-0.8, 1.6, 1.4).multiplyScalar(size)); sun.target.position.copy(centre);
      sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, far: size * 5 });
      sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = size * 0.0015;
      scene.add(sun, sun.target);
      renderer.render(scene, camera);
      out[id] = renderer.domElement.toDataURL('image/png').split(',')[1];
    }
    return out;
  }, { ids, views: VIEWS });
  await mkdir(path.join(DLC, 'icons'), { recursive: true });
  for (const [id, data] of Object.entries(images)) {
    const png = path.join(temp, `${id}.png`);
    await writeFile(png, Buffer.from(data, 'base64'));
    execFileSync('cwebp', ['-quiet', '-resize', '160', '160', '-q', '90', png, '-o', path.join(DLC, 'icons', `${id}.webp`)]);
  }

  if (renderTownArt) {
    const view = await page.evaluate(renderTown);
    // The browser scales and encodes, so that nothing else has to be installed.
    const [cover, preview] = await page.evaluate(async source => {
      const image = new Image(); image.src = `data:image/png;base64,${source}`; await image.decode();
      return [[640, 360, 'image/png'], [1024, 576, 'image/jpeg']].map(([w, h, type]) => {
        const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
        x.imageSmoothingQuality = 'high'; x.drawImage(image, 0, 0, w, h);
        return c.toDataURL(type, 0.92).split(',')[1];
      });
    }, view);
    await writeFile(path.join(DLC, 'cover.png'), Buffer.from(cover, 'base64'));
    await writeFile(path.resolve('client/public/dlc-previews/tibetan-plateau.jpg'), Buffer.from(preview, 'base64'));
  }
  console.log(`Rendered ${ids.length} icons${renderTownArt ? ', the cover and the preview' : ''}`);
} finally {
  await browser.close();
  await server.close();
  await rm(temp, { recursive: true, force: true });
}
