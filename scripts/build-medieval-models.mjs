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

const OUT_DIR = path.resolve('dlc/medieval-europe/models');

const MAT = {
  limestone: new THREE.MeshStandardMaterial({ color: 0xbcb5a6, roughness: 0.9, metalness: 0.02 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x857f74, roughness: 0.92, metalness: 0.03 }),
  stoneLight: new THREE.MeshStandardMaterial({ color: 0xd4cec0, roughness: 0.86, metalness: 0.02 }),
  cobble: new THREE.MeshStandardMaterial({ color: 0x918a7d, roughness: 0.95, metalness: 0.01 }),
  plaster: new THREE.MeshStandardMaterial({ color: 0xe6dcc6, roughness: 0.88, metalness: 0.01 }),
  plasterWarm: new THREE.MeshStandardMaterial({ color: 0xdccaa8, roughness: 0.88, metalness: 0.01 }),
  oakDark: new THREE.MeshStandardMaterial({ color: 0x453020, roughness: 0.9, metalness: 0.02 }),
  oak: new THREE.MeshStandardMaterial({ color: 0x735032, roughness: 0.88, metalness: 0.02 }),
  oakLight: new THREE.MeshStandardMaterial({ color: 0x9c7248, roughness: 0.86, metalness: 0.02 }),
  slate: new THREE.MeshStandardMaterial({ color: 0x465263, roughness: 0.84, metalness: 0.06 }),
  slateDark: new THREE.MeshStandardMaterial({ color: 0x333c4a, roughness: 0.86, metalness: 0.06 }),
  thatch: new THREE.MeshStandardMaterial({ color: 0xc29e54, roughness: 0.96, metalness: 0.0 }),
  thatchDark: new THREE.MeshStandardMaterial({ color: 0x9e7d3c, roughness: 0.96, metalness: 0.0 }),
  tileRed: new THREE.MeshStandardMaterial({ color: 0x8f4330, roughness: 0.86, metalness: 0.03 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0xa32424, roughness: 0.72, metalness: 0.05 }),
  cobalt: new THREE.MeshStandardMaterial({ color: 0x2b4d82, roughness: 0.76, metalness: 0.05 }),
  forest: new THREE.MeshStandardMaterial({ color: 0x2f5c36, roughness: 0.82, metalness: 0.02 }),
  grass: new THREE.MeshStandardMaterial({ color: 0x628046, roughness: 0.95, metalness: 0.0 }),
  foliage: new THREE.MeshStandardMaterial({ color: 0x436634, roughness: 0.9, metalness: 0.0 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xd9a838, roughness: 0.34, metalness: 0.76 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5, metalness: 0.72 }),
  linen: new THREE.MeshStandardMaterial({ color: 0xebe3d0, roughness: 0.9, metalness: 0.0 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.82, metalness: 0.01 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x2e4152, roughness: 0.25, metalness: 0.3 }),
  warmGlow: new THREE.MeshStandardMaterial({
    color: 0xffd278,
    emissive: new THREE.Color(0xff9a28),
    emissiveIntensity: 0.95,
    roughness: 0.35,
    metalness: 0.05,
  }),
  water: new THREE.MeshStandardMaterial({ color: 0x3f7591, roughness: 0.22, metalness: 0.16 }),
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

function addBattlements(g, x, y, z, w, d, merlonH = 0.75, step = 1.6, mat = MAT.limestone) {
  // Perimeter merlons along X and Z edges
  const nx = Math.max(2, Math.floor(w / step));
  for (let i = 0; i <= nx; i++) {
    const px = x - w / 2 + 0.35 + (i * (w - 0.7)) / nx;
    addBox(g, 0.72, merlonH, 0.55, mat, px, y, z - d / 2 + 0.28);
    addBox(g, 0.72, merlonH, 0.55, mat, px, y, z + d / 2 - 0.28);
  }
  const nz = Math.max(2, Math.floor(d / step));
  for (let i = 1; i < nz; i++) {
    const pz = z - d / 2 + 0.35 + (i * (d - 0.7)) / nz;
    addBox(g, 0.55, merlonH, 0.72, mat, x - w / 2 + 0.28, y, pz);
    addBox(g, 0.55, merlonH, 0.72, mat, x + w / 2 - 0.28, y, pz);
  }
}

function addBanner(g, x, y, z, mat = MAT.crimson, poleH = 4.2) {
  addCyl(g, 0.07, 0.09, poleH, MAT.oakDark, x, y, z, 6);
  addBox(g, 1.3, 0.75, 0.08, mat, x + 0.65, y + poleH - 0.9, z);
  addBox(g, 0.22, 0.77, 0.1, MAT.gold, x + 0.45, y + poleH - 0.91, z);
  addCone(g, 0.16, 0.28, MAT.gold, x, y + poleH, z, 6);
}

function addBarrel(g, x, y, z, scale = 1.0) {
  addCyl(g, 0.38 * scale, 0.38 * scale, 0.95 * scale, MAT.oak, x, y, z, 10);
  addCyl(g, 0.405 * scale, 0.405 * scale, 0.09 * scale, MAT.iron, x, y + 0.16 * scale, z, 10);
  addCyl(g, 0.405 * scale, 0.405 * scale, 0.09 * scale, MAT.iron, x, y + 0.7 * scale, z, 10);
}

function addSpokedWheel(g, radius, width, x, z, yOffset = 0) {
  const wheel = new THREE.Group();
  wheel.position.set(x, radius + yOffset, z);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, width * 0.46, 8, 16), MAT.iron);
  wheel.add(rim);
  const felloe = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.91, width * 0.38, 6, 16), MAT.oakDark);
  wheel.add(felloe);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.19, radius * 0.19, width * 1.4, 8), MAT.oak);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, radius * 1.82, width * 0.38), MAT.oak);
    spoke.rotation.z = (i * Math.PI) / 6;
    wheel.add(spoke);
  }
  g.add(wheel);
  return wheel;
}

function addTree(g, x, y, z, scale = 1.0) {
  addCyl(g, 0.22 * scale, 0.34 * scale, 2.2 * scale, MAT.oakDark, x, y, z, 7);
  addCone(g, 1.5 * scale, 2.8 * scale, MAT.foliage, x, y + 1.8 * scale, z, 7);
  addCone(g, 1.1 * scale, 2.2 * scale, MAT.forest, x, y + 3.2 * scale, z, 7);
}

function addTimberFrameWall(g, x, y, z, w, h, d) {
  // Horizontal sill, mid-rail, and top plate beams
  addBox(g, w + 0.18, 0.26, d + 0.18, MAT.oakDark, x, y, z);
  addBox(g, w + 0.16, 0.22, d + 0.16, MAT.oakDark, x, y + h * 0.48, z);
  addBox(g, w + 0.18, 0.26, d + 0.18, MAT.oakDark, x, y + h - 0.26, z);
  // Vertical timber posts along front & back (+Z / -Z) faces
  const xStops = [-w / 2, -w / 4, 0, w / 4, w / 2];
  for (const px of xStops) {
    addBox(g, 0.26, h, 0.22, MAT.oakDark, x + px, y, z + d / 2);
    addBox(g, 0.26, h, 0.22, MAT.oakDark, x + px, y, z - d / 2);
  }
  // Vertical timber posts along left & right (-X / +X) faces
  const zStops = [-d / 4, 0, d / 4];
  for (const pz of zStops) {
    addBox(g, 0.22, h, 0.26, MAT.oakDark, x - w / 2, y, z + pz);
    addBox(g, 0.22, h, 0.26, MAT.oakDark, x + w / 2, y, z + pz);
  }
}

// ---------------------------------------------------------------------------
// RESIDENTIAL MODELS (4)
// ---------------------------------------------------------------------------

/** 1. Thatched Peasant Cottage (Residential 3x3). */
function buildThatchedCottage() {
  const g = new THREE.Group();
  g.name = 'med-thatched-cottage';
  addBox(g, 19.0, 0.25, 19.0, MAT.grass, 0, 0, 0);
  addBox(g, 5.0, 0.28, 7.0, MAT.cobble, 0, 0.02, 5.6);
  // Stone plinth + wattle-and-daub plaster cottage
  addBox(g, 11.2, 0.85, 8.6, MAT.stoneDark, -0.5, 0.25, -1.0);
  addBox(g, 10.8, 3.6, 8.2, MAT.plasterWarm, -0.5, 1.1, -1.0);
  addTimberFrameWall(g, -0.5, 1.1, -1.0, 10.8, 3.6, 8.2);
  // Steep golden thatched gable roof with overhanging eaves
  addGableRoof(g, 12.2, 4.4, 9.8, MAT.thatch, -0.5, 4.55, -1.0);
  addBox(g, 12.4, 0.35, 0.55, MAT.thatchDark, -0.5, 8.85, -1.0); // ridge cap
  // Stone hearth chimney
  addBox(g, 1.8, 6.2, 1.8, MAT.stoneDark, 5.2, 0.25, -1.6);
  addBox(g, 1.25, 3.0, 1.25, MAT.limestone, 5.2, 6.45, -1.6);
  // Oak doorway & warm shuttered windows
  addBox(g, 1.5, 2.55, 0.25, MAT.oakDark, -0.5, 1.1, 3.15);
  addBox(g, 1.55, 1.35, 0.22, MAT.warmGlow, -3.4, 2.1, 3.15);
  addBox(g, 1.55, 1.35, 0.22, MAT.warmGlow, 2.4, 2.1, 3.15);
  // Low stone garden wall & vegetable patch
  addBox(g, 6.8, 0.9, 0.55, MAT.stoneDark, -5.8, 0.25, 8.4);
  addBox(g, 6.8, 0.9, 0.55, MAT.stoneDark, 5.8, 0.25, 8.4);
  addBarrel(g, 3.8, 0.25, 4.0, 0.95);
  addTree(g, -6.8, 0.25, 4.6, 1.15);
  return g;
}

/** 2. Half-Timbered Townhouse (Residential 3x3). */
function buildHalfTimberHouse() {
  const g = new THREE.Group();
  g.name = 'med-half-timber-house';
  addBox(g, 19.0, 0.25, 19.0, MAT.cobble, 0, 0, 0);
  // Ground floor limestone + timber
  addBox(g, 11.4, 3.8, 9.6, MAT.limestone, 0, 0.25, -0.6);
  addBox(g, 1.75, 2.7, 0.3, MAT.oakDark, 0, 0.25, 4.25);
  // Overhanging jettied upper floor
  addBox(g, 12.6, 4.0, 10.8, MAT.plaster, 0, 4.05, -0.4);
  addTimberFrameWall(g, 0, 4.05, -0.4, 12.6, 4.0, 10.8);
  // Timber corbel brackets under overhang
  for (const bx of [-5.2, -2.6, 0, 2.6, 5.2]) {
    addBox(g, 0.38, 0.55, 0.9, MAT.oakDark, bx, 3.55, 4.55);
  }
  // Steep slate gable roof + dormer
  addGableRoof(g, 13.4, 4.8, 11.8, MAT.slate, 0, 8.05, -0.4);
  addBox(g, 1.4, 3.8, 1.4, MAT.stoneDark, -4.6, 9.2, -2.4);
  // Glowing mullioned windows
  for (const wx of [-3.4, 3.4]) {
    addBox(g, 1.8, 1.45, 0.22, MAT.warmGlow, wx, 1.5, 4.25);
    addBox(g, 1.9, 1.6, 0.24, MAT.warmGlow, wx, 5.3, 5.05);
  }
  addBox(g, 1.9, 1.6, 0.24, MAT.warmGlow, 0, 5.3, 5.05);
  addBarrel(g, -4.6, 0.25, 5.4, 0.95);
  addTree(g, 7.2, 0.25, 5.2, 1.05);
  return g;
}

/** 3. Merchant Guildhouse (Residential 3x3). */
function buildMerchantGuildhouse() {
  const g = new THREE.Group();
  g.name = 'med-merchant-guildhouse';
  addBox(g, 19.0, 0.25, 19.0, MAT.cobble, 0, 0, 0);
  // Tall narrow gabled guild townhouse (front gable faces +Z)
  addBox(g, 10.2, 4.2, 12.2, MAT.stoneLight, 0, 0.25, -0.6);
  addBox(g, 10.8, 4.6, 12.8, MAT.plasterWarm, 0, 4.45, -0.4);
  addTimberFrameWall(g, 0, 4.45, -0.4, 10.8, 4.6, 12.8);
  // Steep front-facing gable roof (rotated 90 deg)
  addGableRoof(g, 13.4, 5.0, 11.4, MAT.tileRed, 0, 9.05, -0.4, Math.PI / 2);
  // Gable cargo hoist beam protruding at +Z
  addBox(g, 0.35, 0.35, 2.4, MAT.oakDark, 0, 12.6, 6.8);
  addCyl(g, 0.26, 0.26, 0.16, MAT.iron, 0, 12.2, 7.7, 8).rotation.z = Math.PI / 2;
  // Shuttered shopfront & crimson/linen striped awning
  addBox(g, 7.8, 0.25, 2.6, MAT.crimson, 0, 3.65, 6.5).rotation.x = 0.22;
  for (const sx of [-2.6, 0, 2.6]) {
    addBox(g, 1.15, 0.28, 2.62, MAT.linen, sx, 3.66, 6.5).rotation.x = 0.22;
  }
  addBox(g, 2.0, 2.8, 0.28, MAT.oakDark, -2.2, 0.25, 5.55);
  addBox(g, 2.8, 1.7, 0.24, MAT.warmGlow, 1.8, 1.35, 5.55);
  for (const wx of [-2.8, 0, 2.8]) {
    addBox(g, 1.65, 1.65, 0.24, MAT.warmGlow, wx, 5.8, 6.05);
  }
  // Merchant crates & barrels
  addBox(g, 1.2, 1.0, 1.2, MAT.oakLight, 4.4, 0.25, 6.6);
  addBarrel(g, -4.6, 0.25, 6.4, 1.0);
  addBarrel(g, -5.6, 0.25, 5.8, 0.9);
  return g;
}

/** 4. Noble Stone Manor (Residential 4x4). */
function buildStoneManor() {
  const g = new THREE.Group();
  g.name = 'med-stone-manor';
  addBox(g, 25.0, 0.25, 25.0, MAT.grass, 0, 0, 0);
  addBox(g, 16.0, 0.28, 12.0, MAT.cobble, 0, 0.02, 4.2);
  // Courtyard stone perimeter wall
  addBox(g, 23.6, 2.1, 0.7, MAT.limestone, 0, 0.25, -11.4);
  addBox(g, 0.7, 2.1, 22.8, MAT.limestone, -11.4, 0.25, 0);
  addBox(g, 0.7, 2.1, 22.8, MAT.limestone, 11.4, 0.25, 0);
  addBox(g, 8.6, 2.1, 0.7, MAT.limestone, -7.2, 0.25, 11.4);
  addBox(g, 8.6, 2.1, 0.7, MAT.limestone, 7.2, 0.25, 11.4);
  // Main stone manor hall
  addBox(g, 15.6, 7.2, 10.6, MAT.limestone, -1.0, 0.25, -3.2);
  addGableRoof(g, 16.2, 4.4, 11.4, MAT.slate, -1.0, 7.45, -3.2);
  // Crenellated circular corner turret on right front
  addCyl(g, 2.5, 2.65, 10.4, MAT.stoneLight, 6.8, 0.25, 1.8, 12);
  addCyl(g, 2.85, 2.5, 0.8, MAT.stoneDark, 6.8, 10.4, 1.8, 12);
  addCone(g, 2.95, 4.2, MAT.slateDark, 6.8, 11.2, 1.8, 12);
  addBanner(g, 6.8, 14.8, 1.8, MAT.crimson, 2.6);
  // Arched noble oak doorway & lancet windows
  addBox(g, 2.5, 3.6, 0.45, MAT.stoneDark, -1.0, 0.25, 2.15);
  addBox(g, 1.8, 3.0, 0.52, MAT.oakDark, -1.0, 0.25, 2.18);
  for (const wx of [-5.6, -3.2, 1.4, 3.8]) {
    addBox(g, 1.25, 2.1, 0.24, MAT.warmGlow, wx, 4.0, 2.15);
  }
  addTree(g, -8.5, 0.25, 6.8, 1.3);
  addTree(g, 8.6, 0.25, 7.2, 1.2);
  return g;
}

// ---------------------------------------------------------------------------
// CIVIC, LANDMARK, WATERWORKS & PARK MODELS (12)
// ---------------------------------------------------------------------------

/** 5. Stone Keep & Curtain Castle (gov_city_hall). */
function buildStoneKeepCastle() {
  const g = new THREE.Group();
  g.name = 'med-stone-keep-castle';
  addBox(g, 30.0, 0.35, 30.0, MAT.cobble, 0, 0, 0);
  // Outer curtain walls
  addBox(g, 26.0, 6.4, 1.8, MAT.limestone, 0, 0.35, -12.2);
  addBox(g, 1.8, 6.4, 24.4, MAT.limestone, -12.2, 0.35, 0);
  addBox(g, 1.8, 6.4, 24.4, MAT.limestone, 12.2, 0.35, 0);
  addBox(g, 8.6, 6.4, 1.8, MAT.limestone, -8.2, 0.35, 12.2);
  addBox(g, 8.6, 6.4, 1.8, MAT.limestone, 8.2, 0.35, 12.2);
  // Four circular corner towers with slate caps & battlements
  for (const [tx, tz] of [[-12.4, -12.4], [12.4, -12.4], [-12.4, 12.4], [12.4, 12.4]]) {
    addCyl(g, 2.5, 2.8, 9.8, MAT.stoneLight, tx, 0.35, tz, 12);
    addCyl(g, 2.9, 2.55, 0.85, MAT.stoneDark, tx, 9.8, tz, 12);
    addCone(g, 2.95, 3.8, MAT.slateDark, tx, 10.65, tz, 12);
    addBanner(g, tx, 14.0, tz, MAT.crimson, 2.8);
  }
  // Portcullis gatehouse (+Z center)
  addBox(g, 8.2, 9.4, 4.2, MAT.stoneLight, 0, 0.35, 11.8);
  addBattlements(g, 0, 9.75, 11.8, 8.2, 4.2, 0.85, 1.7, MAT.stoneLight);
  addBox(g, 3.6, 4.6, 4.4, MAT.iron, 0, 0.35, 11.8); // dark portcullis opening
  addBox(g, 4.4, 1.1, 0.3, MAT.crimson, 0, 6.4, 13.95); // royal heraldry banner
  addBox(g, 0.8, 1.15, 0.34, MAT.gold, 0, 6.38, 13.96);
  // Towering central Royal Stone Keep
  addBox(g, 13.0, 14.6, 11.6, MAT.limestone, 0, 0.35, -1.6);
  addBattlements(g, 0, 14.95, -1.6, 13.0, 11.6, 1.1, 2.0, MAT.limestone);
  // Four corner keep turrets
  for (const [kx, kz] of [[-6.1, -7.0], [6.1, -7.0], [-6.1, 3.8], [6.1, 3.8]]) {
    addBox(g, 2.4, 17.6, 2.4, MAT.stoneLight, kx, 0.35, kz);
    addBattlements(g, kx, 17.95, kz, 2.4, 2.4, 0.75, 1.2, MAT.stoneLight);
  }
  addBanner(g, 0, 14.95, -1.6, MAT.crimson, 6.2);
  // Keep lancet windows
  for (const wx of [-3.2, 0, 3.2]) {
    addBox(g, 1.1, 2.4, 0.25, MAT.warmGlow, wx, 9.2, 4.25);
    addBox(g, 1.1, 2.2, 0.25, MAT.warmGlow, wx, 5.2, 4.25);
  }
  return g;
}

/** 6. Gothic Stone Cathedral (tour_landmark). */
function buildGothicCathedral() {
  const g = new THREE.Group();
  g.name = 'med-gothic-cathedral';
  addBox(g, 28.0, 0.35, 32.0, MAT.cobble, 0, 0, 0);
  // Main Gothic nave
  addBox(g, 11.2, 12.4, 24.0, MAT.stoneLight, 0, 0.35, -1.0);
  addGableRoof(g, 24.2, 5.4, 11.8, MAT.slate, 0, 12.75, -1.0, Math.PI / 2);
  // Cruciform transept arms
  addBox(g, 21.4, 11.2, 7.6, MAT.stoneLight, 0, 0.35, -2.6);
  addGableRoof(g, 21.6, 4.6, 8.0, MAT.slate, 0, 11.55, -2.6);
  // Side aisle roofs + flying buttresses along nave
  for (const side of [-1, 1]) {
    addBox(g, 3.2, 6.4, 20.4, MAT.limestone, side * 7.2, 0.35, -1.0);
    for (const bz of [-9.0, -5.5, 2.5, 6.0]) {
      addBox(g, 1.4, 8.8, 1.1, MAT.stoneDark, side * 8.6, 0.35, bz);
      const arch = addBox(g, 3.4, 0.75, 0.8, MAT.stoneLight, side * 6.8, 8.8, bz);
      arch.rotation.z = side * -0.45;
    }
  }
  // Twin soaring West Facade Bell Towers (+Z)
  for (const tx of [-4.4, 4.4]) {
    addBox(g, 4.4, 19.5, 4.4, MAT.stoneLight, tx, 0.35, 11.2);
    addBattlements(g, tx, 19.85, 11.2, 4.4, 4.4, 0.85, 1.4, MAT.stoneLight);
    addCone(g, 2.25, 7.8, MAT.slateDark, tx, 19.85, 11.2, 4).rotation.y = Math.PI / 4;
    addBox(g, 1.3, 3.2, 0.3, MAT.glass, tx, 13.8, 13.45);
  }
  // Iconic Glowing Rose Window & Gothic Triple Portals
  const rose = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.35, 16), MAT.warmGlow);
  rose.rotation.x = Math.PI / 2;
  rose.position.set(0, 10.6, 13.25);
  g.add(rose);
  const roseRing = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.25, 8, 16), MAT.stoneDark);
  roseRing.position.set(0, 10.6, 13.4);
  g.add(roseRing);
  addBox(g, 2.8, 4.6, 0.45, MAT.oakDark, 0, 0.35, 13.25);
  // Central crossing spire
  addBox(g, 4.0, 4.4, 4.0, MAT.stoneLight, 0, 15.8, -2.6);
  addCone(g, 2.2, 11.2, MAT.slateDark, 0, 20.2, -2.6, 8);
  addCyl(g, 0.1, 0.12, 2.6, MAT.gold, 0, 31.2, -2.6, 6);
  addBox(g, 1.2, 0.22, 0.22, MAT.gold, 0, 32.8, -2.6);
  return g;
}

/** 7. Guild Market Hall & Cross (tour_stadium). */
function buildGuildMarketHall() {
  const g = new THREE.Group();
  g.name = 'med-guild-market-hall';
  addBox(g, 26.0, 0.3, 26.0, MAT.cobble, 0, 0, 0);
  // Covered Medieval Timber Market Hall (north side)
  for (const px of [-7.2, -2.4, 2.4, 7.2]) {
    addBox(g, 0.55, 4.6, 0.55, MAT.oakDark, px, 0.3, -8.5);
    addBox(g, 0.55, 4.6, 0.55, MAT.oakDark, px, 0.3, -2.0);
  }
  addBox(g, 16.0, 3.2, 7.6, MAT.plaster, 0, 4.9, -5.25);
  addTimberFrameWall(g, 0, 4.9, -5.25, 16.0, 3.2, 7.6);
  addGableRoof(g, 17.2, 4.2, 8.8, MAT.tileRed, 0, 8.1, -5.25);
  // Stone Market Cross monument in center plaza
  addCyl(g, 2.2, 2.6, 0.9, MAT.stoneDark, 0, 0.3, 3.2, 8);
  addCyl(g, 1.4, 1.8, 0.7, MAT.limestone, 0, 1.2, 3.2, 8);
  addCyl(g, 0.38, 0.52, 4.6, MAT.stoneLight, 0, 1.9, 3.2, 8);
  addBox(g, 1.5, 0.32, 0.32, MAT.gold, 0, 5.7, 3.2);
  // Four colorful cloth merchant stalls around plaza
  const stallSpecs = [
    [-7.8, 3.4, MAT.crimson],
    [7.8, 3.4, MAT.cobalt],
    [-6.2, 9.2, MAT.forest],
    [6.2, 9.2, MAT.gold],
  ];
  for (const [sx, sz, awningMat] of stallSpecs) {
    addBox(g, 4.4, 1.15, 2.2, MAT.oak, sx, 0.3, sz);
    for (const dx of [-1.95, 1.95]) {
      addBox(g, 0.22, 2.8, 0.22, MAT.oakDark, sx + dx, 0.3, sz - 0.95);
      addBox(g, 0.22, 2.6, 0.22, MAT.oakDark, sx + dx, 0.3, sz + 0.95);
    }
    const awning = addBox(g, 4.8, 0.2, 2.8, awningMat, sx, 2.95, sz);
    awning.rotation.x = 0.14;
    addBarrel(g, sx + 2.6, 0.3, sz, 0.85);
  }
  return g;
}

/** 8. Town Watch Gatehouse (police_station / police_hq). */
function buildWatchGatehouse() {
  const g = new THREE.Group();
  g.name = 'med-watch-gatehouse';
  addBox(g, 20.0, 0.3, 20.0, MAT.cobble, 0, 0, 0);
  // Fortified battlement gatehouse
  addBox(g, 13.6, 7.2, 8.8, MAT.limestone, -0.8, 0.3, -0.5);
  addBattlements(g, -0.8, 7.5, -0.5, 13.6, 8.8, 0.9, 1.8, MAT.limestone);
  // Portcullis arch
  addBox(g, 3.8, 4.4, 9.0, MAT.iron, -0.8, 0.3, -0.5);
  // Tall square Watchtower on right
  addBox(g, 5.0, 12.2, 5.0, MAT.stoneLight, 6.2, 0.3, -1.6);
  addBattlements(g, 6.2, 12.5, -1.6, 5.0, 5.0, 0.85, 1.5, MAT.stoneLight);
  addBanner(g, 6.2, 12.5, -1.6, MAT.cobalt, 3.8);
  // Mounted heraldic shields on front facade
  for (const sx of [-4.6, 3.0]) {
    addBox(g, 1.4, 1.8, 0.26, MAT.crimson, sx, 4.2, 3.98);
    addBox(g, 0.28, 1.82, 0.3, MAT.gold, sx, 4.2, 4.0);
    addBox(g, 1.42, 0.28, 0.3, MAT.gold, sx, 5.0, 4.0);
  }
  addBox(g, 1.3, 1.9, 0.24, MAT.warmGlow, 6.2, 8.2, 0.95);
  return g;
}

/** 9. Coaching Inn & Tavern (art_theater). */
function buildMedievalTavern() {
  const g = new THREE.Group();
  g.name = 'med-medieval-tavern';
  addBox(g, 22.0, 0.3, 22.0, MAT.cobble, 0, 0, 0);
  // Ground floor stone tavern hall
  addBox(g, 14.4, 4.2, 11.4, MAT.stoneDark, 0, 0.3, -1.0);
  // Overhanging half-timbered upper inn floor
  addBox(g, 15.8, 4.4, 12.8, MAT.plasterWarm, 0, 4.5, -0.8);
  addTimberFrameWall(g, 0, 4.5, -0.8, 15.8, 4.4, 12.8);
  addGableRoof(g, 16.8, 5.0, 13.8, MAT.tileRed, 0, 8.9, -0.8);
  // Big hearth stone chimney
  addBox(g, 2.2, 14.5, 2.2, MAT.stoneDark, -7.8, 0.3, -2.5);
  // Hanging wrought-iron tavern sign (+Z)
  addBox(g, 0.16, 0.16, 2.4, MAT.iron, 4.8, 5.2, 6.4);
  addBox(g, 0.16, 1.45, 1.65, MAT.gold, 4.8, 3.6, 7.0);
  addBox(g, 0.2, 1.0, 1.2, MAT.crimson, 4.8, 3.82, 7.0);
  // Warm inviting tavern windows & oak door
  addBox(g, 2.2, 3.1, 0.3, MAT.oakDark, 0, 0.3, 4.75);
  for (const wx of [-4.4, 4.4]) {
    addBox(g, 2.4, 1.8, 0.24, MAT.warmGlow, wx, 1.5, 4.75);
  }
  for (const wx of [-4.8, 0, 4.8]) {
    addBox(g, 2.2, 1.75, 0.24, MAT.warmGlow, wx, 5.8, 5.65);
  }
  // Ale casks & outdoor wooden bench
  addBarrel(g, -6.0, 0.3, 6.2, 1.05);
  addBarrel(g, -4.8, 0.3, 6.4, 1.05);
  addBox(g, 3.4, 0.65, 0.9, MAT.oak, 3.8, 0.3, 6.6);
  return g;
}

/** 10. Guildhall & Magistrate's Court (gov_courthouse). */
function buildRoyalCourthouse() {
  const g = new THREE.Group();
  g.name = 'med-royal-courthouse';
  addBox(g, 22.0, 0.3, 22.0, MAT.cobble, 0, 0, 0);
  // Arched stone cloister ground floor
  addBox(g, 14.0, 4.2, 13.4, MAT.limestone, 0, 0.3, -1.0);
  for (const ax of [-4.4, 0, 4.4]) {
    addBox(g, 2.6, 3.3, 0.6, MAT.stoneDark, ax, 0.3, 5.6);
  }
  // Grand upper council hall
  addBox(g, 14.4, 5.4, 13.8, MAT.stoneLight, 0, 4.5, -1.0);
  addGableRoof(g, 14.0, 5.0, 14.8, MAT.slate, 0, 9.9, -1.0, Math.PI / 2);
  // Stepped Flemish/Medieval gable facade (+Z)
  addBox(g, 11.4, 1.6, 0.8, MAT.stoneLight, 0, 9.9, 5.8);
  addBox(g, 8.2, 1.6, 0.8, MAT.stoneLight, 0, 11.5, 5.8);
  addBox(g, 4.8, 1.6, 0.8, MAT.stoneLight, 0, 13.1, 5.8);
  addBox(g, 2.0, 1.4, 0.8, MAT.stoneLight, 0, 14.7, 5.8);
  addBox(g, 1.6, 1.8, 0.28, MAT.gold, 0, 10.6, 6.22); // guild crest
  // Tall lancet windows
  for (const wx of [-4.4, 0, 4.4]) {
    addBox(g, 1.5, 2.8, 0.24, MAT.warmGlow, wx, 5.8, 5.95);
  }
  return g;
}

/** 11. Cloistered Abbey & Scriptorium (tour_museum). */
function buildMedievalAbbey() {
  const g = new THREE.Group();
  g.name = 'med-medieval-abbey';
  addBox(g, 24.0, 0.3, 24.0, MAT.grass, 0, 0, 0);
  // Main stone abbey church wing (north)
  addBox(g, 18.0, 7.6, 7.2, MAT.stoneLight, 0, 0.3, -6.2);
  addGableRoof(g, 18.4, 4.0, 7.8, MAT.slate, 0, 7.9, -6.2);
  // Bellcote gable & brass bell
  addBox(g, 2.8, 3.6, 0.9, MAT.stoneLight, 0, 11.4, -6.2);
  addCone(g, 0.55, 0.85, MAT.gold, 0, 12.2, -6.2, 8);
  // Cloister side wings forming herb garden courtyard
  addBox(g, 4.2, 4.2, 12.6, MAT.limestone, -7.2, 0.3, 3.4);
  addGableRoof(g, 12.8, 2.2, 4.6, MAT.tileRed, -7.2, 4.5, 3.4, Math.PI / 2);
  addBox(g, 4.2, 4.2, 12.6, MAT.limestone, 7.2, 0.3, 3.4);
  addGableRoof(g, 12.8, 2.2, 4.6, MAT.tileRed, 7.2, 4.5, 3.4, Math.PI / 2);
  // Central herb courtyard & stone fountain
  addBox(g, 8.6, 0.35, 9.6, MAT.cobble, 0, 0.05, 3.8);
  addCyl(g, 1.5, 1.6, 0.85, MAT.stoneDark, 0, 0.35, 3.8, 10);
  addCyl(g, 1.25, 1.25, 0.25, MAT.water, 0, 1.0, 3.8, 10);
  addBox(g, 2.6, 0.45, 2.4, MAT.foliage, -2.8, 0.35, 6.8);
  addBox(g, 2.6, 0.45, 2.4, MAT.foliage, 2.8, 0.35, 6.8);
  return g;
}

/** 12. Abbey Infirmary & Hospitium (health_hospital / health_clinic). */
function buildInfirmaryHospitium() {
  const g = new THREE.Group();
  g.name = 'med-infirmary-hospitium';
  addBox(g, 20.0, 0.3, 20.0, MAT.grass, 0, 0, 0);
  addBox(g, 10.0, 0.32, 16.0, MAT.cobble, 0, 0.02, 1.0);
  // Stone hospitium hall
  addBox(g, 13.6, 6.2, 9.4, MAT.stoneLight, 0, 0.3, -1.6);
  addGableRoof(g, 14.2, 4.2, 10.2, MAT.slate, 0, 6.5, -1.6);
  // Roof ventilator turret
  addBox(g, 2.0, 2.2, 2.0, MAT.oakDark, 0, 10.0, -1.6);
  addCone(g, 1.55, 2.4, MAT.slateDark, 0, 12.2, -1.6, 6);
  // Arched entrance porch (+Z)
  addBox(g, 4.6, 4.0, 3.2, MAT.limestone, 0, 0.3, 4.4);
  addGableRoof(g, 3.4, 2.0, 5.0, MAT.slate, 0, 4.3, 4.4, Math.PI / 2);
  addBox(g, 2.0, 2.9, 0.3, MAT.oakDark, 0, 0.3, 6.02);
  // White banner with crisp crimson hospitaller cross
  addBox(g, 2.2, 2.6, 0.14, MAT.white, 0, 6.6, 3.25);
  addBox(g, 1.5, 0.42, 0.18, MAT.crimson, 0, 7.7, 3.26);
  addBox(g, 0.42, 1.5, 0.18, MAT.crimson, 0, 7.16, 3.26);
  // Warm windows & medicinal herb beds
  for (const wx of [-4.4, 4.4]) {
    addBox(g, 1.6, 2.0, 0.22, MAT.warmGlow, wx, 2.6, 3.15);
    addBox(g, 3.4, 0.5, 2.6, MAT.foliage, wx * 1.35, 0.3, 6.2);
  }
  return g;
}

/** 13. Bucket-Brigade Bellhouse (fire_station / fire_hq). */
function buildWatchFirehouse() {
  const g = new THREE.Group();
  g.name = 'med-watch-firehouse';
  addBox(g, 20.0, 0.3, 20.0, MAT.cobble, 0, 0, 0);
  // Heavy timber firehouse hall
  addBox(g, 12.6, 5.4, 10.0, MAT.oak, -1.2, 0.3, -1.0);
  addGableRoof(g, 13.4, 3.8, 10.8, MAT.tileRed, -1.2, 5.7, -1.0);
  // Double cart bay doors
  addBox(g, 3.4, 3.6, 0.3, MAT.oakDark, -3.6, 0.3, 4.05);
  addBox(g, 3.4, 3.6, 0.3, MAT.oakDark, 1.2, 0.3, 4.05);
  // Tall timber lookout belfry on right
  addBox(g, 4.2, 10.2, 4.2, MAT.oakDark, 6.2, 0.3, -0.5);
  // Open belfry posts & hanging brass alarm bell
  for (const [bx, bz] of [[4.5, -2.2], [7.9, -2.2], [4.5, 1.2], [7.9, 1.2]]) {
    addBox(g, 0.35, 2.8, 0.35, MAT.oakDark, bx, 10.5, bz);
  }
  addCone(g, 0.72, 1.25, MAT.gold, 6.2, 11.2, -0.5, 10); // brass alarm bell
  addCone(g, 3.2, 3.4, MAT.slateDark, 6.2, 13.3, -0.5, 4).rotation.y = Math.PI / 4;
  // Leather bucket rack & water casks
  addBox(g, 4.4, 1.8, 0.45, MAT.oakDark, 6.2, 0.3, 4.8);
  for (const bx of [4.6, 5.6, 6.6, 7.6]) {
    addCyl(g, 0.28, 0.22, 0.55, MAT.crimson, bx, 1.15, 5.05, 8);
  }
  addBarrel(g, -6.2, 0.3, 5.4, 1.15);
  addBarrel(g, -4.8, 0.3, 5.8, 1.15);
  return g;
}

/** 14. Cathedral Choir School (edu_elementary / edu_university). */
function buildCathedralSchool() {
  const g = new THREE.Group();
  g.name = 'med-cathedral-school';
  addBox(g, 22.0, 0.3, 22.0, MAT.grass, 0, 0, 0);
  addBox(g, 18.0, 0.32, 16.0, MAT.cobble, 0, 0.02, 0);
  // Collegiate stone hall & library
  addBox(g, 15.6, 6.8, 9.6, MAT.stoneLight, 0, 0.3, -1.0);
  addGableRoof(g, 16.2, 4.6, 10.4, MAT.slate, 0, 7.1, -1.0);
  // Stone buttresses + tall lancet windows
  for (const bx of [-6.8, -2.3, 2.3, 6.8]) {
    addBox(g, 0.9, 6.4, 1.0, MAT.stoneDark, bx, 0.3, 4.1);
  }
  for (const wx of [-4.5, 0, 4.5]) {
    addBox(g, 1.45, 3.2, 0.24, MAT.warmGlow, wx, 2.6, 3.85);
  }
  // Roof lantern spire
  addCyl(g, 1.1, 1.1, 2.4, MAT.oakDark, 0, 10.8, -1.0, 8);
  addCone(g, 1.25, 3.4, MAT.slateDark, 0, 13.2, -1.0, 8);
  addCyl(g, 0.08, 0.1, 1.4, MAT.gold, 0, 16.5, -1.0, 6);
  addTree(g, -8.4, 0.3, 6.6, 1.2);
  addTree(g, 8.4, 0.3, 6.6, 1.15);
  return g;
}

/** 15. Stone Conduit Tower & Covered Village Wellhead (waterworksModels.tower & pump). */
function buildStoneWellTower() {
  const g = new THREE.Group();
  g.name = 'med-stone-well-tower';
  addBox(g, 16.0, 0.3, 16.0, MAT.cobble, 0, 0, 0);
  // Circular Medieval Stone Conduit Tower
  addCyl(g, 2.8, 3.2, 10.8, MAT.limestone, -2.6, 0.3, -1.8, 14);
  addCyl(g, 3.15, 2.85, 0.75, MAT.stoneDark, -2.6, 10.8, -1.8, 14);
  addCone(g, 3.3, 4.4, MAT.slate, -2.6, 11.55, -1.8, 14);
  addCyl(g, 0.12, 0.14, 1.6, MAT.gold, -2.6, 15.9, -1.8, 6);
  // Covered Village Wellhead beside tower
  addCyl(g, 1.75, 1.85, 1.4, MAT.stoneDark, 3.4, 0.3, 2.4, 12);
  addCyl(g, 1.4, 1.4, 0.3, MAT.water, 3.4, 1.25, 2.4, 12);
  // Timber A-frame winch posts & gable roof
  addBox(g, 0.32, 3.4, 0.32, MAT.oakDark, 1.85, 1.4, 2.4);
  addBox(g, 0.32, 3.4, 0.32, MAT.oakDark, 4.95, 1.4, 2.4);
  addCyl(g, 0.12, 0.12, 3.4, MAT.oak, 3.4, 3.1, 2.4, 8).rotation.z = Math.PI / 2;
  addCyl(g, 0.38, 0.32, 0.65, MAT.oakLight, 3.4, 1.9, 2.4, 8); // hanging bucket
  addGableRoof(g, 3.8, 1.8, 3.4, MAT.thatch, 3.4, 4.6, 2.4);
  // Stone watering trough & barrels
  addBox(g, 3.2, 0.9, 1.3, MAT.stoneDark, -2.4, 0.3, 4.4);
  addBox(g, 2.7, 0.25, 0.9, MAT.water, -2.4, 1.0, 4.4);
  addBarrel(g, 5.4, 0.3, -1.4, 1.0);
  return g;
}

/** 16. Jousting Tilt-Yard & Festival Green (park). */
function buildTournamentGreen() {
  const g = new THREE.Group();
  g.name = 'med-tournament-green';
  addBox(g, 24.0, 0.25, 24.0, MAT.grass, 0, 0, 0);
  // Sandy jousting tilt-lane across center
  addBox(g, 19.6, 0.28, 7.2, MAT.plasterWarm, 0, 0.02, 2.6);
  // Central wooden jousting tilt barrier fence
  addBox(g, 15.0, 1.35, 0.36, MAT.oak, 0, 0.3, 2.6);
  for (const px of [-7.2, -3.6, 0, 3.6, 7.2]) {
    addBox(g, 0.32, 1.7, 0.45, MAT.oakDark, px, 0.3, 2.6);
  }
  // Royal Crimson & Gold Striped Pavilion Tent (north side)
  addCyl(g, 3.4, 3.5, 3.8, MAT.crimson, -3.6, 0.25, -5.8, 12);
  addCyl(g, 3.46, 3.56, 0.75, MAT.gold, -3.6, 3.3, -5.8, 12);
  addCone(g, 3.85, 3.6, MAT.crimson, -3.6, 4.05, -5.8, 12);
  addBanner(g, -3.6, 7.4, -5.8, MAT.gold, 2.6);
  // Second cobalt knight's pavilion
  addCyl(g, 2.5, 2.6, 3.2, MAT.cobalt, 4.6, 0.25, -6.2, 10);
  addCone(g, 2.85, 2.8, MAT.linen, 4.6, 3.45, -6.2, 10);
  addBanner(g, 4.6, 6.0, -6.2, MAT.cobalt, 2.2);
  // Four corner festival pennant poles
  addBanner(g, -9.8, 0.25, 8.8, MAT.crimson, 5.2);
  addBanner(g, 9.8, 0.25, 8.8, MAT.cobalt, 5.2);
  addBanner(g, -9.8, 0.25, -9.2, MAT.gold, 5.2);
  addBanner(g, 9.8, 0.25, -9.2, MAT.crimson, 5.2);
  addTree(g, -9.6, 0.25, -2.0, 1.25);
  addTree(g, 9.6, 0.25, -2.0, 1.2);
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
// PERIOD VEHICLES (5 — nose +X, grounded at Y=0)
// ---------------------------------------------------------------------------

/** 17. Medieval Ox Cart (heavy two-wheeled cart loaded with grain sacks). */
function buildOxCart() {
  const g = new THREE.Group();
  g.name = 'med-ox-cart';
  addSpokedWheel(g, 0.72, 0.14, -0.35, -0.92);
  addSpokedWheel(g, 0.72, 0.14, -0.35, 0.92);
  // Heavy oak bed & slatted sides
  addBox(g, 2.8, 0.22, 1.62, MAT.oakDark, -0.35, 0.72, 0);
  addBox(g, 2.8, 0.65, 0.14, MAT.oak, -0.35, 0.94, -0.76);
  addBox(g, 2.8, 0.65, 0.14, MAT.oak, -0.35, 0.94, 0.76);
  addBox(g, 0.14, 0.65, 1.62, MAT.oak, -1.7, 0.94, 0);
  // Forward pulling shafts & yoke (+X)
  addBox(g, 1.6, 0.12, 0.12, MAT.oakDark, 1.7, 0.76, -0.42);
  addBox(g, 1.6, 0.12, 0.12, MAT.oakDark, 1.7, 0.76, 0.42);
  addBox(g, 0.16, 0.18, 1.35, MAT.oak, 2.35, 0.78, 0);
  // Plump linen grain sacks
  addBox(g, 1.05, 0.65, 0.65, MAT.linen, -0.95, 0.94, -0.32);
  addBox(g, 1.05, 0.65, 0.65, MAT.plasterWarm, -0.95, 0.94, 0.34);
  addBox(g, 1.0, 0.62, 0.65, MAT.linen, 0.15, 0.94, 0.0);
  addBox(g, 0.95, 0.55, 0.65, MAT.thatch, -0.45, 1.56, 0.02);
  // Single ox between the twin shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.75, s: 1.0, coat: DRAFT.ox, shaftFrom: 2.4, shaftY: 0.76, spread: 0.42, wood: MAT.oakDark });
  return g;
}

/** 18. Gilded Noble Carriage (hasLights: true). */
function buildNobleCarriage() {
  const g = new THREE.Group();
  g.name = 'med-noble-carriage';
  addSpokedWheel(g, 0.76, 0.12, -1.3, -0.92);
  addSpokedWheel(g, 0.76, 0.12, -1.3, 0.92);
  addSpokedWheel(g, 0.56, 0.12, 1.25, -0.9);
  addSpokedWheel(g, 0.56, 0.12, 1.25, 0.9);
  // Undercarriage chassis
  addBox(g, 3.2, 0.18, 1.4, MAT.oakDark, 0, 0.65, 0);
  // Ornate crimson & gilded royal cabin
  addBox(g, 2.3, 1.55, 1.66, MAT.crimson, -0.15, 0.85, 0);
  addBox(g, 2.38, 0.2, 1.72, MAT.gold, -0.15, 1.45, 0);
  addBox(g, 1.5, 0.62, 1.7, MAT.warmGlow, -0.15, 1.68, 0);
  // Arched gilded roof crown
  addBox(g, 2.48, 0.24, 1.76, MAT.oakDark, -0.15, 2.4, 0);
  addBox(g, 1.9, 0.22, 1.35, MAT.gold, -0.15, 2.64, 0);
  // Coachman's driver box (+X)
  addBox(g, 0.78, 0.72, 1.42, MAT.oakDark, 1.45, 1.35, 0);
  // Twin glowing brass coach lanterns (+X)
  addBox(g, 0.24, 0.34, 0.24, MAT.warmGlow, 1.62, 1.92, -0.78);
  addBox(g, 0.24, 0.34, 0.24, MAT.warmGlow, 1.62, 1.92, 0.78);
  // Pair of carriage horses with central pole, doubletree, traces & harness
  addYokedPair(g, { kind: 'horse', x: 3.45, spread: 0.46, s: 1.0, tongueFrom: 1.6, tongueY: 0.66, wood: MAT.oakDark, yokeMat: MAT.oak, coats: [DRAFT.black, DRAFT.black] });
  return g;
}

/** 19. Timber Hay Wagon (four-wheeled farm wagon piled with golden hay). */
function buildHayWagon() {
  const g = new THREE.Group();
  g.name = 'med-hay-wagon';
  addSpokedWheel(g, 0.64, 0.12, -1.35, -0.9);
  addSpokedWheel(g, 0.64, 0.12, -1.35, 0.9);
  addSpokedWheel(g, 0.54, 0.12, 1.35, -0.9);
  addSpokedWheel(g, 0.54, 0.12, 1.35, 0.9);
  addBox(g, 3.6, 0.22, 1.56, MAT.oakDark, 0, 0.62, 0);
  // Side wooden raves
  addBox(g, 3.6, 0.45, 0.12, MAT.oak, 0, 0.84, -0.76);
  addBox(g, 3.6, 0.45, 0.12, MAT.oak, 0, 0.84, 0.76);
  // Tall piled golden hay load
  addBox(g, 3.2, 1.15, 1.72, MAT.thatch, -0.1, 0.88, 0);
  addBox(g, 2.6, 0.75, 1.45, MAT.thatchDark, -0.15, 2.0, 0);
  // Driver seat (+X)
  addBox(g, 0.45, 0.4, 1.3, MAT.oakDark, 1.55, 0.88, 0);
  // Pair of oxen under a timber neck yoke, pulled by the wagon tongue
  addYokedPair(g, { kind: 'ox', x: 3.55, spread: 0.52, s: 1.0, tongueFrom: 1.8, tongueY: 0.64, wood: MAT.oakDark, yokeMat: MAT.oak, coats: [DRAFT.ox, DRAFT.oxDark] });
  return g;
}

/** 20. Town Watch Patrol Cart (serviceRole: police, hasLights: true). */
function buildWatchPatrolCart() {
  const g = new THREE.Group();
  g.name = 'med-watch-patrol-cart';
  addSpokedWheel(g, 0.62, 0.12, -1.15, -0.88);
  addSpokedWheel(g, 0.62, 0.12, -1.15, 0.88);
  addSpokedWheel(g, 0.54, 0.12, 1.15, -0.88);
  addSpokedWheel(g, 0.54, 0.12, 1.15, 0.88);
  // Armored iron-bound timber wagon body
  addBox(g, 3.1, 0.22, 1.58, MAT.oakDark, 0, 0.62, 0);
  addBox(g, 2.4, 1.25, 1.56, MAT.oakDark, -0.25, 0.84, 0);
  addBox(g, 2.46, 0.16, 1.62, MAT.iron, -0.25, 1.92, 0);
  // Cobalt & gold heraldic shields on both flanks
  for (const sz of [-0.82, 0.82]) {
    addBox(g, 0.75, 0.88, 0.12, MAT.cobalt, -0.25, 1.05, sz);
    addBox(g, 0.16, 0.9, 0.14, MAT.gold, -0.25, 1.05, sz);
  }
  // Driver bench + twin glowing patrol lanterns (+X)
  addBox(g, 0.55, 0.55, 1.44, MAT.oak, 1.22, 0.84, 0);
  addBox(g, 0.22, 0.3, 0.22, MAT.warmGlow, 1.48, 1.55, -0.72);
  addBox(g, 0.22, 0.3, 0.22, MAT.warmGlow, 1.48, 1.55, 0.72);
  // Single patrol horse between twin shafts, with harness
  addShaftAnimal(g, { kind: 'horse', x: 3.15, s: 1.0, coat: DRAFT.bay, shaftFrom: 1.5, shaftY: 0.84, wood: MAT.oakDark });
  return g;
}

/** 21. Fire Water-Barrel Cart (serviceRole: fire, hasLights: false). */
function buildWaterBarrelCart() {
  const g = new THREE.Group();
  g.name = 'med-water-barrel-cart';
  addSpokedWheel(g, 0.62, 0.12, -1.2, -0.9);
  addSpokedWheel(g, 0.62, 0.12, -1.2, 0.9);
  addSpokedWheel(g, 0.52, 0.12, 1.2, -0.9);
  addSpokedWheel(g, 0.52, 0.12, 1.2, 0.9);
  // Crimson-trimmed heavy frame
  addBox(g, 3.4, 0.24, 1.62, MAT.crimson, 0, 0.62, 0);
  // Twin iron-banded oak water casks
  for (const cx of [-0.75, 0.45]) {
    const cask = addCyl(g, 0.56, 0.56, 1.15, MAT.oak, cx, 1.42, 0, 12);
    cask.rotation.x = Math.PI / 2;
    cask.position.set(cx, 1.42, 0);
    const band = addCyl(g, 0.59, 0.59, 0.12, MAT.iron, cx, 1.42, 0, 12);
    band.rotation.x = Math.PI / 2;
    band.position.set(cx, 1.42, 0);
  }
  // Driver seat & brass fire bell (+X)
  addBox(g, 0.5, 0.5, 1.38, MAT.oakDark, 1.35, 0.86, 0);
  addCone(g, 0.2, 0.28, MAT.gold, 1.42, 1.42, 0, 8);
  // Single ox between twin shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.3, s: 1.0, coat: DRAFT.oxRed, shaftFrom: 1.65, shaftY: 0.84, wood: MAT.oakDark });
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y=0)
// ---------------------------------------------------------------------------

/** 22. Hanseatic Medieval Cog (roles: ferry, yacht, superyacht — bow +X). */
function buildMedievalCog() {
  const g = new THREE.Group();
  g.name = 'med-medieval-cog';
  // Clinker-built oak hull
  addBox(g, 11.4, 2.2, 4.8, MAT.oak, 0, 0, 0);
  addBox(g, 11.8, 0.35, 5.0, MAT.oakDark, 0, 1.95, 0);
  // Tapered bow (+X) & stern (-X)
  const bow = new THREE.Mesh(
    new THREE.ConeGeometry(2.4, 3.2, 4).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2),
    MAT.oak,
  );
  bow.position.set(7.3, 1.1, 0);
  g.add(bow);
  // High crenellated Forecastle (+X) & Sterncastle (-X)
  addBox(g, 3.2, 2.2, 4.4, MAT.oakDark, 4.4, 2.2, 0);
  addBattlements(g, 4.4, 4.4, 0, 3.2, 4.4, 0.45, 1.1, MAT.oak);
  addBox(g, 3.8, 2.8, 4.8, MAT.oakDark, -4.4, 2.2, 0);
  addBattlements(g, -4.4, 5.0, 0, 3.8, 4.8, 0.5, 1.1, MAT.oak);
  // Tall single central mast + crow's nest
  addCyl(g, 0.22, 0.32, 11.8, MAT.oakDark, 0.2, 2.0, 0, 8);
  addCyl(g, 0.72, 0.56, 0.9, MAT.oak, 0.2, 11.2, 0, 8); // crow's nest
  // Yardarm & billowing crimson-and-linen striped square sail
  const yard = addCyl(g, 0.14, 0.14, 7.6, MAT.oakDark, 0.55, 10.2, 0, 8);
  yard.rotation.x = Math.PI / 2;
  yard.position.set(0.55, 10.2, 0);
  addBox(g, 0.22, 5.6, 6.8, MAT.linen, 0.55, 4.6, 0);
  for (const sz of [-2.2, 0, 2.2]) {
    addBox(g, 0.26, 5.6, 1.1, MAT.crimson, 0.58, 4.6, sz);
  }
  // Masthead heraldic pennant
  addBox(g, 2.2, 0.55, 0.08, MAT.crimson, -0.9, 13.1, 0);
  return g;
}

/** 23. Medieval River Cargo Barge (roles: cargo, fishing, sailboat — bow +X). */
function buildRiverBarge() {
  const g = new THREE.Group();
  g.name = 'med-river-barge';
  // Wide oak river hull
  addBox(g, 10.4, 1.1, 3.6, MAT.oak, 0, 0, 0);
  addBox(g, 10.6, 0.26, 3.7, MAT.oakDark, 0, 0.95, 0);
  const bow = addBox(g, 1.8, 0.85, 3.5, MAT.oak, 5.7, 0.2, 0);
  bow.rotation.z = 0.26;
  // Wine casks & tied linen wool bales
  addBarrel(g, 2.6, 1.05, -0.7, 1.05);
  addBarrel(g, 2.6, 1.05, 0.65, 1.05);
  addBarrel(g, 1.2, 1.05, 0.0, 1.05);
  addBox(g, 2.2, 1.25, 2.2, MAT.linen, -1.6, 1.05, 0);
  addBox(g, 2.25, 0.16, 2.25, MAT.oakDark, -1.6, 1.6, 0);
  // Rear steering sweep oar (-X)
  const sweep = addCyl(g, 0.08, 0.1, 4.2, MAT.oakDark, -5.6, 1.2, 0, 8);
  sweep.rotation.z = 1.18;
  sweep.position.set(-6.0, 1.15, 0);
  return g;
}

// ---------------------------------------------------------------------------
// STREET FURNITURE (1 — grounded at Y=0)
// ---------------------------------------------------------------------------

/** 24. Wrought-Iron Medieval Torch / Brazier Street Lamp. */
function buildMedievalTorchLamp() {
  const g = new THREE.Group();
  g.name = 'med-torch-lamp';
  // Cobblestone plinth
  addCyl(g, 0.34, 0.42, 0.45, MAT.stoneDark, 0, 0, 0, 8);
  // Wrought-iron post & scroll bracket
  addCyl(g, 0.08, 0.11, 3.5, MAT.iron, 0, 0.45, 0, 8);
  addBox(g, 0.88, 0.09, 0.09, MAT.iron, 0.36, 3.65, 0);
  addBox(g, 0.48, 0.08, 0.08, MAT.iron, 0.22, 3.35, 0).rotation.z = 0.65;
  // Hanging iron lantern cage with glowing amber fire brazier
  addBox(g, 0.38, 0.08, 0.38, MAT.iron, 0.72, 3.04, 0);
  addBox(g, 0.3, 0.48, 0.3, MAT.warmGlow, 0.72, 3.12, 0);
  addCone(g, 0.32, 0.28, MAT.iron, 0.72, 3.6, 0, 4).rotation.y = Math.PI / 4;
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
  await exportGlb(buildThatchedCottage(), 'thatched-cottage.glb');
  await exportGlb(buildHalfTimberHouse(), 'half-timber-house.glb');
  await exportGlb(buildMerchantGuildhouse(), 'merchant-guildhouse.glb');
  await exportGlb(buildStoneManor(), 'stone-manor.glb');
  // Civic, Landmark, Waterworks & Park (12)
  await exportGlb(buildStoneKeepCastle(), 'stone-keep-castle.glb');
  await exportGlb(buildGothicCathedral(), 'gothic-cathedral.glb');
  await exportGlb(buildGuildMarketHall(), 'guild-market-hall.glb');
  await exportGlb(buildWatchGatehouse(), 'watch-gatehouse.glb');
  await exportGlb(buildMedievalTavern(), 'medieval-tavern.glb');
  await exportGlb(buildRoyalCourthouse(), 'royal-courthouse.glb');
  await exportGlb(buildMedievalAbbey(), 'medieval-abbey.glb');
  await exportGlb(buildInfirmaryHospitium(), 'infirmary-hospitium.glb');
  await exportGlb(buildWatchFirehouse(), 'watch-firehouse.glb');
  await exportGlb(buildCathedralSchool(), 'cathedral-school.glb');
  await exportGlb(buildStoneWellTower(), 'stone-well-tower.glb');
  await exportGlb(buildTournamentGreen(), 'tournament-green.glb');
  // Vehicles (5)
  await exportGlb(buildOxCart(), 'ox-cart.glb');
  await exportGlb(buildNobleCarriage(), 'noble-carriage.glb');
  await exportGlb(buildHayWagon(), 'hay-wagon.glb');
  await exportGlb(buildWatchPatrolCart(), 'watch-patrol-cart.glb');
  await exportGlb(buildWaterBarrelCart(), 'water-barrel-cart.glb');
  // Maritime Vessels (2)
  await exportGlb(buildMedievalCog(), 'medieval-cog.glb');
  await exportGlb(buildRiverBarge(), 'river-barge.glb');
  // Street Furniture (1)
  await exportGlb(buildMedievalTorchLamp(), 'medieval-torch-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
