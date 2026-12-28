#!/usr/bin/env node
// Generates the 26 low-poly GLB models for the Cyberpunk 2099 culture DLC.
// Usage: node scripts/build-cyberpunk-models.mjs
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

const OUT_DIR = path.resolve('dlc/cyberpunk-2099/models');

function neon(color, intensity = 1.6, base) {
  return new THREE.MeshStandardMaterial({
    color: base ?? color,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    roughness: 0.3,
    metalness: 0.1,
  });
}

const MAT = {
  obsidian: new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.42, metalness: 0.55 }),
  slate: new THREE.MeshStandardMaterial({ color: 0x2a303b, roughness: 0.62, metalness: 0.35 }),
  gunmetal: new THREE.MeshStandardMaterial({ color: 0x3b424e, roughness: 0.48, metalness: 0.7 }),
  graphite: new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.7, metalness: 0.3 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xc9d2dc, roughness: 0.18, metalness: 0.95 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x7d8794, roughness: 0.35, metalness: 0.85 }),
  white: new THREE.MeshStandardMaterial({ color: 0xe4e9ef, roughness: 0.5, metalness: 0.25 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0d1a26, roughness: 0.12, metalness: 0.6 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.95, metalness: 0.02 }),
  pavement: new THREE.MeshStandardMaterial({ color: 0x2b2f37, roughness: 0.88, metalness: 0.08 }),
  plaza: new THREE.MeshStandardMaterial({ color: 0x363b45, roughness: 0.8, metalness: 0.12 }),
  darkLawn: new THREE.MeshStandardMaterial({ color: 0x1f3a33, roughness: 0.92, metalness: 0.0 }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x2c313a, roughness: 0.6, metalness: 0.5 }),
  red: new THREE.MeshStandardMaterial({ color: 0x9c1f2c, roughness: 0.45, metalness: 0.4 }),
  navy: new THREE.MeshStandardMaterial({ color: 0x16233d, roughness: 0.45, metalness: 0.45 }),
  cabYellow: new THREE.MeshStandardMaterial({ color: 0xd9a21b, roughness: 0.42, metalness: 0.35 }),
  cyan: neon(0x19e6ff, 1.9),
  cyanSoft: neon(0x19e6ff, 1.1),
  magenta: neon(0xff2bd6, 1.9),
  amber: neon(0xffb020, 1.8),
  violet: neon(0x9b5cff, 1.8),
  emerald: neon(0x2dff9a, 1.7),
  redNeon: neon(0xff3048, 1.9),
  blueNeon: neon(0x3d7bff, 1.9),
  whiteGlow: neon(0xdff8ff, 1.5),
  holoCyan: new THREE.MeshStandardMaterial({
    color: 0x7ff4ff, emissive: new THREE.Color(0x19e6ff), emissiveIntensity: 1.4,
    roughness: 0.2, metalness: 0.0, transparent: true, opacity: 0.62,
  }),
  holoMagenta: new THREE.MeshStandardMaterial({
    color: 0xff8aea, emissive: new THREE.Color(0xff2bd6), emissiveIntensity: 1.4,
    roughness: 0.2, metalness: 0.0, transparent: true, opacity: 0.62,
  }),
  holoLeaf: new THREE.MeshStandardMaterial({
    color: 0x8dffd0, emissive: new THREE.Color(0x2dff9a), emissiveIntensity: 1.2,
    roughness: 0.25, metalness: 0.0, transparent: true, opacity: 0.7,
  }),
  pool: neon(0x19c8ff, 0.9, 0x0f6f9c),
};

// ---------------------------------------------------------------------------
// Helpers (box/cylinder y is the BOTTOM of the shape)
// ---------------------------------------------------------------------------

function addBox(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addCyl(g, rTop, rBot, h, mat, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addCone(g, r, h, mat, x = 0, y = 0, z = 0, segs = 8) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addSphere(g, r, mat, x = 0, y = 0, z = 0, wSeg = 12, hSeg = 8) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, wSeg, hSeg), mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Horizontal ring lying flat (torus axis vertical). y is the ring centre. */
function addRing(g, r, tube, mat, x = 0, y = 0, z = 0, segs = 24) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, segs), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Vertical ring facing along Z. */
function addHalo(g, r, tube, mat, x = 0, y = 0, z = 0, segs = 24) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, segs), mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/**
 * Neon window grid on a facade. axis 'z': face at z = face, columns along X centred on center.
 * axis 'x': face at x = face, columns along Z centred on center.
 */
function addNeonWindows(g, center, yStart, face, cols, rows, colStep, rowStep, winW, winH, mats, axis = 'z') {
  const list = Array.isArray(mats) ? mats : [mats];
  for (let r = 0; r < rows; r++) {
    const wy = yStart + r * rowStep;
    for (let c = 0; c < cols; c++) {
      const offset = (c - (cols - 1) / 2) * colStep;
      // Deterministic mix so some windows glow in a second colour and a few stay dark.
      const k = (r * 7 + c * 3 + Math.round(center * 5 + face * 2)) % 9;
      const mat = k === 4 ? MAT.glass : list[(r + c) % list.length === 0 || k % 3 !== 0 ? 0 : Math.min(1, list.length - 1)];
      if (axis === 'z') addBox(g, winW, winH, 0.14, mat, center + offset, wy, face);
      else addBox(g, 0.14, winH, winW, mat, face, wy, center + offset);
    }
  }
}

/** Windows on all four sides of a rectangular tower. */
function addTowerWindows(g, cx, cz, yStart, halfW, halfD, colsX, colsZ, rows, rowStep, winW, winH, mats) {
  for (const s of [-1, 1]) {
    addNeonWindows(g, cx, yStart, cz + s * (halfD + 0.02), colsX, rows, (halfW * 1.6) / Math.max(colsX, 1), rowStep, winW, winH, mats, 'z');
    addNeonWindows(g, cz, yStart, cx + s * (halfW + 0.02), colsZ, rows, (halfD * 1.6) / Math.max(colsZ, 1), rowStep, winW, winH, mats, 'x');
  }
}

/** Vertical neon corner strips on a rectangular tower. */
function addCornerStrips(g, cx, cz, y, h, halfW, halfD, mat) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(g, 0.28, h, 0.28, mat, cx + sx * halfW, y, cz + sz * halfD);
  }
}

function addWheel(g, radius, width, x, z, rimMat = MAT.cyan) {
  const wheel = new THREE.Group();
  wheel.position.set(x, radius, z);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 14), MAT.rubber);
  tire.rotation.x = Math.PI / 2;
  wheel.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.66, radius * 0.66, width + 0.03, 12), MAT.gunmetal);
  rim.rotation.x = Math.PI / 2;
  wheel.add(rim);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.5, radius * 0.08, 6, 14), rimMat);
  ring.position.z = z >= 0 ? width / 2 + 0.02 : -(width / 2 + 0.02);
  wheel.add(ring);
  g.add(wheel);
}

function addHoloLamp(g, x, y, z, scale = 1.0, mat = MAT.cyan) {
  addCyl(g, 0.22 * scale, 0.32 * scale, 0.3 * scale, MAT.obsidian, x, y, z, 8);
  addCyl(g, 0.06 * scale, 0.09 * scale, 3.4 * scale, MAT.gunmetal, x, y + 0.3 * scale, z, 8);
  addBox(g, 0.08 * scale, 2.2 * scale, 0.08 * scale, mat, x + 0.08 * scale, y + 0.8 * scale, z);
  addCyl(g, 0.34 * scale, 0.26 * scale, 0.5 * scale, MAT.whiteGlow, x, y + 3.7 * scale, z, 10);
  addRing(g, 0.55 * scale, 0.05 * scale, mat, x, y + 3.95 * scale, z, 18);
}

function addHoloTree(g, x, y, z, scale = 1.0, leaf = MAT.holoLeaf, trim = MAT.cyan) {
  addCyl(g, 0.5 * scale, 0.7 * scale, 0.3 * scale, MAT.gunmetal, x, y, z, 8);
  addCyl(g, 0.12 * scale, 0.18 * scale, 2.4 * scale, MAT.trunk, x, y + 0.3 * scale, z, 6);
  addCone(g, 1.5 * scale, 2.2 * scale, leaf, x, y + 2.4 * scale, z, 6);
  addCone(g, 1.1 * scale, 1.8 * scale, leaf, x, y + 3.8 * scale, z, 6);
  addRing(g, 1.25 * scale, 0.06 * scale, trim, x, y + 3.3 * scale, z, 16);
}

// ---------------------------------------------------------------------------
// RESIDENTIAL (4)
// ---------------------------------------------------------------------------

/** 1. Capsule Stack: stacked modular sleeping-capsule block with neon cyan pod windows. */
function buildCapsuleStack() {
  const g = new THREE.Group();
  g.name = 'capsule-stack';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  addBox(g, 17.6, 1.6, 12.6, MAT.obsidian, 0, 0.25, -1.6);
  addBox(g, 17.8, 0.18, 12.8, MAT.cyan, 0, 1.85, -1.6);
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    const y = 2.05 + r * 2.3;
    const body = r % 2 === 0 ? MAT.slate : MAT.gunmetal;
    addBox(g, 17.0, 2.1, 12.0, body, 0, y, -1.6);
    // Capsule pods protruding on the front face
    for (let c = 0; c < 6; c++) {
      const px = -7.0 + c * 2.8;
      const pod = addCyl(g, 0.95, 0.95, 1.5, MAT.graphite, px, y + 0.3, 4.6, 12);
      pod.rotation.x = Math.PI / 2;
      const win = addCyl(g, 0.7, 0.7, 0.12, (r + c) % 4 === 0 ? MAT.magenta : MAT.cyan, px, y + 0.3, 5.4, 12);
      win.rotation.x = Math.PI / 2;
    }
    // Side neon strips
    for (const s of [-1, 1]) addBox(g, 0.12, 0.3, 11.0, r % 2 ? MAT.magenta : MAT.cyanSoft, s * 8.55, y + 1.6, -1.6);
  }
  const top = 2.05 + rows * 2.3;
  addBox(g, 17.4, 0.6, 12.4, MAT.obsidian, 0, top, -1.6);
  addBox(g, 17.6, 0.16, 0.3, MAT.magenta, 0, top + 0.6, 4.5);
  addBox(g, 17.6, 0.16, 0.3, MAT.magenta, 0, top + 0.6, -7.7);
  // Rooftop AC units and antenna
  addBox(g, 3.0, 1.2, 2.2, MAT.gunmetal, -5.0, top + 0.6, -3.0);
  addBox(g, 2.2, 1.0, 2.2, MAT.gunmetal, 4.5, top + 0.6, -3.5);
  addCyl(g, 0.08, 0.1, 4.0, MAT.steel, 6.8, top + 0.6, 2.5, 6);
  addSphere(g, 0.22, MAT.redNeon, 6.8, top + 4.7, 2.5, 8, 6);
  // Entrance with holo sign
  addBox(g, 3.2, 2.2, 0.4, MAT.glass, 0, 0.25, 4.75);
  addBox(g, 4.0, 0.5, 0.3, MAT.cyan, 0, 2.6, 4.95);
  return g;
}

/** 2. Neon Arcology Block: massive terraced megastructure with magenta and cyan light bands. */
function buildNeonArcologyBlock() {
  const g = new THREE.Group();
  g.name = 'neon-arcology-block';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  addBox(g, 18.0, 3.0, 17.0, MAT.obsidian, 0, 0.25, 0);
  addBox(g, 18.2, 0.2, 17.2, MAT.magenta, 0, 3.25, 0);
  const tiers = [
    { w: 17.0, d: 16.0, h: 8.0, mat: MAT.slate },
    { w: 14.6, d: 13.6, h: 7.5, mat: MAT.gunmetal },
    { w: 12.0, d: 11.0, h: 7.0, mat: MAT.slate },
    { w: 9.2, d: 8.4, h: 6.0, mat: MAT.gunmetal },
  ];
  let y = 3.45;
  tiers.forEach((t, i) => {
    addBox(g, t.w, t.h, t.d, t.mat, 0, y, 0);
    const rows = Math.floor((t.h - 1.6) / 1.9);
    addTowerWindows(g, 0, 0, y + 0.9, t.w / 2, t.d / 2, 5 - i, 5 - i, rows, 1.9, 1.3, 1.1, i % 2 ? [MAT.magenta, MAT.cyan] : [MAT.cyan, MAT.amber]);
    addBox(g, t.w + 0.3, 0.22, t.d + 0.3, i % 2 ? MAT.cyan : MAT.magenta, 0, y + t.h - 0.22, 0);
    y += t.h;
  });
  addBox(g, 6.0, 1.4, 5.4, MAT.obsidian, 0, y, 0);
  addBox(g, 6.2, 0.2, 5.6, MAT.violet, 0, y + 1.4, 0);
  addCyl(g, 0.1, 0.14, 5.0, MAT.steel, 0, y + 1.6, 0, 6);
  addSphere(g, 0.3, MAT.redNeon, 0, y + 6.7, 0, 8, 6);
  // Corner light columns
  addCornerStrips(g, 0, 0, 3.45, 8.0, 8.5, 8.0, MAT.cyan);
  // Grand entrance
  addBox(g, 4.6, 2.6, 0.5, MAT.cyanSoft, 0, 0.25, 8.55);
  addBox(g, 5.4, 0.4, 1.4, MAT.obsidian, 0, 2.85, 8.9);
  return g;
}

/** 3. Skybridge Hab Tower: twin residential towers linked by glowing skybridges. */
function buildSkybridgeHabTower() {
  const g = new THREE.Group();
  g.name = 'skybridge-hab-tower';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  addBox(g, 18.0, 2.4, 13.0, MAT.obsidian, 0, 0.25, 0);
  addBox(g, 18.2, 0.18, 13.2, MAT.violet, 0, 2.65, 0);
  const towers = [
    { x: -5.2, h: 34.0, top: MAT.cyan },
    { x: 5.2, h: 28.0, top: MAT.magenta },
  ];
  for (const t of towers) {
    addBox(g, 6.6, t.h, 9.0, MAT.slate, t.x, 2.83, 0);
    const rows = Math.floor((t.h - 2.0) / 2.1);
    addTowerWindows(g, t.x, 0, 3.8, 3.3, 4.5, 3, 3, rows, 2.1, 1.1, 1.3, [MAT.cyan, MAT.violet]);
    addCornerStrips(g, t.x, 0, 2.83, t.h, 3.3, 4.5, t.top);
    addBox(g, 7.0, 0.7, 9.4, MAT.obsidian, t.x, 2.83 + t.h, 0);
    addBox(g, 7.1, 0.18, 0.25, t.top, t.x, 2.83 + t.h + 0.7, 4.6);
    addBox(g, 7.1, 0.18, 0.25, t.top, t.x, 2.83 + t.h + 0.7, -4.6);
  }
  // Skybridges
  for (const by of [11.0, 19.0, 26.0]) {
    addBox(g, 4.0, 2.2, 3.2, MAT.gunmetal, 0, by, 0);
    addBox(g, 4.0, 1.2, 3.3, MAT.glass, 0, by + 0.5, 0);
    addBox(g, 4.0, 0.14, 0.16, by === 19.0 ? MAT.magenta : MAT.cyan, 0, by + 0.1, 1.66);
    addBox(g, 4.0, 0.14, 0.16, by === 19.0 ? MAT.magenta : MAT.cyan, 0, by + 0.1, -1.66);
  }
  // Antenna on taller tower
  addCyl(g, 0.08, 0.12, 5.5, MAT.steel, -5.2, 37.5, 0, 6);
  addSphere(g, 0.26, MAT.redNeon, -5.2, 43.1, 0, 8, 6);
  // Holographic ad panel between towers at street level
  addBox(g, 3.4, 3.0, 0.2, MAT.holoMagenta, 0, 3.4, 6.55);
  return g;
}

/** 4. Penthouse Spire: slender luxury residential spire with violet crown and sky garden. */
function buildPenthouseSpire() {
  const g = new THREE.Group();
  g.name = 'penthouse-spire';
  addBox(g, 25.0, 0.25, 25.0, MAT.plaza, 0, 0, 0);
  addBox(g, 16.0, 0.3, 6.0, MAT.darkLawn, 0, 0.25, 8.6);
  addBox(g, 15.0, 3.6, 14.0, MAT.obsidian, 0, 0.25, -1.5);
  addBox(g, 15.2, 0.2, 14.2, MAT.amber, 0, 3.85, -1.5);
  addBox(g, 4.0, 3.0, 0.4, MAT.amber, 0, 0.25, 5.55);
  addBox(g, 11.0, 30.0, 10.0, MAT.gunmetal, 0, 4.05, -1.5);
  // Glass curtain wall bands
  for (let i = 0; i < 12; i++) {
    const y = 5.0 + i * 2.4;
    for (const s of [-1, 1]) {
      addBox(g, 9.4, 1.5, 0.12, i % 3 === 2 ? MAT.violet : MAT.cyanSoft, 0, y, -1.5 + s * 5.02);
      addBox(g, 0.12, 1.5, 8.4, i % 3 === 2 ? MAT.violet : MAT.cyanSoft, s * 5.52, y, -1.5);
    }
  }
  addCornerStrips(g, 0, -1.5, 4.05, 30.0, 5.5, 5.0, MAT.chrome);
  // Sky garden terrace
  addBox(g, 12.4, 1.0, 11.4, MAT.obsidian, 0, 34.05, -1.5);
  addBox(g, 10.0, 0.3, 1.4, MAT.darkLawn, 0, 35.05, 3.4);
  addBox(g, 10.0, 0.3, 1.4, MAT.darkLawn, 0, 35.05, -6.4);
  addHoloTree(g, -3.6, 35.05, 3.4, 0.6);
  addHoloTree(g, 3.6, 35.05, 3.4, 0.6);
  // Penthouse crown
  addBox(g, 8.0, 5.0, 7.0, MAT.slate, 0, 35.05, -1.5);
  addBox(g, 8.2, 1.6, 7.2, MAT.glass, 0, 36.6, -1.5);
  addBox(g, 8.6, 0.6, 7.6, MAT.obsidian, 0, 40.05, -1.5);
  addBox(g, 8.8, 0.2, 7.8, MAT.violet, 0, 40.65, -1.5);
  addCone(g, 2.2, 4.5, MAT.chrome, 0, 40.85, -1.5, 4).rotation.y = Math.PI / 4;
  addSphere(g, 0.4, MAT.violet, 0, 45.6, -1.5, 10, 8);
  return g;
}

// ---------------------------------------------------------------------------
// CIVIC, LANDMARK, WATERWORKS & PARK (12)
// ---------------------------------------------------------------------------

/** 5. Megacorp HQ: towering angled obsidian monolith with neon crown and holo-beacon. */
function buildMegacorpHq() {
  const g = new THREE.Group();
  g.name = 'megacorp-hq';
  addBox(g, 24.0, 0.25, 24.0, MAT.plaza, 0, 0, 0);
  addBox(g, 21.0, 3.2, 18.0, MAT.obsidian, 0, 0.25, 0);
  addBox(g, 21.2, 0.22, 18.2, MAT.cyan, 0, 3.45, 0);
  addBox(g, 6.0, 2.8, 0.5, MAT.cyanSoft, 0, 0.25, 9.05);
  // Angled monolith: stacked slabs shifted and narrowed, leaning back
  const slabs = 9;
  let y = 3.67;
  for (let i = 0; i < slabs; i++) {
    const w = 15.0 - i * 0.55;
    const d = 12.0 - i * 0.35;
    const z = -i * 0.45;
    const h = 4.6;
    addBox(g, w, h, d, i % 2 ? MAT.graphite : MAT.slate, 0, y, z);
    for (const s of [-1, 1]) {
      addBox(g, w * 0.82, 2.6, 0.12, i % 3 === 1 ? MAT.magenta : MAT.cyanSoft, 0, y + 1.0, z + s * (d / 2 + 0.02));
      addBox(g, 0.12, 2.6, d * 0.8, MAT.cyanSoft, s * (w / 2 + 0.02), y + 1.0, z);
    }
    // Angled chrome fin on the front edge
    addBox(g, 0.5, h, 0.5, MAT.chrome, -w / 2, y, z + d / 2);
    addBox(g, 0.5, h, 0.5, MAT.chrome, w / 2, y, z + d / 2);
    y += h;
  }
  const topZ = -(slabs - 1) * 0.45;
  // Neon crown
  addBox(g, 11.0, 1.6, 9.4, MAT.obsidian, 0, y, topZ);
  addBox(g, 11.4, 0.35, 9.8, MAT.magenta, 0, y + 1.6, topZ);
  addBox(g, 8.0, 1.2, 6.6, MAT.obsidian, 0, y + 1.95, topZ);
  addBox(g, 8.3, 0.3, 6.9, MAT.cyan, 0, y + 3.15, topZ);
  // Holo-beacon: floating holographic rings and core
  const by = y + 3.45;
  addCyl(g, 0.5, 0.8, 1.2, MAT.gunmetal, 0, by, topZ, 8);
  addSphere(g, 1.1, MAT.holoCyan, 0, by + 4.2, topZ, 14, 10);
  addRing(g, 2.6, 0.14, MAT.cyan, 0, by + 4.2, topZ, 28);
  addRing(g, 3.6, 0.1, MAT.magenta, 0, by + 5.4, topZ, 28);
  addHalo(g, 2.0, 0.1, MAT.violet, 0, by + 4.2, topZ, 28);
  // Megacorp holo logo panel on the podium
  addBox(g, 7.0, 1.6, 0.2, MAT.holoMagenta, 0, 1.2, 9.1);
  return g;
}

/** 6. Holo Nexus Tower: iconic landmark spire with orbiting holographic rings. */
function buildHoloNexusTower() {
  const g = new THREE.Group();
  g.name = 'holo-nexus-tower';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addCyl(g, 9.0, 9.6, 1.2, MAT.obsidian, 0, 0.25, 0, 8);
  addRing(g, 9.2, 0.14, MAT.cyan, 0, 1.45, 0, 32);
  // Tripod legs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = addBox(g, 1.4, 16.0, 1.4, MAT.gunmetal, Math.cos(a) * 5.2, 1.45, Math.sin(a) * 5.2);
    leg.rotation.y = -a;
    leg.rotation.z = Math.cos(a) * 0.12;
    leg.rotation.x = -Math.sin(a) * 0.12;
    addBox(g, 0.3, 14.0, 0.3, MAT.magenta, Math.cos(a) * 5.9, 2.0, Math.sin(a) * 5.9);
  }
  // Central shaft
  addCyl(g, 2.6, 3.4, 44.0, MAT.slate, 0, 1.45, 0, 10);
  for (let i = 0; i < 10; i++) addRing(g, 3.25 - i * 0.06, 0.1, i % 2 ? MAT.cyan : MAT.violet, 0, 4.0 + i * 4.0, 0, 24);
  // Observation deck
  addCyl(g, 6.4, 5.2, 3.6, MAT.obsidian, 0, 30.0, 0, 12);
  addCyl(g, 6.5, 6.5, 1.8, MAT.cyanSoft, 0, 30.9, 0, 12);
  addCyl(g, 6.8, 6.8, 0.5, MAT.gunmetal, 0, 33.6, 0, 12);
  addRing(g, 6.9, 0.14, MAT.magenta, 0, 34.1, 0, 32);
  // Upper spire
  addCyl(g, 1.2, 2.4, 14.0, MAT.gunmetal, 0, 34.1, 0, 10);
  addCone(g, 1.2, 8.0, MAT.chrome, 0, 48.1, 0, 10);
  addSphere(g, 0.7, MAT.cyan, 0, 56.6, 0, 10, 8);
  // Orbiting holo rings
  const r1 = addRing(g, 8.4, 0.18, MAT.holoCyan, 0, 22.0, 0, 36);
  r1.rotation.z = 0.28;
  const r2 = addRing(g, 9.6, 0.14, MAT.holoMagenta, 0, 24.0, 0, 36);
  r2.rotation.x = Math.PI / 2 - 0.32;
  r2.rotation.y = 0.5;
  addRing(g, 7.6, 0.12, MAT.violet, 0, 40.0, 0, 32);
  return g;
}

/** 7. Cyber Arcade: neon entertainment plaza with giant holo signs and glowing canopy. */
function buildCyberArcade() {
  const g = new THREE.Group();
  g.name = 'cyber-arcade';
  addBox(g, 22.0, 0.25, 22.0, MAT.pavement, 0, 0, 0);
  addBox(g, 19.0, 9.0, 14.0, MAT.graphite, 0, 0.25, -2.5);
  addBox(g, 19.4, 0.8, 14.4, MAT.obsidian, 0, 9.25, -2.5);
  // Front facade panels
  for (let i = 0; i < 5; i++) {
    const px = -7.2 + i * 3.6;
    addBox(g, 2.8, 4.2, 0.2, i % 2 ? MAT.magenta : MAT.cyan, px, 1.0, 4.55);
    addBox(g, 2.2, 3.6, 0.22, MAT.glass, px, 1.3, 4.6);
  }
  // Neon canopy
  addBox(g, 19.6, 0.5, 3.6, MAT.obsidian, 0, 5.8, 6.0);
  addBox(g, 19.8, 0.18, 0.25, MAT.magenta, 0, 5.62, 7.75);
  for (let i = 0; i < 8; i++) addBox(g, 1.2, 0.12, 3.2, i % 2 ? MAT.cyan : MAT.amber, -8.4 + i * 2.4, 5.66, 6.0);
  // Giant vertical holo sign
  addBox(g, 2.6, 12.0, 1.2, MAT.obsidian, -7.6, 9.9, 3.6);
  for (let i = 0; i < 5; i++) addBox(g, 2.0, 1.6, 0.2, [MAT.magenta, MAT.cyan, MAT.amber, MAT.violet, MAT.emerald][i], -7.6, 10.6 + i * 2.2, 4.25);
  // Horizontal rooftop holo billboard
  addBox(g, 11.0, 4.4, 0.6, MAT.obsidian, 2.6, 10.4, 3.8);
  addBox(g, 10.2, 3.6, 0.2, MAT.holoCyan, 2.6, 10.8, 4.15);
  addBox(g, 10.4, 0.2, 0.24, MAT.magenta, 2.6, 14.6, 4.2);
  // Rooftop dome
  const dome = addSphere(g, 4.2, MAT.slate, 3.0, 10.05, -4.0, 16, 8);
  dome.scale.y = 0.55;
  addRing(g, 4.0, 0.14, MAT.violet, 3.0, 10.6, -4.0, 28);
  // Side neon strips
  for (const s of [-1, 1]) addBox(g, 0.16, 7.5, 0.3, MAT.cyan, s * 9.55, 1.0, 4.3);
  return g;
}

/** 8. Synth Museum: angular glass-and-gunmetal gallery with floating holo sculpture. */
function buildSynthMuseum() {
  const g = new THREE.Group();
  g.name = 'synth-museum';
  addBox(g, 24.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addBox(g, 20.0, 0.6, 18.0, MAT.obsidian, 0, 0.25, 0);
  // Angular main hall
  addBox(g, 18.0, 7.0, 12.0, MAT.gunmetal, 0, 0.85, -1.5);
  const wing = addBox(g, 8.0, 9.0, 8.0, MAT.slate, -6.0, 0.85, 1.0);
  wing.rotation.y = Math.PI / 8;
  addBox(g, 18.4, 0.4, 12.4, MAT.obsidian, 0, 7.85, -1.5);
  // Glass front
  addBox(g, 16.0, 4.6, 0.2, MAT.cyanSoft, 0, 1.6, 4.55);
  for (let i = 0; i < 7; i++) addBox(g, 0.2, 4.8, 0.3, MAT.chrome, -7.2 + i * 2.4, 1.5, 4.6);
  // Entrance portal
  addBox(g, 4.4, 4.0, 1.2, MAT.obsidian, 0, 0.85, 5.2);
  addBox(g, 3.4, 3.4, 0.3, MAT.violet, 0, 0.85, 5.85);
  // Floating holo sculpture above the roof
  addCyl(g, 0.3, 0.5, 1.4, MAT.gunmetal, 4.0, 8.25, -2.0, 8);
  const octa = new THREE.Mesh(new THREE.OctahedronGeometry(2.4, 0), MAT.holoMagenta);
  octa.position.set(4.0, 12.4, -2.0);
  octa.rotation.y = 0.4;
  g.add(octa);
  addRing(g, 3.4, 0.1, MAT.cyan, 4.0, 12.4, -2.0, 28);
  // Neon roof edge
  addBox(g, 18.6, 0.16, 0.22, MAT.magenta, 0, 8.25, 4.6);
  addBox(g, 18.6, 0.16, 0.22, MAT.magenta, 0, 8.25, -7.6);
  return g;
}

/** 9. Hover Arena: futuristic oval stadium with hovering holo score ring. */
function buildHoverArena() {
  const g = new THREE.Group();
  g.name = 'hover-arena';
  addBox(g, 28.0, 0.25, 28.0, MAT.pavement, 0, 0, 0);
  const outer = addCyl(g, 13.0, 13.6, 7.0, MAT.slate, 0, 0.25, 0, 24);
  outer.scale.z = 0.82;
  // Vertical neon ribs around the bowl
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rib = addBox(g, 0.4, 6.4, 0.4, i % 2 ? MAT.cyan : MAT.magenta, Math.cos(a) * 13.45, 0.5, Math.sin(a) * 11.05);
    rib.rotation.y = -a;
  }
  const rim = addCyl(g, 13.2, 13.2, 0.8, MAT.obsidian, 0, 7.25, 0, 24);
  rim.scale.z = 0.82;
  const rimRing = addRing(g, 13.0, 0.18, MAT.cyan, 0, 8.05, 0, 40);
  rimRing.scale.y = 0.82;
  // Inner seating bowl and field
  const bowl = addCyl(g, 10.6, 9.4, 3.0, MAT.gunmetal, 0, 4.2, 0, 24);
  bowl.scale.z = 0.8;
  const field = addCyl(g, 8.6, 8.6, 0.3, MAT.darkLawn, 0, 4.2, 0, 24);
  field.scale.z = 0.78;
  const centre = addRing(g, 2.4, 0.12, MAT.emerald, 0, 4.55, 0, 24);
  centre.scale.y = 0.8;
  // Hovering holo score ring
  addRing(g, 6.0, 0.35, MAT.holoCyan, 0, 14.5, 0, 36);
  addRing(g, 4.6, 0.18, MAT.holoMagenta, 0, 14.5, 0, 36);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addCyl(g, 0.25, 0.35, 6.5, MAT.gunmetal, Math.cos(a) * 12.4, 8.05, Math.sin(a) * 10.2, 6);
    addSphere(g, 0.45, MAT.whiteGlow, Math.cos(a) * 12.4, 14.8, Math.sin(a) * 10.2, 8, 6);
  }
  // Entrance gate
  addBox(g, 5.0, 4.0, 1.4, MAT.obsidian, 0, 0.25, 11.4);
  addBox(g, 4.0, 3.2, 0.3, MAT.amber, 0, 0.25, 12.15);
  return g;
}

/** 10. Neural Tribunal: dark courthouse with chrome pylons and a violet neural halo. */
function buildNeuralTribunal() {
  const g = new THREE.Group();
  g.name = 'neural-tribunal';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  for (let s = 0; s < 3; s++) addBox(g, 19.0 - s * 1.2, 0.4, 16.0 - s * 1.0, MAT.graphite, 0, 0.25 + s * 0.4, 0.4 * s);
  addBox(g, 16.0, 9.0, 12.0, MAT.slate, 0, 1.45, -0.5);
  addBox(g, 16.4, 0.8, 12.4, MAT.obsidian, 0, 10.45, -0.5);
  // Chrome pylons
  for (let i = 0; i < 6; i++) {
    const px = -6.25 + i * 2.5;
    addCyl(g, 0.45, 0.55, 8.4, MAT.chrome, px, 1.45, 5.7, 8);
    addBox(g, 0.12, 7.6, 0.12, MAT.violet, px, 1.8, 6.25);
  }
  addBox(g, 15.0, 1.2, 1.6, MAT.obsidian, 0, 9.85, 5.7);
  addBox(g, 15.2, 0.18, 0.2, MAT.violet, 0, 11.05, 6.45);
  // Side slit windows
  for (const s of [-1, 1]) addNeonWindows(g, -0.5, 3.0, s * 8.05, 4, 3, 2.6, 2.2, 0.6, 1.6, MAT.violet, 'x');
  // Doors
  addBox(g, 3.2, 4.2, 0.3, MAT.glass, 0, 1.45, 5.55);
  addBox(g, 3.6, 0.2, 0.34, MAT.cyan, 0, 5.65, 5.6);
  // Neural halo above the roof
  addCyl(g, 2.6, 3.0, 1.6, MAT.obsidian, 0, 11.25, -0.5, 10);
  addHalo(g, 3.2, 0.18, MAT.violet, 0, 15.8, -0.5, 32);
  addHalo(g, 2.2, 0.1, MAT.cyan, 0, 15.8, -0.5, 28).rotation.y = 0.6;
  addSphere(g, 0.8, MAT.holoCyan, 0, 15.8, -0.5, 12, 8);
  return g;
}

/** 11. Enforcer Precinct: armoured police block with blue/red strobes and landing pad. */
function buildEnforcerPrecinct() {
  const g = new THREE.Group();
  g.name = 'enforcer-precinct';
  addBox(g, 20.0, 0.25, 20.0, MAT.pavement, 0, 0, 0);
  addBox(g, 17.0, 6.0, 12.0, MAT.gunmetal, -0.5, 0.25, -2.0);
  addBox(g, 17.4, 0.6, 12.4, MAT.obsidian, -0.5, 6.25, -2.0);
  addBox(g, 9.0, 8.0, 9.0, MAT.slate, -4.0, 6.85, -2.5);
  addTowerWindows(g, -4.0, -2.5, 7.8, 4.5, 4.5, 3, 3, 3, 2.2, 1.2, 1.3, [MAT.blueNeon, MAT.cyan]);
  addBox(g, 9.4, 0.5, 9.4, MAT.obsidian, -4.0, 14.85, -2.5);
  addBox(g, 9.6, 0.18, 0.24, MAT.blueNeon, -4.0, 15.35, 2.1);
  // Landing pad on lower roof
  addCyl(g, 3.2, 3.2, 0.2, MAT.graphite, 4.6, 6.85, -2.0, 20);
  addRing(g, 2.8, 0.12, MAT.amber, 4.6, 7.08, -2.0, 24);
  addBox(g, 2.2, 0.06, 0.4, MAT.amber, 4.6, 7.05, -2.0);
  addBox(g, 0.4, 0.06, 2.2, MAT.amber, 4.6, 7.05, -2.0);
  // Front: armoured garage doors
  for (const dx of [-1.0, 4.0]) {
    addBox(g, 3.8, 3.6, 0.3, MAT.obsidian, dx, 0.25, 4.05);
    for (let i = 0; i < 4; i++) addBox(g, 3.6, 0.1, 0.32, MAT.steel, dx, 0.8 + i * 0.8, 4.08);
  }
  // Strobe bar and sign
  addBox(g, 3.0, 0.5, 0.6, MAT.obsidian, -5.6, 6.85 - 1.2, 4.1);
  addBox(g, 1.3, 0.36, 0.62, MAT.blueNeon, -6.4, 5.72, 4.1);
  addBox(g, 1.3, 0.36, 0.62, MAT.redNeon, -4.8, 5.72, 4.1);
  addBox(g, 6.0, 1.0, 0.2, MAT.blueNeon, 1.5, 4.6, 4.1);
  // Antenna mast
  addCyl(g, 0.08, 0.12, 5.0, MAT.steel, -4.0, 15.35, -2.5, 6);
  addSphere(g, 0.24, MAT.redNeon, -4.0, 20.45, -2.5, 8, 6);
  return g;
}

/** 12. Drone Fire Bay: fire station with drone launch bays and amber hazard strips. */
function buildDroneFireBay() {
  const g = new THREE.Group();
  g.name = 'drone-fire-bay';
  addBox(g, 20.0, 0.25, 20.0, MAT.pavement, 0, 0, 0);
  addBox(g, 17.0, 7.0, 13.0, MAT.slate, 0, 0.25, -1.5);
  addBox(g, 17.4, 0.6, 13.4, MAT.obsidian, 0, 7.25, -1.5);
  // Three launch bays
  for (let i = 0; i < 3; i++) {
    const bx = -5.4 + i * 5.4;
    addBox(g, 4.2, 4.6, 0.3, MAT.obsidian, bx, 0.25, 5.05);
    addBox(g, 3.6, 4.0, 0.32, MAT.red, bx, 0.25, 5.08);
    for (let k = 0; k < 3; k++) addBox(g, 3.6, 0.12, 0.34, MAT.amber, bx, 1.0 + k * 1.2, 5.1);
    addBox(g, 4.4, 0.22, 0.36, MAT.amber, bx, 4.95, 5.1);
  }
  // Hazard band
  for (let i = 0; i < 12; i++) addBox(g, 1.3, 0.5, 0.16, i % 2 ? MAT.amber : MAT.obsidian, -7.8 + i * 1.42, 5.6, 5.05);
  // Drone pads on roof with parked fire drones
  for (const px of [-4.5, 4.5]) {
    addCyl(g, 2.6, 2.6, 0.2, MAT.graphite, px, 7.85, -1.5, 18);
    addRing(g, 2.3, 0.1, MAT.redNeon, px, 8.08, -1.5, 22);
    addBox(g, 1.6, 0.5, 1.6, MAT.red, px, 8.05, -1.5);
    addSphere(g, 0.3, MAT.cyan, px, 8.6, -1.5, 8, 6);
    for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addBox(g, 1.2, 0.1, 0.16, MAT.gunmetal, px + ax * 0.9, 8.45, -1.5 + az * 0.9).rotation.y = ax * az * Math.PI / 4;
    }
  }
  // Hose tower with beacon
  addBox(g, 2.6, 6.0, 2.6, MAT.gunmetal, 7.0, 7.85, -5.0);
  addBox(g, 2.8, 0.3, 2.8, MAT.obsidian, 7.0, 13.85, -5.0);
  addSphere(g, 0.4, MAT.redNeon, 7.0, 14.5, -5.0, 8, 6);
  return g;
}

/** 13. Bio Clinic: white-and-graphite medical block with emerald cross and bio tanks. */
function buildBioClinic() {
  const g = new THREE.Group();
  g.name = 'bio-clinic';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addBox(g, 16.0, 3.0, 13.0, MAT.white, 0, 0.25, -1.0);
  addBox(g, 13.0, 12.0, 11.0, MAT.graphite, 0, 3.25, -1.5);
  for (let i = 0; i < 5; i++) {
    const y = 4.0 + i * 2.2;
    for (const s of [-1, 1]) {
      addBox(g, 11.4, 1.3, 0.12, MAT.emerald, 0, y, -1.5 + s * 5.52);
      addBox(g, 0.12, 1.3, 9.4, MAT.cyanSoft, s * 6.52, y, -1.5);
    }
  }
  addBox(g, 13.4, 0.6, 11.4, MAT.white, 0, 15.25, -1.5);
  addBox(g, 13.6, 0.18, 0.24, MAT.emerald, 0, 15.85, 4.1);
  // Emerald cross on the front
  addBox(g, 0.8, 3.0, 0.2, MAT.emerald, 0, 11.6, 4.05);
  addBox(g, 3.0, 0.8, 0.2, MAT.emerald, 0, 12.7, 4.05);
  // Entrance canopy
  addBox(g, 5.0, 0.3, 2.4, MAT.white, 0, 3.0, 6.4);
  addBox(g, 5.2, 0.12, 0.2, MAT.emerald, 0, 2.9, 7.55);
  addBox(g, 3.2, 2.6, 0.3, MAT.cyanSoft, 0, 0.25, 5.55);
  // Bio tanks
  for (const tx of [-8.4, 8.4]) {
    addCyl(g, 1.4, 1.5, 0.5, MAT.gunmetal, tx, 0.25, 4.0, 12);
    addCyl(g, 1.2, 1.2, 4.6, MAT.emerald, tx, 0.75, 4.0, 12);
    addCyl(g, 1.3, 1.3, 0.4, MAT.chrome, tx, 5.35, 4.0, 12);
  }
  return g;
}

/** 14. Cyber Academy: campus hall with twin data pylons and holographic globe. */
function buildCyberAcademy() {
  const g = new THREE.Group();
  g.name = 'cyber-academy';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addBox(g, 18.0, 0.5, 16.0, MAT.obsidian, 0, 0.25, 0);
  addBox(g, 12.0, 8.0, 10.0, MAT.slate, 0, 0.75, -1.5);
  addBox(g, 5.0, 6.5, 8.0, MAT.gunmetal, -7.0, 0.75, -1.0);
  addBox(g, 5.0, 6.5, 8.0, MAT.gunmetal, 7.0, 0.75, -1.0);
  addTowerWindows(g, 0, -1.5, 1.8, 6.0, 5.0, 4, 3, 3, 2.2, 1.2, 1.4, [MAT.cyan, MAT.amber]);
  for (const sx of [-7.0, 7.0]) addNeonWindows(g, sx, 1.8, 3.05, 2, 2, 1.8, 2.2, 1.0, 1.4, MAT.violet, 'z');
  // Twin data pylons
  for (const sx of [-7.0, 7.0]) {
    addBox(g, 2.0, 8.0, 2.0, MAT.obsidian, sx, 7.25, -1.0);
    for (let i = 0; i < 5; i++) addBox(g, 2.1, 0.2, 2.1, MAT.cyan, sx, 8.0 + i * 1.4, -1.0);
    addCone(g, 1.2, 1.6, MAT.chrome, sx, 15.25, -1.0, 4).rotation.y = Math.PI / 4;
  }
  // Roof and holo globe
  addBox(g, 12.4, 0.6, 10.4, MAT.obsidian, 0, 8.75, -1.5);
  addBox(g, 12.6, 0.16, 0.22, MAT.magenta, 0, 9.35, 3.6);
  addCyl(g, 0.4, 0.6, 1.0, MAT.gunmetal, 0, 9.35, -1.5, 8);
  addSphere(g, 2.0, MAT.holoCyan, 0, 12.6, -1.5, 14, 10);
  addRing(g, 2.8, 0.1, MAT.magenta, 0, 12.6, -1.5, 28).rotation.z = 0.4;
  addHalo(g, 2.5, 0.08, MAT.cyan, 0, 12.6, -1.5, 28);
  // Entrance
  addBox(g, 3.6, 3.2, 0.4, MAT.cyanSoft, 0, 0.75, 3.55);
  addBox(g, 4.6, 0.3, 1.6, MAT.obsidian, 0, 3.95, 4.2);
  return g;
}

/** 15. Atmos Water Recycler: waterworks with glowing filtration tanks and condenser stacks. */
function buildAtmosWaterRecycler() {
  const g = new THREE.Group();
  g.name = 'atmos-water-recycler';
  addBox(g, 16.0, 0.25, 16.0, MAT.pavement, 0, 0, 0);
  addBox(g, 14.0, 3.4, 8.0, MAT.slate, 0, 0.25, -3.0);
  addBox(g, 14.2, 0.4, 8.2, MAT.obsidian, 0, 3.65, -3.0);
  addNeonWindows(g, 0, 1.0, 1.05, 5, 1, 2.4, 1.0, 1.4, 1.6, MAT.cyanSoft, 'z');
  addBox(g, 14.4, 0.16, 0.22, MAT.cyan, 0, 3.2, 1.05);
  // Filtration tanks
  for (const tx of [-4.2, 0, 4.2]) {
    addCyl(g, 1.8, 1.9, 0.5, MAT.gunmetal, tx, 0.25, 4.2, 14);
    addCyl(g, 1.7, 1.7, 6.0, MAT.pool, tx, 0.75, 4.2, 14);
    for (let i = 0; i < 3; i++) addRing(g, 1.76, 0.08, MAT.chrome, tx, 1.8 + i * 1.8, 4.2, 18);
    addCyl(g, 1.3, 1.8, 1.0, MAT.gunmetal, tx, 6.75, 4.2, 14);
    addSphere(g, 0.25, MAT.cyan, tx, 8.0, 4.2, 8, 6);
  }
  // Condenser stacks
  for (const sx of [-4.5, 4.5]) {
    addCyl(g, 1.0, 1.3, 12.0, MAT.gunmetal, sx, 4.05, -4.0, 12);
    addRing(g, 1.1, 0.12, MAT.cyan, sx, 12.0, -4.0, 16);
    addRing(g, 1.15, 0.12, MAT.cyan, sx, 15.4, -4.0, 16);
    addCyl(g, 1.2, 1.0, 0.6, MAT.obsidian, sx, 16.05, -4.0, 12);
  }
  // Pipe runs
  const pipe = addCyl(g, 0.35, 0.35, 9.0, MAT.chrome, 0, 4.6, -1.0, 8);
  pipe.rotation.z = Math.PI / 2;
  return g;
}

/** 16. Neon Zen Plaza: park with glowing holo-trees, reflecting pool and torii-like neon gate. */
function buildNeonZenPlaza() {
  const g = new THREE.Group();
  g.name = 'neon-zen-plaza';
  addBox(g, 19.0, 0.2, 19.0, MAT.darkLawn, 0, 0, 0);
  // Stone paths
  addBox(g, 2.4, 0.08, 18.0, MAT.plaza, 0, 0.2, 0);
  addBox(g, 18.0, 0.08, 2.4, MAT.plaza, 0, 0.2, 3.0);
  // Reflecting pool
  addBox(g, 8.0, 0.3, 5.0, MAT.obsidian, -3.6, 0.2, -4.0);
  addBox(g, 7.2, 0.2, 4.2, MAT.pool, -3.6, 0.35, -4.0);
  addBox(g, 7.4, 0.08, 0.12, MAT.cyan, -3.6, 0.5, -1.6);
  addBox(g, 7.4, 0.08, 0.12, MAT.cyan, -3.6, 0.5, -6.4);
  // Holo trees
  addHoloTree(g, 5.6, 0.2, -5.6, 1.2, MAT.holoLeaf, MAT.cyan);
  addHoloTree(g, 6.4, 0.2, 0.2, 0.9, MAT.holoMagenta, MAT.magenta);
  addHoloTree(g, -6.6, 0.2, 5.8, 1.0, MAT.holoLeaf, MAT.violet);
  addHoloTree(g, 4.8, 0.2, 6.2, 1.1, MAT.holoLeaf, MAT.cyan);
  addHoloTree(g, -1.8, 0.2, 6.8, 0.8, MAT.holoMagenta, MAT.magenta);
  // Neon gate (torii-inspired)
  for (const sx of [-2.2, 2.2]) {
    addCyl(g, 0.22, 0.28, 5.0, MAT.obsidian, sx, 0.2, -8.0, 8);
    addBox(g, 0.1, 4.4, 0.1, MAT.magenta, sx + 0.26, 0.4, -8.0);
  }
  addBox(g, 6.2, 0.4, 0.6, MAT.obsidian, 0, 5.2, -8.0);
  addBox(g, 6.4, 0.14, 0.2, MAT.magenta, 0, 5.6, -7.7);
  addBox(g, 5.0, 0.3, 0.4, MAT.obsidian, 0, 4.2, -8.0);
  addBox(g, 5.0, 0.1, 0.12, MAT.cyan, 0, 4.5, -7.78);
  // Lamps and benches
  addHoloLamp(g, -8.0, 0.2, -0.4, 0.8, MAT.cyan);
  addHoloLamp(g, 8.0, 0.2, 5.4, 0.8, MAT.magenta);
  addBox(g, 2.2, 0.4, 0.7, MAT.gunmetal, 2.4, 0.28, 1.4);
  addBox(g, 2.2, 0.08, 0.1, MAT.cyan, 2.4, 0.68, 1.1);
  return g;
}

// ---------------------------------------------------------------------------
// VEHICLES (7 — nose +X, wheels on Y = 0)
// ---------------------------------------------------------------------------

function addHeadlights(g, x, y, z, mat = MAT.whiteGlow) {
  for (const s of [-1, 1]) addBox(g, 0.08, 0.14, 0.42, mat, x, y, s * z);
}
function addTaillights(g, x, y, z, mat = MAT.redNeon) {
  addBox(g, 0.06, 0.1, z * 2 + 0.3, mat, x, y, 0);
}

/** 17. Cyber Coupe: low wedge sports coupe with cyan underglow. */
function buildCyberCoupe() {
  const g = new THREE.Group();
  g.name = 'cyber-coupe';
  addBox(g, 4.3, 0.42, 1.8, MAT.obsidian, 0, 0.22, 0);
  addBox(g, 3.6, 0.04, 1.5, MAT.cyan, 0, 0.2, 0); // underglow
  const nose = addBox(g, 1.6, 0.34, 1.76, MAT.gunmetal, 1.35, 0.5, 0);
  nose.rotation.z = -0.12;
  addBox(g, 1.7, 0.5, 1.8, MAT.gunmetal, -1.25, 0.5, 0);
  // Cabin
  const cabin = addBox(g, 1.9, 0.5, 1.5, MAT.glass, -0.25, 0.86, 0);
  cabin.rotation.z = 0;
  addBox(g, 1.5, 0.08, 1.4, MAT.obsidian, -0.45, 1.34, 0);
  const ws = addBox(g, 0.7, 0.06, 1.46, MAT.glass, 0.62, 1.05, 0);
  ws.rotation.z = -0.55;
  // Neon side strips and rear light bar
  for (const s of [-1, 1]) addBox(g, 3.2, 0.06, 0.04, MAT.magenta, -0.2, 0.5, s * 0.91);
  addHeadlights(g, 2.12, 0.56, 0.6, MAT.cyan);
  addTaillights(g, -2.12, 0.72, 0.75);
  // Rear wing
  addBox(g, 0.4, 0.06, 1.7, MAT.obsidian, -1.95, 1.08, 0);
  for (const wx of [-1.35, 1.35]) for (const wz of [-0.86, 0.86]) addWheel(g, 0.34, 0.26, wx, wz, MAT.cyan);
  return g;
}

/** 18. Neon Spinner: hovering spinner with ducted lift fans and violet trim. */
function buildNeonSpinner() {
  const g = new THREE.Group();
  g.name = 'neon-spinner';
  // Landing skids resting on the ground
  for (const s of [-1, 1]) {
    addBox(g, 3.0, 0.1, 0.16, MAT.gunmetal, -0.1, 0.0, s * 0.7);
    for (const sx of [-1.0, 0.9]) addBox(g, 0.12, 0.45, 0.12, MAT.gunmetal, sx, 0.08, s * 0.7);
  }
  addBox(g, 4.2, 0.5, 1.7, MAT.slate, -0.1, 0.5, 0);
  const nose = addBox(g, 1.2, 0.36, 1.4, MAT.gunmetal, 1.7, 0.55, 0);
  nose.rotation.z = -0.2;
  addBox(g, 2.0, 0.62, 1.5, MAT.glass, 0.1, 0.98, 0);
  addBox(g, 1.8, 0.08, 1.4, MAT.obsidian, -0.05, 1.6, 0);
  // Lift fans at the corners
  for (const fx of [-1.5, 1.3]) for (const fz of [-1.05, 1.05]) {
    addCyl(g, 0.5, 0.5, 0.3, MAT.obsidian, fx, 0.55, fz, 14);
    addRing(g, 0.5, 0.06, MAT.violet, fx, 0.86, fz, 16);
    addCyl(g, 0.12, 0.12, 0.32, MAT.chrome, fx, 0.55, fz, 8);
  }
  for (const s of [-1, 1]) addBox(g, 3.4, 0.06, 0.04, MAT.violet, -0.2, 0.72, s * 0.86);
  addHeadlights(g, 2.25, 0.6, 0.45, MAT.whiteGlow);
  addTaillights(g, -2.22, 0.74, 0.7, MAT.magenta);
  // Tail fins
  for (const s of [-1, 1]) addBox(g, 0.7, 0.6, 0.08, MAT.gunmetal, -1.9, 0.95, s * 0.7);
  return g;
}

/** 19. Auto Cab: autonomous yellow taxi pod with roof holo sign. */
function buildAutoCab() {
  const g = new THREE.Group();
  g.name = 'auto-cab';
  addBox(g, 4.2, 0.4, 1.8, MAT.obsidian, 0, 0.24, 0);
  addBox(g, 4.1, 0.7, 1.82, MAT.cabYellow, 0, 0.56, 0);
  // Checker band
  for (let i = 0; i < 8; i++) addBox(g, 0.46, 0.16, 1.84, i % 2 ? MAT.obsidian : MAT.white, -1.8 + i * 0.51, 0.92, 0);
  // Rounded glass cabin
  addBox(g, 3.0, 0.9, 1.66, MAT.glass, -0.1, 1.26, 0);
  addBox(g, 2.6, 0.12, 1.6, MAT.cabYellow, -0.2, 2.16, 0);
  // Roof holo TAXI sign
  addBox(g, 0.8, 0.3, 0.5, MAT.amber, -0.2, 2.28, 0);
  addBox(g, 0.06, 0.5, 1.2, MAT.holoCyan, 1.45, 1.4, 0);
  for (const s of [-1, 1]) addBox(g, 3.4, 0.05, 0.04, MAT.cyan, 0, 0.5, s * 0.92);
  addHeadlights(g, 2.08, 0.8, 0.6, MAT.whiteGlow);
  addTaillights(g, -2.08, 0.86, 0.72);
  // Sensor puck
  addCyl(g, 0.16, 0.18, 0.14, MAT.cyan, 1.0, 2.28, 0, 10);
  for (const wx of [-1.3, 1.3]) for (const wz of [-0.86, 0.86]) addWheel(g, 0.36, 0.24, wx, wz, MAT.amber);
  return g;
}

/** 20. Mag Shuttle: maglev-styled city shuttle bus with cyan window band. */
function buildMagShuttle() {
  const g = new THREE.Group();
  g.name = 'mag-shuttle';
  addBox(g, 8.6, 0.4, 2.4, MAT.obsidian, 0, 0.3, 0);
  addBox(g, 8.5, 1.1, 2.44, MAT.white, 0, 0.66, 0);
  addBox(g, 8.52, 1.1, 2.46, MAT.cyanSoft, 0, 1.76, 0);
  // Window mullions
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) addBox(g, 0.1, 1.1, 0.04, MAT.obsidian, -3.8 + i * 0.95, 1.76, s * 1.24);
  addBox(g, 8.6, 0.3, 2.4, MAT.gunmetal, 0, 2.86, 0);
  addBox(g, 6.0, 0.2, 1.4, MAT.slate, -0.4, 3.16, 0);
  // Front windshield and destination holo
  addBox(g, 0.1, 1.6, 2.2, MAT.glass, 4.26, 1.2, 0);
  addBox(g, 0.08, 0.36, 1.6, MAT.amber, 4.3, 2.5, 0);
  for (const s of [-1, 1]) addBox(g, 8.0, 0.08, 0.04, MAT.magenta, 0, 0.62, s * 1.23);
  // Doors
  for (const dx of [2.6, -1.4]) addBox(g, 1.0, 2.0, 0.04, MAT.glass, dx, 0.7, 1.24);
  addHeadlights(g, 4.28, 0.86, 0.85, MAT.whiteGlow);
  addTaillights(g, -4.28, 1.0, 0.95);
  for (const wx of [-2.8, 2.7]) for (const wz of [-1.1, 1.1]) addWheel(g, 0.46, 0.3, wx, wz, MAT.cyan);
  return g;
}

/** 21. Cargo Hauler: armoured autonomous freight truck with container. */
function buildCargoHauler() {
  const g = new THREE.Group();
  g.name = 'cargo-hauler';
  addBox(g, 7.6, 0.4, 2.4, MAT.obsidian, 0, 0.4, 0);
  // Cab
  addBox(g, 2.0, 2.2, 2.4, MAT.gunmetal, 2.7, 0.8, 0);
  const nose = addBox(g, 0.6, 1.2, 2.3, MAT.slate, 3.85, 0.8, 0);
  nose.rotation.z = -0.15;
  addBox(g, 0.1, 0.8, 2.1, MAT.glass, 3.72, 1.9, 0);
  addBox(g, 1.6, 0.1, 0.06, MAT.amber, 2.7, 2.9, 1.0);
  addBox(g, 1.6, 0.1, 0.06, MAT.amber, 2.7, 2.9, -1.0);
  // Container
  addBox(g, 5.2, 2.6, 2.44, MAT.slate, -1.1, 0.8, 0);
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) addBox(g, 0.08, 2.4, 0.04, MAT.gunmetal, -3.5 + i * 0.44, 0.9, s * 1.23);
  for (const s of [-1, 1]) addBox(g, 4.8, 0.12, 0.04, MAT.cyan, -1.1, 3.1, s * 1.23);
  addBox(g, 0.06, 1.2, 1.6, MAT.magenta, -3.72, 1.5, 0);
  addHeadlights(g, 4.12, 1.0, 0.85, MAT.whiteGlow);
  addTaillights(g, -3.74, 1.0, 0.95);
  for (const wx of [-2.9, -1.6, 2.8]) for (const wz of [-1.1, 1.1]) addWheel(g, 0.5, 0.32, wx, wz, MAT.cyan);
  return g;
}

/** 22. Enforcer Cruiser: police interceptor with blue/red light bar. */
function buildEnforcerCruiser() {
  const g = new THREE.Group();
  g.name = 'enforcer-cruiser';
  addBox(g, 4.6, 0.44, 1.9, MAT.obsidian, 0, 0.24, 0);
  addBox(g, 4.5, 0.6, 1.92, MAT.navy, 0, 0.6, 0);
  addBox(g, 1.5, 0.4, 1.86, MAT.white, 1.45, 0.66, 0);
  addBox(g, 1.3, 0.4, 1.86, MAT.white, -1.6, 0.66, 0);
  addBox(g, 2.2, 0.66, 1.66, MAT.glass, -0.2, 1.18, 0);
  addBox(g, 1.9, 0.1, 1.6, MAT.navy, -0.3, 1.84, 0);
  // Light bar
  addBox(g, 0.5, 0.18, 1.3, MAT.obsidian, -0.3, 1.94, 0);
  addBox(g, 0.46, 0.16, 0.6, MAT.blueNeon, -0.3, 1.96, -0.34);
  addBox(g, 0.46, 0.16, 0.6, MAT.redNeon, -0.3, 1.96, 0.34);
  for (const s of [-1, 1]) addBox(g, 3.6, 0.08, 0.04, MAT.blueNeon, -0.1, 0.56, s * 0.97);
  // Push bumper
  addBox(g, 0.16, 0.5, 1.5, MAT.gunmetal, 2.36, 0.42, 0);
  addHeadlights(g, 2.28, 0.8, 0.62, MAT.whiteGlow);
  addTaillights(g, -2.28, 0.86, 0.76);
  for (const wx of [-1.45, 1.45]) for (const wz of [-0.9, 0.9]) addWheel(g, 0.38, 0.26, wx, wz, MAT.blueNeon);
  return g;
}

/** 23. Plasma Fire Rig: futuristic fire engine with plasma cannon turret and amber beacons. */
function buildPlasmaFireRig() {
  const g = new THREE.Group();
  g.name = 'plasma-fire-rig';
  addBox(g, 7.4, 0.44, 2.4, MAT.obsidian, 0, 0.42, 0);
  addBox(g, 2.2, 2.2, 2.4, MAT.red, 2.5, 0.86, 0);
  addBox(g, 0.1, 0.9, 2.1, MAT.glass, 3.62, 1.9, 0);
  addBox(g, 5.0, 2.0, 2.42, MAT.red, -1.1, 0.86, 0);
  // Equipment lockers
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
    addBox(g, 1.3, 1.2, 0.04, MAT.gunmetal, -2.8 + i * 1.6, 1.2, s * 1.22);
  }
  for (const s of [-1, 1]) addBox(g, 6.6, 0.14, 0.04, MAT.amber, -0.2, 1.0, s * 1.23);
  // Roof plasma cannon
  addCyl(g, 0.6, 0.7, 0.4, MAT.gunmetal, -1.2, 2.86, 0, 12);
  const barrel = addCyl(g, 0.18, 0.24, 2.2, MAT.chrome, -0.2, 3.3, 0, 10);
  barrel.rotation.z = Math.PI / 2;
  addCyl(g, 0.26, 0.26, 0.2, MAT.cyan, 0.95, 3.3, 0, 10).rotation.z = Math.PI / 2;
  // Ladder
  for (const s of [-0.4, 0.4]) addBox(g, 4.4, 0.08, 0.08, MAT.chrome, -1.2, 2.9, s);
  for (let i = 0; i < 8; i++) addBox(g, 0.06, 0.06, 0.8, MAT.chrome, -3.2 + i * 0.58, 2.9, 0);
  // Beacons
  addBox(g, 0.4, 0.24, 1.4, MAT.obsidian, 2.5, 3.06, 0);
  addBox(g, 0.36, 0.2, 0.64, MAT.redNeon, 2.5, 3.08, -0.36);
  addBox(g, 0.36, 0.2, 0.64, MAT.amber, 2.5, 3.08, 0.36);
  addHeadlights(g, 3.62, 1.1, 0.85, MAT.whiteGlow);
  addTaillights(g, -3.64, 1.1, 0.95);
  for (const wx of [-2.5, -1.2, 2.6]) for (const wz of [-1.1, 1.1]) addWheel(g, 0.52, 0.32, wx, wz, MAT.amber);
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y = 0)
// ---------------------------------------------------------------------------

/** 24. Hydrofoil Ferry: passenger hydrofoil with foils below the waterline and cyan window band. */
function buildHydrofoilFerry() {
  const g = new THREE.Group();
  g.name = 'hydrofoil-ferry';
  // Hull (bottom below waterline)
  // Lower hull below the waterline, main hull straddling Y = 0, tapered bow toward +X
  const lower = addCyl(g, 1.75, 1.35, 12.6, MAT.gunmetal, -1.0, 0, 0, 4);
  lower.rotation.z = -Math.PI / 2;
  lower.rotation.x = Math.PI / 4;
  lower.scale.set(1.0, 1.0, 0.62);
  lower.position.y = -0.55;
  addBox(g, 13.0, 1.2, 3.6, MAT.white, -1.0, -0.6, 0);
  const bow = addCone(g, 1.8, 4.2, MAT.white, 0, 0, 0, 4);
  bow.rotation.z = -Math.PI / 2;
  bow.rotation.x = Math.PI / 4;
  bow.scale.set(1.0, 1.0, 0.5);
  bow.position.set(7.6, 0.0, 0);
  addBox(g, 13.4, 0.16, 3.7, MAT.cyan, -1.0, 0.1, 0);
  for (const s of [-1, 1]) addBox(g, 12.6, 0.5, 0.06, MAT.navy, -1.0, -0.5, s * 1.81);
  // Passenger deck
  addBox(g, 11.0, 2.0, 3.4, MAT.slate, -1.2, 0.6, 0);
  for (const s of [-1, 1]) addBox(g, 10.2, 1.0, 0.06, MAT.cyanSoft, -1.2, 1.1, s * 1.71);
  addBox(g, 11.2, 0.2, 3.6, MAT.obsidian, -1.2, 2.6, 0);
  // Bridge
  addBox(g, 3.0, 1.6, 2.8, MAT.gunmetal, 2.4, 2.8, 0);
  addBox(g, 3.02, 0.7, 2.82, MAT.cyanSoft, 2.4, 3.4, 0);
  addBox(g, 3.2, 0.2, 3.0, MAT.obsidian, 2.4, 4.4, 0);
  addCyl(g, 0.06, 0.08, 1.6, MAT.steel, 2.0, 4.6, 0, 6);
  addSphere(g, 0.16, MAT.redNeon, 2.0, 6.25, 0, 8, 6);
  for (const s of [-1, 1]) addBox(g, 9.0, 0.08, 0.06, MAT.magenta, -1.4, 2.62, s * 1.7);
  // Foils and struts below the waterline
  for (const fx of [-5.0, 4.0]) {
    for (const s of [-1, 1]) addBox(g, 0.2, 1.6, 0.14, MAT.chrome, fx, -2.4, s * 1.3);
    addBox(g, 0.8, 0.1, 4.6, MAT.chrome, fx, -2.5, 0);
  }
  return g;
}

/** 25. Stealth Yacht: angular faceted luxury yacht with magenta neon waterline strip. */
function buildStealthYacht() {
  const g = new THREE.Group();
  g.name = 'stealth-yacht';
  addBox(g, 8.0, 1.1, 2.8, MAT.obsidian, -0.6, -0.8, 0);
  const bow = addCone(g, 1.45, 3.8, MAT.obsidian, 0, 0, 0, 4);
  bow.rotation.z = -Math.PI / 2;
  bow.rotation.x = Math.PI / 4;
  bow.scale.set(1.0, 1.0, 0.42);
  bow.position.set(5.2, -0.25, 0);
  // Faceted deck chamfer
  const chamfer = addCyl(g, 1.3, 1.3, 7.6, MAT.graphite, -0.8, 0, 0, 4);
  chamfer.rotation.z = -Math.PI / 2;
  chamfer.rotation.x = Math.PI / 4;
  chamfer.scale.set(1.0, 1.0, 0.25);
  chamfer.position.y = 0.42;
  for (const s of [-1, 1]) addBox(g, 8.4, 0.08, 0.05, MAT.magenta, -0.4, -0.05, s * 1.41);
  // Deck and faceted cabin
  addBox(g, 8.2, 0.16, 2.7, MAT.gunmetal, -0.6, 0.3, 0);
  const cabin = addBox(g, 4.6, 1.2, 2.2, MAT.slate, -1.0, 0.46, 0);
  cabin.rotation.z = 0;
  for (const s of [-1, 1]) addBox(g, 3.8, 0.5, 0.05, MAT.cyanSoft, -1.0, 0.9, s * 1.11);
  const screen = addBox(g, 1.2, 0.9, 2.0, MAT.glass, 1.6, 0.5, 0);
  screen.rotation.z = -0.6;
  // Upper deck and radar arch
  addBox(g, 2.6, 0.7, 1.6, MAT.graphite, -1.6, 1.66, 0);
  addBox(g, 2.62, 0.3, 1.62, MAT.violet, -1.6, 1.86, 0);
  for (const s of [-1, 1]) addBox(g, 0.14, 1.2, 0.14, MAT.chrome, -3.0, 1.66, s * 0.7);
  addBox(g, 0.16, 0.14, 1.54, MAT.chrome, -3.0, 2.86, 0);
  addSphere(g, 0.12, MAT.redNeon, -3.0, 3.06, 0, 8, 6);
  // Foredeck glow line
  addBox(g, 2.4, 0.04, 0.08, MAT.cyan, 2.8, 0.46, 0);
  return g;
}

// ---------------------------------------------------------------------------
// STREET FURNITURE (1)
// ---------------------------------------------------------------------------

/** 26. Neon Holo Lamp: street lamp with glowing column and floating holographic ring. */
function buildNeonHoloLamp() {
  const g = new THREE.Group();
  g.name = 'neon-holo-lamp';
  addCyl(g, 0.26, 0.36, 0.3, MAT.obsidian, 0, 0, 0, 8);
  addRing(g, 0.32, 0.03, MAT.cyan, 0, 0.3, 0, 16);
  addCyl(g, 0.07, 0.1, 3.6, MAT.gunmetal, 0, 0.3, 0, 8);
  addBox(g, 0.04, 2.8, 0.04, MAT.magenta, 0.09, 0.6, 0);
  addBox(g, 0.04, 2.8, 0.04, MAT.magenta, -0.09, 0.6, 0);
  // Lamp head
  addCyl(g, 0.3, 0.2, 0.5, MAT.obsidian, 0, 3.9, 0, 10);
  addCyl(g, 0.26, 0.26, 0.36, MAT.whiteGlow, 0, 3.96, 0, 10);
  addCyl(g, 0.34, 0.3, 0.12, MAT.gunmetal, 0, 4.4, 0, 10);
  // Floating holo ring and holo panel
  addRing(g, 0.62, 0.05, MAT.holoCyan, 0, 4.75, 0, 24);
  addBox(g, 0.04, 0.7, 0.9, MAT.holoMagenta, 0.3, 2.4, 0);
  return g;
}

// ---------------------------------------------------------------------------

async function exportGlb(group, filename) {
  group.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const buf = await exporter.parseAsync(group, { binary: true });
  const outPath = path.join(OUT_DIR, filename);
  await writeFile(outPath, new Uint8Array(buf));
  console.log('wrote', path.relative(process.cwd(), outPath), buf.byteLength, 'bytes');
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  // Residential (4)
  await exportGlb(buildCapsuleStack(), 'capsule-stack.glb');
  await exportGlb(buildNeonArcologyBlock(), 'neon-arcology-block.glb');
  await exportGlb(buildSkybridgeHabTower(), 'skybridge-hab-tower.glb');
  await exportGlb(buildPenthouseSpire(), 'penthouse-spire.glb');
  // Civic, Landmark, Waterworks & Park (12)
  await exportGlb(buildMegacorpHq(), 'megacorp-hq.glb');
  await exportGlb(buildHoloNexusTower(), 'holo-nexus-tower.glb');
  await exportGlb(buildCyberArcade(), 'cyber-arcade.glb');
  await exportGlb(buildSynthMuseum(), 'synth-museum.glb');
  await exportGlb(buildHoverArena(), 'hover-arena.glb');
  await exportGlb(buildNeuralTribunal(), 'neural-tribunal.glb');
  await exportGlb(buildEnforcerPrecinct(), 'enforcer-precinct.glb');
  await exportGlb(buildDroneFireBay(), 'drone-fire-bay.glb');
  await exportGlb(buildBioClinic(), 'bio-clinic.glb');
  await exportGlb(buildCyberAcademy(), 'cyber-academy.glb');
  await exportGlb(buildAtmosWaterRecycler(), 'atmos-water-recycler.glb');
  await exportGlb(buildNeonZenPlaza(), 'neon-zen-plaza.glb');
  // Vehicles (7)
  await exportGlb(buildCyberCoupe(), 'cyber-coupe.glb');
  await exportGlb(buildNeonSpinner(), 'neon-spinner.glb');
  await exportGlb(buildAutoCab(), 'auto-cab.glb');
  await exportGlb(buildMagShuttle(), 'mag-shuttle.glb');
  await exportGlb(buildCargoHauler(), 'cargo-hauler.glb');
  await exportGlb(buildEnforcerCruiser(), 'enforcer-cruiser.glb');
  await exportGlb(buildPlasmaFireRig(), 'plasma-fire-rig.glb');
  // Maritime Vessels (2)
  await exportGlb(buildHydrofoilFerry(), 'hydrofoil-ferry.glb');
  await exportGlb(buildStealthYacht(), 'stealth-yacht.glb');
  // Street Furniture (1)
  await exportGlb(buildNeonHoloLamp(), 'neon-holo-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
