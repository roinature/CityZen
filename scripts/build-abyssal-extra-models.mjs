#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Abyssal Reef Colony (dlc/abyssal-reef).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addSphere, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/abyssal-reef/models');

const M = {
  hull: mat(0x2d4356, { roughness: 0.42, metalness: 0.62 }),
  hullDark: mat(0x1b2b38, { roughness: 0.48, metalness: 0.68 }),
  titanium: mat(0x7c92a4, { roughness: 0.35, metalness: 0.72 }),
  dome: mat(0x4ec8e8, { roughness: 0.14, metalness: 0.18, transparent: true, opacity: 0.62 }),
  cyanGlow: mat(0x28e8ff, { roughness: 0.2, emissive: 0x10c8e8, emissiveIntensity: 1.1 }),
  amberGlow: mat(0xffb840, { roughness: 0.25, emissive: 0xff9818, emissiveIntensity: 1.0 }),
  coral: mat(0xe86c58, { roughness: 0.75 }),
  kelp: mat(0x248c62, { roughness: 0.85 }),
  seabed: mat(0x1d3444, { roughness: 0.92 }),
};

function addPressureDome(g, r, x, y, z, glowMat = M.cyanGlow) {
  addCyl(g, r * 1.06, r * 1.12, 0.8, M.hullDark, x, y, z, 16);
  const s = addSphere(g, r, M.dome, x, y + 0.8, z, 16);
  s.scale.y = 0.72;
  addCyl(g, r * 1.08, r * 1.08, 0.22, glowMat, x, y + 0.75, z, 16);
}

function buildDomeBuilding(name, w, d, opts = {}) {
  const g = new THREE.Group();
  g.name = name;
  addBox(g, w, 0.6, d, M.seabed, 0, 0, 0);
  const glow = opts.glow ?? M.cyanGlow;
  const r = Math.min(w, d) * (opts.domeScale ?? 0.36);
  addPressureDome(g, r, 0, 0.6, opts.domeZ ?? 0, glow);
  if (opts.twin) {
    addPressureDome(g, r * 0.62, -w * 0.28, 0.6, d * 0.2, glow);
    addPressureDome(g, r * 0.62, w * 0.28, 0.6, d * 0.2, glow);
  }
  if (opts.spire) {
    addCyl(g, 0.45, 0.9, opts.spire, M.titanium, 0, 0.6 + r * 0.7, opts.domeZ ?? 0, 10);
    addSphere(g, 0.6, glow, 0, 0.6 + r * 0.7 + opts.spire, opts.domeZ ?? 0, 10);
  }
  if (opts.wings) {
    for (const sx of [-w * 0.34, w * 0.34]) {
      addBox(g, w * 0.22, 2.2, d * 0.46, M.hull, sx, 0.6, 0);
      addBox(g, w * 0.24, 0.24, d * 0.48, glow, sx, 2.7, 0);
    }
  }
  if (opts.airlock) {
    addBox(g, 3.0, 2.4, 2.6, M.titanium, 0, 0.6, d * 0.36);
    addBox(g, 2.0, 1.6, 0.3, glow, 0, 1.0, d * 0.36 + 1.3);
  }
  if (opts.pipes) {
    for (const px of [-w * 0.26, w * 0.26]) {
      addCyl(g, 0.7, 0.7, 3.6, M.titanium, px, 0.6, -d * 0.28, 10);
      addCyl(g, 0.78, 0.78, 0.28, glow, px, 3.8, -d * 0.28, 10);
    }
  }
  return g;
}

function buildSubDock(name, w, d, tall = false) {
  const g = new THREE.Group();
  g.name = name;
  addDockPier(g, w, d, M.hull, M.hullDark, 1.4);
  addBox(g, w * 0.88, 0.2, d * 0.88, M.cyanGlow, 0, 1.42, 0);
  // Pressurized submarine docking bay gantry
  addBox(g, w * 0.66, tall ? 5.2 : 3.4, d * 0.38, M.hullDark, 0, 1.6, -d * 0.22);
  addPressureDome(g, w * 0.18, 0, 1.6 + (tall ? 5.2 : 3.4), -d * 0.22, M.amberGlow);
  if (tall) {
    for (const gx of [-w * 0.32, w * 0.32]) {
      addBox(g, 1.2, 6.2, 1.2, M.titanium, gx, 1.6, d * 0.22);
    }
    addBox(g, w * 0.72, 0.8, 1.4, M.titanium, 0, 7.2, d * 0.22);
  }
  return g;
}

const MODELS = [
  ['abyssal-magrail-depot.glb', () => buildDomeBuilding('abyssal-magrail-depot', 16, 16, { wings: true, airlock: true, glow: M.amberGlow })],
  ['abyssal-freight-bay.glb', () => buildDomeBuilding('abyssal-freight-bay', 17, 17, { wings: true, pipes: true, glow: M.amberGlow })],
  ['abyssal-sub-garage.glb', () => buildDomeBuilding('abyssal-sub-garage', 11, 11, { airlock: true, glow: M.amberGlow })],
  ['abyssal-substation.glb', () => buildDomeBuilding('abyssal-substation', 10, 10, { pipes: true, spire: 3.4, glow: M.cyanGlow })],
  ['abyssal-fusion-core.glb', () => buildDomeBuilding('abyssal-fusion-core', 18, 18, { twin: true, pipes: true, spire: 6.5, glow: M.cyanGlow })],
  ['abyssal-sewage-pump.glb', () => buildDomeBuilding('abyssal-sewage-pump', 11, 11, { pipes: true, glow: M.kelp })],
  ['abyssal-bio-recycler.glb', () => buildDomeBuilding('abyssal-bio-recycler', 17, 17, { twin: true, pipes: true, glow: M.kelp })],
  ['abyssal-detention-pod.glb', () => buildDomeBuilding('abyssal-detention-pod', 11, 11, { airlock: true, spire: 2.8, glow: M.amberGlow })],
  ['abyssal-security-academy.glb', () => buildDomeBuilding('abyssal-security-academy', 16, 16, { wings: true, spire: 4.0, glow: M.cyanGlow })],
  ['abyssal-breach-training.glb', () => buildDomeBuilding('abyssal-breach-training', 16, 16, { twin: true, airlock: true, glow: M.coral })],
  ['abyssal-high-school.glb', () => buildDomeBuilding('abyssal-high-school', 16, 16, { twin: true, airlock: true, glow: M.cyanGlow })],
  ['abyssal-data-archive.glb', () => buildDomeBuilding('abyssal-data-archive', 11, 11, { spire: 4.5, glow: M.cyanGlow })],
  ['abyssal-council-dome.glb', () => buildDomeBuilding('abyssal-council-dome', 18, 18, { twin: true, spire: 7.0, wings: true, glow: M.cyanGlow })],
  ['abyssal-beacon-monument.glb', () => {
    const g = new THREE.Group();
    g.name = 'abyssal-beacon-monument';
    addCyl(g, 4.4, 5.0, 0.8, M.hullDark, 0, 0, 0, 16);
    addCyl(g, 0.9, 1.8, 9.6, M.titanium, 0, 0.8, 0, 12);
    addSphere(g, 1.8, M.cyanGlow, 0, 11.4, 0, 14);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      addBox(g, 0.5, 4.2, 1.4, M.hull, Math.cos(a) * 2.2, 0.8, Math.sin(a) * 2.2, -a);
    }
    return g;
  }],
  ['abyssal-shuttle-depot.glb', () => buildDomeBuilding('abyssal-shuttle-depot', 16, 16, { wings: true, airlock: true, glow: M.cyanGlow })],
  ['abyssal-pod-rank.glb', () => buildDomeBuilding('abyssal-pod-rank', 11, 11, { airlock: true, glow: M.amberGlow })],
  ['abyssal-magrail-station.glb', () => buildDomeBuilding('abyssal-magrail-station', 16, 12, { wings: true, airlock: true, glow: M.cyanGlow })],
  ['abyssal-sub-harbor.glb', () => buildSubDock('abyssal-sub-harbor', 16, 16, true)],
  ['abyssal-bio-research.glb', () => buildDomeBuilding('abyssal-bio-research', 16, 16, { twin: true, spire: 5.5, glow: M.kelp })],
  ['abyssal-coral-gallery.glb', () => buildDomeBuilding('abyssal-coral-gallery', 12, 12, { airlock: true, glow: M.coral })],
  ['abyssal-sonar-hall.glb', () => buildDomeBuilding('abyssal-sonar-hall', 16, 16, { domeScale: 0.42, spire: 5.0, glow: M.amberGlow })],
  ['abyssal-reef-sculpture.glb', () => {
    const g = new THREE.Group();
    g.name = 'abyssal-reef-sculpture';
    addBox(g, 12, 0.4, 12, M.seabed, 0, 0, 0);
    for (const [cx, cz, h] of [[-2.8, -2.0, 4.2], [2.8, -1.8, 3.6], [0, 0.6, 5.8], [-2.2, 2.8, 3.0], [2.4, 2.6, 3.4]]) {
      addCone(g, 1.1, h, M.coral, cx, 0.4, cz, 8);
      addSphere(g, 0.45, M.cyanGlow, cx, 0.4 + h, cz, 8);
    }
    return g;
  }],
  ['abyssal-sub-dock.glb', () => buildSubDock('abyssal-sub-dock', 11.5, 11.5, false)],
  ['abyssal-sub-ferry.glb', () => buildSubDock('abyssal-sub-ferry', 13, 13, false)],
  ['abyssal-sub-port.glb', () => buildSubDock('abyssal-sub-port', 18, 18, true)],
  // Zoned commercial & industrial models
  ['abyssal-arcade.glb', () => buildDomeBuilding('abyssal-arcade', 11, 11, { airlock: true, glow: M.coral })],
  ['abyssal-concourse.glb', () => buildDomeBuilding('abyssal-concourse', 16.5, 16.5, { twin: true, wings: true, glow: M.amberGlow })],
  ['abyssal-refinery.glb', () => buildDomeBuilding('abyssal-refinery', 11, 11, { pipes: true, glow: M.amberGlow })],
  ['abyssal-hydro-fab.glb', () => buildDomeBuilding('abyssal-hydro-fab', 16.5, 16.5, { twin: true, pipes: true, glow: M.kelp })],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/abyssal-reef/models/${file}`);
}
