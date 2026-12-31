#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for WW2 Times (dlc/ww2-times).
 */
import path from 'node:path';
import { buildWw2MotorPool } from './lib/ww2MotorPool.mjs';
import {
  THREE, mat, addBox, addCyl, addCone, addGableRoof, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/ww2-times/models');

const M = {
  brick: mat(0x884436, { roughness: 0.9 }),
  concrete: mat(0x9a9c98, { roughness: 0.92 }),
  concreteDark: mat(0x6c706c, { roughness: 0.94 }),
  olive: mat(0x525e42, { roughness: 0.88 }),
  oliveDark: mat(0x3a4430, { roughness: 0.9 }),
  slate: mat(0x464e58, { roughness: 0.85 }),
  steel: mat(0x4a5056, { roughness: 0.5, metalness: 0.65 }),
  sandbag: mat(0xbca882, { roughness: 0.96 }),
  asphalt: mat(0x3a3e42, { roughness: 0.94 }),
  cream: mat(0xdfd6c2, { roughness: 0.88 }),
  crimson: mat(0x942c28, { roughness: 0.8 }),
  water: mat(0x306a82, { roughness: 0.22, metalness: 0.14 }),
  amber: mat(0xe8b848, { roughness: 0.4, emissive: 0xd09020, emissiveIntensity: 0.5 }),
};

function buildWartimeHall(name, w, d, h, opts = {}) {
  const g = new THREE.Group();
  g.name = name;
  const wall = opts.wall ?? M.brick;
  addBox(g, w, 0.4, d, opts.ground ?? M.asphalt, 0, 0, 0);
  addBox(g, w * 0.82, h, d * 0.74, wall, 0, 0.4, -d * 0.04);
  if (opts.nissen) {
    addCyl(g, d * 0.34, d * 0.34, w * 0.82, M.olive, 0, 0.4 + h, -d * 0.04, 12).rotation.z = Math.PI / 2;
  } else if (opts.gable) {
    addGableRoof(g, w * 0.86, h * 0.45, d * 0.78, opts.roof ?? M.slate, 0, 0.4 + h, -d * 0.04);
  } else {
    addBox(g, w * 0.86, 0.35, d * 0.78, M.concreteDark, 0, 0.4 + h, -d * 0.04);
  }
  if (opts.sandbags) {
    addBox(g, w * 0.32, 0.9, 0.7, M.sandbag, -w * 0.24, 0.4, d * 0.36);
    addBox(g, w * 0.32, 0.9, 0.7, M.sandbag, w * 0.24, 0.4, d * 0.36);
  }
  if (opts.stacks) {
    for (const sx of [-w * 0.24, 0, w * 0.24]) {
      addCyl(g, 0.55, 0.75, h * 1.1, M.brick, sx, 0.4 + h * 0.5, -d * 0.24, 10);
    }
  }
  if (opts.bays) {
    for (const bx of [-w * 0.22, w * 0.22]) {
      addBox(g, w * 0.26, 2.8, 0.4, M.oliveDark, bx, 0.4, d * 0.34);
    }
  }
  if (opts.tower) {
    addBox(g, 2.6, h + 3.4, 2.6, M.concrete, -w * 0.28, 0.4, -d * 0.22);
    addBox(g, 2.8, 0.8, 2.8, M.amber, -w * 0.28, 0.4 + h + 3.4, -d * 0.22);
  }
  if (opts.basins) {
    for (const bx of [-w * 0.24, w * 0.24]) {
      addCyl(g, w * 0.17, w * 0.18, 1.2, M.concreteDark, bx, 0.4, d * 0.26, 14);
      addCyl(g, w * 0.14, w * 0.14, 0.25, M.water, bx, 1.45, d * 0.26, 14);
    }
  }
  return g;
}

function buildNavalPier(name, w, d, cranes = false) {
  const g = new THREE.Group();
  g.name = name;
  addDockPier(g, w, d, M.concreteDark, M.steel, 1.4);
  addBox(g, w * 0.72, 3.8, d * 0.4, M.olive, 0, 1.4, -d * 0.24);
  addGableRoof(g, w * 0.76, 1.6, d * 0.44, M.slate, 0, 5.2, -d * 0.24);
  if (cranes) {
    for (const cx of [-w * 0.28, w * 0.28]) {
      addBox(g, 1.4, 5.6, 1.4, M.steel, cx, 1.4, d * 0.22);
      addBox(g, 0.4, 0.4, 4.6, M.steel, cx, 6.8, d * 0.34);
    }
  }
  return g;
}

const MODELS = [
  ['ww2-rail-depot.glb', () => buildWartimeHall('ww2-rail-depot', 16, 16, 5.4, { wall: M.brick, gable: true, bays: true, stacks: true })],
  ['ww2-freight-yard.glb', () => buildWartimeHall('ww2-freight-yard', 17, 17, 4.8, { wall: M.olive, nissen: true, bays: true, sandbags: true })],
  ['ww2-motor-pool.glb', buildWw2MotorPool],
  ['ww2-auto-garage.glb', () => buildWartimeHall('ww2-auto-garage', 11, 11, 4.2, { wall: M.brick, gable: true, bays: true })],
  ['ww2-fuel-depot.glb', () => {
    const g = new THREE.Group();
    g.name = 'ww2-fuel-depot';
    addBox(g, 11, 0.35, 11, M.asphalt, 0, 0, 0);
    addBox(g, 6.8, 3.2, 4.0, M.olive, 0, 0.35, -2.6);
    addBox(g, 8.2, 0.35, 4.0, M.steel, 0, 3.4, 1.8);
    for (const px of [-2.4, 2.4]) {
      addCyl(g, 0.16, 0.2, 3.05, M.steel, px, 0.35, 3.2, 8);
      addBox(g, 0.7, 1.7, 0.55, M.crimson, px, 0.35, 1.6);
    }
    return g;
  }],
  ['ww2-substation.glb', () => buildWartimeHall('ww2-substation', 10, 10, 4.6, { wall: M.concrete, sandbags: true })],
  ['ww2-coal-plant.glb', () => buildWartimeHall('ww2-coal-plant', 18, 18, 7.6, { wall: M.brick, stacks: true })],
  ['ww2-water-tower.glb', () => {
    const g = new THREE.Group();
    g.name = 'ww2-water-tower';
    addBox(g, 10, 0.35, 10, M.concreteDark, 0, 0, 0);
    for (const [px, pz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) {
      addCyl(g, 0.24, 0.3, 6.2, M.steel, px, 0.35, pz, 8);
    }
    addCyl(g, 3.0, 3.0, 3.4, M.olive, 0, 6.4, 0, 14);
    addCone(g, 3.2, 1.6, M.slate, 0, 9.8, 0, 14);
    return g;
  }],
  ['ww2-water-pump.glb', () => buildWartimeHall('ww2-water-pump', 11, 11, 4.4, { wall: M.brick, gable: true })],
  ['ww2-water-treatment.glb', () => buildWartimeHall('ww2-water-treatment', 16, 16, 4.4, { wall: M.concrete, basins: true })],
  ['ww2-sewage-pump.glb', () => buildWartimeHall('ww2-sewage-pump', 11, 11, 4.4, { wall: M.concreteDark, sandbags: true })],
  ['ww2-sewage-plant.glb', () => buildWartimeHall('ww2-sewage-plant', 17, 17, 4.6, { wall: M.concreteDark, basins: true })],
  ['ww2-mp-hq.glb', () => buildWartimeHall('ww2-mp-hq', 16, 16, 6.4, { wall: M.concrete, sandbags: true, tower: true })],
  ['ww2-detention-camp.glb', () => buildWartimeHall('ww2-detention-camp', 11.5, 11.5, 4.8, { wall: M.concreteDark, sandbags: true, tower: true })],
  ['ww2-afs-hq.glb', () => buildWartimeHall('ww2-afs-hq', 16, 16, 6.0, { wall: M.brick, bays: true, tower: true })],
  ['ww2-elementary.glb', () => buildWartimeHall('ww2-elementary', 12, 12, 5.0, { wall: M.brick, gable: true })],
  ['ww2-high-school.glb', () => buildWartimeHall('ww2-high-school', 16, 16, 6.2, { wall: M.brick, gable: true, sandbags: true })],
  ['ww2-university.glb', () => buildWartimeHall('ww2-university', 17, 17, 7.2, { wall: M.cream, gable: true, tower: true })],
  ['ww2-war-museum.glb', () => buildWartimeHall('ww2-war-museum', 14, 14, 6.4, { wall: M.cream, sandbags: true })],
  ['ww2-bus-depot.glb', () => buildWartimeHall('ww2-bus-depot', 16, 16, 5.2, { wall: M.brick, bays: true, gable: true })],
  ['ww2-cab-rank.glb', () => buildWartimeHall('ww2-cab-rank', 11, 11, 4.0, { wall: M.brick, gable: true })],
  ['ww2-rail-terminus.glb', () => buildWartimeHall('ww2-rail-terminus', 16, 12, 6.8, { wall: M.brick, gable: true, sandbags: true })],
  ['ww2-raf-airfield.glb', () => {
    const g = new THREE.Group();
    g.name = 'ww2-raf-airfield';
    addBox(g, 18, 0.35, 18, M.asphalt, 0, 0, 0);
    addBox(g, 11.0, 3.6, 8.6, M.olive, -2.4, 0.35, -2.6);
    addCyl(g, 4.3, 4.3, 11.0, M.oliveDark, -2.4, 3.8, -2.6, 12).rotation.z = Math.PI / 2;
    // Brick watch control tower
    addBox(g, 3.4, 7.8, 3.4, M.concrete, 5.4, 0.35, -3.2);
    addBox(g, 3.8, 1.4, 3.8, M.amber, 5.4, 8.15, -3.2);
    return g;
  }],
  ['ww2-aid-post.glb', () => buildWartimeHall('ww2-aid-post', 11, 11, 4.2, { wall: M.cream, sandbags: true, gable: true })],
  ['ww2-research-lab.glb', () => buildWartimeHall('ww2-research-lab', 16, 16, 6.0, { wall: M.concrete, tower: true, sandbags: true })],
  ['ww2-art-gallery.glb', () => buildWartimeHall('ww2-art-gallery', 12, 12, 5.6, { wall: M.cream, sandbags: true })],
  ['ww2-concert-hall.glb', () => buildWartimeHall('ww2-concert-hall', 16, 16, 7.2, { wall: M.cream, gable: true })],
  ['ww2-dock.glb', () => buildNavalPier('ww2-dock', 11.5, 11.5, false)],
  ['ww2-ferry.glb', () => buildNavalPier('ww2-ferry', 13, 13, false)],
  ['ww2-naval-port.glb', () => buildNavalPier('ww2-naval-port', 18, 18, true)],
  // Zoned commercial & industrial
  ['ww2-ration-shop.glb', () => buildWartimeHall('ww2-ration-shop', 11, 11, 5.8, { wall: M.brick, gable: true, sandbags: true })],
  ['ww2-coop-store.glb', () => buildWartimeHall('ww2-coop-store', 16.5, 16.5, 8.2, { wall: M.cream, sandbags: true })],
  ['ww2-munitions-shed.glb', () => buildWartimeHall('ww2-munitions-shed', 11, 11, 4.4, { wall: M.olive, nissen: true, bays: true })],
  ['ww2-war-factory.glb', () => buildWartimeHall('ww2-war-factory', 16.5, 16.5, 6.4, { wall: M.brick, stacks: true, bays: true })],
];

for (const [file, fn] of MODELS) {
  if (process.argv[2] && process.argv[2] !== file) continue;
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/ww2-times/models/${file}`);
}
