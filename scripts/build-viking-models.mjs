#!/usr/bin/env node
// Builds the 24 low-poly GLB models for the Viking Norse Coast (900) culture DLC.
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

const OUT_DIR = path.resolve('dlc/viking-norse/models');

const MAT = {
  pine: new THREE.MeshStandardMaterial({ color: 0x8a6842, roughness: 0.9, metalness: 0.02 }),
  pineLight: new THREE.MeshStandardMaterial({ color: 0xa9855a, roughness: 0.88, metalness: 0.02 }),
  pineDark: new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.9, metalness: 0.02 }),
  tar: new THREE.MeshStandardMaterial({ color: 0x2c231c, roughness: 0.62, metalness: 0.06 }),
  tarBrown: new THREE.MeshStandardMaterial({ color: 0x3e2f22, roughness: 0.7, metalness: 0.05 }),
  turf: new THREE.MeshStandardMaterial({ color: 0x5b7639, roughness: 0.97, metalness: 0.0 }),
  turfDark: new THREE.MeshStandardMaterial({ color: 0x465f2d, roughness: 0.97, metalness: 0.0 }),
  grass: new THREE.MeshStandardMaterial({ color: 0x627f45, roughness: 0.96, metalness: 0.0 }),
  earth: new THREE.MeshStandardMaterial({ color: 0x7a684c, roughness: 0.96, metalness: 0.0 }),
  slate: new THREE.MeshStandardMaterial({ color: 0x4c5762, roughness: 0.9, metalness: 0.04 }),
  slateDark: new THREE.MeshStandardMaterial({ color: 0x39424b, roughness: 0.9, metalness: 0.04 }),
  stone: new THREE.MeshStandardMaterial({ color: 0x8b877d, roughness: 0.94, metalness: 0.02 }),
  stoneDark: new THREE.MeshStandardMaterial({ color: 0x66635c, roughness: 0.94, metalness: 0.02 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x2e3033, roughness: 0.48, metalness: 0.74 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0x9e2b27, roughness: 0.78, metalness: 0.03 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x2c4f80, roughness: 0.78, metalness: 0.03 }),
  ochre: new THREE.MeshStandardMaterial({ color: 0xc08a34, roughness: 0.82, metalness: 0.02 }),
  white: new THREE.MeshStandardMaterial({ color: 0xeee6d2, roughness: 0.86, metalness: 0.0 }),
  linen: new THREE.MeshStandardMaterial({ color: 0xdccfb2, roughness: 0.9, metalness: 0.0 }),
  fur: new THREE.MeshStandardMaterial({ color: 0x6b5642, roughness: 0.95, metalness: 0.0 }),
  pineNeedles: new THREE.MeshStandardMaterial({ color: 0x27462c, roughness: 0.92, metalness: 0.0 }),
  pineNeedlesLight: new THREE.MeshStandardMaterial({ color: 0x335a36, roughness: 0.92, metalness: 0.0 }),
  water: new THREE.MeshStandardMaterial({ color: 0x2f5f78, roughness: 0.2, metalness: 0.18 }),
  ember: new THREE.MeshStandardMaterial({
    color: 0xffb347,
    emissive: new THREE.Color(0xff6a12),
    emissiveIntensity: 1.1,
    roughness: 0.4,
    metalness: 0.02,
  }),
  warmGlow: new THREE.MeshStandardMaterial({
    color: 0xffcf78,
    emissive: new THREE.Color(0xff9424),
    emissiveIntensity: 0.9,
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

/** Triangular gable roof: ridge runs along X, span along Z. */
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

/**
 * Bowed longhouse roof: ridge runs along X. The profile is a shallow arch that
 * flares at the eaves, like the curved roof of a Norse hall.
 */
function addBowedRoof(g, length, span, height, mat, x = 0, y = 0, z = 0, thickness = 0.45) {
  const s = span / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-s, 0);
  shape.quadraticCurveTo(-s * 0.92, height * 0.98, 0, height);
  shape.quadraticCurveTo(s * 0.92, height * 0.98, s, 0);
  shape.lineTo(s - thickness * 0.6, -thickness * 0.2);
  shape.quadraticCurveTo(s * 0.86, height * 0.98 - thickness, 0, height - thickness);
  shape.quadraticCurveTo(-s * 0.86, height * 0.98 - thickness, -s + thickness * 0.6, -thickness * 0.2);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, curveSegments: 10 });
  geo.rotateY(Math.PI / 2);
  geo.translate(-length / 2, 0, 0);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Carved dragon head finial rising from a roof ridge end. dir = +1 / -1 along X. */
function addDragonFinial(g, x, y, z, dir = 1, scale = 1, mat = MAT.tar) {
  const neck = addBox(g, 0.45 * scale, 2.2 * scale, 0.4 * scale, mat, x + dir * 0.3 * scale, y, z);
  neck.rotation.z = -dir * 0.45;
  const head = addBox(g, 1.3 * scale, 0.6 * scale, 0.55 * scale, mat, x + dir * 1.25 * scale, y + 1.75 * scale, z);
  head.rotation.z = dir * 0.15;
  addBox(g, 0.55 * scale, 0.25 * scale, 0.5 * scale, mat, x + dir * 1.95 * scale, y + 1.6 * scale, z); // snout
  const horn = addCone(g, 0.14 * scale, 0.9 * scale, mat, x + dir * 0.95 * scale, y + 2.25 * scale, z, 5);
  horn.rotation.z = dir * 0.6;
  return neck;
}

/** Round painted shield with iron boss, facing +/-Z (or rotated). */
function addShield(g, x, y, z, r, color, rotY = 0) {
  const grp = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.14, 16), color);
  disc.rotation.x = Math.PI / 2;
  grp.add(disc);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.96, 0.06, 6, 18), MAT.iron);
  rim.position.z = 0.06;
  grp.add(rim);
  const boss = new THREE.Mesh(new THREE.SphereGeometry(r * 0.26, 8, 6), MAT.iron);
  boss.position.z = 0.1;
  grp.add(boss);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(r * 1.8, r * 0.22, 0.04), MAT.white);
  stripe.position.z = 0.08;
  stripe.rotation.z = Math.PI / 4;
  grp.add(stripe);
  grp.position.set(x, y, z);
  grp.rotation.y = rotY;
  g.add(grp);
  return grp;
}

function addBarrel(g, x, y, z, scale = 1.0) {
  addCyl(g, 0.38 * scale, 0.38 * scale, 0.95 * scale, MAT.pineDark, x, y, z, 10);
  addCyl(g, 0.405 * scale, 0.405 * scale, 0.09 * scale, MAT.iron, x, y + 0.16 * scale, z, 10);
  addCyl(g, 0.405 * scale, 0.405 * scale, 0.09 * scale, MAT.iron, x, y + 0.7 * scale, z, 10);
}

function addCrate(g, x, y, z, s = 0.9) {
  addBox(g, s, s * 0.85, s, MAT.pineLight, x, y, z);
  addBox(g, s + 0.04, 0.1, s + 0.04, MAT.pineDark, x, y + s * 0.38, z);
}

function addSpokedWheel(g, radius, width, x, z, yOffset = 0) {
  const wheel = new THREE.Group();
  wheel.position.set(x, radius + yOffset, z);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, width * 0.46, 8, 16), MAT.iron);
  wheel.add(rim);
  const felloe = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.9, width * 0.38, 6, 16), MAT.pineDark);
  wheel.add(felloe);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width * 1.4, 8), MAT.pine);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(width * 0.42, radius * 1.8, width * 0.38), MAT.pine);
    spoke.rotation.z = (i * Math.PI) / 6;
    wheel.add(spoke);
  }
  g.add(wheel);
  return wheel;
}

function addPine(g, x, y, z, scale = 1.0) {
  addCyl(g, 0.2 * scale, 0.32 * scale, 2.0 * scale, MAT.tarBrown, x, y, z, 6);
  addCone(g, 1.7 * scale, 2.6 * scale, MAT.pineNeedles, x, y + 1.2 * scale, z, 7);
  addCone(g, 1.35 * scale, 2.4 * scale, MAT.pineNeedlesLight, x, y + 2.6 * scale, z, 7);
  addCone(g, 0.9 * scale, 2.2 * scale, MAT.pineNeedles, x, y + 4.0 * scale, z, 7);
}

/** Standing timber posts along the long sides of a hall (stave construction look). */
function addStavePosts(g, x, y, z, w, d, h, step = 2.4, mat = MAT.tarBrown) {
  const n = Math.max(2, Math.round(w / step));
  for (let i = 0; i <= n; i++) {
    const px = x - w / 2 + (i * w) / n;
    addBox(g, 0.34, h, 0.3, mat, px, y, z + d / 2 + 0.05);
    addBox(g, 0.34, h, 0.3, mat, px, y, z - d / 2 - 0.05);
  }
}

function addDoor(g, x, y, z, w = 1.6, h = 2.6, mat = MAT.tar) {
  addBox(g, w, h, 0.22, mat, x, y, z);
  addBox(g, w + 0.5, 0.3, 0.26, MAT.pineLight, x, y + h, z);
  addBox(g, 0.3, h + 0.3, 0.26, MAT.pineLight, x - w / 2 - 0.15, y, z);
  addBox(g, 0.3, h + 0.3, 0.26, MAT.pineLight, x + w / 2 + 0.15, y, z);
}

function addBannerPole(g, x, y, z, color = MAT.crimson, poleH = 6) {
  addCyl(g, 0.08, 0.1, poleH, MAT.tarBrown, x, y, z, 6);
  addBox(g, 1.5, 0.9, 0.08, color, x + 0.78, y + poleH - 1.1, z);
  addCone(g, 0.16, 0.3, MAT.iron, x, y + poleH, z, 6);
}

function addPalisade(g, cx, cz, w, d, h = 2.6, y = 0) {
  const step = 0.7;
  const nx = Math.round(w / step);
  for (let i = 0; i <= nx; i++) {
    const px = cx - w / 2 + (i * w) / nx;
    for (const pz of [cz - d / 2, cz + d / 2]) {
      const p = addCone(g, 0.3, h, MAT.pineDark, px, y, pz, 5);
      void p;
      addCyl(g, 0.28, 0.3, h - 0.5, MAT.pineDark, px, y, pz, 5);
    }
  }
  const nz = Math.round(d / step);
  for (let i = 1; i < nz; i++) {
    const pz = cz - d / 2 + (i * d) / nz;
    for (const px of [cx - w / 2, cx + w / 2]) {
      addCyl(g, 0.28, 0.3, h - 0.5, MAT.pineDark, px, y, pz, 5);
      addCone(g, 0.3, h, MAT.pineDark, px, y, pz, 5);
    }
  }
}

function pad(g, size, mat = MAT.grass) {
  addBox(g, size, 0.25, size, mat, 0, 0, 0);
}

// ---------------------------------------------------------------------------
// RESIDENTIAL (4)
// ---------------------------------------------------------------------------

/** 1. Turf Cottage (3x3). */
function buildTurfCottage() {
  const g = new THREE.Group();
  g.name = 'norse-turf-cottage';
  pad(g, 19);
  // Dry-stone footing and timber walls
  addBox(g, 10.4, 0.9, 7.8, MAT.stoneDark, -0.6, 0.25, -1.0);
  addBox(g, 10.0, 2.8, 7.4, MAT.pine, -0.6, 1.15, -1.0);
  addStavePosts(g, -0.6, 1.15, -1.0, 10.0, 7.4, 2.8, 2.5);
  // Thick turf gable roof with grassy ridge
  addGableRoof(g, 11.6, 3.4, 9.2, MAT.turf, -0.6, 3.95, -1.0);
  addBox(g, 11.8, 0.4, 0.9, MAT.turfDark, -0.6, 7.15, -1.0);
  // Turf-covered side banks leaning on the walls
  addBox(g, 10.6, 1.6, 1.2, MAT.turfDark, -0.6, 0.25, 3.3);
  addBox(g, 10.6, 1.6, 1.2, MAT.turfDark, -0.6, 0.25, -5.3);
  // Door, glowing window, stone chimney
  addDoor(g, -0.6, 1.15, 2.75, 1.4, 2.3);
  addBox(g, 1.2, 0.9, 0.2, MAT.warmGlow, 2.6, 2.2, 2.75);
  addBox(g, 1.4, 4.6, 1.4, MAT.stone, 4.9, 0.25, -1.4);
  addBarrel(g, -5.0, 0.25, 5.2, 0.9);
  addPine(g, -7.2, 0.25, -5.6, 1.0);
  return g;
}

/** 2. Timber Longhouse (3x3). */
function buildTimberLonghouse() {
  const g = new THREE.Group();
  g.name = 'norse-timber-longhouse';
  pad(g, 19, MAT.earth);
  addBox(g, 16.4, 0.6, 8.4, MAT.stoneDark, 0, 0.25, -0.6);
  // Bowed long walls
  addBox(g, 16.0, 3.4, 8.0, MAT.tarBrown, 0, 0.85, -0.6);
  addStavePosts(g, 0, 0.85, -0.6, 16.0, 8.0, 3.4, 2.0, MAT.tar);
  // Curved turf roof
  addBowedRoof(g, 17.2, 10.2, 4.2, MAT.turf, 0, 4.25, -0.6, 0.6);
  // Smoke louvre on the ridge
  addBox(g, 2.4, 0.9, 1.6, MAT.tar, 0, 8.0, -0.6);
  addBox(g, 2.8, 0.25, 2.0, MAT.tarBrown, 0, 8.9, -0.6);
  // Gable ends with carved posts
  for (const ex of [-8.1, 8.1]) {
    addBox(g, 0.3, 3.6, 0.4, MAT.tar, ex, 4.2, -0.6);
  }
  addDragonFinial(g, -8.4, 7.6, -0.6, -1, 0.7);
  addDragonFinial(g, 8.4, 7.6, -0.6, 1, 0.7);
  // End door and warm openings
  addDoor(g, 0, 0.85, 3.45, 1.6, 2.6);
  addBox(g, 0.9, 0.7, 0.2, MAT.warmGlow, -4.0, 2.2, 3.45);
  addBox(g, 0.9, 0.7, 0.2, MAT.warmGlow, 4.0, 2.2, 3.45);
  addShield(g, 2.2, 2.4, 3.55, 0.7, MAT.crimson);
  return g;
}

/** 3. Craftsman Hall (3x3). */
function buildCraftsmanHall() {
  const g = new THREE.Group();
  g.name = 'norse-craftsman-hall';
  pad(g, 19, MAT.earth);
  addBox(g, 11.6, 0.5, 9.0, MAT.stoneDark, -0.8, 0.25, -1.2);
  addBox(g, 11.2, 3.8, 8.6, MAT.pineLight, -0.8, 0.75, -1.2);
  addStavePosts(g, -0.8, 0.75, -1.2, 11.2, 8.6, 3.8, 2.2);
  // Shingled gable roof
  addGableRoof(g, 12.8, 4.0, 10.2, MAT.tarBrown, -0.8, 4.55, -1.2);
  addBox(g, 13.0, 0.3, 0.5, MAT.tar, -0.8, 8.45, -1.2);
  // Carved porch on +Z
  addBox(g, 5.0, 0.3, 2.6, MAT.pine, -0.8, 0.25, 4.2);
  for (const px of [-3.0, 1.4]) {
    addCyl(g, 0.22, 0.26, 3.4, MAT.tarBrown, px, 0.55, 5.2, 8);
  }
  addGableRoof(g, 5.6, 1.4, 3.2, MAT.tar, -0.8, 3.95, 4.4);
  addDoor(g, -0.8, 0.75, 3.15, 1.6, 2.7);
  // Tool rack and workbench
  addBox(g, 3.2, 0.2, 0.9, MAT.pineDark, 5.6, 1.1, 3.6);
  for (const tx of [4.6, 5.6, 6.6]) addBox(g, 0.12, 1.6, 0.12, MAT.pine, tx, 1.3, 3.6);
  addBox(g, 0.5, 0.3, 0.3, MAT.iron, 4.6, 2.8, 3.6);
  addBarrel(g, 6.4, 0.25, -4.8, 1.0);
  addCrate(g, -6.6, 0.25, 4.6, 1.1);
  addBox(g, 1.3, 1.0, 0.18, MAT.warmGlow, 3.2, 2.2, 3.15);
  return g;
}

/** 4. Hersir's Stead (4x4). */
function buildHersirStead() {
  const g = new THREE.Group();
  g.name = 'norse-hersir-stead';
  pad(g, 25, MAT.grass);
  addPalisade(g, 0, 0, 23, 23, 2.4, 0.25);
  // Main hall
  addBox(g, 15.0, 0.6, 8.6, MAT.stoneDark, -1.5, 0.25, -3.5);
  addBox(g, 14.6, 4.2, 8.2, MAT.pine, -1.5, 0.85, -3.5);
  addStavePosts(g, -1.5, 0.85, -3.5, 14.6, 8.2, 4.2, 2.1, MAT.tarBrown);
  addGableRoof(g, 16.2, 4.6, 10.0, MAT.tarBrown, -1.5, 5.05, -3.5);
  addDragonFinial(g, -9.4, 9.3, -3.5, -1, 0.8);
  addDragonFinial(g, 6.4, 9.3, -3.5, 1, 0.8);
  addDoor(g, -1.5, 0.85, 0.65, 1.8, 3.0);
  addBox(g, 1.1, 0.9, 0.2, MAT.warmGlow, -5.5, 2.6, 0.65);
  addBox(g, 1.1, 0.9, 0.2, MAT.warmGlow, 2.5, 2.6, 0.65);
  addShield(g, -3.6, 3.0, 0.72, 0.75, MAT.blue);
  addShield(g, 0.6, 3.0, 0.72, 0.75, MAT.crimson);
  // Storehouse on stilts
  for (const [sx, sz] of [[6.5, 5.0], [9.5, 5.0], [6.5, 8.4], [9.5, 8.4]]) {
    addCyl(g, 0.22, 0.26, 1.6, MAT.tarBrown, sx, 0.25, sz, 6);
  }
  addBox(g, 4.4, 2.8, 4.6, MAT.pineDark, 8.0, 1.85, 6.7);
  addGableRoof(g, 5.2, 1.8, 5.4, MAT.turf, 8.0, 4.65, 6.7);
  addBox(g, 0.9, 1.6, 0.15, MAT.tar, 8.0, 1.85, 9.05);
  // Yard details
  addBarrel(g, -8.5, 0.25, 6.0, 1.0);
  addBarrel(g, -7.4, 0.25, 6.8, 1.0);
  addBannerPole(g, -9.5, 0.25, 9.0, MAT.crimson, 6.5);
  return g;
}

// ---------------------------------------------------------------------------
// CIVIC, LANDMARK, WATERWORKS & PARK (12)
// ---------------------------------------------------------------------------

/** 5. Jarl's Great Hall (gov_city_hall). */
function buildJarlGreatHall() {
  const g = new THREE.Group();
  g.name = 'norse-jarl-great-hall';
  pad(g, 30, MAT.earth);
  // Raised stone terrace
  addBox(g, 26.0, 0.8, 15.0, MAT.stoneDark, 0, 0.25, -1.0);
  addBox(g, 24.0, 0.5, 13.0, MAT.stone, 0, 1.05, -1.0);
  // Long bowed hall
  addBox(g, 23.0, 5.2, 11.0, MAT.tarBrown, 0, 1.55, -1.0);
  addStavePosts(g, 0, 1.55, -1.0, 23.0, 11.0, 5.2, 2.3, MAT.tar);
  // Sweeping curved roof, shingled dark with turf ridge band
  addBowedRoof(g, 25.0, 14.6, 6.4, MAT.tarBrown, 0, 6.75, -1.0, 0.8);
  addBox(g, 25.2, 0.5, 1.4, MAT.turfDark, 0, 12.75, -1.0);
  // Carved dragon ridge finials at both ends
  addDragonFinial(g, -12.4, 12.4, -1.0, -1, 1.25);
  addDragonFinial(g, 12.4, 12.4, -1.0, 1, 1.25);
  // Grand carved doorway with porch posts
  addDoor(g, 0, 1.55, 4.6, 2.6, 4.0, MAT.tar);
  for (const px of [-2.4, 2.4]) {
    addCyl(g, 0.32, 0.38, 5.0, MAT.tar, px, 1.55, 5.4, 8);
    addBox(g, 0.7, 0.7, 0.7, MAT.pineLight, px, 6.2, 5.4);
  }
  addGableRoof(g, 6.4, 1.8, 3.0, MAT.tar, 0, 6.75, 5.6);
  // Steps
  addBox(g, 5.0, 0.45, 1.4, MAT.stone, 0, 1.05, 6.6);
  addBox(g, 6.0, 0.45, 1.4, MAT.stone, 0, 0.6, 7.8);
  // Warm windows and shields along the front
  for (const wx of [-8.5, -5.5, 5.5, 8.5]) {
    addBox(g, 1.2, 1.4, 0.2, MAT.warmGlow, wx, 3.4, 4.55);
  }
  for (const [sx, col] of [[-10.0, MAT.crimson], [-3.9, MAT.blue], [3.9, MAT.crimson], [10.0, MAT.blue]]) {
    addShield(g, sx, 4.6, 4.6, 0.95, col);
  }
  // Banners flanking the entrance
  addBannerPole(g, -5.0, 0.25, 10.5, MAT.crimson, 8.0);
  addBannerPole(g, 5.0, 0.25, 10.5, MAT.blue, 8.0);
  // Braziers by the steps
  for (const bx of [-3.6, 3.6]) {
    addCyl(g, 0.12, 0.16, 1.6, MAT.iron, bx, 0.25, 9.0, 6);
    addCyl(g, 0.55, 0.3, 0.45, MAT.iron, bx, 1.85, 9.0, 8);
    addCone(g, 0.38, 0.8, MAT.ember, bx, 2.2, 9.0, 7);
  }
  return g;
}

/** 6. Stave Church (tour_landmark). */
function buildStaveChurch() {
  const g = new THREE.Group();
  g.name = 'norse-stave-church';
  pad(g, 26, MAT.grass);
  // Stone foundation
  addBox(g, 16.0, 0.7, 18.0, MAT.stoneDark, 0, 0.25, -1.0);
  // Lower ambulatory gallery (svalgang) ring
  addBox(g, 15.0, 3.2, 17.0, MAT.tar, 0, 0.95, -1.0);
  addGableRoof(g, 16.4, 2.0, 18.6, MAT.tarBrown, 0, 4.15, -1.0);
  // Main nave tier
  addBox(g, 10.4, 6.0, 12.4, MAT.tar, 0, 4.6, -1.0);
  addGableRoof(g, 11.6, 3.6, 13.6, MAT.tarBrown, 0, 10.6, -1.0);
  // Dragon gable tips on the nave gables (+Z / -Z)
  for (const sz of [5.9, -7.9]) {
    const dir = sz > 0 ? 1 : -1;
    const neck = addBox(g, 0.4, 2.0, 0.4, MAT.tar, 0, 13.6, sz);
    neck.rotation.x = dir * 0.5;
    addBox(g, 0.5, 0.55, 1.2, MAT.tar, 0, 15.2, sz + dir * 0.7);
  }
  // Upper tier and spire
  addBox(g, 6.6, 4.2, 7.6, MAT.tar, 0, 11.4, -1.0);
  addGableRoof(g, 7.6, 2.8, 8.6, MAT.tarBrown, 0, 15.6, -1.0);
  addBox(g, 3.6, 3.0, 3.6, MAT.tar, 0, 16.6, -1.0);
  addCone(g, 3.0, 6.0, MAT.tarBrown, 0, 19.6, -1.0, 4).rotation.y = Math.PI / 4;
  addCyl(g, 0.08, 0.08, 1.6, MAT.iron, 0, 25.6, -1.0, 6);
  addBox(g, 1.0, 0.12, 0.12, MAT.iron, 0, 26.6, -1.0);
  // Carved west portal (+Z)
  addBox(g, 2.2, 3.0, 0.3, MAT.tarBrown, 0, 0.95, 7.55);
  addBox(g, 0.35, 3.2, 0.36, MAT.pineLight, -1.3, 0.95, 7.55);
  addBox(g, 0.35, 3.2, 0.36, MAT.pineLight, 1.3, 0.95, 7.55);
  // Small round windows glowing
  for (const wx of [-3.0, 3.0]) {
    const w = addCyl(g, 0.55, 0.55, 0.2, MAT.warmGlow, wx, 7.6, 5.25, 10);
    w.rotation.x = Math.PI / 2;
    w.position.set(wx, 8.1, 5.25);
  }
  addPine(g, -10.0, 0.25, 8.5, 1.1);
  addPine(g, 10.0, 0.25, -9.0, 1.2);
  return g;
}

/** 7. Mead Hall (art_theater). */
function buildMeadHall() {
  const g = new THREE.Group();
  g.name = 'norse-mead-hall';
  pad(g, 22, MAT.earth);
  addBox(g, 17.0, 0.5, 11.0, MAT.stoneDark, -0.5, 0.25, -1.5);
  addBox(g, 16.6, 4.4, 10.6, MAT.pine, -0.5, 0.75, -1.5);
  addStavePosts(g, -0.5, 0.75, -1.5, 16.6, 10.6, 4.4, 2.1, MAT.tarBrown);
  addBowedRoof(g, 18.0, 13.0, 4.8, MAT.turf, -0.5, 5.15, -1.5, 0.6);
  // Hearth smoke louvre
  addBox(g, 2.6, 1.0, 1.8, MAT.tar, -0.5, 9.4, -1.5);
  // Door with drinking-horn sign
  addDoor(g, -0.5, 0.75, 3.85, 2.0, 3.2);
  addBox(g, 1.2, 0.5, 0.2, MAT.ochre, 2.4, 3.6, 3.9);
  // Warm windows
  for (const wx of [-6.0, -3.6, 2.8, 5.2]) addBox(g, 1.2, 1.1, 0.2, MAT.warmGlow, wx, 2.4, 3.85);
  // Outdoor benches, casks and fire pit
  for (const bz of [6.2, 8.0]) addBox(g, 5.0, 0.5, 0.7, MAT.pineDark, -4.5, 0.25, bz);
  addBarrel(g, 4.5, 0.25, 6.4, 1.1);
  addBarrel(g, 5.6, 0.25, 7.2, 1.1);
  addCyl(g, 1.1, 1.2, 0.4, MAT.stoneDark, 6.0, 0.25, 3.0, 10);
  addCone(g, 0.7, 1.2, MAT.ember, 6.0, 0.6, 3.0, 7);
  addShield(g, -0.5, 6.6, 4.0, 0.9, MAT.crimson);
  return g;
}

/** 8. Skald's Lodge (tour_museum). */
function buildSkaldLodge() {
  const g = new THREE.Group();
  g.name = 'norse-skald-lodge';
  pad(g, 22, MAT.grass);
  addBox(g, 14.0, 0.6, 11.0, MAT.stoneDark, -1.0, 0.25, -1.5);
  addBox(g, 13.6, 4.6, 10.6, MAT.pineLight, -1.0, 0.85, -1.5);
  addStavePosts(g, -1.0, 0.85, -1.5, 13.6, 10.6, 4.6, 2.2, MAT.tarBrown);
  addGableRoof(g, 15.2, 4.4, 12.4, MAT.tarBrown, -1.0, 5.45, -1.5);
  addDragonFinial(g, -8.4, 9.4, -1.5, -1, 0.7);
  addDragonFinial(g, 6.4, 9.4, -1.5, 1, 0.7);
  // Carved saga panels flanking the door
  addDoor(g, -1.0, 0.85, 3.85, 1.8, 3.0);
  for (const px of [-5.0, 3.0]) {
    addBox(g, 2.2, 3.0, 0.22, MAT.pineDark, px, 1.4, 3.85);
    for (let i = 0; i < 3; i++) addBox(g, 1.6, 0.18, 0.1, MAT.ochre, px, 1.9 + i * 0.8, 3.98);
  }
  // Rune stone in the yard
  addBox(g, 1.6, 4.2, 0.7, MAT.slate, 7.6, 0.25, 5.6);
  addCone(g, 1.1, 1.0, MAT.slate, 7.6, 4.45, 5.6, 4).rotation.y = Math.PI / 4;
  addBox(g, 0.16, 2.8, 0.08, MAT.crimson, 7.6, 0.9, 5.98);
  addPine(g, -8.6, 0.25, 6.8, 1.0);
  return g;
}

/** 9. Thing Assembly (tour_stadium) — circular Althing arena. */
function buildThingAssembly() {
  const g = new THREE.Group();
  g.name = 'norse-thing-assembly';
  pad(g, 26, MAT.grass);
  // Stone ring floor
  addCyl(g, 11.5, 11.8, 0.4, MAT.stone, 0, 0.25, 0, 28);
  addCyl(g, 8.6, 8.6, 0.2, MAT.earth, 0, 0.65, 0, 28);
  // Tiered circular timber benches
  for (let tier = 0; tier < 3; tier++) {
    const r = 10.6 - tier * 0.0;
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(r - tier * 0.9, r - tier * 0.9 + 0.2, 0.7, 28, 1, true),
      tier % 2 ? MAT.pineDark : MAT.pine,
    );
    ring.position.y = 0.65 + tier * 0.7 + 0.35;
    g.add(ring);
    const seat = new THREE.Mesh(new THREE.RingGeometry(r - tier * 0.9 - 0.9, r - tier * 0.9, 28), tier % 2 ? MAT.pine : MAT.pineLight);
    seat.rotation.x = -Math.PI / 2;
    seat.position.y = 0.65 + tier * 0.7 + 0.71;
    g.add(seat);
  }
  // Lawspeaker's stone at the centre
  addBox(g, 2.2, 3.6, 1.2, MAT.slate, 0, 0.85, 0);
  addBox(g, 0.18, 2.4, 0.08, MAT.crimson, 0, 1.4, 0.62);
  // Banner ring
  const cols = [MAT.crimson, MAT.blue, MAT.crimson, MAT.ochre, MAT.blue, MAT.crimson, MAT.blue, MAT.ochre];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addBannerPole(g, Math.cos(a) * 12.0, 0.25, Math.sin(a) * 12.0, cols[i], 6.5);
  }
  return g;
}

/** 10. Law Rock Hall (gov_courthouse). */
function buildLawRockHall() {
  const g = new THREE.Group();
  g.name = 'norse-law-rock-hall';
  pad(g, 22, MAT.earth);
  addBox(g, 13.0, 0.6, 10.0, MAT.stoneDark, -2.5, 0.25, -2.0);
  addBox(g, 12.6, 4.8, 9.6, MAT.pine, -2.5, 0.85, -2.0);
  addStavePosts(g, -2.5, 0.85, -2.0, 12.6, 9.6, 4.8, 2.1, MAT.tarBrown);
  addGableRoof(g, 14.0, 4.2, 11.2, MAT.slate, -2.5, 5.65, -2.0);
  addDoor(g, -2.5, 0.85, 2.85, 2.0, 3.2);
  for (const wx of [-6.4, 1.4]) addBox(g, 1.2, 1.2, 0.2, MAT.warmGlow, wx, 2.6, 2.85);
  // Lawspeaker's rock on a stepped stone platform
  addBox(g, 6.0, 0.5, 6.0, MAT.stoneDark, 6.4, 0.25, 5.0);
  addBox(g, 4.6, 0.5, 4.6, MAT.stone, 6.4, 0.75, 5.0);
  addCyl(g, 1.3, 1.8, 4.6, MAT.slate, 6.4, 1.25, 5.0, 7);
  addBox(g, 0.18, 2.6, 0.1, MAT.crimson, 6.4, 2.0, 6.75);
  addShield(g, -2.5, 6.6, 3.0, 0.9, MAT.blue);
  addBannerPole(g, -9.0, 0.25, 7.5, MAT.blue, 6.0);
  return g;
}

/** 11. Huskarl Watchtower (police_station / police_hq). */
function buildHuskarlWatchtower() {
  const g = new THREE.Group();
  g.name = 'norse-huskarl-watchtower';
  pad(g, 20, MAT.earth);
  addPalisade(g, 0, 0, 18, 18, 3.2, 0.25);
  // Guard hut
  addBox(g, 7.0, 3.2, 6.0, MAT.pine, -4.0, 0.25, 3.5);
  addGableRoof(g, 8.0, 2.4, 7.0, MAT.turf, -4.0, 3.45, 3.5);
  addDoor(g, -4.0, 0.25, 6.55, 1.4, 2.3);
  // Timber watchtower on four legs with cross braces
  const tx = 3.0, tz = -2.5;
  for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
    addBox(g, 0.5, 10.5, 0.5, MAT.tarBrown, tx + lx, 0.25, tz + lz);
  }
  for (const yy of [3.6, 7.0]) {
    addBox(g, 4.6, 0.35, 0.3, MAT.pineDark, tx, yy, tz - 2);
    addBox(g, 4.6, 0.35, 0.3, MAT.pineDark, tx, yy, tz + 2);
    addBox(g, 0.3, 0.35, 4.6, MAT.pineDark, tx - 2, yy, tz);
    addBox(g, 0.3, 0.35, 4.6, MAT.pineDark, tx + 2, yy, tz);
  }
  // Ladder
  addBox(g, 0.15, 7.4, 0.15, MAT.pineLight, tx - 0.5, 0.25, tz + 2.4);
  addBox(g, 0.15, 7.4, 0.15, MAT.pineLight, tx + 0.5, 0.25, tz + 2.4);
  for (let i = 0; i < 8; i++) addBox(g, 1.1, 0.12, 0.12, MAT.pineLight, tx, 0.8 + i * 0.85, tz + 2.4);
  // Lookout platform with shield-hung railing
  addBox(g, 6.4, 0.4, 6.4, MAT.pineDark, tx, 10.75, tz);
  for (const [rx, rz, rw, rd] of [[0, -3.0, 6.4, 0.25], [0, 3.0, 6.4, 0.25], [-3.0, 0, 0.25, 6.4], [3.0, 0, 0.25, 6.4]]) {
    addBox(g, rw, 1.3, rd, MAT.pine, tx + rx, 11.15, tz + rz);
  }
  addShield(g, tx, 11.8, tz + 3.2, 0.8, MAT.crimson);
  addShield(g, tx, 11.8, tz - 3.2, 0.8, MAT.blue);
  addShield(g, tx + 3.2, 11.8, tz, 0.8, MAT.ochre, Math.PI / 2);
  addShield(g, tx - 3.2, 11.8, tz, 0.8, MAT.crimson, Math.PI / 2);
  // Roof over the lookout
  for (const [lx, lz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) {
    addBox(g, 0.3, 2.6, 0.3, MAT.tarBrown, tx + lx, 11.15, tz + lz);
  }
  addCone(g, 4.8, 2.8, MAT.tarBrown, tx, 13.75, tz, 4).rotation.y = Math.PI / 4;
  addBannerPole(g, tx, 16.4, tz, MAT.crimson, 3.0);
  // Signal brazier
  addCyl(g, 0.14, 0.18, 1.4, MAT.iron, 5.8, 0.25, 5.6, 6);
  addCyl(g, 0.6, 0.32, 0.5, MAT.iron, 5.8, 1.65, 5.6, 8);
  addCone(g, 0.42, 0.9, MAT.ember, 5.8, 2.05, 5.6, 7);
  return g;
}

/** 12. Bucket-Brigade Shed (fire_station / fire_hq). */
function buildBucketBrigadeShed() {
  const g = new THREE.Group();
  g.name = 'norse-bucket-brigade-shed';
  pad(g, 20, MAT.earth);
  addBox(g, 13.0, 0.5, 10.0, MAT.stoneDark, -1.0, 0.25, -1.5);
  addBox(g, 12.6, 4.2, 9.6, MAT.pine, -1.0, 0.75, -1.5);
  addStavePosts(g, -1.0, 0.75, -1.5, 12.6, 9.6, 4.2, 2.1, MAT.tarBrown);
  addGableRoof(g, 14.0, 3.8, 11.2, MAT.turf, -1.0, 4.95, -1.5);
  // Open front bay
  addBox(g, 5.0, 3.4, 0.25, MAT.tar, -1.0, 0.75, 3.35);
  // Alarm bell on a post
  addCyl(g, 0.14, 0.18, 5.2, MAT.tarBrown, 7.4, 0.25, 5.0, 6);
  addBox(g, 1.8, 0.25, 0.25, MAT.tarBrown, 6.7, 5.1, 5.0);
  addCone(g, 0.55, 0.8, MAT.ochre, 6.1, 4.2, 5.0, 8);
  // Leather bucket rack
  addBox(g, 4.6, 0.2, 0.2, MAT.pineDark, 4.6, 2.4, 7.2);
  addBox(g, 0.2, 2.4, 0.2, MAT.pineDark, 2.4, 0.25, 7.2);
  addBox(g, 0.2, 2.4, 0.2, MAT.pineDark, 6.8, 0.25, 7.2);
  for (const bx of [3.2, 4.2, 5.2, 6.2]) addCyl(g, 0.32, 0.24, 0.7, MAT.fur, bx, 1.6, 7.2, 8);
  // Water casks and fire hooks
  addBarrel(g, -7.2, 0.25, 5.4, 1.2);
  addBarrel(g, -5.8, 0.25, 6.2, 1.2);
  addBox(g, 0.14, 4.4, 0.14, MAT.pineLight, -8.0, 0.25, 2.0).rotation.z = 0.2;
  addBox(g, 0.14, 4.4, 0.14, MAT.pineLight, -7.4, 0.25, 1.4).rotation.z = 0.2;
  return g;
}

/** 13. Healer's Hut (health_hospital / health_clinic). */
function buildHealerHut() {
  const g = new THREE.Group();
  g.name = 'norse-healer-hut';
  pad(g, 20, MAT.grass);
  addBox(g, 11.0, 0.8, 8.6, MAT.stoneDark, -1.5, 0.25, -1.5);
  addBox(g, 10.6, 3.2, 8.2, MAT.pineLight, -1.5, 1.05, -1.5);
  addStavePosts(g, -1.5, 1.05, -1.5, 10.6, 8.2, 3.2, 2.1);
  addGableRoof(g, 12.2, 3.6, 9.8, MAT.turf, -1.5, 4.25, -1.5);
  addBox(g, 12.4, 0.4, 0.9, MAT.turfDark, -1.5, 7.65, -1.5);
  addDoor(g, -1.5, 1.05, 2.65, 1.5, 2.4);
  addBox(g, 1.1, 0.9, 0.2, MAT.warmGlow, 1.6, 2.3, 2.65);
  // Herb drying rack
  for (const px of [5.0, 8.4]) addBox(g, 0.2, 3.0, 0.2, MAT.pineDark, px, 0.25, 4.6);
  addBox(g, 3.8, 0.16, 0.16, MAT.pineDark, 6.7, 3.0, 4.6);
  for (const hx of [5.6, 6.4, 7.2, 8.0]) addCone(g, 0.28, 1.1, MAT.turfDark, hx, 1.8, 4.6, 6).rotation.z = Math.PI;
  // Herb garden beds
  addBox(g, 4.0, 0.35, 1.6, MAT.earth, -6.0, 0.25, 6.4);
  addBox(g, 3.6, 0.3, 1.2, MAT.turfDark, -6.0, 0.6, 6.4);
  addBarrel(g, 6.8, 0.25, -5.6, 0.9);
  // White healer's cloth banner
  addBannerPole(g, -8.2, 0.25, 4.0, MAT.white, 4.6);
  return g;
}

/** 14. Rune School (edu_elementary / edu_university). */
function buildRuneSchool() {
  const g = new THREE.Group();
  g.name = 'norse-rune-school';
  pad(g, 22, MAT.grass);
  addBox(g, 14.0, 0.6, 10.0, MAT.stoneDark, -1.0, 0.25, -2.0);
  addBox(g, 13.6, 4.4, 9.6, MAT.pine, -1.0, 0.85, -2.0);
  addStavePosts(g, -1.0, 0.85, -2.0, 13.6, 9.6, 4.4, 2.2, MAT.tarBrown);
  addGableRoof(g, 15.0, 4.0, 11.2, MAT.tarBrown, -1.0, 5.25, -2.0);
  addDoor(g, -1.0, 0.85, 2.85, 1.7, 2.9);
  for (const wx of [-5.2, 3.2]) addBox(g, 1.4, 1.1, 0.2, MAT.warmGlow, wx, 2.4, 2.85);
  // Large rune board on a stand in the yard
  addBox(g, 0.25, 2.2, 0.25, MAT.pineDark, -5.6, 0.25, 6.6);
  addBox(g, 0.25, 2.2, 0.25, MAT.pineDark, -1.6, 0.25, 6.6);
  addBox(g, 5.0, 3.0, 0.25, MAT.slateDark, -3.6, 1.8, 6.6);
  for (let i = 0; i < 4; i++) {
    const rx = -5.2 + i * 1.1;
    addBox(g, 0.12, 1.8, 0.06, MAT.white, rx, 2.4, 6.75);
    addBox(g, 0.6, 0.12, 0.06, MAT.white, rx + 0.25, 3.4, 6.75).rotation.z = -0.6;
  }
  // Benches
  addBox(g, 4.6, 0.45, 0.6, MAT.pineDark, -3.6, 0.25, 8.6);
  addPine(g, 8.0, 0.25, 6.0, 1.1);
  addBox(g, 1.4, 3.6, 0.6, MAT.slate, 7.6, 0.25, -6.0);
  return g;
}

/** 15. Fjord Water Well (waterworks). */
function buildFjordWaterWell() {
  const g = new THREE.Group();
  g.name = 'norse-fjord-water-well';
  pad(g, 16, MAT.grass);
  // Stone-lined well
  addCyl(g, 2.3, 2.5, 1.5, MAT.stone, -1.5, 0.25, 0.5, 12);
  addCyl(g, 1.8, 1.8, 0.1, MAT.water, -1.5, 1.6, 0.5, 12);
  // Timber posts and shingle roof over the well
  for (const [px, pz] of [[-4.2, -2.0], [1.2, -2.0], [-4.2, 3.0], [1.2, 3.0]]) {
    addBox(g, 0.4, 4.6, 0.4, MAT.tarBrown, px, 0.25, pz);
  }
  addGableRoof(g, 6.8, 2.2, 6.4, MAT.tarBrown, -1.5, 4.85, 0.5);
  // Winch drum, crank and bucket
  const drum = addCyl(g, 0.35, 0.35, 4.6, MAT.pine, -1.5, 3.9, 0.5, 8);
  drum.rotation.z = Math.PI / 2;
  drum.position.set(-1.5, 4.1, 0.5);
  addBox(g, 0.08, 2.0, 0.08, MAT.linen, -1.5, 2.0, 0.5);
  addCyl(g, 0.34, 0.26, 0.6, MAT.pineDark, -1.5, 1.7, 0.5, 8);
  // Stone cistern with timber lid
  addBox(g, 4.6, 2.4, 4.6, MAT.stoneDark, 4.6, 0.25, -3.6);
  addBox(g, 4.9, 0.3, 4.9, MAT.pineDark, 4.6, 2.65, -3.6);
  addBox(g, 0.5, 0.5, 3.0, MAT.pine, 2.0, 1.6, -1.8).rotation.y = 0.6;
  addBarrel(g, 4.8, 0.25, 4.6, 1.0);
  return g;
}

/** 16. Runestone Grove (park). */
function buildRunestoneGrove() {
  const g = new THREE.Group();
  g.name = 'norse-runestone-grove';
  pad(g, 24, MAT.grass);
  // Stone circle
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const h = 1.6 + (i % 3) * 0.4;
    const s = addBox(g, 1.1, h, 0.8, i % 2 ? MAT.stone : MAT.stoneDark, Math.cos(a) * 7.2, 0.25, Math.sin(a) * 7.2);
    s.rotation.y = -a;
  }
  // Central carved runestone with painted runes
  addBox(g, 2.6, 6.4, 0.9, MAT.slate, 0, 0.25, 0);
  addCone(g, 1.8, 1.4, MAT.slate, 0, 6.65, 0, 4).rotation.y = Math.PI / 4;
  addBox(g, 0.2, 4.4, 0.08, MAT.crimson, 0, 1.2, 0.47);
  for (let i = 0; i < 4; i++) {
    const br = addBox(g, 1.0, 0.18, 0.08, MAT.crimson, 0.35, 2.0 + i * 1.0, 0.47);
    br.rotation.z = i % 2 ? 0.6 : -0.6;
  }
  // Two smaller runestones
  for (const [rx, rz, ry] of [[-4.0, 3.2, 0.5], [4.2, -3.0, -0.4]]) {
    const s = addBox(g, 1.6, 3.8, 0.7, MAT.slateDark, rx, 0.25, rz);
    s.rotation.y = ry;
    const rune = addBox(g, 0.14, 2.4, 0.08, MAT.ochre, rx, 0.9, rz);
    rune.rotation.y = ry;
    rune.translateZ(0.36);
  }
  // Dark pines
  addPine(g, -9.0, 0.25, -7.5, 1.3);
  addPine(g, 8.8, 0.25, 7.6, 1.2);
  addPine(g, 9.2, 0.25, -8.0, 1.0);
  addPine(g, -8.6, 0.25, 8.4, 1.15);
  // Offering stone and path
  addBox(g, 2.2, 0.8, 1.6, MAT.stone, 0, 0.25, 4.0);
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

function addShafts(g, x0, len, y, spread = 0.42) {
  addBox(g, len, 0.12, 0.12, MAT.pineDark, x0 + len / 2, y, -spread);
  addBox(g, len, 0.12, 0.12, MAT.pineDark, x0 + len / 2, y, spread);
  addBox(g, 0.16, 0.18, spread * 2 + 0.5, MAT.pine, x0 + len - 0.1, y + 0.02, 0);
}

/** 17. Norse Ox Cart. */
function buildNorseOxCart() {
  const g = new THREE.Group();
  g.name = 'norse-ox-cart';
  addSpokedWheel(g, 0.72, 0.14, -0.35, -0.92);
  addSpokedWheel(g, 0.72, 0.14, -0.35, 0.92);
  addBox(g, 2.8, 0.22, 1.62, MAT.pineDark, -0.35, 0.72, 0);
  addBox(g, 2.8, 0.62, 0.14, MAT.pine, -0.35, 0.94, -0.76);
  addBox(g, 2.8, 0.62, 0.14, MAT.pine, -0.35, 0.94, 0.76);
  addBox(g, 0.14, 0.62, 1.62, MAT.pine, -1.7, 0.94, 0);
  addShafts(g, 1.05, 1.5, 0.76);
  addBox(g, 1.05, 0.65, 0.65, MAT.linen, -0.95, 0.94, -0.32);
  addBox(g, 1.05, 0.6, 0.65, MAT.fur, -0.95, 0.94, 0.34);
  addBox(g, 1.0, 0.6, 0.65, MAT.linen, 0.15, 0.94, 0.0);
  addBox(g, 0.95, 0.5, 0.7, MAT.fur, -0.45, 1.56, 0.02);
  // Single ox between the twin shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.75, s: 1.0, coat: DRAFT.ox, shaftFrom: 2.45, shaftY: 0.76, spread: 0.42, wood: MAT.pineDark });
  return g;
}

/** 18. Timber Sledge (runners, no wheels). */
function buildTimberSledge() {
  const g = new THREE.Group();
  g.name = 'norse-timber-sledge';
  for (const rz of [-0.7, 0.7]) {
    addBox(g, 3.2, 0.16, 0.18, MAT.pineDark, -0.2, 0.0, rz);
    const tip = addBox(g, 0.7, 0.14, 0.18, MAT.pineDark, 1.6, 0.12, rz);
    tip.rotation.z = 0.55;
    for (const sx of [-1.2, 0.8]) addBox(g, 0.16, 0.42, 0.16, MAT.pine, sx, 0.16, rz);
  }
  addBox(g, 3.0, 0.16, 1.6, MAT.pine, -0.2, 0.56, 0);
  addBox(g, 3.0, 0.4, 0.1, MAT.pineLight, -0.2, 0.72, -0.78);
  addBox(g, 3.0, 0.4, 0.1, MAT.pineLight, -0.2, 0.72, 0.78);
  // Stacked firewood
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 5; i++) {
      const log = addCyl(g, 0.15, 0.15, 2.6, row ? MAT.pineLight : MAT.pineDark, -0.2, 0, -0.6 + i * 0.3, 7);
      log.rotation.z = Math.PI / 2;
      log.position.set(-0.2, 0.88 + row * 0.3, -0.6 + i * 0.3);
    }
  }
  // Pull rope toward +X
  addBox(g, 1.0, 0.06, 0.06, MAT.linen, 1.7, 0.5, 0);
  // Pair of sturdy oxen under a neck yoke, with twin drag poles running back to the sledge
  addYokedPair(g, { kind: 'ox', x: 3.75, spread: 0.52, s: 1.0, tongueFrom: 1.45, tongueY: 0.5, wood: MAT.pineDark, yokeMat: MAT.pine, coats: [DRAFT.oxDark, DRAFT.ox] });
  for (const sz of [-0.52, 0.52]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(3.75 + 0.62 - 1.3, 1.3 - 0.3) + 0.1, 0.09, 0.09), MAT.pineDark);
    pole.rotation.z = Math.atan2(1.3 - 0.3, 3.75 + 0.62 - 1.3);
    pole.position.set((1.3 + 3.75 + 0.62) / 2, (0.3 + 1.3) / 2 + 0.045, sz);
    g.add(pole);
  }
  return g;
}

/** 19. Merchant Wagon. */
function buildMerchantWagon() {
  const g = new THREE.Group();
  g.name = 'norse-merchant-wagon';
  addSpokedWheel(g, 0.64, 0.12, -1.35, -0.9);
  addSpokedWheel(g, 0.64, 0.12, -1.35, 0.9);
  addSpokedWheel(g, 0.54, 0.12, 1.35, -0.9);
  addSpokedWheel(g, 0.54, 0.12, 1.35, 0.9);
  addBox(g, 3.6, 0.22, 1.56, MAT.pineDark, 0, 0.62, 0);
  addBox(g, 3.6, 0.5, 0.12, MAT.pine, 0, 0.84, -0.76);
  addBox(g, 3.6, 0.5, 0.12, MAT.pine, 0, 0.84, 0.76);
  addBox(g, 0.12, 0.5, 1.56, MAT.pine, -1.78, 0.84, 0);
  // Barrels lying along X, crates, rolled sailcloth
  for (const [bx, bz] of [[-1.0, -0.36], [-1.0, 0.36]]) {
    const c = addCyl(g, 0.34, 0.34, 1.1, MAT.pineDark, bx, 0, bz, 10);
    c.rotation.z = Math.PI / 2;
    c.position.set(bx - 0.55, 1.2, bz);
  }
  addCrate(g, 0.35, 0.84, -0.34, 0.72);
  addCrate(g, 0.35, 0.84, 0.38, 0.72);
  const roll = addCyl(g, 0.28, 0.28, 1.4, MAT.ochre, 1.15, 0, 0, 10);
  roll.rotation.x = Math.PI / 2;
  roll.position.set(1.15, 1.12, 0);
  addShafts(g, 1.8, 1.0, 0.66);
  // Pair of oxen under a neck yoke, pulled by a central tongue from the shaft crossbar
  addYokedPair(g, { kind: 'ox', x: 3.85, spread: 0.52, s: 1.0, tongueFrom: 2.6, tongueY: 0.68, wood: MAT.pineDark, yokeMat: MAT.pine, coats: [DRAFT.ox, DRAFT.oxRed] });
  return g;
}

/** 20. Huskarl Patrol Cart (police). */
function buildHuskarlPatrolCart() {
  const g = new THREE.Group();
  g.name = 'norse-huskarl-patrol-cart';
  addSpokedWheel(g, 0.62, 0.12, -1.15, -0.88);
  addSpokedWheel(g, 0.62, 0.12, -1.15, 0.88);
  addSpokedWheel(g, 0.54, 0.12, 1.15, -0.88);
  addSpokedWheel(g, 0.54, 0.12, 1.15, 0.88);
  addBox(g, 3.1, 0.22, 1.58, MAT.tarBrown, 0, 0.62, 0);
  addBox(g, 2.4, 1.1, 1.56, MAT.pineDark, -0.25, 0.84, 0);
  addBox(g, 2.46, 0.14, 1.62, MAT.iron, -0.25, 1.94, 0);
  addShield(g, -0.25, 1.45, 0.86, 0.55, MAT.crimson);
  addShield(g, -0.25, 1.45, -0.86, 0.55, MAT.crimson, Math.PI);
  // Spears
  for (const sz of [-0.4, 0.4]) {
    const sp = addCyl(g, 0.04, 0.04, 2.8, MAT.pineLight, -0.3, 0, sz, 6);
    sp.rotation.z = Math.PI / 2 - 0.25;
    sp.position.set(-0.3, 2.3, sz);
  }
  addBox(g, 0.55, 0.5, 1.44, MAT.pine, 1.22, 0.84, 0);
  addShafts(g, 1.55, 0.9, 0.7);
  // Sturdy Norse horse between the shafts (extended forward to the collar), with harness
  addShaftAnimal(g, { kind: 'horse', x: 3.55, s: 0.95, coat: DRAFT.dun, mane: DRAFT.oxDark, shaftFrom: 2.3, shaftY: 0.72, spread: 0.42, wood: MAT.pineDark });
  return g;
}

/** 21. Water-Cask Wagon (fire). */
function buildWaterCaskWagon() {
  const g = new THREE.Group();
  g.name = 'norse-water-cask-wagon';
  addSpokedWheel(g, 0.62, 0.12, -1.2, -0.9);
  addSpokedWheel(g, 0.62, 0.12, -1.2, 0.9);
  addSpokedWheel(g, 0.52, 0.12, 1.2, -0.9);
  addSpokedWheel(g, 0.52, 0.12, 1.2, 0.9);
  addBox(g, 3.4, 0.24, 1.62, MAT.crimson, 0, 0.62, 0);
  for (const cx of [-0.75, 0.45]) {
    const cask = addCyl(g, 0.56, 0.56, 1.15, MAT.pineDark, cx, 0, 0, 12);
    cask.rotation.x = Math.PI / 2;
    cask.position.set(cx, 1.42, 0);
    const band = addCyl(g, 0.59, 0.59, 0.12, MAT.iron, cx, 0, 0, 12);
    band.rotation.x = Math.PI / 2;
    band.position.set(cx, 1.42, 0);
  }
  // Leather buckets stacked at the rear
  addCyl(g, 0.3, 0.22, 0.6, MAT.fur, -1.5, 0.86, 0.4, 8);
  addCyl(g, 0.3, 0.22, 0.6, MAT.fur, -1.5, 0.86, -0.4, 8);
  addBox(g, 0.5, 0.5, 1.38, MAT.pineDark, 1.35, 0.86, 0);
  addShafts(g, 1.7, 0.9, 0.7);
  // Single ox between the shafts, under a timber neck yoke
  addShaftAnimal(g, { kind: 'ox', x: 3.75, s: 1.0, coat: DRAFT.oxDark, shaftFrom: 2.45, shaftY: 0.72, spread: 0.42, wood: MAT.pineDark });
  return g;
}

// ---------------------------------------------------------------------------
// MARITIME VESSELS (2 — bow +X, waterline Y=0)
// ---------------------------------------------------------------------------

/** Builds a clinker hull from stacked strakes, tapering toward bow (+X) and stern (-X). */
function addClinkerHull(g, length, beam, depth, strakes, mats) {
  const keelY = -depth * 0.45;
  for (let i = 0; i < strakes; i++) {
    const t = i / (strakes - 1);
    const w = beam * (0.55 + 0.45 * t);
    const l = length * (0.7 + 0.3 * t);
    addBox(g, l, depth / strakes + 0.04, w, mats[i % mats.length], 0, keelY + (i * depth) / strakes, 0);
  }
  return keelY;
}

/** Curved stem/stern post rising from the hull end. */
function addStemPost(g, x, dir, baseY, height, mat) {
  const seg = 4;
  for (let i = 0; i < seg; i++) {
    const t = i / seg;
    const p = addBox(g, 0.42, height / seg + 0.1, 0.5, mat, x + dir * (0.6 + t * 1.6), baseY + t * height, 0);
    p.rotation.z = -dir * (0.35 + t * 0.35);
  }
}

/** 22. Viking Longship (drakkar). */
function buildVikingLongship() {
  const g = new THREE.Group();
  g.name = 'norse-viking-longship';
  const depth = 1.9;
  addClinkerHull(g, 15.0, 3.8, depth, 4, [MAT.tarBrown, MAT.pine, MAT.tarBrown, MAT.pineLight]);
  // Pointed bow (+X) and stern (-X) wedges
  for (const dir of [1, -1]) {
    const wedge = new THREE.Mesh(new THREE.ConeGeometry(1.9, 3.4, 4).rotateY(Math.PI / 4).rotateZ(-dir * Math.PI / 2), MAT.pine);
    wedge.scale.set(1, 1, 0.55);
    wedge.position.set(dir * 8.2, 0.1, 0);
    g.add(wedge);
  }
  // Gunwale rails
  addBox(g, 15.2, 0.22, 0.22, MAT.tar, 0, 0.95, 1.85);
  addBox(g, 15.2, 0.22, 0.22, MAT.tar, 0, 0.95, -1.85);
  // Curving stem and stern posts
  addStemPost(g, 8.6, 1, 0.4, 3.2, MAT.tarBrown);
  addStemPost(g, -8.6, -1, 0.4, 2.8, MAT.tarBrown);
  // Carved dragon head on the prow (+X)
  const hx = 10.9;
  addBox(g, 1.2, 0.9, 0.8, MAT.tar, hx, 3.3, 0);
  const snout = addBox(g, 1.1, 0.45, 0.6, MAT.tar, hx + 0.95, 3.35, 0);
  snout.rotation.z = -0.1;
  addBox(g, 0.9, 0.18, 0.5, MAT.crimson, hx + 0.9, 3.25, 0); // open jaw
  for (const ez of [-0.42, 0.42]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), MAT.ochre);
    eye.position.set(hx + 0.25, 3.95, ez);
    g.add(eye);
  }
  for (const hz of [-0.25, 0.25]) {
    const horn = addCone(g, 0.12, 0.9, MAT.tar, hx - 0.4, 4.1, hz, 5);
    horn.rotation.z = 0.7;
  }
  // Curled tail on the stern
  const tail = addBox(g, 0.9, 0.35, 0.4, MAT.tar, -10.3, 3.0, 0);
  tail.rotation.z = -0.8;
  // Deck
  addBox(g, 13.6, 0.12, 3.2, MAT.pineLight, 0, 0.62, 0);
  // Mast, yard and striped crimson/white square sail
  addCyl(g, 0.18, 0.26, 9.6, MAT.tarBrown, 0, 0.7, 0, 8);
  const yard = addCyl(g, 0.1, 0.1, 7.2, MAT.tarBrown, 0.3, 9.2, 0, 8);
  yard.rotation.x = Math.PI / 2;
  yard.position.set(0.3, 9.2, 0);
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    const sw = 6.4 / stripes;
    addBox(g, 0.16, 5.4, sw - 0.02, i % 2 ? MAT.white : MAT.crimson, 0.3, 3.7, -3.2 + sw / 2 + i * sw);
  }
  // Masthead pennant
  addBox(g, 1.8, 0.45, 0.06, MAT.crimson, -0.9, 9.9, 0);
  // Round shields along both gunwales
  const shieldCols = [MAT.crimson, MAT.ochre, MAT.blue, MAT.white];
  for (let i = 0; i < 8; i++) {
    const sx = -6.3 + i * 1.8;
    addShield(g, sx, 1.25, 2.02, 0.62, shieldCols[i % 4]);
    addShield(g, sx, 1.25, -2.02, 0.62, shieldCols[(i + 2) % 4], Math.PI);
  }
  // Oars angled out from the sides
  for (let i = 0; i < 6; i++) {
    const ox = -5.0 + i * 2.0;
    for (const dir of [1, -1]) {
      const oar = addBox(g, 0.12, 0.12, 3.4, MAT.pineLight, ox, 0.7, dir * 2.6);
      oar.rotation.x = dir * 0.35;
      addBox(g, 0.3, 0.06, 0.9, MAT.pine, ox, 0.15, dir * 4.1);
    }
  }
  // Steering oar on the starboard stern
  const steer = addBox(g, 0.18, 2.6, 0.5, MAT.pineDark, -7.4, -1.2, -2.1);
  steer.rotation.x = -0.3;
  return g;
}

/** 23. Norse Knarr (cargo trader). */
function buildNorseKnarr() {
  const g = new THREE.Group();
  g.name = 'norse-knarr';
  addClinkerHull(g, 11.0, 5.0, 2.4, 5, [MAT.pineDark, MAT.pine, MAT.pineDark, MAT.pine, MAT.pineLight]);
  for (const dir of [1, -1]) {
    const wedge = new THREE.Mesh(new THREE.ConeGeometry(2.5, 2.8, 4).rotateY(Math.PI / 4).rotateZ(-dir * Math.PI / 2), MAT.pine);
    wedge.scale.set(1, 1, 0.6);
    wedge.position.set(dir * 6.2, 0.1, 0);
    g.add(wedge);
  }
  addBox(g, 11.2, 0.24, 0.24, MAT.tarBrown, 0, 1.2, 2.45);
  addBox(g, 11.2, 0.24, 0.24, MAT.tarBrown, 0, 1.2, -2.45);
  addStemPost(g, 6.4, 1, 0.5, 2.4, MAT.pineDark);
  addStemPost(g, -6.4, -1, 0.5, 2.2, MAT.pineDark);
  // Raised end decks
  addBox(g, 2.4, 0.5, 4.2, MAT.pineLight, 3.8, 0.9, 0);
  addBox(g, 2.4, 0.5, 4.2, MAT.pineLight, -3.8, 0.9, 0);
  // Open cargo hold with barrels and crates
  addBox(g, 5.0, 0.1, 4.0, MAT.tarBrown, 0, 0.7, 0);
  addBarrel(g, -1.2, 0.8, -1.0, 1.2);
  addBarrel(g, -1.2, 0.8, 0.6, 1.2);
  addBarrel(g, 0.2, 0.8, -0.2, 1.2);
  addCrate(g, 1.5, 0.8, 0.9, 1.1);
  addCrate(g, 1.5, 0.8, -1.0, 1.1);
  addCrate(g, 1.5, 1.75, 0.0, 0.9);
  // Mast and ochre square sail
  addCyl(g, 0.18, 0.26, 8.8, MAT.pineDark, 0.2, 0.8, 0, 8);
  const yard = addCyl(g, 0.1, 0.1, 6.6, MAT.pineDark, 0.5, 8.4, 0, 8);
  yard.rotation.x = Math.PI / 2;
  yard.position.set(0.5, 8.4, 0);
  addBox(g, 0.16, 4.8, 6.0, MAT.ochre, 0.5, 3.5, 0);
  addBox(g, 0.2, 0.3, 6.0, MAT.linen, 0.5, 5.8, 0);
  addBox(g, 0.2, 0.3, 6.0, MAT.linen, 0.5, 3.5, 0);
  // Steering oar
  const steer = addBox(g, 0.18, 2.6, 0.5, MAT.pineDark, -5.8, -1.2, -2.6);
  steer.rotation.x = -0.3;
  return g;
}

// ---------------------------------------------------------------------------
// STREET FURNITURE (1)
// ---------------------------------------------------------------------------

/** 24. Norse Brazier Lamp — carved timber post with iron fire-basket. */
function buildNorseBrazierLamp() {
  const g = new THREE.Group();
  g.name = 'norse-brazier-lamp';
  // Stone footing
  addCyl(g, 0.42, 0.5, 0.35, MAT.stoneDark, 0, 0, 0, 8);
  // Carved square timber post with knotwork bands
  addBox(g, 0.28, 3.2, 0.28, MAT.tarBrown, 0, 0.35, 0);
  for (const by of [1.0, 2.2]) addBox(g, 0.36, 0.16, 0.36, MAT.pineLight, 0, by, 0);
  // Carved post cap
  addBox(g, 0.42, 0.3, 0.42, MAT.tar, 0, 3.55, 0);
  // Iron fire basket: bowl + bars
  addCyl(g, 0.62, 0.3, 0.5, MAT.iron, 0, 3.85, 0, 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bar = addBox(g, 0.06, 0.55, 0.06, MAT.iron, Math.cos(a) * 0.58, 4.3, Math.sin(a) * 0.58);
    bar.rotation.z = -Math.cos(a) * 0.2;
    bar.rotation.x = Math.sin(a) * 0.2;
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.05, 6, 14), MAT.iron);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 4.82;
  g.add(rim);
  // Glowing ember core and flames
  addCyl(g, 0.5, 0.42, 0.22, MAT.ember, 0, 4.25, 0, 8);
  addCone(g, 0.4, 0.9, MAT.ember, 0, 4.4, 0, 7);
  addCone(g, 0.22, 0.6, MAT.warmGlow, 0.05, 4.7, 0, 6);
  return g;
}

async function exportGlb(group, filename) {
  const exporter = new GLTFExporter();
  const buf = await exporter.parseAsync(group, { binary: true });
  const outPath = path.join(OUT_DIR, filename);
  await writeFile(outPath, new Uint8Array(buf));
  console.log('Built ' + path.relative(process.cwd(), outPath) + ' (' + buf.byteLength + ' bytes)');
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  // Residential (4)
  await exportGlb(buildTurfCottage(), 'turf-cottage.glb');
  await exportGlb(buildTimberLonghouse(), 'timber-longhouse.glb');
  await exportGlb(buildCraftsmanHall(), 'craftsman-hall.glb');
  await exportGlb(buildHersirStead(), 'hersir-stead.glb');
  // Civic, Landmark, Waterworks & Park (12)
  await exportGlb(buildJarlGreatHall(), 'jarl-great-hall.glb');
  await exportGlb(buildStaveChurch(), 'stave-church.glb');
  await exportGlb(buildMeadHall(), 'mead-hall.glb');
  await exportGlb(buildSkaldLodge(), 'skald-lodge.glb');
  await exportGlb(buildThingAssembly(), 'thing-assembly.glb');
  await exportGlb(buildLawRockHall(), 'law-rock-hall.glb');
  await exportGlb(buildHuskarlWatchtower(), 'huskarl-watchtower.glb');
  await exportGlb(buildBucketBrigadeShed(), 'bucket-brigade-shed.glb');
  await exportGlb(buildHealerHut(), 'healer-hut.glb');
  await exportGlb(buildRuneSchool(), 'rune-school.glb');
  await exportGlb(buildFjordWaterWell(), 'fjord-water-well.glb');
  await exportGlb(buildRunestoneGrove(), 'runestone-grove.glb');
  // Vehicles (5)
  await exportGlb(buildNorseOxCart(), 'norse-ox-cart.glb');
  await exportGlb(buildTimberSledge(), 'timber-sledge.glb');
  await exportGlb(buildMerchantWagon(), 'merchant-wagon.glb');
  await exportGlb(buildHuskarlPatrolCart(), 'huskarl-patrol-cart.glb');
  await exportGlb(buildWaterCaskWagon(), 'water-cask-wagon.glb');
  // Maritime Vessels (2)
  await exportGlb(buildVikingLongship(), 'viking-longship.glb');
  await exportGlb(buildNorseKnarr(), 'norse-knarr.glb');
  // Street Furniture (1)
  await exportGlb(buildNorseBrazierLamp(), 'norse-brazier-lamp.glb');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
