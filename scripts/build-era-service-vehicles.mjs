#!/usr/bin/env node
/**
 * Builds era-appropriate city service vehicles for the DLC packs.
 *
 * Each new service vehicle starts from one of its own pack's road vehicles (same cart, draught
 * animal or chassis, so it matches the era's style and keeps its wheel/horse joints), and gets
 * role props added: a healer's canopy and stretcher, water jars or barrels, a patrol banner,
 * refuse baskets, and so on. Motor eras get period bodies recoloured for the role.
 *
 *   node scripts/build-era-service-vehicles.mjs [--preview /workspace/era-svc/built.json]
 *
 * Then repack the changed packs: npm run dlc:pack -- dlc/<folder>
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { THREE, mat, exportGLB } from './lib/dlcModelKit.mjs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ROOT = path.resolve('dlc');

// ---------------------------------------------------------------- palette
const M = {
  wood: mat(0x7a5130), woodDark: mat(0x4a2f1c), woodLight: mat(0xa87c4f),
  reed: mat(0xcab068, { roughness: 0.95 }), reedDark: mat(0x9c8244, { roughness: 0.95 }),
  linen: mat(0xf0e7d4, { roughness: 0.92 }), linenShade: mat(0xd9ccb0, { roughness: 0.92 }),
  white: mat(0xf4f1ea, { roughness: 0.7 }), red: mat(0xb3261e, { roughness: 0.6 }),
  crimson: mat(0x8e1b1b, { roughness: 0.7 }), turq: mat(0x2d9ca8, { roughness: 0.4 }),
  lapis: mat(0x1e4e79, { roughness: 0.45 }), gold: mat(0xd9b048, { roughness: 0.35, metalness: 0.65 }),
  bronze: mat(0x9c6b32, { roughness: 0.4, metalness: 0.7 }), brass: mat(0xc9a24a, { roughness: 0.3, metalness: 0.8 }),
  clay: mat(0xb56a3c, { roughness: 0.8 }), clayDark: mat(0x8a4a28, { roughness: 0.8 }),
  water: mat(0x2496b5, { roughness: 0.2 }), iron: mat(0x2b2d30, { roughness: 0.5, metalness: 0.7 }),
  black: mat(0x1b1b1d, { roughness: 0.6 }), leather: mat(0x5a3520, { roughness: 0.8 }),
  refuse: mat(0x5d5340, { roughness: 1 }), ash: mat(0x6e675c, { roughness: 1 }),
  indigo: mat(0x263a63, { roughness: 0.85 }), edoRed: mat(0xb5302a, { roughness: 0.8 }),
  bamboo: mat(0xc8b46a, { roughness: 0.85 }), tapa: mat(0xb98a55, { roughness: 0.9 }),
  leaf: mat(0x3f7a3a, { roughness: 0.9 }), cream: mat(0xefe3c4, { roughness: 0.8 }),
  olive: mat(0x4b5320, { roughness: 0.7 }), khaki: mat(0x8a7b55, { roughness: 0.8 }),
  decoWhite: mat(0xf1efe8, { roughness: 0.35, metalness: 0.2 }), decoGreen: mat(0x2f5d3a, { roughness: 0.45 }),
  neon: mat(0x10131c, { roughness: 0.3, metalness: 0.6 }),
  cyanGlow: mat(0x0b3a44, { emissive: 0x27e8ff, emissiveIntensity: 1.2 }),
  magentaGlow: mat(0x3a0b2e, { emissive: 0xff3ad1, emissiveIntensity: 1.2 }),
  greenGlow: mat(0x0b3a1c, { emissive: 0x39ff7a, emissiveIntensity: 1.1 }),
  whiteGlow: mat(0xdffcff, { emissive: 0xbff8ff, emissiveIntensity: 0.9 }),
  titanium: mat(0x8d99a6, { roughness: 0.35, metalness: 0.8 }),
  skin: mat(0xc68a5b, { roughness: 0.8 }),
};

function box(g, w, h, d, m, x, y, z, ry = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  if (ry) mesh.rotation.y = ry;
  g.add(mesh);
  return mesh;
}
function cyl(g, rt, rb, h, m, x, y, z, segs = 12) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), m);
  mesh.position.set(x, y + h / 2, z);
  g.add(mesh);
  return mesh;
}
function sphere(g, r, m, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}
/** Cylinder lying along X (logs, pumps, rolled mats). */
function logX(g, r, len, m, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------- props
/** A jar/amphora: belly, neck, lip. */
function jar(g, x, y, z, s, body, lip = body) {
  sphere(g, 0.32 * s, body, x, y + 0.34 * s, z).scale.set(1, 1.15, 1);
  cyl(g, 0.12 * s, 0.16 * s, 0.26 * s, body, x, y + 0.62 * s, z, 10);
  cyl(g, 0.17 * s, 0.17 * s, 0.05 * s, lip, x, y + 0.86 * s, z, 10);
}
/** Open woven basket with a rim. */
function basket(g, x, y, z, r, h, m, fill) {
  cyl(g, r, r * 0.78, h, m, x, y, z, 10);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.09, 6, 14), M.reedDark);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(x, y + h, z);
  g.add(rim);
  if (fill) sphere(g, r * 0.85, fill, x, y + h, z).scale.set(1, 0.45, 1);
}
/** Wooden barrel / cask standing upright, with iron hoops. */
function barrel(g, x, y, z, r, h, m = M.wood, hoop = M.iron) {
  cyl(g, r * 0.9, r * 0.9, h, m, x, y, z, 12);
  for (const f of [0.2, 0.78]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.93, r * 0.06, 5, 14), hoop);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y + h * f, z);
    g.add(ring);
  }
}
/** Barrel lying on its side along X. */
function barrelLying(g, x, y, z, r, len, m = M.wood) {
  logX(g, r, len, m, x, y + r, z);
  for (const f of [-0.3, 0.3]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.06, 5, 14), M.iron);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(x + len * f, y + r, z);
    g.add(ring);
  }
}
/** Four posts and a cloth roof over a bed. */
function canopy(g, cx, y, cz, len, wid, postH, cloth, trim, roofH = 0.22) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    cyl(g, 0.035, 0.04, postH, M.woodDark, cx + sx * (len / 2 - 0.06), y, cz + sz * (wid / 2 - 0.06), 6);
  }
  box(g, len + 0.16, 0.06, wid + 0.16, cloth, cx, y + postH, cz);
  box(g, len + 0.18, roofH, wid + 0.18, cloth, cx, y + postH + 0.06, cz);
  if (trim) box(g, len + 0.2, 0.07, wid + 0.2, trim, cx, y + postH - 0.05, cz);
}
/** A stretcher / litter bed with two carrying poles. */
function stretcher(g, cx, y, cz, len, wid, cloth = M.linen) {
  for (const sz of [-1, 1]) logX(g, 0.035, len + 0.5, M.woodLight, cx, y + 0.05, cz + sz * wid / 2);
  box(g, len, 0.05, wid, cloth, cx, y + 0.04, cz);
  box(g, 0.32, 0.1, wid * 0.7, M.linenShade, cx + len / 2 - 0.25, y + 0.09, cz);
}
/** Banner on a pole. */
function banner(g, x, y, z, h, cloth, emblem) {
  cyl(g, 0.03, 0.035, h, M.woodDark, x, y, z, 6);
  box(g, 0.03, h * 0.42, 0.62, cloth, x - 0.02, y + h * 0.52, -0.31 + 0.0);
  if (emblem) box(g, 0.035, h * 0.12, 0.18, emblem, x - 0.025, y + h * 0.66, -0.31);
}
/** Painted cross (medical) on a vertical panel facing +/-Z. */
function crossZ(g, x, y, z, s, m = M.red) {
  box(g, s * 0.3, s, 0.02, m, x, y, z);
  box(g, s, s * 0.3, 0.02, m, x, y + s * 0.35, z);
}
/** Hand pump: a cylinder with a lever. */
function handPump(g, x, y, z, m = M.bronze) {
  cyl(g, 0.11, 0.13, 0.75, m, x, y, z, 10);
  const lever = box(g, 0.7, 0.05, 0.06, M.woodDark, x + 0.25, y + 0.78, z);
  lever.rotation.z = 0.25;
  logX(g, 0.05, 0.35, m, x + 0.2, y + 0.45, z);
}
/** Simple standing figure (for crews / bearers), facing +X. */
function figure(g, x, z, robe, head = M.skin, h = 1.7) {
  cyl(g, 0.17, 0.24, h * 0.62, robe, x, 0, z, 8);
  sphere(g, 0.13, head, x, h * 0.62 + 0.14, z);
}

// ---------------------------------------------------------------- loading
const loader = new GLTFLoader();
async function loadBase(folder, file) {
  const buf = await readFile(path.join(ROOT, folder, 'models', file));
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  return scene;
}

/** Recolour cloned materials whose colour matches a predicate. */
function recolour(root, predicate, color) {
  const done = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const next = mats.map(m => {
      if (!m?.color || !predicate(m)) return m;
      if (!done.has(m)) { const c = m.clone(); c.color = new THREE.Color(color); done.set(m, c); }
      return done.get(m);
    });
    o.material = Array.isArray(o.material) ? next : next[0];
  });
}
const lum = m => { const c = m.color; return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
const sat = m => { const c = m.color; const mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b); return mx - mn; };

// ---------------------------------------------------------------- vehicles
/**
 * Bed estimate: the cargo area sits behind the draught animal. We place props relative to the
 * model's bounds: rear is -X. bedX is a fraction from the rear.
 */
function boundsOf(scene) {
  const b = new THREE.Box3().setFromObject(scene);
  return { b, size: b.getSize(new THREE.Vector3()) };
}

const VEHICLES = [
  // ---- Age of Pyramids
  { folder: 'age-of-pyramids', id: 'nile-passenger-cart', base: 'papyrus-cart.glb', role: 'bus', lengthMeters: 4.6, speedFactor: 0.5,
    name: 'Nile Passenger Cart', description: 'Donkey cart carrying townsfolk along the causeways.', decorate() {} },
  { folder: 'age-of-pyramids', id: 'hired-chariot', base: 'egyptian-chariot.glb', role: 'taxi', lengthMeters: 4.2, speedFactor: 0.7,
    name: 'Hired Chariot', description: 'Light chariot hired for a fare.', decorate() {} },
  { folder: 'age-of-pyramids', id: 'reed-basket-cart', base: 'papyrus-cart.glb', role: 'garbage', lengthMeters: 4.6, speedFactor: 0.5,
    name: 'Reed Basket Refuse Cart', description: 'Donkey cart piled with woven reed baskets of refuse and Nile mud, hauled out to the desert edge.',
    decorate(g, { b }) {
      const y = 0.95, rear = b.min.x;
      basket(g, rear + 0.75, y, 0.28, 0.34, 0.5, M.reed, M.refuse);
      basket(g, rear + 0.75, y, -0.3, 0.32, 0.46, M.reedDark, M.ash);
      basket(g, rear + 1.45, y, 0.0, 0.36, 0.55, M.reed, M.refuse);
      basket(g, rear + 1.45, y + 0.55, 0.0, 0.26, 0.3, M.reedDark);
    } },

  // ---- Imperial Rome (bus/taxi are disabled in Rome, but covered for completeness)
  { folder: 'roman-times', id: 'raeda-omnibus', base: 'patrician-carriage.glb', role: 'bus', lengthMeters: 5.0, speedFactor: 0.55,
    name: 'Raeda Passenger Carriage', description: 'Covered four-wheeled carriage carrying townsfolk between the fora.',
    decorate() {} },
  { folder: 'roman-times', id: 'cisium-hire-cart', base: 'chariot.glb', role: 'taxi', lengthMeters: 3.9, speedFactor: 0.7,
    name: 'Cisium Hire Cart', description: 'Light two-wheeled hired cart for a single fare.',
    decorate() {} },

  // ---- Ancient Greece
  { folder: 'ancient-greece', id: 'asclepius-healer-wagon', base: 'olive-ox-cart.glb', role: 'ambulance', lengthMeters: 5.6, speedFactor: 0.42,
    name: "Asclepieion Healer's Wagon", description: "Ox wagon with a linen canopy and stretcher, carrying healers from the Asclepieion.",
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.0;
      stretcher(g, rear + 1.3, y, 0, 1.7, 0.62);
      canopy(g, rear + 1.3, y, 0, 2.1, 1.5, 1.15, M.linen, M.turq);
      // Staff of Asclepius on the canopy side: a rod with a coiled serpent (small spheres).
      cyl(g, 0.025, 0.025, 0.6, M.woodDark, rear + 1.3, y + 1.2, 0.78, 6);
    } },
  { folder: 'ancient-greece', id: 'kopros-refuse-cart', base: 'amphora-handcart.glb', role: 'garbage', lengthMeters: 3.7, speedFactor: 0.36,
    name: 'Koprologoi Refuse Cart', description: 'Handcart of the koprologoi dung-collectors, loaded with baskets of refuse.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.75;
      basket(g, rear + 0.7, y, 0.25, 0.32, 0.46, M.reed, M.refuse);
      basket(g, rear + 0.7, y, -0.28, 0.3, 0.42, M.reedDark, M.ash);
      basket(g, rear + 1.35, y, 0, 0.34, 0.5, M.reed, M.refuse);
    } },
  { folder: 'ancient-greece', id: 'agora-handcart-omnibus', base: 'olive-ox-cart.glb', role: 'bus', lengthMeters: 5.6, speedFactor: 0.4,
    name: 'Agora Ox Wagon', description: 'Ox wagon carrying townsfolk to the agora.', decorate() {} },
  { folder: 'ancient-greece', id: 'hire-chariot', base: 'greek-chariot.glb', role: 'taxi', lengthMeters: 5.4, speedFactor: 0.6,
    name: 'Hired Chariot', description: 'Light chariot hired for a fare.', decorate() {} },

  // ---- Medieval Europe
  { folder: 'medieval-europe', id: 'infirmary-wagon', base: 'noble-carriage.glb', role: 'ambulance', lengthMeters: 6.8, speedFactor: 0.55,
    name: 'Monastic Infirmary Wagon', description: 'Covered wagon of the monastery infirmary, marked with a red cross, carrying the sick to the monks.',
    decorate(g, { b, size }) {
      const cx = b.min.x + size.x * 0.32, top = b.max.y;
      for (const sz of [-1, 1]) crossZ(g, cx, top * 0.55, sz * (size.z / 2 + 0.01), 0.55, M.red);
    } },
  { folder: 'medieval-europe', id: 'raker-refuse-cart', base: 'ox-cart.glb', role: 'garbage', lengthMeters: 6.8, speedFactor: 0.4,
    name: "Rakers' Refuse Cart", description: "Ox cart of the town rakers, heaped with refuse and dung hauled outside the walls.",
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.05;
      basket(g, rear + 0.8, y, 0.3, 0.36, 0.5, M.reed, M.refuse);
      basket(g, rear + 0.8, y, -0.32, 0.34, 0.46, M.reedDark, M.ash);
      sphere(g, 0.6, M.refuse, rear + 1.6, y + 0.1, 0).scale.set(1.2, 0.55, 0.9);
      logX(g, 0.04, 1.6, M.woodLight, rear + 1.2, y + 0.55, 0.1);
    } },
  { folder: 'medieval-europe', id: 'town-passenger-wagon', base: 'travelling-coach.glb', role: 'bus', lengthMeters: 8.0, speedFactor: 0.58,
    name: 'Town Passenger Wagon', description: 'Covered wagon carrying townsfolk.', decorate() {} },
  { folder: 'medieval-europe', id: 'hired-carriage', base: 'noble-carriage.glb', role: 'taxi', lengthMeters: 6.8, speedFactor: 0.6,
    name: 'Hired Carriage', description: 'Carriage hired for a fare.', decorate() {} },

  // ---- Viking Norse
  { folder: 'viking-norse', id: 'healer-wagon', base: 'merchant-wagon.glb', role: 'ambulance', lengthMeters: 7.2, speedFactor: 0.46,
    name: "Völva Healer's Wagon", description: 'Hide-covered wagon carrying the settlement healer and a stretcher to the sick.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.95;
      stretcher(g, rear + 1.3, y, 0, 1.7, 0.6, M.linenShade);
      canopy(g, rear + 1.3, y, 0, 2.2, 1.6, 1.05, M.leather, M.cream, 0.3);
    } },
  { folder: 'viking-norse', id: 'midden-cart', base: 'norse-ox-cart.glb', role: 'garbage', lengthMeters: 6.8, speedFactor: 0.4,
    name: 'Midden Cart', description: 'Ox cart hauling ash, bones and refuse out to the midden.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.0;
      sphere(g, 0.62, M.ash, rear + 1.2, y + 0.1, 0).scale.set(1.3, 0.6, 0.95);
      basket(g, rear + 0.6, y, 0.25, 0.32, 0.42, M.reedDark, M.refuse);
      barrel(g, rear + 2.0, y, -0.3, 0.28, 0.55, M.woodDark);
    } },
  { folder: 'viking-norse', id: 'passenger-wagon', base: 'merchant-wagon.glb', role: 'bus', lengthMeters: 7.2, speedFactor: 0.46,
    name: 'Passenger Wagon', description: 'Wagon carrying villagers.', decorate() {} },
  { folder: 'viking-norse', id: 'hired-wagon', base: 'merchant-wagon.glb', role: 'taxi', lengthMeters: 7.2, speedFactor: 0.48,
    name: 'Hired Wagon', description: 'Wagon hired for a fare.', decorate() {} },

  // ---- Polynesian Island
  { folder: 'polynesian-island', id: 'healer-litter-cart', base: 'tapa-trade-wagon.glb', role: 'ambulance', lengthMeters: 7.1, speedFactor: 0.46,
    name: "Tahua Healer's Litter Cart", description: 'Cart carrying a palm-thatch canopy and a woven litter for the sick, with the village healer.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.9;
      stretcher(g, rear + 1.3, y, 0, 1.7, 0.62, M.tapa);
      canopy(g, rear + 1.3, y, 0, 2.2, 1.55, 1.05, M.leaf, M.reed, 0.32);
    } },
  { folder: 'polynesian-island', id: 'refuse-basket-cart', base: 'bamboo-handcart.glb', role: 'garbage', lengthMeters: 3.4, speedFactor: 0.36,
    name: 'Coconut-Husk Refuse Cart', description: 'Bamboo handcart stacked with palm-leaf baskets of husks and refuse.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.6;
      basket(g, rear + 0.65, y, 0.22, 0.3, 0.42, M.reed, M.refuse);
      basket(g, rear + 0.65, y, -0.24, 0.28, 0.38, M.reedDark, M.leaf);
      basket(g, rear + 1.25, y, 0, 0.32, 0.46, M.tapa, M.refuse);
    } },
  { folder: 'polynesian-island', id: 'village-wagon', base: 'tapa-trade-wagon.glb', role: 'bus', lengthMeters: 7.1, speedFactor: 0.46,
    name: 'Village Wagon', description: 'Wagon carrying villagers.', decorate() {} },
  { folder: 'polynesian-island', id: 'hired-handcart', base: 'bamboo-handcart.glb', role: 'taxi', lengthMeters: 3.4, speedFactor: 0.36,
    name: 'Hired Handcart', description: 'Handcart hired for a fare.', decorate() {} },

  // ---- Edo Japan
  { folder: 'edo-japan', id: 'doshin-patrol-kago', base: 'kago-palanquin.glb', role: 'police', lengthMeters: 4.4, speedFactor: 0.5,
    name: 'Doshin Patrol', description: 'Palanquin and attendants of the machi-bugyō police patrol, with an indigo banner.',
    decorate(g, { b, size }) {
      banner(g, b.min.x + 0.25, 0.9, 0, 1.9, M.indigo, M.white);
      box(g, 0.5, 0.04, size.z * 0.9, M.edoRed, b.min.x + size.x * 0.5, b.max.y - 0.02, 0);
    } },
  { folder: 'edo-japan', id: 'hikeshi-pump-cart', base: 'daihachiguruma.glb', role: 'fire', lengthMeters: 3.6, speedFactor: 0.46,
    name: 'Hikeshi Pump Cart', description: 'Handcart of the hikeshi fire brigades carrying a wooden hand pump, water buckets and a matoi standard.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.7;
      handPump(g, rear + 1.0, y, 0, M.wood);
      for (const [dx, dz] of [[0.35, 0.3], [0.35, -0.3], [1.65, 0.25]]) cyl(g, 0.17, 0.14, 0.3, M.woodDark, rear + dx, y, dz, 10);
      // matoi: pole with a round crest and hanging strips
      cyl(g, 0.03, 0.03, 2.2, M.woodDark, rear + 1.9, y, -0.3, 6);
      const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 14), M.white);
      crest.rotation.x = Math.PI / 2;
      crest.position.set(rear + 1.9, y + 2.0, -0.3);
      g.add(crest);
      for (let i = -2; i <= 2; i++) box(g, 0.02, 0.45, 0.07, M.white, rear + 1.9, y + 1.25, -0.3 + i * 0.09);
    } },
  { folder: 'edo-japan', id: 'kusushi-medical-kago', base: 'kago-palanquin.glb', role: 'ambulance', lengthMeters: 4.4, speedFactor: 0.45,
    name: 'Kusushi Medical Kago', description: 'Closed palanquin carrying a kampō physician and the sick, hung with a white curtain.',
    decorate(g, { b, size }) {
      const cx = b.min.x + size.x * 0.5;
      for (const sz of [-1, 1]) box(g, 0.9, 0.55, 0.02, M.white, cx, 0.75, sz * (size.z / 2 + 0.005));
      for (const sz of [-1, 1]) box(g, 0.12, 0.36, 0.025, M.edoRed, cx, 0.84, sz * (size.z / 2 + 0.012)),
        box(g, 0.36, 0.12, 0.025, M.edoRed, cx, 0.96, size.z / 2 + 0.012);
      box(g, 0.36, 0.12, 0.025, M.edoRed, cx, 0.96, -(size.z / 2 + 0.012));
    } },
  { folder: 'edo-japan', id: 'gomiya-refuse-cart', base: 'daihachiguruma.glb', role: 'garbage', lengthMeters: 3.6, speedFactor: 0.4,
    name: 'Gomiya Refuse Cart', description: 'Handcart of the gomiya refuse collectors, loaded with bamboo baskets of waste.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.7;
      basket(g, rear + 0.7, y, 0.25, 0.3, 0.45, M.bamboo, M.refuse);
      basket(g, rear + 0.7, y, -0.27, 0.28, 0.4, M.reedDark, M.ash);
      basket(g, rear + 1.35, y, 0, 0.32, 0.5, M.bamboo, M.refuse);
    } },
  { folder: 'edo-japan', id: 'shared-kago', base: 'kago-palanquin.glb', role: 'bus', lengthMeters: 4.4, speedFactor: 0.45,
    name: 'Shared Kago', description: 'Palanquin carrying passengers.', decorate() {} },
  { folder: 'edo-japan', id: 'hire-jinrikisha', base: 'jinrikisha.glb', role: 'taxi', lengthMeters: 2.8, speedFactor: 0.58,
    name: 'Hired Jinrikisha', description: 'Rickshaw hired for a fare.', decorate() {} },

  // ---- Wild West
  { folder: 'wild-west', id: 'ambulance-wagon', base: 'buckboard-wagon.glb', role: 'ambulance', lengthMeters: 6.3, speedFactor: 0.62,
    name: 'Horse Ambulance Wagon', description: 'Covered buckboard ambulance with a white canvas tilt and red crosses, carrying a stretcher.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.0;
      stretcher(g, rear + 1.25, y, 0, 1.8, 0.62);
      // canvas tilt: rounded roof from hoops
      const tilt = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 2.3, 12, 1, true, 0, Math.PI), M.white);
      tilt.rotation.z = Math.PI / 2;
      tilt.position.set(rear + 1.25, y + 0.55, 0);
      g.add(tilt);
      for (const sz of [-1, 1]) crossZ(g, rear + 1.25, y + 0.75, sz * 0.86, 0.42, M.red);
    } },
  { folder: 'wild-west', id: 'night-soil-wagon', base: 'conestoga-wagon.glb', role: 'garbage', lengthMeters: 7.7, speedFactor: 0.45,
    name: 'Night-Soil & Refuse Wagon', description: 'Heavy wagon with lidded barrels and crates of refuse, hauled to the town dump.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.15;
      barrel(g, rear + 0.8, y, 0.32, 0.32, 0.7, M.woodDark);
      barrel(g, rear + 0.8, y, -0.34, 0.32, 0.7, M.woodDark);
      barrel(g, rear + 1.55, y, 0, 0.34, 0.75, M.wood);
      box(g, 0.6, 0.45, 0.6, M.woodLight, rear + 2.25, y, 0.1);
    } },

  { folder: 'wild-west', id: 'passenger-stagecoach', base: 'concord-stagecoach.glb', role: 'bus', lengthMeters: 7.7, speedFactor: 0.62,
    name: 'Passenger Stagecoach', description: 'Concord stagecoach carrying townsfolk and travellers.', decorate() {} },
  { folder: 'wild-west', id: 'hired-buckboard', base: 'buckboard-wagon.glb', role: 'taxi', lengthMeters: 6.3, speedFactor: 0.55,
    name: 'Hired Buckboard', description: 'Buckboard wagon hired for a fare.', decorate() {} },

  // ---- 1920s Art Deco
  { folder: 'art-deco-1920s', id: 'deco-ambulance', base: 'delivery-van.glb', role: 'ambulance', lengthMeters: 4.8, speedFactor: 0.82, hasLights: true,
    name: '1920s Motor Ambulance', description: 'White 1920s panel-bodied motor ambulance with red crosses and a brass bell.',
    recolour: m => lum(m) > 0.12 && sat(m) > 0.08 && !(m.color.b > m.color.r && m.color.b > m.color.g), tint: 0xf1efe8,
    decorate(g, { b, size }) {
      const cx = b.min.x + size.x * 0.36;
      for (const sz of [-1, 1]) crossZ(g, cx, size.y * 0.42, sz * (size.z / 2 + 0.01), 0.6, M.red);
      sphere(g, 0.09, M.brass, b.max.x - 0.6, size.y * 0.62, size.z / 2 - 0.1);
    } },
  { folder: 'art-deco-1920s', id: 'deco-refuse-lorry', base: 'delivery-van.glb', role: 'garbage', lengthMeters: 4.8, speedFactor: 0.72, hasLights: true,
    name: '1920s Municipal Refuse Lorry', description: 'Dark green 1920s municipal lorry collecting ash bins and refuse.',
    recolour: m => lum(m) > 0.12 && sat(m) > 0.08 && !(m.color.b > m.color.r && m.color.b > m.color.g), tint: 0x2f5d3a,
    decorate(g, { b, size }) {
      cyl(g, 0.2, 0.18, 0.45, M.iron, b.min.x + 0.5, size.y * 0.55, 0.3, 10);
    } },

  // ---- Cyberpunk 2099
  { folder: 'cyberpunk-2099', id: 'trauma-response-unit', base: 'cargo-hauler.glb', role: 'ambulance', lengthMeters: 7.6, speedFactor: 0.95, hasLights: true,
    name: 'Trauma Response Unit', description: 'Armoured autonomous med-evac hauler with cyan life-sign strips and a glowing caduceus.',
    recolour: m => sat(m) > 0.12, tint: 0xe8f6f8,
    decorate(g, { b, size }) {
      const cx = b.min.x + size.x * 0.36;
      for (const sz of [-1, 1]) {
        box(g, size.x * 0.55, 0.08, 0.03, M.cyanGlow, cx, size.y * 0.5, sz * (size.z / 2 + 0.01));
        crossZ(g, cx, size.y * 0.58, sz * (size.z / 2 + 0.012), 0.7, M.cyanGlow);
      }
      box(g, 0.9, 0.08, 0.5, M.cyanGlow, b.max.x - 1.2, size.y * 0.95, 0);
    } },
  { folder: 'cyberpunk-2099', id: 'sanitation-drone-hauler', base: 'cargo-hauler.glb', role: 'garbage', lengthMeters: 7.8, speedFactor: 0.78, hasLights: true,
    name: 'Sanitation Drone Hauler', description: 'Autonomous recycler hauler with acid-green strip lights.',
    recolour: m => sat(m) > 0.12, tint: 0x243028,
    decorate(g, { b, size }) {
      const cx = b.min.x + size.x * 0.36;
      for (const sz of [-1, 1]) box(g, size.x * 0.55, 0.08, 0.03, M.greenGlow, cx, size.y * 0.5, sz * (size.z / 2 + 0.01));
    } },

  // ---- Abyssal Reef
  { folder: 'abyssal-reef', id: 'medic-rescue-sub', base: 'mini-sub-pod.glb', role: 'ambulance', lengthMeters: 4.2, speedFactor: 1.05, hasLights: true,
    name: 'Medic Rescue Sub', description: 'White rescue mini-sub with cyan medical crosses and a dorsal beacon.',
    recolour: m => sat(m) > 0.12, tint: 0xeef6f7,
    decorate(g, { b, size }) {
      for (const sz of [-1, 1]) crossZ(g, 0, size.y * 0.4, sz * (size.z / 2 + 0.01), 0.55, M.cyanGlow);
      box(g, 0.4, 0.08, 0.3, M.cyanGlow, -0.2, size.y, 0);
    } },
  { folder: 'abyssal-reef', id: 'reef-sweeper-sub', base: 'glass-bathysphere.glb', role: 'garbage', lengthMeters: 4.4, speedFactor: 0.85, hasLights: true,
    name: 'Reef Sweeper Sub', description: 'Crawler sub with a salvage scoop and collector tank for reef waste.',
    decorate(g, { b, size }) {
      box(g, 0.7, 0.35, size.z * 0.8, M.bronze, b.max.x - 0.2, 0.05, 0);
      cyl(g, 0.45, 0.45, size.y * 0.5, M.titanium, b.min.x + 0.4, size.y * 0.3, 0, 12);
    } },

  // ---- Construction crews (role: construction) ----
  { folder: 'age-of-pyramids', id: 'stone-block-sledge', base: 'stone-sledge.glb', role: 'construction', lengthMeters: 5.0, speedFactor: 0.4, hasLights: false,
    name: 'Ox Stone-Block Sledge', description: 'Timber sledge hauled by oxen, carrying a dressed limestone block and coils of hauling rope to the building site.',
    decorate(g, { b }) {
      const rear = b.min.x;
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 6, 14), M.reed);
      coil.rotation.x = Math.PI / 2; coil.position.set(rear + 0.35, 1.25, 0.45); g.add(coil);
      logX(g, 0.05, 1.4, M.woodDark, rear + 0.6, 1.35, -0.5);
    } },
  { folder: 'ancient-greece', id: 'marble-ox-wagon', base: 'olive-ox-cart.glb', role: 'construction', lengthMeters: 5.6, speedFactor: 0.4, hasLights: false,
    name: 'Marble Block Ox Wagon', description: 'Ox wagon carrying cut marble blocks, timber beams and a mason mallet to the building site.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.0;
      box(g, 0.9, 0.5, 0.7, M.white, rear + 0.75, y, 0.05);
      box(g, 0.7, 0.42, 0.6, M.linenShade, rear + 1.65, y, -0.05);
      logX(g, 0.09, 2.2, M.woodLight, rear + 1.2, y + 0.6, 0.55);
    } },
  { folder: 'roman-times', id: 'plaustrum-stone-cart', base: 'amphora-cart.glb', role: 'construction', lengthMeters: 4.6, speedFactor: 0.4, hasLights: false,
    name: 'Plaustrum Stone Cart', description: 'Heavy Roman plaustrum carrying travertine blocks, bricks and a lifting pulley for the fabri.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.95;
      box(g, 0.85, 0.48, 0.75, M.cream, rear + 0.7, y, 0);
      for (let i = 0; i < 3; i++) box(g, 0.32, 0.1, 0.18, M.clay, rear + 1.55, y + i * 0.1, (i - 1) * 0.22);
      cyl(g, 0.04, 0.05, 1.3, M.woodDark, rear + 0.25, y, 0.35, 6);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 6, 12), M.bronze);
      wheel.position.set(rear + 0.25, y + 1.2, 0.35); g.add(wheel);
    } },
  { folder: 'medieval-europe', id: 'masons-timber-wagon', base: 'ox-cart.glb', role: 'construction', lengthMeters: 6.8, speedFactor: 0.4, hasLights: false,
    name: 'Masons Timber and Stone Wagon', description: 'Ox wagon loaded with squared timber beams and dressed stone for the masons and carpenters.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 1.05;
      for (let i = 0; i < 3; i++) logX(g, 0.1, 2.3, i % 2 ? M.woodLight : M.wood, rear + 1.25, y + 0.1 + (i === 2 ? 0.18 : 0), (i === 2 ? 0 : (i - 0.5) * 0.24));
      box(g, 0.55, 0.38, 0.45, M.linenShade, rear + 0.45, y, -0.35);
    } },
  { folder: 'viking-norse', id: 'timber-haul-sledge', base: 'timber-sledge.glb', role: 'construction', lengthMeters: 7.0, speedFactor: 0.38, hasLights: false,
    name: 'Timber Haul Sledge', description: 'Ox-drawn timber sledge carrying logs, planks and an axe for the longhouse builders.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.75;
      for (const z of [-0.25, 0.25]) logX(g, 0.13, 2.4, M.woodLight, rear + 1.3, y + 0.35, z);
      logX(g, 0.13, 2.4, M.wood, rear + 1.3, y + 0.58, 0);
    } },
  { folder: 'edo-japan', id: 'daiku-timber-cart', base: 'daihachiguruma.glb', role: 'construction', lengthMeters: 3.6, speedFactor: 0.42, hasLights: false,
    name: 'Daiku Timber Cart', description: 'Heavy hand cart of the daiku carpenters, stacked with cedar beams, planks and a toolbox.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.62;
      for (let i = 0; i < 3; i++) logX(g, 0.07, 1.7, i % 2 ? M.woodLight : M.wood, rear + 0.95, y + 0.08 + (i === 2 ? 0.13 : 0), i === 2 ? 0 : (i - 0.5) * 0.18);
      box(g, 0.35, 0.22, 0.25, M.edoRed, rear + 0.3, y, 0.3);
    } },
  { folder: 'polynesian-island', id: 'thatch-log-handcart', base: 'bamboo-handcart.glb', role: 'construction', lengthMeters: 3.4, speedFactor: 0.36, hasLights: false,
    name: 'Thatch and Log Handcart', description: 'Bamboo handcart carrying logs, lashed poles and bundles of palm thatch for the hale builders.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.6;
      for (const z of [-0.2, 0.2]) logX(g, 0.09, 1.6, M.wood, rear + 0.9, y + 0.1, z);
      for (let i = 0; i < 2; i++) logX(g, 0.14, 1.2, i ? M.reed : M.reedDark, rear + 0.9, y + 0.36, (i - 0.5) * 0.3);
    } },
  { folder: 'wild-west', id: 'lumber-wagon', base: 'buckboard-wagon.glb', role: 'construction', lengthMeters: 6.3, speedFactor: 0.5, hasLights: false,
    name: 'Lumber Wagon', description: 'Horse-drawn lumber wagon stacked with sawn planks and beams for the frontier carpenters.',
    decorate(g, { b }) {
      const rear = b.min.x, y = 0.95;
      for (let i = 0; i < 4; i++) box(g, 2.2, 0.06, 0.22, i % 2 ? M.woodLight : M.wood, rear + 1.2, y + Math.floor(i / 2) * 0.06, ((i % 2) - 0.5) * 0.26);
      logX(g, 0.09, 2.3, M.woodDark, rear + 1.2, y + 0.22, 0);
    } },
  { folder: 'art-deco-1920s', id: 'deco-flatbed-truck', base: 'delivery-van.glb', role: 'construction', lengthMeters: 4.8, speedFactor: 0.75, hasLights: true,
    name: '1920s Flatbed Truck', description: 'Open-bed 1920s contractor flatbed carrying bricks, timber and cement sacks.',
    recolour: m => sat(m) > 0.12, tint: 0x3b4a3a,
    decorate(g, { b, size }) {
      const rear = b.min.x, y = size.y * 0.42;
      for (let i = 0; i < 3; i++) box(g, 1.3, 0.05, 0.2, M.woodLight, rear + 0.9, y + i * 0.05, -0.3);
      for (let i = 0; i < 2; i++) box(g, 0.45, 0.22, 0.3, M.clay, rear + 0.6 + i * 0.5, y, 0.35);
      box(g, 0.4, 0.2, 0.3, M.linenShade, rear + 1.5, y, 0.35);
    } },
  { folder: 'ww2-times', id: 'ww2-utility-lorry', base: 'deuce-truck.glb', role: 'construction', lengthMeters: 6.4, speedFactor: 0.65, hasLights: true,
    name: 'Wartime Utility Lorry', description: 'Olive 2.5-ton utility lorry carrying timber, sandbags and repair stores to rebuilding sites.',
    decorate(g, { b, size }) {
      const rear = b.min.x, y = size.y * 0.45;
      for (let i = 0; i < 3; i++) box(g, 1.8, 0.06, 0.22, M.woodLight, rear + 1.2, y + i * 0.06, -0.3);
      for (let i = 0; i < 3; i++) sphere(g, 0.2, M.khaki, rear + 0.6 + i * 0.45, y + 0.1, 0.4).scale.set(1.2, 0.5, 0.8);
    } },
  { folder: 'cyberpunk-2099', id: 'construction-mech-hauler', base: 'cargo-hauler.glb', role: 'construction', lengthMeters: 7.8, speedFactor: 0.8, hasLights: true,
    name: 'Construction Mech Hauler', description: 'Armoured hauler with a folded manipulator arm and glowing hazard stripes, carrying prefab panels.',
    recolour: m => sat(m) > 0.12, tint: 0xd8a020,
    decorate(g, { b, size }) {
      const rear = b.min.x, top = b.max.y;
      box(g, 1.6, 0.12, 1.4, M.titanium, rear + 1.4, top * 0.62, 0);
      const arm = box(g, 1.8, 0.18, 0.22, M.neon, rear + 1.6, top * 0.62 + 0.2, 0.5); arm.rotation.z = 0.15;
      box(g, 0.3, 0.3, 0.3, M.cyanGlow, rear + 2.6, top * 0.62 + 0.25, 0.5);
      for (const sz of [-1, 1]) box(g, 1.2, 0.08, 0.02, M.magentaGlow, rear + 1.4, top * 0.45, sz * (size.z / 2 + 0.01));
    } },
  { folder: 'abyssal-reef', id: 'reef-construction-sub', base: 'heavy-cargo-sub.glb', role: 'construction', lengthMeters: 10.7, speedFactor: 0.7, hasLights: true,
    name: 'Reef Construction Sub', description: 'Heavy cargo sub with a manipulator claw and a deck of habitat panels for underwater construction crews.',
    recolour: m => sat(m) > 0.12, tint: 0xd8a020,
    decorate(g, { b, size }) {
      const cx = (b.min.x + b.max.x) / 2;
      box(g, 2.4, 0.25, 1.6, M.titanium, cx - 0.5, b.max.y, 0);
      box(g, 0.9, 0.25, 0.25, M.bronze, b.max.x - 0.6, size.y * 0.35, 0);
      for (const sz of [-1, 1]) box(g, 1.6, 0.1, 0.02, M.cyanGlow, cx, size.y * 0.4, sz * (size.z / 2 + 0.01));
    } },
];

// Egypt bus/taxi disabled; still add nothing extra.

async function build(v) {
  const scene = await loadBase(v.folder, v.base);
  const root = new THREE.Group();
  root.name = v.id;
  root.add(scene);
  if (v.recolour) recolour(scene, v.recolour, v.tint);
  const bb = boundsOf(scene);
  const props = new THREE.Group();
  props.name = 'service-props';
  v.decorate(props, bb);
  root.add(props);
  const out = path.join(ROOT, v.folder, 'models', `${v.id}.glb`);
  await exportGLB(root, out);
  return out;
}

const built = [];
for (const v of VEHICLES) {
  const out = await build(v);
  built.push({ ...v, decorate: undefined, recolour: undefined, file: `models/${v.id}.glb`, out });
  console.log('built', path.relative(process.cwd(), out));
}
const idx = process.argv.indexOf('--manifest');
if (idx >= 0) await writeFile(process.argv[idx + 1], JSON.stringify(built, null, 2));
