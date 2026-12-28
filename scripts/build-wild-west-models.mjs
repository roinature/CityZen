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

const OUT_DIR = path.resolve('dlc/wild-west/models');

const MAT = {
  timber: new THREE.MeshStandardMaterial({ color: 0x8b6240, roughness: 0.9, metalness: 0.02 }),
  timberLight: new THREE.MeshStandardMaterial({ color: 0xb0865c, roughness: 0.88, metalness: 0.02 }),
  timberDark: new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.92, metalness: 0.02 }),
  weathered: new THREE.MeshStandardMaterial({ color: 0x9b8368, roughness: 0.93, metalness: 0.02 }),
  planks: new THREE.MeshStandardMaterial({ color: 0x7a573b, roughness: 0.9, metalness: 0.02 }),
  shingle: new THREE.MeshStandardMaterial({ color: 0x4d3a2c, roughness: 0.92, metalness: 0.02 }),
  adobe: new THREE.MeshStandardMaterial({ color: 0xd6b48a, roughness: 0.9, metalness: 0.01 }),
  sandstone: new THREE.MeshStandardMaterial({ color: 0xc9a87c, roughness: 0.86, metalness: 0.02 }),
  dust: new THREE.MeshStandardMaterial({ color: 0xc29e70, roughness: 0.96, metalness: 0.0 }),
  rock: new THREE.MeshStandardMaterial({ color: 0x8f6b50, roughness: 0.92, metalness: 0.02 }),
  brick: new THREE.MeshStandardMaterial({ color: 0x9c4632, roughness: 0.88, metalness: 0.03 }),
  brickDark: new THREE.MeshStandardMaterial({ color: 0x733022, roughness: 0.9, metalness: 0.03 }),
  barnRed: new THREE.MeshStandardMaterial({ color: 0x8f2d24, roughness: 0.84, metalness: 0.04 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0xa82820, roughness: 0.65, metalness: 0.08 }),
  ochre: new THREE.MeshStandardMaterial({ color: 0xc88a36, roughness: 0.82, metalness: 0.04 }),
  cream: new THREE.MeshStandardMaterial({ color: 0xf0e6d2, roughness: 0.84, metalness: 0.02 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.8, metalness: 0.02 }),
  canvas: new THREE.MeshStandardMaterial({ color: 0xebe3cf, roughness: 0.92, metalness: 0.0 }),
  wagonBlue: new THREE.MeshStandardMaterial({ color: 0x3b5875, roughness: 0.82, metalness: 0.05 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x2e2e30, roughness: 0.52, metalness: 0.68 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x5c6064, roughness: 0.48, metalness: 0.62 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd4a438, roughness: 0.34, metalness: 0.75 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x334754, roughness: 0.24, metalness: 0.32 }),
  warmGlow: new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: new THREE.Color(0xff9e30),
    emissiveIntensity: 0.95,
    roughness: 0.35,
    metalness: 0.05,
  }),
  cactus: new THREE.MeshStandardMaterial({ color: 0x4e7442, roughness: 0.88, metalness: 0.0 }),
  sage: new THREE.MeshStandardMaterial({ color: 0x7a8a5e, roughness: 0.94, metalness: 0.0 }),
  water: new THREE.MeshStandardMaterial({ color: 0x497e96, roughness: 0.22, metalness: 0.15 }),
};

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

function addCone(g, r, h, mat, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addGableRoof(g, w, h, d, mat, x = 0, y = 0, z = 0, rotY = 0) {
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
  m.rotation.y = rotY;
  g.add(m);
  return m;
}

function addSpokedWheel(g, radius, width, x, z, yOffset = 0) {
  const wheel = new THREE.Group();
  wheel.position.set(x, radius + yOffset, z);
  // Outer iron rim + wooden felloe
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.04, 0.055, 6, 16), MAT.timberDark);
  wheel.add(rim);
  const tire = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.025, 6, 16), MAT.iron);
  wheel.add(tire);
  // Hub
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, width + 0.06, 8), MAT.timberDark);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  // 4 crossed spokes (8 radial spokes)
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.88, 0.045, 0.04), MAT.timber);
    spoke.rotation.z = (i * Math.PI) / 4;
    wheel.add(spoke);
  }
  g.add(wheel);
  return wheel;
}

function addHitchingRail(g, x, y, z, len = 3.2, rotY = 0) {
  const h = new THREE.Group();
  h.position.set(x, y, z);
  h.rotation.y = rotY;
  addBox(h, 0.18, 1.15, 0.18, MAT.timberDark, -len / 2, 0, 0);
  addBox(h, 0.18, 1.15, 0.18, MAT.timberDark, len / 2, 0, 0);
  addCyl(h, 0.07, 0.07, len + 0.35, MAT.timber, 0, 0.96, 0, 8).rotation.z = Math.PI / 2;
  g.add(h);
}

function addBarrel(g, x, y, z, scale = 1) {
  addCyl(g, 0.32 * scale, 0.32 * scale, 0.85 * scale, MAT.timber, x, y, z, 10);
  addCyl(g, 0.34 * scale, 0.34 * scale, 0.07 * scale, MAT.iron, x, y + 0.18 * scale, z, 10);
  addCyl(g, 0.34 * scale, 0.34 * scale, 0.07 * scale, MAT.iron, x, y + 0.62 * scale, z, 10);
}

function addSaguaro(g, x, y, z, h = 3.8) {
  addCyl(g, 0.24, 0.3, h, MAT.cactus, x, y, z, 8);
  // Left arm
  addBox(g, 0.75, 0.32, 0.32, MAT.cactus, x - 0.42, y + h * 0.45, z);
  addCyl(g, 0.17, 0.2, h * 0.36, MAT.cactus, x - 0.78, y + h * 0.48, z, 8);
  // Right arm
  addBox(g, 0.65, 0.3, 0.3, MAT.cactus, x + 0.38, y + h * 0.56, z);
  addCyl(g, 0.16, 0.19, h * 0.28, MAT.cactus, x + 0.68, y + h * 0.59, z, 8);
}

function addPorchPosts(g, xs, y, z, h, mat = MAT.timberDark) {
  for (const px of xs) {
    addBox(g, 0.24, h, 0.24, mat, px, y, z);
  }
}

function addBoardwalk(g, w, d, x, y, z) {
  addBox(g, w, 0.36, d, MAT.planks, x, y, z);
  addBox(g, w + 0.1, 0.18, 0.45, MAT.timberDark, x, y, z + d / 2 + 0.2);
}

function addFenceSpan(g, x1, z1, x2, z2, y = 0.25) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const angle = Math.atan2(-dz, dx);
  const f = new THREE.Group();
  f.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
  f.rotation.y = angle;
  const posts = Math.max(2, Math.round(len / 2.6) + 1);
  for (let i = 0; i < posts; i++) {
    const px = -len / 2 + (len * i) / (posts - 1);
    addBox(f, 0.18, 1.35, 0.18, MAT.timberDark, px, 0, 0);
  }
  addBox(f, len, 0.14, 0.1, MAT.timber, 0, 0.48, 0);
  addBox(f, len, 0.14, 0.1, MAT.timber, 0, 1.02, 0);
  g.add(f);
}

// ---------------------------------------------------------------------------
// RESIDENTIAL BUILDINGS (4 — 3x3 / 4x4 lots)
// ---------------------------------------------------------------------------

/** 1. Frontier Homestead Log Cabin (Residential 3x3). */
function buildHomesteadCabin() {
  const g = new THREE.Group();
  g.name = 'ww-homestead-cabin';
  addBox(g, 19.2, 0.25, 19.2, MAT.dust, 0, 0, 0);
  // Log cabin body
  addBox(g, 11.4, 4.4, 8.2, MAT.timber, -0.8, 0.25, -1.6);
  // Horizontal log corner notches
  for (const ly of [0.8, 1.6, 2.4, 3.2, 4.0]) {
    addBox(g, 12.1, 0.34, 0.38, MAT.timberDark, -0.8, ly, -5.5);
    addBox(g, 12.1, 0.34, 0.38, MAT.timberDark, -0.8, ly, 2.3);
  }
  // Pitched shingle roof
  addGableRoof(g, 12.6, 3.1, 9.6, MAT.shingle, -0.8, 4.65, -1.6);
  // Covered front porch
  addBoardwalk(g, 11.4, 2.8, -0.8, 0.25, 3.9);
  addPorchPosts(g, [-6.0, -2.5, 1.0, 4.4], 0.61, 5.05, 3.4);
  const porchRoof = addBox(g, 11.8, 0.24, 3.3, MAT.shingle, -0.8, 3.85, 3.95);
  porchRoof.rotation.x = 0.16;
  // Stone chimney on right side
  addBox(g, 1.9, 6.2, 2.0, MAT.rock, 5.5, 0.25, -2.2);
  addBox(g, 1.35, 3.4, 1.4, MAT.rock, 5.5, 6.45, -2.2);
  // Door & glowing windows
  addBox(g, 1.45, 2.6, 0.22, MAT.timberDark, -0.8, 0.61, 2.55);
  addBox(g, 1.6, 1.45, 0.2, MAT.warmGlow, -3.9, 1.75, 2.55);
  addBox(g, 1.6, 1.45, 0.2, MAT.warmGlow, 2.3, 1.75, 2.55);
  // Split-rail yard fence, barrels & saguaro
  addFenceSpan(g, -8.5, 7.6, -2.5, 7.6);
  addFenceSpan(g, 1.5, 7.6, 8.5, 7.6);
  addFenceSpan(g, 8.5, 7.6, 8.5, -7.6);
  addBarrel(g, 4.4, 0.61, 4.4, 0.9);
  addSaguaro(g, -7.2, 0.25, 5.4, 3.4);
  return g;
}

/** 2. False-Front Frontier House (Residential 3x3). */
function buildFalseFrontHouse() {
  const g = new THREE.Group();
  g.name = 'ww-false-front-house';
  addBox(g, 19.2, 0.25, 19.2, MAT.dust, 0, 0, 0);
  // Main timber house behind false front
  addBox(g, 12.2, 5.6, 10.4, MAT.weathered, 0, 0.25, -1.8);
  addGableRoof(g, 12.6, 2.8, 10.8, MAT.shingle, 0, 5.85, -1.8);
  // Iconic tall rectangular Western false-front facade
  addBox(g, 12.6, 8.8, 0.85, MAT.timberLight, 0, 0.25, 3.55);
  addBox(g, 13.1, 0.55, 1.15, MAT.timberDark, 0, 9.05, 3.6);
  addBox(g, 10.4, 1.35, 0.25, MAT.cream, 0, 6.9, 4.0);
  // Boardwalk & covered awning porch
  addBoardwalk(g, 13.2, 3.0, 0, 0.25, 5.3);
  addPorchPosts(g, [-5.8, -2.0, 2.0, 5.8], 0.61, 6.55, 3.6);
  const awning = addBox(g, 13.2, 0.22, 3.4, MAT.timberDark, 0, 4.15, 5.45);
  awning.rotation.x = 0.14;
  // Windows & door
  addBox(g, 1.6, 2.8, 0.22, MAT.timberDark, 0, 0.61, 4.0);
  for (const wx of [-3.6, 3.6]) {
    addBox(g, 1.7, 1.8, 0.2, MAT.warmGlow, wx, 1.65, 4.0);
    addBox(g, 1.6, 1.6, 0.2, MAT.glass, wx, 4.85, 4.0);
  }
  addBox(g, 1.6, 1.6, 0.2, MAT.glass, 0, 4.85, 4.0);
  // Hitching rail & crate
  addHitchingRail(g, -4.6, 0.25, 8.0, 3.0);
  addBox(g, 1.1, 0.9, 1.1, MAT.timber, 4.8, 0.61, 5.4);
  return g;
}

/** 3. Frontier Rancher House (Residential 4x4). */
function buildRancherHouse() {
  const g = new THREE.Group();
  g.name = 'ww-rancher-house';
  addBox(g, 25.4, 0.25, 25.4, MAT.dust, 0, 0, 0);
  // Wide L-shaped adobe & timber ranch house
  addBox(g, 17.0, 4.6, 8.4, MAT.adobe, -1.5, 0.25, -4.5);
  addBox(g, 7.6, 4.6, 8.2, MAT.adobe, -6.2, 0.25, 3.5);
  addGableRoof(g, 17.8, 2.9, 9.4, MAT.shingle, -1.5, 4.85, -4.5);
  addGableRoof(g, 8.6, 2.4, 8.4, MAT.shingle, -6.2, 4.85, 3.5, Math.PI / 2);
  // Wrap-around veranda deck & posts
  addBoardwalk(g, 17.2, 3.2, -1.5, 0.25, 1.1);
  addPorchPosts(g, [-2.0, 1.8, 5.6], 0.61, 2.45, 3.6);
  const verandaRoof = addBox(g, 9.4, 0.22, 3.6, MAT.timberDark, 2.0, 4.1, 1.3);
  verandaRoof.rotation.x = 0.14;
  // Timber vigas & chimney
  addBox(g, 1.7, 7.4, 1.7, MAT.brick, 5.4, 0.25, -5.8);
  // Windows & door
  addBox(g, 1.6, 2.7, 0.22, MAT.timberDark, 1.2, 0.61, -0.25);
  addBox(g, 1.8, 1.55, 0.2, MAT.warmGlow, 4.4, 1.7, -0.25);
  addBox(g, 1.8, 1.55, 0.2, MAT.warmGlow, -6.2, 1.7, 7.65);
  // Ranch corral paddock in front-right yard + trough
  addFenceSpan(g, 1.2, 5.4, 10.6, 5.4);
  addFenceSpan(g, 10.6, 5.4, 10.6, 11.2);
  addFenceSpan(g, 1.2, 11.2, 10.6, 11.2);
  addFenceSpan(g, 1.2, 5.4, 1.2, 11.2);
  addBox(g, 2.6, 0.65, 1.1, MAT.timberDark, 5.8, 0.25, 8.2);
  addBox(g, 2.3, 0.18, 0.85, MAT.water, 5.8, 0.72, 8.2);
  addSaguaro(g, 9.8, 0.25, -6.5, 4.2);
  return g;
}

/** 4. Frontier Bunkhouse / Boarding House (Residential 3x3). */
function buildFrontierBunkhouse() {
  const g = new THREE.Group();
  g.name = 'ww-frontier-bunkhouse';
  addBox(g, 19.4, 0.25, 19.4, MAT.dust, 0, 0, 0);
  // Two-story timber boarding house
  addBox(g, 14.4, 8.4, 9.8, MAT.timber, 0, 0.25, -1.6);
  addGableRoof(g, 15.2, 3.0, 10.8, MAT.shingle, 0, 8.65, -1.6);
  // Ground boardwalk & upper balcony deck
  addBoardwalk(g, 14.8, 3.0, 0, 0.25, 4.6);
  addBox(g, 14.8, 0.28, 3.0, MAT.planks, 0, 4.45, 4.6);
  addPorchPosts(g, [-6.8, -2.3, 2.3, 6.8], 0.61, 5.85, 7.6);
  // Balcony railing
  addBox(g, 14.8, 0.16, 0.16, MAT.timberDark, 0, 5.65, 5.95);
  for (let rx = -6.4; rx <= 6.4; rx += 1.28) {
    addBox(g, 0.1, 1.0, 0.1, MAT.timberLight, rx, 4.7, 5.95);
  }
  const balcRoof = addBox(g, 15.0, 0.24, 3.4, MAT.shingle, 0, 8.15, 4.7);
  balcRoof.rotation.x = 0.14;
  // Ground & upper doors/windows
  addBox(g, 1.5, 2.7, 0.22, MAT.timberDark, 0, 0.61, 3.35);
  addBox(g, 1.5, 2.6, 0.22, MAT.timberDark, 0, 4.73, 3.35);
  for (const wx of [-4.6, 4.6]) {
    addBox(g, 1.7, 1.6, 0.2, MAT.warmGlow, wx, 1.7, 3.35);
    addBox(g, 1.7, 1.6, 0.2, MAT.warmGlow, wx, 5.7, 3.35);
  }
  // Chimney & barrels
  addBox(g, 1.4, 3.2, 1.4, MAT.brickDark, -5.2, 10.2, -1.6);
  addBarrel(g, 6.2, 0.61, 4.5, 0.95);
  addBarrel(g, 5.3, 0.61, 4.8, 0.95);
  return g;
}

// ---------------------------------------------------------------------------
// CIVIC, LANDMARK, WATERWORKS & PARK REPLACEMENTS (12)
// ---------------------------------------------------------------------------

/** 5. Frontier Bank & Town Hall (GOV_CITY_HALL). */
function buildFrontierBank() {
  const g = new THREE.Group();
  g.name = 'ww-frontier-bank';
  addBox(g, 23.6, 0.35, 21.6, MAT.dust, 0, 0, 0);
  addBoardwalk(g, 20.6, 3.4, 0, 0.35, 7.6);
  // Grand brick & sandstone bank building
  addBox(g, 19.4, 9.6, 13.6, MAT.brick, 0, 0.35, -0.8);
  // Sandstone quoins & cornice bands
  addBox(g, 19.8, 0.7, 14.0, MAT.sandstone, 0, 4.8, -0.8);
  addBox(g, 20.2, 0.85, 14.4, MAT.sandstone, 0, 9.95, -0.8);
  // Ornate stepped false-front pediment with clock
  addBox(g, 12.6, 3.8, 1.4, MAT.sandstone, 0, 10.8, 5.5);
  addBox(g, 7.4, 2.4, 1.5, MAT.sandstone, 0, 14.6, 5.5);
  addCyl(g, 1.35, 1.35, 0.35, MAT.cream, 0, 14.1, 6.28, 16).rotation.x = Math.PI / 2;
  addCyl(g, 1.48, 1.48, 0.25, MAT.brass, 0, 14.1, 6.2, 16).rotation.x = Math.PI / 2;
  // Grand portico columns & recessed double doors
  for (const cx of [-6.0, -2.5, 2.5, 6.0]) {
    addCyl(g, 0.42, 0.48, 8.6, MAT.sandstone, cx, 0.71, 6.8, 10);
  }
  addBox(g, 14.6, 0.75, 2.6, MAT.sandstone, 0, 9.3, 6.4);
  addBox(g, 3.0, 4.0, 0.3, MAT.timberDark, 0, 0.71, 6.02);
  addBox(g, 3.4, 0.45, 0.45, MAT.brass, 0, 4.75, 6.08);
  // Tall arched-feel windows
  for (const wx of [-6.8, -3.8, 3.8, 6.8]) {
    addBox(g, 1.75, 2.5, 0.22, MAT.warmGlow, wx, 1.65, 6.05);
    addBox(g, 1.75, 2.3, 0.22, MAT.glass, wx, 6.25, 6.05);
  }
  // Brass "BANK" signboard & flagpole
  addBox(g, 8.6, 1.15, 0.3, MAT.timberDark, 0, 11.6, 6.25);
  addBox(g, 8.0, 0.7, 0.34, MAT.brass, 0, 11.82, 6.26);
  addCyl(g, 0.08, 0.1, 4.6, MAT.steel, 0, 17.0, 5.5, 8);
  addBox(g, 2.2, 1.2, 0.08, MAT.crimson, 1.1, 20.1, 5.5);
  return g;
}

/** 6. Sheriff's Office & Jail (POLICE_STATION / POLICE_HQ). */
function buildSheriffOffice() {
  const g = new THREE.Group();
  g.name = 'ww-sheriff-office';
  addBox(g, 19.6, 0.25, 19.2, MAT.dust, 0, 0, 0);
  // Timber Sheriff office (left/front)
  addBox(g, 9.6, 5.4, 10.0, MAT.timber, -3.0, 0.25, -1.2);
  addGableRoof(g, 10.0, 2.5, 10.4, MAT.shingle, -3.0, 5.65, -1.2);
  // Tall false-front facade on Sheriff office
  addBox(g, 10.0, 8.0, 0.75, MAT.timberLight, -3.0, 0.25, 3.8);
  addBox(g, 10.5, 0.5, 1.0, MAT.timberDark, -3.0, 8.25, 3.85);
  // Gold sheriff star emblem on signboard
  addBox(g, 7.2, 1.4, 0.26, MAT.timberDark, -3.0, 6.1, 4.22);
  addCyl(g, 0.65, 0.65, 0.18, MAT.brass, -3.0, 6.8, 4.35, 6).rotation.x = Math.PI / 2;
  // Stone & iron-barred Jail cell wing (right)
  addBox(g, 6.8, 4.8, 8.8, MAT.sandstone, 5.2, 0.25, -1.4);
  addBox(g, 7.2, 0.55, 9.2, MAT.rock, 5.2, 5.05, -1.4);
  // Barred jail window
  addBox(g, 2.2, 1.6, 0.2, MAT.iron, 5.2, 2.2, 3.05);
  addBox(g, 1.9, 1.35, 0.24, MAT.glass, 5.2, 2.32, 3.06);
  for (const bx of [4.55, 4.98, 5.42, 5.85]) {
    addCyl(g, 0.045, 0.045, 1.4, MAT.steel, bx, 2.3, 3.22, 6);
  }
  // Boardwalk, covered porch & hitching rail
  addBoardwalk(g, 16.4, 3.0, 0.4, 0.25, 5.5);
  addPorchPosts(g, [-7.5, -3.0, 1.5], 0.61, 6.75, 3.6);
  const porch = addBox(g, 10.2, 0.22, 3.4, MAT.shingle, -3.0, 4.1, 5.65);
  porch.rotation.x = 0.14;
  addBox(g, 1.55, 2.75, 0.22, MAT.timberDark, -3.0, 0.61, 4.2);
  addBox(g, 1.7, 1.6, 0.2, MAT.warmGlow, -5.8, 1.65, 4.2);
  addBox(g, 1.7, 1.6, 0.2, MAT.warmGlow, -0.2, 1.65, 4.2);
  addHitchingRail(g, 4.8, 0.25, 7.8, 3.6);
  return g;
}

/** 7. Grand Wild West Saloon & Hotel (ART_THEATER). */
function buildGrandSaloon() {
  const g = new THREE.Group();
  g.name = 'ww-grand-saloon';
  addBox(g, 22.4, 0.3, 21.4, MAT.dust, 0, 0, 0);
  // Two-story saloon & hotel main hall
  addBox(g, 17.0, 9.2, 12.6, MAT.barnRed, 0, 0.3, -1.6);
  addGableRoof(g, 17.6, 3.0, 13.2, MAT.shingle, 0, 9.5, -1.6);
  // Iconic tall ornate stepped Saloon false-front
  addBox(g, 17.8, 11.4, 0.95, MAT.timberLight, 0, 0.3, 4.8);
  addBox(g, 11.2, 2.6, 1.0, MAT.crimson, 0, 11.7, 4.8);
  addBox(g, 18.4, 0.55, 1.25, MAT.timberDark, 0, 11.5, 4.85);
  addBox(g, 11.8, 0.55, 1.25, MAT.brass, 0, 14.3, 4.85);
  // Golden saloon signboard
  addBox(g, 10.2, 1.6, 0.28, MAT.timberDark, 0, 12.1, 5.38);
  addBox(g, 9.5, 0.95, 0.32, MAT.ochre, 0, 12.42, 5.4);
  // Wide boardwalk + upper balcony with posts & railings
  addBoardwalk(g, 18.4, 3.4, 0, 0.3, 6.8);
  addBox(g, 18.2, 0.3, 3.3, MAT.planks, 0, 4.75, 6.75);
  addPorchPosts(g, [-8.4, -4.2, 0, 4.2, 8.4], 0.66, 8.2, 8.2, MAT.cream);
  addBox(g, 18.2, 0.18, 0.18, MAT.cream, 0, 6.05, 8.25);
  for (let rx = -8.0; rx <= 8.0; rx += 1.0) {
    addBox(g, 0.1, 1.05, 0.1, MAT.cream, rx, 5.05, 8.25);
  }
  const balcRoof = addBox(g, 18.6, 0.25, 3.7, MAT.shingle, 0, 8.75, 6.85);
  balcRoof.rotation.x = 0.15;
  // Iconic swinging batwing saloon doors (with warm glow behind!)
  addBox(g, 2.5, 3.2, 0.2, MAT.warmGlow, 0, 0.66, 5.26);
  addBox(g, 1.05, 1.75, 0.16, MAT.timberDark, -0.62, 1.25, 5.42);
  addBox(g, 1.05, 1.75, 0.16, MAT.timberDark, 0.62, 1.25, 5.42);
  // Warm glowing saloon windows (ground & upper hotel floor)
  for (const wx of [-6.0, -3.2, 3.2, 6.0]) {
    addBox(g, 1.85, 2.1, 0.2, MAT.warmGlow, wx, 1.45, 5.32);
    addBox(g, 1.75, 2.0, 0.2, MAT.warmGlow, wx, 5.75, 5.32);
  }
  addBox(g, 1.75, 2.2, 0.2, MAT.warmGlow, 0, 5.75, 5.32);
  // Hitching rails & barrels out front
  addHitchingRail(g, -6.0, 0.3, 9.6, 3.6);
  addHitchingRail(g, 6.0, 0.3, 9.6, 3.6);
  addBarrel(g, -8.2, 0.66, 6.8, 0.95);
  addBarrel(g, 8.2, 0.66, 6.8, 0.95);
  return g;
}

/** 8. General Store & Mercantile (TOUR_STADIUM). */
function buildGeneralStore() {
  const g = new THREE.Group();
  g.name = 'ww-general-store';
  addBox(g, 22.0, 0.3, 20.6, MAT.dust, 0, 0, 0);
  addBox(g, 17.6, 6.6, 12.0, MAT.weathered, 0, 0.3, -1.6);
  addGableRoof(g, 18.0, 3.0, 12.6, MAT.shingle, 0, 6.9, -1.6);
  // Tall wooden false front with mercantile signboard
  addBox(g, 18.2, 9.6, 0.85, MAT.ochre, 0, 0.3, 4.4);
  addBox(g, 18.8, 0.55, 1.15, MAT.timberDark, 0, 9.9, 4.45);
  addBox(g, 14.0, 1.7, 0.28, MAT.cream, 0, 7.2, 4.88);
  addBox(g, 13.2, 0.35, 0.32, MAT.barnRed, 0, 7.9, 4.9);
  // Boardwalk & red-and-cream striped awning
  addBoardwalk(g, 18.6, 3.6, 0, 0.3, 6.4);
  addPorchPosts(g, [-8.4, -2.8, 2.8, 8.4], 0.66, 7.95, 3.8);
  for (let i = 0; i < 9; i++) {
    const sx = -8.0 + i * 2.0;
    const stripe = addBox(g, 2.0, 0.2, 3.8, i % 2 === 0 ? MAT.crimson : MAT.cream, sx, 4.4, 6.55);
    stripe.rotation.x = 0.22;
  }
  // Display windows & double entrance
  addBox(g, 2.4, 3.0, 0.22, MAT.timberDark, 0, 0.66, 4.85);
  for (const wx of [-5.4, 5.4]) {
    addBox(g, 4.2, 2.4, 0.2, MAT.warmGlow, wx, 1.35, 4.85);
  }
  // Crates, barrels & sacks on boardwalk
  addBox(g, 1.3, 1.1, 1.2, MAT.timberLight, -7.2, 0.66, 6.5);
  addBox(g, 1.0, 0.9, 1.0, MAT.timber, -7.0, 1.76, 6.4);
  addBarrel(g, 6.8, 0.66, 6.5, 1.0);
  addBarrel(g, 7.7, 0.66, 6.8, 1.0);
  addHitchingRail(g, 0, 0.3, 9.2, 4.4);
  return g;
}

/** 9. Territorial Courthouse & Assay Office (GOV_COURTHOUSE). */
function buildAssayCourthouse() {
  const g = new THREE.Group();
  g.name = 'ww-assay-courthouse';
  addBox(g, 21.6, 0.35, 20.6, MAT.dust, 0, 0, 0);
  // Stone plinth & steps
  addBox(g, 17.6, 1.0, 14.2, MAT.sandstone, 0, 0.35, -0.5);
  addBox(g, 7.4, 0.5, 2.2, MAT.sandstone, 0, 0.35, 7.4);
  // Main brick courthouse
  addBox(g, 16.4, 7.8, 12.2, MAT.brick, 0, 1.35, -0.8);
  addGableRoof(g, 17.2, 3.2, 13.0, MAT.shingle, 0, 9.15, -0.8);
  // Central wooden cupola & brass weathervane
  addBox(g, 4.0, 3.0, 4.0, MAT.cream, 0, 11.4, -0.8);
  addCone(g, 3.1, 2.4, MAT.shingle, 0, 14.4, -0.8, 4).rotation.y = Math.PI / 4;
  addCyl(g, 0.08, 0.1, 1.8, MAT.brass, 0, 16.8, -0.8, 8);
  // Classical timber portico
  for (const cx of [-4.5, -1.6, 1.6, 4.5]) {
    addCyl(g, 0.34, 0.38, 6.8, MAT.cream, cx, 1.35, 6.2, 10);
  }
  addBox(g, 11.2, 0.85, 2.8, MAT.cream, 0, 8.15, 5.8);
  addGableRoof(g, 11.2, 2.2, 2.8, MAT.sandstone, 0, 9.0, 5.8, Math.PI / 2);
  // Doors & windows
  addBox(g, 2.4, 3.4, 0.25, MAT.timberDark, 0, 1.35, 5.35);
  for (const wx of [-5.8, -3.2, 3.2, 5.8]) {
    addBox(g, 1.5, 2.3, 0.2, MAT.glass, wx, 2.6, 5.35);
    addBox(g, 1.5, 2.0, 0.2, MAT.glass, wx, 6.0, 5.35);
  }
  return g;
}

/** 10. Frontier Clapboard Church (TOUR_MUSEUM). */
function buildFrontierChurch() {
  const g = new THREE.Group();
  g.name = 'ww-frontier-church';
  addBox(g, 19.6, 0.25, 21.6, MAT.dust, 0, 0, 0);
  // Crisp white clapboard nave
  addBox(g, 10.8, 6.0, 15.2, MAT.white, 0, 0.25, -0.6);
  addGableRoof(g, 11.6, 3.8, 16.0, MAT.shingle, 0, 6.25, -0.6, Math.PI / 2);
  // Tall square bell tower & pointed wooden steeple at front
  addBox(g, 4.2, 10.8, 4.2, MAT.white, 0, 0.25, 6.4);
  // Open belfry posts + brass bell
  addBox(g, 4.5, 0.35, 4.5, MAT.timberDark, 0, 11.05, 6.4);
  for (const [bx, bz] of [[-1.5, 4.9], [1.5, 4.9], [-1.5, 7.9], [1.5, 7.9]]) {
    addBox(g, 0.32, 2.6, 0.32, MAT.white, bx, 11.4, bz);
  }
  addCone(g, 0.65, 0.9, MAT.brass, 0, 12.1, 6.4, 10);
  // Pointed spire & cross
  addCone(g, 2.6, 6.4, MAT.shingle, 0, 14.0, 6.4, 4).rotation.y = Math.PI / 4;
  addBox(g, 0.18, 1.9, 0.18, MAT.brass, 0, 20.1, 6.4);
  addBox(g, 1.1, 0.18, 0.18, MAT.brass, 0, 21.3, 6.4);
  // Front wooden steps & double doors
  addBox(g, 4.4, 0.5, 1.6, MAT.planks, 0, 0.25, 9.1);
  addBox(g, 2.2, 3.2, 0.22, MAT.timberDark, 0, 0.75, 8.55);
  // Side chapel windows
  for (const wz of [-4.8, -1.6, 1.6]) {
    addBox(g, 0.2, 2.4, 1.35, MAT.warmGlow, -5.45, 2.1, wz);
    addBox(g, 0.2, 2.4, 1.35, MAT.warmGlow, 5.45, 2.1, wz);
  }
  return g;
}

/** 11. Frontier Gold Mine & Stamp Mill (TOUR_LANDMARK). */
function buildGoldMine() {
  const g = new THREE.Group();
  g.name = 'ww-gold-mine';
  addBox(g, 24.4, 0.3, 22.4, MAT.dust, 0, 0, 0);
  // Rocky canyon hillside mound on back-left
  addBox(g, 11.6, 5.8, 9.4, MAT.rock, -5.4, 0.3, -4.6);
  addBox(g, 9.2, 3.6, 7.2, MAT.sandstone, -5.6, 6.1, -4.8);
  // Timber-framed mine tunnel portal
  addBox(g, 3.6, 3.8, 1.4, MAT.iron, -5.4, 0.3, 0.1);
  addBox(g, 0.55, 4.2, 1.8, MAT.timberDark, -7.2, 0.3, 0.4);
  addBox(g, 0.55, 4.2, 1.8, MAT.timberDark, -3.6, 0.3, 0.4);
  addBox(g, 4.4, 0.55, 1.9, MAT.timberDark, -5.4, 4.4, 0.4);
  // Dramatic tall A-frame wooden Gold Mine Headframe (center)
  for (const [lx, lz, rotZ, rotX] of [
    [-2.0, -2.0, -0.14, 0.14],
    [2.0, -2.0, 0.14, 0.14],
    [-2.0, 2.0, -0.14, -0.14],
    [2.0, 2.0, 0.14, -0.14],
  ]) {
    const leg = addBox(g, 0.48, 14.5, 0.48, MAT.timberDark, 2.4 + lx, 0.3, -1.5 + lz);
    leg.rotation.z = rotZ;
    leg.rotation.x = rotX;
  }
  // Headframe cross-braces & top pulley deck
  for (const by of [4.2, 8.4, 12.2]) {
    addBox(g, 4.2 - by * 0.14, 0.32, 4.2 - by * 0.14, MAT.timber, 2.4, by, -1.5);
  }
  // Winding sheave wheel on top
  const sheave = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.16, 8, 16), MAT.iron);
  sheave.position.set(2.4, 14.2, -1.5);
  g.add(sheave);
  // Elevated timber ore chute & stamp mill shed (right)
  addBox(g, 8.2, 6.2, 7.2, MAT.weathered, 7.2, 0.3, 3.6);
  addGableRoof(g, 8.8, 2.6, 7.8, MAT.shingle, 7.2, 6.5, 3.6);
  const chute = addBox(g, 6.4, 0.9, 1.8, MAT.timber, 4.8, 6.8, 1.2);
  chute.rotation.z = -0.35;
  chute.rotation.y = -0.45;
  // Narrow-gauge mine rails & gold-filled ore cart emerging from tunnel!
  addBox(g, 0.12, 0.12, 9.6, MAT.steel, -6.1, 0.32, 4.8);
  addBox(g, 0.12, 0.12, 9.6, MAT.steel, -4.7, 0.32, 4.8);
  addBox(g, 1.6, 1.15, 2.2, MAT.iron, -5.4, 0.72, 5.2);
  addBox(g, 1.35, 0.45, 1.9, MAT.brass, -5.4, 1.82, 5.2); // gleaming gold ore!
  // Ore pile & barrels
  addCone(g, 2.6, 2.2, MAT.sandstone, 1.2, 0.3, 7.4, 8);
  addBarrel(g, 5.8, 0.3, 8.0, 1.0);
  return g;
}

/** 12. Frontier Doctor's Office & Apothecary (HEALTH_HOSPITAL / HEALTH_CLINIC). */
function buildFrontierClinic() {
  const g = new THREE.Group();
  g.name = 'ww-frontier-clinic';
  addBox(g, 20.4, 0.25, 19.6, MAT.dust, 0, 0, 0);
  addBox(g, 14.8, 6.0, 10.6, MAT.cream, 0, 0.25, -1.6);
  addGableRoof(g, 15.4, 2.8, 11.2, MAT.shingle, 0, 6.25, -1.6);
  // White false-front signboard with bold Red Cross
  addBox(g, 15.2, 8.8, 0.8, MAT.white, 0, 0.25, 3.8);
  addBox(g, 15.6, 0.45, 1.05, MAT.timberDark, 0, 9.05, 3.85);
  // Red Cross emblem
  addBox(g, 2.2, 0.65, 0.2, MAT.crimson, 0, 6.75, 4.26);
  addBox(g, 0.65, 2.2, 0.2, MAT.crimson, 0, 6.0, 4.26);
  // Shaded boardwalk veranda
  addBoardwalk(g, 15.6, 3.2, 0, 0.25, 5.6);
  addPorchPosts(g, [-7.0, -2.4, 2.4, 7.0], 0.61, 6.95, 3.6, MAT.white);
  const roof = addBox(g, 15.8, 0.22, 3.6, MAT.shingle, 0, 4.15, 5.75);
  roof.rotation.x = 0.14;
  // Entrance & bright clinic windows
  addBox(g, 2.0, 2.9, 0.22, MAT.timberDark, 0, 0.61, 4.22);
  for (const wx of [-4.6, 4.6]) {
    addBox(g, 2.2, 1.9, 0.2, MAT.warmGlow, wx, 1.65, 4.22);
  }
  return g;
}

/** 13. Volunteer Frontier Firehouse (FIRE_STATION / FIRE_HQ). */
function buildFrontierFirehouse() {
  const g = new THREE.Group();
  g.name = 'ww-frontier-firehouse';
  addBox(g, 20.4, 0.25, 19.6, MAT.dust, 0, 0, 0);
  // Red-timber engine house
  addBox(g, 14.6, 6.4, 11.4, MAT.barnRed, -0.8, 0.25, -1.2);
  addGableRoof(g, 15.2, 2.8, 12.0, MAT.shingle, -0.8, 6.65, -1.2);
  // Tall hose-drying bell tower on right corner
  addBox(g, 4.2, 12.2, 4.2, MAT.barnRed, 5.2, 0.25, 1.8);
  addBox(g, 4.6, 0.4, 4.6, MAT.timberDark, 5.2, 12.45, 1.8);
  for (const [bx, bz] of [[3.6, 0.2], [6.8, 0.2], [3.6, 3.4], [6.8, 3.4]]) {
    addBox(g, 0.28, 2.2, 0.28, MAT.cream, bx, 12.85, bz);
  }
  addCone(g, 0.6, 0.85, MAT.brass, 5.2, 13.4, 1.8, 10);
  addCone(g, 3.2, 2.6, MAT.shingle, 5.2, 15.05, 1.8, 4).rotation.y = Math.PI / 4;
  // Wide double wagon bay doors (white trim)
  addBox(g, 6.4, 4.4, 0.3, MAT.cream, -2.4, 0.25, 4.55);
  addBox(g, 2.8, 4.0, 0.34, MAT.timberDark, -3.9, 0.25, 4.6);
  addBox(g, 2.8, 4.0, 0.34, MAT.timberDark, -0.9, 0.25, 4.6);
  // Upper windows & water barrels
  addBox(g, 1.8, 1.6, 0.2, MAT.warmGlow, -5.2, 4.6, 4.55);
  addBox(g, 1.8, 1.6, 0.2, MAT.warmGlow, 0.4, 4.6, 4.55);
  addBarrel(g, -7.2, 0.25, 5.4, 1.0);
  addBarrel(g, -6.3, 0.25, 5.6, 1.0);
  return g;
}

/** 14. Little Red Schoolhouse (EDU_ELEMENTARY / EDU_UNIVERSITY). */
function buildSchoolhouse() {
  const g = new THREE.Group();
  g.name = 'ww-schoolhouse';
  addBox(g, 19.6, 0.25, 19.6, MAT.dust, 0, 0, 0);
  // Red-brick & timber classroom hall
  addBox(g, 12.4, 5.6, 11.4, MAT.brick, 0, 0.25, -1.2);
  addGableRoof(g, 13.0, 3.4, 12.2, MAT.shingle, 0, 5.85, -1.2, Math.PI / 2);
  // White front porch & gabled entry vestibule
  addBox(g, 4.6, 4.4, 2.6, MAT.cream, 0, 0.25, 5.6);
  addGableRoof(g, 5.0, 1.9, 2.8, MAT.shingle, 0, 4.65, 5.6, Math.PI / 2);
  addBox(g, 1.9, 2.9, 0.22, MAT.timberDark, 0, 0.25, 6.95);
  // Iconic roof belfry & school bell
  addBox(g, 2.6, 2.2, 2.6, MAT.white, 0, 8.2, 3.4);
  addCone(g, 0.45, 0.65, MAT.brass, 0, 9.0, 3.4, 10);
  addCone(g, 2.1, 2.0, MAT.shingle, 0, 10.4, 3.4, 4).rotation.y = Math.PI / 4;
  // Crisp white-trimmed school windows
  for (const wz of [-4.2, -1.2, 1.8]) {
    addBox(g, 0.22, 2.1, 1.5, MAT.white, -6.22, 2.0, wz);
    addBox(g, 0.26, 1.75, 1.2, MAT.warmGlow, -6.24, 2.18, wz);
    addBox(g, 0.22, 2.1, 1.5, MAT.white, 6.22, 2.0, wz);
    addBox(g, 0.26, 1.75, 1.2, MAT.warmGlow, 6.24, 2.18, wz);
  }
  // Schoolyard split-rail fence
  addFenceSpan(g, -8.8, -8.4, 8.8, -8.4);
  addFenceSpan(g, -8.8, -8.4, -8.8, 7.6);
  addFenceSpan(g, 8.8, -8.4, 8.8, 7.6);
  return g;
}

/** 15. Elevated Wooden Railroad Water Tower (WATER_TOWER & WATER_PUMP_STATION). */
function buildWoodenWaterTower() {
  const g = new THREE.Group();
  g.name = 'ww-wooden-water-tower';
  addBox(g, 13.6, 0.3, 13.6, MAT.dust, 0, 0, 0);
  // 4 braced timber trestle legs + central frost-box riser pipe
  const legPos = [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]];
  for (const [lx, lz] of legPos) {
    addBox(g, 0.52, 7.8, 0.52, MAT.timberDark, lx, 0.3, lz);
    addBox(g, 0.9, 0.55, 0.9, MAT.rock, lx, 0.3, lz); // stone footing
  }
  // Horizontal & diagonal trestle bracing
  for (const by of [2.6, 5.2, 7.6]) {
    addBox(g, 5.8, 0.32, 0.28, MAT.timber, 0, by, -2.6);
    addBox(g, 5.8, 0.32, 0.28, MAT.timber, 0, by, 2.6);
    addBox(g, 0.28, 0.32, 5.8, MAT.timber, -2.6, by, 0);
    addBox(g, 0.28, 0.32, 5.8, MAT.timber, 2.6, by, 0);
  }
  // Central frost-box riser shaft
  addBox(g, 1.5, 7.8, 1.5, MAT.weathered, 0, 0.3, 0);
  // Platform deck under tank
  addBox(g, 7.6, 0.45, 7.6, MAT.planks, 0, 8.1, 0);
  // Iconic slatted cylindrical wooden water tank
  addCyl(g, 3.3, 3.4, 5.8, MAT.timberLight, 0, 8.55, 0, 18);
  // Iron tension hoops around tank
  for (const hy of [9.0, 10.1, 11.4, 12.8, 13.9]) {
    addCyl(g, 3.42, 3.42, 0.14, MAT.iron, 0, hy, 0, 18);
  }
  // Conical shingle roof & finial
  addCone(g, 4.1, 2.9, MAT.shingle, 0, 14.35, 0, 18);
  addCyl(g, 0.12, 0.16, 1.1, MAT.iron, 0, 17.2, 0, 8);
  // Hinged iron railroad water fill spout (angled out +Z)
  const spout = addCyl(g, 0.22, 0.28, 3.8, MAT.iron, 0, 7.8, 4.2, 10);
  spout.rotation.x = 0.85;
  // Wooden service ladder on -X side
  addBox(g, 0.12, 14.2, 0.12, MAT.timberDark, -3.55, 0.3, -0.4);
  addBox(g, 0.12, 14.2, 0.12, MAT.timberDark, -3.55, 0.3, 0.4);
  for (let ry = 1.0; ry <= 14.0; ry += 0.9) {
    addBox(g, 0.1, 0.1, 0.9, MAT.timber, -3.55, ry, 0);
  }
  return g;
}

/** 16. Western Windmill & Cattle Corral Park (PARK). */
function buildCorralWindmillPark() {
  const g = new THREE.Group();
  g.name = 'ww-corral-windmill-park';
  addBox(g, 19.6, 0.25, 19.6, MAT.dust, 0, 0, 0);
  // Tall wooden Aermotor-style Western Windmill tower (back-left)
  for (const [lx, lz, rz, rx] of [
    [-1.4, -1.4, -0.1, 0.1],
    [1.4, -1.4, 0.1, 0.1],
    [-1.4, 1.4, -0.1, -0.1],
    [1.4, 1.4, 0.1, -0.1],
  ]) {
    const leg = addBox(g, 0.32, 12.2, 0.32, MAT.timberDark, -4.4 + lx, 0.25, -4.2 + lz);
    leg.rotation.z = rz;
    leg.rotation.x = rx;
  }
  for (const by of [3.2, 6.4, 9.4]) {
    addBox(g, 3.0 - by * 0.14, 0.2, 3.0 - by * 0.14, MAT.timber, -4.4, by, -4.2);
  }
  // Multi-blade windmill fan & tail vane
  const hub = new THREE.Group();
  hub.position.set(-4.4, 12.6, -4.2);
  addCyl(hub, 0.26, 0.26, 1.2, MAT.iron, 0, -0.6, 0, 8).rotation.x = Math.PI / 2;
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI * 2) / 12;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.85, 0.08), MAT.steel);
    blade.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 1.15, 0.65);
    blade.rotation.z = angle - Math.PI / 2;
    blade.rotation.y = 0.3;
    hub.add(blade);
  }
  // Tail vane
  addBox(hub, 0.1, 1.25, 2.2, MAT.barnRed, 0, -0.6, -1.8);
  g.add(hub);
  // Wooden watering trough under windmill
  addBox(g, 3.8, 0.85, 1.5, MAT.timberDark, -4.4, 0.25, -0.4);
  addBox(g, 3.4, 0.22, 1.15, MAT.water, -4.4, 0.88, -0.4);
  // Cattle corral fence enclosure
  addFenceSpan(g, -8.4, 7.6, 8.4, 7.6);
  addFenceSpan(g, 8.4, -8.2, 8.4, 7.6);
  addFenceSpan(g, 0.4, -8.2, 8.4, -8.2);
  addFenceSpan(g, 0.4, -8.2, 0.4, 2.8);
  // Desert saguaro cacti & sagebrush clumps
  addSaguaro(g, 5.6, 0.25, -4.2, 4.4);
  addSaguaro(g, -7.2, 0.25, 4.8, 3.5);
  for (const [sx, sz, r] of [[4.2, 3.4, 1.1], [6.4, 1.6, 0.9], [-2.2, 4.6, 1.0], [2.4, -3.2, 0.85]]) {
    const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), MAT.sage);
    bush.position.set(sx, 0.25 + r * 0.6, sz);
    bush.scale.set(1.2, 0.75, 1.1);
    g.add(bush);
  }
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
// PERIOD VEHICLES (5 — nose +X, wheels on Y=0, units in metres)
// ---------------------------------------------------------------------------

/** 17. Conestoga Covered Wagon / Prairie Schooner (ambient, hasLights: false). */
function buildConestogaWagon() {
  const g = new THREE.Group();
  g.name = 'ww-conestoga-wagon';
  addSpokedWheel(g, 0.68, 0.14, -1.35, -0.96);
  addSpokedWheel(g, 0.68, 0.14, -1.35, 0.96);
  addSpokedWheel(g, 0.56, 0.14, 1.35, -0.96);
  addSpokedWheel(g, 0.56, 0.14, 1.35, 0.96);
  // Axles & tongue
  addBox(g, 0.14, 0.14, 1.95, MAT.timberDark, -1.35, 0.62, 0);
  addBox(g, 0.14, 0.14, 1.95, MAT.timberDark, 1.35, 0.5, 0);
  addBox(g, 1.4, 0.1, 0.12, MAT.timberDark, 2.55, 0.6, 0);
  // Blue-painted angled prairie schooner bed
  addBox(g, 3.8, 0.78, 1.62, MAT.wagonBlue, 0, 0.72, 0);
  addBox(g, 3.86, 0.14, 1.68, MAT.barnRed, 0, 1.46, 0);
  // Iconic arched white canvas bonnet (extruded cylinder arch along X)
  const arch = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 0.92, 3.9, 14, 1, false, 0, Math.PI),
    MAT.canvas,
  );
  arch.rotation.z = Math.PI / 2;
  arch.rotation.x = -Math.PI / 2;
  arch.position.set(0, 1.5, 0);
  g.add(arch);
  // Canvas wooden bows (subtle ribs)
  for (const rx of [-1.75, -0.6, 0.6, 1.75]) {
    const rib = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 0.08, 14, 1, false, 0, Math.PI),
      MAT.timberLight,
    );
    rib.rotation.z = Math.PI / 2;
    rib.rotation.x = -Math.PI / 2;
    rib.position.set(rx, 1.5, 0);
    g.add(rib);
  }
  // Driver bench at front (+X)
  addBox(g, 0.48, 0.16, 1.5, MAT.timber, 1.75, 1.42, 0);
  // Pair of draft oxen under a neck yoke, pulled by the wagon tongue
  addYokedPair(g, { kind: 'ox', x: 4.35, spread: 0.52, s: 1.0, tongueFrom: 2.0, tongueY: 0.6, wood: MAT.timberDark, yokeMat: MAT.timber, coats: [DRAFT.ox, DRAFT.oxRed] });
  return g;
}

/** 18. Concord Stagecoach (crimson & gold, roof rack, brass lanterns, hasLights: true). */
function buildConcordStagecoach() {
  const g = new THREE.Group();
  g.name = 'ww-concord-stagecoach';
  addSpokedWheel(g, 0.74, 0.14, -1.35, -0.95);
  addSpokedWheel(g, 0.74, 0.14, -1.35, 0.95);
  addSpokedWheel(g, 0.58, 0.14, 1.38, -0.95);
  addSpokedWheel(g, 0.58, 0.14, 1.38, 0.95);
  // Undercarriage & thoroughbrace frame
  addBox(g, 3.2, 0.16, 1.75, MAT.timberDark, 0, 0.66, 0);
  addBox(g, 1.3, 0.1, 0.12, MAT.timberDark, 2.45, 0.58, 0);
  // Crimson-painted coach cabin
  addBox(g, 2.35, 1.45, 1.62, MAT.crimson, -0.05, 0.85, 0);
  addBox(g, 2.42, 0.16, 1.68, MAT.brass, -0.05, 1.45, 0); // gold trim band
  addBox(g, 1.65, 0.55, 1.66, MAT.glass, -0.05, 1.65, 0); // side windows
  // Roof luggage rack & leather trunks
  addBox(g, 2.45, 0.12, 1.68, MAT.timberDark, -0.05, 2.3, 0);
  addBox(g, 1.1, 0.42, 1.1, MAT.timber, -0.45, 2.42, 0);
  addBox(g, 0.65, 0.36, 0.95, MAT.weathered, 0.5, 2.42, 0);
  // High driver box (+X) & rear leather boot (-X)
  addBox(g, 0.75, 0.65, 1.4, MAT.timberDark, 1.42, 1.5, 0);
  addBox(g, 0.72, 0.72, 1.38, MAT.timberDark, -1.55, 1.0, 0);
  // Twin glowing brass coach lanterns
  addBox(g, 0.22, 0.32, 0.22, MAT.warmGlow, 1.58, 1.98, -0.78);
  addBox(g, 0.22, 0.32, 0.22, MAT.warmGlow, 1.58, 1.98, 0.78);
  // Pair of coach horses with pole, doubletree, traces & harness
  addYokedPair(g, { kind: 'horse', x: 4.25, spread: 0.46, s: 1.0, tongueFrom: 1.95, tongueY: 0.58, wood: MAT.timberDark, yokeMat: MAT.timber, coats: [DRAFT.black, DRAFT.bay] });
  return g;
}

/** 19. Frontier Freight Buckboard Wagon (crates & barrels, hasLights: false). */
function buildBuckboardWagon() {
  const g = new THREE.Group();
  g.name = 'ww-buckboard-wagon';
  addSpokedWheel(g, 0.58, 0.12, -1.2, -0.88);
  addSpokedWheel(g, 0.58, 0.12, -1.2, 0.88);
  addSpokedWheel(g, 0.5, 0.12, 1.2, -0.88);
  addSpokedWheel(g, 0.5, 0.12, 1.2, 0.88);
  addBox(g, 3.4, 0.22, 1.56, MAT.planks, 0, 0.62, 0);
  addBox(g, 3.4, 0.42, 0.12, MAT.timber, 0, 0.84, -0.74);
  addBox(g, 3.4, 0.42, 0.12, MAT.timber, 0, 0.84, 0.74);
  addBox(g, 0.12, 0.42, 1.56, MAT.timber, -1.66, 0.84, 0);
  // Elevated driver seat
  addBox(g, 0.52, 0.45, 1.44, MAT.timberDark, 1.15, 0.84, 0);
  // Freight cargo: timber crates & barrels
  addBox(g, 0.95, 0.85, 0.95, MAT.timberLight, -0.95, 0.84, -0.2);
  addBarrel(g, -0.1, 0.84, 0.3, 0.78);
  addBarrel(g, -0.1, 0.84, -0.35, 0.78);
  // Single draft horse between twin shafts, with harness
  addShaftAnimal(g, { kind: 'horse', x: 3.15, s: 1.0, coat: DRAFT.chestnut, shaftFrom: 1.55, shaftY: 0.84, wood: MAT.timberDark });
  return g;
}

/** 20. Sheriff Patrol Buggy (serviceRole: police, hasLights: true). */
function buildSheriffBuggy() {
  const g = new THREE.Group();
  g.name = 'ww-sheriff-buggy';
  addSpokedWheel(g, 0.62, 0.11, -1.05, -0.82);
  addSpokedWheel(g, 0.62, 0.11, -1.05, 0.82);
  addSpokedWheel(g, 0.54, 0.11, 1.05, -0.82);
  addSpokedWheel(g, 0.54, 0.11, 1.05, 0.82);
  // Sleek black-and-tan patrol buggy body
  addBox(g, 2.8, 0.48, 1.38, MAT.iron, 0, 0.64, 0);
  addBox(g, 1.2, 0.55, 1.32, MAT.timberLight, -0.25, 1.12, 0);
  // Folded leather canopy hood
  addBox(g, 0.9, 0.88, 1.38, MAT.timberDark, -0.85, 1.25, 0);
  // Gold sheriff badge on sides & front brass lantern
  addCyl(g, 0.22, 0.22, 1.44, MAT.brass, 0.15, 0.9, 0, 6).rotation.x = Math.PI / 2;
  addBox(g, 0.2, 0.28, 0.2, MAT.warmGlow, 1.38, 1.18, -0.6);
  addBox(g, 0.2, 0.28, 0.2, MAT.warmGlow, 1.38, 1.18, 0.6);
  // Swift single patrol horse between slim shafts, with harness
  addShaftAnimal(g, { kind: 'horse', x: 2.9, s: 0.95, coat: DRAFT.black, shaftFrom: 1.3, shaftY: 0.82, spread: 0.38, wood: MAT.timberDark });
  return g;
}

/** 21. Frontier Fire Pumper / Water Tanker Wagon (serviceRole: fire, hasLights: false). */
function buildWaterTankerWagon() {
  const g = new THREE.Group();
  g.name = 'ww-water-tanker-wagon';
  addSpokedWheel(g, 0.64, 0.13, -1.25, -0.9);
  addSpokedWheel(g, 0.64, 0.13, -1.25, 0.9);
  addSpokedWheel(g, 0.52, 0.13, 1.25, -0.9);
  addSpokedWheel(g, 0.52, 0.13, 1.25, 0.9);
  // Crimson frame chassis
  addBox(g, 3.6, 0.28, 1.56, MAT.crimson, 0, 0.62, 0);
  // Horizontal wooden water barrel tank with iron hoops
  const tank = addCyl(g, 0.58, 0.58, 2.2, MAT.timberLight, -0.45, 0.92, 0, 14);
  tank.rotation.z = Math.PI / 2;
  tank.position.set(-0.45, 1.48, 0);
  for (const hx of [-1.25, -0.45, 0.35]) {
    const hoop = addCyl(g, 0.6, 0.6, 0.08, MAT.iron, hx, 0.92, 0, 14);
    hoop.rotation.z = Math.PI / 2;
    hoop.position.set(hx, 1.48, 0);
  }
  // Brass pressure dome & alarm bell at front
  addCyl(g, 0.26, 0.3, 0.85, MAT.brass, 0.95, 0.9, 0, 10);
  addCone(g, 0.2, 0.26, MAT.brass, 1.45, 1.52, 0, 8);
  addBox(g, 0.5, 0.52, 1.38, MAT.timberDark, 1.35, 0.9, 0);
  // Pair of fire horses with central tongue, doubletree, traces & harness
  addYokedPair(g, { kind: 'horse', x: 3.35, spread: 0.46, s: 1.0, tongueFrom: 1.8, tongueY: 0.66, wood: MAT.timberDark, yokeMat: MAT.timber, coats: [DRAFT.grey, DRAFT.grey] });
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y=0)
// ---------------------------------------------------------------------------

/** 22. Mississippi Sternwheel Paddle Steamer (roles: ferry, yacht, superyacht — bow +X). */
function buildPaddleSteamer() {
  const g = new THREE.Group();
  g.name = 'ww-paddle-steamer';
  // Flat-bottomed white & timber riverboat hull
  addBox(g, 13.8, 1.3, 4.6, MAT.white, 0.6, 0, 0);
  addBox(g, 14.0, 0.3, 4.7, MAT.barnRed, 0.6, -0.1, 0);
  // Tapered bow (+X)
  const bow = new THREE.Mesh(
    new THREE.ConeGeometry(2.3, 3.6, 4).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2),
    MAT.white,
  );
  bow.position.set(9.1, 0.65, 0);
  g.add(bow);
  // Lower saloon deck + railings
  addBox(g, 10.6, 2.2, 3.8, MAT.cream, 0.8, 1.3, 0);
  addBox(g, 12.6, 0.22, 4.6, MAT.white, 0.8, 3.5, 0);
  // Upper promenade deck + railings
  addBox(g, 8.6, 2.0, 3.3, MAT.white, 0.6, 3.72, 0);
  addBox(g, 10.4, 0.22, 4.1, MAT.white, 0.6, 5.72, 0);
  // Top Texas pilothouse with warm glowing windows
  addBox(g, 3.2, 1.8, 2.4, MAT.cream, 1.6, 5.94, 0);
  addBox(g, 3.4, 0.22, 2.6, MAT.barnRed, 1.6, 7.74, 0);
  addBox(g, 3.3, 0.72, 2.48, MAT.warmGlow, 1.6, 6.65, 0);
  // Side warm deck windows
  for (const wx of [-2.6, -0.8, 1.0, 2.8, 4.4]) {
    addBox(g, 1.0, 1.05, 3.88, MAT.warmGlow, wx, 1.9, 0);
    if (wx < 4.0) addBox(g, 0.9, 0.95, 3.38, MAT.warmGlow, wx, 4.25, 0);
  }
  // Iconic twin tall black smokestacks with decorative iron crowns
  for (const sz of [-1.05, 1.05]) {
    addCyl(g, 0.36, 0.42, 7.2, MAT.iron, 4.4, 3.6, sz, 10);
    addCyl(g, 0.52, 0.36, 0.48, MAT.brass, 4.4, 10.75, sz, 10);
  }
  // Iconic bright red stern paddlewheel (-X)!
  const wheel = new THREE.Group();
  wheel.position.set(-7.6, 1.45, 0);
  addCyl(wheel, 0.22, 0.22, 4.1, MAT.iron, 0, -2.05, 0, 8).rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI * 2) / 8;
    const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.58, 3.7), MAT.crimson);
    paddle.position.set(Math.cos(angle) * 1.35, Math.sin(angle) * 1.35, 0);
    paddle.rotation.z = angle;
    wheel.add(paddle);
  }
  // Side wheel support beams
  addBox(g, 2.4, 0.35, 0.28, MAT.timberDark, -6.9, 1.35, -2.1);
  addBox(g, 2.4, 0.35, 0.28, MAT.timberDark, -6.9, 1.35, 2.1);
  g.add(wheel);
  return g;
}

/** 23. Frontier River Flatboat Barge (roles: cargo, fishing, sailboat — bow +X). */
function buildRiverFlatboat() {
  const g = new THREE.Group();
  g.name = 'ww-river-flatboat';
  // Flat-bottomed timber barge hull
  addBox(g, 11.2, 1.05, 3.8, MAT.planks, 0, 0, 0);
  addBox(g, 11.4, 0.25, 3.9, MAT.timberDark, 0, 0.95, 0);
  // Sloped bow & stern aprons
  const bow = addBox(g, 1.6, 0.85, 3.7, MAT.timber, 6.0, 0.2, 0);
  bow.rotation.z = 0.28;
  // Wooden deckhouse shelter
  addBox(g, 4.2, 2.1, 2.8, MAT.weathered, -1.6, 1.05, 0);
  addGableRoof(g, 4.6, 0.9, 3.1, MAT.shingle, -1.6, 3.15, 0);
  // Cargo crates & barrels on forward deck
  addBox(g, 1.6, 1.25, 1.6, MAT.timberLight, 2.6, 1.05, -0.6);
  addBox(g, 1.3, 1.0, 1.3, MAT.timber, 2.4, 1.05, 0.9);
  addBarrel(g, 4.2, 1.05, 0.4, 0.95);
  addBarrel(g, 4.2, 1.05, -0.5, 0.95);
  // Long rear steering sweep oar (-X)
  const sweep = addCyl(g, 0.08, 0.1, 4.8, MAT.timberDark, -6.4, 1.7, 0, 8);
  sweep.rotation.z = 1.18;
  return g;
}

// ---------------------------------------------------------------------------
// STREET FURNITURE (1 — grounded at Y=0)
// ---------------------------------------------------------------------------

/** 24. Frontier Timber Post Gas/Oil Street Lantern. */
function buildFrontierLamp() {
  const g = new THREE.Group();
  g.name = 'ww-frontier-lamp';
  // Timber base collar & vertical post
  addBox(g, 0.44, 0.36, 0.44, MAT.timberDark, 0, 0, 0);
  addBox(g, 0.22, 3.55, 0.22, MAT.timber, 0, 0.36, 0);
  // Small hitching ring bar near base
  addBox(g, 0.65, 0.1, 0.1, MAT.timberDark, 0, 1.05, 0);
  // Cross-arm iron bracket
  addBox(g, 0.85, 0.08, 0.08, MAT.iron, 0.32, 3.58, 0);
  // Lantern housing with warm glowing amber glass & black iron cap
  addBox(g, 0.38, 0.08, 0.38, MAT.iron, 0.64, 3.04, 0);
  addBox(g, 0.3, 0.44, 0.3, MAT.warmGlow, 0.64, 3.12, 0);
  addCone(g, 0.3, 0.24, MAT.iron, 0.64, 3.56, 0, 4).rotation.y = Math.PI / 4;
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
  // Residential (4)
  await exportGlb(buildHomesteadCabin(), 'homestead-cabin.glb');
  await exportGlb(buildFalseFrontHouse(), 'false-front-house.glb');
  await exportGlb(buildRancherHouse(), 'rancher-house.glb');
  await exportGlb(buildFrontierBunkhouse(), 'frontier-bunkhouse.glb');
  // Civic, Landmark, Waterworks & Park (12)
  await exportGlb(buildFrontierBank(), 'frontier-bank.glb');
  await exportGlb(buildSheriffOffice(), 'sheriff-office.glb');
  await exportGlb(buildGrandSaloon(), 'grand-saloon.glb');
  await exportGlb(buildGeneralStore(), 'general-store.glb');
  await exportGlb(buildAssayCourthouse(), 'assay-courthouse.glb');
  await exportGlb(buildFrontierChurch(), 'frontier-church.glb');
  await exportGlb(buildGoldMine(), 'gold-mine.glb');
  await exportGlb(buildFrontierClinic(), 'frontier-clinic.glb');
  await exportGlb(buildFrontierFirehouse(), 'frontier-firehouse.glb');
  await exportGlb(buildSchoolhouse(), 'schoolhouse.glb');
  await exportGlb(buildWoodenWaterTower(), 'wooden-water-tower.glb');
  await exportGlb(buildCorralWindmillPark(), 'corral-windmill-park.glb');
  // Vehicles (5)
  await exportGlb(buildConestogaWagon(), 'conestoga-wagon.glb');
  await exportGlb(buildConcordStagecoach(), 'concord-stagecoach.glb');
  await exportGlb(buildBuckboardWagon(), 'buckboard-wagon.glb');
  await exportGlb(buildSheriffBuggy(), 'sheriff-buggy.glb');
  await exportGlb(buildWaterTankerWagon(), 'water-tanker-wagon.glb');
  // Maritime Vessels (2)
  await exportGlb(buildPaddleSteamer(), 'paddle-steamer.glb');
  await exportGlb(buildRiverFlatboat(), 'river-flatboat.glb');
  // Street Furniture (1)
  await exportGlb(buildFrontierLamp(), 'frontier-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
