#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Imperial Rome (dlc/roman-times).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addColonnade, addArch, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/roman-times/models');

const M = {
  travertine: mat(0xe3d6be, { roughness: 0.86 }),
  stoneDark: mat(0x9a8f7b, { roughness: 0.92 }),
  marble: mat(0xf3eee4, { roughness: 0.72 }),
  terracotta: mat(0xb85233, { roughness: 0.84 }),
  terracottaDark: mat(0x8e3d24, { roughness: 0.88 }),
  plaster: mat(0xead9be, { roughness: 0.88 }),
  ochre: mat(0xcf9b5a, { roughness: 0.86 }),
  crimson: mat(0x8e2424, { roughness: 0.76 }),
  oak: mat(0x6e4b2c, { roughness: 0.88 }),
  oakDark: mat(0x4a311c, { roughness: 0.9 }),
  bronze: mat(0x8c6d3f, { roughness: 0.42, metalness: 0.65 }),
  water: mat(0x3a7a96, { roughness: 0.2, metalness: 0.15 }),
  darkHole: mat(0x1f2226, { roughness: 0.95 }),
  cloth: mat(0xf1e5cf, { roughness: 0.9 }),
};

function buildCloacaPump() {
  const g = new THREE.Group();
  g.name = 'cloaca-pump';
  // Travertine platform & arched vaulted drain house
  addBox(g, 11, 0.8, 11, M.stoneDark, 0, 0, 0);
  addBox(g, 8.5, 4.2, 7.2, M.travertine, 0, 0.8, -0.6);
  addGableRoof(g, 9.2, 2.2, 8.0, M.terracotta, 0, 5.0, -0.6);
  // Front arched sluice opening + bronze grate
  addArch(g, 3.6, 2.8, 1.2, M.marble, 0, 0.8, 3.0);
  addBox(g, 2.2, 2.4, 0.3, M.darkHole, 0, 0.8, 2.9);
  // Settling channel basin in front
  addBox(g, 6.2, 0.9, 2.8, M.travertine, 0, 0.8, 4.0);
  addBox(g, 5.2, 0.3, 2.0, M.water, 0, 1.45, 4.0);
  // Twin ventilation chimneys
  addCyl(g, 0.55, 0.65, 2.4, M.travertine, -2.6, 5.4, -1.8, 10);
  addCyl(g, 0.55, 0.65, 2.4, M.travertine, 2.6, 5.4, -1.8, 10);
  return g;
}

function buildCloacaOutfall() {
  const g = new THREE.Group();
  g.name = 'cloaca-outfall';
  // Monumental Roman triple-arch Cloaca Maxima outfall & settling complex
  addBox(g, 18, 1.0, 18, M.stoneDark, 0, 0, 0);
  // Rear vaulted hall
  addBox(g, 15.5, 5.6, 8.0, M.travertine, 0, 1.0, -3.5);
  addGableRoof(g, 16.4, 3.0, 8.8, M.terracotta, 0, 6.6, -3.5);
  // Triple outfall arches along the front facade
  for (const ax of [-4.6, 0, 4.6]) {
    addArch(g, 4.0, 3.8, 1.4, M.marble, ax, 1.0, 0.7);
    addBox(g, 2.4, 3.2, 0.4, M.darkHole, ax, 1.0, 0.5);
  }
  // Twin terraced settling basins
  for (const bx of [-4.2, 4.2]) {
    addBox(g, 6.8, 1.2, 5.8, M.travertine, bx, 1.0, 5.0);
    addBox(g, 5.8, 0.3, 4.8, M.water, bx, 1.95, 5.0);
  }
  // Central bronze-capped obelisk marker
  addBox(g, 1.6, 2.8, 1.6, M.marble, 0, 1.0, 5.0);
  addCone(g, 0.7, 1.2, M.bronze, 0, 3.8, 5.0, 4);
  return g;
}

function buildNavaliaDock() {
  const g = new THREE.Group();
  g.name = 'navalia-dock';
  addDockPier(g, 12, 12, M.travertine, M.oakDark, 1.4);
  // Timber & terracotta boat-shed portico along back edge
  addBox(g, 9.6, 0.4, 4.2, M.stoneDark, 0, 1.4, -3.2);
  addColonnade(g, 5, 8.4, 1.8, -1.5, 0.28, 3.2, M.travertine);
  addColonnade(g, 5, 8.4, 1.8, -4.8, 0.28, 3.2, M.travertine);
  addGableRoof(g, 10.2, 2.0, 4.8, M.terracotta, 0, 5.0, -3.15);
  // Timber loading crane & amphora crates on the quay
  addCyl(g, 0.22, 0.28, 4.4, M.oak, 3.6, 1.4, 2.2, 8);
  addBox(g, 3.4, 0.24, 0.24, M.oak, 2.3, 5.2, 2.2);
  for (const [ax, az] of [[-3.4, 2.2], [-2.5, 2.6], [-3.2, 3.1]]) {
    addCyl(g, 0.26, 0.32, 0.95, M.terracottaDark, ax, 1.4, az, 8);
  }
  // Mooring bollards
  for (const bx of [-4.8, -1.6, 1.6, 4.8]) {
    addCyl(g, 0.24, 0.28, 0.85, M.stoneDark, bx, 1.4, 5.2, 8);
  }
  return g;
}

function buildTaberna() {
  const g = new THREE.Group();
  g.name = 'roman-taberna';
  // Two-story Roman street-front shop (taberna) with striped awning & counters
  addBox(g, 11.2, 0.4, 10.8, M.stoneDark, 0, 0, 0);
  addBox(g, 10.0, 6.2, 8.6, M.plaster, 0, 0.4, -0.5);
  addGableRoof(g, 10.8, 2.4, 9.4, M.terracotta, 0, 6.6, -0.5);
  // Ground-floor wide shop arches & masonry counter
  for (const ax of [-2.8, 2.8]) {
    addBox(g, 3.4, 2.6, 0.5, M.darkHole, ax, 0.4, 3.7);
    addBox(g, 3.2, 1.0, 0.8, M.travertine, ax, 0.4, 4.0);
  }
  // Crimson & linen market awning over the streetfront
  const awning = addBox(g, 9.6, 0.2, 2.4, M.crimson, 0, 3.4, 4.6);
  awning.rotation.x = 0.22;
  addBox(g, 9.6, 0.22, 0.45, M.cloth, 0, 3.15, 5.6);
  // Amphorae & market crates out front
  for (const ax of [-4.0, -3.3, 3.4, 4.1]) {
    addCyl(g, 0.22, 0.28, 0.85, M.terracottaDark, ax, 0.4, 4.7, 8);
  }
  return g;
}

function buildMacellum() {
  const g = new THREE.Group();
  g.name = 'roman-macellum';
  // Colonnaded Roman courtyard market (Macellum) with central tholos pavilion
  addBox(g, 17.5, 0.5, 17.5, M.stoneDark, 0, 0, 0);
  // Perimeter wings (U-shape around central market court)
  addBox(g, 16.0, 4.8, 3.6, M.travertine, 0, 0.5, -6.2);
  addGableRoof(g, 16.6, 1.8, 4.2, M.terracotta, 0, 5.3, -6.2);
  for (const sx of [-6.4, 6.4]) {
    addBox(g, 3.4, 4.4, 12.0, M.plaster, sx, 0.5, 1.2);
    addGableRoof(g, 4.0, 1.6, 12.6, M.terracotta, sx, 4.9, 1.2, Math.PI / 2);
  }
  // Central circular tholos market kiosk
  addCyl(g, 3.4, 3.6, 0.6, M.marble, 0, 0.5, 1.2, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addCyl(g, 0.22, 0.26, 3.4, M.marble, Math.cos(a) * 2.8, 1.1, 1.2 + Math.sin(a) * 2.8, 8);
  }
  addCone(g, 3.8, 2.2, M.terracotta, 0, 4.5, 1.2, 16);
  // Market stalls with colorful awnings
  for (const sx of [-3.4, 3.4]) {
    addBox(g, 2.2, 1.1, 1.4, M.oak, sx, 0.5, 6.2);
    addBox(g, 2.5, 0.16, 1.7, M.ochre, sx, 2.5, 6.2);
  }
  return g;
}

function buildFabrica() {
  const g = new THREE.Group();
  g.name = 'roman-fabrica';
  // Roman artisan workshop, smithy & brick kiln
  addBox(g, 11.4, 0.4, 11.4, M.stoneDark, 0, 0, 0);
  // Main workshop hall
  addBox(g, 7.6, 4.6, 8.8, M.travertine, -1.4, 0.4, -0.4);
  addGableRoof(g, 8.2, 2.2, 9.4, M.terracottaDark, -1.4, 5.0, -0.4);
  // Domed brick kiln & chimney stack on the right
  addCyl(g, 1.8, 2.2, 2.8, M.terracottaDark, 3.4, 0.4, -1.2, 12);
  addCone(g, 1.9, 1.8, M.terracotta, 3.4, 3.2, -1.2, 12);
  addCyl(g, 0.55, 0.72, 4.6, M.stoneDark, 3.4, 4.2, -1.2, 10);
  // Timber lean-to & stacked lumber/ingots in yard
  addBox(g, 3.4, 0.2, 3.2, M.oak, 3.2, 3.0, 2.8);
  for (const [px, pz] of [[1.8, 1.4], [4.6, 1.4], [1.8, 4.2], [4.6, 4.2]]) {
    addCyl(g, 0.14, 0.16, 2.6, M.oakDark, px, 0.4, pz, 6);
  }
  addBox(g, 2.2, 0.8, 1.2, M.oak, 3.2, 0.4, 2.8);
  return g;
}

function buildHorreum() {
  const g = new THREE.Group();
  g.name = 'roman-horreum';
  // Buttressed Roman brick & travertine warehouse / granary (Horreum)
  addBox(g, 17.6, 0.5, 17.6, M.stoneDark, 0, 0, 0);
  addBox(g, 15.2, 6.4, 11.6, M.terracottaDark, 0, 0.5, -1.4);
  addGableRoof(g, 16.0, 2.8, 12.4, M.terracotta, 0, 6.9, -1.4);
  // Exterior stone buttresses along the long facade
  for (let i = -3; i <= 3; i++) {
    addBox(g, 0.7, 6.0, 0.9, M.travertine, i * 2.2, 0.5, 4.5);
    addBox(g, 0.7, 6.0, 0.9, M.travertine, i * 2.2, 0.5, -7.3);
  }
  // Loading portico & stacked grain sacks / amphorae in forecourt
  addColonnade(g, 5, 10.0, 0.5, 6.8, 0.24, 3.2, M.travertine);
  addBox(g, 11.0, 0.3, 2.4, M.oak, 0, 3.7, 5.8);
  for (const sx of [-4.0, -2.4, 2.4, 4.0]) {
    addBox(g, 1.3, 1.0, 1.3, M.ochre, sx, 0.5, 6.0);
  }
  return g;
}

const MODELS = [
  ['cloaca-pump.glb', buildCloacaPump],
  ['cloaca-outfall.glb', buildCloacaOutfall],
  ['navalia-dock.glb', buildNavaliaDock],
  ['taberna.glb', buildTaberna],
  ['macellum.glb', buildMacellum],
  ['fabrica.glb', buildFabrica],
  ['horreum.glb', buildHorreum],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/roman-times/models/${file}`);
}
