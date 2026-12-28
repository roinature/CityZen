#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Age of Pyramids (dlc/age-of-pyramids).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addColonnade, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/age-of-pyramids/models');

const M = {
  sandstone: mat(0xdcc292, { roughness: 0.88 }),
  sandstoneDark: mat(0xb59868, { roughness: 0.92 }),
  mudbrick: mat(0xc49c66, { roughness: 0.94 }),
  limestone: mat(0xece0c6, { roughness: 0.84 }),
  gold: mat(0xdcb03a, { roughness: 0.34, metalness: 0.78 }),
  lapis: mat(0x214980, { roughness: 0.62, metalness: 0.1 }),
  turquoise: mat(0x2b8c8a, { roughness: 0.55 }),
  crimson: mat(0x9a3026, { roughness: 0.8 }),
  cedar: mat(0x6e4728, { roughness: 0.88 }),
  palm: mat(0x457a36, { roughness: 0.9 }),
  linen: mat(0xf2e8d2, { roughness: 0.9 }),
  water: mat(0x2c7c96, { roughness: 0.2, metalness: 0.15 }),
  dark: mat(0x241e18, { roughness: 0.95 }),
};

function addPylonGate(g, w, h, d, x, y, z) {
  addBox(g, w * 0.36, h, d, M.sandstone, x - w * 0.3, y, z);
  addBox(g, w * 0.36, h, d, M.sandstone, x + w * 0.3, y, z);
  addBox(g, w * 0.96, 0.5, d * 1.08, M.lapis, x, y + h, z);
  addBox(g, w * 0.32, h * 0.65, d * 0.8, M.dark, x, y, z);
}

function buildNileCistern() {
  const g = new THREE.Group();
  g.name = 'nile-cistern';
  // Stepped sandstone reservoir tower with raised water basin & timber shaduf beam
  addBox(g, 10.6, 0.6, 10.6, M.sandstoneDark, 0, 0, 0);
  addBox(g, 6.8, 5.4, 6.8, M.sandstone, 0, 0.6, 0);
  addBox(g, 7.2, 0.5, 7.2, M.turquoise, 0, 6.0, 0);
  addBox(g, 5.8, 0.35, 5.8, M.water, 0, 6.3, 0);
  // Shaduf lifting pole
  addCyl(g, 0.16, 0.2, 4.4, M.cedar, 3.8, 0.6, 2.8, 8);
  const beam = addBox(g, 5.2, 0.2, 0.2, M.cedar, 2.2, 4.6, 2.8);
  beam.rotation.z = 0.28;
  return g;
}

function buildMedjayCitadel() {
  const g = new THREE.Group();
  g.name = 'medjay-citadel';
  addBox(g, 17, 0.6, 17, M.sandstoneDark, 0, 0, 0);
  // Fortified mudbrick & sandstone garrison with twin pylon towers
  addBox(g, 14.2, 5.2, 11.4, M.mudbrick, 0, 0.6, -1.2);
  addPylonGate(g, 11.2, 6.8, 2.6, 0, 0.6, 4.8);
  for (const bx of [-4.8, 4.8]) {
    addBox(g, 0.9, 2.8, 0.15, M.crimson, bx, 3.6, 6.2);
    addCone(g, 0.45, 1.0, M.gold, bx, 7.9, 4.8, 4);
  }
  return g;
}

function buildEgyptPrison() {
  const g = new THREE.Group();
  g.name = 'egypt-prison';
  addBox(g, 11.2, 0.5, 11.2, M.sandstoneDark, 0, 0, 0);
  // Thick battered mudbrick walled compound
  addBox(g, 9.2, 4.6, 9.2, M.mudbrick, 0, 0.5, 0);
  addBox(g, 9.6, 0.45, 9.6, M.sandstone, 0, 5.1, 0);
  addBox(g, 2.2, 2.8, 0.6, M.dark, 0, 0.5, 4.5);
  for (const cx of [-4.2, 4.2]) {
    addBox(g, 1.8, 6.0, 1.8, M.sandstone, cx, 0.5, -4.2);
  }
  return g;
}

function buildNileFirePost() {
  const g = new THREE.Group();
  g.name = 'nile-fire-post';
  addBox(g, 11.0, 0.5, 11.0, M.sandstoneDark, 0, 0, 0);
  addBox(g, 8.0, 4.2, 7.2, M.mudbrick, 0, 0.5, -0.8);
  addBox(g, 8.4, 0.4, 7.6, M.crimson, 0, 4.7, -0.8);
  // Water-jar reservoir pool in forecourt
  addBox(g, 5.6, 0.9, 2.6, M.sandstone, 0, 0.5, 3.6);
  addBox(g, 4.8, 0.3, 1.9, M.water, 0, 1.15, 3.6);
  // Watchtower
  addBox(g, 2.4, 7.4, 2.4, M.sandstone, -3.2, 0.5, -2.4);
  return g;
}

function buildNileFireHq() {
  const g = new THREE.Group();
  g.name = 'nile-fire-hq';
  addBox(g, 17, 0.6, 17, M.sandstoneDark, 0, 0, 0);
  addBox(g, 14.0, 5.4, 9.6, M.sandstone, 0, 0.6, -2.0);
  addBox(g, 14.6, 0.5, 10.2, M.crimson, 0, 6.0, -2.0);
  // Twin cistern basins & grand lookout tower
  addBox(g, 3.6, 9.4, 3.6, M.limestone, 0, 0.6, -2.4);
  addCone(g, 2.0, 2.2, M.gold, 0, 10.0, -2.4, 4);
  for (const bx of [-4.2, 4.2]) {
    addBox(g, 5.4, 1.0, 3.8, M.sandstone, bx, 0.6, 5.0);
    addBox(g, 4.6, 0.3, 3.0, M.water, bx, 1.35, 5.0);
  }
  return g;
}

function buildScribeSchool() {
  const g = new THREE.Group();
  g.name = 'scribe-school';
  addBox(g, 11.4, 0.45, 11.4, M.sandstoneDark, 0, 0, 0);
  addBox(g, 9.2, 4.0, 6.8, M.limestone, 0, 0.45, -1.2);
  addBox(g, 9.6, 0.4, 7.2, M.lapis, 0, 4.45, -1.2);
  addColonnade(g, 4, 7.2, 0.45, 3.6, 0.28, 3.8, M.sandstone);
  addBox(g, 8.2, 0.4, 2.2, M.sandstone, 0, 4.25, 3.0);
  return g;
}

function buildHealingClinic() {
  const g = new THREE.Group();
  g.name = 'healing-clinic';
  addBox(g, 11.2, 0.45, 11.2, M.sandstoneDark, 0, 0, 0);
  addBox(g, 8.6, 4.2, 7.4, M.limestone, 0, 0.45, -0.6);
  addBox(g, 9.0, 0.45, 7.8, M.turquoise, 0, 4.65, -0.6);
  addColonnade(g, 4, 6.8, 0.45, 3.8, 0.26, 3.8, M.limestone);
  addBox(g, 7.8, 0.35, 1.8, M.sandstone, 0, 4.25, 3.4);
  // Gold ankh emblem on facade
  addBox(g, 0.35, 1.8, 0.2, M.gold, 0, 2.0, 3.15);
  addBox(g, 1.2, 0.3, 0.2, M.gold, 0, 2.9, 3.15);
  return g;
}

function buildSphinxAvenue() {
  const g = new THREE.Group();
  g.name = 'sphinx-avenue';
  addBox(g, 12.0, 0.35, 12.0, M.sandstoneDark, 0, 0, 0);
  // Flagstone processional walkway flanked by 4 seated sandstone sphinxes & twin obelisks
  addBox(g, 4.2, 0.15, 11.6, M.limestone, 0, 0.35, 0);
  for (const sx of [-3.4, 3.4]) {
    for (const sz of [-2.4, 2.4]) {
      addBox(g, 1.8, 0.7, 3.0, M.sandstone, sx, 0.35, sz);
      addBox(g, 1.3, 1.1, 2.2, M.limestone, sx, 1.05, sz);
      addBox(g, 0.9, 1.2, 0.9, M.gold, sx, 2.0, sz + 0.6);
    }
  }
  for (const ox of [-3.4, 3.4]) {
    addBox(g, 0.9, 4.6, 0.9, M.sandstone, ox, 0.35, -4.8);
    addCone(g, 0.65, 1.1, M.gold, ox, 4.95, -4.8, 4);
  }
  return g;
}

function buildNileDock() {
  const g = new THREE.Group();
  g.name = 'nile-dock';
  addDockPier(g, 11.5, 11.5, M.sandstone, M.cedar, 1.3);
  // Linen-shaded loading pavilion & stacked papyrus/grain crates
  for (const [px, pz] of [[-3.2, -4.2], [3.2, -4.2], [-3.2, -1.0], [3.2, -1.0]]) {
    addCyl(g, 0.18, 0.22, 3.0, M.cedar, px, 1.3, pz, 8);
  }
  addBox(g, 7.2, 0.22, 4.0, M.linen, 0, 4.3, -2.6);
  for (const bx of [-3.0, -1.8, 2.2, 3.4]) {
    addBox(g, 1.0, 0.9, 1.0, M.mudbrick, bx, 1.3, 2.6);
  }
  return g;
}

function buildEgyptBazaar() {
  const g = new THREE.Group();
  g.name = 'egypt-bazaar';
  addBox(g, 10.6, 0.35, 10.6, M.sandstoneDark, 0, 0, 0);
  addBox(g, 8.4, 3.8, 6.8, M.mudbrick, 0, 0.35, -1.0);
  addBox(g, 8.8, 0.35, 7.2, M.sandstone, 0, 4.15, -1.0);
  // Linen sun canopy & spice stalls
  const awning = addBox(g, 7.8, 0.16, 2.6, M.linen, 0, 3.0, 3.4);
  awning.rotation.x = 0.18;
  for (const sx of [-2.4, 2.4]) {
    addBox(g, 2.4, 0.9, 1.2, M.cedar, sx, 0.35, 3.4);
  }
  return g;
}

function buildEgyptSouk() {
  const g = new THREE.Group();
  g.name = 'egypt-souk';
  addBox(g, 16.5, 0.4, 16.5, M.sandstoneDark, 0, 0, 0);
  // Colonnaded courtyard souk with colorful shade awnings
  addBox(g, 14.2, 4.6, 5.2, M.sandstone, 0, 0.4, -4.6);
  addBox(g, 14.6, 0.4, 5.6, M.lapis, 0, 5.0, -4.6);
  for (const sx of [-5.4, 5.4]) {
    addBox(g, 3.4, 4.2, 9.6, M.mudbrick, sx, 0.4, 2.0);
  }
  // Market tents in court
  for (const sx of [-2.4, 2.4]) {
    addBox(g, 3.0, 0.18, 2.6, sx < 0 ? M.crimson : M.turquoise, sx, 2.8, 3.2);
    addBox(g, 2.6, 0.9, 1.6, M.cedar, sx, 0.4, 3.2);
  }
  return g;
}

function buildEgyptKiln() {
  const g = new THREE.Group();
  g.name = 'egypt-kiln';
  addBox(g, 11.0, 0.35, 11.0, M.sandstoneDark, 0, 0, 0);
  addBox(g, 6.8, 3.4, 7.2, M.mudbrick, -1.6, 0.35, -0.6);
  // Twin domed beehive brick kilns
  addCyl(g, 1.4, 1.8, 3.2, M.sandstone, 3.2, 0.35, -1.8, 12);
  addCone(g, 1.5, 1.4, M.mudbrick, 3.2, 3.55, -1.8, 12);
  addCyl(g, 1.2, 1.6, 2.6, M.sandstone, 3.2, 0.35, 2.2, 12);
  addCone(g, 1.3, 1.2, M.mudbrick, 3.2, 2.95, 2.2, 12);
  return g;
}

function buildEgyptQuarry() {
  const g = new THREE.Group();
  g.name = 'egypt-quarry';
  addBox(g, 16.8, 0.4, 16.8, M.sandstoneDark, 0, 0, 0);
  // Stepped limestone cutting benches & stacked monolith blocks
  addBox(g, 14.0, 3.6, 5.4, M.limestone, 0, 0.4, -4.4);
  addBox(g, 12.0, 2.4, 3.6, M.sandstone, -1.0, 4.0, -5.0);
  // Timber A-frame lifting crane & cut blocks
  addCyl(g, 0.22, 0.26, 6.2, M.cedar, -3.6, 0.4, 2.8, 8);
  addCyl(g, 0.22, 0.26, 6.2, M.cedar, 3.6, 0.4, 2.8, 8);
  addBox(g, 8.0, 0.35, 0.35, M.cedar, 0, 6.2, 2.8);
  for (const bx of [-3.6, 0, 3.6]) {
    addBox(g, 2.4, 1.6, 2.2, M.limestone, bx, 0.4, 5.2);
  }
  return g;
}

const MODELS = [
  ['nile-cistern.glb', buildNileCistern],
  ['medjay-citadel.glb', buildMedjayCitadel],
  ['egypt-prison.glb', buildEgyptPrison],
  ['nile-fire-post.glb', buildNileFirePost],
  ['nile-fire-hq.glb', buildNileFireHq],
  ['scribe-school.glb', buildScribeSchool],
  ['healing-clinic.glb', buildHealingClinic],
  ['sphinx-avenue.glb', buildSphinxAvenue],
  ['nile-dock.glb', buildNileDock],
  ['egypt-bazaar.glb', buildEgyptBazaar],
  ['egypt-souk.glb', buildEgyptSouk],
  ['egypt-kiln.glb', buildEgyptKiln],
  ['egypt-quarry.glb', buildEgyptQuarry],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/age-of-pyramids/models/${file}`);
}
