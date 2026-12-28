#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Polynesian Island (dlc/polynesian-island).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addHipRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/polynesian-island/models');

const M = {
  bamboo: mat(0xb89658, { roughness: 0.86 }),
  koa: mat(0x6e4226, { roughness: 0.86 }),
  koaDark: mat(0x472916, { roughness: 0.9 }),
  thatch: mat(0xcfa85c, { roughness: 0.96 }),
  thatchDark: mat(0xa6823f, { roughness: 0.96 }),
  basalt: mat(0x52565c, { roughness: 0.92 }),
  coral: mat(0xdfd3be, { roughness: 0.88 }),
  palm: mat(0x3b7a38, { roughness: 0.9 }),
  sand: mat(0xe5cfa0, { roughness: 0.95 }),
  tapa: mat(0xf0e1c4, { roughness: 0.88 }),
  crimson: mat(0x9e3028, { roughness: 0.82 }),
  teal: mat(0x227c85, { roughness: 0.45 }),
};

function addPalmTree(g, x, y, z, h = 4.6) {
  addCyl(g, 0.16, 0.24, h, M.koa, x, y, z, 8);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const frond = addBox(g, 0.55, 0.12, 2.2, M.palm, x + Math.cos(a) * 0.9, y + h - 0.1, z + Math.sin(a) * 0.9, -a);
    frond.rotation.x = 0.25;
  }
}

function buildGrandFaleFono() {
  const g = new THREE.Group();
  g.name = 'grand-fale-fono';
  // Stepped basalt ceremonial terrace + monumental open-sided oval Fale Fono council pavilion
  addBox(g, 17, 0.8, 17, M.basalt, 0, 0, 0);
  addBox(g, 14, 0.6, 14, M.coral, 0, 0.8, 0);
  // Ring of carved koa pillars
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    addCyl(g, 0.26, 0.3, 3.8, M.koaDark, Math.cos(a) * 5.6, 1.4, Math.sin(a) * 4.6, 8);
  }
  // Towering thatched domed roof
  addCone(g, 6.8, 5.2, M.thatch, 0, 5.0, 0, 12);
  addCone(g, 2.2, 1.6, M.thatchDark, 0, 9.4, 0, 12);
  // Ceremonial tiki posts at front stairs
  addCyl(g, 0.42, 0.48, 2.6, M.koa, -2.6, 1.4, 6.2, 8);
  addCyl(g, 0.42, 0.48, 2.6, M.koa, 2.6, 1.4, 6.2, 8);
  return g;
}

function buildMoaiMonument() {
  const g = new THREE.Group();
  g.name = 'moai-monument';
  // Stepped basalt ahu platform with 3 monolithic carved stone figures
  addBox(g, 11.5, 0.8, 11.5, M.sand, 0, 0, 0);
  addBox(g, 9.6, 1.4, 4.8, M.basalt, 0, 0.8, -1.0);
  for (const [mx, scale] of [[-3.0, 0.85], [0, 1.15], [3.0, 0.85]]) {
    const h = 4.6 * scale;
    addBox(g, 1.5 * scale, h, 1.2 * scale, M.basalt, mx, 2.2, -1.0);
    // Brow ridge & nose
    addBox(g, 1.56 * scale, 0.36 * scale, 0.35 * scale, M.basalt, mx, 2.2 + h * 0.72, -1.0 + 0.65 * scale);
    addBox(g, 0.38 * scale, 1.2 * scale, 0.4 * scale, M.basalt, mx, 2.2 + h * 0.45, -1.0 + 0.65 * scale);
    // Red scoria pukao topknot
    addCyl(g, 0.58 * scale, 0.64 * scale, 0.75 * scale, M.crimson, mx, 2.2 + h, -1.0, 10);
  }
  addPalmTree(g, -4.4, 0.8, 3.8, 4.2);
  addPalmTree(g, 4.4, 0.8, 3.8, 4.0);
  return g;
}

function buildWayfinderHarbor() {
  const g = new THREE.Group();
  g.name = 'wayfinder-harbor';
  addDockPier(g, 16, 16, M.bamboo, M.koaDark, 1.4);
  // Twin thatched double-hull canoe sheds (halau wa'a)
  for (const sx of [-4.4, 4.4]) {
    for (const [px, pz] of [[-2.2, -5.8], [2.2, -5.8], [-2.2, 0.2], [2.2, 0.2]]) {
      addCyl(g, 0.2, 0.24, 3.4, M.koaDark, sx + px, 1.4, pz, 8);
    }
    addGableRoof(g, 5.6, 3.2, 7.6, M.thatch, sx, 4.8, -2.8);
  }
  // Star-compass stone navigation ring on central quay
  addCyl(g, 2.2, 2.4, 0.35, M.coral, 0, 1.4, 4.2, 16);
  addCyl(g, 0.35, 0.45, 2.8, M.koa, 0, 1.75, 4.2, 8);
  return g;
}

function buildAncestralMarae() {
  const g = new THREE.Group();
  g.name = 'ancestral-marae';
  addBox(g, 12, 0.4, 12, M.sand, 0, 0, 0);
  // Stepped basalt & coral ceremonial temple court
  addBox(g, 9.6, 1.0, 8.8, M.basalt, 0, 0.4, -0.6);
  addBox(g, 7.2, 0.8, 4.0, M.coral, 0, 1.4, -2.4);
  // Upright ancestral backrest stones
  for (const sx of [-2.4, 0, 2.4]) {
    addBox(g, 0.85, 2.4, 0.35, M.basalt, sx, 2.2, -3.2);
  }
  // Carved timber altar frame
  addBox(g, 3.4, 0.25, 1.6, M.koa, 0, 2.8, 1.2);
  for (const [px, pz] of [[-1.5, 0.6], [1.5, 0.6], [-1.5, 1.8], [1.5, 1.8]]) {
    addCyl(g, 0.14, 0.16, 1.6, M.koaDark, px, 1.4, pz, 6);
  }
  addPalmTree(g, -4.6, 0.4, 4.2, 4.4);
  addPalmTree(g, 4.6, 0.4, 4.2, 4.0);
  return g;
}

function buildTikiTerrace() {
  const g = new THREE.Group();
  g.name = 'tiki-terrace';
  addBox(g, 12, 0.35, 12, M.sand, 0, 0, 0);
  addCyl(g, 4.6, 5.0, 0.5, M.coral, 0, 0.35, 0, 14);
  // Ring of 5 carved wooden tiki totems around central lagoon pool
  addCyl(g, 2.0, 2.0, 0.25, M.teal, 0, 0.7, 0, 14);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const tx = Math.cos(a) * 3.5;
    const tz = Math.sin(a) * 3.5;
    addCyl(g, 0.45, 0.52, 3.4, M.koaDark, tx, 0.85, tz, 8);
    addBox(g, 0.72, 0.28, 0.72, M.crimson, tx, 3.2, tz);
  }
  addPalmTree(g, -4.5, 0.35, -4.2, 4.5);
  addPalmTree(g, 4.5, 0.35, 4.2, 4.2);
  return g;
}

function buildLagoonDock() {
  const g = new THREE.Group();
  g.name = 'lagoon-dock';
  addDockPier(g, 11.2, 11.2, M.bamboo, M.koaDark, 1.2);
  // Small thatched shade hut at the landward end
  for (const [px, pz] of [[-2.6, -4.4], [2.6, -4.4], [-2.6, -1.2], [2.6, -1.2]]) {
    addCyl(g, 0.16, 0.18, 2.8, M.koa, px, 1.2, pz, 8);
  }
  addHipRoof(g, 6.2, 2.2, 4.2, M.thatch, 0, 4.0, -2.8);
  // Outrigger canoe resting beside the pier deck
  addBox(g, 5.2, 0.6, 1.0, M.koa, 0.8, 1.2, 2.6);
  addBox(g, 4.4, 0.2, 0.24, M.bamboo, 0.8, 1.3, 4.0);
  return g;
}

function buildIslandMarketHale() {
  const g = new THREE.Group();
  g.name = 'island-market-hale';
  addBox(g, 10.6, 0.35, 10.6, M.sand, 0, 0, 0);
  addBox(g, 8.2, 0.45, 7.6, M.coral, 0, 0.35, -0.4);
  for (const [px, pz] of [[-3.4, -3.4], [3.4, -3.4], [-3.4, 2.4], [3.4, 2.4]]) {
    addCyl(g, 0.2, 0.24, 3.0, M.koa, px, 0.8, pz, 8);
  }
  addHipRoof(g, 9.2, 2.8, 8.4, M.thatch, 0, 3.8, -0.5);
  // Woven fruit & craft stalls
  for (const sx of [-2.2, 2.2]) {
    addBox(g, 2.4, 0.9, 1.3, M.bamboo, sx, 0.8, 1.8);
    addBox(g, 2.0, 0.15, 1.0, M.tapa, sx, 1.7, 1.8);
  }
  return g;
}

function buildFeastPavilion() {
  const g = new THREE.Group();
  g.name = 'feast-pavilion';
  addBox(g, 16.5, 0.4, 16.5, M.sand, 0, 0, 0);
  addBox(g, 14.0, 0.6, 12.5, M.basalt, 0, 0.4, -0.6);
  // Grand double-tiered thatched trading pavilion
  for (const [px, pz] of [[-5.6, -5.4], [0, -5.4], [5.6, -5.4], [-5.6, 3.4], [0, 3.4], [5.6, 3.4]]) {
    addCyl(g, 0.24, 0.28, 3.6, M.koaDark, px, 1.0, pz, 8);
  }
  addGableRoof(g, 13.4, 3.8, 10.4, M.thatch, 0, 4.6, -1.0);
  // Tapa banners & trade tables
  for (const sx of [-3.6, 3.6]) {
    addBox(g, 3.6, 0.9, 1.6, M.koa, sx, 1.0, 1.4);
    addBox(g, 3.2, 0.14, 1.3, M.crimson, sx, 1.9, 1.4);
  }
  addPalmTree(g, -6.4, 0.4, 6.2, 4.6);
  addPalmTree(g, 6.4, 0.4, 6.2, 4.4);
  return g;
}

function buildTapaWorkshop() {
  const g = new THREE.Group();
  g.name = 'tapa-workshop';
  addBox(g, 10.8, 0.35, 10.8, M.sand, 0, 0, 0);
  // Open-sided barkcloth beating & weaving shed
  for (const [px, pz] of [[-3.6, -3.6], [3.6, -3.6], [-3.6, 1.4], [3.6, 1.4]]) {
    addCyl(g, 0.18, 0.22, 2.9, M.koa, px, 0.35, pz, 8);
  }
  addGableRoof(g, 8.6, 2.4, 6.2, M.thatchDark, 0, 3.25, -1.1);
  // Drying racks draped with cream & crimson tapa cloth
  for (const sx of [-2.4, 2.4]) {
    addCyl(g, 0.1, 0.12, 2.2, M.bamboo, sx - 1.2, 0.35, 3.6, 6);
    addCyl(g, 0.1, 0.12, 2.2, M.bamboo, sx + 1.2, 0.35, 3.6, 6);
    addBox(g, 2.2, 1.4, 0.12, sx < 0 ? M.tapa : M.crimson, sx, 0.9, 3.6);
  }
  return g;
}

function buildCanoeYard() {
  const g = new THREE.Group();
  g.name = 'canoe-yard';
  addBox(g, 16.5, 0.4, 16.5, M.sand, 0, 0, 0);
  // Long thatched canoe-carving halau
  for (const [px, pz] of [[-6.0, -5.8], [0, -5.8], [6.0, -5.8], [-6.0, -0.4], [0, -0.4], [6.0, -0.4]]) {
    addCyl(g, 0.22, 0.26, 3.4, M.koaDark, px, 0.4, pz, 8);
  }
  addGableRoof(g, 13.8, 3.2, 6.8, M.thatch, 0, 3.8, -3.1);
  // Twin voyaging catamaran hulls being carved on log cradles
  addBox(g, 11.2, 1.2, 1.4, M.koa, 0, 1.0, 2.4);
  addBox(g, 11.2, 1.2, 1.4, M.koa, 0, 1.0, 4.8);
  addBox(g, 5.4, 0.25, 3.6, M.bamboo, 0, 2.2, 3.6);
  return g;
}

const MODELS = [
  ['grand-fale-fono.glb', buildGrandFaleFono],
  ['moai-monument.glb', buildMoaiMonument],
  ['wayfinder-harbor.glb', buildWayfinderHarbor],
  ['ancestral-marae.glb', buildAncestralMarae],
  ['tiki-terrace.glb', buildTikiTerrace],
  ['lagoon-dock.glb', buildLagoonDock],
  ['island-market-hale.glb', buildIslandMarketHale],
  ['feast-pavilion.glb', buildFeastPavilion],
  ['tapa-workshop.glb', buildTapaWorkshop],
  ['canoe-yard.glb', buildCanoeYard],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/polynesian-island/models/${file}`);
}
