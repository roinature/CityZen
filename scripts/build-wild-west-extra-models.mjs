#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building models for Wild West Frontier (dlc/wild-west).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/wild-west/models');

const M = {
  pine: mat(0x9a7046, { roughness: 0.9 }),
  weathered: mat(0x7c5c3e, { roughness: 0.92 }),
  timberDark: mat(0x4b3420, { roughness: 0.92 }),
  plankLight: mat(0xb88f60, { roughness: 0.88 }),
  brick: mat(0x9a4636, { roughness: 0.88 }),
  adobe: mat(0xd2b48c, { roughness: 0.92 }),
  tinRoof: mat(0x5a626a, { roughness: 0.65, metalness: 0.35 }),
  iron: mat(0x2d3034, { roughness: 0.48, metalness: 0.72 }),
  cream: mat(0xefe4cc, { roughness: 0.86 }),
  crimson: mat(0x9c2824, { roughness: 0.78 }),
  gold: mat(0xd9a838, { roughness: 0.38, metalness: 0.72 }),
  dust: mat(0xc8a472, { roughness: 0.96 }),
  stone: mat(0x888078, { roughness: 0.92 }),
};

function addFalseFront(g, w, h, d, wallMat, trimMat, x = 0, y = 0, z = 0) {
  addBox(g, w, h, d, wallMat, x, y, z);
  // Taller false-front parapet facade facing +Z
  addBox(g, w + 0.2, h + 1.4, 0.35, wallMat, x, y, z + d / 2 + 0.1);
  addBox(g, w + 0.4, 0.35, 0.5, trimMat, x, y + h + 1.4, z + d / 2 + 0.1);
  // Wooden porch awning
  const porch = addBox(g, w + 0.2, 0.18, 1.8, M.tinRoof, x, y + 2.8, z + d / 2 + 1.0);
  porch.rotation.x = 0.16;
  for (const px of [-w * 0.42, 0, w * 0.42]) {
    addCyl(g, 0.1, 0.12, 2.7, M.timberDark, x + px, y, z + d / 2 + 1.8, 6);
  }
}

function buildFrontierJailhouse() {
  const g = new THREE.Group();
  g.name = 'frontier-jailhouse';
  addBox(g, 11.0, 0.4, 11.0, M.dust, 0, 0, 0);
  // Thick-walled stone & adobe territorial jail with barred windows
  addBox(g, 8.6, 4.2, 7.6, M.stone, 0, 0.4, -0.6);
  addBox(g, 9.0, 0.5, 8.0, M.timberDark, 0, 4.6, -0.6);
  // Front wooden porch & sheriff star sign
  addBox(g, 6.8, 0.2, 2.0, M.weathered, 0, 3.2, 4.0);
  addBox(g, 3.6, 0.9, 0.2, M.cream, 0, 4.8, 3.4);
  for (const bx of [-2.4, 2.4]) {
    addBox(g, 1.4, 1.2, 0.25, M.iron, bx, 2.0, 3.25);
  }
  return g;
}

function buildFrontierLibrary() {
  const g = new THREE.Group();
  g.name = 'frontier-library';
  addBox(g, 11.0, 0.4, 11.0, M.dust, 0, 0, 0);
  addFalseFront(g, 8.4, 4.2, 7.2, M.cream, M.brick, 0, 0.4, -0.8);
  addGableRoof(g, 8.8, 2.2, 7.6, M.tinRoof, 0, 4.6, -0.8);
  return g;
}

function buildTerritorialCapitol() {
  const g = new THREE.Group();
  g.name = 'territorial-capitol';
  addBox(g, 17.5, 0.5, 17.5, M.dust, 0, 0, 0);
  // Brick & cream timber territorial capitol with gilded cupola
  addBox(g, 14.4, 6.2, 9.6, M.brick, 0, 0.5, -1.2);
  addGableRoof(g, 15.0, 3.0, 10.2, M.tinRoof, 0, 6.7, -1.2);
  // White portico columns
  for (const cx of [-4.2, -1.4, 1.4, 4.2]) {
    addCyl(g, 0.26, 0.3, 5.4, M.cream, cx, 0.5, 4.6, 10);
  }
  addBox(g, 10.4, 0.5, 2.2, M.cream, 0, 5.9, 4.2);
  // Central clock cupola
  addCyl(g, 2.0, 2.2, 3.2, M.cream, 0, 9.2, -1.2, 12);
  addCone(g, 2.2, 2.4, M.gold, 0, 12.4, -1.2, 12);
  return g;
}

function buildPioneerMonument() {
  const g = new THREE.Group();
  g.name = 'pioneer-monument';
  addBox(g, 11.0, 0.35, 11.0, M.dust, 0, 0, 0);
  // Stone plinth + timber mission bell-arch monument
  addBox(g, 5.2, 1.2, 5.2, M.stone, 0, 0.35, 0);
  addBox(g, 3.8, 5.2, 1.4, M.adobe, 0, 1.55, 0);
  addGableRoof(g, 4.4, 1.6, 1.8, M.brick, 0, 6.75, 0);
  addCone(g, 0.65, 1.1, M.gold, 0, 4.2, 0, 10);
  return g;
}

function buildRiverboatHarbor() {
  const g = new THREE.Group();
  g.name = 'riverboat-harbor';
  addDockPier(g, 16, 16, M.weathered, M.timberDark, 1.4);
  // Cotton-bale & cargo warehouse on the river levee
  addBox(g, 11.4, 4.4, 6.2, M.pine, -1.4, 1.4, -3.6);
  addGableRoof(g, 12.2, 2.6, 7.0, M.tinRoof, -1.4, 5.8, -3.6);
  // Stacked bales & timber hoist
  for (const bx of [-4.2, -2.4, 2.8, 4.6]) {
    addBox(g, 1.4, 1.1, 1.4, M.cream, bx, 1.4, 3.6);
  }
  return g;
}

function buildBootHillCemetery() {
  const g = new THREE.Group();
  g.name = 'boot-hill-cemetery';
  addBox(g, 12.0, 0.35, 12.0, M.dust, 0, 0, 0);
  // Wooden fence & arched timber entrance gate
  addBox(g, 11.2, 1.0, 0.2, M.weathered, 0, 0.35, -5.4);
  addBox(g, 0.2, 1.0, 11.2, M.weathered, -5.4, 0.35, 0);
  addBox(g, 0.2, 1.0, 11.2, M.weathered, 5.4, 0.35, 0);
  addCyl(g, 0.18, 0.2, 3.6, M.timberDark, -2.0, 0.35, 5.0, 6);
  addCyl(g, 0.18, 0.2, 3.6, M.timberDark, 2.0, 0.35, 5.0, 6);
  addBox(g, 4.8, 0.65, 0.25, M.timberDark, 0, 3.6, 5.0);
  // Wooden crosses & weathered markers
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const gx = -3.2 + c * 2.1;
      const gz = -3.4 + r * 2.6;
      addBox(g, 0.22, 1.2, 0.16, M.weathered, gx, 0.35, gz);
      addBox(g, 0.75, 0.2, 0.16, M.weathered, gx, 1.05, gz);
    }
  }
  return g;
}

function buildFrontierDock() {
  const g = new THREE.Group();
  g.name = 'frontier-dock';
  addDockPier(g, 11.5, 11.5, M.weathered, M.timberDark, 1.3);
  addBox(g, 5.2, 3.0, 4.0, M.pine, -2.4, 1.3, -2.8);
  addGableRoof(g, 5.8, 1.8, 4.6, M.tinRoof, -2.4, 4.3, -2.8);
  return g;
}

function buildRiverboatFerry() {
  const g = new THREE.Group();
  g.name = 'riverboat-ferry';
  addDockPier(g, 13.0, 13.0, M.weathered, M.timberDark, 1.4);
  // Ticket pavilion with gingerbread trim & red roof
  addBox(g, 8.4, 3.6, 4.8, M.cream, 0, 1.4, -3.2);
  addGableRoof(g, 9.2, 2.4, 5.6, M.crimson, 0, 5.0, -3.2);
  // Boarding gangplank ramp
  addBox(g, 3.4, 0.25, 4.6, M.plankLight, 0, 1.45, 3.2);
  return g;
}

// The general store, saloon hotel, blacksmith, sawmill, depot, freight yard and roundhouse are modelled with Bob: see build-wild-west-zones.mjs.

const MODELS = [
  ['frontier-jailhouse.glb', buildFrontierJailhouse],
  ['frontier-library.glb', buildFrontierLibrary],
  ['territorial-capitol.glb', buildTerritorialCapitol],
  ['pioneer-monument.glb', buildPioneerMonument],
  ['riverboat-harbor.glb', buildRiverboatHarbor],
  ['boot-hill-cemetery.glb', buildBootHillCemetery],
  ['frontier-dock.glb', buildFrontierDock],
  ['riverboat-ferry.glb', buildRiverboatFerry],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/wild-west/models/${file}`);
}
