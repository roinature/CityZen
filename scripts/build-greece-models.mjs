#!/usr/bin/env node
// Builds the 24 low-poly GLB models for the Ancient Greece (Classical Polis, 450 BCE) culture DLC.
// Conventions: ground contact Y = 0, vehicles face +X, vessels bow +X with waterline Y = 0 (keel below 0).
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

const OUT_DIR = path.resolve('dlc/ancient-greece/models');

const M = (color, roughness = 0.85, metalness = 0.03, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

const MAT = {
  marble: M(0xf3efe4, 0.62, 0.02),
  marbleShade: M(0xdcd6c6, 0.68, 0.02),
  marbleWarm: M(0xe8dcc2, 0.7, 0.02),
  lime: M(0xf7f3e8, 0.92, 0.0),
  limeShade: M(0xe6dfcf, 0.92, 0.0),
  plasterOchre: M(0xe2c48a, 0.9, 0.0),
  stone: M(0xcfc4aa, 0.9, 0.02),
  stoneDark: M(0xa89c84, 0.92, 0.02),
  paving: M(0xe3d9c2, 0.88, 0.02),
  terracotta: M(0xc4623a, 0.78, 0.02),
  terracottaDark: M(0x9e4a2c, 0.8, 0.02),
  terracottaLight: M(0xd87a4c, 0.78, 0.02),
  aegean: M(0x1f5f9e, 0.6, 0.04),
  aegeanLight: M(0x3b86c4, 0.6, 0.04),
  red: M(0xa8322a, 0.7, 0.02),
  ochre: M(0xd9a13b, 0.75, 0.02),
  purple: M(0x5e2a6e, 0.75, 0.02),
  bronze: M(0xb0803a, 0.38, 0.75),
  bronzeDark: M(0x7a5a2a, 0.45, 0.7),
  gold: M(0xe6b93c, 0.3, 0.85),
  ivory: M(0xf6efd8, 0.5, 0.05),
  wood: M(0x7a5230, 0.82, 0.02),
  woodDark: M(0x4a301c, 0.82, 0.02),
  woodLight: M(0xa87a48, 0.82, 0.02),
  hull: M(0x3a2a22, 0.7, 0.04),
  hullRed: M(0x8e2e24, 0.7, 0.03),
  sail: M(0xf4efe2, 0.9, 0.0, { side: THREE.DoubleSide }),
  sailOchre: M(0xd9a13b, 0.9, 0.0, { side: THREE.DoubleSide }),
  eyeWhite: M(0xf8f6ee, 0.5, 0.0),
  eyeBlack: M(0x141414, 0.4, 0.0),
  olive: M(0x7f9456, 0.9, 0.0),
  oliveLight: M(0x9aae6a, 0.9, 0.0),
  cypress: M(0x2f5233, 0.9, 0.0),
  cypressDark: M(0x24422a, 0.9, 0.0),
  trunk: M(0x6e5a42, 0.92, 0.0),
  grass: M(0x8aa04e, 0.96, 0.0),
  water: M(0x2aa6c8, 0.18, 0.2),
  flame: M(0xffa62b, 0.5, 0.0, { emissive: new THREE.Color(0xff8a1a), emissiveIntensity: 1.4 }),
  flameCore: M(0xffe08a, 0.4, 0.0, { emissive: new THREE.Color(0xffd060), emissiveIntensity: 1.8 }),
  ox: M(0xb99a72, 0.9, 0.0),
  oxDark: M(0x6b4e34, 0.9, 0.0),
  horse: M(0x8a5a34, 0.85, 0.0),
  horseDark: M(0x3a2618, 0.85, 0.0),
  skin: M(0xd9a77a, 0.8, 0.0),
};

// ---------------------------------------------------------------------------
// Helpers (y is the BOTTOM of each primitive)
// ---------------------------------------------------------------------------

function addBox(g, w, h, d, mat, x = 0, y = 0, z = 0, rotY = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  if (rotY) m.rotation.y = rotY;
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

/** Triangular gable roof / pediment prism: ridge runs along X, span along Z. */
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

/** Pediment whose triangular face looks along Z (ridge runs along Z). */
function addPedimentZ(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

function addHipRoof(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(1, h, 4), mat);
  m.rotation.y = Math.PI / 4;
  m.scale.set(w / 2, 1, d / 2);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

/** Fluted Doric column (no base): shaft + echinus + square abacus. */
function addDoric(g, x, y, z, h, r = 0.42, mat = MAT.marble) {
  addCyl(g, r * 0.82, r, h * 0.9, mat, x, y, z, 16);
  // fluting hints
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = r * 0.9;
    addBox(g, 0.05, h * 0.86, 0.05, MAT.marbleShade, x + Math.cos(a) * rr, y + h * 0.02, z + Math.sin(a) * rr);
  }
  addCyl(g, r * 1.15, r * 0.85, h * 0.05, mat, x, y + h * 0.9, z, 16);
  addBox(g, r * 2.5, h * 0.05, r * 2.5, mat, x, y + h * 0.95, z);
  return y + h;
}

/** Ionic column: stepped base, shaft, volute capital. */
function addIonic(g, x, y, z, h, r = 0.36, mat = MAT.marble) {
  addBox(g, r * 2.6, h * 0.04, r * 2.6, mat, x, y, z);
  addCyl(g, r * 1.15, r * 1.25, h * 0.04, mat, x, y + h * 0.04, z, 14);
  addCyl(g, r * 0.86, r, h * 0.82, mat, x, y + h * 0.08, z, 16);
  addCyl(g, r * 1.05, r * 0.9, h * 0.04, mat, x, y + h * 0.9, z, 14);
  addBox(g, r * 3.2, h * 0.06, r * 1.6, mat, x, y + h * 0.94, z);
  for (const s of [-1, 1]) {
    const v = new THREE.Mesh(new THREE.TorusGeometry(r * 0.42, r * 0.14, 6, 12), mat);
    v.position.set(x + s * r * 1.25, y + h * 0.93, z + r * 0.82);
    g.add(v);
  }
  return y + h;
}

/** Row of columns along X. */
function rowX(g, count, x0, x1, y, z, h, r, kind = 'doric', mat = MAT.marble) {
  for (let i = 0; i < count; i++) {
    const x = count === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (count - 1);
    (kind === 'ionic' ? addIonic : addDoric)(g, x, y, z, h, r, mat);
  }
}
function rowZ(g, count, z0, z1, y, x, h, r, kind = 'doric', mat = MAT.marble) {
  for (let i = 0; i < count; i++) {
    const z = count === 1 ? (z0 + z1) / 2 : z0 + ((z1 - z0) * i) / (count - 1);
    (kind === 'ionic' ? addIonic : addDoric)(g, x, y, z, h, r, mat);
  }
}

/** Stepped crepidoma / stylobate. */
function addSteps3(g, w, d, stepH, inset, mat, y = 0, x = 0, z = 0, n = 3) {
  for (let i = 0; i < n; i++) addBox(g, w - i * inset * 2, stepH, d - i * inset * 2, mat, x, y + i * stepH, z);
  return y + n * stepH;
}

/** Terracotta tiled gable roof with ridge tiles. */
function addTileRoof(g, w, h, d, x, y, z, mat = MAT.terracotta) {
  addGableRoof(g, w, h, d, mat, x, y, z);
  addBox(g, w + 0.2, 0.22, 0.4, MAT.terracottaDark, x, y + h - 0.1, z);
  // tile rows
  const rows = 3;
  for (let i = 1; i <= rows; i++) {
    const t = i / (rows + 1);
    const zz = (d / 2) * (1 - t);
    const yy = y + h * t;
    addBox(g, w + 0.05, 0.08, 0.14, MAT.terracottaDark, x, yy, z + zz);
    addBox(g, w + 0.05, 0.08, 0.14, MAT.terracottaDark, x, yy, z - zz);
  }
}

function addAmphora(g, x, y, z, s = 1, mat = MAT.terracotta) {
  addCyl(g, 0.16 * s, 0.1 * s, 0.12 * s, mat, x, y, z, 8);
  addSphere(g, 0.34 * s, mat, x, y + 0.42 * s, z, 1, 1.25, 1);
  addCyl(g, 0.12 * s, 0.17 * s, 0.34 * s, mat, x, y + 0.7 * s, z, 8);
  addCyl(g, 0.18 * s, 0.14 * s, 0.06 * s, MAT.terracottaDark, x, y + 1.02 * s, z, 8);
  for (const sd of [-1, 1]) {
    const hnd = new THREE.Mesh(new THREE.TorusGeometry(0.12 * s, 0.035 * s, 5, 8, Math.PI), mat);
    hnd.position.set(x + sd * 0.2 * s, y + 0.78 * s, z);
    hnd.rotation.z = sd > 0 ? -Math.PI / 2 : Math.PI / 2;
    g.add(hnd);
  }
}

function addOliveTree(g, x, y, z, s = 1) {
  const trunk = addCyl(g, 0.22 * s, 0.38 * s, 2.2 * s, MAT.trunk, x, y, z, 7);
  trunk.rotation.z = 0.08;
  addSphere(g, 1.5 * s, MAT.olive, x - 0.5 * s, y + 2.9 * s, z + 0.2 * s, 1.1, 0.75, 1);
  addSphere(g, 1.3 * s, MAT.oliveLight, x + 0.7 * s, y + 3.1 * s, z - 0.3 * s, 1, 0.75, 1);
  addSphere(g, 1.1 * s, MAT.olive, x + 0.1 * s, y + 3.7 * s, z + 0.3 * s, 1, 0.7, 1);
}

function addCypress(g, x, y, z, s = 1) {
  addCyl(g, 0.14 * s, 0.2 * s, 0.8 * s, MAT.trunk, x, y, z, 6);
  addCone(g, 0.95 * s, 3.2 * s, MAT.cypressDark, x, y + 0.6 * s, z, 8);
  addCone(g, 0.75 * s, 3.4 * s, MAT.cypress, x, y + 2.2 * s, z, 8);
  addCone(g, 0.45 * s, 2.4 * s, MAT.cypressDark, x, y + 4.4 * s, z, 8);
}

/** Simple marble statue on a pedestal. */
function addStatue(g, x, y, z, s = 1, body = MAT.marble, rotY = 0) {
  const grp = new THREE.Group();
  addBox(grp, 1.4 * s, 0.4 * s, 1.4 * s, MAT.marbleShade, 0, 0, 0);
  addBox(grp, 1.0 * s, 1.2 * s, 1.0 * s, MAT.marbleShade, 0, 0.4 * s, 0);
  addCyl(grp, 0.32 * s, 0.42 * s, 1.5 * s, body, 0, 1.6 * s, 0, 8);
  addBox(grp, 0.9 * s, 0.9 * s, 0.45 * s, body, 0, 3.0 * s, 0);
  addSphere(grp, 0.26 * s, body, 0, 4.15 * s, 0);
  const arm = addBox(grp, 0.22 * s, 0.9 * s, 0.22 * s, body, 0.55 * s, 3.1 * s, 0);
  arm.rotation.z = -0.5;
  grp.position.set(x, y, z);
  grp.rotation.y = rotY;
  g.add(grp);
}

function addDoor(g, x, y, z, w = 1.6, h = 2.8, mat = MAT.aegean) {
  addBox(g, w + 0.4, h + 0.3, 0.18, MAT.marbleShade, x, y, z);
  addBox(g, w, h, 0.22, mat, x, y, z + 0.02);
}

function addWindow(g, x, y, z, w = 1.1, h = 1.3, shutter = MAT.aegean) {
  addBox(g, w + 0.3, h + 0.3, 0.14, MAT.marbleShade, x, y, z);
  addBox(g, w, h, 0.18, MAT.woodDark, x, y + 0.15, z + 0.02);
  addBox(g, w * 0.42, h, 0.2, shutter, x - w * 0.3, y + 0.15, z + 0.04);
  addBox(g, w * 0.42, h, 0.2, shutter, x + w * 0.3, y + 0.15, z + 0.04);
}

/** Painted meander / frieze band. */
function addFrieze(g, w, d, y, h = 0.6, band = MAT.aegean, triglyph = MAT.aegeanLight) {
  addBox(g, w, h, d, band, 0, y, 0);
  const n = Math.max(4, Math.round(w / 1.6));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / n;
    addBox(g, 0.45, h * 0.8, 0.08, triglyph, x, y + h * 0.1, d / 2 + 0.02);
    addBox(g, 0.45, h * 0.8, 0.08, triglyph, x, y + h * 0.1, -d / 2 - 0.02);
  }
}

// ---------------------------------------------------------------------------
// Residential (4)
// ---------------------------------------------------------------------------

function buildAtticCottage() {
  const g = new THREE.Group();
  g.name = 'greece-attic-cottage';
  addBox(g, 13, 0.4, 12, MAT.stone, 0, 0, 0);
  addBox(g, 11, 4.2, 9.5, MAT.lime, 0, 0.4, -0.4);
  addBox(g, 11.2, 0.5, 9.7, MAT.aegean, 0, 0.4, -0.4); // blue dado
  addTileRoof(g, 12.2, 2.6, 10.8, 0, 4.6, -0.4);
  addDoor(g, -1.5, 0.4, 4.4, 1.6, 2.8);
  addWindow(g, 2.6, 1.8, 4.4);
  addWindow(g, -4.0, 1.8, 4.4);
  // small courtyard wall
  addBox(g, 0.5, 1.6, 5.5, MAT.limeShade, 6.2, 0.4, 6.2);
  addBox(g, 6.5, 1.6, 0.5, MAT.limeShade, 3.2, 0.4, 8.7);
  addAmphora(g, 4.2, 0.4, 5.4, 1.3);
  addAmphora(g, 5.2, 0.4, 6.4, 1.0);
  addAmphora(g, -4.6, 0.4, 5.3, 1.2);
  addOliveTree(g, -5.2, 0.4, 7.2, 0.8);
  return g;
}

function buildCourtyardOikos() {
  const g = new THREE.Group();
  g.name = 'greece-courtyard-oikos';
  addBox(g, 19, 0.4, 19, MAT.stone, 0, 0, 0);
  // U-shaped house around a central peristyle courtyard, opening to +Z front with a wall & gate
  addBox(g, 18, 4.6, 5.5, MAT.lime, 0, 0.4, -6.2); // back wing
  addBox(g, 5, 4.2, 12, MAT.lime, -6.5, 0.4, 2.4); // left wing
  addBox(g, 5, 4.2, 12, MAT.lime, 6.5, 0.4, 2.4); // right wing
  addTileRoof(g, 19, 2.2, 6.4, 0, 5.0, -6.2);
  addGableRoof(g, 12.6, 1.8, 5.8, MAT.terracotta, 0, 4.6, 0); // placeholder replaced below
  g.remove(g.children[g.children.length - 1]);
  // side wing roofs: ridge along Z -> rotate gable
  for (const sx of [-6.5, 6.5]) {
    const r = addGableRoof(g, 12.6, 1.8, 5.8, MAT.terracotta, sx, 4.6, 2.4);
    r.rotation.y = Math.PI / 2;
    addBox(g, 0.4, 0.2, 12.8, MAT.terracottaDark, sx, 6.3, 2.4);
  }
  // courtyard paving
  addBox(g, 8, 0.1, 11.5, MAT.paving, 0, 0.4, 2.4);
  // peristyle columns around courtyard
  rowX(g, 4, -3.2, 3.2, 0.5, -2.9, 3.4, 0.26, 'doric');
  rowZ(g, 3, -0.5, 5.5, 0.5, -3.5, 3.4, 0.26, 'doric');
  rowZ(g, 3, -0.5, 5.5, 0.5, 3.5, 3.4, 0.26, 'doric');
  addBox(g, 8.2, 0.45, 0.9, MAT.marble, 0, 3.9, -2.9);
  addBox(g, 0.9, 0.45, 8.4, MAT.marble, -3.5, 3.9, 1.6);
  addBox(g, 0.9, 0.45, 8.4, MAT.marble, 3.5, 3.9, 1.6);
  // courtyard altar & olive
  addBox(g, 1.4, 1.0, 1.0, MAT.marbleShade, 0, 0.5, 1.5);
  addOliveTree(g, 1.8, 0.5, 4.2, 0.7);
  // front wall with gate
  addBox(g, 6.2, 3.4, 0.6, MAT.lime, -5.9, 0.4, 8.4);
  addBox(g, 6.2, 3.4, 0.6, MAT.lime, 5.9, 0.4, 8.4);
  addBox(g, 5.6, 0.9, 0.7, MAT.lime, 0, 3.3, 8.4);
  addBox(g, 2.6, 2.9, 0.3, MAT.aegean, 0, 0.4, 8.4);
  // blue shutters on wings facing courtyard
  for (const sz of [0.5, 4.5]) {
    addBox(g, 0.16, 1.4, 1.1, MAT.aegean, -3.95, 1.8, sz);
    addBox(g, 0.16, 1.4, 1.1, MAT.aegean, 3.95, 1.8, sz);
  }
  addWindow(g, -6.5, 1.8, 8.45);
  addWindow(g, 6.5, 1.8, 8.45);
  addAmphora(g, -2.2, 0.5, 7.2, 1.1);
  return g;
}

function buildArtisanStoaHouse() {
  const g = new THREE.Group();
  g.name = 'greece-artisan-stoa-house';
  addBox(g, 17, 0.4, 15, MAT.stone, 0, 0, 0);
  // ground floor workshop with colonnaded portico
  addBox(g, 15.5, 4.0, 10, MAT.lime, 0, 0.4, -1.8);
  addBox(g, 15.7, 0.6, 10.2, MAT.aegean, 0, 0.4, -1.8);
  // upper storey, slightly set back, ochre plaster
  addBox(g, 14.5, 3.6, 9.4, MAT.plasterOchre, 0, 4.4, -2.0);
  addTileRoof(g, 16, 2.4, 10.6, 0, 8.0, -2.0);
  // portico
  addBox(g, 15.5, 0.25, 4.2, MAT.paving, 0, 0.4, 5.2);
  rowX(g, 6, -6.8, 6.8, 0.65, 6.6, 3.6, 0.3, 'doric');
  addBox(g, 15.8, 0.55, 1.0, MAT.marble, 0, 4.25, 6.6);
  addBox(g, 16.0, 0.3, 1.2, MAT.aegean, 0, 4.8, 6.6);
  // shop openings
  addDoor(g, -4.5, 0.4, 3.25, 2.2, 3.0, MAT.woodDark);
  addDoor(g, 4.5, 0.4, 3.25, 2.2, 3.0, MAT.woodDark);
  addBox(g, 2.4, 1.2, 0.2, MAT.woodDark, 0, 1.4, 3.25);
  // upper windows
  for (const x of [-5, -1.7, 1.7, 5]) addWindow(g, x, 5.4, 2.75, 1.0, 1.4, MAT.aegean);
  // goods under portico
  addAmphora(g, -6.2, 0.65, 5.0, 1.2);
  addAmphora(g, -5.2, 0.65, 5.4, 1.0);
  addBox(g, 1.6, 0.9, 1.0, MAT.woodLight, 6.0, 0.65, 5.2);
  return g;
}

function buildArchonVilla() {
  const g = new THREE.Group();
  g.name = 'greece-archon-villa';
  const top = addSteps3(g, 25, 25, 0.35, 0.5, MAT.marbleShade, 0, 0, 0, 2);
  addBox(g, 22, 0.15, 22, MAT.paving, 0, top, 0);
  const y0 = top + 0.15;
  // main block
  addBox(g, 16, 6.2, 11, MAT.marble, 0, y0, -3.5);
  addBox(g, 16.2, 0.9, 11.2, MAT.aegean, 0, y0, -3.5);
  addBox(g, 16.2, 0.5, 11.2, MAT.aegean, 0, y0 + 5.7, -3.5);
  addTileRoof(g, 17.4, 3.0, 12.4, 0, y0 + 6.2, -3.5);
  // Ionic portico facing +Z
  addBox(g, 12, 0.3, 4.2, MAT.marble, 0, y0, 4.0);
  rowX(g, 6, -5.2, 5.2, y0 + 0.3, 5.4, 5.6, 0.38, 'ionic');
  addBox(g, 12.6, 0.7, 1.2, MAT.marble, 0, y0 + 5.9, 5.4);
  addBox(g, 12.8, 0.45, 1.3, MAT.aegean, 0, y0 + 6.6, 5.4);
  addPedimentZ(g, 12.8, 2.0, 1.3, MAT.marble, 0, y0 + 7.05, 5.4);
  addPedimentZ(g, 10.4, 1.4, 1.4, MAT.aegeanLight, 0, y0 + 7.2, 5.42);
  addDoor(g, 0, y0, 2.05, 2.2, 3.8, MAT.bronze);
  for (const x of [-5.5, 5.5]) addWindow(g, x, y0 + 2.2, 2.05, 1.2, 1.8);
  // side wings
  for (const sx of [-9.6, 9.6]) {
    addBox(g, 3.6, 4.2, 12, MAT.lime, sx, y0, 2.5);
    const r = addGableRoof(g, 3.9, 1.5, 12.6, MAT.terracotta, sx, y0 + 4.2, 2.5);
    r.rotation.y = Math.PI / 2;
  }
  addCypress(g, -10.4, y0, -9.5, 1.0);
  addCypress(g, 10.4, y0, -9.5, 1.1);
  addCypress(g, -10.6, y0, 9.6, 0.9);
  addOliveTree(g, 10.2, y0, 9.4, 0.9);
  addStatue(g, 0, y0, 9.6, 0.8);
  return g;
}

// ---------------------------------------------------------------------------
// Civic, landmarks, waterworks, park (12)
// ---------------------------------------------------------------------------

function buildBouleuterionHall() {
  const g = new THREE.Group();
  g.name = 'greece-bouleuterion-hall';
  const top = addSteps3(g, 30, 26, 0.45, 0.7, MAT.marbleShade, 0, 0, 0, 3);
  // council chamber block
  addBox(g, 24, 8.0, 18, MAT.marble, 0, top, -1.5);
  addBox(g, 24.2, 1.0, 18.2, MAT.aegean, 0, top, -1.5);
  // front Doric portico (prostyle)
  rowX(g, 6, -10, 10, top, 9.6, 7.6, 0.62);
  // entablature + frieze
  addBox(g, 25, 1.0, 20.5, MAT.marble, 0, top + 8.0, -0.6);
  addFrieze(g, 25.1, 20.6, top + 9.0, 0.9);
  addBox(g, 25.6, 0.5, 21.0, MAT.marble, 0, top + 9.9, -0.6);
  // pediments front & back
  addPedimentZ(g, 25.6, 3.6, 1.2, MAT.marble, 0, top + 10.4, 9.3);
  addPedimentZ(g, 21.6, 2.6, 1.3, MAT.aegeanLight, 0, top + 10.6, 9.32);
  addPedimentZ(g, 25.6, 3.6, 1.2, MAT.marble, 0, top + 10.4, -10.5);
  // roof
  addGableRoof(g, 25.4, 3.5, 20.8, MAT.terracotta, 0, top + 10.4, -0.6);
  // roof over the pediment gap: pediment sits in front of roof
  // acroteria
  for (const x of [-12.4, 12.4]) addCyl(g, 0.1, 0.35, 1.2, MAT.gold, x, top + 10.4, 9.3, 6);
  addCyl(g, 0.1, 0.4, 1.6, MAT.gold, 0, top + 14.0, 9.3, 6);
  // bronze doors
  addDoor(g, 0, top, 7.55, 3.0, 5.2, MAT.bronze);
  // side colonnade hints
  rowZ(g, 5, -8, 5, top, -12.6, 7.6, 0.55);
  rowZ(g, 5, -8, 5, top, 12.6, 7.6, 0.55);
  // statues flanking steps
  addStatue(g, -12.5, 0, 12.0, 0.9);
  addStatue(g, 12.5, 0, 12.0, 0.9);
  return g;
}

function buildParthenonTemple() {
  const g = new THREE.Group();
  g.name = 'greece-parthenon-temple';
  const top = addSteps3(g, 22, 34, 0.55, 0.75, MAT.marble, 0, 0, 0, 3);
  const hw = 8.6; // half width of peristyle (x)
  const hd = 14.2; // half depth (z)
  const colH = 8.4;
  // peristyle: 8 columns on fronts, 17 on flanks (share corners)
  rowX(g, 8, -hw, hw, top, hd, colH, 0.62);
  rowX(g, 8, -hw, hw, top, -hd, colH, 0.62);
  rowZ(g, 15, -hd + 1.78, hd - 1.78, top, -hw, colH, 0.62);
  rowZ(g, 15, -hd + 1.78, hd - 1.78, top, hw, colH, 0.62);
  // cella with pronaos columns; the front wall is split by a tall open doorway so the
  // gold-and-ivory Athena inside is visible between the columns.
  addBox(g, 12.6, 8.2, 18.6, MAT.marbleWarm, 0, top, -1.2); // front face at z = 8.1, behind the doorway
  for (const sx of [-5.15, 5.15]) addBox(g, 2.3, 8.2, 0.8, MAT.marbleWarm, sx, top, 9.3);
  addBox(g, 8.0, 1.0, 0.8, MAT.marbleWarm, 0, top + 7.2, 9.3);
  addBox(g, 8.0, 7.2, 0.3, MAT.woodDark, 0, top, 5.0); // shadowed interior behind the statue
  addBox(g, 12.0, 0.1, 19.6, MAT.stoneDark, 0, top, -0.4);
  rowX(g, 4, -5.4, 5.4, top, 12.2, colH, 0.5);
  rowX(g, 4, -4.2, 4.2, top, -12.2, colH, 0.5);
  // colossal gold-and-ivory Athena standing in the open pronaos, visible between the front columns
  const ay = top;
  const az = 10.75;
  addBox(g, 3.0, 0.7, 2.0, MAT.marbleShade, 0, ay, az);
  addCyl(g, 0.9, 1.25, 4.1, MAT.gold, 0, ay + 0.7, az, 10);
  addBox(g, 2.4, 1.8, 1.0, MAT.gold, 0, ay + 4.8, az);
  addSphere(g, 0.62, MAT.ivory, 0, ay + 7.1, az);
  addCone(g, 0.68, 0.9, MAT.gold, 0, ay + 7.3, az, 8);
  addBox(g, 0.18, 0.8, 1.3, MAT.aegean, 0, ay + 7.6, az - 0.2); // helmet crest
  addCyl(g, 0.08, 0.08, 7.6, MAT.gold, 1.6, ay + 0.6, az, 6); // spear
  const shield = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.18, 16), MAT.gold);
  shield.rotation.z = Math.PI / 2;
  shield.position.set(-1.75, ay + 1.8, az + 0.1);
  g.add(shield);
  // architrave
  const entY = top + colH;
  addBox(g, 19.4, 1.1, 30.6, MAT.marble, 0, entY, 0);
  // Doric frieze: blue triglyphs / metopes
  addBox(g, 19.5, 1.1, 30.7, MAT.aegean, 0, entY + 1.1, 0);
  for (let i = 0; i < 14; i++) {
    const x = -9.1 + (18.2 * i) / 13;
    addBox(g, 0.55, 0.95, 0.12, MAT.marble, x, entY + 1.18, 15.38);
    addBox(g, 0.55, 0.95, 0.12, MAT.marble, x, entY + 1.18, -15.38);
  }
  for (let i = 0; i < 20; i++) {
    const z = -14.2 + (28.4 * i) / 19;
    addBox(g, 0.12, 0.95, 0.55, MAT.marble, 9.78, entY + 1.18, z);
    addBox(g, 0.12, 0.95, 0.55, MAT.marble, -9.78, entY + 1.18, z);
  }
  // cornice
  addBox(g, 20.4, 0.55, 31.6, MAT.marble, 0, entY + 2.2, 0);
  // pediments (front +Z and back -Z) with blue tympanum
  const pedY = entY + 2.75;
  addPedimentZ(g, 20.4, 3.8, 1.4, MAT.marble, 0, pedY, 15.1);
  addPedimentZ(g, 17.6, 2.9, 1.5, MAT.aegean, 0, pedY + 0.2, 15.12);
  addPedimentZ(g, 20.4, 3.8, 1.4, MAT.marble, 0, pedY, -15.1);
  addPedimentZ(g, 17.6, 2.9, 1.5, MAT.aegean, 0, pedY + 0.2, -15.12);
  // pediment sculptures (small marble figures)
  for (const x of [-5, -2.5, 0, 2.5, 5]) {
    const s = 1 - Math.abs(x) / 9;
    addBox(g, 0.7, 1.6 * s, 0.5, MAT.marbleShade, x, pedY + 0.25, 15.75);
  }
  // roof
  addGableRoof(g, 20.2, 3.7, 31.4, MAT.terracotta, 0, pedY, 0);
  // acroteria
  for (const z of [15.1, -15.1]) {
    for (const x of [-9.9, 9.9]) addCone(g, 0.45, 1.1, MAT.gold, x, pedY, z, 6);
    addCyl(g, 0.15, 0.5, 1.6, MAT.gold, 0, pedY + 3.8, z, 6);
  }
  return g;
}

function buildEpidaurusTheater() {
  const g = new THREE.Group();
  g.name = 'greece-epidaurus-theater';
  // Terrace
  addCyl(g, 17.5, 18, 0.4, MAT.stone, 0, 0, -1, 40);
  // Orchestra: circular paved floor
  addCyl(g, 5.2, 5.2, 0.25, MAT.paving, 0, 0.4, 3.2, 40);
  addCyl(g, 0.7, 0.8, 0.5, MAT.marbleShade, 0, 0.65, 3.2, 12); // thymele altar
  // Cavea: concentric tiered seating, slightly more than a semicircle, opening toward -Z? We'll open toward +Z? 
  // Seats wrap the back (-Z side) so the audience faces the skene at +Z.
  const tiers = 11;
  const start = Math.PI * 0.02; // angle measured; arc from ~ -8deg to 188deg on the -Z side
  const a0 = Math.PI * 0.0;
  const a1 = Math.PI * 1.0;
  for (let t = 0; t < tiers; t++) {
    const r = 6.0 + t * 1.05;
    const y = 0.4 + t * 0.62;
    const segs = 26 + t * 2;
    for (let i = 0; i < segs; i++) {
      const a = a0 + ((a1 - a0) * (i + 0.5)) / segs;
      const x = Math.cos(a) * r;
      const z = 3.2 - Math.sin(a) * r; // -Z side
      const len = (r * (a1 - a0)) / segs + 0.08;
      const m = addBox(g, len, 0.62, 1.1, t % 2 ? MAT.marbleShade : MAT.marble, x, y, z);
      m.rotation.y = a + Math.PI / 2;
    }
  }
  // diazoma walkway ring accent (blue painted edge) on middle tier
  // retaining walls (analemmata) at the ends of the cavea
  for (const s of [-1, 1]) {
    const wall = addBox(g, 12.5, 4.2, 0.9, MAT.stoneDark, s * 11.8, 0.4, 3.2 + 5.2);
    wall.rotation.y = 0;
    addBox(g, 1.2, 5.0, 1.2, MAT.marble, s * 17.4, 0.4, 8.4);
  }
  // Skene stage building behind the orchestra (+Z)
  addBox(g, 20, 0.6, 5.5, MAT.marbleShade, 0, 0.4, 10.6);
  addBox(g, 18, 5.2, 4.2, MAT.marble, 0, 1.0, 11.0);
  addBox(g, 18.2, 0.7, 4.4, MAT.aegean, 0, 1.0, 11.0);
  rowX(g, 7, -7.8, 7.8, 1.0, 8.7, 4.6, 0.32, 'ionic');
  addBox(g, 18.6, 0.6, 1.0, MAT.marble, 0, 5.6, 8.7);
  addBox(g, 18.8, 0.45, 1.1, MAT.aegean, 0, 6.2, 8.7);
  addTileRoof(g, 19, 1.8, 5.2, 0, 6.2, 11.0);
  for (const x of [-5, 0, 5]) addDoor(g, x, 1.0, 8.95, 1.6, 3.2, MAT.aegean);
  // parodoi side entrances marked by pylons already
  return g;
}

function buildAgoraStoaMuseum() {
  const g = new THREE.Group();
  g.name = 'greece-agora-stoa-museum';
  const top = addSteps3(g, 32, 14, 0.35, 0.5, MAT.marbleShade, 0, 0, 0, 2);
  // back wall and side walls
  addBox(g, 31, 6.6, 0.8, MAT.marble, 0, top, -6.0);
  addBox(g, 0.8, 6.6, 12, MAT.marble, -15.1, top, -0.4);
  addBox(g, 0.8, 6.6, 12, MAT.marble, 15.1, top, -0.4);
  addBox(g, 31, 0.15, 12.5, MAT.paving, 0, top, -0.2);
  // Doric outer colonnade (front, +Z) and Ionic inner colonnade
  rowX(g, 15, -14.4, 14.4, top, 5.6, 6.2, 0.42, 'doric');
  rowX(g, 8, -12.6, 12.6, top, 0.2, 6.2, 0.34, 'ionic');
  // entablature
  addBox(g, 31.6, 0.8, 13.2, MAT.marble, 0, top + 6.6, -0.3);
  addFrieze(g, 31.7, 13.3, top + 7.4, 0.8);
  addBox(g, 32.0, 0.4, 13.6, MAT.marble, 0, top + 8.2, -0.3);
  addTileRoof(g, 32.0, 2.4, 13.6, 0, top + 8.6, -0.3);
  // exhibits: statues and vases along the back wall
  for (const x of [-12, -6, 6, 12]) addStatue(g, x, top + 0.15, -4.6, 0.75, MAT.marble, 0);
  for (const x of [-9, -3, 0, 3, 9]) addAmphora(g, x, top + 0.15, -4.8, 1.6, x % 2 ? MAT.terracottaDark : MAT.eyeBlack);
  // painted panels on back wall
  for (const x of [-9, -3, 3, 9]) addBox(g, 2.2, 1.8, 0.1, MAT.aegeanLight, x, top + 3.6, -5.55);
  return g;
}

function buildOlympicStadium() {
  const g = new THREE.Group();
  g.name = 'greece-olympic-stadium';
  addBox(g, 22, 0.3, 40, MAT.grass, 0, 0, 0);
  // track surface (packed earth)
  addBox(g, 12, 0.12, 34, MAT.stone, 0, 0.3, -1.5);
  // starting & finishing stone sills (balbis)
  addBox(g, 11, 0.18, 0.6, MAT.marble, 0, 0.42, -17.5);
  addBox(g, 11, 0.18, 0.6, MAT.marble, 0, 0.42, 14.5);
  // tiered embankments on long sides
  for (const s of [-1, 1]) {
    for (let t = 0; t < 5; t++) {
      addBox(g, 1.5, 0.7, 36 - t * 0.0, t % 2 ? MAT.marbleShade : MAT.marble, s * (6.8 + t * 1.45), 0.3 + t * 0.0, -1.0);
      // raise each tier
    }
  }
  // redo tiers with proper heights
  for (const s of [-1, 1]) {
    for (let t = 0; t < 5; t++) {
      addBox(g, 1.5, 0.65 * (t + 1), 36, t % 2 ? MAT.stone : MAT.marbleShade, s * (6.8 + t * 1.45), 0.3, -1.0);
    }
  }
  // curved sphendone at the far end (-Z): semicircular tiers
  for (let t = 0; t < 5; t++) {
    const r = 6.8 + t * 1.45;
    const segs = 16;
    for (let i = 0; i < segs; i++) {
      const a = Math.PI + (Math.PI * (i + 0.5)) / segs; // bottom half (-Z)
      const x = Math.cos(a) * r * (s => s)(1);
      const z = -17.0 + Math.sin(a) * r;
      const len = (Math.PI * r) / segs + 0.1;
      const m = addBox(g, len, 0.65 * (t + 1), 1.5, t % 2 ? MAT.stone : MAT.marbleShade, x, 0.3, z);
      m.rotation.y = -a;
    }
  }
  // open end (+Z): entrance gateway with columns
  rowX(g, 2, -4.5, 4.5, 0.3, 18.6, 5.0, 0.45);
  addBox(g, 11.5, 0.8, 1.4, MAT.marble, 0, 5.3, 18.6);
  addBox(g, 11.7, 0.5, 1.5, MAT.aegean, 0, 6.1, 18.6);
  addPedimentZ(g, 11.7, 1.8, 1.5, MAT.marble, 0, 6.6, 18.6);
  // bronze victory tripod at the curved end
  const tx = 0, tz = -12.5;
  addBox(g, 2.2, 0.5, 2.2, MAT.marbleShade, tx, 0.42, tz);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = addCyl(g, 0.09, 0.09, 3.2, MAT.bronze, tx + Math.cos(a) * 0.7, 0.92, tz + Math.sin(a) * 0.7, 6);
    leg.rotation.z = Math.cos(a) * 0.12;
    leg.rotation.x = -Math.sin(a) * 0.12;
  }
  addCyl(g, 1.1, 0.8, 0.9, MAT.bronze, tx, 4.0, tz, 14);
  addCone(g, 0.6, 1.4, MAT.flame, tx, 4.8, tz, 7);
  // banners along the sides
  for (const s of [-1, 1]) {
    for (const z of [-10, 0, 10]) {
      addCyl(g, 0.08, 0.1, 6.5, MAT.wood, s * 14.6, 0, z, 6);
      addBox(g, 0.06, 2.2, 1.3, s > 0 ? MAT.aegean : MAT.red, s * 14.6, 4.0, z + 0.7);
    }
  }
  return g;
}

function buildAreopagusCourt() {
  const g = new THREE.Group();
  g.name = 'greece-areopagus-court';
  const top = addSteps3(g, 26, 24, 0.4, 0.6, MAT.stone, 0, 0, 0, 2);
  addBox(g, 23, 0.15, 21, MAT.paving, 0, top, 0);
  const y0 = top + 0.15;
  // open court with a colonnaded hall at the back
  addBox(g, 20, 6.0, 7, MAT.marble, 0, y0, -6.5);
  rowX(g, 6, -8.5, 8.5, y0, -2.2, 5.8, 0.46);
  addBox(g, 21, 0.8, 2.0, MAT.marble, 0, y0 + 5.8, -2.2);
  addBox(g, 21.2, 0.6, 8.4, MAT.marble, 0, y0 + 6.6, -6.0);
  addFrieze(g, 21.3, 8.5, y0 + 7.2, 0.7);
  addTileRoof(g, 21.6, 2.2, 8.8, 0, y0 + 7.9, -6.0);
  addDoor(g, 0, y0, -2.95, 2.4, 4.2, MAT.bronze);
  // judges' stone benches in a semicircle
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * 0.15 + (Math.PI * 0.7 * i) / 8;
    const x = Math.cos(a) * 6.5;
    const z = 8.5 - Math.sin(a) * 5.0;
    const b = addBox(g, 1.6, 0.7, 0.8, MAT.marbleShade, x, y0, z);
    b.rotation.y = a - Math.PI / 2;
  }
  // two unhewn stones: of Outrage and of Ruthlessness
  addBox(g, 1.3, 0.9, 1.1, MAT.stoneDark, -2.2, y0, 4.0, 0.3);
  addBox(g, 1.3, 0.9, 1.1, MAT.stoneDark, 2.2, y0, 4.0, -0.2);
  // altar
  addBox(g, 1.6, 1.2, 1.2, MAT.marble, 0, y0, 6.2);
  addCypress(g, -10.5, y0, 8.5, 0.9);
  addCypress(g, 10.5, y0, 8.5, 0.9);
  return g;
}

function buildHopliteGarrison() {
  const g = new THREE.Group();
  g.name = 'greece-hoplite-garrison';
  addBox(g, 22, 0.4, 22, MAT.stone, 0, 0, 0);
  // barracks block
  addBox(g, 18, 5.0, 10, MAT.marbleWarm, 0, 0.4, -4.5);
  addBox(g, 18.2, 0.8, 10.2, MAT.aegean, 0, 0.4, -4.5);
  addTileRoof(g, 19.2, 2.4, 11.2, 0, 5.4, -4.5);
  // fortified watchtower
  addBox(g, 6.5, 13.5, 6.5, MAT.marble, 6.0, 0.4, 4.5);
  addBox(g, 6.7, 0.8, 6.7, MAT.aegean, 6.0, 0.4, 4.5);
  // crenellations
  for (let i = 0; i < 4; i++) {
    const o = -2.7 + i * 1.8;
    addBox(g, 1.0, 1.1, 0.6, MAT.marble, 6.0 + o, 13.9, 7.5);
    addBox(g, 1.0, 1.1, 0.6, MAT.marble, 6.0 + o, 13.9, 1.5);
    addBox(g, 0.6, 1.1, 1.0, MAT.marble, 3.0, 13.9, 4.5 + o);
    addBox(g, 0.6, 1.1, 1.0, MAT.marble, 9.0, 13.9, 4.5 + o);
  }
  addHipRoof(g, 5.2, 2.2, 5.2, MAT.terracotta, 6.0, 13.9, 4.5);
  // arrow slits
  for (const y of [5.5, 9.0]) addBox(g, 0.4, 1.4, 0.12, MAT.woodDark, 6.0, y, 7.78);
  // hoplite shields hung on the barracks wall (bronze round aspis)
  for (const x of [-7, -4.2, -1.4, 1.4]) {
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.18, 18), MAT.bronze);
    sh.rotation.x = Math.PI / 2;
    sh.position.set(x, 3.0, 0.6);
    g.add(sh);
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.22, 12), MAT.red);
    boss.rotation.x = Math.PI / 2;
    boss.position.set(x, 3.0, 0.66);
    g.add(boss);
  }
  addDoor(g, -4.0, 0.4, 0.55, 2.0, 3.4, MAT.woodDark);
  // spears rack
  for (let i = 0; i < 5; i++) {
    const sp = addCyl(g, 0.05, 0.05, 4.2, MAT.wood, -9.5 + i * 0.35, 0.4, 3.0, 5);
    sp.rotation.x = -0.12;
    addCone(g, 0.1, 0.4, MAT.bronze, -9.5 + i * 0.35, 4.5, 3.5, 5);
  }
  // banner pole
  addCyl(g, 0.08, 0.1, 7, MAT.wood, -8.5, 0.4, 8.5, 6);
  addBox(g, 0.06, 2.0, 1.4, MAT.aegean, -8.5, 5.0, 9.25);
  return g;
}

function buildCisternFireWatch() {
  const g = new THREE.Group();
  g.name = 'greece-cistern-fire-watch';
  addBox(g, 22, 0.4, 22, MAT.stone, 0, 0, 0);
  // station house
  addBox(g, 14, 4.8, 9, MAT.lime, -3, 0.4, -5.5);
  addTileRoof(g, 15.2, 2.2, 10.2, -3, 5.2, -5.5);
  addDoor(g, -6, 0.4, -0.95, 2.6, 3.4, MAT.red);
  addDoor(g, -0.5, 0.4, -0.95, 2.6, 3.4, MAT.red);
  // large round stone cistern
  addCyl(g, 4.2, 4.5, 3.2, MAT.stoneDark, 5.5, 0.4, 4.5, 20);
  addCyl(g, 3.6, 3.6, 0.2, MAT.water, 5.5, 3.45, 4.5, 20);
  addCyl(g, 4.5, 4.5, 0.35, MAT.marbleShade, 5.5, 3.4, 4.5, 20);
  addCyl(g, 3.6, 3.6, 0.12, MAT.water, 5.5, 3.62, 4.5, 20);
  // fire-watch tower with beacon brazier
  addBox(g, 4.4, 11, 4.4, MAT.marbleWarm, -7.5, 0.4, 5.5);
  addBox(g, 5.2, 0.5, 5.2, MAT.marble, -7.5, 11.4, 5.5);
  for (const [dx, dz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) addBox(g, 0.4, 2.2, 0.4, MAT.marble, -7.5 + dx, 11.9, 5.5 + dz);
  addHipRoof(g, 5.6, 1.8, 5.6, MAT.terracotta, -7.5, 14.1, 5.5);
  addCyl(g, 0.9, 0.6, 0.6, MAT.bronze, -7.5, 11.9, 5.5, 10);
  addCone(g, 0.7, 1.6, MAT.flame, -7.5, 12.4, 5.5, 7);
  addCone(g, 0.35, 1.0, MAT.flameCore, -7.5, 12.5, 5.5, 6);
  // buckets and water amphorae
  for (const [x, z] of [[-2, 4], [-0.8, 4.6], [-1.6, 5.4], [0.4, 7.5]]) {
    addCyl(g, 0.45, 0.35, 0.7, MAT.wood, x, 0.4, z, 8);
  }
  addAmphora(g, 1.0, 0.4, 2.0, 1.4);
  addAmphora(g, 2.2, 0.4, 1.4, 1.2);
  return g;
}

function buildAsclepeionSanctuary() {
  const g = new THREE.Group();
  g.name = 'greece-asclepeion-sanctuary';
  const top = addSteps3(g, 28, 26, 0.35, 0.5, MAT.marbleShade, 0, 0, 0, 2);
  addBox(g, 25, 0.12, 23, MAT.grass, 0, top, 0);
  const y0 = top + 0.12;
  // temple of Asclepius at back
  addBox(g, 12, 5.6, 8, MAT.marble, -4, y0, -6.5);
  rowX(g, 6, -9.2, 1.2, y0, -1.6, 5.4, 0.42);
  addBox(g, 13.4, 0.8, 9.8, MAT.marble, -4, y0 + 5.6, -6.0);
  addFrieze(g, 13.5, 9.9, y0 + 6.4, 0.7);
  addPedimentZ(g, 13.6, 2.2, 1.0, MAT.marble, -4, y0 + 7.1, -1.6);
  addGableRoof(g, 13.6, 2.2, 9.8, MAT.terracotta, -4, y0 + 7.1, -6.0);
  addDoor(g, -4, y0, -2.45, 2.0, 3.6, MAT.aegean);
  // abaton sleeping stoa on the right: long colonnade
  addBox(g, 6, 4.4, 18, MAT.lime, 9.5, y0, -1.5);
  rowZ(g, 7, -9.5, 6.5, y0, 5.8, 4.2, 0.3, 'ionic');
  const rr = addGableRoof(g, 6.8, 1.6, 18.8, MAT.terracotta, 9.5, y0 + 4.4, -1.5);
  rr.rotation.y = Math.PI / 2;
  // sacred spring basin
  addCyl(g, 3.0, 3.2, 0.9, MAT.marble, -6, y0, 6.5, 20);
  addCyl(g, 2.5, 2.5, 0.1, MAT.water, -6, y0 + 0.85, 6.5, 20);
  // serpent staff emblem (rod of Asclepius) on a pedestal
  addBox(g, 1.6, 0.5, 1.6, MAT.marbleShade, 1.5, y0, 7.5);
  addCyl(g, 0.16, 0.18, 5.2, MAT.wood, 1.5, y0 + 0.5, 7.5, 8);
  const snake = new THREE.Mesh(new THREE.TorusKnotGeometry(0.55, 0.13, 64, 8, 2, 5), MAT.olive);
  snake.scale.set(0.8, 1.6, 0.8);
  snake.position.set(1.5, y0 + 3.4, 7.5);
  g.add(snake);
  addSphere(g, 0.22, MAT.olive, 1.9, y0 + 5.4, 7.7);
  addOliveTree(g, -10.5, y0, 7.5, 0.9);
  addCypress(g, 10.5, y0, 9.5, 0.9);
  return g;
}

function buildPlatoAcademy() {
  const g = new THREE.Group();
  g.name = 'greece-plato-academy';
  addBox(g, 28, 0.3, 26, MAT.grass, 0, 0, 0);
  addBox(g, 24, 0.12, 12, MAT.paving, 0, 0.3, 1.0);
  // shaded marble portico / exedra hall
  addBox(g, 22, 5.4, 6.5, MAT.marble, 0, 0.42, -7.5);
  addBox(g, 22.2, 0.8, 6.7, MAT.aegean, 0, 0.42, -7.5);
  rowX(g, 8, -9.8, 9.8, 0.42, -3.4, 5.2, 0.4, 'ionic');
  addBox(g, 23, 0.7, 1.4, MAT.marble, 0, 5.62, -3.4);
  addBox(g, 23.4, 0.8, 8.2, MAT.marble, 0, 5.82, -7.2);
  addFrieze(g, 23.5, 8.3, 6.62, 0.7);
  addTileRoof(g, 23.6, 2.2, 8.6, 0, 7.32, -7.2);
  addDoor(g, 0, 0.42, -4.2, 2.2, 3.6, MAT.aegean);
  // benches for students under the portico
  for (const x of [-6, 6]) addBox(g, 4.0, 0.6, 0.8, MAT.marbleShade, x, 0.42, -4.6);
  // olive courtyard with a statue of Athena / Plato & sundial
  addOliveTree(g, -9, 0.3, 6.5, 1.1);
  addOliveTree(g, 9.5, 0.3, 7.0, 1.0);
  addOliveTree(g, -3.5, 0.3, 10.0, 0.9);
  addStatue(g, 3.5, 0.42, 6.0, 0.9);
  addCyl(g, 0.5, 0.6, 1.4, MAT.marbleShade, 0, 0.42, 3.0, 10);
  addCyl(g, 0.8, 0.8, 0.15, MAT.marble, 0, 1.82, 3.0, 12);
  // scroll shelves / herm
  addBox(g, 0.7, 2.2, 0.7, MAT.marble, -6.5, 0.42, 3.5);
  addSphere(g, 0.4, MAT.marble, -6.5, 2.95, 3.5);
  return g;
}

function buildMarbleFountainHouse() {
  const g = new THREE.Group();
  g.name = 'greece-marble-fountain-house';
  const top = addSteps3(g, 22, 20, 0.35, 0.5, MAT.marbleShade, 0, 0, 0, 2);
  // rear reservoir wall
  addBox(g, 20, 6.2, 5, MAT.marble, 0, top, -6.0);
  addBox(g, 20.2, 0.7, 5.2, MAT.aegean, 0, top, -6.0);
  // stone conduit along the back
  addBox(g, 22, 1.0, 1.2, MAT.stoneDark, 0, top + 5.0, -8.6);
  // Doric colonnade front
  rowX(g, 7, -8.4, 8.4, top, 1.6, 5.4, 0.42);
  addBox(g, 20.4, 0.8, 9.2, MAT.marble, 0, top + 5.4, -2.2);
  addFrieze(g, 20.5, 9.3, top + 6.2, 0.7);
  addPedimentZ(g, 20.6, 2.6, 1.0, MAT.marble, 0, top + 6.9, 2.0);
  addPedimentZ(g, 17.6, 1.9, 1.1, MAT.aegeanLight, 0, top + 7.05, 2.02);
  addGableRoof(g, 20.6, 2.6, 9.4, MAT.terracotta, 0, top + 6.9, -2.2);
  // side walls (paraskenia)
  addBox(g, 1.0, 4.4, 5.5, MAT.marble, -9.6, top, -0.6);
  addBox(g, 1.0, 4.4, 5.5, MAT.marble, 9.6, top, -0.6);
  // back parapet with nine lion-head spouts
  addBox(g, 18, 1.3, 1.0, MAT.marbleShade, 0, top, -3.2);
  for (let i = 0; i < 9; i++) {
    const x = -7.2 + i * 1.8;
    addSphere(g, 0.32, MAT.bronze, x, top + 1.55, -2.65, 1, 1, 0.6);
    addBox(g, 0.16, 1.0, 0.1, MAT.water, x, top + 0.5, -2.62);
  }
  // long draw basin
  addBox(g, 18.4, 0.9, 2.2, MAT.marble, 0, top, -1.6);
  addBox(g, 17.6, 0.1, 1.6, MAT.water, 0, top + 0.85, -1.6);
  // amphorae waiting to be filled
  addAmphora(g, -6.5, top, 0.2, 1.3);
  addAmphora(g, 6.8, top, 0.1, 1.2);
  // front apron
  addBox(g, 20, 0.12, 5, MAT.paving, 0, top, 5.5);
  return g;
}

function buildOliveLaurelGrove() {
  const g = new THREE.Group();
  g.name = 'greece-olive-laurel-grove';
  addBox(g, 24, 0.25, 24, MAT.grass, 0, 0, 0);
  // tiled plaza
  addBox(g, 12, 0.12, 12, MAT.paving, 0, 0.25, 0);
  for (let i = -2; i <= 2; i++) {
    addBox(g, 12, 0.02, 0.12, MAT.terracotta, 0, 0.37, i * 2.4);
    addBox(g, 0.12, 0.02, 12, MAT.terracotta, i * 2.4, 0.37, 0);
  }
  // marble statue pedestal with bronze athlete
  addStatue(g, 0, 0.37, 0, 1.1, MAT.bronze);
  // olive trees
  addOliveTree(g, -8.5, 0.25, -7.5, 1.2);
  addOliveTree(g, 8.0, 0.25, -8.0, 1.1);
  addOliveTree(g, -8.0, 0.25, 7.5, 1.0);
  addOliveTree(g, 7.5, 0.25, 8.0, 1.2);
  addOliveTree(g, 0.5, 0.25, -9.5, 1.0);
  // cypresses
  addCypress(g, -10, 0.25, 0.5, 1.1);
  addCypress(g, 10, 0.25, -1.0, 1.2);
  addCypress(g, -4.5, 0.25, 10, 1.0);
  addCypress(g, 4.0, 0.25, 10.2, 0.9);
  // laurel shrubs
  for (const [x, z] of [[-5.5, -5.5], [5.5, -5.5], [-5.5, 5.5], [5.5, 5.5]]) {
    addSphere(g, 1.0, MAT.oliveLight, x, 1.0, z, 1, 0.8, 1);
  }
  // stone benches
  addBox(g, 3.2, 0.6, 0.8, MAT.marbleShade, 0, 0.37, 4.6);
  addBox(g, 3.2, 0.6, 0.8, MAT.marbleShade, 0, 0.37, -4.6);
  return g;
}

// ---------------------------------------------------------------------------
// Vehicles (5): +X forward, wheels touch Y = 0
// ---------------------------------------------------------------------------

function addWheel(g, radius, width, x, z, rim = MAT.woodDark) {
  const w = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 14), rim);
  w.rotation.x = Math.PI / 2;
  w.position.set(x, radius, z);
  g.add(w);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, width + 0.06, 8), MAT.woodLight);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(x, radius, z);
  g.add(hub);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.8, 0.06, width + 0.02), MAT.woodLight);
    spoke.rotation.x = (i * Math.PI) / 4;
    spoke.position.set(x, radius, z);
    g.add(spoke);
  }
  return w;
}

function addOx(g, x, z, s = 1) {
  addBox(g, 1.7 * s, 0.8 * s, 0.75 * s, MAT.ox, x, 0.75 * s, z);
  addBox(g, 0.6 * s, 0.55 * s, 0.5 * s, MAT.ox, x + 1.05 * s, 1.0 * s, z);
  for (const sz of [-1, 1]) {
    const horn = addCone(g, 0.06 * s, 0.45 * s, MAT.ivory, x + 1.0 * s, 1.5 * s, z + sz * 0.28 * s, 5);
    horn.rotation.x = sz * 0.9;
  }
  for (const [dx, dz] of [[-0.6, -0.25], [0.6, -0.25], [-0.6, 0.25], [0.6, 0.25]]) {
    addBox(g, 0.18 * s, 0.78 * s, 0.18 * s, MAT.oxDark, x + dx * s, 0, z + dz * s);
  }
}

function addHorse(g, x, z, s = 1, mat = MAT.horse) {
  addBox(g, 1.6 * s, 0.7 * s, 0.6 * s, mat, x, 0.95 * s, z);
  const neck = addBox(g, 0.4 * s, 0.9 * s, 0.4 * s, mat, x + 0.8 * s, 1.3 * s, z);
  neck.rotation.z = -0.5;
  addBox(g, 0.6 * s, 0.35 * s, 0.32 * s, mat, x + 1.2 * s, 1.9 * s, z);
  for (const sz of [-1, 1]) addCone(g, 0.07 * s, 0.25 * s, mat, x + 1.0 * s, 2.2 * s, z + sz * 0.1 * s, 5);
  for (const [dx, dz] of [[-0.55, -0.2], [0.55, -0.2], [-0.55, 0.2], [0.55, 0.2]]) {
    addBox(g, 0.16 * s, 0.98 * s, 0.16 * s, mat, x + dx * s, 0, z + dz * s);
  }
  const tail = addBox(g, 0.5 * s, 0.12 * s, 0.12 * s, MAT.horseDark, x - 0.95 * s, 1.3 * s, z);
  tail.rotation.z = 0.6;
  addBox(g, 0.5 * s, 0.15 * s, 0.42 * s, MAT.horseDark, x + 0.75 * s, 2.05 * s, z); // mane
}

function buildAmphoraHandcart() {
  const g = new THREE.Group();
  g.name = 'greece-amphora-handcart';
  addBox(g, 2.2, 0.18, 1.3, MAT.wood, -0.2, 0.62, 0);
  addBox(g, 2.2, 0.4, 0.1, MAT.woodLight, -0.2, 0.8, 0.62);
  addBox(g, 2.2, 0.4, 0.1, MAT.woodLight, -0.2, 0.8, -0.62);
  addBox(g, 0.1, 0.4, 1.3, MAT.woodLight, -1.25, 0.8, 0);
  addWheel(g, 0.62, 0.12, -0.2, 0.78);
  addWheel(g, 0.62, 0.12, -0.2, -0.78);
  // handles forward +X
  for (const sz of [-0.45, 0.45]) {
    const h = addBox(g, 1.6, 0.08, 0.08, MAT.wood, 1.6, 0.62, sz);
    h.rotation.z = -0.05;
  }
  // legs
  addBox(g, 0.1, 0.62, 0.1, MAT.woodDark, -1.1, 0, 0.4);
  addBox(g, 0.1, 0.62, 0.1, MAT.woodDark, -1.1, 0, -0.4);
  addAmphora(g, -0.6, 0.8, 0.25, 1.0);
  addAmphora(g, 0.2, 0.8, -0.2, 1.1);
  addAmphora(g, -0.5, 0.8, -0.3, 0.8);
  return g;
}

function buildOliveOxCart() {
  const g = new THREE.Group();
  g.name = 'greece-olive-ox-cart';
  addBox(g, 2.6, 0.2, 1.5, MAT.wood, -0.9, 0.8, 0);
  for (const sz of [-0.72, 0.72]) addBox(g, 2.6, 0.55, 0.1, MAT.woodLight, -0.9, 1.0, sz);
  addBox(g, 0.1, 0.55, 1.5, MAT.woodLight, -2.15, 1.0, 0);
  addWheel(g, 0.85, 0.14, -0.9, 0.9);
  addWheel(g, 0.85, 0.14, -0.9, -0.9);
  // yoke pole
  addBox(g, 2.4, 0.12, 0.12, MAT.wood, 1.4, 0.95, 0);
  addOx(g, 2.3, 0, 0.95);
  // olive baskets & jars
  for (const [x, z] of [[-1.6, 0.3], [-0.6, -0.3], [-1.2, -0.35]]) {
    addCyl(g, 0.42, 0.32, 0.55, MAT.woodLight, x, 1.0, z, 9);
    addSphere(g, 0.38, MAT.olive, x, 1.6, z, 1, 0.4, 1);
  }
  addAmphora(g, -0.1, 1.0, 0.35, 0.9);
  return g;
}

function addChariotBody(g, bodyMat, trim) {
  // two large wheels
  addWheel(g, 0.78, 0.1, -0.5, 0.85, MAT.bronze);
  addWheel(g, 0.78, 0.1, -0.5, -0.85, MAT.bronze);
  // basket: curved front
  addBox(g, 1.3, 0.12, 1.3, MAT.wood, -0.45, 0.62, 0);
  const front = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.85, 14, 1, true, -Math.PI / 2, Math.PI), bodyMat);
  front.material = bodyMat;
  front.position.set(-0.35, 0.62 + 0.425, 0);
  g.add(front);
  addBox(g, 0.08, 0.7, 1.3, bodyMat, -1.05, 0.74, 0);
  addBox(g, 1.35, 0.08, 1.36, trim, -0.4, 1.45, 0);
  // draft pole rising to the yoke
  const pole = addBox(g, 2.6, 0.1, 0.1, MAT.wood, 1.0, 0.7, 0);
  pole.rotation.z = 0.18;
  addBox(g, 0.1, 0.1, 1.5, MAT.wood, 2.2, 1.15, 0);
}

function buildGreekChariot() {
  const g = new THREE.Group();
  g.name = 'greece-chariot';
  addChariotBody(g, MAT.aegean, MAT.gold);
  addHorse(g, 2.9, 0.42, 0.95);
  addHorse(g, 2.9, -0.42, 0.95, MAT.oxDark);
  // charioteer
  addCyl(g, 0.22, 0.28, 0.9, MAT.lime, -0.6, 0.74, 0, 8);
  addSphere(g, 0.18, MAT.skin, -0.6, 1.82, 0);
  return g;
}

function buildHoplitePatrolChariot() {
  const g = new THREE.Group();
  g.name = 'greece-hoplite-patrol-chariot';
  addChariotBody(g, MAT.red, MAT.bronze);
  addHorse(g, 2.9, 0.42, 0.95, MAT.horseDark);
  addHorse(g, 2.9, -0.42, 0.95);
  // hoplite with crested helmet, shield and spear
  addCyl(g, 0.24, 0.3, 0.95, MAT.bronze, -0.6, 0.74, -0.2, 8);
  addSphere(g, 0.19, MAT.bronze, -0.6, 1.88, -0.2);
  addBox(g, 0.08, 0.35, 0.5, MAT.red, -0.62, 2.0, -0.2);
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.08, 16), MAT.bronze);
  sh.rotation.x = Math.PI / 2;
  sh.position.set(-0.6, 1.25, -0.72);
  g.add(sh);
  const spear = addCyl(g, 0.035, 0.035, 3.2, MAT.wood, -0.35, 0.8, 0.25, 5);
  spear.rotation.z = -0.15;
  return g;
}

function buildWaterAmphoraWagon() {
  const g = new THREE.Group();
  g.name = 'greece-water-amphora-wagon';
  addBox(g, 3.0, 0.2, 1.6, MAT.wood, -0.6, 0.85, 0);
  for (const sz of [-0.78, 0.78]) addBox(g, 3.0, 0.5, 0.1, MAT.red, -0.6, 1.05, sz);
  addBox(g, 0.1, 0.5, 1.6, MAT.red, -2.05, 1.05, 0);
  addBox(g, 0.1, 0.5, 1.6, MAT.red, 0.85, 1.05, 0);
  // four wheels
  for (const x of [-1.6, 0.4]) for (const z of [-0.95, 0.95]) addWheel(g, x < 0 ? 0.8 : 0.62, 0.14, x, z);
  addBox(g, 2.2, 0.12, 0.12, MAT.wood, 1.9, 0.9, 0);
  addOx(g, 2.6, 0.0, 0.95);
  // big water amphorae / pithoi and buckets
  addAmphora(g, -1.5, 1.05, 0.35, 1.35, MAT.terracottaDark);
  addAmphora(g, -1.5, 1.05, -0.35, 1.35, MAT.terracottaDark);
  addAmphora(g, -0.3, 1.05, 0.35, 1.25);
  addAmphora(g, -0.3, 1.05, -0.35, 1.25);
  addCyl(g, 0.35, 0.28, 0.5, MAT.wood, 0.5, 1.05, 0, 8);
  return g;
}

// ---------------------------------------------------------------------------
// Maritime vessels (2): bow +X, waterline Y = 0
// ---------------------------------------------------------------------------

function hullShape(length, beam, depth, bowSharp = 1.0) {
  // Lofted hull via scaled sphere-ish lathe: use a custom geometry from cross sections
  const sections = 18;
  const radial = 10;
  const positions = [];
  const indices = [];
  for (let i = 0; i <= sections; i++) {
    const t = i / sections; // 0 stern, 1 bow
    const x = -length / 2 + length * t;
    // beam profile: narrow at ends
    let w = Math.sin(Math.PI * Math.min(1, Math.max(0, 0.08 + 0.84 * t)));
    w = Math.pow(w, 0.55);
    if (t > 0.8) w *= 1 - (t - 0.8) * bowSharp * 0.9;
    const halfB = (beam / 2) * Math.max(0.06, w);
    const keelDrop = depth * (0.75 + 0.25 * Math.sin(Math.PI * t));
    for (let j = 0; j <= radial; j++) {
      const a = Math.PI * (j / radial); // 0 starboard gunwale -> bottom -> port
      const y = 0.9 - (0.9 + keelDrop) * Math.sin(a) * 0.0; // placeholder
      positions.push(0); // filled below
      positions.push(0);
      positions.push(0);
      void y;
    }
  }
  // fill properly
  let k = 0;
  for (let i = 0; i <= sections; i++) {
    const t = i / sections;
    const x = -length / 2 + length * t;
    let w = Math.sin(Math.PI * Math.min(1, Math.max(0, 0.08 + 0.84 * t)));
    w = Math.pow(w, 0.55);
    if (t > 0.8) w *= 1 - (t - 0.8) * bowSharp * 0.9;
    const halfB = (beam / 2) * Math.max(0.06, w);
    const sheer = 0.9 + 0.9 * Math.pow(Math.abs(t - 0.45) * 1.6, 2); // raised bow & stern
    for (let j = 0; j <= radial; j++) {
      const a = Math.PI * (j / radial);
      const yy = sheer - (sheer + depth) * Math.sin(a);
      const zz = halfB * Math.cos(a);
      positions[k++] = x;
      positions[k++] = yy;
      positions[k++] = zz;
    }
  }
  for (let i = 0; i < sections; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function addEye(g, x, y, z, s = 1, side = 1) {
  const white = new THREE.Mesh(new THREE.CircleGeometry(0.55 * s, 16), MAT.eyeWhite);
  white.position.set(x, y, z);
  white.rotation.y = side > 0 ? 0 : Math.PI;
  // orient to face outward along z: CircleGeometry faces +Z
  g.add(white);
  const iris = new THREE.Mesh(new THREE.CircleGeometry(0.34 * s, 14), MAT.aegean);
  iris.position.set(x, y, z + side * 0.01);
  iris.rotation.y = side > 0 ? 0 : Math.PI;
  g.add(iris);
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.17 * s, 12), MAT.eyeBlack);
  pupil.position.set(x, y, z + side * 0.02);
  pupil.rotation.y = side > 0 ? 0 : Math.PI;
  g.add(pupil);
}

function addSquareSail(g, x, y, z, w, h, base, stripe) {
  addCyl(g, 0.14, 0.18, y + h + 1.2, MAT.woodDark, x, -0.2, z, 8); // mast
  addBox(g, 0.16, 0.16, w + 0.8, MAT.wood, x, y + h, z); // yard
  addBox(g, 0.14, 0.14, w + 0.4, MAT.wood, x, y - 0.1, z); // boom
  const sail = addBox(g, 0.06, h, w, base, x + 0.05, y, z);
  void sail;
  if (stripe) {
    for (const dz of [-w * 0.28, w * 0.28]) addBox(g, 0.08, h, w * 0.14, stripe, x + 0.06, y, z + dz);
  }
  return sail;
}

function buildGreekTrireme() {
  const g = new THREE.Group();
  g.name = 'greece-trireme';
  const hullMat = MAT.hull.clone();
  hullMat.side = THREE.DoubleSide;
  const hull = new THREE.Mesh(hullShape(20, 3.6, 1.3, 1.0), hullMat);
  g.add(hull);
  // red upper strake band
  const band = new THREE.Mesh(hullShape(20.05, 3.66, 1.3, 1.0), MAT.hullRed.clone());
  band.material.side = THREE.DoubleSide;
  band.scale.set(1, 0.35, 1.0);
  band.position.y = 0.62;
  g.add(band);
  // deck
  addBox(g, 16.5, 0.12, 2.6, MAT.woodLight, -0.5, 0.95, 0);
  // bronze ram at bow (+X), three-finned
  const ram = addCone(g, 0.55, 2.2, MAT.bronze, 10.0, -0.55, 0, 8);
  ram.rotation.z = -Math.PI / 2;
  ram.position.set(10.6, -0.35, 0);
  for (const dy of [-0.25, 0.25]) addBox(g, 1.6, 0.12, 0.7, MAT.bronze, 10.2, -0.35 + dy, 0);
  // bow post curving up (proembolion / stem)
  const stem = addBox(g, 0.4, 2.6, 0.5, MAT.hullRed, 9.6, 0.8, 0);
  stem.rotation.z = -0.35;
  // painted apotropaic eyes on both sides of the bow
  addEye(g, 8.0, 0.75, 1.42, 1.0, 1);
  addEye(g, 8.0, 0.75, -1.42, 1.0, -1);
  // stern ornament curving forward (aphlaston)
  const stern = addBox(g, 0.35, 3.2, 0.45, MAT.hullRed, -9.7, 1.0, 0);
  stern.rotation.z = 0.45;
  const sternTip = addBox(g, 1.4, 0.3, 0.4, MAT.aegean, -9.6, 4.0, 0);
  sternTip.rotation.z = 0.9;
  // outrigger (parexeiresia) and three banks of oars
  for (const s of [-1, 1]) {
    addBox(g, 15, 0.18, 0.5, MAT.wood, -0.8, 1.05, s * 1.95);
    for (let bank = 0; bank < 3; bank++) {
      const n = 12;
      for (let i = 0; i < n; i++) {
        const x = -7.2 + i * 1.2 + bank * 0.35;
        const oar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 3.6), MAT.woodLight);
        oar.position.set(x, 0.75 - bank * 0.32, s * 3.0);
        oar.rotation.x = s * (0.55 - bank * 0.08);
        g.add(oar);
      }
    }
  }
  // mast & sail with owl emblem
  addSquareSail(g, 0.2, 2.2, 0, 6.4, 5.2, MAT.sail, MAT.aegeanLight);
  // owl emblem: body + head + eyes
  const owlBody = new THREE.Mesh(new THREE.CircleGeometry(0.95, 14), MAT.aegean);
  owlBody.rotation.y = Math.PI / 2;
  owlBody.scale.set(1, 1.25, 1);
  owlBody.position.set(0.32, 4.7, 0);
  g.add(owlBody);
  for (const dz of [-0.32, 0.32]) {
    const eye = new THREE.Mesh(new THREE.CircleGeometry(0.22, 10), MAT.eyeWhite);
    eye.rotation.y = Math.PI / 2;
    eye.position.set(0.34, 5.25, dz);
    g.add(eye);
  }
  // steering oars at stern
  for (const s of [-1, 1]) {
    const st = addBox(g, 0.14, 3.0, 0.4, MAT.wood, -9.2, -1.2, s * 1.6);
    st.rotation.z = -0.5;
  }
  return g;
}

function buildAegeanMerchantGalley() {
  const g = new THREE.Group();
  g.name = 'greece-aegean-merchant-galley';
  const hullMat = MAT.wood.clone();
  hullMat.side = THREE.DoubleSide;
  const hull = new THREE.Mesh(hullShape(14, 5.2, 1.6, 0.4), hullMat);
  g.add(hull);
  const band = new THREE.Mesh(hullShape(14.05, 5.26, 1.6, 0.4), MAT.aegean.clone());
  band.material.side = THREE.DoubleSide;
  band.scale.set(1, 0.3, 1.0);
  band.position.y = 0.75;
  g.add(band);
  addBox(g, 10.5, 0.12, 4.0, MAT.woodLight, -0.3, 1.0, 0);
  // cargo of amphorae
  const spots = [[-3.2, -1.0], [-3.2, 0], [-3.2, 1.0], [-1.9, -1.2], [-1.9, 0.2], [1.8, -1.0], [1.8, 0.1], [1.8, 1.1], [3.0, -0.5], [3.0, 0.6]];
  spots.forEach(([x, z], i) => addAmphora(g, x, 1.1, z, 1.25, i % 3 === 0 ? MAT.terracottaDark : MAT.terracotta));
  // ochre-striped sail
  addSquareSail(g, 0.0, 2.4, 0, 6.0, 5.0, MAT.sail, MAT.sailOchre);
  // curved stern and bow posts
  const bow = addBox(g, 0.35, 2.2, 0.4, MAT.woodDark, 6.6, 1.0, 0);
  bow.rotation.z = -0.4;
  const stern = addBox(g, 0.35, 2.4, 0.4, MAT.woodDark, -6.7, 1.0, 0);
  stern.rotation.z = 0.4;
  // a few oars
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const oar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 3.2), MAT.woodLight);
    oar.position.set(-4.5 + i * 1.3, 0.6, s * 3.2);
    oar.rotation.x = s * 0.5;
    g.add(oar);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Street furniture (1)
// ---------------------------------------------------------------------------

function buildGreekTripodLamp() {
  const g = new THREE.Group();
  g.name = 'greece-tripod-lamp';
  // fluted marble pedestal
  addBox(g, 1.1, 0.25, 1.1, MAT.marbleShade, 0, 0, 0);
  addBox(g, 0.9, 0.2, 0.9, MAT.marble, 0, 0.25, 0);
  addCyl(g, 0.28, 0.34, 2.3, MAT.marble, 0, 0.45, 0, 12);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    addBox(g, 0.04, 2.2, 0.04, MAT.marbleShade, Math.cos(a) * 0.31, 0.5, Math.sin(a) * 0.31);
  }
  addBox(g, 0.95, 0.22, 0.95, MAT.marble, 0, 2.75, 0);
  // bronze Delphic tripod
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const leg = addCyl(g, 0.045, 0.06, 1.1, MAT.bronze, Math.cos(a) * 0.32, 2.97, Math.sin(a) * 0.32, 6);
    leg.rotation.z = Math.cos(a) * 0.18;
    leg.rotation.x = -Math.sin(a) * 0.18;
    // ring handles
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 12), MAT.bronze);
    ring.position.set(Math.cos(a) * 0.5, 4.25, Math.sin(a) * 0.5);
    ring.rotation.y = -a;
    g.add(ring);
  }
  addCyl(g, 0.62, 0.38, 0.42, MAT.bronze, 0, 4.0, 0, 14);
  addCyl(g, 0.5, 0.5, 0.06, MAT.bronzeDark, 0, 4.4, 0, 14);
  // oil flame
  addCone(g, 0.34, 0.95, MAT.flame, 0, 4.42, 0, 8);
  addCone(g, 0.17, 0.55, MAT.flameCore, 0, 4.46, 0, 6);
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
  await exportGlb(buildAtticCottage(), 'attic-cottage.glb');
  await exportGlb(buildCourtyardOikos(), 'courtyard-oikos.glb');
  await exportGlb(buildArtisanStoaHouse(), 'artisan-stoa-house.glb');
  await exportGlb(buildArchonVilla(), 'archon-villa.glb');
  await exportGlb(buildBouleuterionHall(), 'bouleuterion-hall.glb');
  await exportGlb(buildParthenonTemple(), 'parthenon-temple.glb');
  await exportGlb(buildEpidaurusTheater(), 'epidaurus-theater.glb');
  await exportGlb(buildAgoraStoaMuseum(), 'agora-stoa-museum.glb');
  await exportGlb(buildOlympicStadium(), 'olympic-stadium.glb');
  await exportGlb(buildAreopagusCourt(), 'areopagus-court.glb');
  await exportGlb(buildHopliteGarrison(), 'hoplite-garrison.glb');
  await exportGlb(buildCisternFireWatch(), 'cistern-fire-watch.glb');
  await exportGlb(buildAsclepeionSanctuary(), 'asclepeion-sanctuary.glb');
  await exportGlb(buildPlatoAcademy(), 'plato-academy.glb');
  await exportGlb(buildMarbleFountainHouse(), 'marble-fountain-house.glb');
  await exportGlb(buildOliveLaurelGrove(), 'olive-laurel-grove.glb');
  await exportGlb(buildAmphoraHandcart(), 'amphora-handcart.glb');
  await exportGlb(buildOliveOxCart(), 'olive-ox-cart.glb');
  await exportGlb(buildGreekChariot(), 'greek-chariot.glb');
  await exportGlb(buildHoplitePatrolChariot(), 'hoplite-patrol-chariot.glb');
  await exportGlb(buildWaterAmphoraWagon(), 'water-amphora-wagon.glb');
  await exportGlb(buildGreekTrireme(), 'greek-trireme.glb');
  await exportGlb(buildAegeanMerchantGalley(), 'aegean-merchant-galley.glb');
  await exportGlb(buildGreekTripodLamp(), 'greek-tripod-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
