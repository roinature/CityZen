#!/usr/bin/env node
/**
 * Renders the toolbar icons of the Tibetan Plateau DLC from its own models, one 160×160 .webp per icon that pack.json names.
 * The town wall has no model in the pack (the game builds it), so its icon is modelled here.
 *
 * Usage: npm run dlc:tibet-icons   (needs Google Chrome and cwebp; run dlc:tibet-models first)
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const DLC = path.resolve('dlc/tibetan-plateau');
const culture = JSON.parse(await readFile(path.join(DLC, 'pack.json'), 'utf8')).cultures[0];
const entries = [...Object.values(culture.buildingOverrides), ...Object.values(culture.toolbar.categories), ...culture.toolbar.services];
const ids = [...new Set(entries.map(e => e.icon).filter(Boolean))].map(file => path.basename(file, '.webp'));
/** Camera heading in degrees where the usual one hides the subject, and zoom. */
const VIEWS = { 'yak-caravan': [52, 1.15], 'noble-pony': [58, 1.05], 'yak-hide-coracle': [40, 1.15], 'festival-ground': [15, 1.35], 'town-wall': [28, 1.05], 'butter-lamp-post': [30, 1.05] };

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
  console.log(`Rendered ${ids.length} icons`);
} finally {
  await browser.close();
  await server.close();
  await rm(temp, { recursive: true, force: true });
}
