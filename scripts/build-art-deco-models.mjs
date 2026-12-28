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

const OUT_DIR = path.resolve('dlc/art-deco-1920s/models');

const MAT = {
  limestone: new THREE.MeshStandardMaterial({ color: 0xe2d7c1, roughness: 0.84, metalness: 0.03 }),
  limestoneLight: new THREE.MeshStandardMaterial({ color: 0xf0e7d4, roughness: 0.8, metalness: 0.02 }),
  sandstone: new THREE.MeshStandardMaterial({ color: 0xcfb896, roughness: 0.86, metalness: 0.02 }),
  granite: new THREE.MeshStandardMaterial({ color: 0x9b958b, roughness: 0.88, metalness: 0.05 }),
  onyx: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.45, metalness: 0.25 }),
  charcoal: new THREE.MeshStandardMaterial({ color: 0x363a42, roughness: 0.72, metalness: 0.12 }),
  brick: new THREE.MeshStandardMaterial({ color: 0x9e4c3b, roughness: 0.88, metalness: 0.02 }),
  brickDark: new THREE.MeshStandardMaterial({ color: 0x76372c, roughness: 0.9, metalness: 0.02 }),
  terracotta: new THREE.MeshStandardMaterial({ color: 0xc4734d, roughness: 0.82, metalness: 0.04 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd9ad4a, roughness: 0.28, metalness: 0.84 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.2, metalness: 0.9 }),
  bronze: new THREE.MeshStandardMaterial({ color: 0x4b3f30, roughness: 0.46, metalness: 0.72 }),
  copperPatina: new THREE.MeshStandardMaterial({ color: 0x4a8f7c, roughness: 0.56, metalness: 0.35 }),
  emerald: new THREE.MeshStandardMaterial({ color: 0x215c4a, roughness: 0.52, metalness: 0.18 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0xa6242f, roughness: 0.54, metalness: 0.14 }),
  navy: new THREE.MeshStandardMaterial({ color: 0x203452, roughness: 0.55, metalness: 0.18 }),
  taxiYellow: new THREE.MeshStandardMaterial({ color: 0xf0be32, roughness: 0.48, metalness: 0.14 }),
  cream: new THREE.MeshStandardMaterial({ color: 0xf3ead6, roughness: 0.56, metalness: 0.08 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.75, metalness: 0.02 }),
  mahogany: new THREE.MeshStandardMaterial({ color: 0x6b2f1c, roughness: 0.34, metalness: 0.18 }),
  timber: new THREE.MeshStandardMaterial({ color: 0xa87c4f, roughness: 0.84, metalness: 0.02 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.92, metalness: 0.02 }),
  pavement: new THREE.MeshStandardMaterial({ color: 0xc8c0b0, roughness: 0.9, metalness: 0.01 }),
  grass: new THREE.MeshStandardMaterial({ color: 0x4a7a4e, roughness: 0.92, metalness: 0.0 }),
  hedge: new THREE.MeshStandardMaterial({ color: 0x2d5936, roughness: 0.88, metalness: 0.0 }),
  dirt: new THREE.MeshStandardMaterial({ color: 0xb59164, roughness: 0.94, metalness: 0.0 }),
  water: new THREE.MeshStandardMaterial({ color: 0x3b8696, roughness: 0.18, metalness: 0.22 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x283e52, roughness: 0.2, metalness: 0.38 }),
  warmGlow: new THREE.MeshStandardMaterial({
    color: 0xffe299,
    emissive: new THREE.Color(0xffb440),
    emissiveIntensity: 0.95,
    roughness: 0.3,
    metalness: 0.05,
  }),
  marqueeGlow: new THREE.MeshStandardMaterial({
    color: 0xfff0b8,
    emissive: new THREE.Color(0xffc94d),
    emissiveIntensity: 1.35,
    roughness: 0.22,
    metalness: 0.08,
  }),
  globeGlow: new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: new THREE.Color(0xffe09e),
    emissiveIntensity: 1.15,
    roughness: 0.25,
    metalness: 0.02,
  }),
  emeraldGlow: new THREE.MeshStandardMaterial({
    color: 0x7ef2c8,
    emissive: new THREE.Color(0x28c98e),
    emissiveIntensity: 1.15,
    roughness: 0.25,
    metalness: 0.05,
  }),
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

function addSphere(g, r, mat, x = 0, y = 0, z = 0, wSeg = 12, hSeg = 10) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, wSeg, hSeg), mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

function addDecoWindows(g, xCenter, yStart, zFace, cols, rows, colStep, rowStep, winW, winH, mat = MAT.warmGlow, axis = 'z') {
  for (let r = 0; r < rows; r++) {
    const wy = yStart + r * rowStep;
    for (let c = 0; c < cols; c++) {
      const offset = (c - (cols - 1) / 2) * colStep;
      if (axis === 'z') {
        addBox(g, winW, winH, 0.14, mat, xCenter + offset, wy, zFace);
      } else {
        addBox(g, 0.14, winH, winW, mat, zFace, wy, xCenter + offset);
      }
    }
  }
}

function addCarWheel(g, radius, width, x, z, rimMat = MAT.brass) {
  const wheel = new THREE.Group();
  wheel.position.set(x, radius, z);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 14), MAT.rubber);
  tire.rotation.x = Math.PI / 2;
  wheel.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.03, 12), rimMat);
  rim.rotation.x = Math.PI / 2;
  wheel.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width + 0.07, 8), MAT.chrome);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  g.add(wheel);
}

function addDecoLampPost(g, x, y, z, scale = 1.0) {
  addCyl(g, 0.24 * scale, 0.34 * scale, 0.45 * scale, MAT.bronze, x, y, z, 8);
  addCyl(g, 0.07 * scale, 0.11 * scale, 3.0 * scale, MAT.bronze, x, y + 0.45 * scale, z, 8);
  addCyl(g, 0.16 * scale, 0.14 * scale, 0.12 * scale, MAT.brass, x, y + 3.35 * scale, z, 8);
  addSphere(g, 0.3 * scale, MAT.globeGlow, x, y + 3.72 * scale, z, 12, 10);
}

// ---------------------------------------------------------------------------
// RESIDENTIAL MODELS (4)
// ---------------------------------------------------------------------------

/** 1. 1920s Urban Brownstone Row (Residential 3x3). */
function buildDecoBrownstone() {
  const g = new THREE.Group();
  g.name = 'deco-brownstone';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  addBox(g, 18.2, 0.26, 4.0, MAT.grass, 0, 0.02, -6.8);

  const rowMats = [MAT.sandstone, MAT.brick, MAT.sandstone];
  for (let i = 0; i < 3; i++) {
    const rx = (i - 1) * 5.6;
    // Main brownstone body
    addBox(g, 5.4, 9.6, 10.6, rowMats[i], rx, 0.25, -0.8);
    // Raised rusticated stone basement
    addBox(g, 5.5, 1.8, 10.8, MAT.granite, rx, 0.25, -0.8);
    // Geometric limestone cornice & parapet
    addBox(g, 5.65, 0.75, 11.1, MAT.limestone, rx, 9.85, -0.8);
    addBox(g, 3.4, 0.55, 0.5, MAT.brass, rx, 10.6, 4.55);
    // Projecting front bay window
    addBox(g, 2.4, 7.2, 0.9, MAT.limestone, rx - 1.1, 2.2, 4.75);
    addDecoWindows(g, rx - 1.1, 2.8, 5.25, 1, 3, 1.2, 2.2, 1.5, 1.45, MAT.warmGlow, 'z');
    addDecoWindows(g, rx + 1.4, 5.0, 4.55, 1, 2, 1.2, 2.2, 1.25, 1.45, MAT.warmGlow, 'z');
    // Entry doorway & stone stoop with iron railings
    addBox(g, 1.35, 2.4, 0.25, MAT.onyx, rx + 1.4, 1.8, 4.55);
    addBox(g, 1.65, 0.3, 0.45, MAT.brass, rx + 1.4, 4.2, 4.65);
    for (let s = 0; s < 4; s++) {
      addBox(g, 1.8, 0.42, 0.55, MAT.limestone, rx + 1.4, 0.25 + s * 0.38, 6.2 - s * 0.45);
    }
    addBox(g, 0.12, 1.2, 2.1, MAT.onyx, rx + 0.55, 0.85, 5.6);
    addBox(g, 0.12, 1.2, 2.1, MAT.onyx, rx + 2.25, 0.85, 5.6);
  }
  return g;
}

/** 2. Art Deco Courtyard Apartment Block (Residential 3x3). */
function buildDecoApartmentBlock() {
  const g = new THREE.Group();
  g.name = 'deco-apartment-block';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  // Landscaped entry courtyard
  addBox(g, 6.6, 0.28, 7.0, MAT.grass, 0, 0.02, 4.8);
  addBox(g, 2.4, 0.3, 7.2, MAT.limestoneLight, 0, 0.03, 4.8);
  // U-shaped 6-story cream-brick apartment wings
  addBox(g, 16.4, 16.5, 6.8, MAT.limestone, 0, 0.25, -4.4);
  addBox(g, 5.0, 16.5, 10.4, MAT.limestone, -5.7, 0.25, 2.6);
  addBox(g, 5.0, 16.5, 10.4, MAT.limestone, 5.7, 0.25, 2.6);
  // Onyx base course
  addBox(g, 16.7, 2.2, 7.1, MAT.onyx, 0, 0.25, -4.4);
  addBox(g, 5.3, 2.2, 10.7, MAT.onyx, -5.7, 0.25, 2.6);
  addBox(g, 5.3, 2.2, 10.7, MAT.onyx, 5.7, 0.25, 2.6);
  // Stepped Art Deco parapets & brass vertical mullions
  addBox(g, 10.0, 1.8, 7.0, MAT.limestoneLight, 0, 16.75, -4.4);
  addBox(g, 5.2, 1.2, 1.0, MAT.brass, 0, 18.55, -1.2);
  for (const sx of [-5.7, 5.7]) {
    addBox(g, 5.2, 1.1, 10.6, MAT.sandstone, sx, 16.75, 2.6);
    addBox(g, 0.28, 15.0, 0.28, MAT.brass, sx - 1.5, 2.2, 7.85);
    addBox(g, 0.28, 15.0, 0.28, MAT.brass, sx + 1.5, 2.2, 7.85);
    addDecoWindows(g, sx, 3.2, 7.86, 2, 5, 1.8, 2.55, 1.0, 1.65, MAT.warmGlow, 'z');
  }
  // Courtyard recessed entrance & brass canopy
  addBox(g, 3.6, 3.2, 0.6, MAT.brass, 0, 0.25, -0.8);
  addBox(g, 2.4, 2.6, 0.4, MAT.warmGlow, 0, 0.25, -0.65);
  addDecoWindows(g, 0, 4.2, -0.96, 3, 5, 2.1, 2.45, 1.05, 1.6, MAT.warmGlow, 'z');
  addDecoLampPost(g, -2.0, 0.25, 7.8, 0.85);
  addDecoLampPost(g, 2.0, 0.25, 7.8, 0.85);
  return g;
}

/** 3. Stepped Art Deco Residential Tower (Residential 3x3). */
function buildSteppedDecoTower() {
  const g = new THREE.Group();
  g.name = 'stepped-deco-tower';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  // Onyx & brass podium base
  addBox(g, 15.4, 4.0, 15.4, MAT.onyx, 0, 0.25, 0);
  addBox(g, 15.8, 0.45, 15.8, MAT.brass, 0, 4.25, 0);
  addBox(g, 4.4, 3.4, 0.6, MAT.brass, 0, 0.25, 7.8);
  addBox(g, 3.2, 2.8, 0.4, MAT.warmGlow, 0, 0.25, 7.95);
  // Ziggurat setback tiers
  addBox(g, 13.8, 11.5, 13.8, MAT.limestone, 0, 4.7, 0);
  addBox(g, 10.6, 9.0, 10.6, MAT.sandstone, 0, 16.2, 0);
  addBox(g, 7.4, 6.2, 7.4, MAT.limestoneLight, 0, 25.2, 0);
  // Brass chevron crown & finial
  addBox(g, 7.8, 0.65, 7.8, MAT.brass, 0, 31.4, 0);
  addBox(g, 4.6, 2.6, 4.6, MAT.brass, 0, 32.05, 0);
  addCone(g, 2.2, 3.4, MAT.brass, 0, 34.65, 0, 4).rotation.y = Math.PI / 4;
  // Vertical Art Deco pilasters & warm tall windows on all 4 sides
  for (const s of [-1, 1]) {
    addDecoWindows(g, 0, 5.6, s * 6.96, 4, 4, 2.6, 2.5, 1.1, 1.85, MAT.warmGlow, 'z');
    addDecoWindows(g, 0, 5.6, s * 6.96, 4, 4, 2.6, 2.5, 1.1, 1.85, MAT.warmGlow, 'x');
    addDecoWindows(g, 0, 17.0, s * 5.36, 3, 3, 2.5, 2.6, 1.0, 1.85, MAT.warmGlow, 'z');
    addDecoWindows(g, 0, 17.0, s * 5.36, 3, 3, 2.5, 2.6, 1.0, 1.85, MAT.warmGlow, 'x');
    addDecoWindows(g, 0, 26.0, s * 3.76, 2, 2, 2.4, 2.6, 0.95, 1.8, MAT.warmGlow, 'z');
    for (const px of [-4.2, 0, 4.2]) {
      addBox(g, 0.45, 11.5, 0.45, MAT.brass, px, 4.7, s * 6.98);
    }
  }
  return g;
}

/** 4. Gatsby Estate Mansion (Residential 4x4). */
function buildGatsbyMansion() {
  const g = new THREE.Group();
  g.name = 'gatsby-mansion';
  addBox(g, 25.0, 0.25, 25.0, MAT.grass, 0, 0, 0);
  // Circular limestone driveway & reflecting pool
  addBox(g, 19.0, 0.28, 3.4, MAT.pavement, 0, 0.02, 8.8);
  addBox(g, 8.4, 0.45, 4.2, MAT.limestone, 0, 0.25, 4.6);
  addBox(g, 7.4, 0.35, 3.2, MAT.water, 0, 0.4, 4.6);
  // Terraced stone plinth
  addBox(g, 19.6, 0.9, 11.4, MAT.limestone, 0, 0.25, -4.4);
  // Central Art Deco stucco & limestone estate hall + twin wings
  addBox(g, 10.6, 7.8, 9.0, MAT.limestoneLight, 0, 1.15, -4.4);
  addBox(g, 5.2, 5.8, 8.2, MAT.limestone, -7.2, 1.15, -4.4);
  addBox(g, 5.2, 5.8, 8.2, MAT.limestone, 7.2, 1.15, -4.4);
  // Brass parapet trim & copper roof lantern
  addBox(g, 11.0, 0.55, 9.4, MAT.brass, 0, 8.95, -4.4);
  addBox(g, 5.4, 1.4, 4.6, MAT.copperPatina, 0, 9.5, -4.4);
  // Grand portico with 4 fluted columns
  addBox(g, 6.8, 0.5, 2.8, MAT.limestoneLight, 0, 7.2, 1.1);
  for (const cx of [-2.6, -0.9, 0.9, 2.6]) {
    addCyl(g, 0.3, 0.34, 6.05, MAT.cream, cx, 1.15, 2.0, 10);
  }
  addBox(g, 2.2, 3.2, 0.3, MAT.brass, 0, 1.15, 0.2);
  addBox(g, 1.6, 2.7, 0.32, MAT.warmGlow, 0, 1.15, 0.25);
  // Windows & manicured hedges
  addDecoWindows(g, -7.2, 2.2, -0.24, 2, 2, 2.0, 2.2, 1.1, 1.45, MAT.warmGlow, 'z');
  addDecoWindows(g, 7.2, 2.2, -0.24, 2, 2, 2.0, 2.2, 1.1, 1.45, MAT.warmGlow, 'z');
  addBox(g, 4.6, 1.1, 1.1, MAT.hedge, -7.6, 0.25, 4.6);
  addBox(g, 4.6, 1.1, 1.1, MAT.hedge, 7.6, 0.25, 4.6);
  addDecoLampPost(g, -5.0, 0.25, 6.8, 0.85);
  addDecoLampPost(g, 5.0, 0.25, 6.8, 0.85);
  return g;
}

// ---------------------------------------------------------------------------
// CIVIC, LANDMARK, WATERWORKS & PARK MODELS (12)
// ---------------------------------------------------------------------------

/** 5. Art Deco Municipal Building (gov_city_hall). */
function buildDecoCityHall() {
  const g = new THREE.Group();
  g.name = 'deco-city-hall';
  addBox(g, 24.0, 0.3, 24.0, MAT.pavement, 0, 0, 0);
  // Monumental stone steps & podium
  addBox(g, 20.4, 1.2, 18.0, MAT.granite, 0, 0.3, -0.5);
  addBox(g, 10.0, 0.7, 3.2, MAT.limestone, 0, 0.3, 9.5);
  // Flanking civic wings
  addBox(g, 19.6, 10.5, 13.6, MAT.limestone, 0, 1.5, -0.8);
  // Central stepped tower & gilded lantern
  addBox(g, 11.4, 18.5, 11.4, MAT.limestoneLight, 0, 1.5, -0.8);
  addBox(g, 8.2, 5.0, 8.2, MAT.sandstone, 0, 20.0, -0.8);
  addBox(g, 8.6, 0.65, 8.6, MAT.brass, 0, 25.0, -0.8);
  addCyl(g, 2.2, 2.6, 3.4, MAT.brass, 0, 25.65, -0.8, 8);
  addCyl(g, 1.7, 1.7, 2.2, MAT.warmGlow, 0, 26.2, -0.8, 8);
  addCone(g, 2.4, 3.2, MAT.copperPatina, 0, 29.05, -0.8, 8);
  // Grand brass-trimmed front archway & fluted pilasters
  addBox(g, 5.2, 6.4, 0.8, MAT.brass, 0, 1.5, 5.1);
  addBox(g, 3.8, 5.4, 0.9, MAT.onyx, 0, 1.5, 5.15);
  addBox(g, 2.8, 4.2, 0.95, MAT.warmGlow, 0, 1.5, 5.2);
  for (const px of [-4.4, -3.1, 3.1, 4.4]) {
    addBox(g, 0.65, 16.5, 0.7, MAT.limestone, px, 1.5, 5.1);
  }
  addDecoWindows(g, 0, 9.5, 5.0, 3, 4, 2.6, 2.5, 1.15, 1.8, MAT.warmGlow, 'z');
  addDecoWindows(g, -7.6, 3.5, 6.08, 2, 3, 2.0, 2.6, 1.0, 1.8, MAT.warmGlow, 'z');
  addDecoWindows(g, 7.6, 3.5, 6.08, 2, 3, 2.0, 2.6, 1.0, 1.8, MAT.warmGlow, 'z');
  addDecoLampPost(g, -5.8, 0.3, 10.2, 1.0);
  addDecoLampPost(g, 5.8, 0.3, 10.2, 1.0);
  return g;
}

/** 6. Iconic Art Deco Crowned Skyscraper Spire (tour_landmark). */
function buildChryslerSpire() {
  const g = new THREE.Group();
  g.name = 'chrysler-spire';
  addBox(g, 22.0, 0.3, 22.0, MAT.pavement, 0, 0, 0);
  // Onyx & brass grand lobby podium
  addBox(g, 17.6, 5.5, 17.6, MAT.onyx, 0, 0.3, 0);
  addBox(g, 18.0, 0.55, 18.0, MAT.brass, 0, 5.8, 0);
  // Stepped limestone shaft
  addBox(g, 15.0, 12.0, 15.0, MAT.limestone, 0, 6.35, 0);
  addBox(g, 12.0, 12.0, 12.0, MAT.limestoneLight, 0, 18.35, 0);
  addBox(g, 9.2, 8.5, 9.2, MAT.limestoneLight, 0, 30.35, 0);
  // Gleaming Art Deco sunburst terraced crown (4 concentric silver/brass arches)
  const crownTiers = [
    { w: 8.6, h: 2.6, y: 38.85, mat: MAT.chrome },
    { w: 6.8, h: 2.5, y: 41.45, mat: MAT.brass },
    { w: 5.0, h: 2.4, y: 43.95, mat: MAT.chrome },
    { w: 3.2, h: 2.2, y: 46.35, mat: MAT.brass },
  ];
  for (const t of crownTiers) {
    addBox(g, t.w, t.h, t.w, t.mat, 0, t.y, 0);
    // Glowing sunburst chevron accent on all 4 faces
    for (const s of [-1, 1]) {
      addBox(g, t.w * 0.55, 0.55, 0.2, MAT.marqueeGlow, 0, t.y + t.h * 0.45, s * (t.w / 2 + 0.08));
      addBox(g, 0.2, 0.55, t.w * 0.55, MAT.marqueeGlow, s * (t.w / 2 + 0.08), t.y + t.h * 0.45, 0);
    }
  }
  // Soaring chrome needle spire
  addCone(g, 1.35, 9.5, MAT.chrome, 0, 48.55, 0, 8);
  addCyl(g, 0.12, 0.35, 4.5, MAT.brass, 0, 56.2, 0, 8);
  // Windows & vertical brass fins
  for (const s of [-1, 1]) {
    addDecoWindows(g, 0, 7.6, s * 7.56, 4, 4, 2.8, 2.6, 1.15, 1.85, MAT.warmGlow, 'z');
    addDecoWindows(g, 0, 7.6, s * 7.56, 4, 4, 2.8, 2.6, 1.15, 1.85, MAT.warmGlow, 'x');
    addDecoWindows(g, 0, 19.6, s * 6.06, 3, 4, 2.8, 2.7, 1.1, 1.85, MAT.warmGlow, 'z');
    addDecoWindows(g, 0, 19.6, s * 6.06, 3, 4, 2.8, 2.7, 1.1, 1.85, MAT.warmGlow, 'x');
    addDecoWindows(g, 0, 31.4, s * 4.66, 3, 3, 2.2, 2.4, 0.9, 1.65, MAT.warmGlow, 'z');
    addDecoWindows(g, 0, 31.4, s * 4.66, 3, 3, 2.2, 2.4, 0.9, 1.65, MAT.warmGlow, 'x');
    // Corner eagle gargoyle / chrome fins
    addBox(g, 0.85, 0.85, 2.4, MAT.chrome, s * 5.8, 29.8, s * 5.8);
  }
  return g;
}

/** 7. Jazz Palace & Cinema (art_theater). */
function buildJazzPalace() {
  const g = new THREE.Group();
  g.name = 'jazz-palace';
  addBox(g, 22.0, 0.3, 22.0, MAT.pavement, 0, 0, 0);
  // Main theater auditorium in onyx, burgundy & limestone
  addBox(g, 17.6, 11.8, 16.0, MAT.onyx, 0, 0.3, -1.6);
  addBox(g, 18.0, 1.2, 16.4, MAT.brass, 0, 12.1, -1.6);
  // Stepped front Art Deco facade with brass chevron fins
  addBox(g, 15.0, 13.8, 2.4, MAT.crimson, 0, 0.3, 5.8);
  for (const fx of [-6.4, -4.4, 4.4, 6.4]) {
    addBox(g, 0.65, 13.5, 0.85, MAT.brass, fx, 0.3, 7.15);
  }
  // Towering glowing golden vertical marquee fin
  addBox(g, 2.4, 17.5, 3.2, MAT.brass, 0, 5.0, 7.4);
  addBox(g, 2.55, 15.8, 2.2, MAT.marqueeGlow, 0, 5.8, 7.4);
  addCone(g, 1.4, 2.6, MAT.brass, 0, 22.5, 7.4, 4).rotation.y = Math.PI / 4;
  // Projecting crimson & glowing golden marquee canopy
  addBox(g, 12.8, 2.2, 4.0, MAT.crimson, 0, 3.6, 8.2);
  addBox(g, 13.1, 1.35, 4.2, MAT.marqueeGlow, 0, 4.0, 8.2);
  addBox(g, 13.3, 0.35, 4.4, MAT.brass, 0, 5.55, 8.2);
  // Brass ticket booth & warm lobby doors
  addBox(g, 1.8, 2.6, 1.8, MAT.brass, 0, 0.3, 8.0);
  addBox(g, 1.4, 1.2, 1.9, MAT.warmGlow, 0, 1.4, 8.0);
  addBox(g, 3.0, 3.0, 0.4, MAT.warmGlow, -3.6, 0.3, 7.05);
  addBox(g, 3.0, 3.0, 0.4, MAT.warmGlow, 3.6, 0.3, 7.05);
  return g;
}

/** 8. Fine Arts Museum (tour_museum). */
function buildDecoMuseum() {
  const g = new THREE.Group();
  g.name = 'deco-museum';
  addBox(g, 24.0, 0.3, 22.0, MAT.pavement, 0, 0, 0);
  // Grand colonnade steps
  for (let s = 0; s < 4; s++) {
    addBox(g, 16.0 - s * 0.6, 0.45, 3.6 - s * 0.5, MAT.limestoneLight, 0, 0.3 + s * 0.42, 7.6 - s * 0.45);
  }
  // Main Beaux-Arts / Art Deco limestone hall
  addBox(g, 20.6, 9.6, 13.0, MAT.limestone, 0, 1.8, -1.2);
  // Turquoise verdigris copper pitched/stepped roof
  addBox(g, 19.6, 2.4, 11.4, MAT.copperPatina, 0, 11.4, -1.2);
  addBox(g, 12.0, 1.8, 6.8, MAT.copperPatina, 0, 13.8, -1.2);
  addBox(g, 12.4, 0.35, 7.2, MAT.brass, 0, 15.6, -1.2);
  // Colonnade portico with 6 columns & bronze doors
  addBox(g, 14.8, 1.1, 3.2, MAT.limestoneLight, 0, 9.8, 6.4);
  for (let i = 0; i < 6; i++) {
    addCyl(g, 0.42, 0.48, 8.0, MAT.limestoneLight, -6.0 + i * 2.4, 1.8, 7.2, 10);
  }
  addBox(g, 4.4, 4.6, 0.4, MAT.bronze, 0, 1.8, 5.4);
  addBox(g, 3.6, 3.8, 0.45, MAT.brass, 0, 2.1, 5.42);
  addDecoLampPost(g, -8.5, 0.3, 8.6, 1.0);
  addDecoLampPost(g, 8.5, 0.3, 8.6, 1.0);
  return g;
}

/** 9. 1920s Municipal Ballpark (tour_stadium). */
function buildVintageBallpark() {
  const g = new THREE.Group();
  g.name = 'vintage-ballpark';
  addBox(g, 28.0, 0.3, 28.0, MAT.pavement, 0, 0, 0);
  // Emerald outfield turf & sandy baseball diamond
  addBox(g, 23.0, 0.34, 23.0, MAT.grass, 0, 0.05, 0);
  const infield = addBox(g, 10.5, 0.38, 10.5, MAT.dirt, 1.5, 0.06, 1.5);
  infield.rotation.y = Math.PI / 4;
  const innerGrass = addBox(g, 7.2, 0.4, 7.2, MAT.grass, 1.5, 0.07, 1.5);
  innerGrass.rotation.y = Math.PI / 4;
  // Double-deck red-brick & green-steel grandstands wrapping two sides
  addBox(g, 25.0, 6.2, 4.8, MAT.brick, 0, 0.3, -10.8);
  addBox(g, 4.8, 6.2, 25.0, MAT.brick, -10.8, 0.3, 0);
  // Upper deck green steel roof canopy
  addBox(g, 25.4, 0.7, 5.6, MAT.emerald, 0, 6.5, -10.4);
  addBox(g, 5.6, 0.7, 25.4, MAT.emerald, -10.4, 0, 0);
  g.children[g.children.length - 1].position.y = 6.85;
  // Tiered bleacher seating steps
  for (let i = 0; i < 3; i++) {
    addBox(g, 20.0, 0.8, 1.1, MAT.limestone, 1.2, 0.4 + i * 0.9, -8.2 + i * 0.8);
    addBox(g, 1.1, 0.8, 20.0, MAT.limestone, -8.2 + i * 0.8, 0.4 + i * 0.9, 1.2);
  }
  // Outfield wall & classic 1920s green manual scoreboard
  addBox(g, 23.0, 2.6, 0.7, MAT.emerald, 0, 0.3, 11.4);
  addBox(g, 0.7, 2.6, 23.0, MAT.emerald, 11.4, 0.3, 0);
  addBox(g, 9.5, 5.2, 1.1, MAT.emerald, 4.5, 2.9, 11.5);
  addBox(g, 8.6, 3.8, 1.2, MAT.onyx, 4.5, 3.6, 11.5);
  addBox(g, 7.6, 0.5, 1.26, MAT.brass, 4.5, 6.8, 11.5);
  // Tall brass foul poles
  addCyl(g, 0.14, 0.18, 10.5, MAT.brass, -8.5, 0.3, 11.2, 8);
  addCyl(g, 0.14, 0.18, 10.5, MAT.brass, 11.2, 0.3, -8.5, 8);
  return g;
}

/** 10. Art Deco Hall of Justice (gov_courthouse). */
function buildMunicipalCourthouse() {
  const g = new THREE.Group();
  g.name = 'municipal-courthouse';
  addBox(g, 22.0, 0.3, 22.0, MAT.pavement, 0, 0, 0);
  addBox(g, 18.6, 1.6, 16.4, MAT.granite, 0, 0.3, -0.8);
  addBox(g, 17.6, 10.2, 14.2, MAT.limestone, 0, 1.9, -1.0);
  // Heroic stepped Art Deco attic crown
  addBox(g, 13.4, 3.2, 10.6, MAT.granite, 0, 12.1, -1.0);
  addBox(g, 9.6, 1.6, 7.8, MAT.brass, 0, 15.3, -1.0);
  // Monumental stepped entrance & bronze relief frieze
  for (let s = 0; s < 4; s++) {
    addBox(g, 10.6 - s * 0.4, 0.4, 3.0 - s * 0.5, MAT.granite, 0, 0.3 + s * 0.38, 7.8 - s * 0.45);
  }
  for (const cx of [-3.6, -1.8, 1.8, 3.6]) {
    addBox(g, 0.9, 8.8, 0.9, MAT.limestoneLight, cx, 1.9, 6.4);
  }
  addBox(g, 9.6, 1.35, 0.5, MAT.bronze, 0, 10.6, 6.45);
  addBox(g, 3.0, 4.4, 0.4, MAT.bronze, 0, 1.9, 6.15);
  addDecoWindows(g, -6.2, 3.8, 6.18, 1, 3, 1.8, 2.4, 1.3, 1.7, MAT.warmGlow, 'z');
  addDecoWindows(g, 6.2, 3.8, 6.18, 1, 3, 1.8, 2.4, 1.3, 1.7, MAT.warmGlow, 'z');
  return g;
}

/** 11. 1920s Police Precinct House (police_station / police_hq). */
function buildDecoPrecinct() {
  const g = new THREE.Group();
  g.name = 'deco-precinct';
  addBox(g, 20.0, 0.3, 20.0, MAT.pavement, 0, 0, 0);
  // Onyx base & limestone Art Deco precinct house
  addBox(g, 15.6, 2.6, 13.0, MAT.onyx, 0, 0.3, -1.0);
  addBox(g, 15.0, 7.8, 12.4, MAT.limestone, 0, 2.9, -1.0);
  addBox(g, 15.6, 0.9, 13.0, MAT.onyx, 0, 10.7, -1.0);
  addBox(g, 6.2, 2.0, 1.2, MAT.brass, 0, 11.6, 5.2);
  // Recessed entrance with iconic blue-green police globe lamps
  addBox(g, 3.8, 3.6, 0.6, MAT.brass, 0, 0.3, 5.5);
  addBox(g, 2.6, 2.9, 0.7, MAT.warmGlow, 0, 0.3, 5.55);
  for (const sx of [-2.8, 2.8]) {
    addCyl(g, 0.25, 0.34, 2.4, MAT.onyx, sx, 0.3, 6.8, 8);
    addSphere(g, 0.42, MAT.emeraldGlow, sx, 3.05, 6.8, 12, 10);
  }
  addDecoWindows(g, 0, 4.2, 5.28, 4, 2, 3.0, 2.8, 1.35, 1.8, MAT.warmGlow, 'z');
  return g;
}

/** 12. 1920s Brick Firehouse (fire_station / fire_hq). */
function buildBrickFirehouse() {
  const g = new THREE.Group();
  g.name = 'brick-firehouse';
  addBox(g, 20.0, 0.3, 20.0, MAT.pavement, 0, 0, 0);
  // Main 2-story red-brick engine house
  addBox(g, 14.8, 8.8, 13.4, MAT.brick, -0.8, 0.3, -0.6);
  addBox(g, 15.2, 0.7, 13.8, MAT.limestone, -0.8, 9.1, -0.6);
  addBox(g, 15.2, 0.55, 13.8, MAT.limestone, -0.8, 4.8, -0.6);
  // Twin arched crimson engine bay doors
  for (const bx of [-4.0, 2.4]) {
    addBox(g, 4.4, 4.1, 0.45, MAT.limestone, bx, 0.3, 6.18);
    addBox(g, 3.6, 3.6, 0.5, MAT.crimson, bx, 0.3, 6.22);
    addBox(g, 3.2, 0.9, 0.54, MAT.warmGlow, bx, 2.6, 6.24);
  }
  // Upper dormitory windows
  addDecoWindows(g, -0.8, 6.0, 6.18, 4, 1, 3.1, 2.2, 1.35, 1.9, MAT.warmGlow, 'z');
  // Tall brass-capped hose drying tower
  addBox(g, 3.8, 15.2, 3.8, MAT.brickDark, 6.6, 0.3, -4.4);
  addBox(g, 4.2, 0.65, 4.2, MAT.limestone, 6.6, 15.5, -4.4);
  addCone(g, 2.7, 2.8, MAT.brass, 6.6, 16.15, -4.4, 4).rotation.y = Math.PI / 4;
  return g;
}

/** 13. Art Deco General Hospital (health_hospital / health_clinic). */
function buildMunicipalHospital() {
  const g = new THREE.Group();
  g.name = 'municipal-hospital';
  addBox(g, 22.0, 0.3, 22.0, MAT.pavement, 0, 0, 0);
  // Stepped H-plan cream & terracotta Art Deco hospital
  addBox(g, 11.4, 15.5, 9.2, MAT.cream, 0, 0.3, -1.0);
  addBox(g, 4.8, 12.2, 14.4, MAT.terracotta, -6.8, 0.3, -1.0);
  addBox(g, 4.8, 12.2, 14.4, MAT.terracotta, 6.8, 0.3, -1.0);
  // Stepped Art Deco penthouse & brass trim
  addBox(g, 7.2, 3.2, 6.4, MAT.limestone, 0, 15.8, -1.0);
  addBox(g, 7.6, 0.5, 6.8, MAT.brass, 0, 19.0, -1.0);
  // Green cross entrance marquee
  addBox(g, 6.4, 1.4, 3.2, MAT.onyx, 0, 3.6, 5.0);
  addBox(g, 1.6, 0.45, 0.3, MAT.emeraldGlow, 0, 4.1, 6.65);
  addBox(g, 0.45, 1.6, 0.3, MAT.emeraldGlow, 0, 3.55, 6.65);
  addBox(g, 3.2, 3.2, 0.5, MAT.warmGlow, 0, 0.3, 3.65);
  // Windows across central block & wings
  addDecoWindows(g, 0, 5.8, 3.68, 3, 4, 2.8, 2.3, 1.15, 1.55, MAT.warmGlow, 'z');
  addDecoWindows(g, -6.8, 2.6, 6.28, 2, 4, 1.9, 2.3, 0.95, 1.55, MAT.warmGlow, 'z');
  addDecoWindows(g, 6.8, 2.6, 6.28, 2, 4, 1.9, 2.3, 0.95, 1.55, MAT.warmGlow, 'z');
  return g;
}

/** 14. Collegiate Library & Hall (edu_elementary / edu_university). */
function buildDecoUniversity() {
  const g = new THREE.Group();
  g.name = 'deco-university';
  addBox(g, 22.0, 0.3, 22.0, MAT.pavement, 0, 0, 0);
  addBox(g, 19.0, 0.32, 6.0, MAT.grass, 0, 0.02, 7.2);
  addBox(g, 4.4, 0.34, 6.5, MAT.pavement, 0, 0.03, 7.2);
  // Limestone collegiate hall
  addBox(g, 18.8, 8.6, 11.4, MAT.limestone, 0, 0.3, -1.6);
  addBox(g, 19.4, 1.0, 12.0, MAT.copperPatina, 0, 8.9, -1.6);
  // Central Art Deco clock tower
  addBox(g, 5.4, 16.5, 5.4, MAT.limestoneLight, 0, 0.3, -1.6);
  addBox(g, 5.8, 0.6, 5.8, MAT.brass, 0, 16.8, -1.6);
  addCone(g, 3.4, 4.2, MAT.copperPatina, 0, 17.4, -1.6, 4).rotation.y = Math.PI / 4;
  // Glowing clock dials on all 4 faces
  for (const s of [-1, 1]) {
    const dialZ = addCyl(g, 1.25, 1.25, 0.2, MAT.marqueeGlow, 0, 13.6, s * 2.72 - 1.6, 16);
    dialZ.rotation.x = Math.PI / 2;
    const dialX = addCyl(g, 1.25, 1.25, 0.2, MAT.marqueeGlow, s * 2.72, 13.6, -1.6, 16);
    dialX.rotation.z = Math.PI / 2;
  }
  addDecoWindows(g, -6.2, 2.2, 4.18, 2, 2, 2.6, 3.0, 1.4, 2.1, MAT.warmGlow, 'z');
  addDecoWindows(g, 6.2, 2.2, 4.18, 2, 2, 2.6, 3.0, 1.4, 2.1, MAT.warmGlow, 'z');
  addBox(g, 2.8, 3.6, 0.4, MAT.bronze, 0, 0.3, 4.15);
  return g;
}

/** 15. Art Deco Municipal Water Tower (waterworksModels.tower & pump). */
function buildDecoWaterTower() {
  const g = new THREE.Group();
  g.name = 'deco-water-tower';
  addBox(g, 14.0, 0.35, 14.0, MAT.pavement, 0, 0, 0);
  // Stepped octagonal granite & limestone plinth
  addCyl(g, 5.2, 5.8, 2.0, MAT.granite, 0, 0.35, 0, 8);
  // Buttressed octagonal limestone shaft
  addCyl(g, 4.0, 4.5, 10.5, MAT.limestone, 0, 2.35, 0, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const fin = addBox(g, 0.65, 10.5, 1.1, MAT.limestoneLight, Math.cos(a) * 4.2, 2.35, Math.sin(a) * 4.2);
    fin.rotation.y = -a + Math.PI / 2;
  }
  // Ornate brass gallery ring & elevated octagonal water tank
  addCyl(g, 4.8, 4.6, 0.8, MAT.brass, 0, 12.85, 0, 8);
  addCyl(g, 4.4, 4.4, 4.4, MAT.sandstone, 0, 13.65, 0, 8);
  addCyl(g, 4.7, 4.7, 0.5, MAT.brass, 0, 18.05, 0, 8);
  // Verdigris copper dome & finial spire
  addCone(g, 4.3, 4.2, MAT.copperPatina, 0, 18.55, 0, 8);
  addCyl(g, 0.14, 0.32, 2.6, MAT.brass, 0, 22.4, 0, 8);
  // Arched bronze pump-house doorway
  addBox(g, 2.2, 3.2, 0.6, MAT.bronze, 0, 2.35, 4.35);
  return g;
}

/** 16. Art Deco Sunken Fountain Plaza (park). */
function buildDecoFountainPlaza() {
  const g = new THREE.Group();
  g.name = 'deco-fountain-plaza';
  addBox(g, 19.0, 0.25, 19.0, MAT.pavement, 0, 0, 0);
  // Geometric manicured lawn quadrants & trimmed hedges
  for (const sx of [-5.8, 5.8]) {
    for (const sz of [-5.8, 5.8]) {
      addBox(g, 5.6, 0.3, 5.6, MAT.grass, sx, 0.04, sz);
      addBox(g, 4.4, 0.95, 0.85, MAT.hedge, sx, 0.3, sz + (sz > 0 ? 2.1 : -2.1));
      addBox(g, 0.85, 0.95, 4.4, MAT.hedge, sx + (sx > 0 ? 2.1 : -2.1), 0.3, sz);
    }
  }
  // Stepped octagonal limestone fountain basin & turquoise water
  addCyl(g, 4.8, 5.2, 0.75, MAT.limestone, 0, 0.25, 0, 8);
  addCyl(g, 4.2, 4.2, 0.55, MAT.water, 0, 0.52, 0, 8);
  // Tiered bronze & brass Art Deco centerpiece fountain
  addCyl(g, 1.3, 1.7, 1.5, MAT.bronze, 0, 0.6, 0, 8);
  addCyl(g, 2.4, 1.2, 0.45, MAT.brass, 0, 2.1, 0, 8);
  addCyl(g, 0.65, 0.85, 1.4, MAT.bronze, 0, 2.55, 0, 8);
  addCyl(g, 1.35, 0.6, 0.35, MAT.brass, 0, 3.95, 0, 8);
  addCone(g, 0.45, 1.1, MAT.brass, 0, 4.3, 0, 8);
  // Four corner Art Deco globe lamps
  for (const sx of [-6.8, 6.8]) {
    for (const sz of [-6.8, 6.8]) {
      addDecoLampPost(g, sx, 0.25, sz, 0.9);
    }
  }
  return g;
}

// ---------------------------------------------------------------------------
// MOTORIZED PERIOD VEHICLES (7 — nose +X, wheels on Y=0)
// ---------------------------------------------------------------------------

/** 17. 1920s Touring Sedan (4.3m). */
function buildTouringSedan() {
  const g = new THREE.Group();
  g.name = 'touring-sedan';
  // Chassis & running boards
  addBox(g, 3.9, 0.22, 1.55, MAT.onyx, 0, 0.36, 0);
  addBox(g, 2.2, 0.08, 1.82, MAT.charcoal, -0.1, 0.42, 0);
  // Long hood & box-body passenger cabin
  addBox(g, 1.55, 0.72, 1.18, MAT.onyx, 1.05, 0.56, 0);
  addBox(g, 2.15, 1.25, 1.48, MAT.onyx, -0.75, 0.56, 0);
  addBox(g, 2.22, 0.14, 1.56, MAT.charcoal, -0.75, 1.81, 0);
  // Windows
  addBox(g, 0.08, 0.55, 1.32, MAT.glass, 0.33, 1.18, 0);
  addBox(g, 1.85, 0.52, 1.52, MAT.glass, -0.75, 1.18, 0);
  // Brass radiator grille & twin headlamps
  addBox(g, 0.16, 0.72, 0.92, MAT.brass, 1.86, 0.54, 0);
  addCyl(g, 0.13, 0.13, 0.22, MAT.brass, 1.92, 0.78, -0.54, 10).rotation.z = Math.PI / 2;
  addCyl(g, 0.13, 0.13, 0.22, MAT.brass, 1.92, 0.78, 0.54, 10).rotation.z = Math.PI / 2;
  addSphere(g, 0.11, MAT.marqueeGlow, 2.02, 0.89, -0.54, 8, 8);
  addSphere(g, 0.11, MAT.marqueeGlow, 2.02, 0.89, 0.54, 8, 8);
  // Fenders & 4 spoked wheels
  for (const wx of [-1.25, 1.32]) {
    for (const wz of [-0.78, 0.78]) {
      addCarWheel(g, 0.38, 0.2, wx, wz, MAT.brass);
      addBox(g, 0.95, 0.12, 0.3, MAT.onyx, wx, 0.78, wz);
    }
  }
  return g;
}

/** 18. Gatsby Luxury Roadster Coupe (4.6m). */
function buildGatsbyRoadster() {
  const g = new THREE.Group();
  g.name = 'gatsby-roadster';
  addBox(g, 4.2, 0.22, 1.58, MAT.emerald, 0, 0.34, 0);
  addBox(g, 2.1, 0.08, 1.82, MAT.cream, -0.1, 0.38, 0);
  // Sleek cream & emerald long hood + low coupe cabin + boat-tail rear
  addBox(g, 2.05, 0.66, 1.24, MAT.cream, 0.95, 0.52, 0);
  addBox(g, 1.45, 0.98, 1.42, MAT.emerald, -0.68, 0.52, 0);
  addBox(g, 0.95, 0.56, 1.32, MAT.cream, -1.62, 0.52, 0);
  // Chrome grille, raked windshield & headlamps
  addBox(g, 0.18, 0.68, 0.95, MAT.chrome, 2.02, 0.52, 0);
  const ws = addBox(g, 0.1, 0.48, 1.32, MAT.glass, 0.06, 1.08, 0);
  ws.rotation.z = 0.25;
  addBox(g, 1.15, 0.42, 1.46, MAT.glass, -0.68, 1.04, 0);
  addSphere(g, 0.11, MAT.marqueeGlow, 2.14, 0.84, -0.52, 8, 8);
  addSphere(g, 0.11, MAT.marqueeGlow, 2.14, 0.84, 0.52, 8, 8);
  // Rear-mounted spare tire
  const spare = addCyl(g, 0.35, 0.35, 0.18, MAT.rubber, -2.14, 0.55, 0, 12);
  spare.rotation.z = Math.PI / 2;
  for (const wx of [-1.35, 1.45]) {
    for (const wz of [-0.78, 0.78]) {
      addCarWheel(g, 0.37, 0.2, wx, wz, MAT.chrome);
      addBox(g, 1.0, 0.1, 0.3, MAT.emerald, wx, 0.75, wz);
    }
  }
  return g;
}

/** 19. 1920s Yellow Checker Taxicab (4.4m). */
function buildCheckerCab() {
  const g = new THREE.Group();
  g.name = 'checker-cab';
  addBox(g, 4.0, 0.22, 1.58, MAT.onyx, 0, 0.36, 0);
  addBox(g, 2.2, 0.08, 1.82, MAT.onyx, -0.1, 0.42, 0);
  // Yellow hood & passenger body
  addBox(g, 1.5, 0.72, 1.2, MAT.taxiYellow, 1.08, 0.56, 0);
  addBox(g, 2.25, 1.26, 1.5, MAT.taxiYellow, -0.72, 0.56, 0);
  addBox(g, 2.3, 0.14, 1.56, MAT.onyx, -0.72, 1.82, 0);
  // Iconic black-and-white checkered beltline stripe
  for (let i = 0; i < 7; i++) {
    const cx = -1.6 + i * 0.48;
    const mat = i % 2 === 0 ? MAT.onyx : MAT.white;
    addBox(g, 0.44, 0.18, 1.54, mat, cx, 0.96, 0);
  }
  // Glowing TAXI roof beacon
  addBox(g, 0.34, 0.24, 0.68, MAT.marqueeGlow, 0.05, 1.96, 0);
  addBox(g, 1.9, 0.5, 1.53, MAT.glass, -0.72, 1.22, 0);
  addBox(g, 0.16, 0.7, 0.92, MAT.chrome, 1.88, 0.56, 0);
  addSphere(g, 0.11, MAT.marqueeGlow, 2.0, 0.88, -0.54, 8, 8);
  addSphere(g, 0.11, MAT.marqueeGlow, 2.0, 0.88, 0.54, 8, 8);
  for (const wx of [-1.28, 1.35]) {
    for (const wz of [-0.78, 0.78]) {
      addCarWheel(g, 0.38, 0.2, wx, wz, MAT.taxiYellow);
      addBox(g, 0.95, 0.12, 0.3, MAT.onyx, wx, 0.78, wz);
    }
  }
  return g;
}

/** 20. 1920s Metropolitan Coach Bus (8.6m). */
function buildDecoCityBus() {
  const g = new THREE.Group();
  g.name = 'deco-city-bus';
  // Chassis & long-nose engine hood
  addBox(g, 8.2, 0.32, 2.2, MAT.onyx, 0, 0.45, 0);
  addBox(g, 1.85, 1.15, 1.55, MAT.emerald, 3.15, 0.75, 0);
  addBox(g, 0.18, 1.1, 1.2, MAT.brass, 4.12, 0.76, 0);
  // Lower deck (emerald & cream)
  addBox(g, 6.2, 1.95, 2.24, MAT.emerald, -0.85, 0.75, 0);
  addBox(g, 6.26, 0.42, 2.28, MAT.cream, -0.85, 1.55, 0);
  addBox(g, 5.7, 0.72, 2.3, MAT.warmGlow, -0.85, 1.82, 0);
  // Upper double-deck coach
  addBox(g, 6.1, 1.55, 2.2, MAT.cream, -0.85, 2.7, 0);
  addBox(g, 5.6, 0.65, 2.25, MAT.warmGlow, -0.85, 3.25, 0);
  addBox(g, 6.2, 0.2, 2.26, MAT.emerald, -0.85, 4.25, 0);
  // Headlamps & wheels
  addSphere(g, 0.14, MAT.marqueeGlow, 4.24, 1.05, -0.68, 8, 8);
  addSphere(g, 0.14, MAT.marqueeGlow, 4.24, 1.05, 0.68, 8, 8);
  for (const wx of [-2.7, 2.8]) {
    for (const wz of [-1.1, 1.1]) {
      addCarWheel(g, 0.5, 0.28, wx, wz, MAT.brass);
    }
  }
  return g;
}

/** 21. 1920s Panel Delivery Van (4.8m). */
function buildDeliveryVan() {
  const g = new THREE.Group();
  g.name = 'delivery-van';
  addBox(g, 4.5, 0.24, 1.7, MAT.onyx, 0, 0.38, 0);
  // Hood & driver cab
  addBox(g, 1.35, 0.85, 1.28, MAT.navy, 1.48, 0.6, 0);
  addBox(g, 0.16, 0.82, 1.0, MAT.brass, 2.2, 0.6, 0);
  addBox(g, 1.15, 1.55, 1.65, MAT.navy, 0.3, 0.6, 0);
  addBox(g, 0.1, 0.56, 1.42, MAT.glass, 0.88, 1.45, 0);
  // Arched-roof cargo box with gold side accent panel
  addBox(g, 2.55, 1.75, 1.76, MAT.navy, -1.05, 0.6, 0);
  addBox(g, 2.6, 0.24, 1.68, MAT.charcoal, -1.05, 2.35, 0);
  addBox(g, 1.9, 0.65, 1.8, MAT.brass, -1.05, 1.3, 0);
  addSphere(g, 0.12, MAT.marqueeGlow, 2.32, 0.92, -0.58, 8, 8);
  addSphere(g, 0.12, MAT.marqueeGlow, 2.32, 0.92, 0.58, 8, 8);
  for (const wx of [-1.4, 1.55]) {
    for (const wz of [-0.85, 0.85]) {
      addCarWheel(g, 0.42, 0.22, wx, wz, MAT.brass);
    }
  }
  return g;
}

/** 22. 1920s Police Paddy Wagon (4.7m, serviceRole: police). */
function buildPaddyWagon() {
  const g = new THREE.Group();
  g.name = 'paddy-wagon';
  addBox(g, 4.4, 0.24, 1.68, MAT.onyx, 0, 0.38, 0);
  addBox(g, 1.35, 0.82, 1.24, MAT.navy, 1.42, 0.6, 0);
  addBox(g, 0.16, 0.8, 0.96, MAT.chrome, 2.14, 0.6, 0);
  // Police patrol cabin & rear wagon box
  addBox(g, 3.05, 1.62, 1.68, MAT.navy, -0.7, 0.6, 0);
  addBox(g, 3.12, 0.18, 1.74, MAT.onyx, -0.7, 2.22, 0);
  addBox(g, 2.75, 0.18, 1.72, MAT.brass, -0.7, 1.25, 0);
  // Windshield & glowing emerald-blue roof beacon
  addBox(g, 0.1, 0.55, 1.44, MAT.glass, 0.84, 1.45, 0);
  addSphere(g, 0.18, MAT.emeraldGlow, 0.35, 2.52, 0, 10, 8);
  addSphere(g, 0.12, MAT.marqueeGlow, 2.26, 0.92, -0.56, 8, 8);
  addSphere(g, 0.12, MAT.marqueeGlow, 2.26, 0.92, 0.56, 8, 8);
  for (const wx of [-1.38, 1.5]) {
    for (const wz of [-0.84, 0.84]) {
      addCarWheel(g, 0.42, 0.22, wx, wz, MAT.chrome);
    }
  }
  return g;
}

/** 23. 1920s Brass Hook-and-Ladder Fire Engine (7.4m, serviceRole: fire). */
function buildBrassFireEngine() {
  const g = new THREE.Group();
  g.name = 'brass-fire-engine';
  addBox(g, 7.0, 0.28, 1.95, MAT.onyx, 0, 0.42, 0);
  // Long crimson engine hood & polished brass radiator
  addBox(g, 2.1, 1.0, 1.38, MAT.crimson, 2.25, 0.68, 0);
  addBox(g, 0.22, 1.02, 1.15, MAT.brass, 3.36, 0.68, 0);
  // Open 1920s driver cab & crimson hose/pump body
  addBox(g, 1.2, 0.9, 1.75, MAT.crimson, 0.65, 0.68, 0);
  addBox(g, 0.1, 0.62, 1.55, MAT.glass, 1.18, 1.48, 0);
  addBox(g, 3.6, 1.15, 1.88, MAT.crimson, -1.65, 0.68, 0);
  // Polished brass water pump cylinder, bell & handrails
  addCyl(g, 0.46, 0.46, 1.4, MAT.brass, -0.35, 1.6, 0, 12).rotation.x = Math.PI / 2;
  addCone(g, 0.18, 0.28, MAT.brass, 1.4, 1.7, 0, 10);
  // Long timber extension ladder mounted on brass stanchions
  addBox(g, 5.4, 0.14, 0.12, MAT.timber, -1.1, 2.18, -0.36);
  addBox(g, 5.4, 0.14, 0.12, MAT.timber, -1.1, 2.18, 0.36);
  for (let i = 0; i < 11; i++) {
    addBox(g, 0.1, 0.1, 0.72, MAT.timber, -3.5 + i * 0.48, 2.2, 0);
  }
  addSphere(g, 0.14, MAT.marqueeGlow, 3.52, 1.02, -0.62, 8, 8);
  addSphere(g, 0.14, MAT.marqueeGlow, 3.52, 1.02, 0.62, 8, 8);
  for (const wx of [-2.4, 2.4]) {
    for (const wz of [-0.98, 0.98]) {
      addCarWheel(g, 0.48, 0.26, wx, wz, MAT.brass);
    }
  }
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y=0)
// ---------------------------------------------------------------------------

/** 24. Iconic 1920s Four-Funnel Transatlantic Ocean Liner. */
function buildOceanLiner() {
  const g = new THREE.Group();
  g.name = 'ocean-liner';
  // Crimson waterline boot-topping & sleek black steel hull
  addBox(g, 23.0, 0.9, 5.0, MAT.crimson, 0, -0.35, 0);
  addBox(g, 23.4, 2.2, 5.2, MAT.onyx, 0, 0.55, 0);
  // Pointed +X bow & rounded -X stern
  const bow = addCone(g, 2.6, 5.6, MAT.onyx, 14.3, 0.55, 0, 4);
  bow.rotation.z = -Math.PI / 2;
  bow.rotation.x = Math.PI / 4;
  bow.position.set(14.4, 1.65, 0);
  const stern = addCyl(g, 2.55, 2.35, 2.2, MAT.onyx, -11.6, 0.55, 0, 12);
  stern.scale.set(0.85, 1, 1);
  // Crisp white tiered promenade superstructure
  addBox(g, 18.0, 1.5, 4.6, MAT.white, -0.4, 2.75, 0);
  addBox(g, 15.2, 1.4, 4.0, MAT.white, -0.2, 4.25, 0);
  addBox(g, 12.0, 1.1, 3.2, MAT.cream, 0.0, 5.65, 0);
  // Bridge wheelhouse
  addBox(g, 2.2, 1.1, 4.2, MAT.white, 6.2, 5.65, 0);
  addBox(g, 0.3, 0.48, 3.8, MAT.glass, 7.22, 6.0, 0);
  // Four iconic raked crimson-and-black transatlantic funnels!
  for (const fx of [4.2, 1.4, -1.4, -4.2]) {
    const stack = new THREE.Group();
    stack.position.set(fx, 6.6, 0);
    stack.rotation.z = 0.14;
    addCyl(g, 0, 0, 0.01, MAT.onyx, 0, 0, 0, 4); // noop anchor
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.76, 3.1, 12), MAT.crimson);
    lower.position.y = 1.55;
    stack.add(lower);
    const topBand = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.67, 0.95, 12), MAT.onyx);
    topBand.position.y = 3.55;
    stack.add(topBand);
    g.add(stack);
  }
  // Fore & aft timber masts
  addCyl(g, 0.08, 0.14, 7.5, MAT.timber, 10.0, 2.75, 0, 8);
  addCyl(g, 0.08, 0.14, 6.8, MAT.timber, -9.8, 2.75, 0, 8);
  return g;
}

/** 25. 1920s Mahogany Luxury Speed Runabout. */
function buildMahoganyRunabout() {
  const g = new THREE.Group();
  g.name = 'mahogany-runabout';
  // Sleek varnished mahogany hull
  addBox(g, 5.6, 0.85, 2.05, MAT.mahogany, -0.3, -0.15, 0);
  const bow = addCone(g, 1.04, 2.4, MAT.mahogany, 3.6, 0.28, 0, 4);
  bow.rotation.z = -Math.PI / 2;
  bow.rotation.x = Math.PI / 4;
  bow.position.set(3.65, 0.28, 0);
  // White waterline stripe & brass bow rail
  addBox(g, 5.7, 0.14, 2.1, MAT.white, -0.3, 0.02, 0);
  addBox(g, 2.4, 0.08, 0.12, MAT.brass, 2.1, 0.72, 0);
  // Open cockpit with cream leather seats & raked split windshield
  addBox(g, 2.6, 0.25, 1.62, MAT.onyx, -0.7, 0.55, 0);
  addBox(g, 0.75, 0.48, 1.45, MAT.cream, -0.1, 0.65, 0);
  addBox(g, 0.75, 0.48, 1.45, MAT.cream, -1.4, 0.65, 0);
  const ws = addBox(g, 0.1, 0.52, 1.56, MAT.glass, 0.72, 0.72, 0);
  ws.rotation.z = 0.35;
  addBox(g, 0.12, 0.54, 0.08, MAT.chrome, 0.74, 0.72, 0);
  return g;
}

// ---------------------------------------------------------------------------
// STREET FURNITURE (1 — grounded at Y=0)
// ---------------------------------------------------------------------------

/** 26. Art Deco Cast-Iron & Frosted Glass Globe Streetlamp. */
function buildDecoGlobeLamp() {
  const g = new THREE.Group();
  g.name = 'deco-globe-lamp';
  // Stepped octagonal bronze base plinth
  addCyl(g, 0.28, 0.38, 0.45, MAT.bronze, 0, 0, 0, 8);
  addCyl(g, 0.2, 0.28, 0.35, MAT.brass, 0, 0.45, 0, 8);
  // Fluted dark-bronze cast-iron post
  addCyl(g, 0.08, 0.13, 3.0, MAT.bronze, 0, 0.8, 0, 10);
  // Decorative Art Deco brass collar & flared lantern holder
  addCyl(g, 0.22, 0.14, 0.22, MAT.brass, 0, 3.68, 0, 8);
  // Glowing frosted white glass globe + brass finial cap
  addSphere(g, 0.34, MAT.globeGlow, 0, 4.18, 0, 14, 12);
  addCone(g, 0.18, 0.2, MAT.brass, 0, 4.48, 0, 8);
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
  await exportGlb(buildDecoBrownstone(), 'deco-brownstone.glb');
  await exportGlb(buildDecoApartmentBlock(), 'deco-apartment-block.glb');
  await exportGlb(buildSteppedDecoTower(), 'stepped-deco-tower.glb');
  await exportGlb(buildGatsbyMansion(), 'gatsby-mansion.glb');
  // Civic, Landmark, Waterworks & Park (12)
  await exportGlb(buildDecoCityHall(), 'deco-city-hall.glb');
  await exportGlb(buildChryslerSpire(), 'chrysler-spire.glb');
  await exportGlb(buildJazzPalace(), 'jazz-palace.glb');
  await exportGlb(buildDecoMuseum(), 'deco-museum.glb');
  await exportGlb(buildVintageBallpark(), 'vintage-ballpark.glb');
  await exportGlb(buildMunicipalCourthouse(), 'municipal-courthouse.glb');
  await exportGlb(buildDecoPrecinct(), 'deco-precinct.glb');
  await exportGlb(buildBrickFirehouse(), 'brick-firehouse.glb');
  await exportGlb(buildMunicipalHospital(), 'municipal-hospital.glb');
  await exportGlb(buildDecoUniversity(), 'deco-university.glb');
  await exportGlb(buildDecoWaterTower(), 'deco-water-tower.glb');
  await exportGlb(buildDecoFountainPlaza(), 'deco-fountain-plaza.glb');
  // Vehicles (7)
  await exportGlb(buildTouringSedan(), 'touring-sedan.glb');
  await exportGlb(buildGatsbyRoadster(), 'gatsby-roadster.glb');
  await exportGlb(buildCheckerCab(), 'checker-cab.glb');
  await exportGlb(buildDecoCityBus(), 'deco-city-bus.glb');
  await exportGlb(buildDeliveryVan(), 'delivery-van.glb');
  await exportGlb(buildPaddyWagon(), 'paddy-wagon.glb');
  await exportGlb(buildBrassFireEngine(), 'brass-fire-engine.glb');
  // Maritime Vessels (2)
  await exportGlb(buildOceanLiner(), 'ocean-liner.glb');
  await exportGlb(buildMahoganyRunabout(), 'mahogany-runabout.glb');
  // Street Furniture (1)
  await exportGlb(buildDecoGlobeLamp(), 'deco-globe-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
