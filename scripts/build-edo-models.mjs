#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    result = null;
    onloadend = null;
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.();
      });
    }
  };
}

const OUT_DIR = path.resolve('dlc/edo-japan/models');

const MAT = {
  plaster: new THREE.MeshStandardMaterial({ color: 0xf1eadb, roughness: 0.84, metalness: 0.02 }),
  plasterWarm: new THREE.MeshStandardMaterial({ color: 0xe6dac2, roughness: 0.86, metalness: 0.02 }),
  cedar: new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.88, metalness: 0.02 }),
  cedarDark: new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.90, metalness: 0.02 }),
  hinoki: new THREE.MeshStandardMaterial({ color: 0xb68a58, roughness: 0.82, metalness: 0.02 }),
  kawara: new THREE.MeshStandardMaterial({ color: 0x353940, roughness: 0.78, metalness: 0.08 }),
  kawaraTrim: new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.75, metalness: 0.04 }),
  copperGreen: new THREE.MeshStandardMaterial({ color: 0x457566, roughness: 0.65, metalness: 0.22 }),
  stone: new THREE.MeshStandardMaterial({ color: 0x7d7a72, roughness: 0.92, metalness: 0.03 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x5a5852, roughness: 0.94, metalness: 0.04 }),
  vermilion: new THREE.MeshStandardMaterial({ color: 0xc23325, roughness: 0.62, metalness: 0.06 }),
  indigo: new THREE.MeshStandardMaterial({ color: 0x264166, roughness: 0.82, metalness: 0.02 }),
  ochre: new THREE.MeshStandardMaterial({ color: 0xc88d3a, roughness: 0.80, metalness: 0.04 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xdcb54a, roughness: 0.30, metalness: 0.68 }),
  lacquer: new THREE.MeshStandardMaterial({ color: 0x221a18, roughness: 0.38, metalness: 0.14 }),
  shoji: new THREE.MeshStandardMaterial({ color: 0xfff3d4, emissive: 0xffbf5e, emissiveIntensity: 0.35, roughness: 0.75 }),
  lanternGlow: new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffa838, emissiveIntensity: 0.9, roughness: 0.5 }),
  straw: new THREE.MeshStandardMaterial({ color: 0xcfb674, roughness: 0.92, metalness: 0.0 }),
  sail: new THREE.MeshStandardMaterial({ color: 0xf4eee0, roughness: 0.85, metalness: 0.0 }),
  water: new THREE.MeshStandardMaterial({ color: 0x2c7d91, roughness: 0.22, metalness: 0.10 }),
  gravel: new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.94, metalness: 0.0 }),
  moss: new THREE.MeshStandardMaterial({ color: 0x4b6e3a, roughness: 0.90, metalness: 0.0 }),
  bamboo: new THREE.MeshStandardMaterial({ color: 0x628c42, roughness: 0.78, metalness: 0.02 }),
  sakura: new THREE.MeshStandardMaterial({ color: 0xf2b5c8, roughness: 0.85, metalness: 0.0 }),
  sakuraDeep: new THREE.MeshStandardMaterial({ color: 0xe38ea9, roughness: 0.86, metalness: 0.0 }),
  pine: new THREE.MeshStandardMaterial({ color: 0x2f5432, roughness: 0.88, metalness: 0.0 }),
  oxHide: new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.85, metalness: 0.02 }),
};

function addBox(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addCyl(g, rTop, rBot, h, mat, x = 0, y = 0, z = 0, segs = 10) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

/** Sweeping Japanese kawara gabled/hipped roof tier with upturned eaves & white ridge beam. */
function addJapaneseRoof(g, w, d, h, mat, x = 0, y = 0, z = 0) {
  // Lower flared eave skirt
  addBox(g, w + 1.4, Math.max(0.28, h * 0.22), d + 1.4, mat, x, y, z);
  // Sloped hipped roof pyramid
  const r = Math.max(w, d) * 0.74;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4).rotateY(Math.PI / 4), mat);
  cone.scale.set((w + 0.6) / (r * Math.SQRT2), 1, (d + 0.6) / (r * Math.SQRT2));
  cone.position.set(x, y + h * 0.55, z);
  g.add(cone);
  // Ridge beam (mune) along X
  addBox(g, Math.max(w * 0.58, 0.8), Math.max(0.22, h * 0.14), 0.34, MAT.kawaraTrim, x, y + h * 0.94, z);
}

/** Blooming cherry blossom (sakura) tree. */
function addSakuraTree(g, x, y, z, scale = 1) {
  addCyl(g, 0.16 * scale, 0.26 * scale, 2.6 * scale, MAT.cedarDark, x, y, z, 7);
  const blobs = [
    [0, 3.1, 0, 1.55, MAT.sakura],
    [-0.9, 2.7, 0.5, 1.15, MAT.sakuraDeep],
    [0.95, 2.8, -0.45, 1.2, MAT.sakura],
    [0.2, 3.55, 0.35, 1.0, MAT.sakuraDeep],
  ];
  for (const [bx, by, bz, br, mat] of blobs) {
    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(br * scale, 0), mat);
    s.position.set(x + bx * scale, y + by * scale, z + bz * scale);
    s.scale.y = 0.72;
    g.add(s);
  }
}

/** Stone Tōrō lantern prop. */
function addToroProp(g, x, y, z, scale = 1) {
  addBox(g, 0.9 * scale, 0.25 * scale, 0.9 * scale, MAT.stone, x, y, z);
  addCyl(g, 0.16 * scale, 0.22 * scale, 1.2 * scale, MAT.stone, x, y + 0.25 * scale, z, 6);
  addBox(g, 0.65 * scale, 0.2 * scale, 0.65 * scale, MAT.stoneDark, x, y + 1.45 * scale, z);
  addBox(g, 0.52 * scale, 0.55 * scale, 0.52 * scale, MAT.lanternGlow, x, y + 1.65 * scale, z);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.68 * scale, 0.42 * scale, 4).rotateY(Math.PI / 4), MAT.stoneDark);
  cap.position.set(x, y + 2.4 * scale, z);
  g.add(cap);
}

/** Spoked wooden wheel (axis along Z, grounded at y). */
function addWheel(g, radius, thickness, x, y, z) {
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thickness, 12).rotateX(Math.PI / 2), MAT.cedar);
  wheel.position.set(x, y + radius, z);
  g.add(wheel);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, thickness * 1.35, 8).rotateX(Math.PI / 2), MAT.lacquer);
  hub.position.set(x, y + radius, z);
  g.add(hub);
}

/** 1. Machiya Townhouse (Residential 3x3). */
function buildMachiyaTownhouse() {
  const g = new THREE.Group();
  g.name = 'edo-machiya-townhouse';
  addBox(g, 19.6, 0.35, 19.6, MAT.gravel, 0, 0, 0);
  // Main 2-story timber & plaster house
  addBox(g, 15.6, 3.6, 10.4, MAT.cedar, 0, 0.35, -1.5);
  addBox(g, 15.2, 3.0, 9.6, MAT.plaster, 0, 3.95, -1.5);
  // Dark cedar lattice (koshi) & glowing shoji
  addBox(g, 14.2, 2.2, 0.25, MAT.shoji, 0, 1.0, 3.8);
  for (let lx = -6.0; lx <= 6.0; lx += 1.5) {
    addBox(g, 0.24, 2.4, 0.34, MAT.cedarDark, lx, 0.9, 3.85);
  }
  // Indigo noren shop curtains across front eaves
  addBox(g, 16.4, 0.28, 2.4, MAT.kawara, 0, 3.75, 4.6);
  for (const nx of [-4.2, -1.4, 1.4, 4.2]) {
    addBox(g, 2.1, 1.3, 0.12, MAT.indigo, nx, 2.45, 5.5);
  }
  // Upper shoji windows
  for (const wx of [-4.4, 0, 4.4]) {
    addBox(g, 2.6, 1.5, 0.22, MAT.shoji, wx, 4.7, 3.4);
  }
  addJapaneseRoof(g, 16.0, 10.8, 3.2, MAT.kawara, 0, 6.95, -1.5);
  // Rear garden wall & pine
  addBox(g, 18.0, 2.0, 0.5, MAT.plasterWarm, 0, 0.35, -8.8);
  addToroProp(g, -6.5, 0.35, 6.8, 0.85);
  addSakuraTree(g, 6.2, 0.35, 6.6, 0.85);
  return g;
}

/** 2. Corner Tea & Silk Machiya (Residential 3x3). */
function buildMachiyaCorner() {
  const g = new THREE.Group();
  g.name = 'edo-machiya-corner';
  addBox(g, 19.6, 0.35, 19.6, MAT.gravel, 0, 0, 0);
  // L-shaped merchant townhouse
  addBox(g, 14.8, 3.5, 8.6, MAT.cedarDark, -1.2, 0.35, -3.2);
  addBox(g, 7.6, 3.5, 10.2, MAT.cedarDark, 4.8, 0.35, 1.8);
  addBox(g, 14.2, 2.9, 8.0, MAT.plasterWarm, -1.2, 3.85, -3.2);
  addBox(g, 7.2, 2.9, 9.6, MAT.plasterWarm, 4.8, 3.85, 1.8);
  // Crimson noren curtains & glowing lanterns
  for (const nx of [-5.2, -2.6, 0.0]) {
    addBox(g, 2.0, 1.25, 0.12, MAT.vermilion, nx, 2.2, 1.4);
  }
  addBox(g, 13.4, 1.9, 0.2, MAT.shoji, -1.2, 1.1, 1.2);
  addBox(g, 0.2, 1.9, 8.2, MAT.shoji, 0.9, 1.1, 2.4);
  addJapaneseRoof(g, 15.2, 9.0, 2.9, MAT.kawara, -1.2, 6.75, -3.2);
  addJapaneseRoof(g, 8.0, 10.4, 2.7, MAT.kawara, 4.8, 6.75, 1.8);
  // Front courtyard garden
  addBox(g, 7.6, 0.2, 5.2, MAT.moss, -4.6, 0.35, 5.6);
  addSakuraTree(g, -5.0, 0.55, 5.6, 0.95);
  addToroProp(g, -1.4, 0.35, 6.8, 0.9);
  return g;
}

/** 3. Samurai Yashiki Estate (Residential 4x4). */
function buildSamuraiYashiki() {
  const g = new THREE.Group();
  g.name = 'edo-samurai-yashiki';
  addBox(g, 26.8, 0.4, 26.8, MAT.gravel, 0, 0, 0);
  // Perimeter white plaster walls with dark kawara coping
  addBox(g, 25.4, 2.8, 0.7, MAT.plaster, 0, 0.4, -12.4);
  addBox(g, 0.7, 2.8, 24.8, MAT.plaster, -12.4, 0.4, 0);
  addBox(g, 0.7, 2.8, 24.8, MAT.plaster, 12.4, 0.4, 0);
  addBox(g, 9.0, 2.8, 0.7, MAT.plaster, -8.0, 0.4, 12.4);
  addBox(g, 9.0, 2.8, 0.7, MAT.plaster, 8.0, 0.4, 12.4);
  // Nagayamon formal gatehouse
  addBox(g, 8.4, 3.8, 3.2, MAT.cedarDark, 0, 0.4, 11.4);
  addBox(g, 3.4, 3.0, 3.4, MAT.hinoki, 0, 0.4, 11.4);
  addJapaneseRoof(g, 9.4, 4.0, 2.1, MAT.kawara, 0, 4.2, 11.4);
  // Main noble residence with engawa veranda
  addBox(g, 17.6, 4.2, 9.8, MAT.plaster, -1.6, 0.4, -4.6);
  addBox(g, 18.4, 0.5, 2.0, MAT.hinoki, -1.6, 0.4, 1.0);
  addBox(g, 15.8, 2.6, 0.2, MAT.shoji, -1.6, 1.2, 0.35);
  addBox(g, 12.2, 3.2, 7.2, MAT.plaster, -1.6, 4.6, -4.8);
  addJapaneseRoof(g, 18.6, 11.0, 3.0, MAT.kawara, -1.6, 4.5, -4.6);
  addJapaneseRoof(g, 13.0, 8.0, 2.8, MAT.kawara, -1.6, 7.8, -4.8);
  // Koi pond & sakura garden
  addBox(g, 7.8, 0.25, 6.2, MAT.stone, 6.8, 0.4, 5.0);
  addBox(g, 6.8, 0.14, 5.2, MAT.water, 6.8, 0.58, 5.0);
  addSakuraTree(g, -7.8, 0.4, 6.2, 1.15);
  addSakuraTree(g, 8.5, 0.4, -6.5, 1.0);
  addToroProp(g, 2.4, 0.4, 5.4, 0.95);
  return g;
}

/** 4. Nagaya Artisan Rowhouse (Residential 3x3). */
function buildNagayaRowhouse() {
  const g = new THREE.Group();
  g.name = 'edo-nagaya-rowhouse';
  addBox(g, 19.6, 0.35, 19.6, MAT.gravel, 0, 0, 0);
  // Two parallel wooden rowhouses facing a shared courtyard
  for (const rz of [-5.2, 5.2]) {
    addBox(g, 17.6, 3.4, 5.6, MAT.cedar, 0, 0.35, rz);
    addBox(g, 16.0, 2.1, 0.2, MAT.shoji, 0, 0.9, rz > 0 ? rz - 2.85 : rz + 2.85);
    addJapaneseRoof(g, 18.2, 6.2, 2.3, MAT.kawara, 0, 3.75, rz);
  }
  // Shared courtyard well
  addBox(g, 2.0, 1.1, 2.0, MAT.cedarDark, 0, 0.35, 0);
  addBox(g, 1.5, 0.2, 1.5, MAT.water, 0, 1.32, 0);
  addCyl(g, 0.1, 0.1, 2.2, MAT.cedar, -0.85, 1.45, 0, 6);
  addCyl(g, 0.1, 0.1, 2.2, MAT.cedar, 0.85, 1.45, 0, 6);
  addJapaneseRoof(g, 2.4, 2.2, 1.0, MAT.kawara, 0, 3.55, 0);
  return g;
}

/** 5. Edo Castle Tenshukaku (gov_city_hall). */
function buildEdoCastle() {
  const g = new THREE.Group();
  g.name = 'edo-castle-tenshukaku';
  // Broad moat terrace
  addBox(g, 34.0, 0.6, 34.0, MAT.stoneDark, 0, 0, 0);
  // Battered Ishigaki stone foundation (4-sided tapered frustum)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(11.8, 15.2, 6.8, 4).rotateY(Math.PI / 4), MAT.stone);
  base.position.set(0, 0.6 + 3.4, 0);
  g.add(base);
  // 5 ascending Tenshukaku tiers
  const tiers = [
    { w: 15.6, d: 13.6, h: 3.4, rh: 2.3 },
    { w: 13.0, d: 11.2, h: 3.0, rh: 2.1 },
    { w: 10.6, d: 9.2, h: 2.8, rh: 1.9 },
    { w: 8.4, d: 7.4, h: 2.5, rh: 1.7 },
    { w: 6.4, d: 5.6, h: 2.6, rh: 2.4 },
  ];
  let y = 7.4;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    addBox(g, t.w, t.h, t.d, MAT.plaster, 0, y, 0);
    // Dark timber horizontal band & windows
    addBox(g, t.w + 0.16, 0.42, t.d + 0.16, MAT.cedarDark, 0, y + 0.2, 0);
    addBox(g, t.w * 0.72, t.h * 0.42, t.d + 0.18, MAT.shoji, 0, y + t.h * 0.34, 0);
    addBox(g, t.w + 0.18, t.h * 0.42, t.d * 0.72, MAT.shoji, 0, y + t.h * 0.34, 0);
    addJapaneseRoof(g, t.w + 1.2, t.d + 1.2, t.rh, MAT.kawara, 0, y + t.h, 0);
    y += t.h + t.rh * 0.45;
  }
  // Twin golden Shachihoko roof finials on the top ridge
  const topY = y + 1.3;
  addCyl(g, 0.18, 0.42, 1.8, MAT.gold, -2.0, topY, 0, 8);
  addCyl(g, 0.18, 0.42, 1.8, MAT.gold, 2.0, topY, 0, 8);
  // Corner sakura trees
  addSakuraTree(g, -13.5, 0.6, 13.0, 1.25);
  addSakuraTree(g, 13.5, 0.6, 13.0, 1.25);
  return g;
}

/** 6. Shinto Shrine with Vermilion Torii Gate (tour_museum). */
function buildToriiShrine() {
  const g = new THREE.Group();
  g.name = 'edo-torii-shrine';
  addBox(g, 24.0, 0.4, 24.0, MAT.gravel, 0, 0, 0);
  // Stone-paved sando walkway
  addBox(g, 4.4, 0.14, 21.0, MAT.stone, 0, 0.4, 0);
  // Iconic Vermilion Torii Gate in front (+Z)
  addCyl(g, 0.42, 0.52, 7.2, MAT.vermilion, -3.4, 0.4, 8.2, 10);
  addCyl(g, 0.42, 0.52, 7.2, MAT.vermilion, 3.4, 0.4, 8.2, 10);
  addBox(g, 1.1, 0.9, 1.1, MAT.stoneDark, -3.4, 0.4, 8.2);
  addBox(g, 1.1, 0.9, 1.1, MAT.stoneDark, 3.4, 0.4, 8.2);
  addBox(g, 9.6, 0.55, 0.68, MAT.vermilion, 0, 5.8, 8.2);
  addBox(g, 11.4, 0.72, 0.95, MAT.vermilion, 0, 7.3, 8.2);
  addBox(g, 11.8, 0.35, 1.05, MAT.lacquer, 0, 8.0, 8.2);
  addBox(g, 1.0, 1.3, 0.25, MAT.gold, 0, 6.1, 8.2);
  // Haiden (worship hall) with green patinated copper roof
  addBox(g, 14.0, 0.8, 9.4, MAT.stone, 0, 0.4, -4.6);
  addBox(g, 12.6, 4.2, 8.0, MAT.vermilion, 0, 1.2, -4.6);
  addBox(g, 11.2, 3.0, 8.15, MAT.plaster, 0, 1.8, -4.6);
  addBox(g, 4.0, 2.8, 0.3, MAT.hinoki, 0, 1.2, -0.5);
  addJapaneseRoof(g, 14.2, 9.6, 3.6, MAT.copperGreen, 0, 5.4, -4.6);
  // Stone Toro lanterns & sakura
  addToroProp(g, -3.8, 0.4, 2.5, 1.05);
  addToroProp(g, 3.8, 0.4, 2.5, 1.05);
  addSakuraTree(g, -8.8, 0.4, 4.5, 1.15);
  addSakuraTree(g, 8.8, 0.4, 4.5, 1.15);
  return g;
}

/** 7. Five-Story Buddhist Pagoda (tour_landmark). */
function buildFiveStoryPagoda() {
  const g = new THREE.Group();
  g.name = 'edo-five-story-pagoda';
  addBox(g, 20.0, 0.5, 20.0, MAT.gravel, 0, 0, 0);
  addBox(g, 13.6, 1.4, 13.6, MAT.stone, 0, 0.5, 0);
  let y = 1.9;
  for (let i = 0; i < 5; i++) {
    const w = 8.4 - i * 1.05;
    const h = 2.6 - i * 0.14;
    addBox(g, w, h, w, MAT.vermilion, 0, y, 0);
    addBox(g, w * 0.72, h * 0.65, w + 0.14, MAT.plaster, 0, y + h * 0.18, 0);
    addBox(g, w + 0.14, h * 0.65, w * 0.72, MAT.plaster, 0, y + h * 0.18, 0);
    addJapaneseRoof(g, w + 1.9, w + 1.9, 1.55, MAT.kawara, 0, y + h, 0);
    y += h + 0.95;
  }
  // Gilded Sorin finial spire
  addCyl(g, 0.12, 0.34, 5.2, MAT.gold, 0, y + 0.5, 0, 8);
  for (let r = 0; r < 4; r++) {
    addCyl(g, 0.55 - r * 0.08, 0.55 - r * 0.08, 0.16, MAT.gold, 0, y + 1.4 + r * 0.65, 0, 10);
  }
  addToroProp(g, -7.2, 0.5, 7.2, 1.0);
  addToroProp(g, 7.2, 0.5, 7.2, 1.0);
  return g;
}

/** 8. Sentō Traditional Bathhouse (health_hospital). */
function buildSentoBathhouse() {
  const g = new THREE.Group();
  g.name = 'edo-sento-bathhouse';
  addBox(g, 24.0, 0.4, 20.0, MAT.gravel, 0, 0, 0);
  // Main wooden bath hall
  addBox(g, 17.6, 5.2, 12.2, MAT.plasterWarm, 0, 0.4, -1.6);
  addBox(g, 18.0, 2.2, 12.6, MAT.cedar, 0, 0.4, -1.6);
  addJapaneseRoof(g, 18.8, 13.4, 3.8, MAT.kawara, 0, 5.6, -1.6);
  // Front karahafu entrance portico with indigo Yu noren
  addBox(g, 7.6, 3.8, 3.8, MAT.hinoki, 0, 0.4, 5.8);
  addBox(g, 4.6, 1.8, 0.15, MAT.indigo, 0, 1.8, 7.75);
  addJapaneseRoof(g, 8.6, 4.4, 2.2, MAT.kawara, 0, 4.2, 5.8);
  // Tall wood-fired boiler chimney at rear
  addCyl(g, 0.65, 0.95, 13.5, MAT.stoneDark, 6.8, 0.4, -6.8, 8);
  addCyl(g, 0.85, 0.7, 0.5, MAT.kawara, 6.8, 13.9, -6.8, 8);
  addToroProp(g, -5.2, 0.4, 7.8, 0.95);
  addToroProp(g, 5.2, 0.4, 7.8, 0.95);
  return g;
}

/** 9. Edo Ichiba Covered Merchant Market (tour_stadium). */
function buildIchibaMarket() {
  const g = new THREE.Group();
  g.name = 'edo-ichiba-market';
  addBox(g, 28.0, 0.4, 24.0, MAT.stone, 0, 0, 0);
  // Central main market hall
  addBox(g, 14.0, 4.4, 8.8, MAT.cedar, 0, 0.4, -4.6);
  addBox(g, 13.0, 2.4, 0.2, MAT.shoji, 0, 1.4, -0.1);
  addJapaneseRoof(g, 15.6, 10.0, 3.4, MAT.kawara, 0, 4.8, -4.6);
  // Flanking merchant stalls with colorful noren awnings
  const stallMats = [MAT.indigo, MAT.vermilion, MAT.ochre];
  for (let i = 0; i < 3; i++) {
    const sx = -8.2 + i * 8.2;
    addBox(g, 6.2, 2.8, 4.6, MAT.hinoki, sx, 0.4, 5.8);
    addBox(g, 5.8, 1.1, 0.14, stallMats[i], sx, 1.9, 8.15);
    addJapaneseRoof(g, 6.8, 5.2, 1.7, MAT.kawara, sx, 3.2, 5.8);
    // Straw rice bales (tawara) stacked beside stalls
    addCyl(g, 0.45, 0.45, 1.1, MAT.straw, sx - 2.2, 0.4, 9.0, 8);
    addCyl(g, 0.45, 0.45, 1.1, MAT.straw, sx - 1.2, 0.4, 9.0, 8);
  }
  return g;
}

/** 10. Hinomi-yagura Fire Watchtower & Hikeshi Station (fire_station). */
function buildFireWatchtower() {
  const g = new THREE.Group();
  g.name = 'edo-fire-watchtower';
  addBox(g, 18.0, 0.4, 18.0, MAT.gravel, 0, 0, 0);
  // Hikeshi fire brigade hall
  addBox(g, 12.6, 3.8, 7.6, MAT.cedarDark, -1.6, 0.4, -2.2);
  addBox(g, 11.4, 2.0, 0.2, MAT.shoji, -1.6, 1.2, 1.65);
  addJapaneseRoof(g, 13.6, 8.6, 2.6, MAT.kawara, -1.6, 4.2, -2.2);
  // Tall tapered wooden Hinomi-yagura watchtower
  const tx = 5.4, tz = 3.2;
  addBox(g, 4.2, 1.2, 4.2, MAT.stone, tx, 0.4, tz);
  for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 13.2, 6), MAT.cedarDark);
    leg.position.set(tx + dx * 0.82, 1.6 + 6.6, tz + dz * 0.82);
    g.add(leg);
  }
  // Cross bracing & viewing gallery
  addBox(g, 3.4, 0.35, 3.4, MAT.cedar, tx, 8.2, tz);
  addBox(g, 3.8, 1.0, 3.8, MAT.vermilion, tx, 14.4, tz);
  // Bronze alarm bell (hansho)
  addCyl(g, 0.25, 0.42, 0.75, MAT.gold, tx, 15.6, tz, 8);
  addJapaneseRoof(g, 4.8, 4.8, 1.9, MAT.kawara, tx, 16.6, tz);
  return g;
}

/** 11. Kabuki-za Edo Theater (tour_arena / art_gallery). */
function buildKabukiTheater() {
  const g = new THREE.Group();
  g.name = 'edo-kabuki-theater';
  addBox(g, 26.0, 0.4, 24.0, MAT.gravel, 0, 0, 0);
  addBox(g, 21.0, 6.2, 16.0, MAT.plaster, 0, 0.4, -1.5);
  addBox(g, 21.4, 2.8, 16.4, MAT.cedarDark, 0, 0.4, -1.5);
  addJapaneseRoof(g, 22.8, 17.4, 4.2, MAT.kawara, 0, 6.6, -1.5);
  // Iconic Kabuki Yagura drum tower on the front roof
  addBox(g, 4.6, 3.2, 4.6, MAT.vermilion, 0, 8.6, 5.2);
  addBox(g, 4.8, 1.1, 4.8, MAT.indigo, 0, 9.6, 5.2);
  addJapaneseRoof(g, 5.4, 5.4, 1.6, MAT.kawara, 0, 11.8, 5.2);
  // Colorful nobori banners along front
  const bannerMats = [MAT.vermilion, MAT.gold, MAT.indigo, MAT.vermilion, MAT.gold];
  for (let i = 0; i < 5; i++) {
    const bx = -8.0 + i * 4.0;
    addCyl(g, 0.08, 0.09, 5.8, MAT.bamboo, bx, 0.4, 8.8, 6);
    addBox(g, 1.2, 3.6, 0.1, bannerMats[i], bx + 0.65, 2.4, 8.8);
  }
  return g;
}

/** 12. Chaya Teahouse Pavilion (park_plaza). */
function buildChayaTeahouse() {
  const g = new THREE.Group();
  g.name = 'edo-chaya-teahouse';
  addBox(g, 18.0, 0.35, 18.0, MAT.moss, 0, 0, 0);
  addBox(g, 12.0, 0.25, 8.0, MAT.water, 0, 0.25, 3.4);
  // Teahouse on timber stilts over pond edge
  addBox(g, 10.6, 0.5, 7.6, MAT.hinoki, 0, 0.6, -2.6);
  addBox(g, 9.2, 3.4, 6.2, MAT.plasterWarm, 0, 1.1, -2.6);
  addBox(g, 8.0, 2.4, 0.18, MAT.shoji, 0, 1.5, 0.55);
  addJapaneseRoof(g, 11.4, 8.4, 2.6, MAT.kawara, 0, 4.5, -2.6);
  // Crimson umbrellas / benches
  addBox(g, 2.6, 0.5, 1.2, MAT.vermilion, -5.2, 0.35, 5.2);
  addSakuraTree(g, 6.2, 0.35, 5.4, 1.0);
  addToroProp(g, -6.2, 0.35, -5.0, 0.95);
  return g;
}

/** 13. Kura White-Plaster Storehouse (gov_tax_office). */
function buildKuraStorehouse() {
  const g = new THREE.Group();
  g.name = 'edo-kura-storehouse';
  addBox(g, 18.0, 0.4, 18.0, MAT.gravel, 0, 0, 0);
  addBox(g, 12.6, 1.0, 10.2, MAT.stone, 0, 0.4, 0);
  // Lower dark namako-kabe tile plinth & thick white plaster upper walls
  addBox(g, 12.0, 2.4, 9.6, MAT.lacquer, 0, 1.4, 0);
  addBox(g, 11.8, 4.2, 9.4, MAT.plaster, 0, 3.8, 0);
  // Heavy iron-bound kura doors
  addBox(g, 3.2, 3.4, 0.35, MAT.lacquer, 0, 1.4, 4.85);
  addBox(g, 3.6, 0.35, 0.4, MAT.gold, 0, 4.8, 4.85);
  addJapaneseRoof(g, 13.4, 11.0, 3.4, MAT.kawara, 0, 8.0, 0);
  return g;
}

/** 14. Terakoya School & Dojo (edu_elementary / edu_university). */
function buildTerakoyaSchool() {
  const g = new THREE.Group();
  g.name = 'edo-terakoya-school';
  addBox(g, 22.0, 0.4, 20.0, MAT.gravel, 0, 0, 0);
  addBox(g, 16.4, 4.0, 9.6, MAT.plaster, 0, 0.4, -2.2);
  addBox(g, 17.2, 0.55, 2.2, MAT.hinoki, 0, 0.4, 3.4);
  addBox(g, 14.4, 2.5, 0.2, MAT.shoji, 0, 1.2, 2.65);
  addJapaneseRoof(g, 18.0, 11.2, 3.4, MAT.kawara, 0, 4.4, -2.2);
  // Bamboo grove on the flank
  for (let i = 0; i < 6; i++) {
    addCyl(g, 0.14, 0.18, 5.2 + (i % 2) * 1.1, MAT.bamboo, -8.2 + (i % 3) * 0.9, 0.4, 5.2 + Math.floor(i / 3) * 1.2, 6);
  }
  addToroProp(g, 6.8, 0.4, 6.2, 0.95);
  return g;
}

/** 15. Tamagawa Jōsui Timber Well & Water Cistern (waterworksModels.pump / tower). */
function buildEdoWellCistern() {
  const g = new THREE.Group();
  g.name = 'edo-well-cistern';
  addBox(g, 16.0, 0.4, 16.0, MAT.stone, 0, 0, 0);
  // Stone-lined water basin
  addBox(g, 8.6, 1.6, 8.6, MAT.stoneDark, 0, 0.4, 0);
  addBox(g, 7.2, 0.25, 7.2, MAT.water, 0, 1.82, 0);
  // Timber canopy & hoist beam
  for (const [px, pz] of [[-3.8, -3.8], [3.8, -3.8], [-3.8, 3.8], [3.8, 3.8]]) {
    addCyl(g, 0.24, 0.28, 4.8, MAT.cedar, px, 2.0, pz, 8);
  }
  addBox(g, 8.2, 0.35, 0.35, MAT.hinoki, 0, 5.6, 0);
  addCyl(g, 0.45, 0.38, 0.75, MAT.hinoki, 0, 3.0, 0, 8);
  addJapaneseRoof(g, 9.6, 9.6, 2.8, MAT.kawara, 0, 6.8, 0);
  return g;
}

/** 16. Sakura & Bamboo Park Garden with Drum Bridge (park). */
function buildSakuraGarden() {
  const g = new THREE.Group();
  g.name = 'edo-sakura-garden';
  addBox(g, 18.0, 0.3, 18.0, MAT.moss, 0, 0, 0);
  // Pond
  addBox(g, 11.4, 0.18, 9.2, MAT.water, 0, 0.24, 0);
  // Curved vermilion taikobashi drum bridge
  addBox(g, 2.8, 0.35, 11.6, MAT.vermilion, 0, 0.85, 0);
  addBox(g, 0.25, 0.9, 11.6, MAT.vermilion, -1.35, 1.2, 0);
  addBox(g, 0.25, 0.9, 11.6, MAT.vermilion, 1.35, 1.2, 0);
  addSakuraTree(g, -6.2, 0.3, -5.8, 1.1);
  addSakuraTree(g, 6.2, 0.3, 5.8, 1.15);
  addToroProp(g, 5.8, 0.3, -5.6, 1.0);
  for (let i = 0; i < 5; i++) {
    addCyl(g, 0.14, 0.17, 4.8 + (i % 2), MAT.bamboo, -6.8 + i * 0.55, 0.3, 5.8, 6);
  }
  return g;
}

/** 17. Kago Palanquin (Vehicle, nose +X, base Y=0). */
function buildKagoPalanquin() {
  const g = new THREE.Group();
  g.name = 'edo-kago-palanquin';
  // Long cedar carrying pole (+X)
  addBox(g, 4.4, 0.14, 0.16, MAT.hinoki, 0, 1.55, 0);
  // Lacquered & woven bamboo litter cabin
  addBox(g, 1.55, 0.18, 1.05, MAT.lacquer, 0, 0.45, 0);
  addBox(g, 1.35, 0.92, 0.95, MAT.straw, 0, 0.63, 0);
  addBox(g, 1.48, 0.22, 1.08, MAT.vermilion, 0, 1.42, 0);
  // Indigo side curtains
  addBox(g, 0.95, 0.65, 1.02, MAT.indigo, 0, 0.78, 0);
  // Front & rear bearers (stylized low-poly figures in indigo happi coats)
  for (const bx of [1.75, -1.75]) {
    addCyl(g, 0.16, 0.18, 0.75, MAT.indigo, bx, 0.0, 0, 7);
    addBox(g, 0.34, 0.62, 0.44, MAT.indigo, bx, 0.75, 0);
    addCyl(g, 0.16, 0.16, 0.30, MAT.plasterWarm, bx, 1.38, 0, 8);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.16, 8), MAT.straw);
    hat.position.set(bx, 1.72, 0);
    g.add(hat);
  }
  return g;
}

/** 18. Daihachiguruma Wooden Handcart (Vehicle, nose +X, wheels Y=0). */
function buildDaihachiguruma() {
  const g = new THREE.Group();
  g.name = 'edo-daihachiguruma';
  addWheel(g, 0.62, 0.12, -0.1, 0, 0.72);
  addWheel(g, 0.62, 0.12, -0.1, 0, -0.72);
  addBox(g, 2.3, 0.14, 1.28, MAT.cedar, -0.1, 0.62, 0);
  // Pulling shafts extending forward (+X)
  addBox(g, 1.4, 0.1, 0.1, MAT.hinoki, 1.6, 0.72, 0.48);
  addBox(g, 1.4, 0.1, 0.1, MAT.hinoki, 1.6, 0.72, -0.48);
  // Stacked straw rice bales (tawara)
  for (const rx of [-0.65, 0.15]) {
    const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.05, 8).rotateX(Math.PI / 2), MAT.straw);
    bale.position.set(rx, 1.06, 0);
    g.add(bale);
  }
  const topBale = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.30, 1.05, 8).rotateX(Math.PI / 2), MAT.straw);
  topBale.position.set(-0.25, 1.56, 0);
  g.add(topBale);
  return g;
}

/** 19. Gissha Noble Ox-Drawn Carriage (Vehicle, nose +X, wheels Y=0). */
function buildGisshaOxcart() {
  const g = new THREE.Group();
  g.name = 'edo-gissha-oxcart';
  addWheel(g, 0.78, 0.14, -0.85, 0, 0.92);
  addWheel(g, 0.78, 0.14, -0.85, 0, -0.92);
  // Lacquered noble carriage cabin
  addBox(g, 2.2, 1.25, 1.48, MAT.lacquer, -0.85, 0.78, 0);
  addBox(g, 1.9, 0.85, 1.54, MAT.indigo, -0.85, 0.95, 0);
  addBox(g, 2.55, 0.24, 1.72, MAT.vermilion, -0.85, 2.02, 0);
  addBox(g, 2.35, 0.22, 1.56, MAT.kawara, -0.85, 2.24, 0);
  // Shafts & dark ox in front (+X)
  addBox(g, 2.1, 0.10, 0.10, MAT.cedar, 1.05, 0.82, 0.52);
  addBox(g, 2.1, 0.10, 0.10, MAT.cedar, 1.05, 0.82, -0.52);
  addBox(g, 1.45, 0.82, 0.72, MAT.oxHide, 1.65, 0.65, 0);
  addBox(g, 0.48, 0.48, 0.44, MAT.oxHide, 2.52, 0.96, 0);
  for (const [lx, lz] of [[1.15, 0.25], [1.15, -0.25], [2.1, 0.25], [2.1, -0.25]]) {
    addBox(g, 0.16, 0.68, 0.16, MAT.oxHide, lx, 0, lz);
  }
  return g;
}

/** 20. Jinrikisha Rickshaw (Vehicle, nose +X, wheels Y=0). */
function buildJinrikisha() {
  const g = new THREE.Group();
  g.name = 'edo-jinrikisha';
  addWheel(g, 0.64, 0.10, -0.35, 0, 0.68);
  addWheel(g, 0.64, 0.10, -0.35, 0, -0.68);
  addBox(g, 1.15, 0.55, 1.02, MAT.lacquer, -0.35, 0.58, 0);
  addBox(g, 0.95, 0.88, 1.06, MAT.vermilion, -0.55, 1.05, 0);
  // Folding dark hood
  addBox(g, 1.15, 0.22, 1.12, MAT.lacquer, -0.45, 1.88, 0);
  // Pulling shafts (+X)
  addBox(g, 1.65, 0.08, 0.08, MAT.hinoki, 0.95, 0.72, 0.42);
  addBox(g, 1.65, 0.08, 0.08, MAT.hinoki, 0.95, 0.72, -0.42);
  return g;
}

/** 21. Wasen / Sampan Wooden Riverboat (Boat, bow +X, waterline Y=0). */
function buildWasenSampan() {
  const g = new THREE.Group();
  g.name = 'edo-wasen-sampan';
  addBox(g, 7.6, 0.85, 2.2, MAT.cedar, 0, 0, 0);
  addBox(g, 7.8, 0.18, 2.34, MAT.hinoki, 0, 0.78, 0);
  // Upturned pointed cedar prow (+X)
  const prow = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.6, 5).rotateZ(-Math.PI / 2.3), MAT.cedar);
  prow.position.set(4.7, 0.68, 0);
  g.add(prow);
  // Woven bamboo cabin canopy
  addBox(g, 2.8, 1.25, 1.75, MAT.straw, -0.6, 0.9, 0);
  addBox(g, 3.0, 0.18, 1.9, MAT.cedarDark, -0.6, 2.1, 0);
  // Glowing paper lantern at bow
  addCyl(g, 0.2, 0.2, 0.45, MAT.lanternGlow, 3.6, 1.3, 0, 8);
  return g;
}

/** 22. Sengokubune Coastal Merchant Junk (Boat, bow +X, waterline Y=0). */
function buildSengokubune() {
  const g = new THREE.Group();
  g.name = 'edo-sengokubune';
  addBox(g, 11.4, 1.4, 3.6, MAT.cedar, 0, 0, 0);
  addBox(g, 11.8, 0.25, 3.8, MAT.hinoki, 0, 1.25, 0);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.55, 3.4, 5).rotateZ(-Math.PI / 2.3), MAT.cedar);
  bow.position.set(6.8, 1.15, 0);
  g.add(bow);
  // High stern cabin
  addBox(g, 3.2, 1.5, 3.1, MAT.cedarDark, -3.6, 1.45, 0);
  addBox(g, 3.4, 0.25, 3.3, MAT.vermilion, -3.6, 2.95, 0);
  // Tall mast & broad ribbed white square sail with indigo mon stripe
  addCyl(g, 0.16, 0.22, 8.2, MAT.hinoki, 0.8, 1.4, 0, 8);
  addBox(g, 0.2, 0.2, 6.8, MAT.cedarDark, 1.0, 8.2, 0);
  addBox(g, 0.14, 5.2, 6.2, MAT.sail, 1.15, 3.1, 0);
  addBox(g, 0.18, 0.75, 6.24, MAT.indigo, 1.16, 5.4, 0);
  return g;
}

/** 23. Standalone Tōrō Stone Street Lantern (Street Furniture GLB). */
function buildToroLantern() {
  const g = new THREE.Group();
  g.name = 'edo-toro-lantern';
  addToroProp(g, 0, 0, 0, 1.0);
  return g;
}

async function exportGlb(group, filename) {
  const exporter = new GLTFExporter();
  const buf = await exporter.parseAsync(group, { binary: true });
  const outPath = path.join(OUT_DIR, filename);
  await writeFile(outPath, new Uint8Array(buf));
  console.log(`Built ${path.relative(process.cwd(), outPath)} (${buf.byteLength} bytes)`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  await exportGlb(buildMachiyaTownhouse(), 'machiya-townhouse.glb');
  await exportGlb(buildMachiyaCorner(), 'machiya-corner.glb');
  await exportGlb(buildSamuraiYashiki(), 'samurai-yashiki.glb');
  await exportGlb(buildNagayaRowhouse(), 'nagaya-rowhouse.glb');
  await exportGlb(buildEdoCastle(), 'edo-castle.glb');
  await exportGlb(buildToriiShrine(), 'torii-shrine.glb');
  await exportGlb(buildFiveStoryPagoda(), 'five-story-pagoda.glb');
  await exportGlb(buildSentoBathhouse(), 'sento-bathhouse.glb');
  await exportGlb(buildIchibaMarket(), 'ichiba-market.glb');
  await exportGlb(buildFireWatchtower(), 'fire-watchtower.glb');
  await exportGlb(buildKabukiTheater(), 'kabuki-theater.glb');
  await exportGlb(buildChayaTeahouse(), 'chaya-teahouse.glb');
  await exportGlb(buildKuraStorehouse(), 'kura-storehouse.glb');
  await exportGlb(buildTerakoyaSchool(), 'terakoya-school.glb');
  await exportGlb(buildEdoWellCistern(), 'edo-well-cistern.glb');
  await exportGlb(buildSakuraGarden(), 'sakura-garden.glb');
  await exportGlb(buildKagoPalanquin(), 'kago-palanquin.glb');
  await exportGlb(buildDaihachiguruma(), 'daihachiguruma.glb');
  await exportGlb(buildGisshaOxcart(), 'gissha-oxcart.glb');
  await exportGlb(buildJinrikisha(), 'jinrikisha.glb');
  await exportGlb(buildWasenSampan(), 'wasen-sampan.glb');
  await exportGlb(buildSengokubune(), 'sengokubune.glb');
  await exportGlb(buildToroLantern(), 'toro-lantern.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
