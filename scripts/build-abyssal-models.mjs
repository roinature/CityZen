#!/usr/bin/env node
// Generates the 25 low-poly GLB models for the Abyssal Reef Colony (2085) culture DLC.
// Usage: node scripts/build-abyssal-models.mjs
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

const OUT_DIR = path.resolve('dlc/abyssal-reef/models');

function glow(color, intensity = 1.6, base) {
  return new THREE.MeshStandardMaterial({
    color: base ?? color,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    roughness: 0.28,
    metalness: 0.1,
  });
}

const MAT = {
  titanium: new THREE.MeshStandardMaterial({ color: 0x7b93a3, roughness: 0.36, metalness: 0.78 }),
  titaniumDark: new THREE.MeshStandardMaterial({ color: 0x354957, roughness: 0.44, metalness: 0.68 }),
  slate: new THREE.MeshStandardMaterial({ color: 0x223645, roughness: 0.58, metalness: 0.45 }),
  obsidian: new THREE.MeshStandardMaterial({ color: 0x13202a, roughness: 0.45, metalness: 0.55 }),
  bronze: new THREE.MeshStandardMaterial({ color: 0xb87a42, roughness: 0.35, metalness: 0.82 }),
  pearl: new THREE.MeshStandardMaterial({ color: 0xdce8ef, roughness: 0.42, metalness: 0.28 }),
  seabed: new THREE.MeshStandardMaterial({ color: 0x1d3b46, roughness: 0.9, metalness: 0.05 }),
  plaza: new THREE.MeshStandardMaterial({ color: 0x264352, roughness: 0.82, metalness: 0.12 }),
  sand: new THREE.MeshStandardMaterial({ color: 0x2d545e, roughness: 0.92, metalness: 0.02 }),
  crimson: new THREE.MeshStandardMaterial({ color: 0xb52b34, roughness: 0.42, metalness: 0.48 }),
  navy: new THREE.MeshStandardMaterial({ color: 0x16314c, roughness: 0.42, metalness: 0.55 }),
  taxiGold: new THREE.MeshStandardMaterial({ color: 0xe3a826, roughness: 0.38, metalness: 0.42 }),
  // Translucent glass dome shell
  domeGlass: new THREE.MeshStandardMaterial({
    color: 0x5be4ff,
    emissive: new THREE.Color(0x0c4c66),
    emissiveIntensity: 0.35,
    roughness: 0.15,
    metalness: 0.2,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
  }),
  domeGlassWarm: new THREE.MeshStandardMaterial({
    color: 0x72ecff,
    emissive: new THREE.Color(0x165a75),
    emissiveIntensity: 0.32,
    roughness: 0.15,
    metalness: 0.2,
    transparent: true,
    opacity: 0.40,
    side: THREE.DoubleSide,
  }),
  // Emissive accents & warm interior lighting
  warmInterior: glow(0xffb84d, 1.45, 0xffe0a6),
  warmSoft: glow(0xffaa3b, 0.95, 0xffd596),
  cyan: glow(0x22e8ff, 1.85),
  cyanSoft: glow(0x22e8ff, 1.05, 0x78f0ff),
  emerald: glow(0x28f2a2, 1.65),
  magenta: glow(0xff42b8, 1.65),
  coral: glow(0xff6b52, 1.25, 0xff8a70),
  amber: glow(0xffb82e, 1.75),
  redBeacon: glow(0xff3048, 1.9),
  headlight: glow(0xe8fbff, 2.2),
  pool: glow(0x1bd6f5, 0.95, 0x107699),
};

// ---------------------------------------------------------------------------
// Geometry Helpers (y is the BOTTOM of boxes/cylinders/cones)
// ---------------------------------------------------------------------------

function addBox(g, w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addCyl(g, rTop, rBot, h, mat, x = 0, y = 0, z = 0, segs = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}


function addHorizCyl(g, rTop, rBot, len, mat, x = 0, yCenter = 0, z = 0, axis = 'x', segs = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, segs), mat);
  m.position.set(x, yCenter, z);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  else if (axis === 'z') m.rotation.x = Math.PI / 2;
  g.add(m);
  return m;
}

function addCone(g, r, h, mat, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, segs), mat);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

function addSphere(g, r, mat, x = 0, y = 0, z = 0, ws = 16, hs = 12) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

function addRing(g, radius, tube, mat, x = 0, y = 0, z = 0, segs = 28) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, segs), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Adds a translucent ribbed biodome sitting on baseY with radius r and bronze/titanium ribs. */
function addBiodome(g, x, baseY, z, r, ribCount = 6, ribMat = MAT.titanium, glassMat = MAT.domeGlass) {
  // Base pressure ring
  addCyl(g, r * 1.04, r * 1.08, 0.7, MAT.titaniumDark, x, baseY, z, 20);
  addRing(g, r * 1.04, 0.14, MAT.bronze, x, baseY + 0.7, z, 24);
  // Translucent hemisphere
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
    glassMat,
  );
  dome.position.set(x, baseY + 0.65, z);
  g.add(dome);
  // Structural meridian arch ribs
  for (let i = 0; i < ribCount; i++) {
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(r * 1.01, Math.max(0.08, r * 0.028), 6, 20, Math.PI),
      ribMat,
    );
    arch.position.set(x, baseY + 0.65, z);
    arch.rotation.y = (i / ribCount) * Math.PI;
    g.add(arch);
  }
  // Equatorial reinforcement ring
  addRing(g, r * 0.87, Math.max(0.07, r * 0.022), MAT.bronze, x, baseY + 0.65 + r * 0.5, z, 24);
  // Top cap hub
  addCyl(g, r * 0.16, r * 0.22, 0.3, MAT.bronze, x, baseY + 0.65 + r * 0.96, z, 12);
  addSphere(g, Math.max(0.18, r * 0.07), MAT.cyan, x, baseY + 0.65 + r * 1.04, z, 8, 6);
}

/** Adds an airlock tunnel protruding along +Z or ±X. */
function addAirlock(g, x, y, z, rotY = 0, scale = 1) {
  const lock = new THREE.Group();
  lock.position.set(x, y, z);
  lock.rotation.y = rotY;
  addHorizCyl(lock, 0.95 * scale, 0.95 * scale, 2.0 * scale, MAT.titanium, 0, 0.95 * scale, 0, 'z', 12);
  const hatchRing = new THREE.Mesh(new THREE.TorusGeometry(0.96 * scale, 0.12 * scale, 8, 18), MAT.bronze);
  hatchRing.position.set(0, 0.95 * scale, 1.0 * scale);
  lock.add(hatchRing);
  addHorizCyl(lock, 0.55 * scale, 0.55 * scale, 0.12 * scale, MAT.warmInterior, 0, 0.95 * scale, 1.02 * scale, 'z', 12);
  g.add(lock);
}

/** Adds a glowing coral cluster. */
function addCoralCluster(g, x, y, z, scale = 1, mat = MAT.magenta) {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const h = (0.7 + (i % 2) * 0.45) * scale;
    const branch = addCyl(g, 0.08 * scale, 0.18 * scale, h, mat, x + Math.cos(a) * 0.25 * scale, y, z + Math.sin(a) * 0.25 * scale, 6);
    branch.rotation.z = Math.cos(a) * 0.28;
    branch.rotation.x = Math.sin(a) * 0.28;
  }
}

/** Adds a curved bioluminescent kelp frond. */
function addKelpFrond(g, x, y, z, height = 3.2, mat = MAT.emerald) {
  const segs = 4;
  const sh = height / segs;
  for (let i = 0; i < segs; i++) {
    const sway = Math.sin(i * 1.1) * 0.22;
    const w = 0.28 * (1 - i * 0.14);
    const blade = addBox(g, w, sh * 1.05, 0.08, mat, x + sway, y + i * sh, z);
    blade.rotation.z = Math.cos(i * 1.1) * 0.18;
    blade.rotation.y = i * 0.4;
  }
}

// ---------------------------------------------------------------------------
// 4 RESIDENTIAL MODELS
// ---------------------------------------------------------------------------

/** 1. Bubble Pod Habitat (2x2). */
function buildBubblePodHabitat() {
  const g = new THREE.Group();
  g.name = 'bubble-pod-habitat';
  addBox(g, 8.0, 0.22, 8.0, MAT.plaza, 0, 0, 0);
  // Warm interior living module
  addCyl(g, 2.2, 2.4, 1.8, MAT.slate, 0, 0.9, 0, 12);
  addCyl(g, 2.25, 2.25, 0.9, MAT.warmInterior, 0, 1.35, 0, 12);
  addCyl(g, 1.4, 1.6, 1.0, MAT.titanium, 0, 2.7, 0, 12);
  // Translucent bubble dome over it
  addBiodome(g, 0, 0.22, 0, 3.2, 5, MAT.titanium, MAT.domeGlass);
  addAirlock(g, 0, 0.22, 3.0, 0, 0.85);
  addCoralCluster(g, -2.9, 0.22, 2.6, 0.8, MAT.coral);
  addCoralCluster(g, 2.8, 0.22, -2.5, 0.75, MAT.emerald);
  return g;
}

/** 2. Coral Biodome (3x3). */
function buildCoralBiodome() {
  const g = new THREE.Group();
  g.name = 'coral-biodome';
  addBox(g, 12.0, 0.25, 12.0, MAT.plaza, 0, 0, 0);
  // Warm terraced interior habitat
  addCyl(g, 3.6, 3.8, 1.6, MAT.titaniumDark, 0, 0.95, 0, 14);
  addCyl(g, 3.68, 3.68, 0.85, MAT.warmInterior, 0, 1.35, 0, 14);
  addCyl(g, 2.4, 2.7, 1.8, MAT.slate, 0, 2.55, 0, 14);
  addCyl(g, 2.46, 2.46, 0.95, MAT.warmSoft, 0, 2.95, 0, 14);
  addRing(g, 3.7, 0.12, MAT.cyan, 0, 2.55, 0, 24);
  // Main geodesic biodome
  addBiodome(g, 0, 0.25, 0, 5.0, 6, MAT.titanium, MAT.domeGlassWarm);
  addAirlock(g, 0, 0.25, 4.8, 0, 1.0);
  addCoralCluster(g, -4.4, 0.25, 4.2, 1.1, MAT.magenta);
  addCoralCluster(g, 4.5, 0.25, 3.8, 1.0, MAT.coral);
  addKelpFrond(g, -4.6, 0.25, -4.1, 3.2, MAT.emerald);
  addKelpFrond(g, 4.4, 0.25, -4.4, 2.8, MAT.cyanSoft);
  return g;
}

/** 3. Tiered Aqua Tower (3x3). */
function buildTieredAquaTower() {
  const g = new THREE.Group();
  g.name = 'tiered-aqua-tower';
  addBox(g, 12.0, 0.25, 12.0, MAT.plaza, 0, 0, 0);
  // Base ring
  addCyl(g, 4.4, 4.8, 1.2, MAT.titaniumDark, 0, 0.25, 0, 16);
  // 3 stacked pressurized glass & titanium rings
  const tiers = [
    { y: 1.45, r: 4.1, h: 3.2 },
    { y: 4.95, r: 3.5, h: 3.0 },
    { y: 8.25, r: 2.9, h: 2.8 },
  ];
  for (const t of tiers) {
    // Glowing warm core inside glass ring
    addCyl(g, t.r * 0.76, t.r * 0.76, t.h * 0.85, MAT.warmInterior, 0, t.y + 0.2, 0, 14);
    // Translucent outer glass cylinder
    addCyl(g, t.r, t.r, t.h, MAT.domeGlass, 0, t.y, 0, 18);
    // Titanium deck slab & bronze collar
    addCyl(g, t.r * 1.06, t.r * 1.06, 0.35, MAT.titanium, 0, t.y + t.h, 0, 18);
    addRing(g, t.r * 1.05, 0.1, MAT.bronze, 0, t.y + t.h + 0.18, 0, 22);
    // Vertical ribs
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addBox(g, 0.22, t.h, 0.22, MAT.titaniumDark, Math.cos(a) * t.r, t.y, Math.sin(a) * t.r);
    }
  }
  // Penthouse dome
  addBiodome(g, 0, 11.4, 0, 2.7, 5, MAT.bronze, MAT.domeGlass);
  addAirlock(g, 0, 0.25, 4.6, 0, 1.05);
  return g;
}

/** 4. Deep Sea Manor Dome (4x4). */
function buildDeepSeaManorDome() {
  const g = new THREE.Group();
  g.name = 'deep-sea-manor-dome';
  addBox(g, 16.0, 0.25, 16.0, MAT.plaza, 0, 0, 0);
  // Central grand manor dome
  addCyl(g, 3.4, 3.6, 2.6, MAT.warmInterior, 0, 1.0, -0.8, 14);
  addCyl(g, 2.2, 2.5, 1.6, MAT.titanium, 0, 3.6, -0.8, 14);
  addBiodome(g, 0, 0.25, -0.8, 4.9, 8, MAT.bronze, MAT.domeGlassWarm);
  // Two flanking guest domes linked by illuminated glass corridors
  for (const sx of [-5.2, 5.2]) {
    addCyl(g, 1.4, 1.5, 1.4, MAT.warmSoft, sx, 0.9, 2.2, 12);
    addBiodome(g, sx, 0.25, 2.2, 2.35, 5, MAT.titanium, MAT.domeGlass);
    const tube = addHorizCyl(g, 0.72, 0.72, 3.6, MAT.domeGlass, sx * 0.56, 1.15, 0.85, 'x', 10);
    tube.rotation.y = sx > 0 ? -0.52 : 0.52;
    const floor = addBox(g, 3.4, 0.25, 0.9, MAT.warmInterior, sx * 0.56, 0.7, 0.85);
    floor.rotation.y = sx > 0 ? -0.52 : 0.52;
  }
  addAirlock(g, 0, 0.25, 4.0, 0, 1.05);
  addCoralCluster(g, -6.2, 0.25, -5.2, 1.2, MAT.magenta);
  addCoralCluster(g, 6.2, 0.25, -5.0, 1.2, MAT.coral);
  addKelpFrond(g, 0, 0.25, -6.6, 3.8, MAT.emerald);
  return g;
}

// ---------------------------------------------------------------------------
// 12 CIVIC, LANDMARK, WATERWORKS & PARK MODELS
// ---------------------------------------------------------------------------

/** 5. Ocean Command Dome (gov_city_hall). */
function buildOceanCommandDome() {
  const g = new THREE.Group();
  g.name = 'ocean-command-dome';
  addBox(g, 24.0, 0.25, 24.0, MAT.plaza, 0, 0, 0);
  // Stepped titanium command plinth
  addCyl(g, 9.6, 10.4, 1.6, MAT.titaniumDark, 0, 0.25, 0, 24);
  addRing(g, 9.8, 0.18, MAT.cyan, 0, 1.85, 0, 32);
  // Inner warm golden council chamber
  addCyl(g, 6.4, 6.8, 3.4, MAT.slate, 0, 1.85, 0, 20);
  addCyl(g, 6.5, 6.5, 1.8, MAT.warmInterior, 0, 2.7, 0, 20);
  addCyl(g, 4.2, 4.8, 2.8, MAT.warmSoft, 0, 5.25, 0, 18);
  // Grand ribbed glass dome
  addBiodome(g, 0, 1.85, 0, 8.6, 8, MAT.bronze, MAT.domeGlass);
  // Crown sonar spire
  addCyl(g, 0.45, 0.85, 5.5, MAT.titanium, 0, 11.2, 0, 12);
  addRing(g, 2.4, 0.14, MAT.cyan, 0, 14.2, 0, 28);
  addSphere(g, 0.75, MAT.cyan, 0, 17.0, 0, 12, 8);
  // Four radial airlock wings
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    addAirlock(g, Math.sin(a) * 9.0, 0.25, Math.cos(a) * 9.0, a, 1.35);
  }
  return g;
}

/** 6. Abyssal Spire Beacon (tour_landmark). */
function buildAbyssalSpireBeacon() {
  const g = new THREE.Group();
  g.name = 'abyssal-spire-beacon';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addCyl(g, 8.2, 9.0, 1.4, MAT.titaniumDark, 0, 0.25, 0, 20);
  addRing(g, 8.3, 0.18, MAT.cyan, 0, 1.65, 0, 28);
  // 4 sweeping titanium buttress legs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = addBox(g, 1.3, 13.5, 1.3, MAT.titanium, Math.cos(a) * 4.2, 1.2, Math.sin(a) * 4.2);
    leg.rotation.z = Math.cos(a) * 0.24;
    leg.rotation.x = -Math.sin(a) * 0.24;
  }
  // Central pressure shaft
  addCyl(g, 1.8, 2.5, 18.0, MAT.slate, 0, 1.65, 0, 16);
  for (let i = 0; i < 5; i++) addRing(g, 2.3 - i * 0.1, 0.12, MAT.bronze, 0, 4.0 + i * 3.0, 0, 20);
  // Mid-level observation glass sphere
  addSphere(g, 3.6, MAT.warmInterior, 0, 14.5, 0, 14, 10);
  addSphere(g, 4.5, MAT.domeGlass, 0, 14.5, 0, 20, 14);
  addRing(g, 4.6, 0.16, MAT.bronze, 0, 14.5, 0, 28);
  // Upper beacon lantern + orbiting sonar rings
  addCyl(g, 1.0, 1.6, 7.5, MAT.titanium, 0, 18.8, 0, 14);
  addSphere(g, 2.0, MAT.cyan, 0, 27.2, 0, 16, 12);
  addRing(g, 4.0, 0.18, MAT.cyan, 0, 27.2, 0, 32).rotation.x = Math.PI / 2 + 0.35;
  addRing(g, 3.1, 0.14, MAT.amber, 0, 27.2, 0, 28).rotation.z = 0.45;
  addCone(g, 0.45, 4.2, MAT.bronze, 0, 29.0, 0, 8);
  return g;
}

/** 7. Aqua Theater Dome (art_theater). */
function buildAquaTheaterDome() {
  const g = new THREE.Group();
  g.name = 'aqua-theater-dome';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addCyl(g, 8.2, 8.8, 1.2, MAT.slate, 0, 0.25, 0, 22);
  // Warm golden & magenta interior acoustic stage
  addCyl(g, 5.4, 5.8, 2.8, MAT.warmInterior, 0, 1.45, 0, 18);
  addRing(g, 5.6, 0.22, MAT.magenta, 0, 4.3, 0, 28);
  // Translucent dome with bronze shell ribs
  addBiodome(g, 0, 1.45, 0, 7.8, 8, MAT.bronze, MAT.domeGlassWarm);
  // Illuminated marquee entrance
  addBox(g, 6.2, 3.6, 2.6, MAT.titaniumDark, 0, 0.25, 7.8);
  addBox(g, 5.4, 0.45, 0.35, MAT.magenta, 0, 3.9, 9.05);
  addBox(g, 4.6, 2.6, 0.3, MAT.warmInterior, 0, 0.4, 9.12);
  addCoralCluster(g, -7.8, 0.25, 6.8, 1.3, MAT.magenta);
  addCoralCluster(g, 7.8, 0.25, 6.8, 1.3, MAT.coral);
  return g;
}

/** 8. Deep Marine Museum (tour_museum). */
function buildDeepMarineMuseum() {
  const g = new THREE.Group();
  g.name = 'deep-marine-museum';
  addBox(g, 24.0, 0.25, 24.0, MAT.plaza, 0, 0, 0);
  addBox(g, 18.0, 1.0, 13.0, MAT.titaniumDark, 0, 0.25, 0);
  // Vaulted panoramic glass tunnel gallery
  const vault = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 5.6, 16.0, 20, 1, false, 0, Math.PI),
    MAT.domeGlass,
  );
  vault.rotation.z = Math.PI / 2;
  vault.position.set(0, 1.25, 0);
  g.add(vault);
  // Structural bronze tunnel arches
  for (let i = 0; i < 6; i++) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(5.68, 0.18, 8, 22, Math.PI), MAT.bronze);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(-7.5 + i * 3.0, 1.25, 0);
    g.add(arch);
  }
  // Glowing aquarium interior exhibits
  addBox(g, 13.5, 2.8, 4.4, MAT.pool, 0, 1.25, -1.2);
  addBox(g, 13.5, 0.25, 4.6, MAT.cyan, 0, 4.05, -1.2);
  addCoralCluster(g, -4.0, 1.5, -1.2, 1.2, MAT.magenta);
  addCoralCluster(g, 0.5, 1.5, -1.0, 1.3, MAT.coral);
  addKelpFrond(g, 4.2, 1.5, -1.2, 3.0, MAT.emerald);
  // Front airlock lobby
  addAirlock(g, 0, 0.25, 6.4, 0, 1.35);
  return g;
}

/** 9. Sub Racing Arena (tour_stadium). */
function buildSubRacingArena() {
  const g = new THREE.Group();
  g.name = 'sub-racing-arena';
  addBox(g, 28.0, 0.25, 28.0, MAT.plaza, 0, 0, 0);
  addCyl(g, 12.6, 13.2, 4.2, MAT.titaniumDark, 0, 0.25, 0, 26);
  addRing(g, 12.7, 0.22, MAT.cyan, 0, 4.45, 0, 36);
  // Translucent stadium canopy
  addBiodome(g, 0, 4.1, 0, 11.8, 10, MAT.titanium, MAT.domeGlass);
  // Inner illuminated racing track rings
  addRing(g, 8.6, 0.55, MAT.amber, 0, 3.2, 0, 32);
  addRing(g, 5.4, 0.35, MAT.cyan, 0, 5.4, 0, 28);
  // 4 perimeter floodlight pylons
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addCyl(g, 0.3, 0.45, 8.5, MAT.bronze, Math.cos(a) * 12.2, 4.45, Math.sin(a) * 12.2, 8);
    addSphere(g, 0.65, MAT.headlight, Math.cos(a) * 12.2, 13.2, Math.sin(a) * 12.2, 10, 8);
  }
  addAirlock(g, 0, 0.25, 12.8, 0, 1.45);
  return g;
}

/** 10. Maritime Tribunal Dome (gov_courthouse). */
function buildMaritimeTribunalDome() {
  const g = new THREE.Group();
  g.name = 'maritime-tribunal-dome';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  for (let s = 0; s < 3; s++) {
    addBox(g, 18.0 - s * 1.4, 0.45, 16.0 - s * 1.2, MAT.slate, 0, 0.25 + s * 0.45, 0);
  }
  addBox(g, 13.6, 4.6, 10.8, MAT.titaniumDark, 0, 1.6, -0.6);
  addBox(g, 12.4, 2.2, 10.9, MAT.warmInterior, 0, 2.6, -0.6);
  // 6 bronze pressure columns along front
  for (let i = 0; i < 6; i++) {
    addCyl(g, 0.42, 0.5, 4.8, MAT.bronze, -5.5 + i * 2.2, 1.6, 5.4, 10);
  }
  addBox(g, 13.8, 0.7, 1.6, MAT.titanium, 0, 6.4, 5.4);
  addBox(g, 13.8, 0.18, 0.24, MAT.cyan, 0, 7.1, 6.15);
  // Judicial dome
  addBiodome(g, 0, 6.2, -0.6, 5.2, 6, MAT.bronze, MAT.domeGlass);
  addRing(g, 2.2, 0.12, MAT.amber, 0, 12.4, -0.6, 24);
  return g;
}

/** 11. Reef Warden Station (police_station / police_hq). */
function buildReefWardenStation() {
  const g = new THREE.Group();
  g.name = 'reef-warden-station';
  addBox(g, 20.0, 0.25, 20.0, MAT.plaza, 0, 0, 0);
  addBox(g, 16.4, 5.2, 12.0, MAT.navy, 0, 0.25, -1.6);
  addBox(g, 16.8, 0.55, 12.4, MAT.titanium, 0, 5.45, -1.6);
  // Dual sub launch bays
  for (const bx of [-4.2, 4.2]) {
    addBox(g, 4.6, 3.8, 0.4, MAT.obsidian, bx, 0.25, 4.45);
    addBox(g, 4.2, 0.22, 0.46, MAT.cyan, bx, 4.15, 4.5);
  }
  // Upper command dome
  addCyl(g, 3.4, 3.6, 2.0, MAT.warmInterior, -2.5, 6.2, -2.0, 14);
  addBiodome(g, -2.5, 6.0, -2.0, 4.4, 6, MAT.titanium, MAT.domeGlass);
  // Cyan/red strobe bar
  addBox(g, 2.4, 0.45, 0.55, MAT.cyan, -1.3, 6.1, 4.45);
  addBox(g, 2.4, 0.45, 0.55, MAT.redBeacon, 1.3, 6.1, 4.45);
  // Sonar mast
  addCyl(g, 0.14, 0.22, 5.5, MAT.titanium, 5.2, 6.0, -3.2, 8);
  addRing(g, 1.3, 0.1, MAT.cyan, 5.2, 10.6, -3.2, 18);
  addSphere(g, 0.35, MAT.redBeacon, 5.2, 11.7, -3.2, 8, 6);
  return g;
}

/** 12. Thermal Containment Bay (fire_station / fire_hq). */
function buildThermalContainmentBay() {
  const g = new THREE.Group();
  g.name = 'thermal-containment-bay';
  addBox(g, 20.0, 0.25, 20.0, MAT.plaza, 0, 0, 0);
  addBox(g, 16.8, 5.8, 12.6, MAT.titaniumDark, 0, 0.25, -1.4);
  addBox(g, 17.2, 0.55, 13.0, MAT.crimson, 0, 6.05, -1.4);
  // Three crimson launch bays with amber strips
  for (let i = 0; i < 3; i++) {
    const bx = -5.2 + i * 5.2;
    addBox(g, 4.0, 4.2, 0.35, MAT.crimson, bx, 0.25, 4.95);
    addBox(g, 4.2, 0.24, 0.42, MAT.amber, bx, 4.55, 5.0);
  }
  // Copper pressure tanks on roof
  for (const tx of [-4.5, 0, 4.5]) {
    addHorizCyl(g, 1.25, 1.25, 5.6, MAT.bronze, tx, 7.6, -1.5, 'z', 14);
    addRing(g, 1.3, 0.1, MAT.amber, tx, 7.6, -1.5, 16);
  }
  // Beacon tower
  addCyl(g, 1.3, 1.6, 6.0, MAT.crimson, 6.2, 6.6, -5.0, 12);
  addSphere(g, 0.75, MAT.amber, 6.2, 13.2, -5.0, 10, 8);
  return g;
}

/** 13. Hyperbaric Medbay (health_hospital / health_clinic). */
function buildHyperbaricMedbay() {
  const g = new THREE.Group();
  g.name = 'hyperbaric-medbay';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addCyl(g, 7.8, 8.4, 2.2, MAT.pearl, 0, 0.25, -0.6, 20);
  addCyl(g, 5.2, 5.6, 2.4, MAT.warmInterior, 0, 2.45, -0.6, 16);
  addBiodome(g, 0, 2.45, -0.6, 7.2, 6, MAT.pearl, MAT.domeGlass);
  // Emerald medical cross on front entrance
  addBox(g, 5.4, 3.4, 2.8, MAT.pearl, 0, 0.25, 7.4);
  addBox(g, 0.75, 2.4, 0.25, MAT.emerald, 0, 1.0, 8.85);
  addBox(g, 2.4, 0.75, 0.25, MAT.emerald, 0, 1.82, 8.85);
  // Flanking decompression pods
  for (const sx of [-7.8, 7.8]) {
    addCyl(g, 1.6, 1.7, 3.6, MAT.emerald, sx, 0.6, 3.2, 14);
    addCyl(g, 1.85, 1.85, 4.0, MAT.domeGlass, sx, 0.4, 3.2, 14);
    addCyl(g, 1.9, 1.9, 0.35, MAT.titanium, sx, 4.4, 3.2, 14);
  }
  return g;
}

/** 14. Oceanography Academy (edu_elementary / edu_university). */
function buildOceanographyAcademy() {
  const g = new THREE.Group();
  g.name = 'oceanography-academy';
  addBox(g, 22.0, 0.25, 22.0, MAT.plaza, 0, 0, 0);
  addBox(g, 16.0, 4.2, 10.6, MAT.titaniumDark, 0, 0.25, -1.0);
  addBox(g, 14.6, 1.8, 10.75, MAT.warmInterior, 0, 1.5, -1.0);
  addBox(g, 16.4, 0.5, 11.0, MAT.titanium, 0, 4.45, -1.0);
  // Flanking lab biodomes
  for (const sx of [-6.4, 6.4]) {
    addCyl(g, 1.8, 1.9, 1.6, MAT.warmSoft, sx, 5.1, -1.0, 12);
    addBiodome(g, sx, 4.95, -1.0, 2.9, 5, MAT.bronze, MAT.domeGlass);
  }
  // Central glowing hydrographic globe
  addCyl(g, 0.6, 1.0, 2.0, MAT.bronze, 0, 4.95, -1.0, 10);
  addSphere(g, 2.5, MAT.cyanSoft, 0, 9.2, -1.0, 16, 12);
  addRing(g, 3.4, 0.14, MAT.amber, 0, 9.2, -1.0, 28).rotation.z = 0.42;
  addAirlock(g, 0, 0.25, 4.6, 0, 1.15);
  return g;
}

/** 15. Desalination Hydro-Core (waterworks). */
function buildDesalinationHydroCore() {
  const g = new THREE.Group();
  g.name = 'desalination-hydro-core';
  addBox(g, 16.0, 0.25, 16.0, MAT.plaza, 0, 0, 0);
  addBox(g, 13.4, 2.6, 7.0, MAT.titaniumDark, 0, 0.25, -3.2);
  addBox(g, 13.6, 0.35, 7.2, MAT.bronze, 0, 2.85, -3.2);
  // 3 glowing desalination reverse-osmosis tanks
  for (const tx of [-4.2, 0, 4.2]) {
    addCyl(g, 1.85, 2.0, 0.6, MAT.titanium, tx, 0.25, 3.6, 16);
    addCyl(g, 1.5, 1.5, 6.2, MAT.pool, tx, 0.85, 3.6, 16);
    addCyl(g, 1.75, 1.75, 6.2, MAT.domeGlass, tx, 0.85, 3.6, 16);
    for (let i = 0; i < 3; i++) addRing(g, 1.8, 0.1, MAT.bronze, tx, 2.0 + i * 2.0, 3.6, 20);
    addCyl(g, 1.3, 1.8, 0.9, MAT.titaniumDark, tx, 7.05, 3.6, 14);
    addSphere(g, 0.38, MAT.cyan, tx, 8.2, 3.6, 8, 6);
  }
  // Twin oxygenator stacks
  for (const sx of [-4.4, 4.4]) {
    addCyl(g, 1.0, 1.3, 10.5, MAT.titanium, sx, 3.2, -3.8, 12);
    addRing(g, 1.15, 0.12, MAT.cyan, sx, 10.0, -3.8, 18);
    addRing(g, 1.15, 0.12, MAT.emerald, sx, 12.6, -3.8, 18);
  }
  // Connecting manifold pipe
  addHorizCyl(g, 0.38, 0.38, 9.4, MAT.bronze, 0, 4.4, -0.4, 'x', 10);
  return g;
}

/** 16. Bioluminescent Kelp Garden (park). */
function buildBioluminescentKelpGarden() {
  const g = new THREE.Group();
  g.name = 'bioluminescent-kelp-garden';
  addBox(g, 19.0, 0.22, 19.0, MAT.sand, 0, 0, 0);
  // Central glowing tidal pool
  addCyl(g, 4.8, 5.2, 0.35, MAT.titaniumDark, 0, 0.22, 0, 20);
  addCyl(g, 4.2, 4.2, 0.28, MAT.pool, 0, 0.32, 0, 20);
  addRing(g, 4.5, 0.12, MAT.cyan, 0, 0.62, 0, 28);
  // Curved glowing kelp fronds around perimeter
  const kelpSpots = [
    [-6.6, -6.2, 5.4, MAT.emerald], [-5.2, -6.8, 4.6, MAT.cyanSoft],
    [6.4, -5.8, 5.8, MAT.emerald], [5.0, -6.6, 4.4, MAT.emerald],
    [-6.8, 5.6, 5.0, MAT.cyanSoft], [-5.4, 6.6, 4.2, MAT.emerald],
    [6.2, 6.0, 5.5, MAT.emerald], [7.2, 1.0, 4.8, MAT.cyanSoft],
    [-7.4, -0.5, 4.5, MAT.emerald],
  ];
  for (const [kx, kz, kh, km] of kelpSpots) {
    addKelpFrond(g, kx, 0.22, kz, kh, km);
  }
  // Coral outcrops & sea anemones
  addCoralCluster(g, -4.4, 0.22, -3.6, 1.4, MAT.magenta);
  addCoralCluster(g, 4.8, 0.22, -3.4, 1.5, MAT.coral);
  addCoralCluster(g, -4.6, 0.22, 4.2, 1.3, MAT.coral);
  addCoralCluster(g, 4.5, 0.22, 4.4, 1.4, MAT.magenta);
  addCoralCluster(g, 0.2, 0.22, -6.6, 1.6, MAT.amber);
  // Bioluminescent anemones (glowing domes)
  for (const [ax, az, am] of [[-2.4, 6.2, MAT.cyan], [2.4, 6.4, MAT.emerald], [-6.2, 2.4, MAT.magenta], [6.4, -2.2, MAT.amber]]) {
    addSphere(g, 0.55, am, ax, 0.55, az, 10, 8);
  }
  return g;
}

// ---------------------------------------------------------------------------
// 6 UNDERWATER VEHICLES (nose +X, resting on Y = 0, hasLights: true)
// ---------------------------------------------------------------------------

function addSubSkids(g, len, width) {
  for (const s of [-1, 1]) {
    addBox(g, len, 0.12, 0.16, MAT.titaniumDark, 0, 0, s * width);
    for (const sx of [-len * 0.3, len * 0.3]) {
      addBox(g, 0.12, 0.42, 0.12, MAT.titanium, sx, 0.1, s * width);
    }
  }
}

function addSubThruster(g, x, y, z = 0, r = 0.36) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.08, 8, 16), MAT.bronze);
  ring.rotation.y = Math.PI / 2;
  ring.position.set(x, y, z);
  g.add(ring);
  addSphere(g, r * 0.45, MAT.cyan, x, y, z, 8, 6);
}

function addSubHeadlights(g, x, y, z) {
  for (const s of [-1, 1]) {
    addSphere(g, 0.14, MAT.headlight, x, y, s * z, 8, 6);
  }
}

/** 17. Mini-Sub Pod. */
function buildMiniSubPod() {
  const g = new THREE.Group();
  g.name = 'mini-sub-pod';
  addSubSkids(g, 2.8, 0.65);
  addHorizCyl(g, 0.72, 0.72, 2.2, MAT.titanium, -0.1, 1.1, 0, 'x', 14);
  // Translucent nose bubble + warm interior
  addSphere(g, 0.54, MAT.warmInterior, 0.9, 1.1, 0, 12, 10);
  addSphere(g, 0.74, MAT.domeGlass, 1.05, 1.1, 0, 14, 10);
  addRing(g, 0.75, 0.07, MAT.bronze, 0.95, 1.1, 0, 18).rotation.z = Math.PI / 2;
  // Dorsal fin + stern thruster
  addBox(g, 0.9, 0.55, 0.12, MAT.titaniumDark, -0.4, 1.75, 0);
  addBox(g, 0.5, 0.1, 1.9, MAT.bronze, -0.2, 1.05, 0); // dive planes
  addSubThruster(g, -1.65, 1.1, 0, 0.42);
  addSubHeadlights(g, 1.68, 0.95, 0.42);
  return g;
}

/** 18. Glass Bathysphere. */
function buildGlassBathysphere() {
  const g = new THREE.Group();
  g.name = 'glass-bathysphere';
  // Seabed crawler treads
  for (const s of [-1, 1]) {
    addBox(g, 2.6, 0.42, 0.34, MAT.obsidian, 0, 0, s * 0.78);
    addBox(g, 2.4, 0.08, 0.38, MAT.bronze, 0, 0.38, s * 0.78);
  }
  addBox(g, 2.2, 0.35, 1.5, MAT.titaniumDark, 0, 0.35, 0);
  // Spherical glass cabin
  addSphere(g, 0.85, MAT.warmInterior, 0.05, 1.5, 0, 12, 10);
  addSphere(g, 1.12, MAT.domeGlass, 0.05, 1.5, 0, 16, 12);
  addRing(g, 1.14, 0.08, MAT.bronze, 0.05, 1.5, 0, 22);
  addSubThruster(g, -1.35, 1.4, 0, 0.38);
  addSubHeadlights(g, 1.12, 1.1, 0.58);
  return g;
}

/** 19. Aqua Shuttle Sub (bus). */
function buildAquaShuttleSub() {
  const g = new THREE.Group();
  g.name = 'aqua-shuttle-sub';
  addSubSkids(g, 6.4, 0.95);
  addHorizCyl(g, 1.1, 1.1, 6.4, MAT.pearl, 0, 1.45, 0, 'x', 16);
  // Glowing viewport strip
  addBox(g, 5.4, 0.55, 2.26, MAT.warmInterior, 0.1, 1.35, 0);
  addBox(g, 5.4, 0.14, 2.28, MAT.cyan, 0.1, 1.95, 0);
  // Nose glass dome
  addSphere(g, 1.12, MAT.domeGlass, 3.2, 1.45, 0, 14, 10);
  // Conning fin
  addBox(g, 2.2, 0.7, 0.5, MAT.titaniumDark, 0.4, 2.45, 0);
  addSubThruster(g, -3.7, 1.45, -0.55, 0.42);
  addSubThruster(g, -3.7, 1.45, 0.55, 0.42);
  addSubHeadlights(g, 4.15, 1.2, 0.65);
  return g;
}

/** 20. Reef Taxi Sub (taxi). */
function buildReefTaxiSub() {
  const g = new THREE.Group();
  g.name = 'reef-taxi-sub';
  addSubSkids(g, 2.9, 0.68);
  addHorizCyl(g, 0.76, 0.76, 2.4, MAT.taxiGold, -0.05, 1.12, 0, 'x', 14);
  addSphere(g, 0.58, MAT.warmInterior, 0.95, 1.12, 0, 12, 10);
  addSphere(g, 0.78, MAT.domeGlass, 1.15, 1.12, 0, 14, 10);
  // Dorsal TAXI beacon
  addBox(g, 0.75, 0.34, 0.42, MAT.amber, 0.0, 1.88, 0);
  addSubThruster(g, -1.65, 1.12, 0, 0.42);
  addSubHeadlights(g, 1.85, 0.98, 0.45);
  return g;
}

/** 21. Warden Patrol Sub (police). */
function buildWardenPatrolSub() {
  const g = new THREE.Group();
  g.name = 'warden-patrol-sub';
  addSubSkids(g, 3.2, 0.72);
  addHorizCyl(g, 0.78, 0.78, 2.8, MAT.navy, -0.05, 1.14, 0, 'x', 14);
  addSphere(g, 0.78, MAT.domeGlass, 1.35, 1.14, 0, 14, 10);
  addBox(g, 2.4, 0.12, 1.62, MAT.cyan, 0, 1.1, 0);
  // Emergency strobe bar
  addBox(g, 0.42, 0.28, 0.5, MAT.cyan, 0.2, 1.92, -0.35);
  addBox(g, 0.42, 0.28, 0.5, MAT.redBeacon, 0.2, 1.92, 0.35);
  addSubThruster(g, -1.85, 1.14, 0, 0.45);
  addSubHeadlights(g, 2.02, 1.0, 0.48);
  return g;
}

/** 22. Salvage Fire Sub (fire). */
function buildSalvageFireSub() {
  const g = new THREE.Group();
  g.name = 'salvage-fire-sub';
  addSubSkids(g, 5.2, 0.95);
  addHorizCyl(g, 1.05, 1.05, 4.8, MAT.crimson, 0, 1.4, 0, 'x', 16);
  addSphere(g, 1.05, MAT.domeGlass, 2.4, 1.4, 0, 14, 10);
  // Bronze thermal foam turret on top
  addCyl(g, 0.48, 0.55, 0.55, MAT.bronze, 0.3, 2.4, 0, 12);
  addHorizCyl(g, 0.14, 0.18, 1.5, MAT.titanium, 1.1, 2.68, 0, 'x', 10);
  addSphere(g, 0.22, MAT.amber, -0.9, 2.65, 0, 8, 6);
  addSubThruster(g, -2.9, 1.4, -0.5, 0.42);
  addSubThruster(g, -2.9, 1.4, 0.5, 0.42);
  addSubHeadlights(g, 3.3, 1.18, 0.62);
  return g;
}

// ---------------------------------------------------------------------------
// 2 DEEP-SEA VESSELS (+X bow, Y = 0 waterline)
// ---------------------------------------------------------------------------

/** 23. Research Submersible. */
function buildResearchSubmersible() {
  const g = new THREE.Group();
  g.name = 'research-submersible';
  addHorizCyl(g, 1.25, 1.25, 6.2, MAT.titanium, 0, 0.35, 0, 'x', 16);
  // Translucent bow observation dome + warm interior
  addSphere(g, 0.95, MAT.warmInterior, 2.95, 0.35, 0, 12, 10);
  addSphere(g, 1.26, MAT.domeGlass, 3.1, 0.35, 0, 16, 12);
  addRing(g, 1.28, 0.1, MAT.bronze, 2.95, 0.35, 0, 22).rotation.z = Math.PI / 2;
  // Conning tower + sonar mast
  addCyl(g, 0.72, 0.88, 1.8, MAT.titaniumDark, 0.5, 1.35, 0, 14);
  addCyl(g, 0.08, 0.12, 1.6, MAT.bronze, 0.5, 3.15, 0, 8);
  addSphere(g, 0.24, MAT.cyan, 0.5, 4.8, 0, 8, 6);
  // Manipulator arms
  for (const s of [-1, 1]) {
    const arm = addBox(g, 1.4, 0.14, 0.14, MAT.bronze, 3.5, -0.15, s * 0.72);
    arm.rotation.y = -s * 0.25;
  }
  addSubThruster(g, -3.55, 0.35, 0, 0.65);
  addSubHeadlights(g, 4.2, 0.1, 0.62);
  return g;
}

/** 24. Heavy Cargo Sub. */
function buildHeavyCargoSub() {
  const g = new THREE.Group();
  g.name = 'heavy-cargo-sub';
  // Twin lower ballast hulls
  for (const s of [-1, 1]) {
    addHorizCyl(g, 0.85, 0.85, 9.4, MAT.titaniumDark, 0, 0.15, s * 1.45, 'x', 14);
    addSubThruster(g, -5.1, 0.15, s * 1.45, 0.55);
  }
  // Central spine deck
  addBox(g, 8.8, 0.55, 3.2, MAT.slate, 0, 0.65, 0);
  // 4 pressurized cargo canisters
  for (let i = 0; i < 4; i++) {
    const cx = -3.1 + i * 1.9;
    addCyl(g, 0.72, 0.72, 2.2, MAT.bronze, cx, 1.15, 0, 12);
    addRing(g, 0.75, 0.08, MAT.cyan, cx, 2.25, 0, 16);
  }
  // Forward bridge dome
  addBox(g, 2.2, 1.4, 2.4, MAT.titanium, 3.4, 1.2, 0);
  addSphere(g, 1.15, MAT.domeGlass, 4.2, 1.85, 0, 14, 10);
  addSubHeadlights(g, 5.2, 1.35, 0.85);
  return g;
}

// ---------------------------------------------------------------------------
// 1 STREET FURNITURE (biolum-beacon-lamp.glb)
// ---------------------------------------------------------------------------

/** 25. Bioluminescent Street Beacon. */
function buildBiolumBeaconLamp() {
  const g = new THREE.Group();
  g.name = 'biolum-beacon-lamp';
  addCyl(g, 0.26, 0.36, 0.45, MAT.titaniumDark, 0, 0, 0, 10);
  addCyl(g, 0.1, 0.15, 3.4, MAT.titanium, 0, 0.45, 0, 10);
  addRing(g, 0.18, 0.05, MAT.bronze, 0, 3.85, 0, 14);
  // Bioluminescent lantern cage & orb
  addSphere(g, 0.34, MAT.cyan, 0, 4.22, 0, 12, 10);
  addRing(g, 0.42, 0.04, MAT.bronze, 0, 4.22, 0, 16);
  addCone(g, 0.38, 0.35, MAT.titaniumDark, 0, 4.52, 0, 10);
  return g;
}

// ---------------------------------------------------------------------------
// Export all 25 GLB files
// ---------------------------------------------------------------------------

const MODELS = [
  ['bubble-pod-habitat.glb', buildBubblePodHabitat],
  ['coral-biodome.glb', buildCoralBiodome],
  ['tiered-aqua-tower.glb', buildTieredAquaTower],
  ['deep-sea-manor-dome.glb', buildDeepSeaManorDome],
  ['ocean-command-dome.glb', buildOceanCommandDome],
  ['abyssal-spire-beacon.glb', buildAbyssalSpireBeacon],
  ['aqua-theater-dome.glb', buildAquaTheaterDome],
  ['deep-marine-museum.glb', buildDeepMarineMuseum],
  ['sub-racing-arena.glb', buildSubRacingArena],
  ['maritime-tribunal-dome.glb', buildMaritimeTribunalDome],
  ['reef-warden-station.glb', buildReefWardenStation],
  ['thermal-containment-bay.glb', buildThermalContainmentBay],
  ['hyperbaric-medbay.glb', buildHyperbaricMedbay],
  ['oceanography-academy.glb', buildOceanographyAcademy],
  ['desalination-hydro-core.glb', buildDesalinationHydroCore],
  ['bioluminescent-kelp-garden.glb', buildBioluminescentKelpGarden],
  ['mini-sub-pod.glb', buildMiniSubPod],
  ['glass-bathysphere.glb', buildGlassBathysphere],
  ['aqua-shuttle-sub.glb', buildAquaShuttleSub],
  ['reef-taxi-sub.glb', buildReefTaxiSub],
  ['warden-patrol-sub.glb', buildWardenPatrolSub],
  ['salvage-fire-sub.glb', buildSalvageFireSub],
  ['research-submersible.glb', buildResearchSubmersible],
  ['heavy-cargo-sub.glb', buildHeavyCargoSub],
  ['biolum-beacon-lamp.glb', buildBiolumBeaconLamp],
];

async function exportGLB(root, filePath) {
  const exporter = new GLTFExporter();
  const ab = await new Promise((resolve, reject) => {
    exporter.parse(root, resolve, reject, { binary: true });
  });
  await writeFile(filePath, Buffer.from(ab));
}

await mkdir(OUT_DIR, { recursive: true });
let totalBytes = 0;
for (const [filename, builder] of MODELS) {
  const scene = builder();
  const outPath = path.join(OUT_DIR, filename);
  await exportGLB(scene, outPath);
  const { stat } = await import('node:fs/promises');
  const s = await stat(outPath);
  totalBytes += s.size;
  console.log(`  ${filename.padEnd(34)} ${(s.size / 1024).toFixed(1)} KB`);
}
console.log(`Generated ${MODELS.length} Abyssal Reef Colony GLB models (${(totalBytes / 1024).toFixed(1)} KB total)`);
