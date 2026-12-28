#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Medieval Europe (dlc/medieval-europe).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/medieval-europe/models');

const M = {
  limestone: mat(0xbcb5a6, { roughness: 0.9 }),
  stoneDark: mat(0x7c766b, { roughness: 0.92 }),
  plaster: mat(0xe6dcc6, { roughness: 0.88 }),
  oak: mat(0x735032, { roughness: 0.88 }),
  oakDark: mat(0x453020, { roughness: 0.9 }),
  slate: mat(0x465263, { roughness: 0.84 }),
  tileRed: mat(0x8f4330, { roughness: 0.86 }),
  thatch: mat(0xc29e54, { roughness: 0.96 }),
  crimson: mat(0x9c2424, { roughness: 0.76 }),
  gold: mat(0xd4a438, { roughness: 0.36, metalness: 0.72 }),
  grass: mat(0x557540, { roughness: 0.95 }),
  iron: mat(0x2b2d30, { roughness: 0.5, metalness: 0.7 }),
  linen: mat(0xebe3d0, { roughness: 0.9 }),
};

function buildDungeonKeep() {
  const g = new THREE.Group();
  g.name = 'dungeon-keep';
  addBox(g, 11.4, 0.5, 11.4, M.stoneDark, 0, 0, 0);
  // Heavy battlemented stone gaol tower with corner turrets
  addBox(g, 7.6, 6.2, 7.6, M.limestone, 0, 0.5, 0);
  for (const [cx, cz] of [[-3.8, -3.8], [3.8, -3.8], [-3.8, 3.8], [3.8, 3.8]]) {
    addCyl(g, 1.1, 1.2, 7.2, M.stoneDark, cx, 0.5, cz, 10);
    addCone(g, 1.3, 1.8, M.slate, cx, 7.7, cz, 10);
  }
  // Iron portcullis gate
  addBox(g, 2.4, 2.8, 0.5, M.iron, 0, 0.5, 3.8);
  return g;
}

function buildAbbeyScriptorium() {
  const g = new THREE.Group();
  g.name = 'abbey-scriptorium';
  addBox(g, 11.6, 0.4, 11.6, M.stoneDark, 0, 0, 0);
  // Stone cloister library wing with pointed slate roof & bellcote
  addBox(g, 9.2, 4.6, 6.6, M.limestone, 0, 0.4, -1.0);
  addGableRoof(g, 9.8, 3.2, 7.2, M.slate, 0, 5.0, -1.0);
  // Bellcote turret
  addBox(g, 1.6, 2.6, 1.6, M.limestone, 0, 7.6, -1.0);
  addCone(g, 1.1, 1.8, M.slate, 0, 10.2, -1.0, 4);
  // Cloister garden court in front
  addBox(g, 7.2, 0.15, 3.2, M.grass, 0, 0.4, 3.8);
  return g;
}

function buildEstatesHall() {
  const g = new THREE.Group();
  g.name = 'estates-hall';
  addBox(g, 17.5, 0.6, 17.5, M.stoneDark, 0, 0, 0);
  // Grand Gothic guild/estates parliament hall with central belfry spire
  addBox(g, 14.8, 6.2, 9.2, M.limestone, 0, 0.6, -1.6);
  addGableRoof(g, 15.6, 4.0, 10.0, M.slate, 0, 6.8, -1.6);
  // Central belfry tower
  addBox(g, 3.8, 12.2, 3.8, M.limestone, 0, 0.6, 2.6);
  addCone(g, 2.6, 5.0, M.slate, 0, 12.8, 2.6, 4);
  addCyl(g, 0.12, 0.12, 1.6, M.gold, 0, 17.6, 2.6, 8);
  // Crimson heraldic banners
  for (const bx of [-4.6, 4.6]) {
    addBox(g, 1.1, 3.0, 0.15, M.crimson, bx, 3.0, 3.1);
  }
  return g;
}

function buildMarketCross() {
  const g = new THREE.Group();
  g.name = 'market-cross';
  addBox(g, 11.0, 0.35, 11.0, M.stoneDark, 0, 0, 0);
  // Stepped octagonal medieval market cross spire
  addCyl(g, 3.8, 4.2, 0.6, M.limestone, 0, 0.35, 0, 8);
  addCyl(g, 3.0, 3.3, 0.6, M.limestone, 0, 0.95, 0, 8);
  addCyl(g, 2.1, 2.3, 0.6, M.limestone, 0, 1.55, 0, 8);
  addCyl(g, 0.7, 1.1, 4.2, M.limestone, 0, 2.15, 0, 8);
  addCone(g, 1.1, 3.4, M.limestone, 0, 6.35, 0, 8);
  addBox(g, 1.4, 0.25, 0.25, M.gold, 0, 9.4, 0);
  addBox(g, 0.25, 1.6, 0.25, M.gold, 0, 9.1, 0);
  return g;
}

function buildHanseaticHarbor() {
  const g = new THREE.Group();
  g.name = 'hanseatic-harbor';
  addDockPier(g, 16, 16, M.stoneDark, M.oakDark, 1.4);
  // Stepped-gable Hanseatic brick & timber harbor warehouse
  addBox(g, 11.6, 5.2, 6.6, M.plaster, -1.2, 1.4, -3.4);
  addGableRoof(g, 12.2, 3.2, 7.2, M.tileRed, -1.2, 6.6, -3.4);
  // Wooden treadwheel harbor crane on the quay
  addBox(g, 3.2, 4.2, 3.2, M.oak, 5.0, 1.4, 2.8);
  addCone(g, 2.3, 2.2, M.slate, 5.0, 5.6, 2.8, 8);
  addBox(g, 0.3, 0.3, 4.2, M.oakDark, 5.0, 4.8, 5.2);
  return g;
}

function buildChurchyardCemetery() {
  const g = new THREE.Group();
  g.name = 'churchyard-cemetery';
  addBox(g, 12.0, 0.35, 12.0, M.grass, 0, 0, 0);
  // Low stone boundary walls
  addBox(g, 11.4, 1.0, 0.5, M.limestone, 0, 0.35, -5.5);
  addBox(g, 0.5, 1.0, 11.4, M.limestone, -5.5, 0.35, 0);
  addBox(g, 0.5, 1.0, 11.4, M.limestone, 5.5, 0.35, 0);
  // Small stone mortuary chapel
  addBox(g, 4.6, 3.2, 5.2, M.limestone, -2.2, 0.35, -2.0);
  addGableRoof(g, 5.2, 2.4, 5.8, M.slate, -2.2, 3.55, -2.0);
  // Rows of weathered stone headstones
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      addBox(g, 0.55, 1.1, 0.22, M.stoneDark, 1.6 + c * 1.4, 0.35, -2.6 + r * 2.4);
    }
  }
  return g;
}

function buildMedievalDock() {
  const g = new THREE.Group();
  g.name = 'medieval-dock';
  addDockPier(g, 11.5, 11.5, M.oak, M.oakDark, 1.3);
  // Half-timbered wharf house
  addBox(g, 5.6, 3.4, 4.4, M.plaster, -2.2, 1.3, -2.8);
  addGableRoof(g, 6.2, 2.4, 5.0, M.tileRed, -2.2, 4.7, -2.8);
  // Stacked casks & timber hoist
  for (const [bx, bz] of [[2.8, 1.8], [3.8, 2.2], [3.1, 2.9]]) {
    addCyl(g, 0.38, 0.38, 0.95, M.oak, bx, 1.3, bz, 8);
  }
  return g;
}

function buildMedievalShop() {
  const g = new THREE.Group();
  g.name = 'medieval-shop';
  addBox(g, 10.6, 0.35, 10.6, M.stoneDark, 0, 0, 0);
  // Ground stone floor + overhanging half-timbered upper storey
  addBox(g, 8.0, 3.0, 7.4, M.limestone, 0, 0.35, -0.6);
  addBox(g, 8.8, 3.2, 8.2, M.plaster, 0, 3.35, -0.6);
  addGableRoof(g, 9.4, 3.2, 8.8, M.tileRed, 0, 6.55, -0.6);
  // Timber framing beams
  for (const bx of [-3.8, 0, 3.8]) {
    addBox(g, 0.25, 3.2, 8.3, M.oakDark, bx, 3.35, -0.6);
  }
  // Striped market awning & wooden counter
  const awning = addBox(g, 7.6, 0.16, 2.2, M.crimson, 0, 2.8, 3.8);
  awning.rotation.x = 0.2;
  addBox(g, 6.8, 0.9, 1.1, M.oak, 0, 0.35, 3.6);
  return g;
}

function buildGuildMarket() {
  const g = new THREE.Group();
  g.name = 'guild-market';
  addBox(g, 16.5, 0.4, 16.5, M.stoneDark, 0, 0, 0);
  // Arcaded medieval butter-cross / guild market hall
  addBox(g, 14.0, 5.4, 9.2, M.plaster, 0, 0.4, -2.0);
  addGableRoof(g, 14.8, 3.8, 10.0, M.slate, 0, 5.8, -2.0);
  // Market stalls out front
  for (const sx of [-4.4, 0, 4.4]) {
    addBox(g, 3.0, 0.95, 1.6, M.oak, sx, 0.4, 5.0);
    addBox(g, 3.4, 0.16, 2.0, sx === 0 ? M.crimson : M.linen, sx, 2.7, 5.0);
    addCyl(g, 0.1, 0.12, 2.3, M.oakDark, sx - 1.4, 0.4, 4.3, 6);
    addCyl(g, 0.1, 0.12, 2.3, M.oakDark, sx + 1.4, 0.4, 4.3, 6);
  }
  return g;
}

function buildMedievalSmithy() {
  const g = new THREE.Group();
  g.name = 'medieval-smithy';
  addBox(g, 11.0, 0.35, 11.0, M.stoneDark, 0, 0, 0);
  addBox(g, 7.4, 3.6, 7.4, M.limestone, -1.2, 0.35, -0.6);
  addGableRoof(g, 8.0, 2.6, 8.0, M.thatch, -1.2, 3.95, -0.6);
  // Tall stone forge chimney
  addBox(g, 1.8, 7.4, 1.8, M.stoneDark, 3.2, 0.35, -1.6);
  // Open lean-to & stacked barrels
  addBox(g, 3.2, 0.2, 3.2, M.oak, 3.2, 2.8, 2.4);
  addBox(g, 1.0, 0.85, 0.65, M.iron, 3.2, 0.35, 2.4);
  return g;
}

function buildMedievalWindmill() {
  const g = new THREE.Group();
  g.name = 'medieval-windmill';
  addBox(g, 16.5, 0.4, 16.5, M.grass, 0, 0, 0);
  // Stone tower windmill
  addCyl(g, 2.2, 3.2, 8.6, M.limestone, -2.8, 0.4, -1.6, 12);
  addCone(g, 2.5, 2.6, M.slate, -2.8, 9.0, -1.6, 12);
  // Windmill sails on the front face
  addBox(g, 0.5, 8.4, 0.25, M.oakDark, -2.8, 3.4, 0.9);
  addBox(g, 8.4, 0.5, 0.25, M.oakDark, -2.8, 7.4, 0.9);
  addBox(g, 1.1, 3.2, 0.12, M.linen, -2.2, 8.6, 1.0);
  addBox(g, 1.1, 3.2, 0.12, M.linen, -3.4, 4.0, 1.0);
  addBox(g, 3.2, 1.1, 0.12, M.linen, 0.0, 7.9, 1.0);
  addBox(g, 3.2, 1.1, 0.12, M.linen, -5.6, 6.8, 1.0);
  // Timber granary barn beside the mill
  addBox(g, 6.4, 3.8, 7.8, M.oak, 3.8, 0.4, 1.6);
  addGableRoof(g, 7.0, 2.6, 8.4, M.thatch, 3.8, 4.2, 1.6);
  return g;
}

const MODELS = [
  ['dungeon-keep.glb', buildDungeonKeep],
  ['abbey-scriptorium.glb', buildAbbeyScriptorium],
  ['estates-hall.glb', buildEstatesHall],
  ['market-cross.glb', buildMarketCross],
  ['hanseatic-harbor.glb', buildHanseaticHarbor],
  ['churchyard-cemetery.glb', buildChurchyardCemetery],
  ['medieval-dock.glb', buildMedievalDock],
  ['medieval-shop.glb', buildMedievalShop],
  ['guild-market.glb', buildGuildMarket],
  ['medieval-smithy.glb', buildMedievalSmithy],
  ['medieval-windmill.glb', buildMedievalWindmill],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/medieval-europe/models/${file}`);
}
