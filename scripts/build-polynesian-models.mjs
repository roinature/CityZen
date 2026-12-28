#!/usr/bin/env node
// Builds the 24 low-poly GLB models for the Tropical / Polynesian Island (Wayfinder Age, 1350) culture DLC.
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

const OUT_DIR = path.resolve('dlc/polynesian-island/models');

const MAT = {
  thatch: new THREE.MeshStandardMaterial({ color: 0xd2ad62, roughness: 0.95, metalness: 0.0 }),
  thatchDark: new THREE.MeshStandardMaterial({ color: 0xb08c48, roughness: 0.95, metalness: 0.0 }),
  thatchLight: new THREE.MeshStandardMaterial({ color: 0xe0c27c, roughness: 0.94, metalness: 0.0 }),
  koa: new THREE.MeshStandardMaterial({ color: 0x5a341c, roughness: 0.78, metalness: 0.03 }),
  teak: new THREE.MeshStandardMaterial({ color: 0x7a4e2c, roughness: 0.82, metalness: 0.02 }),
  teakLight: new THREE.MeshStandardMaterial({ color: 0x9a6a3c, roughness: 0.84, metalness: 0.02 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x3a2416, roughness: 0.8, metalness: 0.03 }),
  bamboo: new THREE.MeshStandardMaterial({ color: 0xc9b46a, roughness: 0.7, metalness: 0.02 }),
  bambooDark: new THREE.MeshStandardMaterial({ color: 0xa08e4a, roughness: 0.72, metalness: 0.02 }),
  woven: new THREE.MeshStandardMaterial({ color: 0xc8a866, roughness: 0.92, metalness: 0.0 }),
  wovenDark: new THREE.MeshStandardMaterial({ color: 0xa3854a, roughness: 0.92, metalness: 0.0 }),
  tapa: new THREE.MeshStandardMaterial({ color: 0xead9b4, roughness: 0.9, metalness: 0.0 }),
  basalt: new THREE.MeshStandardMaterial({ color: 0x55555a, roughness: 0.92, metalness: 0.04 }),
  basaltDark: new THREE.MeshStandardMaterial({ color: 0x333436, roughness: 0.92, metalness: 0.04 }),
  basaltLight: new THREE.MeshStandardMaterial({ color: 0x7a7874, roughness: 0.92, metalness: 0.04 }),
  coral: new THREE.MeshStandardMaterial({ color: 0xe6d6b4, roughness: 0.94, metalness: 0.0 }),
  coralDark: new THREE.MeshStandardMaterial({ color: 0xcdb992, roughness: 0.94, metalness: 0.0 }),
  sand: new THREE.MeshStandardMaterial({ color: 0xecdcb4, roughness: 0.97, metalness: 0.0 }),
  grass: new THREE.MeshStandardMaterial({ color: 0x4f9a45, roughness: 0.96, metalness: 0.0 }),
  grassDark: new THREE.MeshStandardMaterial({ color: 0x3c7c38, roughness: 0.96, metalness: 0.0 }),
  palmLeaf: new THREE.MeshStandardMaterial({ color: 0x2f8a3a, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide }),
  palmLeafLight: new THREE.MeshStandardMaterial({ color: 0x4aa84a, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide }),
  trunk: new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 0.9, metalness: 0.0 }),
  coconut: new THREE.MeshStandardMaterial({ color: 0x6b4a26, roughness: 0.85, metalness: 0.0 }),
  hibiscus: new THREE.MeshStandardMaterial({ color: 0xe23b4a, roughness: 0.7, metalness: 0.0 }),
  hibiscusPink: new THREE.MeshStandardMaterial({ color: 0xf06a8a, roughness: 0.7, metalness: 0.0 }),
  scoria: new THREE.MeshStandardMaterial({ color: 0xa8402c, roughness: 0.95, metalness: 0.0 }),
  lagoon: new THREE.MeshStandardMaterial({ color: 0x22b8c6, roughness: 0.15, metalness: 0.2 }),
  lagoonDeep: new THREE.MeshStandardMaterial({ color: 0x1488a0, roughness: 0.18, metalness: 0.2 }),
  sail: new THREE.MeshStandardMaterial({ color: 0xdcc48c, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide }),
  sailStripe: new THREE.MeshStandardMaterial({ color: 0xb5482e, roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide }),
  ochre: new THREE.MeshStandardMaterial({ color: 0xd98a2b, roughness: 0.82, metalness: 0.02 }),
  teal: new THREE.MeshStandardMaterial({ color: 0x2f8f8a, roughness: 0.8, metalness: 0.02 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.86, metalness: 0.0 }),
  gourd: new THREE.MeshStandardMaterial({ color: 0xb58a3e, roughness: 0.7, metalness: 0.02 }),
  flame: new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: new THREE.Color(0xff6a12),
    emissiveIntensity: 1.3,
    roughness: 0.4,
    metalness: 0.02,
  }),
  flameCore: new THREE.MeshStandardMaterial({
    color: 0xffe08a,
    emissive: new THREE.Color(0xffb02a),
    emissiveIntensity: 1.5,
    roughness: 0.35,
    metalness: 0.02,
  }),
  warmGlow: new THREE.MeshStandardMaterial({
    color: 0xffcf78,
    emissive: new THREE.Color(0xff9424),
    emissiveIntensity: 0.8,
    roughness: 0.4,
    metalness: 0.03,
  }),
};

// ---------------------------------------------------------------------------
// Helpers (y is the BOTTOM of each primitive, matching CityZen ground contact)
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

function addCone(g, r, h, mat, x = 0, y = 0, z = 0, segs = 10) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addSphere(g, r, mat, x, y, z, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Triangular gable roof: ridge runs along X, span along Z. y is the eave bottom. */
function addGableRoof(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-w / 2, 0, 0);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Rectangular hip / pyramid thatched roof. */
function addHipRoof(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(1, h, 4), mat);
  m.rotation.y = Math.PI / 4;
  m.scale.set(w / 2, 1, d / 2);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

/** Thatch courses: thin darker bands stepping up a gable roof on both slopes. */
function addThatchBands(g, w, h, d, y, x = 0, z = 0, bands = 3, mat = MAT.thatchDark) {
  for (let i = 1; i <= bands; i++) {
    const t = i / (bands + 1);
    const span = d * (1 - t);
    const by = y + h * t;
    addBox(g, w + 0.12, 0.16, 0.22, mat, x, by, z + span / 2);
    addBox(g, w + 0.12, 0.16, 0.22, mat, x, by, z - span / 2);
  }
}

/** Coconut palm with a gently leaning ringed trunk and drooping pinnate fronds. */
function addPalm(g, x, y, z, scale = 1, lean = 0.12, dir = 0) {
  const palm = new THREE.Group();
  const segs = 6;
  const h = 7.2 * scale;
  let cx = 0;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry((0.26 - t * 0.08) * scale, (0.34 - t * 0.08) * scale, h / segs + 0.05, 7),
      i % 2 ? MAT.trunk : MAT.teakLight,
    );
    cx = lean * h * t * t;
    seg.position.set(cx, (i + 0.5) * (h / segs), 0);
    seg.rotation.z = -lean * t * 1.2;
    palm.add(seg);
  }
  const topX = lean * h;
  const crown = new THREE.Group();
  crown.position.set(topX, h, 0);
  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + (i % 2) * 0.2;
    const frond = new THREE.Group();
    const len = (3.8 + (i % 3) * 0.4) * scale;
    const mat = i % 2 ? MAT.palmLeaf : MAT.palmLeafLight;
    // rachis
    const rachis = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07 * scale, 0.1 * scale), MAT.palmLeaf);
    rachis.position.x = len / 2;
    frond.add(rachis);
    // pinnate leaflets angled back along the rachis, drooping
    const n = 7;
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      const ll = (1.5 - t * 0.7) * scale;
      for (const side of [-1, 1]) {
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(ll, 0.04 * scale, 0.22 * scale), mat);
        leaf.position.set(ll / 2, 0, side * ll * 0.32);
        const holder = new THREE.Group();
        holder.position.set(t * len, -t * t * 0.9 * scale, 0);
        holder.rotation.y = -side * 0.95;
        holder.rotation.x = side * 0.45;
        holder.add(leaf);
        frond.add(holder);
      }
    }
    frond.rotation.y = a;
    // younger fronds point up, older ones arch down
    frond.rotation.z = i % 3 === 0 ? 0.35 : i % 3 === 1 ? -0.05 : -0.35;
    crown.add(frond);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.32 * scale, 7, 6), MAT.coconut);
    c.position.set(Math.cos(a) * 0.45 * scale, -0.45 * scale, Math.sin(a) * 0.45 * scale);
    crown.add(c);
  }
  palm.add(crown);
  palm.position.set(x, y, z);
  palm.rotation.y = dir;
  g.add(palm);
  return palm;
}

function addShrub(g, x, y, z, scale = 1, flower = MAT.hibiscus) {
  addSphere(g, 0.9 * scale, MAT.palmLeaf, x, y + 0.7 * scale, z, 1.1, 0.8, 1.1);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    addSphere(g, 0.2 * scale, i % 2 ? flower : MAT.hibiscusPink, x + Math.cos(a) * 0.7 * scale, y + 1.05 * scale, z + Math.sin(a) * 0.7 * scale);
  }
}

/** Carved wooden or stone tiki figure: squat body, big head, wide eyes and mouth. */
function addTiki(g, x, y, z, scale = 1, mat = MAT.koa, rotY = 0) {
  const t = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * scale, 0.7 * scale, 1.6 * scale, 8), mat);
  body.position.y = 0.8 * scale;
  t.add(body);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.75 * scale, 0.62 * scale, 1.3 * scale, 8), mat);
  head.position.y = 2.25 * scale;
  t.add(head);
  for (const ex of [-0.3, 0.3]) {
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.16 * scale, 0.1 * scale, 8), MAT.white);
    eye.rotation.x = Math.PI / 2;
    eye.position.set(ex * scale, 2.45 * scale, 0.68 * scale);
    t.add(eye);
  }
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.8 * scale, 0.22 * scale, 0.12 * scale), MAT.darkWood);
  mouth.position.set(0, 1.95 * scale, 0.66 * scale);
  t.add(mouth);
  const brow = new THREE.Mesh(new THREE.BoxGeometry(1.2 * scale, 0.16 * scale, 0.2 * scale), MAT.darkWood);
  brow.position.set(0, 2.72 * scale, 0.55 * scale);
  t.add(brow);
  for (const ax of [-0.62, 0.62]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22 * scale, 1.0 * scale, 0.3 * scale), mat);
    arm.position.set(ax * scale, 0.95 * scale, 0.3 * scale);
    t.add(arm);
  }
  t.position.set(x, y, z);
  t.rotation.y = rotY;
  g.add(t);
  return t;
}

/** Towering carved basalt moai with heavy brow, long nose, and red scoria pukao topknot. */
function addMoai(g, x, y, z, scale = 1, rotY = 0) {
  const m = new THREE.Group();
  const s = scale;
  // torso, slightly tapering, with arms carved along the sides
  const torso = new THREE.Mesh(new THREE.BoxGeometry(3.4 * s, 5.2 * s, 2.4 * s), MAT.basalt);
  torso.position.y = 2.6 * s;
  m.add(torso);
  const belly = new THREE.Mesh(new THREE.BoxGeometry(3.0 * s, 1.2 * s, 0.3 * s), MAT.basaltLight);
  belly.position.set(0, 2.2 * s, 1.2 * s);
  m.add(belly);
  for (const ax of [-1.55, 1.55]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 3.6 * s, 1.6 * s), MAT.basaltDark);
    arm.position.set(ax * s, 2.4 * s, 0.3 * s);
    m.add(arm);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.5 * s, 0.5 * s, 1.3 * s), MAT.basaltLight);
    hand.position.set(ax * s * 0.92, 0.8 * s, 1.0 * s);
    m.add(hand);
  }
  // neck and elongated head
  const head = new THREE.Mesh(new THREE.BoxGeometry(2.9 * s, 5.4 * s, 2.5 * s), MAT.basaltLight);
  head.position.y = 7.9 * s;
  m.add(head);
  // heavy brow ridge
  const brow = new THREE.Mesh(new THREE.BoxGeometry(3.1 * s, 0.6 * s, 0.7 * s), MAT.basaltDark);
  brow.position.set(0, 9.3 * s, 1.25 * s);
  m.add(brow);
  // deep eye sockets
  for (const ex of [-0.75, 0.75]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.8 * s, 0.45 * s, 0.25 * s), MAT.basaltDark);
    eye.position.set(ex * s, 8.85 * s, 1.3 * s);
    m.add(eye);
  }
  // long nose
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.7 * s, 2.4 * s, 0.8 * s), MAT.basalt);
  nose.position.set(0, 8.0 * s, 1.5 * s);
  m.add(nose);
  const noseBase = new THREE.Mesh(new THREE.BoxGeometry(1.1 * s, 0.45 * s, 0.7 * s), MAT.basalt);
  noseBase.position.set(0, 6.9 * s, 1.45 * s);
  m.add(noseBase);
  // thin pursed lips and strong chin
  const lips = new THREE.Mesh(new THREE.BoxGeometry(1.5 * s, 0.3 * s, 0.35 * s), MAT.basaltDark);
  lips.position.set(0, 6.35 * s, 1.35 * s);
  m.add(lips);
  const chin = new THREE.Mesh(new THREE.BoxGeometry(2.2 * s, 0.8 * s, 0.5 * s), MAT.basalt);
  chin.position.set(0, 5.65 * s, 1.25 * s);
  m.add(chin);
  // long ears
  for (const ex of [-1.55, 1.55]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.35 * s, 2.6 * s, 0.9 * s), MAT.basaltDark);
    ear.position.set(ex * s, 8.0 * s, 0.2 * s);
    m.add(ear);
  }
  // red scoria pukao topknot
  const pukao = new THREE.Mesh(new THREE.CylinderGeometry(1.55 * s, 1.7 * s, 1.9 * s, 12), MAT.scoria);
  pukao.position.y = 11.55 * s;
  m.add(pukao);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  g.add(m);
  return m;
}

/** Tiki torch: bamboo/wood pole with a woven cup and flame. */
function addTorch(g, x, y, z, h = 2.6, scale = 1) {
  addCyl(g, 0.09 * scale, 0.12 * scale, h, MAT.bamboo, x, y, z, 7);
  addCyl(g, 0.13 * scale, 0.13 * scale, 0.1 * scale, MAT.bambooDark, x, y + h * 0.5, z, 7);
  addCyl(g, 0.34 * scale, 0.18 * scale, 0.55 * scale, MAT.wovenDark, x, y + h, z, 8);
  addCone(g, 0.26 * scale, 0.85 * scale, MAT.flame, x, y + h + 0.45 * scale, z, 7);
  addCone(g, 0.13 * scale, 0.5 * scale, MAT.flameCore, x, y + h + 0.5 * scale, z, 6);
}

function addDrum(g, x, y, z, scale = 1) {
  addCyl(g, 0.55 * scale, 0.42 * scale, 1.3 * scale, MAT.koa, x, y, z, 10);
  addCyl(g, 0.57 * scale, 0.57 * scale, 0.1 * scale, MAT.tapa, x, y + 1.25 * scale, z, 10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    addBox(g, 0.08 * scale, 0.5 * scale, 0.08 * scale, MAT.tapa, x + Math.cos(a) * 0.5 * scale, y + 0.75 * scale, z + Math.sin(a) * 0.5 * scale);
  }
}

function addBanner(g, x, y, z, color = MAT.hibiscus, poleH = 6) {
  addCyl(g, 0.08, 0.1, poleH, MAT.bamboo, x, y, z, 6);
  addBox(g, 1.5, 0.9, 0.08, color, x + 0.78, y + poleH - 1.1, z);
  addSphere(g, 0.16, MAT.hibiscusPink, x, y + poleH + 0.1, z);
}

/** Woven warrior shield, facing +/-Z. */
function addWovenShield(g, x, y, z, w = 1.0, h = 1.6, rotY = 0) {
  const s = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), MAT.woven);
  s.add(body);
  for (let i = -1; i <= 1; i++) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.12, 0.16), MAT.darkWood);
    band.position.y = i * h * 0.28;
    s.add(band);
  }
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, h + 0.02, 0.17), MAT.hibiscus);
  s.add(stripe);
  s.position.set(x, y, z);
  s.rotation.y = rotY;
  g.add(s);
  return s;
}

function addBasket(g, x, y, z, s = 0.8) {
  addCyl(g, s * 0.55, s * 0.42, s * 0.7, MAT.woven, x, y, z, 9);
  addCyl(g, s * 0.58, s * 0.58, s * 0.08, MAT.wovenDark, x, y + s * 0.62, z, 9);
}

function addGourd(g, x, y, z, s = 1) {
  addSphere(g, 0.5 * s, MAT.gourd, x, y + 0.5 * s, z, 1, 0.95, 1);
  addSphere(g, 0.28 * s, MAT.gourd, x, y + 0.95 * s, z, 1, 0.8, 1);
}

/** Low stilts / posts under a raised floor. */
function addStilts(g, cx, cz, w, d, h, y = 0, mat = MAT.koa) {
  for (const px of [cx - w / 2, cx, cx + w / 2]) {
    for (const pz of [cz - d / 2, cz + d / 2]) {
      addCyl(g, 0.22, 0.26, h, mat, px, y, pz, 7);
    }
  }
}

/** Woven wall panel bands on the +Z face. */
function addWovenBands(g, x, y, z, w, h, face = 1) {
  for (let i = 0; i < 3; i++) {
    addBox(g, w, 0.1, 0.06, MAT.wovenDark, x, y + (h * (i + 1)) / 4, z + face * 0.03);
  }
}

function addDoor(g, x, y, z, w = 1.6, h = 2.6, mat = MAT.darkWood) {
  addBox(g, w, h, 0.22, mat, x, y, z);
  addBox(g, w + 0.5, 0.26, 0.26, MAT.bamboo, x, y + h, z);
  addBox(g, 0.26, h + 0.26, 0.26, MAT.bamboo, x - w / 2 - 0.13, y, z);
  addBox(g, 0.26, h + 0.26, 0.26, MAT.bamboo, x + w / 2 + 0.13, y, z);
}

function pad(g, size, mat = MAT.grass) {
  addBox(g, size, 0.25, size, mat, 0, 0, 0);
}

function addSteps(g, x, z, w, count, rise, run, mat, y = 0, dir = 1) {
  for (let i = 0; i < count; i++) {
    addBox(g, w + i * 0.6, rise, run, mat, x, y + (count - 1 - i) * rise, z + dir * i * run);
  }
}

// ---------------------------------------------------------------------------
// RESIDENTIAL (4)
// ---------------------------------------------------------------------------

/** 1. Palm Hale — thatched beach cottage on low stilts (3x3). */
function buildPalmHale() {
  const g = new THREE.Group();
  g.name = 'polynesian-palm-hale';
  pad(g, 19, MAT.sand);
  addBox(g, 12, 0.08, 9, MAT.grass, -1.5, 0.25, -4.5);
  // Low stilts and raised coral-stone footing
  addStilts(g, -0.5, -0.5, 9.0, 6.4, 1.1, 0.25);
  addBox(g, 9.8, 0.4, 7.2, MAT.teakLight, -0.5, 1.35, -0.5);
  // Woven pandanus walls
  addBox(g, 9.2, 3.0, 6.6, MAT.woven, -0.5, 1.75, -0.5);
  addWovenBands(g, -0.5, 1.75, 2.8, 9.2, 3.0);
  for (const px of [-5.0, -2.0, 1.0, 4.0]) addBox(g, 0.26, 3.0, 0.26, MAT.bamboo, px, 1.75, 2.85);
  // Steep golden thatched hip roof with deep eaves
  addHipRoof(g, 12.4, 4.6, 9.8, MAT.thatch, -0.5, 4.75, -0.5);
  addBox(g, 12.6, 0.3, 10.0, MAT.thatchDark, -0.5, 4.6, -0.5);
  addHipRoof(g, 7.0, 2.4, 5.6, MAT.thatchLight, -0.5, 6.9, -0.5);
  addBox(g, 0.5, 0.5, 2.2, MAT.thatchDark, -0.5, 9.2, -0.5);
  // Door, ladder steps, warm window
  addDoor(g, -0.5, 1.75, 2.85, 1.5, 2.4);
  addBox(g, 2.2, 0.3, 1.0, MAT.coral, -0.5, 1.05, 3.6);
  addBox(g, 2.6, 0.3, 1.0, MAT.coral, -0.5, 0.6, 4.5);
  addBox(g, 1.3, 1.0, 0.16, MAT.warmGlow, 2.6, 2.7, 2.85);
  // Porch deck and details
  addBox(g, 4.0, 0.25, 2.2, MAT.teak, 3.6, 1.35, 3.6);
  addBasket(g, 4.6, 1.6, 3.6, 0.9);
  addGourd(g, 3.0, 1.6, 4.0, 0.8);
  addPalm(g, -7.2, 0.25, -5.4, 1.05, 0.16, 0.6);
  addPalm(g, 7.0, 0.25, -6.0, 0.85, 0.1, 2.4);
  addShrub(g, 6.8, 0.25, 5.6, 1.0);
  return g;
}

/** 2. Lagoon Stilt House — elevated timber & woven-wall bungalow with veranda (3x3). */
function buildLagoonStiltHouse() {
  const g = new THREE.Group();
  g.name = 'polynesian-lagoon-stilt-house';
  pad(g, 19, MAT.sand);
  // Shallow turquoise lagoon water around the stilts
  addBox(g, 18.6, 0.12, 8.0, MAT.lagoon, 0, 0.25, 5.2);
  // Tall stilts
  for (const px of [-5.2, -1.6, 2.0, 5.2]) {
    for (const pz of [-4.6, -1.0, 2.6]) addCyl(g, 0.24, 0.3, 3.0, MAT.koa, px, 0.25, pz, 7);
  }
  // Cross bracing
  for (const pz of [-4.6, 2.6]) {
    const b = addBox(g, 10.6, 0.16, 0.16, MAT.bambooDark, 0, 1.6, pz);
    b.rotation.z = 0.18;
  }
  // Deck platform extending into a veranda on +Z
  addBox(g, 12.0, 0.35, 9.6, MAT.teakLight, 0, 3.25, -0.6);
  // Woven walls
  addBox(g, 10.4, 3.4, 6.4, MAT.woven, 0, 3.6, -1.8);
  addWovenBands(g, 0, 3.6, 1.4, 10.4, 3.4);
  for (const px of [-5.0, -2.5, 0, 2.5, 5.0]) addBox(g, 0.24, 3.4, 0.24, MAT.bamboo, px, 3.6, 1.45);
  // Thatched gable roof, ridge along X
  addGableRoof(g, 12.8, 4.2, 9.0, MAT.thatch, 0, 7.0, -1.6);
  addThatchBands(g, 12.8, 4.2, 9.0, 7.0, 0, -1.6, 3);
  addBox(g, 13.0, 0.4, 0.7, MAT.thatchDark, 0, 11.1, -1.6);
  // Veranda roof extension and railing
  const vr = addBox(g, 11.6, 0.22, 3.4, MAT.thatchDark, 0, 6.6, 3.0);
  vr.rotation.x = 0.22;
  for (const px of [-5.4, 5.4]) addCyl(g, 0.14, 0.16, 3.2, MAT.bamboo, px, 3.6, 3.9, 6);
  addBox(g, 11.6, 0.12, 0.12, MAT.bamboo, 0, 4.6, 4.0);
  for (let i = 0; i < 9; i++) addBox(g, 0.08, 1.0, 0.08, MAT.bamboo, -5.2 + i * 1.3, 3.6, 4.0);
  addDoor(g, 0, 3.6, 1.45, 1.5, 2.6);
  addBox(g, 1.4, 1.0, 0.14, MAT.warmGlow, -3.4, 4.6, 1.45);
  addBox(g, 1.4, 1.0, 0.14, MAT.warmGlow, 3.4, 4.6, 1.45);
  // Ladder down to the sand
  for (const lx of [-0.6, 0.6]) {
    const rail = addBox(g, 0.14, 4.2, 0.14, MAT.bamboo, lx, 0.25, 5.4);
    rail.rotation.x = -0.35;
  }
  for (let i = 0; i < 5; i++) addBox(g, 1.3, 0.1, 0.16, MAT.bambooDark, 0, 0.7 + i * 0.6, 5.9 - i * 0.22);
  // Hammock on the veranda and canoe pulled up
  addBox(g, 2.6, 0.12, 0.9, MAT.tapa, 3.4, 4.1, 2.9);
  addPalm(g, -7.4, 0.25, -6.4, 1.0, 0.18, 1.2);
  addShrub(g, 7.2, 0.25, -6.2, 1.0, MAT.hibiscusPink);
  return g;
}

/** 3. Chief Long Hale — grand high-peaked A-frame thatched hall (3x3). */
function buildChiefLongHale() {
  const g = new THREE.Group();
  g.name = 'polynesian-chief-long-hale';
  pad(g, 19, MAT.grass);
  // Raised coral-stone platform (paepae)
  addBox(g, 16.4, 0.9, 11.0, MAT.coralDark, 0, 0.25, -0.6);
  addBox(g, 15.6, 0.3, 10.2, MAT.coral, 0, 1.15, -0.6);
  // Low woven side walls
  addBox(g, 14.6, 1.6, 8.6, MAT.woven, 0, 1.45, -0.6);
  // High-peaked A-frame thatch reaching almost to the platform
  addGableRoof(g, 16.6, 9.2, 11.6, MAT.thatch, 0, 1.45, -0.6);
  addThatchBands(g, 16.6, 9.2, 11.6, 1.45, 0, -0.6, 5);
  addBox(g, 16.9, 0.5, 0.8, MAT.thatchDark, 0, 10.5, -0.6);
  // Gable end framing and carved ridge finials
  for (const ex of [-8.35, 8.35]) {
    addBox(g, 0.3, 8.6, 0.36, MAT.koa, ex, 1.6, -0.6);
    const fin = addBox(g, 1.2, 1.4, 0.4, MAT.koa, ex + Math.sign(ex) * 0.3, 10.2, -0.6);
    fin.rotation.z = -Math.sign(ex) * 0.5;
  }
  // Tall front gable opening on +X end? Use front (+Z) doorway cut into the thatch base
  addDoor(g, 0, 1.45, 4.0, 1.8, 2.6);
  // Front posts and tapa banners
  for (const px of [-3.2, 3.2]) addCyl(g, 0.22, 0.26, 3.0, MAT.koa, px, 1.45, 5.4, 7);
  addBanner(g, -6.6, 0.25, 6.6, MAT.hibiscus, 5.5);
  addBanner(g, 6.6, 0.25, 6.6, MAT.tapa, 5.5);
  addSteps(g, 0, 5.2, 3.2, 2, 0.45, 0.9, MAT.coral, 0.25);
  addTiki(g, -6.8, 0.25, 4.6, 0.8);
  addPalm(g, 7.4, 0.25, -6.8, 0.95, 0.14, 3.0);
  return g;
}

/** 4. Terraced Island Villa — basalt & teak compound with courtyard palms (4x4). */
function buildTerracedIslandVilla() {
  const g = new THREE.Group();
  g.name = 'polynesian-terraced-island-villa';
  pad(g, 25, MAT.grass);
  // Low basalt compound wall with a front gap
  const wallH = 1.6;
  addBox(g, 23.0, wallH, 0.8, MAT.basalt, 0, 0.25, -11.0);
  addBox(g, 0.8, wallH, 22.0, MAT.basalt, -11.0, 0.25, 0);
  addBox(g, 0.8, wallH, 22.0, MAT.basalt, 11.0, 0.25, 0);
  addBox(g, 8.6, wallH, 0.8, MAT.basalt, -7.2, 0.25, 11.0);
  addBox(g, 8.6, wallH, 0.8, MAT.basalt, 7.2, 0.25, 11.0);
  for (const px of [-2.9, 2.9]) addBox(g, 1.0, 2.6, 1.0, MAT.basaltDark, px, 0.25, 11.0);
  // Terraced basalt platform
  addBox(g, 18.0, 0.7, 10.0, MAT.basaltDark, -1.0, 0.25, -4.6);
  addBox(g, 16.6, 0.6, 8.8, MAT.basalt, -1.0, 0.95, -4.6);
  // Main teak hall
  addBox(g, 14.6, 3.8, 7.2, MAT.teak, -1.0, 1.55, -5.0);
  for (const px of [-8.0, -5.0, -2.0, 1.0, 4.0, 6.0]) addBox(g, 0.3, 3.8, 0.3, MAT.koa, px, 1.55, -1.35);
  addWovenBands(g, -1.0, 1.55, -1.38, 14.0, 3.8);
  addHipRoof(g, 17.6, 4.4, 10.0, MAT.thatch, -1.0, 5.35, -5.0);
  addBox(g, 17.8, 0.3, 10.2, MAT.thatchDark, -1.0, 5.2, -5.0);
  addHipRoof(g, 8.0, 2.0, 4.6, MAT.thatchLight, -1.0, 7.6, -5.0);
  addDoor(g, -1.0, 1.55, -1.35, 2.0, 3.0);
  addBox(g, 1.5, 1.1, 0.14, MAT.warmGlow, -5.0, 2.9, -1.35);
  addBox(g, 1.5, 1.1, 0.14, MAT.warmGlow, 3.0, 2.9, -1.35);
  addSteps(g, -1.0, 0.2, 3.4, 2, 0.5, 0.9, MAT.basaltLight, 0.25);
  // Side pavilion with thatched roof
  for (const [px, pz] of [[6.2, 4.2], [9.4, 4.2], [6.2, 7.6], [9.4, 7.6]]) addCyl(g, 0.18, 0.22, 3.0, MAT.koa, px, 0.25, pz, 7);
  addBox(g, 3.8, 0.3, 4.0, MAT.teakLight, 7.8, 0.25, 5.9);
  addHipRoof(g, 5.0, 2.2, 5.2, MAT.thatch, 7.8, 3.25, 5.9);
  // Courtyard: coral paving, palms, tiki, shrubs
  addBox(g, 9.0, 0.08, 7.0, MAT.coral, -3.0, 0.25, 5.6);
  addPalm(g, -7.6, 0.25, 5.0, 1.0, 0.16, 0.4);
  addPalm(g, -8.0, 0.25, -0.2, 0.8, 0.1, 2.0);
  addTiki(g, 2.2, 0.25, 7.6, 0.9, MAT.basalt);
  addShrub(g, 3.6, 0.25, 3.4, 1.0);
  addShrub(g, -4.0, 0.25, 9.0, 0.9, MAT.hibiscusPink);
  return g;
}


// ---------------------------------------------------------------------------
// CIVIC, LANDMARK, WATERWORKS & PARK (12)
// ---------------------------------------------------------------------------

/** 5. Marae Council Hall (gov_city_hall) — terraced basalt marae with carved teak & thatched pavilion. */
function buildMaraeCouncilHall() {
  const g = new THREE.Group();
  g.name = 'polynesian-marae-council-hall';
  pad(g, 30, MAT.grass);
  // Three stepped basalt terraces of the marae
  addBox(g, 28.0, 0.9, 24.0, MAT.basaltDark, 0, 0.25, -1.0);
  addBox(g, 25.0, 0.9, 20.5, MAT.basalt, 0, 1.15, -1.6);
  addBox(g, 22.0, 0.9, 17.0, MAT.basaltLight, 0, 2.05, -2.2);
  // Upright basalt slabs lining the front terrace edge
  for (let i = 0; i < 9; i++) {
    const sx = -12.0 + i * 3.0;
    if (Math.abs(sx) < 2.5) continue;
    addBox(g, 0.7, 1.8, 0.45, MAT.basaltDark, sx, 1.15, 8.4);
  }
  // Grand council pavilion: carved teak posts
  for (const px of [-8.0, -4.0, 0, 4.0, 8.0]) {
    for (const pz of [-8.0, 3.0]) {
      addCyl(g, 0.36, 0.44, 6.2, MAT.koa, px, 2.95, pz, 8);
      addBox(g, 0.9, 0.5, 0.9, MAT.teakLight, px, 8.7, pz);
      // carved bands
      addCyl(g, 0.46, 0.46, 0.3, MAT.darkWood, px, 4.6, pz, 8);
      addCyl(g, 0.46, 0.46, 0.3, MAT.darkWood, px, 7.2, pz, 8);
    }
  }
  // Rear woven wall and side screens
  addBox(g, 17.0, 5.4, 0.4, MAT.woven, 0, 2.95, -8.3);
  addWovenBands(g, 0, 2.95, -8.05, 17.0, 5.4);
  // High thatched hip roof
  addHipRoof(g, 21.0, 6.6, 15.0, MAT.thatch, 0, 9.15, -2.5);
  addBox(g, 21.2, 0.35, 15.2, MAT.thatchDark, 0, 9.0, -2.5);
  addHipRoof(g, 10.0, 3.0, 7.0, MAT.thatchLight, 0, 12.6, -2.5);
  addBox(g, 0.6, 0.6, 3.0, MAT.thatchDark, 0, 15.4, -2.5);
  // Carved ridge end figures
  for (const dz of [-1.6, 1.6]) {
    const fin = addBox(g, 0.5, 1.8, 0.5, MAT.koa, 0, 15.2, -2.5 + dz);
    fin.rotation.x = Math.sign(dz) * 0.4;
  }
  // Raised chiefly platform, tapa mats and drums inside
  addBox(g, 6.0, 0.5, 3.0, MAT.teak, 0, 2.95, -6.0);
  addBox(g, 5.0, 0.08, 4.0, MAT.tapa, 0, 2.95, -1.0);
  addDrum(g, -6.0, 2.95, -5.5, 1.1);
  addDrum(g, 6.0, 2.95, -5.5, 1.1);
  // Central stair up the terraces
  addBox(g, 5.0, 0.45, 1.4, MAT.basaltLight, 0, 1.15, 9.2);
  addBox(g, 5.6, 0.45, 1.4, MAT.basalt, 0, 0.7, 10.4);
  addBox(g, 6.2, 0.45, 1.4, MAT.basaltDark, 0, 0.25, 11.6);
  // Tiki guardians and torches flanking the stair
  addTiki(g, -4.4, 0.25, 11.0, 1.1, MAT.koa);
  addTiki(g, 4.4, 0.25, 11.0, 1.1, MAT.koa);
  addTorch(g, -7.4, 0.25, 12.0, 3.0);
  addTorch(g, 7.4, 0.25, 12.0, 3.0);
  addBanner(g, -11.5, 0.25, 11.5, MAT.hibiscus, 7.0);
  addBanner(g, 11.5, 0.25, 11.5, MAT.ochre, 7.0);
  addPalm(g, -12.5, 0.25, -11.0, 1.1, 0.14, 0.8);
  addPalm(g, 12.5, 0.25, -11.0, 1.1, 0.14, 2.2);
  return g;
}

/** 6. Moai Sanctuary (tour_landmark) — stepped ahu with three carved moai and red pukao. */
function buildMoaiSanctuary() {
  const g = new THREE.Group();
  g.name = 'polynesian-moai-sanctuary';
  pad(g, 30, MAT.grass);
  // Ceremonial plaza paving in front
  addBox(g, 26.0, 0.1, 12.0, MAT.coral, 0, 0.25, 7.5);
  // Stepped ahu platform
  addBox(g, 27.0, 1.2, 10.0, MAT.basaltDark, 0, 0.25, -5.0);
  addBox(g, 25.0, 1.4, 8.4, MAT.basalt, 0, 1.45, -5.2);
  // Rear retaining wall of fitted basalt blocks
  addBox(g, 26.0, 3.4, 1.4, MAT.basaltLight, 0, 0.25, -10.4);
  for (let i = 0; i < 8; i++) addBox(g, 0.12, 3.4, 0.1, MAT.basaltDark, -11.5 + i * 3.3, 0.25, -9.68);
  // Three towering moai facing +Z (the plaza / sea)
  addMoai(g, -7.6, 2.85, -5.4, 1.0);
  addMoai(g, 0, 2.85, -5.4, 1.12);
  addMoai(g, 7.6, 2.85, -5.4, 1.0);
  // Fallen pukao and offerings at the base
  const fallen = addCyl(g, 1.2, 1.3, 1.5, MAT.scoria, 11.0, 0.25, 1.6, 12);
  fallen.rotation.z = Math.PI / 2;
  addBox(g, 2.2, 0.6, 1.4, MAT.basaltLight, -10.5, 0.25, 2.2);
  addSphere(g, 0.4, MAT.white, -10.5, 1.1, 2.2);
  // Torches and palms at the plaza corners
  addTorch(g, -11.5, 0.25, 11.5, 3.2);
  addTorch(g, 11.5, 0.25, 11.5, 3.2);
  addPalm(g, -13.0, 0.25, -1.0, 1.1, 0.16, 1.0);
  addPalm(g, 13.0, 0.25, -1.5, 1.0, 0.12, 2.6);
  return g;
}

/** 7. Luau Pavilion (art_theater) — open-air torchlit feast & dance pavilion with totems. */
function buildLuauPavilion() {
  const g = new THREE.Group();
  g.name = 'polynesian-luau-pavilion';
  pad(g, 26, MAT.sand);
  // Dance floor of woven mats
  addBox(g, 14.0, 0.1, 10.0, MAT.woven, 0, 0.25, 0.5);
  // Open pavilion posts
  for (const px of [-8.5, -3.0, 3.0, 8.5]) {
    for (const pz of [-6.5, 6.0]) addCyl(g, 0.28, 0.34, 5.6, MAT.koa, px, 0.25, pz, 8);
  }
  addBox(g, 18.0, 0.4, 0.4, MAT.teak, 0, 5.6, -6.5);
  addBox(g, 18.0, 0.4, 0.4, MAT.teak, 0, 5.6, 6.0);
  // Broad thatched gable roof
  addGableRoof(g, 20.0, 4.6, 15.6, MAT.thatch, 0, 5.85, -0.25);
  addThatchBands(g, 20.0, 4.6, 15.6, 5.85, 0, -0.25, 3);
  addBox(g, 20.2, 0.45, 0.8, MAT.thatchDark, 0, 10.3, -0.25);
  // Feast table with fruit and leaves
  addBox(g, 7.0, 0.2, 2.0, MAT.teakLight, 0, 1.1, -3.6);
  for (const tx of [-3.0, 3.0]) addBox(g, 0.3, 0.85, 1.6, MAT.koa, tx, 0.25, -3.6);
  for (const [fx, col] of [[-2.2, MAT.hibiscus], [-1.0, MAT.ochre], [0.4, MAT.palmLeaf], [1.6, MAT.hibiscusPink], [2.6, MAT.ochre]]) {
    addSphere(g, 0.32, col, fx, 1.55, -3.6);
  }
  // Drums and carved totems
  addDrum(g, -6.4, 0.25, -3.8, 1.2);
  addDrum(g, -7.6, 0.25, -2.4, 0.9);
  addTiki(g, -9.6, 0.25, 7.8, 1.3, MAT.koa);
  addTiki(g, 9.6, 0.25, 7.8, 1.3, MAT.koa);
  addTiki(g, 6.6, 0.25, -4.2, 1.0, MAT.darkWood);
  // Ring of tiki torches
  for (const [tx, tz] of [[-11, 2], [11, 2], [-6, 10.5], [0, 11.2], [6, 10.5]]) addTorch(g, tx, 0.25, tz, 2.8);
  // Flower garlands strung between front posts
  const garland = addBox(g, 17.0, 0.18, 0.18, MAT.hibiscusPink, 0, 5.0, 6.1);
  garland.rotation.z = 0.0;
  addPalm(g, -11.0, 0.25, -9.5, 1.0, 0.16, 0.5);
  addPalm(g, 11.0, 0.25, -9.5, 1.0, 0.16, 2.8);
  return g;
}

/** 8. Wayfinder House (tour_museum) — canoe-builders & star-navigation hall with hanging canoe model. */
function buildWayfinderHouse() {
  const g = new THREE.Group();
  g.name = 'polynesian-wayfinder-house';
  pad(g, 26, MAT.grass);
  addBox(g, 20.0, 0.8, 15.0, MAT.coralDark, 0, 0.25, -1.5);
  // Hall body: teak lower walls, woven upper
  addBox(g, 18.0, 2.2, 12.0, MAT.teak, 0, 1.05, -1.5);
  addBox(g, 17.6, 3.0, 11.6, MAT.woven, 0, 3.25, -1.5);
  addWovenBands(g, 0, 3.25, 4.32, 17.6, 3.0);
  for (const px of [-8.6, -5.2, -1.8, 1.8, 5.2, 8.6]) addBox(g, 0.3, 5.2, 0.3, MAT.koa, px, 1.05, 4.55);
  // High thatched roof
  addGableRoof(g, 20.4, 5.6, 14.6, MAT.thatch, 0, 6.25, -1.5);
  addThatchBands(g, 20.4, 5.6, 14.6, 6.25, 0, -1.5, 4);
  addBox(g, 20.6, 0.45, 0.8, MAT.thatchDark, 0, 11.7, -1.5);
  addDoor(g, 0, 1.05, 4.6, 2.4, 3.6);
  // Porch canopy
  for (const px of [-3.2, 3.2]) addCyl(g, 0.2, 0.24, 4.2, MAT.koa, px, 1.05, 7.2, 7);
  const canopy = addBox(g, 8.0, 0.25, 3.4, MAT.thatchDark, 0, 5.0, 6.2);
  canopy.rotation.x = 0.18;
  // Hanging canoe model suspended under the porch from two bamboo poles
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 5.6, 8), MAT.koa);
  hull.rotation.z = Math.PI / 2;
  hull.scale.set(1, 1, 0.7);
  hull.position.set(0, 4.0, 6.6);
  g.add(hull);
  for (const dir of [1, -1]) {
    const tip = addCone(g, 0.42, 1.2, MAT.koa, dir * 3.3, 3.6, 6.6, 6);
    tip.rotation.z = -dir * Math.PI / 2;
    tip.scale.z = 0.7;
  }
  for (const rx of [-1.8, 1.8]) addBox(g, 0.06, 1.0, 0.06, MAT.tapa, rx, 4.2, 6.6);
  // Star compass stones in front and paddles leaning by the door
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addCyl(g, 0.35, 0.4, 0.5, MAT.basalt, 8.0 + Math.cos(a) * 2.2, 0.25, 8.0 + Math.sin(a) * 2.2, 6);
  }
  addCyl(g, 0.45, 0.5, 0.7, MAT.basaltLight, 8.0, 0.25, 8.0, 8);
  for (const px of [-6.0, -5.4]) {
    const paddle = addBox(g, 0.16, 3.2, 0.1, MAT.teakLight, px, 1.05, 4.8);
    paddle.rotation.z = 0.12;
    addBox(g, 0.5, 1.0, 0.08, MAT.teakLight, px - 0.2, 3.4, 4.8);
  }
  addPalm(g, -10.5, 0.25, 8.5, 1.0, 0.16, 1.4);
  return g;
}

/** 9. Canoe Festival Arena (tour_stadium) — circular coral-stone plaza with banners & drums. */
function buildCanoeFestivalArena() {
  const g = new THREE.Group();
  g.name = 'polynesian-canoe-festival-arena';
  pad(g, 28, MAT.grass);
  // Circular coral-stone plaza and stepped seating ring
  const ring1 = new THREE.Mesh(new THREE.CylinderGeometry(12.6, 13.0, 1.0, 28), MAT.coralDark);
  ring1.position.y = 0.75;
  g.add(ring1);
  const ring2 = new THREE.Mesh(new THREE.CylinderGeometry(10.6, 10.8, 0.9, 28), MAT.coral);
  ring2.position.y = 1.7;
  g.add(ring2);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(8.4, 8.4, 0.12, 28), MAT.sand);
  floor.position.y = 2.2;
  g.add(floor);
  // Central festival canoe on display stands
  for (const sx of [-2.2, 2.2]) addBox(g, 0.4, 0.9, 1.6, MAT.koa, sx, 2.26, 0);
  const canoe = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 7.0, 8), MAT.koa);
  canoe.rotation.z = Math.PI / 2;
  canoe.scale.set(1, 1, 0.6);
  canoe.position.set(0, 3.5, 0);
  g.add(canoe);
  for (const dir of [1, -1]) {
    const tip = addCone(g, 0.66, 1.6, MAT.teak, dir * 4.2, 3.1, 0, 6);
    tip.rotation.z = -dir * Math.PI / 2;
    tip.scale.z = 0.6;
  }
  addBox(g, 6.4, 0.1, 0.9, MAT.teakLight, 0, 3.85, 0);
  // Drums around the canoe
  for (const [dx, dz] of [[-5.0, 3.6], [5.0, 3.6], [-5.0, -3.6], [5.0, -3.6]]) addDrum(g, dx, 2.26, dz, 1.1);
  // Festival banners around the outer ring
  const cols = [MAT.hibiscus, MAT.ochre, MAT.teal, MAT.tapa];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addBanner(g, Math.cos(a) * 12.6, 0.25, Math.sin(a) * 12.6, cols[i % 4], 6.5);
  }
  addTorch(g, -12.0, 0.25, 11.0, 3.0);
  addTorch(g, 12.0, 0.25, 11.0, 3.0);
  return g;
}

/** 10. Elders' Court (gov_courthouse) — open basalt court under a thatched roof. */
function buildEldersCourt() {
  const g = new THREE.Group();
  g.name = 'polynesian-elders-court';
  pad(g, 26, MAT.grass);
  // Basalt court paving and low perimeter wall
  addBox(g, 21.0, 0.5, 18.0, MAT.basaltDark, 0, 0.25, -0.5);
  addBox(g, 20.0, 0.15, 17.0, MAT.basalt, 0, 0.75, -0.5);
  addBox(g, 21.0, 1.2, 0.7, MAT.basalt, 0, 0.75, -9.2);
  addBox(g, 0.7, 1.2, 18.0, MAT.basalt, -10.2, 0.75, -0.5);
  addBox(g, 0.7, 1.2, 18.0, MAT.basalt, 10.2, 0.75, -0.5);
  // Open-sided thatched pavilion over the court
  for (const px of [-7.0, 0, 7.0]) {
    for (const pz of [-6.5, 5.0]) addCyl(g, 0.3, 0.36, 5.2, MAT.koa, px, 0.9, pz, 8);
  }
  addGableRoof(g, 18.0, 4.6, 14.6, MAT.thatch, 0, 6.1, -0.75);
  addThatchBands(g, 18.0, 4.6, 14.6, 6.1, 0, -0.75, 3);
  addBox(g, 18.2, 0.45, 0.8, MAT.thatchDark, 0, 10.55, -0.75);
  // Elders' stone seats in a semicircle and the speaker's stone
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.15 + (0.7 * i) / 6);
    addBox(g, 1.4, 0.8, 1.2, MAT.basaltLight, Math.cos(a) * 5.6, 0.9, -6.2 + Math.sin(a) * 4.6);
    addBox(g, 1.4, 1.6, 0.35, MAT.basaltDark, Math.cos(a) * 6.3, 0.9, -6.8 + Math.sin(a) * 5.2);
  }
  addCyl(g, 0.7, 0.9, 2.4, MAT.basaltLight, 0, 0.9, 1.0, 7);
  addTiki(g, 0, 3.3, 1.0, 0.7, MAT.koa);
  // Tapa mats and entrance posts
  addBox(g, 4.0, 0.06, 3.0, MAT.tapa, 0, 0.9, 4.0);
  for (const px of [-2.6, 2.6]) addBox(g, 0.9, 2.4, 0.9, MAT.basaltDark, px, 0.25, 10.0);
  addPalm(g, -11.0, 0.25, 10.5, 0.9, 0.14, 0.3);
  addPalm(g, 11.0, 0.25, 10.5, 0.9, 0.14, 2.5);
  return g;
}


/** 11. Warrior Watch Post (police_station / police_hq) — bamboo & timber lookout tower with woven shields. */
function buildWarriorWatchPost() {
  const g = new THREE.Group();
  g.name = 'polynesian-warrior-watch-post';
  pad(g, 22, MAT.grass);
  // Basalt footing and guard hut
  addBox(g, 12.0, 0.6, 11.0, MAT.basaltDark, -2.0, 0.25, -1.5);
  addBox(g, 9.0, 3.4, 8.0, MAT.woven, -3.0, 0.85, -2.0);
  addWovenBands(g, -3.0, 0.85, 2.02, 9.0, 3.4);
  for (const px of [-7.2, -4.4, -1.6, 1.2]) addBox(g, 0.26, 3.4, 0.26, MAT.bamboo, px, 0.85, 2.05);
  addHipRoof(g, 11.0, 3.6, 10.0, MAT.thatch, -3.0, 4.25, -2.0);
  addBox(g, 11.2, 0.3, 10.2, MAT.thatchDark, -3.0, 4.1, -2.0);
  addDoor(g, -3.0, 0.85, 2.05, 1.6, 2.6);
  // Lookout tower: four splayed bamboo legs
  const tx = 5.6, tz = -2.5;
  for (const [dx, dz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) {
    const leg = addCyl(g, 0.2, 0.28, 11.0, MAT.bamboo, tx + dx, 0.25, tz + dz, 7);
    leg.rotation.z = dx * 0.025;
    leg.rotation.x = -dz * 0.025;
  }
  for (const ly of [3.6, 7.0]) {
    addBox(g, 4.0, 0.16, 0.16, MAT.bambooDark, tx, ly, tz - 1.7);
    addBox(g, 4.0, 0.16, 0.16, MAT.bambooDark, tx, ly, tz + 1.7);
    addBox(g, 0.16, 0.16, 4.0, MAT.bambooDark, tx - 1.7, ly, tz);
    addBox(g, 0.16, 0.16, 4.0, MAT.bambooDark, tx + 1.7, ly, tz);
  }
  // Platform, railing and thatched cap
  addBox(g, 5.0, 0.3, 5.0, MAT.teakLight, tx, 11.0, tz);
  for (const [dx, dz, w, d] of [[0, -2.4, 5.0, 0.12], [0, 2.4, 5.0, 0.12], [-2.4, 0, 0.12, 5.0], [2.4, 0, 0.12, 5.0]]) {
    addBox(g, w, 0.12, d, MAT.bamboo, tx + dx, 12.2, tz + dz);
  }
  for (const [dx, dz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) addCyl(g, 0.12, 0.12, 3.0, MAT.bamboo, tx + dx, 11.3, tz + dz, 6);
  addHipRoof(g, 6.2, 2.4, 6.2, MAT.thatch, tx, 14.3, tz);
  // Ladder
  for (const lx of [-0.45, 0.45]) {
    const rail = addBox(g, 0.12, 11.4, 0.12, MAT.bamboo, tx + lx, 0.25, tz + 3.0);
    rail.rotation.x = -0.12;
  }
  for (let i = 0; i < 10; i++) addBox(g, 1.0, 0.1, 0.1, MAT.bambooDark, tx, 1.0 + i * 1.0, tz + 3.1 - i * 0.12);
  // Woven shields and spears
  addWovenShield(g, -5.4, 2.6, 2.2, 1.0, 1.7);
  addWovenShield(g, -0.6, 2.6, 2.2, 1.0, 1.7);
  addWovenShield(g, tx, 9.4, tz + 1.95, 1.1, 1.6);
  for (const sx of [2.0, 2.4, 2.8]) {
    const sp = addCyl(g, 0.05, 0.05, 4.2, MAT.bamboo, sx, 0.85, 2.4, 6);
    sp.rotation.z = -0.12;
    addCone(g, 0.12, 0.5, MAT.basaltDark, sx + 0.5, 4.9, 2.4, 5);
  }
  addBanner(g, 8.8, 0.25, 6.5, MAT.hibiscus, 6.0);
  addPalm(g, -8.6, 0.25, 7.0, 0.9, 0.14, 1.0);
  return g;
}

/** 12. Bucket Fire Hut (fire_station / fire_hq). */
function buildBucketFireHut() {
  const g = new THREE.Group();
  g.name = 'polynesian-bucket-fire-hut';
  pad(g, 22, MAT.sand);
  addBox(g, 13.0, 0.5, 10.0, MAT.coralDark, -1.5, 0.25, -1.5);
  // Open-front hut
  addBox(g, 11.0, 3.6, 8.0, MAT.woven, -1.5, 0.75, -2.0);
  addBox(g, 7.0, 3.0, 0.2, MAT.darkWood, -1.5, 0.75, 2.05);
  for (const px of [-6.6, -3.2, 0.2, 3.6]) addCyl(g, 0.2, 0.24, 3.6, MAT.bamboo, px, 0.75, 2.1, 7);
  addGableRoof(g, 13.0, 4.0, 10.4, MAT.thatch, -1.5, 4.35, -2.0);
  addThatchBands(g, 13.0, 4.0, 10.4, 4.35, -1.5, -2.0, 3);
  addBox(g, 13.2, 0.4, 0.7, MAT.thatchDark, -1.5, 8.2, -2.0);
  // Water gourds, buckets and sand baskets
  for (const [gx, gz] of [[-5.0, 4.4], [-3.8, 4.8], [-4.4, 5.8]]) addGourd(g, gx, 0.25, gz, 1.2);
  for (const [bx, bz] of [[1.6, 4.6], [2.8, 4.6], [2.2, 5.7]]) addBasket(g, bx, 0.25, bz, 1.0);
  addCyl(g, 1.1, 1.2, 1.2, MAT.basalt, 6.6, 0.25, 3.6, 10);
  addCyl(g, 0.95, 0.95, 0.1, MAT.lagoon, 6.6, 1.35, 3.6, 10);
  // Rack of bamboo fire poles
  addBox(g, 4.0, 0.16, 0.16, MAT.bambooDark, 6.4, 2.4, -5.6);
  for (const px of [4.6, 8.2]) addCyl(g, 0.1, 0.12, 2.4, MAT.bamboo, px, 0.25, -5.6, 6);
  for (let i = 0; i < 4; i++) {
    const p = addCyl(g, 0.07, 0.07, 3.4, MAT.bamboo, 5.2 + i * 0.8, 0.25, -5.3, 6);
    p.rotation.x = -0.2;
  }
  // Signal drum on a post
  addCyl(g, 0.16, 0.2, 3.2, MAT.koa, -8.4, 0.25, 5.6, 7);
  addDrum(g, -8.4, 3.45, 5.6, 1.0);
  addTorch(g, 8.6, 0.25, 7.4, 2.8);
  return g;
}

/** 13. Herbal Healer Hale (health_hospital / health_clinic). */
function buildHerbalHealerHale() {
  const g = new THREE.Group();
  g.name = 'polynesian-herbal-healer-hale';
  pad(g, 22, MAT.grass);
  addBox(g, 13.0, 0.7, 10.0, MAT.coralDark, -1.0, 0.25, -1.5);
  addBox(g, 11.6, 3.4, 8.6, MAT.woven, -1.0, 0.95, -1.5);
  addWovenBands(g, -1.0, 0.95, 2.82, 11.6, 3.4);
  for (const px of [-6.4, -3.7, -1.0, 1.7, 4.4]) addBox(g, 0.26, 3.4, 0.26, MAT.bamboo, px, 0.95, 2.85);
  // Rounded thatched roof: hip with a soft cap
  addHipRoof(g, 14.4, 4.8, 11.4, MAT.thatch, -1.0, 4.35, -1.5);
  addBox(g, 14.6, 0.3, 11.6, MAT.thatchDark, -1.0, 4.2, -1.5);
  addHipRoof(g, 7.0, 2.2, 5.6, MAT.thatchLight, -1.0, 6.9, -1.5);
  addDoor(g, -1.0, 0.95, 2.85, 1.7, 2.6);
  addBox(g, 1.2, 0.9, 0.14, MAT.warmGlow, -4.4, 2.2, 2.85);
  addBox(g, 1.2, 0.9, 0.14, MAT.warmGlow, 2.4, 2.2, 2.85);
  // Herb drying rack with hanging bundles
  for (const px of [6.4, 9.4]) addCyl(g, 0.1, 0.12, 3.0, MAT.bamboo, px, 0.25, 4.6, 6);
  addBox(g, 3.4, 0.12, 0.12, MAT.bambooDark, 7.9, 3.1, 4.6);
  for (let i = 0; i < 4; i++) addCone(g, 0.28, 1.1, i % 2 ? MAT.palmLeaf : MAT.grassDark, 6.8 + i * 0.75, 1.9, 4.6, 6).rotation.x = Math.PI;
  // Healing stones, ti plants, mortar
  for (const [sx, sz, s] of [[-7.6, 5.4, 1.0], [-6.4, 6.2, 0.7], [-8.2, 6.6, 0.6]]) addSphere(g, 0.6 * s, MAT.basaltLight, sx, 0.25 + 0.35 * s, sz, 1.2, 0.7, 1);
  addShrub(g, 7.8, 0.25, -6.6, 1.1, MAT.palmLeafLight);
  addShrub(g, -8.0, 0.25, -6.4, 1.0);
  addCyl(g, 0.5, 0.4, 0.5, MAT.basalt, 4.6, 0.25, 6.0, 8);
  return g;
}

/** 14. Navigator School (edu_elementary / edu_university). */
function buildNavigatorSchool() {
  const g = new THREE.Group();
  g.name = 'polynesian-navigator-school';
  pad(g, 24, MAT.sand);
  // Open-sided teaching hale
  addBox(g, 16.0, 0.6, 11.0, MAT.coralDark, 0, 0.25, -3.0);
  for (const px of [-7.0, -3.5, 0, 3.5, 7.0]) {
    for (const pz of [-7.5, 1.5]) addCyl(g, 0.22, 0.28, 4.4, MAT.koa, px, 0.85, pz, 7);
  }
  addBox(g, 15.0, 3.2, 0.3, MAT.woven, 0, 0.85, -7.6);
  addGableRoof(g, 18.0, 4.4, 12.4, MAT.thatch, 0, 5.25, -3.0);
  addThatchBands(g, 18.0, 4.4, 12.4, 5.25, 0, -3.0, 3);
  addBox(g, 18.2, 0.4, 0.7, MAT.thatchDark, 0, 9.5, -3.0);
  // Woven mats for students and a star chart board
  for (const mz of [-5.4, -3.2, -1.0]) addBox(g, 11.0, 0.08, 1.4, MAT.tapa, 0, 0.85, mz);
  addBox(g, 4.6, 2.6, 0.16, MAT.darkWood, 0, 1.6, -7.35);
  for (let i = 0; i < 9; i++) {
    addSphere(g, 0.1, MAT.white, -1.8 + (i % 3) * 1.8 + (i % 2) * 0.3, 2.2 + Math.floor(i / 3) * 0.7, -7.24);
  }
  // Stick chart of bamboo strips and cowrie shells on the sand
  for (let i = 0; i < 4; i++) {
    const s = addBox(g, 6.0, 0.08, 0.1, MAT.bamboo, -6.0, 0.27, 5.0 + i * 0.9);
    s.rotation.y = (i - 1.5) * 0.25;
  }
  const cross = addBox(g, 5.0, 0.08, 0.1, MAT.bambooDark, -6.0, 0.3, 6.4);
  cross.rotation.y = Math.PI / 2.4;
  for (const [cx, cz] of [[-8.4, 5.2], [-4.0, 6.0], [-6.2, 8.0], [-3.6, 7.6]]) addSphere(g, 0.25, MAT.white, cx, 0.45, cz, 1.3, 0.6, 1);
  // Training canoe and palm
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 5.0, 8), MAT.koa);
  hull.rotation.z = Math.PI / 2;
  hull.scale.set(1, 1, 0.65);
  hull.position.set(6.4, 0.65, 6.4);
  g.add(hull);
  addPalm(g, 9.6, 0.25, -8.6, 1.0, 0.14, 2.0);
  addPalm(g, -10.0, 0.25, -8.0, 0.9, 0.12, 0.6);
  return g;
}

/** 15. Rainwater Cistern (waterworks) — carved volcanic catch-basin & thatched bamboo aqueduct cistern. */
function buildRainwaterCistern() {
  const g = new THREE.Group();
  g.name = 'polynesian-rainwater-cistern';
  pad(g, 20, MAT.grass);
  // Carved basalt cistern basin
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.0, 3.2, 14), MAT.basalt);
  outer.position.set(-2.0, 1.85, -1.0);
  g.add(outer);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.35, 6, 18), MAT.basaltLight);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(-2.0, 3.45, -1.0);
  g.add(rim);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.1, 14), MAT.lagoon);
  water.position.set(-2.0, 3.2, -1.0);
  g.add(water);
  // Carved bands
  const band = new THREE.Mesh(new THREE.TorusGeometry(4.85, 0.16, 5, 18), MAT.basaltDark);
  band.rotation.x = Math.PI / 2;
  band.position.set(-2.0, 1.6, -1.0);
  g.add(band);
  // Thatched shelter over the cistern on bamboo posts
  for (const [px, pz] of [[-6.2, -5.0], [2.2, -5.0], [-6.2, 3.0], [2.2, 3.0]]) addCyl(g, 0.18, 0.22, 6.4, MAT.bamboo, px, 0.25, pz, 7);
  addHipRoof(g, 10.4, 3.2, 10.0, MAT.thatch, -2.0, 6.65, -1.0);
  addBox(g, 10.6, 0.25, 10.2, MAT.thatchDark, -2.0, 6.5, -1.0);
  // Bamboo aqueduct carrying rainwater from a raised catch trough
  for (const [px, ph] of [[4.6, 4.6], [7.4, 5.4]]) {
    addCyl(g, 0.14, 0.18, ph, MAT.bamboo, px, 0.25, -1.0, 6);
  }
  const aqueduct = addCyl(g, 0.28, 0.28, 7.0, MAT.bambooDark, 0, 0, -1.0, 8);
  aqueduct.rotation.z = Math.PI / 2 - 0.12;
  aqueduct.position.set(5.4, 5.2, -1.0);
  addBox(g, 2.2, 0.5, 2.2, MAT.bamboo, 8.4, 5.4, -1.0);
  // Gourds and stone steps
  addGourd(g, 4.8, 0.25, 4.6, 1.1);
  addGourd(g, 6.0, 0.25, 5.2, 0.9);
  addBox(g, 2.4, 0.5, 1.2, MAT.basaltLight, -2.0, 0.25, 4.6);
  addPalm(g, -8.0, 0.25, 6.6, 0.85, 0.14, 1.2);
  return g;
}

/** 16. Palm & Tiki Grove (park) — palms, hibiscus, stone tiki and turquoise tidepool. */
function buildPalmTikiGrove() {
  const g = new THREE.Group();
  g.name = 'polynesian-palm-tiki-grove';
  pad(g, 24, MAT.grass);
  // Turquoise tidepool ringed with basalt and coral stones
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.12, 18), MAT.lagoon);
  pool.position.set(3.6, 0.3, 3.8);
  g.add(pool);
  const poolDeep = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.13, 14), MAT.lagoonDeep);
  poolDeep.position.set(3.6, 0.31, 3.8);
  g.add(poolDeep);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    addSphere(g, 0.55 + (i % 3) * 0.12, i % 2 ? MAT.basalt : MAT.coralDark, 3.6 + Math.cos(a) * 4.6, 0.5, 3.8 + Math.sin(a) * 4.6, 1.2, 0.7, 1);
  }
  // Stone tiki on a coral platform
  addBox(g, 3.4, 0.6, 3.4, MAT.coralDark, -4.6, 0.25, -3.6);
  addTiki(g, -4.6, 0.85, -3.6, 1.6, MAT.basalt, 0.3);
  // Palms
  addPalm(g, -8.4, 0.25, 6.6, 1.25, 0.18, 0.4);
  addPalm(g, 8.6, 0.25, -7.4, 1.15, 0.14, 2.4);
  addPalm(g, -7.6, 0.25, -8.2, 1.0, 0.2, 1.2);
  addPalm(g, 8.4, 0.25, 7.8, 0.9, 0.12, 3.4);
  addPalm(g, 0.6, 0.25, -9.0, 1.05, 0.16, 5.0);
  // Hibiscus shrubs, coral path, bench log
  addShrub(g, -2.0, 0.25, 8.4, 1.1);
  addShrub(g, -9.0, 0.25, 0.4, 1.0, MAT.hibiscusPink);
  addShrub(g, 4.6, 0.25, -4.6, 1.0);
  addShrub(g, 9.2, 0.25, 0.6, 0.9, MAT.hibiscusPink);
  for (let i = 0; i < 5; i++) addCyl(g, 0.6, 0.6, 0.08, MAT.coral, -6.0 + i * 1.4, 0.25, 1.6 + i * 0.3, 8);
  const log = addCyl(g, 0.35, 0.35, 3.2, MAT.koa, -1.0, 0, -6.0, 8);
  log.rotation.z = Math.PI / 2;
  log.position.set(-1.0, 0.6, -6.0);
  addTorch(g, -10.0, 0.25, 9.6, 2.6);
  addTorch(g, 10.0, 0.25, -10.0, 2.6);
  return g;
}


// ---------------------------------------------------------------------------
// DRAFT ANIMALS — horses & oxen face +X (the vehicle nose), hooves on Y = 0.
// Local animal frame: body centred on x = 0, head toward +X, tail toward -X.
// ---------------------------------------------------------------------------
const DRAFT = {
  bay: new THREE.MeshStandardMaterial({ color: 0x6b3f22, roughness: 0.86, metalness: 0.02 }),
  chestnut: new THREE.MeshStandardMaterial({ color: 0x8a4a26, roughness: 0.86, metalness: 0.02 }),
  black: new THREE.MeshStandardMaterial({ color: 0x2a2422, roughness: 0.8, metalness: 0.02 }),
  grey: new THREE.MeshStandardMaterial({ color: 0xa39d95, roughness: 0.86, metalness: 0.02 }),
  dun: new THREE.MeshStandardMaterial({ color: 0xb08a55, roughness: 0.88, metalness: 0.02 }),
  mane: new THREE.MeshStandardMaterial({ color: 0x1f1712, roughness: 0.9, metalness: 0.0 }),
  ox: new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.9, metalness: 0.02 }),
  oxDark: new THREE.MeshStandardMaterial({ color: 0x4e3724, roughness: 0.9, metalness: 0.02 }),
  oxRed: new THREE.MeshStandardMaterial({ color: 0x7a4630, roughness: 0.9, metalness: 0.02 }),
  horn: new THREE.MeshStandardMaterial({ color: 0xe9dcbb, roughness: 0.62, metalness: 0.02 }),
  leather: new THREE.MeshStandardMaterial({ color: 0x3b2718, roughness: 0.72, metalness: 0.04 }),
  hoof: new THREE.MeshStandardMaterial({ color: 0x26201c, roughness: 0.7, metalness: 0.04 }),
  eye: new THREE.MeshStandardMaterial({ color: 0x100c0a, roughness: 0.4, metalness: 0.0 }),
};

/** Low-poly draft horse. Collar sits at local x ≈ 0.5·s, shoulder top ≈ 1.42·s. */
function addDraftHorse(g, x, z, s = 1, coat = DRAFT.bay, mane = DRAFT.mane) {
  const h = new THREE.Group();
  h.name = 'draft-horse';
  h.position.set(x, 0, z);
  for (const [lx, lz] of [[-0.46, -0.17], [-0.46, 0.17], [0.42, -0.17], [0.42, 0.17]]) {
    addBox(h, 0.15 * s, 0.9 * s, 0.14 * s, coat, lx * s, 0, lz * s);
    addBox(h, 0.17 * s, 0.08 * s, 0.16 * s, DRAFT.hoof, lx * s + 0.01 * s, 0, lz * s);
  }
  // Barrel torso & chest
  addBox(h, 1.42 * s, 0.6 * s, 0.56 * s, coat, -0.04 * s, 0.82 * s, 0);
  addBox(h, 0.3 * s, 0.5 * s, 0.5 * s, coat, 0.6 * s, 0.84 * s, 0);
  // Arched neck rising toward +X
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.32 * s, 0.78 * s, 0.3 * s), coat);
  neck.position.set(0.76 * s, 1.52 * s, 0);
  neck.rotation.z = -0.42;
  h.add(neck);
  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.1 * s, 0.7 * s, 0.12 * s), mane);
  crest.position.set(0.62 * s, 1.58 * s, 0);
  crest.rotation.z = -0.42;
  h.add(crest);
  // Head & muzzle pointing +X
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.56 * s, 0.27 * s, 0.26 * s), coat);
  head.position.set(1.1 * s, 1.84 * s, 0);
  head.rotation.z = -0.25;
  h.add(head);
  addBox(h, 0.16 * s, 0.17 * s, 0.21 * s, mane, 1.33 * s, 1.66 * s, 0);
  for (const sz of [-1, 1]) {
    const ear = addCone(h, 0.055 * s, 0.22 * s, coat, 0.9 * s, 1.98 * s, sz * 0.09 * s, 5);
    ear.rotation.z = 0.15;
    addBox(h, 0.05 * s, 0.06 * s, 0.03 * s, DRAFT.eye, 1.12 * s, 1.86 * s, sz * 0.135 * s);
    // Bridle cheek straps
    addBox(h, 0.3 * s, 0.04 * s, 0.025 * s, DRAFT.leather, 1.12 * s, 1.8 * s, sz * 0.14 * s);
  }
  // Forelock
  addBox(h, 0.12 * s, 0.12 * s, 0.14 * s, mane, 0.9 * s, 1.96 * s, 0);
  // Flowing tail
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.13 * s, 0.66 * s, 0.13 * s), mane);
  tail.position.set(-0.82 * s, 1.02 * s, 0);
  tail.rotation.z = 0.38;
  h.add(tail);
  // Harness: collar, hames top, girth, breeching strap, back strap
  addBox(h, 0.12 * s, 0.6 * s, 0.64 * s, DRAFT.leather, 0.5 * s, 0.8 * s, 0);
  addBox(h, 0.14 * s, 0.08 * s, 0.4 * s, DRAFT.leather, 0.5 * s, 1.4 * s, 0);
  addBox(h, 0.12 * s, 0.64 * s, 0.6 * s, DRAFT.leather, -0.1 * s, 0.8 * s, 0);
  addBox(h, 0.08 * s, 0.5 * s, 0.6 * s, DRAFT.leather, -0.62 * s, 0.86 * s, 0);
  addBox(h, 1.12 * s, 0.04 * s, 0.07 * s, DRAFT.leather, -0.06 * s, 1.42 * s, 0);
  g.add(h);
  return h;
}

/** Low-poly draft ox/bull. Neck top ≈ 1.36·s, head toward +X, horns swept outward. */
function addDraftOx(g, x, z, s = 1, coat = DRAFT.ox) {
  const o = new THREE.Group();
  o.name = 'draft-ox';
  o.position.set(x, 0, z);
  for (const [lx, lz] of [[-0.5, -0.22], [-0.5, 0.22], [0.46, -0.22], [0.46, 0.22]]) {
    addBox(o, 0.18 * s, 0.74 * s, 0.17 * s, coat, lx * s, 0, lz * s);
    addBox(o, 0.2 * s, 0.07 * s, 0.19 * s, DRAFT.hoof, lx * s + 0.01 * s, 0, lz * s);
  }
  // Heavy barrel body with shoulder hump
  addBox(o, 1.5 * s, 0.72 * s, 0.72 * s, coat, -0.05 * s, 0.66 * s, 0);
  addBox(o, 0.46 * s, 0.2 * s, 0.5 * s, coat, 0.34 * s, 1.36 * s, 0);
  // Dewlap under the neck
  addBox(o, 0.4 * s, 0.26 * s, 0.12 * s, coat, 0.62 * s, 0.62 * s, 0);
  // Neck & head, held low and forward
  addBox(o, 0.36 * s, 0.46 * s, 0.42 * s, coat, 0.76 * s, 0.9 * s, 0);
  addBox(o, 0.52 * s, 0.4 * s, 0.42 * s, coat, 1.12 * s, 0.84 * s, 0);
  addBox(o, 0.14 * s, 0.22 * s, 0.32 * s, DRAFT.oxDark, 1.38 * s, 0.84 * s, 0);
  for (const sz of [-1, 1]) {
    const horn = addCone(o, 0.06 * s, 0.48 * s, DRAFT.horn, 1.0 * s, 1.2 * s, sz * 0.27 * s, 6);
    horn.rotation.x = sz * 1.15;
    horn.rotation.z = -0.2;
    addBox(o, 0.1 * s, 0.07 * s, 0.2 * s, coat, 0.96 * s, 1.16 * s, sz * 0.29 * s); // ear
    addBox(o, 0.05 * s, 0.06 * s, 0.03 * s, DRAFT.eye, 1.14 * s, 1.06 * s, sz * 0.215 * s);
  }
  // Tail with tuft
  addBox(o, 0.07 * s, 0.62 * s, 0.07 * s, coat, -0.84 * s, 0.62 * s, 0);
  addBox(o, 0.1 * s, 0.16 * s, 0.1 * s, DRAFT.oxDark, -0.84 * s, 0.5 * s, 0);
  g.add(o);
  return o;
}

/** Box beam spanning x0..x1 (x1 may be < x0). y is the beam bottom. */
function addSpanX(g, x0, x1, y, z, thick, mat, tall = thick) {
  return addBox(g, Math.abs(x1 - x0), tall, thick, mat, (x0 + x1) / 2, y, z);
}

/**
 * Pair of draft animals under a neck yoke, pulled by a central wagon tongue.
 * opts: { kind: 'ox'|'horse', x, spread, s, coats:[a,b], tongueFrom, tongueY, wood, yokeMat }
 */
function addYokedPair(g, opts) {
  const { kind = 'ox', x, spread = 0.5, s = 1, tongueFrom, tongueY = 0.62, wood, yokeMat = wood } = opts;
  const coats = opts.coats ?? (kind === 'ox' ? [DRAFT.ox, DRAFT.oxDark] : [DRAFT.bay, DRAFT.chestnut]);
  for (const [i, sz] of [-1, 1].entries()) {
    if (kind === 'ox') addDraftOx(g, x, sz * spread, s, coats[i]);
    else addDraftHorse(g, x, sz * spread, s, coats[i], opts.mane ?? DRAFT.mane);
  }
  const yokeX = kind === 'ox' ? x + 0.62 * s : x + 0.5 * s;
  const neckTop = (kind === 'ox' ? 1.36 : 1.44) * s;
  // Central tongue from the wagon front up to the yoke, between the pair
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(yokeX - tongueFrom, neckTop - 0.06 - tongueY) + 0.1, 0.1, 0.11), wood);
  const ang = Math.atan2(neckTop - 0.06 - tongueY, yokeX - tongueFrom);
  tongue.rotation.z = ang;
  tongue.position.set((tongueFrom + yokeX) / 2, (tongueY + neckTop - 0.06) / 2 + 0.05, 0);
  g.add(tongue);
  // Neck yoke across both animals, with bows dropping beside each neck
  const yokeW = spread * 2 + 0.72 * s;
  addBox(g, 0.16, 0.13, yokeW, yokeMat, yokeX, neckTop, 0);
  for (const sz of [-1, 1]) {
    for (const side of [-1, 1]) {
      addBox(g, 0.07, 0.5 * s, 0.06, yokeMat, yokeX, neckTop - 0.46 * s, sz * spread + side * 0.3 * s);
    }
    addBox(g, 0.07, 0.06, 0.66 * s, DRAFT.leather, yokeX, neckTop - 0.48 * s, sz * spread); // bow tie under neck
    if (kind === 'horse') {
      // Traces from the collar back along the flanks to a singletree at the tongue root
      for (const side of [-1, 1]) {
        addSpanX(g, tongueFrom + 0.1, x + 0.5 * s, 0.98 * s, sz * spread + side * 0.31 * s, 0.035, DRAFT.leather, 0.05);
      }
    }
  }
  if (kind === 'horse') {
    // Doubletree across the tongue just ahead of the wagon
    addBox(g, 0.1, 0.07, spread * 2 + 0.5, wood, tongueFrom + 0.15, tongueY + 0.08, 0);
  }
  return { yokeX };
}

/**
 * Single draft animal between a pair of shafts.
 * opts: { kind, x, s, coat, shaftFrom, shaftY, spread, wood }
 */
function addShaftAnimal(g, opts) {
  const { kind = 'horse', x, s = 1, shaftFrom, shaftY = 0.86, wood } = opts;
  const spread = opts.spread ?? (kind === 'ox' ? 0.47 : 0.4) * s;
  const coat = opts.coat ?? (kind === 'ox' ? DRAFT.ox : DRAFT.bay);
  if (kind === 'ox') addDraftOx(g, x, 0, s, coat);
  else addDraftHorse(g, x, 0, s, coat, opts.mane ?? DRAFT.mane);
  const endX = kind === 'ox' ? x + 0.62 * s : x + 0.5 * s;
  // Shafts run from the wagon sides forward to the animal's shoulders / collar
  for (const sz of [-1, 1]) {
    const shaft = addSpanX(g, shaftFrom, endX, shaftY, sz * spread, 0.08, wood, 0.08);
    void shaft;
    // Tug strap / trace from shaft to the harness
    addBox(g, 0.05, 0.05, 0.1, DRAFT.leather, endX - 0.05, shaftY - 0.02, sz * (spread - 0.06));
  }
  if (kind === 'ox') {
    const neckTop = 1.36 * s;
    addBox(g, 0.16, 0.13, spread * 2 + 0.3, wood, endX, neckTop, 0);
    for (const sz of [-1, 1]) {
      addBox(g, 0.07, neckTop - shaftY, 0.06, wood, endX, shaftY, sz * 0.3 * s);
      addBox(g, 0.07, neckTop - shaftY + 0.1, 0.06, wood, endX, shaftY - 0.04, sz * spread);
    }
    addBox(g, 0.07, 0.06, 0.66 * s, DRAFT.leather, endX, neckTop - 0.48 * s, 0);
  } else {
    // Belly band & back strap tying the shafts to the harness at the collar
    addBox(g, 0.08, 0.06, spread * 2 + 0.08, DRAFT.leather, endX, shaftY + 0.02, 0);
    addBox(g, 0.08, 0.05, spread * 2 + 0.08, DRAFT.leather, endX - 0.02, 1.42 * s, 0);
    for (const sz of [-1, 1]) addBox(g, 0.05, 1.42 * s - shaftY, 0.04, DRAFT.leather, endX, shaftY, sz * (0.29 * s));
  }
}

// ---------------------------------------------------------------------------
// PERIOD VEHICLES (5 — nose +X, grounded at Y=0, no lights)
// ---------------------------------------------------------------------------

function addWheel(g, radius, width, x, z) {
  const wheel = new THREE.Group();
  wheel.position.set(x, radius, z);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.86, width * 0.42, 7, 14), MAT.koa);
  wheel.add(rim);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.8, radius * 0.8, width * 0.6, 12), MAT.teak);
  disc.rotation.x = Math.PI / 2;
  wheel.add(disc);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width * 1.5, 8), MAT.bamboo);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(width * 0.4, radius * 1.55, width * 0.36), MAT.bambooDark);
    spoke.rotation.z = (i * Math.PI) / 4;
    wheel.add(spoke);
  }
  g.add(wheel);
  return wheel;
}

function addHandles(g, x0, len, y, spread = 0.42) {
  for (const hz of [-spread, spread]) {
    const h = addCyl(g, 0.06, 0.06, len, MAT.bamboo, 0, 0, 0, 6);
    h.rotation.z = Math.PI / 2;
    h.position.set(x0 + len / 2, y, hz);
  }
  const bar = addCyl(g, 0.06, 0.06, spread * 2 + 0.2, MAT.bambooDark, 0, 0, 0, 6);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(x0 + len - 0.05, y, 0);
}

function addCoconut(g, x, y, z, s = 1) {
  addSphere(g, 0.28 * s, MAT.coconut, x, y, z, 1, 0.9, 1);
}

/** 17. Bamboo Handcart. */
function buildBambooHandcart() {
  const g = new THREE.Group();
  g.name = 'polynesian-bamboo-handcart';
  addWheel(g, 0.5, 0.1, -0.2, -0.72);
  addWheel(g, 0.5, 0.1, -0.2, 0.72);
  // Lashed bamboo bed
  for (let i = 0; i < 6; i++) {
    const slat = addCyl(g, 0.07, 0.07, 2.2, i % 2 ? MAT.bamboo : MAT.bambooDark, 0, 0, -0.55 + i * 0.22, 6);
    slat.rotation.z = Math.PI / 2;
    slat.position.set(-0.25, 0.56, -0.55 + i * 0.22);
  }
  for (const sx of [-1.3, 0.8]) {
    const cross = addCyl(g, 0.06, 0.06, 1.4, MAT.koa, 0, 0, 0, 6);
    cross.rotation.x = Math.PI / 2;
    cross.position.set(sx, 0.48, 0);
  }
  // Low bamboo rails
  for (const rz of [-0.66, 0.66]) {
    const rail = addCyl(g, 0.05, 0.05, 2.2, MAT.bamboo, 0, 0, 0, 6);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(-0.25, 0.9, rz);
  }
  addHandles(g, 0.85, 1.2, 0.62, 0.45);
  // Fruit baskets
  addBasket(g, -0.75, 0.62, -0.28, 0.7);
  addBasket(g, -0.75, 0.62, 0.3, 0.7);
  addBasket(g, 0.15, 0.62, 0.0, 0.75);
  addSphere(g, 0.16, MAT.hibiscus, -0.75, 1.15, -0.28);
  addSphere(g, 0.16, MAT.ochre, 0.15, 1.2, 0.0);
  // Rear support leg
  addCyl(g, 0.05, 0.05, 0.5, MAT.bamboo, -1.2, 0.0, 0, 6);
  return g;
}

/** 18. Coconut Ox Cart. */
function buildCoconutOxCart() {
  const g = new THREE.Group();
  g.name = 'polynesian-coconut-ox-cart';
  addWheel(g, 0.74, 0.14, -0.35, -0.92);
  addWheel(g, 0.74, 0.14, -0.35, 0.92);
  addBox(g, 2.8, 0.2, 1.62, MAT.teak, -0.35, 0.74, 0);
  for (const rz of [-0.78, 0.78]) {
    for (let i = 0; i < 3; i++) {
      const rail = addCyl(g, 0.06, 0.06, 2.8, MAT.bamboo, 0, 0, 0, 6);
      rail.rotation.z = Math.PI / 2;
      rail.position.set(-0.35, 1.05 + i * 0.22, rz);
    }
  }
  addBox(g, 0.12, 0.66, 1.62, MAT.woven, -1.72, 0.94, 0);
  addHandles(g, 1.05, 1.5, 0.8, 0.42);
  // Pile of coconuts and palm fronds
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 4; i++) {
      for (const cz of [-0.4, 0.15]) addCoconut(g, -1.35 + i * 0.55, 1.2 + row * 0.42, cz + row * 0.1, 1.0);
    }
  }
  const frond = addBox(g, 2.2, 0.08, 0.6, MAT.palmLeaf, -0.4, 1.95, 0.1);
  frond.rotation.y = 0.2;
  // Single ox between the bamboo shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.75, s: 1.0, coat: DRAFT.ox, shaftFrom: 2.45, shaftY: 0.8, spread: 0.42, wood: MAT.koa });
  return g;
}

/** 19. Tapa Trade Wagon. */
function buildTapaTradeWagon() {
  const g = new THREE.Group();
  g.name = 'polynesian-tapa-trade-wagon';
  addWheel(g, 0.64, 0.12, -1.35, -0.9);
  addWheel(g, 0.64, 0.12, -1.35, 0.9);
  addWheel(g, 0.54, 0.12, 1.35, -0.9);
  addWheel(g, 0.54, 0.12, 1.35, 0.9);
  addBox(g, 3.6, 0.22, 1.56, MAT.teak, 0, 0.62, 0);
  addBox(g, 3.6, 0.5, 0.12, MAT.woven, 0, 0.84, -0.76);
  addBox(g, 3.6, 0.5, 0.12, MAT.woven, 0, 0.84, 0.76);
  addBox(g, 0.12, 0.5, 1.56, MAT.woven, -1.78, 0.84, 0);
  // Rolled tapa cloth bolts
  for (const [rx, ry, rz] of [[-1.0, 1.1, -0.34], [-1.0, 1.1, 0.34], [-1.0, 1.62, 0.0], [0.1, 1.1, 0.36]]) {
    const roll = addCyl(g, 0.26, 0.26, 1.3, MAT.tapa, 0, 0, 0, 10);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(rx, ry, rz);
    const band = addCyl(g, 0.275, 0.275, 0.1, MAT.hibiscus, 0, 0, 0, 10);
    band.rotation.z = Math.PI / 2;
    band.position.set(rx, ry, rz);
  }
  // Shell bundles and baskets
  addBasket(g, 0.9, 0.84, -0.34, 0.8);
  addBasket(g, 0.9, 0.84, 0.36, 0.8);
  for (const [sx, sz] of [[0.75, -0.34], [1.05, -0.3], [0.9, 0.36]]) addSphere(g, 0.18, MAT.white, sx, 1.45, sz, 1.2, 0.6, 1);
  addHandles(g, 1.8, 1.0, 0.66);
  // Single ox between the bamboo shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.9, s: 1.0, coat: DRAFT.ox, shaftFrom: 2.65, shaftY: 0.68, spread: 0.42, wood: MAT.koa });
  return g;
}

/** 20. Guardian Patrol Cart (police). */
function buildGuardianPatrolCart() {
  const g = new THREE.Group();
  g.name = 'polynesian-guardian-patrol-cart';
  addWheel(g, 0.62, 0.12, -1.15, -0.88);
  addWheel(g, 0.62, 0.12, -1.15, 0.88);
  addWheel(g, 0.54, 0.12, 1.15, -0.88);
  addWheel(g, 0.54, 0.12, 1.15, 0.88);
  addBox(g, 3.1, 0.22, 1.58, MAT.koa, 0, 0.62, 0);
  addBox(g, 2.4, 1.0, 1.56, MAT.woven, -0.25, 0.84, 0);
  addBox(g, 2.46, 0.12, 1.62, MAT.hibiscus, -0.25, 1.84, 0);
  addWovenShield(g, -0.25, 1.45, 0.86, 0.9, 1.3);
  addWovenShield(g, -0.25, 1.45, -0.86, 0.9, 1.3, Math.PI);
  // Spears
  for (const sz of [-0.4, 0.4]) {
    const sp = addCyl(g, 0.04, 0.04, 2.8, MAT.bamboo, -0.3, 0, sz, 6);
    sp.rotation.z = Math.PI / 2 - 0.25;
    sp.position.set(-0.3, 2.3, sz);
    addCone(g, 0.09, 0.4, MAT.basaltDark, 1.05, 2.6, sz, 5).rotation.z = -Math.PI / 2 + 0.25;
  }
  // Feather standard
  addCyl(g, 0.04, 0.05, 2.2, MAT.bamboo, -1.3, 1.84, 0, 6);
  addSphere(g, 0.3, MAT.hibiscus, -1.3, 4.0, 0, 0.7, 1.3, 0.7);
  addBox(g, 0.55, 0.5, 1.44, MAT.teak, 1.22, 0.84, 0);
  addHandles(g, 1.55, 0.9, 0.7);
  // Single ox between the bamboo shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.6, s: 1.0, coat: DRAFT.oxDark, shaftFrom: 2.3, shaftY: 0.72, spread: 0.42, wood: MAT.koa });
  return g;
}

/** 21. Water-Gourd Cart (fire). */
function buildWaterGourdCart() {
  const g = new THREE.Group();
  g.name = 'polynesian-water-gourd-cart';
  addWheel(g, 0.62, 0.12, -1.2, -0.9);
  addWheel(g, 0.62, 0.12, -1.2, 0.9);
  addWheel(g, 0.52, 0.12, 1.2, -0.9);
  addWheel(g, 0.52, 0.12, 1.2, 0.9);
  addBox(g, 3.4, 0.24, 1.62, MAT.teal, 0, 0.62, 0);
  addBox(g, 3.4, 0.4, 0.1, MAT.bamboo, 0, 0.86, -0.8);
  addBox(g, 3.4, 0.4, 0.1, MAT.bamboo, 0, 0.86, 0.8);
  // Large water gourds in a bamboo cradle
  for (const cx of [-0.75, 0.45]) {
    addSphere(g, 0.62, MAT.gourd, cx, 1.46, 0, 1, 0.95, 1);
    addSphere(g, 0.3, MAT.gourd, cx, 2.1, 0, 1, 0.8, 1);
    addCyl(g, 0.12, 0.12, 0.12, MAT.koa, cx, 2.3, 0, 7);
  }
  // Baskets of sand at the rear
  addBasket(g, -1.5, 0.86, 0.4, 0.7);
  addBasket(g, -1.5, 0.86, -0.4, 0.7);
  addBox(g, 0.5, 0.5, 1.38, MAT.woven, 1.35, 0.86, 0);
  addHandles(g, 1.7, 0.9, 0.7);
  // Single ox between the bamboo shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.75, s: 1.0, coat: DRAFT.oxRed, shaftFrom: 2.45, shaftY: 0.72, spread: 0.42, wood: MAT.koa });
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y=0)
// ---------------------------------------------------------------------------

/** Slim dugout-style hull tapering to raised bow (+X) and stern (-X). Keel dips below Y=0. */
function addCanoeHull(g, length, beam, depth, x, z, mats) {
  const keelY = -depth * 0.55;
  const layers = 3;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const w = beam * (0.5 + 0.5 * t);
    const l = length * (0.72 + 0.28 * t);
    addBox(g, l, depth / layers + 0.03, w, mats[i % mats.length], x, keelY + (i * depth) / layers, z);
  }
  for (const dir of [1, -1]) {
    const wedge = new THREE.Mesh(new THREE.ConeGeometry(beam * 0.5, length * 0.2, 4).rotateY(Math.PI / 4).rotateZ(-dir * Math.PI / 2), mats[1]);
    wedge.scale.set(1, 1, 0.5);
    wedge.position.set(x + dir * length * 0.52, keelY + depth * 0.55, z);
    g.add(wedge);
    // upswept end
    const tip = addBox(g, length * 0.08, depth * 0.9, beam * 0.22, MAT.koa, x + dir * length * 0.6, keelY + depth * 0.5, z);
    tip.rotation.z = dir * 0.6;
  }
  // hollow interior hint
  addBox(g, length * 0.86, 0.06, beam * 0.62, MAT.darkWood, x, keelY + depth - 0.02, z);
  return keelY;
}

/**
 * Crab-claw sail in the X-Y plane (thin along Z): tack low near the mast foot,
 * two spars spreading upward, curved leech. Faces along the boat's length.
 */
function addCrabClawSail(g, x, y, z, size = 1, flip = 1) {
  const s = size;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(flip * 3.6 * s, 6.4 * s);
  shape.quadraticCurveTo(flip * 0.6 * s, 5.4 * s, flip * -3.2 * s, 4.6 * s);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false, curveSegments: 8 });
  geo.translate(0, 0, -0.05);
  const sail = new THREE.Mesh(geo, MAT.sail);
  sail.position.set(x, y, z);
  g.add(sail);
  // stripe band across the sail
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.6 * s, 0.45 * s, 0.13), MAT.sailStripe);
  stripe.position.set(x + flip * 0.2 * s, y + 4.2 * s, z);
  stripe.rotation.z = flip * 0.22;
  g.add(stripe);
  // spars
  const upper = addCyl(g, 0.07 * s, 0.09 * s, 7.4 * s, MAT.bamboo, 0, 0, 0, 6);
  upper.rotation.z = -flip * Math.atan2(3.6, 6.4);
  upper.position.set(x + flip * 1.8 * s, y + 3.2 * s, z + 0.08);
  const lower = addCyl(g, 0.07 * s, 0.09 * s, 5.6 * s, MAT.bamboo, 0, 0, 0, 6);
  lower.rotation.z = flip * Math.atan2(3.2, 4.6);
  lower.position.set(x - flip * 1.6 * s, y + 2.3 * s, z + 0.08);
  return sail;
}

/** 22. Voyaging Catamaran (waka hourua) — double hull, lashed deckhouse, twin crab-claw sails. */
function buildVoyagingCatamaran() {
  const g = new THREE.Group();
  g.name = 'polynesian-voyaging-catamaran';
  const mats = [MAT.koa, MAT.teak, MAT.koa];
  addCanoeHull(g, 15.0, 1.7, 1.8, 0, -2.6, mats);
  addCanoeHull(g, 15.0, 1.7, 1.8, 0, 2.6, mats);
  // Crossbeams (kiato) lashed across both hulls
  for (const bx of [-5.5, -2.8, 0, 2.8, 5.5]) {
    const beam = addCyl(g, 0.14, 0.14, 6.6, MAT.bamboo, 0, 0, 0, 7);
    beam.rotation.x = Math.PI / 2;
    beam.position.set(bx, 0.95, 0);
    for (const bz of [-2.6, 2.6]) addCyl(g, 0.2, 0.2, 0.18, MAT.tapa, bx, 0.86, bz, 7);
  }
  // Lashed deck platform
  for (let i = 0; i < 14; i++) addBox(g, 11.6, 0.1, 0.36, i % 2 ? MAT.teakLight : MAT.bamboo, 0, 1.02, -2.5 + i * 0.38);
  // Deckhouse with thatched roof
  addBox(g, 4.6, 1.8, 3.2, MAT.woven, -1.2, 1.12, 0);
  addWovenBands(g, -1.2, 1.12, 1.62, 4.6, 1.8);
  addGableRoof(g, 5.4, 1.6, 4.0, MAT.thatch, -1.2, 2.92, 0);
  addBox(g, 5.5, 0.22, 0.4, MAT.thatchDark, -1.2, 4.45, 0);
  addBox(g, 1.0, 1.3, 0.1, MAT.darkWood, -1.2, 1.12, 1.64);
  // Cargo bundles and water gourds on deck
  addBasket(g, 3.6, 1.12, -1.2, 0.9);
  addBasket(g, 3.6, 1.12, 1.2, 0.9);
  addGourd(g, -4.6, 1.12, 1.4, 0.9);
  addGourd(g, -4.6, 1.12, -1.4, 0.9);
  // Twin masts stepped on the crossbeams, each with a crab-claw sail
  for (const [mx, mz, flip] of [[2.8, -1.3, 1], [2.8, 1.3, 1]]) {
    const mast = addCyl(g, 0.1, 0.14, 7.6, MAT.koa, mx, 1.0, mz, 7);
    mast.rotation.z = -0.08;
    addCrabClawSail(g, mx + 0.2, 1.6, mz, 0.95, flip);
  }
  // Steering paddle at the stern
  const steer = addBox(g, 0.16, 3.0, 0.4, MAT.teakLight, -7.6, -1.4, -3.3);
  steer.rotation.z = 0.35;
  // Pennant
  addBox(g, 1.2, 0.35, 0.05, MAT.hibiscus, 1.6, 8.3, -1.3);
  return g;
}

/** 23. Outrigger Canoe (waka) — carved koa hull, outrigger float, crossbeams, woven sail. */
function buildOutriggerCanoe() {
  const g = new THREE.Group();
  g.name = 'polynesian-outrigger-canoe';
  addCanoeHull(g, 9.0, 1.3, 1.4, 0, 0, [MAT.koa, MAT.teak, MAT.teakLight]);
  // Outrigger float (ama) on the +Z side
  const ama = addCyl(g, 0.22, 0.26, 5.0, MAT.bambooDark, 0, 0, 0, 8);
  ama.rotation.z = Math.PI / 2;
  ama.position.set(-2.5, -0.1, 3.4);
  for (const dir of [1, -1]) {
    const tip = addCone(g, 0.24, 0.8, MAT.bambooDark, dir * 2.5 + (dir > 0 ? 0.3 : -0.3), -0.1, 3.4, 6);
    tip.rotation.z = -dir * Math.PI / 2;
  }
  // Crossbeams (iako) from hull to float, slightly arched
  for (const bx of [-1.6, 1.4]) {
    const beam = addCyl(g, 0.08, 0.08, 3.6, MAT.bamboo, 0, 0, 0, 6);
    beam.rotation.x = Math.PI / 2;
    beam.position.set(bx, 0.62, 1.7);
    addCyl(g, 0.07, 0.07, 0.8, MAT.bamboo, bx, -0.1, 3.4, 6);
    addCyl(g, 0.12, 0.12, 0.12, MAT.tapa, bx, 0.56, 0.5, 6);
  }
  // Thwarts
  for (const tx of [-2.4, 0, 2.2]) addBox(g, 0.22, 0.08, 1.0, MAT.teakLight, tx, 0.6, 0);
  // Mast and crab-claw sail
  const mast = addCyl(g, 0.07, 0.1, 5.6, MAT.koa, 1.0, 0.6, 0, 6);
  mast.rotation.z = -0.06;
  addCrabClawSail(g, 1.1, 1.0, 0, 0.7, 1);
  // Paddle resting across the hull
  const paddle = addBox(g, 0.1, 0.06, 2.6, MAT.teakLight, -2.6, 0.66, 0.2);
  paddle.rotation.y = 0.3;
  addBox(g, 0.3, 0.05, 0.7, MAT.teakLight, -3.0, 0.66, 1.3);
  return g;
}

// ---------------------------------------------------------------------------
// STREET FURNITURE (1)
// ---------------------------------------------------------------------------

/** 24. Tiki Torch Lamp — carved tiki post with woven bamboo cup and glowing flame. */
function buildTikiTorchLamp() {
  const g = new THREE.Group();
  g.name = 'polynesian-tiki-torch-lamp';
  // Basalt footing
  addCyl(g, 0.46, 0.56, 0.3, MAT.basalt, 0, 0, 0, 8);
  // Carved tiki post
  addCyl(g, 0.2, 0.24, 2.4, MAT.koa, 0, 0.3, 0, 8);
  // Carved tiki face on the post
  addBox(g, 0.5, 0.7, 0.16, MAT.teak, 0, 1.2, 0.2);
  for (const ex of [-0.12, 0.12]) addSphere(g, 0.06, MAT.white, ex, 1.68, 0.29);
  addBox(g, 0.3, 0.08, 0.06, MAT.darkWood, 0, 1.38, 0.29);
  addBox(g, 0.46, 0.08, 0.08, MAT.darkWood, 0, 1.82, 0.27);
  // Carved bands
  addCyl(g, 0.26, 0.26, 0.12, MAT.tapa, 0, 0.7, 0, 8);
  addCyl(g, 0.25, 0.25, 0.12, MAT.hibiscus, 0, 2.3, 0, 8);
  // Woven bamboo cup
  addCyl(g, 0.42, 0.22, 0.7, MAT.wovenDark, 0, 2.7, 0, 9);
  for (const by of [2.85, 3.15]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3 + (by - 2.85) * 0.5, 0.035, 5, 12), MAT.bamboo);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = by;
    g.add(ring);
  }
  addCyl(g, 0.34, 0.3, 0.12, MAT.flame, 0, 3.32, 0, 9);
  // Glowing flame core
  addCone(g, 0.32, 1.0, MAT.flame, 0, 3.4, 0, 7);
  addCone(g, 0.17, 0.62, MAT.flameCore, 0.02, 3.45, 0, 6);
  return g;
}

// ---------------------------------------------------------------------------

async function exportGlb(group, filename) {
  group.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const buf = await exporter.parseAsync(group, { binary: true });
  const outPath = path.join(OUT_DIR, filename);
  await writeFile(outPath, new Uint8Array(buf));
  const bb = new THREE.Box3().setFromObject(group);
  const f = n => n.toFixed(2);
  console.log('Built ' + path.relative(process.cwd(), outPath) + ' (' + buf.byteLength + ' bytes) bbox x[' + f(bb.min.x) + ',' + f(bb.max.x) + '] y[' + f(bb.min.y) + ',' + f(bb.max.y) + '] z[' + f(bb.min.z) + ',' + f(bb.max.z) + ']');
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  // Residential (4)
  await exportGlb(buildPalmHale(), 'palm-hale.glb');
  await exportGlb(buildLagoonStiltHouse(), 'lagoon-stilt-house.glb');
  await exportGlb(buildChiefLongHale(), 'chief-long-hale.glb');
  await exportGlb(buildTerracedIslandVilla(), 'terraced-island-villa.glb');
  // Civic, Landmark, Waterworks & Park (12)
  await exportGlb(buildMaraeCouncilHall(), 'marae-council-hall.glb');
  await exportGlb(buildMoaiSanctuary(), 'moai-sanctuary.glb');
  await exportGlb(buildLuauPavilion(), 'luau-pavilion.glb');
  await exportGlb(buildWayfinderHouse(), 'wayfinder-house.glb');
  await exportGlb(buildCanoeFestivalArena(), 'canoe-festival-arena.glb');
  await exportGlb(buildEldersCourt(), 'elders-court.glb');
  await exportGlb(buildWarriorWatchPost(), 'warrior-watch-post.glb');
  await exportGlb(buildBucketFireHut(), 'bucket-fire-hut.glb');
  await exportGlb(buildHerbalHealerHale(), 'herbal-healer-hale.glb');
  await exportGlb(buildNavigatorSchool(), 'navigator-school.glb');
  await exportGlb(buildRainwaterCistern(), 'rainwater-cistern.glb');
  await exportGlb(buildPalmTikiGrove(), 'palm-tiki-grove.glb');
  // Vehicles (5)
  await exportGlb(buildBambooHandcart(), 'bamboo-handcart.glb');
  await exportGlb(buildCoconutOxCart(), 'coconut-ox-cart.glb');
  await exportGlb(buildTapaTradeWagon(), 'tapa-trade-wagon.glb');
  await exportGlb(buildGuardianPatrolCart(), 'guardian-patrol-cart.glb');
  await exportGlb(buildWaterGourdCart(), 'water-gourd-cart.glb');
  // Maritime Vessels (2)
  await exportGlb(buildVoyagingCatamaran(), 'voyaging-catamaran.glb');
  await exportGlb(buildOutriggerCanoe(), 'outrigger-canoe.glb');
  // Street Furniture (1)
  await exportGlb(buildTikiTorchLamp(), 'tiki-torch-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

