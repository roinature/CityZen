#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for 1920s Art Deco Metropolis (dlc/art-deco-1920s).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/art-deco-1920s/models');

const M = {
  limestone: mat(0xe3d7be, { roughness: 0.8 }),
  granite: mat(0x52565c, { roughness: 0.78 }),
  terracotta: mat(0xb56846, { roughness: 0.84 }),
  brick: mat(0x8e4234, { roughness: 0.86 }),
  brass: mat(0xd4a844, { roughness: 0.3, metalness: 0.82 }),
  copper: mat(0x3a8272, { roughness: 0.45, metalness: 0.45 }),
  steel: mat(0x40464e, { roughness: 0.45, metalness: 0.68 }),
  asphalt: mat(0x383c42, { roughness: 0.92 }),
  grass: mat(0x4f7846, { roughness: 0.94 }),
  water: mat(0x307290, { roughness: 0.2, metalness: 0.16 }),
  glow: mat(0xffd880, { roughness: 0.3, emissive: 0xffb238, emissiveIntensity: 0.85 }),
  crimson: mat(0x9a2828, { roughness: 0.75 }),
};

function buildDecoBlock(name, w, d, h, opts = {}) {
  const g = new THREE.Group();
  g.name = name;
  const wall = opts.wall ?? M.limestone;
  const trim = opts.trim ?? M.brass;
  addBox(g, w, 0.4, d, opts.ground ?? M.granite, 0, 0, 0);
  // Base podium with brass cornice
  addBox(g, w * 0.82, h * 0.55, d * 0.78, wall, 0, 0.4, 0);
  addBox(g, w * 0.84, 0.3, d * 0.8, trim, 0, 0.4 + h * 0.55, 0);
  // Stepped Art Deco setback tier
  addBox(g, w * 0.62, h * 0.35, d * 0.58, wall, 0, 0.7 + h * 0.55, 0);
  addBox(g, w * 0.64, 0.28, d * 0.6, trim, 0, 0.7 + h * 0.9, 0);
  if (opts.crown) {
    addBox(g, w * 0.34, h * 0.3, d * 0.34, wall, 0, 0.98 + h * 0.9, 0);
    addCone(g, w * 0.18, h * 0.35, M.copper, 0, 0.98 + h * 1.2, 0, 4);
  }
  if (opts.stacks) {
    for (const sx of [-w * 0.24, 0, w * 0.24]) {
      addCyl(g, 0.55, 0.75, h * 0.9, M.brick, sx, 0.4 + h * 0.5, -d * 0.24, 10);
    }
  }
  if (opts.marquee) {
    addBox(g, w * 0.56, 0.7, 1.8, trim, 0, 3.0, d * 0.42);
    addBox(g, w * 0.48, 0.45, 0.2, M.glow, 0, 3.1, d * 0.42 + 0.92);
  }
  if (opts.bays) {
    for (const bx of [-w * 0.22, w * 0.22]) {
      addBox(g, w * 0.26, 2.8, 0.4, M.steel, bx, 0.4, d * 0.39);
    }
  }
  if (opts.basins) {
    for (const bx of [-w * 0.24, w * 0.24]) {
      addCyl(g, w * 0.18, w * 0.19, 1.2, M.granite, bx, 0.4, d * 0.24, 14);
      addCyl(g, w * 0.15, w * 0.15, 0.25, M.water, bx, 1.45, d * 0.24, 14);
    }
  }
  return g;
}

function buildDecoPier(name, w, d, shed = true) {
  const g = new THREE.Group();
  g.name = name;
  addDockPier(g, w, d, M.granite, M.steel, 1.4);
  if (shed) {
    addBox(g, w * 0.72, 4.0, d * 0.42, M.limestone, 0, 1.4, -d * 0.22);
    addBox(g, w * 0.74, 0.32, d * 0.44, M.brass, 0, 5.4, -d * 0.22);
    addGableRoof(g, w * 0.76, 1.8, d * 0.46, M.copper, 0, 5.72, -d * 0.22);
  }
  for (const bx of [-w * 0.34, 0, w * 0.34]) {
    addCyl(g, 0.22, 0.26, 0.9, M.brass, bx, 1.4, d * 0.4, 8);
  }
  return g;
}

const MODELS = [
  ['deco-rail-depot.glb', () => buildDecoBlock('deco-rail-depot', 16, 16, 6.2, { wall: M.brick, bays: true, stacks: true })],
  ['deco-freight-yard.glb', () => buildDecoBlock('deco-freight-yard', 17, 17, 5.4, { wall: M.brick, bays: true })],
  ['deco-parking-garage.glb', () => buildDecoBlock('deco-parking-garage', 12, 12, 6.6, { wall: M.limestone, bays: true, marquee: true })],
  ['deco-auto-garage.glb', () => buildDecoBlock('deco-auto-garage', 11, 11, 4.6, { wall: M.terracotta, bays: true, marquee: true })],
  ['deco-gas-station.glb', () => {
    const g = new THREE.Group();
    g.name = 'deco-gas-station';
    addBox(g, 11, 0.35, 11, M.asphalt, 0, 0, 0);
    addBox(g, 7.2, 3.6, 4.2, M.limestone, 0, 0.35, -2.4);
    addBox(g, 7.6, 0.4, 4.6, M.copper, 0, 3.95, -2.4);
    // Art Deco cantilevered forecourt canopy + vintage red pumps
    addBox(g, 8.4, 0.5, 4.2, M.limestone, 0, 3.6, 1.8);
    addBox(g, 8.6, 0.22, 4.4, M.brass, 0, 4.1, 1.8);
    for (const px of [-2.4, 2.4]) {
      addCyl(g, 0.2, 0.24, 3.25, M.brass, px, 0.35, 3.2, 8);
      addBox(g, 0.7, 1.8, 0.55, M.crimson, px, 0.35, 1.6);
    }
    return g;
  }],
  ['deco-substation.glb', () => buildDecoBlock('deco-substation', 10, 10, 5.2, { wall: M.brick, trim: M.copper })],
  ['deco-coal-plant.glb', () => buildDecoBlock('deco-coal-plant', 18, 18, 8.2, { wall: M.brick, stacks: true })],
  ['deco-water-treatment.glb', () => buildDecoBlock('deco-water-treatment', 16, 16, 4.8, { wall: M.limestone, basins: true })],
  ['deco-sewage-pump.glb', () => buildDecoBlock('deco-sewage-pump', 11, 11, 4.8, { wall: M.brick, trim: M.copper })],
  ['deco-sewage-plant.glb', () => buildDecoBlock('deco-sewage-plant', 17, 17, 5.2, { wall: M.brick, basins: true })],
  ['deco-jail.glb', () => buildDecoBlock('deco-jail', 11.5, 11.5, 7.0, { wall: M.granite, trim: M.steel })],
  ['deco-high-school.glb', () => buildDecoBlock('deco-high-school', 16, 16, 7.2, { wall: M.limestone, marquee: true, crown: true })],
  ['deco-library.glb', () => buildDecoBlock('deco-library', 12, 12, 6.4, { wall: M.limestone, marquee: true })],
  ['deco-parliament.glb', () => buildDecoBlock('deco-parliament', 18, 18, 11.2, { wall: M.limestone, crown: true, marquee: true })],
  ['deco-monument.glb', () => {
    const g = new THREE.Group();
    g.name = 'deco-monument';
    addBox(g, 11, 0.4, 11, M.granite, 0, 0, 0);
    addBox(g, 5.2, 1.4, 5.2, M.limestone, 0, 0.4, 0);
    addBox(g, 2.4, 9.6, 2.4, M.limestone, 0, 1.8, 0);
    addBox(g, 2.6, 0.5, 2.6, M.brass, 0, 9.2, 0);
    addCone(g, 1.4, 2.8, M.brass, 0, 11.4, 0, 4);
    return g;
  }],
  ['deco-amusement.glb', () => {
    const g = new THREE.Group();
    g.name = 'deco-amusement';
    addBox(g, 16, 0.4, 16, M.asphalt, 0, 0, 0);
    // Vintage boardwalk Ferris wheel & carnival pavilion
    addBox(g, 11, 3.6, 4.6, M.crimson, 0, 0.4, 4.6);
    addBox(g, 11.4, 0.4, 5.0, M.brass, 0, 4.0, 4.6);
    for (const sx of [-2.4, 2.4]) addBox(g, 0.5, 9.2, 0.5, M.steel, sx, 0.4, -2.0);
    addCyl(g, 4.6, 4.6, 0.5, M.brass, 0, 6.2, -2.0, 16).rotation.z = Math.PI / 2;
    return g;
  }],
  ['deco-bus-depot.glb', () => buildDecoBlock('deco-bus-depot', 16, 16, 5.6, { wall: M.terracotta, bays: true, marquee: true })],
  ['deco-taxi-rank.glb', () => buildDecoBlock('deco-taxi-rank', 11, 11, 4.4, { wall: M.limestone, marquee: true })],
  ['deco-grand-terminal.glb', () => buildDecoBlock('deco-grand-terminal', 16, 12, 8.8, { wall: M.limestone, crown: true, marquee: true })],
  ['deco-airfield.glb', () => {
    const g = new THREE.Group();
    g.name = 'deco-airfield';
    addBox(g, 18, 0.35, 18, M.asphalt, 0, 0, 0);
    // Curved Art Deco hangar + control tower
    addBox(g, 11.0, 4.6, 8.4, M.limestone, -2.4, 0.35, -2.8);
    addCyl(g, 4.2, 4.2, 11.0, M.copper, -2.4, 4.8, -2.8, 12).rotation.z = Math.PI / 2;
    addBox(g, 3.4, 8.6, 3.4, M.limestone, 5.4, 0.35, -3.2);
    addBox(g, 3.8, 1.4, 3.8, M.glow, 5.4, 8.95, -3.2);
    return g;
  }],
  ['deco-harbor.glb', () => buildDecoPier('deco-harbor', 16, 16, true)],
  ['deco-cemetery.glb', () => {
    const g = new THREE.Group();
    g.name = 'deco-cemetery';
    addBox(g, 12, 0.35, 12, M.grass, 0, 0, 0);
    addBox(g, 4.8, 3.8, 4.8, M.limestone, -2.4, 0.35, -2.4);
    addBox(g, 5.2, 0.4, 5.2, M.brass, -2.4, 4.15, -2.4);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      addBox(g, 0.55, 1.2, 0.25, M.granite, 1.4 + c * 1.6, 0.35, -2.6 + r * 2.5);
    }
    return g;
  }],
  ['deco-art-gallery.glb', () => buildDecoBlock('deco-art-gallery', 12, 12, 6.2, { wall: M.limestone, marquee: true })],
  ['deco-concert-hall.glb', () => buildDecoBlock('deco-concert-hall', 16, 16, 9.2, { wall: M.limestone, crown: true, marquee: true })],
  ['deco-sculpture-park.glb', () => {
    const g = new THREE.Group();
    g.name = 'deco-sculpture-park';
    addBox(g, 12, 0.35, 12, M.grass, 0, 0, 0);
    addCyl(g, 3.6, 4.0, 0.6, M.granite, 0, 0.35, 0, 12);
    addBox(g, 1.4, 5.4, 1.4, M.brass, 0, 0.95, 0);
    addCone(g, 1.2, 1.6, M.copper, 0, 6.35, 0, 4);
    return g;
  }],
  ['deco-dock.glb', () => buildDecoPier('deco-dock', 11.5, 11.5, true)],
  ['deco-marina.glb', () => buildDecoPier('deco-marina', 14, 14, true)],
  ['deco-ferry.glb', () => buildDecoPier('deco-ferry', 13, 13, true)],
  // Zoned commercial & industrial
  ['deco-emporium.glb', () => buildDecoBlock('deco-emporium', 11, 11, 7.6, { wall: M.terracotta, marquee: true })],
  ['deco-department-store.glb', () => buildDecoBlock('deco-department-store', 16.5, 16.5, 12.0, { wall: M.limestone, crown: true, marquee: true })],
  ['deco-workshop.glb', () => buildDecoBlock('deco-workshop', 11, 11, 5.4, { wall: M.brick, bays: true })],
  ['deco-factory.glb', () => buildDecoBlock('deco-factory', 16.5, 16.5, 6.8, { wall: M.brick, stacks: true, bays: true })],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/art-deco-1920s/models/${file}`);
}
