#!/usr/bin/env node
/**
 * Generates the remaining era-adapted building & zone models for Cyberpunk 2099 (dlc/cyberpunk-2099).
 */
import path from 'node:path';
import {
  THREE, mat, addBox, addCyl, addCone, addSphere, addDockPier, exportGLB,
} from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/cyberpunk-2099/models');

const M = {
  obsidian: mat(0x4e596f, { roughness: 0.46, metalness: 0.25 }),
  gunmetal: mat(0x74819a, { roughness: 0.48, metalness: 0.3 }),
  chrome: mat(0x8a96a8, { roughness: 0.25, metalness: 0.85 }),
  glass: mat(0x2f4c6c, { roughness: 0.15, metalness: 0.35 }),
  neonCyan: mat(0x00f0ff, { roughness: 0.2, emissive: 0x00d8ff, emissiveIntensity: 1.25 }),
  neonMagenta: mat(0xff28a8, { roughness: 0.2, emissive: 0xff1490, emissiveIntensity: 1.25 }),
  neonAmber: mat(0xffb020, { roughness: 0.2, emissive: 0xff9000, emissiveIntensity: 1.15 }),
  neonLime: mat(0x40ff70, { roughness: 0.2, emissive: 0x20e050, emissiveIntensity: 1.1 }),
  // Lighter than the walls' shadow side, so a cloudy town seen from high up does not go black.
  roof: mat(0x68748c, { roughness: 0.8, metalness: 0.1 }),
  asphalt: mat(0x484f5c, { roughness: 0.92 }),
};

const ROOF_PLATE = 0.2;

/** A roof or deck slab: neon round the edge, with a dark plate over the rest so it does not glow from above. */
function addNeonEdgedSlab(g, w, h, d, neon, x, y, z, plate = M.roof) {
  const rim = Math.min(0.7, Math.min(w, d) * 0.085);
  addBox(g, w, h, d, neon, x, y, z);
  addBox(g, w - rim * 2, ROOF_PLATE, d - rim * 2, plate, x, y + h, z);
}

function buildCyberTower(name, w, d, h, opts = {}) {
  const g = new THREE.Group();
  g.name = name;
  const neon = opts.neon ?? M.neonCyan;
  const accent = opts.accent ?? M.neonMagenta;
  addBox(g, w, 0.4, d, M.asphalt, 0, 0, 0);
  // Brutalist podium
  addBox(g, w * 0.84, h * 0.45, d * 0.8, M.obsidian, 0, 0.4, 0);
  addNeonEdgedSlab(g, w * 0.86, 0.24, d * 0.82, neon, 0, 0.4 + h * 0.45, 0);
  // Angled upper megablock
  addBox(g, w * 0.64, h * 0.55, d * 0.6, M.gunmetal, 0, 0.64 + h * 0.45, 0);
  addNeonEdgedSlab(g, w * 0.66, 0.24, d * 0.62, accent, 0, 0.64 + h, 0);
  if (opts.holoSign) {
    addBox(g, w * 0.48, 2.2, 0.25, accent, 0, h * 0.65, d * 0.42);
    addBox(g, w * 0.56, 0.28, 1.4, neon, 0, 3.0, d * 0.44);
  }
  if (opts.spire) {
    addCyl(g, 0.2, 0.55, opts.spire, M.chrome, 0, 0.88 + h, 0, 8);
    addSphere(g, 0.55, neon, 0, 0.88 + h + opts.spire, 0, 10);
  }
  if (opts.bays) {
    for (const bx of [-w * 0.24, w * 0.24]) {
      addBox(g, w * 0.28, 2.8, 0.4, M.glass, bx, 0.4, d * 0.4);
      addBox(g, w * 0.3, 0.2, 0.5, neon, bx, 3.2, d * 0.4);
    }
  }
  if (opts.helipad) {
    const roof = 0.88 + h + ROOF_PLATE;
    addCyl(g, w * 0.28, w * 0.3, 0.35, M.chrome, 0, roof, 0, 16);
    addCyl(g, w * 0.22, w * 0.22, 0.45, neon, 0, roof, 0, 16);
    addCyl(g, w * 0.195, w * 0.195, 0.6, M.asphalt, 0, roof, 0, 16);
  }
  if (opts.reactors) {
    for (const rx of [-w * 0.25, w * 0.25]) {
      addCyl(g, 1.8, 2.2, h * 0.85, M.chrome, rx, 0.4, -d * 0.16, 12);
      addCyl(g, 2.0, 2.0, 0.3, neon, rx, 0.4 + h * 0.55, -d * 0.16, 12);
    }
  }
  return g;
}

function buildCyberPier(name, w, d, cranes = false) {
  const g = new THREE.Group();
  g.name = name;
  addDockPier(g, w, d, M.obsidian, M.chrome, 1.4);
  addNeonEdgedSlab(g, w * 0.9, 0.18, d * 0.9, M.neonCyan, 0, 1.42, 0);
  addBox(g, w * 0.72, 4.2, d * 0.38, M.gunmetal, 0, 1.6, -d * 0.24);
  addNeonEdgedSlab(g, w * 0.74, 0.24, d * 0.4, M.neonMagenta, 0, 5.8, -d * 0.24);
  if (cranes) {
    for (const cx of [-w * 0.28, w * 0.28]) {
      addBox(g, 1.2, 6.8, 1.2, M.chrome, cx, 1.6, d * 0.22);
      addBox(g, 0.35, 0.35, 4.8, M.neonAmber, cx, 8.2, d * 0.32);
    }
  }
  return g;
}

const MODELS = [
  ['cyber-magrail-depot.glb', () => buildCyberTower('cyber-magrail-depot', 16, 16, 6.6, { bays: true, neon: M.neonCyan })],
  ['cyber-freight-yard.glb', () => buildCyberTower('cyber-freight-yard', 17, 17, 6.0, { bays: true, neon: M.neonAmber })],
  ['cyber-parking-stack.glb', () => buildCyberTower('cyber-parking-stack', 12, 12, 9.2, { bays: true, neon: M.neonCyan, accent: M.neonAmber })],
  ['cyber-auto-modshop.glb', () => buildCyberTower('cyber-auto-modshop', 11, 11, 5.2, { bays: true, holoSign: true, neon: M.neonMagenta })],
  ['cyber-charge-station.glb', () => {
    const g = new THREE.Group();
    g.name = 'cyber-charge-station';
    addBox(g, 11, 0.35, 11, M.asphalt, 0, 0, 0);
    addBox(g, 7.6, 3.6, 3.8, M.obsidian, 0, 0.35, -2.6);
    addBox(g, 8.8, 0.45, 4.6, M.gunmetal, 0, 3.8, 1.6);
    addNeonEdgedSlab(g, 9.0, 0.2, 4.8, M.neonCyan, 0, 4.25, 1.6);
    for (const px of [-2.6, 2.6]) {
      addBox(g, 0.5, 3.45, 0.5, M.chrome, px, 0.35, 3.0);
      addBox(g, 0.7, 1.8, 0.5, M.neonMagenta, px, 0.35, 1.4);
    }
    return g;
  }],
  ['cyber-substation.glb', () => buildCyberTower('cyber-substation', 10, 10, 5.4, { spire: 3.6, neon: M.neonAmber })],
  ['cyber-wind-spire.glb', () => {
    const g = new THREE.Group();
    g.name = 'cyber-wind-spire';
    addBox(g, 10, 0.4, 10, M.obsidian, 0, 0, 0);
    // Vertical-axis neon cyber turbine spire
    addCyl(g, 0.65, 1.1, 14.0, M.chrome, 0, 0.4, 0, 12);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      addBox(g, 0.35, 7.5, 1.4, M.neonCyan, Math.cos(a) * 1.8, 5.5, Math.sin(a) * 1.8, -a);
    }
    return g;
  }],
  ['cyber-solar-array.glb', () => {
    const g = new THREE.Group();
    g.name = 'cyber-solar-array';
    addBox(g, 16, 0.4, 16, M.obsidian, 0, 0, 0);
    for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) {
      const panel = addBox(g, 3.8, 0.25, 3.4, M.glass, c * 4.6, 1.6, r * 4.6);
      panel.rotation.x = 0.35;
      addBox(g, 3.9, 0.14, 0.16, M.neonCyan, c * 4.6, 2.2, r * 4.6 - 1.5);
    }
    return g;
  }],
  ['cyber-fusion-plant.glb', () => buildCyberTower('cyber-fusion-plant', 18, 18, 9.6, { reactors: true, spire: 6.0, neon: M.neonCyan })],
  ['cyber-sewage-pump.glb', () => buildCyberTower('cyber-sewage-pump', 11, 11, 5.0, { reactors: true, neon: M.neonLime })],
  ['cyber-bio-reclaimer.glb', () => buildCyberTower('cyber-bio-reclaimer', 17, 17, 6.4, { reactors: true, neon: M.neonLime })],
  ['cyber-cryo-prison.glb', () => buildCyberTower('cyber-cryo-prison', 12, 12, 8.6, { spire: 3.0, neon: M.neonAmber, accent: M.neonMagenta })],
  ['cyber-tactical-academy.glb', () => buildCyberTower('cyber-tactical-academy', 16, 16, 8.4, { helipad: true, neon: M.neonCyan })],
  ['cyber-drone-helipad.glb', () => buildCyberTower('cyber-drone-helipad', 14, 14, 5.4, { helipad: true, neon: M.neonAmber })],
  ['cyber-fire-sim-hub.glb', () => buildCyberTower('cyber-fire-sim-hub', 16, 16, 7.2, { bays: true, neon: M.neonAmber })],
  ['cyber-high-school.glb', () => buildCyberTower('cyber-high-school', 16, 16, 8.4, { holoSign: true, neon: M.neonCyan })],
  ['cyber-net-archive.glb', () => buildCyberTower('cyber-net-archive', 12, 12, 8.8, { spire: 4.5, neon: M.neonCyan })],
  ['cyber-megacorp-senate.glb', () => buildCyberTower('cyber-megacorp-senate', 18, 18, 14.0, { spire: 7.5, holoSign: true, neon: M.neonMagenta })],
  ['cyber-holo-monument.glb', () => {
    const g = new THREE.Group();
    g.name = 'cyber-holo-monument';
    addBox(g, 11, 0.5, 11, M.obsidian, 0, 0, 0);
    addCyl(g, 2.2, 3.2, 2.0, M.gunmetal, 0, 0.5, 0, 8);
    addCone(g, 1.8, 10.5, M.neonCyan, 0, 2.5, 0, 6);
    addSphere(g, 1.6, M.neonMagenta, 0, 12.6, 0, 12);
    return g;
  }],
  ['cyber-vr-arcade-park.glb', () => buildCyberTower('cyber-vr-arcade-park', 16, 16, 9.0, { holoSign: true, spire: 5.5, neon: M.neonMagenta, accent: M.neonCyan })],
  ['cyber-magbus-depot.glb', () => buildCyberTower('cyber-magbus-depot', 16, 16, 6.2, { bays: true, neon: M.neonCyan })],
  ['cyber-autocab-hub.glb', () => buildCyberTower('cyber-autocab-hub', 11, 11, 5.4, { bays: true, holoSign: true, neon: M.neonAmber })],
  ['cyber-magrail-terminal.glb', () => buildCyberTower('cyber-magrail-terminal', 16, 12, 9.6, { holoSign: true, spire: 4.0, neon: M.neonCyan })],
  ['cyber-vtol-port.glb', () => buildCyberTower('cyber-vtol-port', 18, 18, 6.8, { helipad: true, spire: 5.0, neon: M.neonCyan })],
  ['cyber-orbital-spaceport.glb', () => buildCyberTower('cyber-orbital-spaceport', 22, 22, 11.0, { helipad: true, spire: 9.0, reactors: true, neon: M.neonMagenta })],
  ['cyber-harbor.glb', () => buildCyberPier('cyber-harbor', 16, 16, true)],
  ['cyber-cybernetics-lab.glb', () => buildCyberTower('cyber-cybernetics-lab', 16, 16, 10.0, { spire: 5.0, neon: M.neonLime, accent: M.neonCyan })],
  ['cyber-memory-vault.glb', () => buildCyberTower('cyber-memory-vault', 12, 12, 6.4, { spire: 3.5, neon: M.neonCyan })],
  ['cyber-holo-gallery.glb', () => buildCyberTower('cyber-holo-gallery', 12, 12, 7.6, { holoSign: true, neon: M.neonMagenta })],
  ['cyber-synth-hall.glb', () => buildCyberTower('cyber-synth-hall', 16, 16, 10.4, { holoSign: true, spire: 5.0, neon: M.neonMagenta, accent: M.neonCyan })],
  ['cyber-neon-sculpture.glb', () => {
    const g = new THREE.Group();
    g.name = 'cyber-neon-sculpture';
    addBox(g, 12, 0.4, 12, M.obsidian, 0, 0, 0);
    addBox(g, 1.2, 6.8, 1.2, M.neonCyan, -2.4, 0.4, 0);
    addBox(g, 1.2, 8.2, 1.2, M.neonMagenta, 0, 0.4, 0);
    addBox(g, 1.2, 5.6, 1.2, M.neonAmber, 2.4, 0.4, 0);
    return g;
  }],
  ['cyber-dock.glb', () => buildCyberPier('cyber-dock', 11.5, 11.5, false)],
  ['cyber-marina.glb', () => buildCyberPier('cyber-marina', 14, 14, false)],
  ['cyber-ferry.glb', () => buildCyberPier('cyber-ferry', 13, 13, false)],
  ['cyber-megaport.glb', () => buildCyberPier('cyber-megaport', 18, 18, true)],
  // Zoned commercial & industrial
  ['cyber-neon-shop.glb', () => buildCyberTower('cyber-neon-shop', 11, 11, 8.0, { holoSign: true, neon: M.neonMagenta, accent: M.neonCyan })],
  ['cyber-holo-mall.glb', () => buildCyberTower('cyber-holo-mall', 16.5, 16.5, 15.0, { holoSign: true, spire: 5.0, neon: M.neonCyan, accent: M.neonMagenta })],
  ['cyber-foundry.glb', () => buildCyberTower('cyber-foundry', 11, 11, 6.2, { bays: true, reactors: true, neon: M.neonAmber })],
  ['cyber-synth-fab.glb', () => buildCyberTower('cyber-synth-fab', 16.5, 16.5, 9.2, { bays: true, reactors: true, neon: M.neonLime })],
];

for (const [file, fn] of MODELS) {
  await exportGLB(fn(), path.join(OUT, file));
  console.log(`Built dlc/cyberpunk-2099/models/${file}`);
}
