#!/usr/bin/env node
/**
 * Renders the toolbar icons of the DLCs in scripts/eras from their own models. Their covers are illustrations, so a
 * rendered town replaces the cover and catalog preview only with --render-cover.
 * An era's `suppliedIcons` are pictures too, and are redrawn only when named after --icons.
 *
 * Usage: npm run dlc:world-art -- ming-china             (needs Google Chrome and cwebp; run dlc:world-build first)
 *        npm run dlc:world-art -- ming-china --render-cover   (also replaces the cover and preview with a rendered town)
 *        npm run dlc:world-art -- ming-china --icons scroll-pavilion …   (only these icons, leaving the rest alone)
 *        node scripts/render-world-dlc-art.mjs ming-china --sheet out.png [model …]   (only a contact sheet, for review)
 *        node scripts/render-world-dlc-art.mjs ming-china --town out.png              (only the town, for review)
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { exportGLB, optimise } from './lib/eraModelKit.mjs';
import { modelsOf } from './lib/eraPack.mjs';

const args = process.argv.slice(2), id = args[0], mode = args[1]?.replace('--', ''), target = args[2];
const { default: era } = await import(`./eras/${id}.mjs`);
if (mode && !['icons', 'sheet', 'town', 'render-cover'].includes(mode)) throw new Error(`Unknown option --${mode}`);
const DLC = path.resolve('dlc', id), temp = await mkdtemp(path.join(os.tmpdir(), 'era-art-'));

/** Runs in the page. */
const PAGE = `
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
const cache = new Map();
const load = async (id, data) => { const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0)); const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, ''); scene.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); cache.set(id, scene); };
const png = () => renderer.domElement.toDataURL('image/png').split(',')[1];
window.loadModel = load;
window.icon = (id, yaw, zoom, colours) => {
  renderer.setSize(640, 640); renderer.toneMapping = T.NoToneMapping;
  const sky = document.createElement('canvas'); sky.width = sky.height = 256;
  const ctx = sky.getContext('2d'), fill = ctx.createRadialGradient(128, 100, 10, 128, 128, 190);
  fill.addColorStop(0, colours[0]); fill.addColorStop(1, colours[1]); ctx.fillStyle = fill; ctx.fillRect(0, 0, 256, 256);
  const scene = new T.Scene(); scene.background = new T.CanvasTexture(sky); scene.background.colorSpace = T.SRGBColorSpace;
  const model = cache.get(id); scene.add(model, new T.HemisphereLight('#e6f1ff', '#b39d7c', 1.8));
  const box = new T.Box3().setFromObject(model), centre = box.getCenter(new T.Vector3()), a = yaw * Math.PI / 180, tilt = 0.46;
  const camera = new T.PerspectiveCamera(24, 1, 0.1, 2000), direction = new T.Vector3(Math.sin(a) * Math.cos(tilt), Math.sin(tilt), Math.cos(a) * Math.cos(tilt));
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)), size = box.getSize(new T.Vector3()).length();
  for (let far = size * 0.8; far < size * 8; far *= 1.02) {
    camera.position.copy(centre).addScaledVector(direction, far); camera.lookAt(centre); camera.updateMatrixWorld();
    if (corners.every(c => { const p = c.clone().project(camera); return Math.max(Math.abs(p.x), Math.abs(p.y)) < 0.84 * zoom; })) break;
  }
  const sun = new T.DirectionalLight('#fff0d6', 2.7), r = size / 2;
  sun.position.copy(centre).add(new T.Vector3(-0.8, 1.6, 1.4).multiplyScalar(size)); sun.target.position.copy(centre); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, far: size * 5 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = size * 0.0015; scene.add(sun, sun.target);
  renderer.render(scene, camera); return png();
};
window.sheet = async (tiles, columns, cell) => {
  const c = Object.assign(document.createElement('canvas'), { width: columns * cell, height: Math.ceil(tiles.length / columns) * cell }), x = c.getContext('2d');
  for (const [i, [name, data]] of tiles.entries()) { const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode(); const X = i % columns * cell, Y = Math.floor(i / columns) * cell; x.drawImage(im, X, Y, cell, cell); x.fillStyle = '#000'; x.font = '15px sans-serif'; x.fillText(name, X + 6, Y + 18); }
  return c.toDataURL('image/png').split(',')[1];
};
window.scaled = async (data, w, h, type) => { const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode(); const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, h); return c.toDataURL(type, 0.92).split(',')[1]; };
window.town = v => {
  const scene = new T.Scene(); scene.background = new T.Color(v.sky); scene.fog = new T.Fog(v.haze, 170, 620);
  scene.add(new T.HemisphereLight('#e4f0ff', '#b09a78', 1.7));
  const river = x => 38 + Math.sin(x / 26) * 6 + x * 0.06, noise = (x, z) => Math.sin(x * 0.05 + 1.3) * Math.cos(z * 0.043) + 0.5 * Math.sin(x * 0.11 + z * 0.09) + 0.25 * Math.sin(x * 0.27 - z * 0.21);
  const height = (x, z) => { const far = Math.max(0, (-z - 66) / 60), side = Math.max(0, (Math.abs(x) - 100) / 70), rise = Math.min(1.7, far + side * 0.8), bank = Math.abs(z - river(x)); return (bank < 10 ? -2.4 * (1 - (bank / 10) ** 2) : 0) + rise * v.hills * (1 + 0.56 * noise(x, z)) * (0.6 + 0.4 * Math.abs(Math.sin(x * 0.031 + z * 0.02))); };
  const land = new T.PlaneGeometry(700, 460, 280, 184).rotateX(-Math.PI / 2).translate(0, 0, -120), p = land.attributes.position, colours = [];
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i))); land.computeVertexNormals();
  const [dry, lush, rock, c] = [v.dry, v.lush, v.rock, '#fff'].map(k => new T.Color(k));
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), wobble = noise(p.getX(i) * 3, p.getZ(i) * 3) * 4; c.copy(dry).lerp(lush, Math.min(1, Math.max(0, 0.5 + wobble * 0.12))).lerp(rock, Math.min(1, Math.max(0, (y - v.hills * 0.5 + wobble) / 18))); colours.push(c.r, c.g, c.b); }
  land.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  const flat = (geo, colour, roughness = 1) => { const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: colour, roughness })); m.receiveShadow = true; scene.add(m); return m; };
  const ground = new T.Mesh(land, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); ground.receiveShadow = true; scene.add(ground);
  flat(new T.PlaneGeometry(700, 64).rotateX(-Math.PI / 2), v.water, 0.25).position.set(0, -0.9, 38);
  for (const [x, z, w, d] of [[0, 17.5, 190, 5], [0, -10, 190, 5], [0, 3.5, 5, 28], [-46, -12, 5, 60], [46, -12, 5, 60]]) flat(new T.BoxGeometry(w, 0.12, d), v.road).position.set(x, 0.05, z);
  const place = (id, x, z, turn = 0, scale = 1, y = 0) => { if (!cache.has(id)) throw new Error('no model ' + id); const h = new T.Group(); h.add(cache.get(id).clone()); h.position.set(x, y, z); h.rotation.y = turn * Math.PI / 180; h.scale.setScalar(scale); scene.add(h); };
  for (const a of v.layout) place(...a);
  let n = 0;
  for (const [z, xs] of v.rows) for (const x of xs) { const home = v.homes[(n * 3 + (n >> 2)) % v.homes.length]; place(home, x, z, z > 20 ? 180 * (n % 3 === 0) : (n % 3 - 1) * 6, 0.66); n++; }
  for (const [id, x, z, turn] of v.traffic) place(id, x, z, turn, 1.5);
  for (const [id, x, dz, turn, scale = 1] of v.fleet) place(id, x, river(x) + dz, turn, scale, -1);
  const shapes = { cone: new T.ConeGeometry(1.5, 5.5, 7).translate(0, 3, 0), ball: new T.IcosahedronGeometry(1.7, 1).translate(0, 2.6, 0), flat: new T.IcosahedronGeometry(2.4, 1).scale(1, 0.34, 1).translate(0, 3.4, 0) };
  for (const [shape, colour, count, near] of v.trees) {
    const trees = new T.InstancedMesh(shapes[shape], new T.MeshStandardMaterial({ color: colour, roughness: 1, flatShading: true }), count), m = new T.Matrix4();
    for (let i = 0; i < count; i++) { const x = Math.sin(i * 91.7 + count) * (near ? 95 : 190), z = near ? river(x) + (i % 2 ? 13 + i % 5 : -10.6) : -62 - Math.abs(Math.sin(i * 37.3)) * 70, y = height(x, z), s = 0.6 + (i % 7) * 0.1; m.makeScale(s, s, s).setPosition(x, y - 0.2, z); trees.setMatrixAt(i, m); }
    trees.castShadow = true; scene.add(trees);
  }
  const sun = new T.DirectionalLight(v.sun ?? '#ffeccc', 3); sun.position.set(-90, 95, 85); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 110, bottom: -110, far: 400 }); sun.shadow.mapSize.set(4096, 4096); sun.shadow.normalBias = 0.12; scene.add(sun);
  renderer.setSize(2048, 1152); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const camera = new T.PerspectiveCamera(33, 16 / 9, 1, 900); camera.position.set(-20, 50, 112); camera.lookAt(0, 6, -20);
  renderer.render(scene, camera); return png();
};
window.ready = true;`;

const bundle = await build({ stdin: { contents: PAGE, resolveDir: path.resolve('scripts'), loader: 'js' }, bundle: true, write: false, format: 'iife', logLevel: 'error' });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error(e));
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const wallFile = path.join(temp, 'city-wall.glb');
  await exportGLB(optimise(era.wall('city-wall')), wallFile);
  const all = modelsOf(era).map(([name]) => name);
  const fileOf = name => name === 'city-wall' ? wallFile : path.join(DLC, 'models', `${name}.glb`);
  const loaded = new Set();
  const ensure = async names => { for (const name of names) if (!loaded.has(name)) { loaded.add(name); await page.evaluate(([n, d]) => window.loadModel(n, d), [name, (await readFile(fileOf(name))).toString('base64')]); } };
  const icon = async name => { await ensure([name]); const [yaw, zoom] = era.views?.[name] ?? [28, 1]; return page.evaluate(a => window.icon(...a), [name, yaw, zoom, era.iconSky ?? ['#e2eff5', '#6f9fbd']]); };
  const save = (file, data) => writeFile(file, Buffer.from(data, 'base64'));

  if (mode === 'sheet') {
    const names = args.length > 3 ? args.slice(3) : [...all, 'city-wall'], tiles = [];
    for (const name of names) tiles.push([name, await icon(name)]);
    await save(target, await page.evaluate(a => window.sheet(...a), [tiles, Math.min(5, Math.ceil(Math.sqrt(names.length))), names.length > 4 ? 330 : 640]));
  } else {
    if (mode !== 'town') {
      const { cultures: [culture] } = JSON.parse(await readFile(path.join(DLC, 'pack.json'), 'utf8'));
      const named = mode === 'icons' ? args.slice(2) : null;
      const supplied = new Set(era.suppliedIcons);
      const names = named ?? [...new Set([...Object.values(culture.buildingOverrides), ...Object.values(culture.toolbar.categories), ...culture.toolbar.services].map(e => path.basename(e.icon, '.webp')))].filter(name => !supplied.has(name));
      await mkdir(path.join(DLC, 'icons'), { recursive: true });
      if (!named) for (const file of await readdir(path.join(DLC, 'icons'))) if (!supplied.has(path.basename(file, '.webp'))) await rm(path.join(DLC, 'icons', file), { recursive: true });
      for (const name of names) {
        const png = path.join(temp, `${name}.png`);
        await save(png, await icon(name));
        execFileSync('cwebp', ['-quiet', '-resize', '160', '160', '-q', '90', png, '-o', path.join(DLC, 'icons', `${name}.webp`)]);
      }
      console.log(`${id}: ${names.length} icons`);
    }
    const drawsTown = mode === 'town' || mode === 'render-cover';
    if (drawsTown) await ensure(all);
    const view = drawsTown && await page.evaluate(v => window.town(v), era.town);
    if (mode === 'town') await save(target, await page.evaluate(a => window.scaled(...a), [view, 1280, 720, 'image/png']));
    else if (mode === 'render-cover') {
      await save(path.join(DLC, 'cover.png'), await page.evaluate(a => window.scaled(...a), [view, 640, 360, 'image/png']));
      await save(path.resolve('client/public/dlc-previews', `${id}.jpg`), await page.evaluate(a => window.scaled(...a), [view, 1024, 576, 'image/jpeg']));
      console.log(`${id}: cover and preview`);
    }
  }
} finally {
  await browser.close();
  await rm(temp, { recursive: true, force: true });
}
