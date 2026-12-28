#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Viking Norse Coast (dlc/viking-norse).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/viking-norse/models');

const M = {
  pine: mat(0x6b4c30, { roughness: 0.9 }),
  pineDark: mat(0x3f2b1a, { roughness: 0.92 }),
  timber: mat(0x8a643e, { roughness: 0.88 }),
  turf: mat(0x4c6b36, { roughness: 0.95 }),
  turfDark: mat(0x385226, { roughness: 0.96 }),
  stone: mat(0x7c7f82, { roughness: 0.92 }),
  stoneDark: mat(0x56595c, { roughness: 0.94 }),
  runeRed: mat(0x8f2820, { roughness: 0.78 }),
  sailCream: mat(0xe8dec6, { roughness: 0.88 }),
  sailBlue: mat(0x284e78, { roughness: 0.8 }),
  iron: mat(0x32353a, { roughness: 0.48, metalness: 0.72 }),
  ember: mat(0xff7a22, { roughness: 0.4, emissive: 0xff5a14, emissiveIntensity: 1.0 }),
  thatch: mat(0xb8964e, { roughness: 0.95 }),
};

function buildTimberStockade() {
  const g = new THREE.Group();
  g.name = 'timber-stockade';
  addBox(g, 11, 0.4, 11, M.stoneDark, 0, 0, 0);
  // Palisade logs around perimeter
  for (let i = -4; i <= 4; i++) {
    addCyl(g, 0.34, 0.38, 3.6, M.pineDark, i * 1.1, 0.4, -4.6, 8);
    if (Math.abs(i) > 1) addCyl(g, 0.34, 0.38, 3.6, M.pineDark, i * 1.1, 0.4, 4.6, 8);
    addCyl(g, 0.34, 0.38, 3.6, M.pineDark, -4.6, 0.4, i * 1.1, 8);
    addCyl(g, 0.34, 0.38, 3.6, M.pineDark, 4.6, 0.4, i * 1.1, 8);
  }
  // Corner watchtowers
  for (const [cx, cz] of [[-4.5, -4.5], [4.5, -4.5]]) {
    addBox(g, 2.2, 5.2, 2.2, M.pine, cx, 0.4, cz);
    addCone(g, 1.8, 1.8, M.pineDark, cx, 5.6, cz, 4);
  }
  // Inner timber holding blockhouse
  addBox(g, 5.4, 3.2, 4.4, M.timber, 0, 0.4, -0.6);
  addGableRoof(g, 6.0, 2.0, 5.0, M.turf, 0, 3.6, -0.6);
  return g;
}

function buildAlthingHall() {
  const g = new THREE.Group();
  g.name = 'althing-hall';
  // Great Norse curved-ridge assembly longhall & stone Law Rock court
  addBox(g, 17.5, 0.6, 17.5, M.turfDark, 0, 0, 0);
  // Main great hall
  addBox(g, 14.5, 4.4, 7.6, M.pineDark, 0, 0.6, -3.2);
  addGableRoof(g, 15.6, 4.6, 8.8, M.pine, 0, 5.0, -3.2);
  // Cross-gable entry hall with carved dragon-finial peaks
  addBox(g, 5.2, 4.4, 4.2, M.timber, 0, 0.6, 1.8);
  addGableRoof(g, 5.8, 3.4, 4.8, M.pineDark, 0, 5.0, 1.8, Math.PI / 2);
  addBox(g, 0.4, 1.6, 0.4, M.runeRed, 0, 8.4, 3.9);
  // Outdoor semicircular stone seating ring (Law Rock) in front
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI;
    addBox(g, 1.6, 0.9, 1.1, M.stone, Math.cos(a) * 4.8, 0.6, 3.8 + Math.sin(a) * 3.2, -a);
  }
  // Central runic speaker stone
  addBox(g, 1.0, 2.8, 0.45, M.stone, 0, 0.6, 5.4);
  addBox(g, 0.5, 1.8, 0.5, M.runeRed, 0, 1.0, 5.4);
  return g;
}

function buildRunestoneCircle() {
  const g = new THREE.Group();
  g.name = 'runestone-circle';
  addCyl(g, 5.6, 6.0, 0.5, M.turf, 0, 0, 0, 16);
  // Central towering carved runestone
  addBox(g, 1.6, 6.8, 0.75, M.stone, 0, 0.5, 0);
  addBox(g, 0.9, 4.6, 0.82, M.runeRed, 0, 1.4, 0);
  // Ring of 8 standing stones
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const h = 2.4 + (i % 3) * 0.5;
    addBox(g, 0.9, h, 0.5, M.stoneDark, Math.cos(a) * 4.2, 0.5, Math.sin(a) * 4.2, -a);
  }
  return g;
}

function buildLongshipHarbor() {
  const g = new THREE.Group();
  g.name = 'longship-harbor';
  addDockPier(g, 16, 16, M.pine, M.pineDark, 1.4);
  // Twin longship boathouses (naust) with turf roofs
  for (const sx of [-4.4, 4.4]) {
    addBox(g, 5.6, 3.4, 8.2, M.pineDark, sx, 1.4, -2.8);
    addGableRoof(g, 6.2, 2.6, 8.8, M.turf, sx, 4.8, -2.8);
  }
  // Watch beacon brazier & crane mast on central quay
  addBox(g, 2.2, 3.6, 2.2, M.stone, 0, 1.4, 4.2);
  addBox(g, 1.4, 0.6, 1.4, M.ember, 0, 5.0, 4.2);
  // Stacked cargo barrels & timber
  for (const bx of [-4.2, -3.2, 3.2, 4.2]) {
    addCyl(g, 0.4, 0.4, 1.0, M.timber, bx, 1.4, 5.2, 8);
  }
  return g;
}

function buildBurialMound() {
  const g = new THREE.Group();
  g.name = 'burial-mound';
  addBox(g, 12, 0.3, 12, M.turfDark, 0, 0, 0);
  // Two grassy Viking tumuli (burial mounds)
  addCone(g, 4.2, 2.8, M.turf, -2.0, 0.3, -1.6, 14);
  addCone(g, 3.0, 2.1, M.turf, 2.8, 0.3, 1.8, 12);
  // Stone ship setting outlining a boat around the main mound
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    addBox(g, 0.55, 1.3, 0.4, M.stone, -2.0 + Math.cos(a) * 4.5, 0.3, -1.6 + Math.sin(a) * 3.0, -a);
  }
  // Standing memorial runestone
  addBox(g, 0.9, 3.2, 0.4, M.stone, 2.8, 0.3, -3.2);
  addBox(g, 0.45, 2.0, 0.44, M.runeRed, 2.8, 0.8, -3.2);
  return g;
}

function buildFjordDock() {
  const g = new THREE.Group();
  g.name = 'fjord-dock';
  addDockPier(g, 11.5, 11.5, M.pine, M.pineDark, 1.3);
  // Fish-drying rack & timber storage shed
  addBox(g, 5.0, 2.8, 4.2, M.pineDark, -2.4, 1.3, -2.6);
  addGableRoof(g, 5.6, 2.0, 4.8, M.turf, -2.4, 4.1, -2.6);
  // Drying rack frame
  addCyl(g, 0.14, 0.16, 2.6, M.timber, 2.0, 1.3, -2.0, 6);
  addCyl(g, 0.14, 0.16, 2.6, M.timber, 4.4, 1.3, -2.0, 6);
  addBox(g, 2.8, 0.18, 0.18, M.timber, 3.2, 3.6, -2.0);
  // Mooring posts
  for (const bx of [-4.2, 0, 4.2]) {
    addCyl(g, 0.24, 0.28, 1.0, M.pineDark, bx, 1.3, 4.8, 8);
  }
  return g;
}

function buildNorseTradingPost() {
  const g = new THREE.Group();
  g.name = 'norse-trading-post';
  addBox(g, 10.8, 0.35, 10.8, M.stoneDark, 0, 0, 0);
  addBox(g, 8.6, 3.4, 6.4, M.pine, 0, 0.35, -1.2);
  addGableRoof(g, 9.4, 2.8, 7.2, M.thatch, 0, 3.75, -1.2);
  // Striped market awning & wooden merchant tables
  const awning = addBox(g, 7.6, 0.18, 2.4, M.sailBlue, 0, 2.9, 3.2);
  awning.rotation.x = 0.2;
  addBox(g, 7.6, 0.2, 0.6, M.sailCream, 0, 2.65, 4.2);
  for (const sx of [-2.4, 2.4]) {
    addBox(g, 2.4, 0.95, 1.2, M.timber, sx, 0.35, 3.4);
  }
  return g;
}

function buildNorseMeadMarket() {
  const g = new THREE.Group();
  g.name = 'norse-mead-market';
  addBox(g, 16.5, 0.4, 16.5, M.stoneDark, 0, 0, 0);
  // Two-story Norse guildhall & tavern
  addBox(g, 13.6, 4.8, 7.2, M.pineDark, 0, 0.4, -3.2);
  addGableRoof(g, 14.4, 4.0, 8.2, M.turf, 0, 5.2, -3.2);
  // Market square stalls in front
  for (const sx of [-4.4, 0, 4.4]) {
    addBox(g, 3.0, 1.0, 1.8, M.timber, sx, 0.4, 4.4);
    addBox(g, 3.4, 0.18, 2.2, sx === 0 ? M.runeRed : M.sailCream, sx, 2.8, 4.4);
    addCyl(g, 0.1, 0.12, 2.4, M.pineDark, sx - 1.4, 0.4, 3.6, 6);
    addCyl(g, 0.1, 0.12, 2.4, M.pineDark, sx + 1.4, 0.4, 3.6, 6);
  }
  return g;
}

function buildNorseSmithy() {
  const g = new THREE.Group();
  g.name = 'norse-smithy';
  addBox(g, 11.0, 0.35, 11.0, M.stoneDark, 0, 0, 0);
  // Stone-and-timber forge building
  addBox(g, 7.2, 3.4, 7.4, M.stone, -1.2, 0.35, -0.6);
  addGableRoof(g, 8.0, 2.6, 8.2, M.pineDark, -1.2, 3.75, -0.6);
  // Glowing hearth chimney
  addBox(g, 2.0, 6.2, 2.0, M.stoneDark, 3.2, 0.35, -1.6);
  addBox(g, 1.2, 0.8, 1.2, M.ember, 3.2, 1.0, -0.6);
  // Anvil & charcoal pile
  addBox(g, 1.1, 0.85, 0.65, M.iron, 3.0, 0.35, 2.4);
  addCone(g, 1.4, 1.1, M.stoneDark, -2.8, 0.35, 3.8, 8);
  return g;
}

function buildNorseBoatyard() {
  const g = new THREE.Group();
  g.name = 'norse-boatyard';
  addBox(g, 17.0, 0.4, 17.0, M.stoneDark, 0, 0, 0);
  // Open-sided timber shipwright shed
  addBox(g, 14.0, 4.2, 6.2, M.pineDark, 0, 0.4, -4.2);
  addGableRoof(g, 14.8, 3.2, 7.0, M.pine, 0, 4.6, -4.2);
  // Longship hull under construction on timber cradles
  addBox(g, 11.6, 1.4, 2.8, M.timber, 0, 1.2, 3.2);
  addBox(g, 0.5, 3.2, 0.5, M.pineDark, -6.0, 1.4, 3.2);
  addBox(g, 0.5, 3.2, 0.5, M.pineDark, 6.0, 1.4, 3.2);
  // Stacked timber planks
  addBox(g, 4.4, 1.1, 1.8, M.timber, -4.4, 0.4, 6.6);
  addBox(g, 4.4, 1.1, 1.8, M.pine, 4.4, 0.4, 6.6);
  return g;
}

const MODELS = [
  ['timber-stockade.glb', buildTimberStockade],
  ['althing-hall.glb', buildAlthingHall],
  ['runestone-circle.glb', buildRunestoneCircle],
  ['longship-harbor.glb', buildLongshipHarbor],
  ['burial-mound.glb', buildBurialMound],
  ['fjord-dock.glb', buildFjordDock],
  ['norse-trading-post.glb', buildNorseTradingPost],
  ['norse-mead-market.glb', buildNorseMeadMarket],
  ['norse-smithy.glb', buildNorseSmithy],
  ['norse-boatyard.glb', buildNorseBoatyard],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/viking-norse/models/${file}`);
}
