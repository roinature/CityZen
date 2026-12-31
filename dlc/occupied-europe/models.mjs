#!/usr/bin/env node
/** Models the buildings of a 1930s Polish town: node dlc/occupied-europe/models.mjs (from the repository root). Metres, street side +z. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, mat, addBox, addCyl, addCone, addSphere, addGableRoof, exportGLB } from '../../scripts/lib/dlcModelKit.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'models');
const rough = (color, roughness = 0.9) => mat(color, { roughness });
const M = {
  ochre: rough(0xd3b071), rose: rough(0xc0897a), sage: rough(0x9fae8d), cream: rough(0xe3d8bf), grey: rough(0xa9a59b), white: rough(0xeae5d8),
  trim: rough(0xefe8d6), stone: rough(0x8d877b), brick: rough(0x96503c), brickDark: rough(0x71392c), tile: rough(0x9b4a35, 0.85), slate: rough(0x4c5358, 0.8),
  copper: rough(0x6f9a84, 0.7), log: rough(0x6d4b30), logDark: rough(0x4c3422), plank: rough(0x8a6a48), shingle: rough(0x5a5048), blue: rough(0x4e7391), green: rough(0x48664b),
  pane: mat(0x2c3b46, { roughness: 0.2, metalness: 0.3 }), iron: mat(0x2a2c2e, { roughness: 0.55, metalness: 0.6 }), gold: mat(0xc9a13f, { roughness: 0.4, metalness: 0.6 }),
  cobble: rough(0x7f7a70, 0.95), earth: rough(0x77654c, 0.95), grass: rough(0x5e7a44, 0.95), leaf: rough(0x4d6d38, 0.95), awning: rough(0x9d3a31), linen: rough(0xe6ddc7),
};

/** A window or door set in a wall that faces `yaw` (0 is the street side), its foot at `y`. */
function opening(g, x, y, z, w, h, yaw = 0, { frame = M.trim, shutters, door, arch } = {}) {
  const o = new THREE.Group();
  addBox(o, w + 0.34, h + 0.3, 0.12, frame, 0, -0.1, 0.02);
  addBox(o, w, h, 0.1, door ?? M.pane, 0, 0, 0.08);
  if (!door) { addBox(o, 0.07, h, 0.05, frame, 0, 0, 0.13); addBox(o, w, 0.07, 0.05, frame, 0, h * 0.62, 0.13); addBox(o, w + 0.5, 0.12, 0.28, frame, 0, -0.18, 0.12); }
  if (arch) { const top = addCyl(o, w / 2, w / 2, 0.1, door ?? M.pane, 0, h - 0.05, 0.08, 18); top.rotation.x = Math.PI / 2; }
  if (shutters) for (const s of [-1, 1]) addBox(o, w * 0.45, h, 0.07, shutters, s * (w * 0.75 + 0.1), 0, 0.06);
  o.position.set(x, y, z); o.rotation.y = yaw; g.add(o);
}
const spread = (n, width) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * width / n);
function chimney(g, x, y, z, h = 1.8) { addBox(g, 0.7, h, 0.55, M.brickDark, x, y, z); addBox(g, 0.86, 0.16, 0.7, M.stone, x, y + h, z); }
function tree(g, x, z, h = 4) { addCyl(g, 0.12, 0.18, h * 0.5, M.logDark, x, 0.2, z, 7); addSphere(g, h * 0.27, M.leaf, x, h * 0.62, z, 9); addSphere(g, h * 0.2, M.leaf, x + 0.4, h * 0.8, z + 0.2, 8); }
function fence(g, x0, z0, x1, z1, material = M.plank) {
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.42)), yaw = -Math.atan2(z1 - z0, x1 - x0);
  for (let i = 0; i <= n; i++) addBox(g, 0.13, 1 + (i % 2) * 0.1, 0.05, material, x0 + (x1 - x0) * i / n, 0.15, z0 + (z1 - z0) * i / n, yaw);
  for (const y of [0.45, 0.9]) addBox(g, Math.hypot(x1 - x0, z1 - z0), 0.08, 0.05, material, (x0 + x1) / 2, y, (z0 + z1) / 2, yaw);
}

/** One townhouse of a street front: shops below, plastered floors above, tiled roof. */
function townhouse(g, x, w, floors, wall, { roof = M.tile, d = 9, z = 4.2, shop = 'awning', gate = false, balcony = false } = {}) {
  const base = 3.6, floor = 3.1, top = base + floors * floor, front = z + d / 2;
  addBox(g, w, base, d, wall, x, 0.2, z); addBox(g, w + 0.06, 0.7, d + 0.1, M.stone, x, 0.2, z);
  addBox(g, w, floors * floor, d, wall, x, base + 0.2, z);
  addBox(g, w, 0.28, d + 0.4, M.trim, x, base, z); addBox(g, w, 0.4, d + 0.8, M.trim, x, top, z); addBox(g, w, 0.2, d + 0.5, M.trim, x, top - 0.5, z);
  const n = Math.max(2, Math.round(w / 2));
  for (let f = 0; f < floors; f++) for (const dx of spread(n, w)) {
    const y = base + 0.95 + f * floor;
    opening(g, x + dx, y, front, 0.95, 1.65); opening(g, x + dx, y, z - d / 2, 0.95, 1.5, Math.PI);
    if (f === 0) addBox(g, 1.5, 0.16, 0.3, M.trim, x + dx, y + 1.85, front + 0.1);
  }
  const doors = spread(n, w), way = Math.floor(n / 2);
  doors.forEach((dx, i) => {
    if (i === way) return opening(g, x + dx, 0.3, front, gate ? 1.7 : 1.15, 2.35, 0, { door: M.logDark, arch: gate });
    opening(g, x + dx, 0.9, front, 1.45, 1.75, 0, { frame: shop === 'none' ? M.trim : M.green });
    if (shop === 'awning') { const a = addBox(g, 1.9, 0.08, 1.1, i % 2 ? M.linen : M.awning, x + dx, 2.95, front + 0.55); a.rotation.x = 0.35; }
  });
  if (balcony) { addBox(g, 2.6, 0.18, 1, M.stone, x, base + floor + 0.35, front + 0.5); for (let i = 0; i < 9; i++) addBox(g, 0.05, 0.9, 0.05, M.iron, x - 1.2 + i * 0.3, base + floor + 0.5, front + 0.95); addBox(g, 2.6, 0.07, 0.07, M.iron, x, base + floor + 1.4, front + 0.95); }
  addGableRoof(g, w, 2.7, d + 0.7, roof, x, top + 0.4, z);
  for (const s of w > 5.5 ? [-1, 1] : [0]) { const dx = s * w * 0.22; addBox(g, 1.15, 1.25, 1.6, wall, x + dx, top + 0.75, front - 1.1); addGableRoof(g, 1.9, 0.65, 1.4, roof, x + dx, top + 2, front - 1.1, Math.PI / 2); opening(g, x + dx, top + 1, front - 0.3, 0.6, 0.75); }
  chimney(g, x + w * 0.32, top + 1.9, z - 1.4);
}
function lot(name, ground = M.cobble, size = 19.4) { const g = new THREE.Group(); g.name = name; addBox(g, size, 0.2, size, ground); return g; }

/** A two-storey public building with a gabled centre. */
function civic(name, wall, roof, door, extra) {
  const g = lot(name, M.cobble, 18);
  addBox(g, 14.6, 0.8, 8.6, M.stone, 0, 0.2, -1); addBox(g, 14.2, 7, 8.2, wall, 0, 1, -1); addBox(g, 14.5, 0.22, 8.5, M.trim, 0, 4.4, -1); addBox(g, 14.9, 0.45, 8.9, M.trim, 0, 8, -1); addGableRoof(g, 14.6, 3, 9, roof, 0, 8.45, -1);
  addBox(g, 4.4, 8, 1.2, wall, 0, 1, 3.4); addGableRoof(g, 3.4, 2, 5, roof, 0, 9, 2.4, Math.PI / 2);
  for (const x of [-6, -4.2, 4.2, 6]) for (const y of [1.9, 5.3]) opening(g, x, y, 3.1, 1.05, 1.9);
  for (const x of [-5.4, -2.7, 0, 2.7, 5.4]) for (const y of [1.9, 5.3]) opening(g, x, y, -5.1, 1.05, 1.9, Math.PI);
  for (const s of [-1, 1]) for (const z of [-3.2, 1]) for (const y of [1.9, 5.3]) opening(g, s * 7.1, y, z, 1.05, 1.9, s * Math.PI / 2);
  opening(g, 0, 1, 4, 1.5, 2.5, 0, { door, arch: true }); opening(g, 0, 5.5, 4, 1.4, 2); for (let i = 0; i < 3; i++) addBox(g, 3 - i * 0.2, 0.27, 1.4 - i * 0.4, M.stone, 0, 0.2 + i * 0.27, 4.7 - i * 0.2);
  chimney(g, -4, 10, -1.6); chimney(g, 4, 10, -1.6); extra(g); return g;
}

const models = {
  school: () => civic('school', M.brick, M.tile, M.green, g => { fence(g, -8.8, 8.8, -1.4, 8.8); fence(g, 1.4, 8.8, 8.8, 8.8); addCyl(g, 0.2, 0.3, 0.3, M.gold, 0, 9.5, 4.05, 10); tree(g, -6.6, 6.6, 4.6); tree(g, 6.6, 6.6, 4.6); }),
  clinic: () => civic('clinic', M.white, M.slate, M.blue, g => { addBox(g, 0.35, 1.2, 0.1, M.awning, 0, 9, 4.2); addBox(g, 1.2, 0.35, 0.1, M.awning, 0, 9.42, 4.2); for (const x of [-5, 5]) addBox(g, 2.4, 0.5, 0.6, M.leaf, x, 0.2, 5); tree(g, 7, 7, 5); }),
  'police-post': () => civic('police-post', M.grey, M.tile, M.blue, g => { for (const x of [-1.6, 1.6]) { addCyl(g, 0.05, 0.07, 2.6, M.iron, x, 0.2, 5.8, 8); addSphere(g, 0.22, M.linen, x, 2.95, 5.8, 10); } addBox(g, 2.6, 0.55, 0.1, M.blue, 0, 4.75, 4.1); }),
  'kamienica-row'() {
    const g = lot('kamienica-row');
    townhouse(g, -6.4, 6.4, 3, M.ochre); townhouse(g, -0.1, 6.2, 2, M.rose, { gate: true, shop: 'none' }); townhouse(g, 6.3, 6.6, 3, M.sage, { balcony: true, roof: M.slate });
    // Courtyard: a rear wing, sheds, washing and a tree.
    addBox(g, 5, 6.2, 8, M.cream, -7, 0.2, -5.2); addGableRoof(g, 8.4, 1.8, 5.6, M.tile, -7, 6.4, -5.2, Math.PI / 2);
    for (const y of [1.2, 4.2]) for (const z of [-7.4, -5.2, -3]) opening(g, -4.5, y, z, 0.9, 1.4, Math.PI / 2);
    addBox(g, 6, 2.4, 2.6, M.brick, 5.8, 0.2, -8); const lean = addBox(g, 6.3, 0.14, 3, M.shingle, 5.8, 2.7, -8); lean.rotation.x = -0.12;
    for (const x of [4, 6, 8]) opening(g, x, 0.3, -6.7, 1, 1.9, 0, { door: M.plank, frame: M.logDark });
    tree(g, 1.4, -4.6, 5); addBox(g, 4.6, 0.03, 0.03, M.iron, 4.6, 2.2, -3); for (let i = 0; i < 4; i++) addBox(g, 0.7, 0.9, 0.03, i % 2 ? M.linen : M.blue, 3 + i, 1.3, -3);
    return g;
  },
  'kamienica-grand'() {
    const g = lot('kamienica-grand');
    townhouse(g, -4.7, 9.4, 4, M.cream, { roof: M.slate, balcony: true, d: 11, z: 3.4 }); townhouse(g, 4.8, 9.4, 4, M.grey, { roof: M.tile, gate: true, d: 11, z: 3.4 });
    for (const s of [-1, 1]) { addBox(g, 4.4, 9.3, 7, s < 0 ? M.cream : M.grey, s * 7.2, 0.2, -5.6); addGableRoof(g, 7.3, 1.6, 4.9, M.tile, s * 7.2, 9.5, -5.6, Math.PI / 2); for (const y of [1.2, 4.3, 7.2]) for (const z of [-7.8, -5.6, -3.6]) opening(g, s * 5, y, z, 0.9, 1.4, -s * Math.PI / 2); }
    tree(g, 0, -5.4, 6); addCyl(g, 0.7, 0.8, 0.8, M.stone, 0, 0.2, -8, 12);
    return g;
  },
  'wooden-house'() {
    const g = lot('wooden-house', M.grass, 19);
    addBox(g, 10.6, 0.6, 7.4, M.stone, -2, 0.2, 1); addBox(g, 10.2, 3.1, 7, M.log, -2, 0.8, 1);
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) addBox(g, 10.5, 0.06, 0.08, M.logDark, -2, 0.98 + i * 0.34, 1 + s * 3.52);
    for (const x of [-7.1, 3.1]) for (const z of [-2.5, 4.5]) addBox(g, 0.4, 3.1, 0.4, M.logDark, x, 0.8, z);
    addGableRoof(g, 11.8, 3.9, 8.8, M.shingle, -2, 3.9, 1);
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) addBox(g, 0.06, 3.1 - Math.abs(i - 3) * 0.95, 0.12, M.plank, -2 + s * 5.93, 4, 1 + (i - 3) * 1.05);
    for (const x of [-5.6, -3.4]) opening(g, x, 1.7, 4.5, 1, 1.4, 0, { frame: M.white, shutters: M.blue }); opening(g, 1.8, 1.7, 4.5, 1, 1.4, 0, { frame: M.white, shutters: M.blue });
    for (const z of [-0.6, 2.4]) { opening(g, 3.1, 1.7, z, 0.9, 1.4, Math.PI / 2, { frame: M.white }); opening(g, -7.1, 1.7, z, 0.9, 1.4, -Math.PI / 2, { frame: M.white }); }
    // Porch
    addBox(g, 3, 0.5, 2, M.plank, -0.8, 0.2, 5.4); for (const x of [-2.1, 0.5]) addBox(g, 0.16, 2.6, 0.16, M.white, x, 0.7, 6.2); addGableRoof(g, 2.5, 1.1, 3.4, M.shingle, -0.8, 3.3, 5.4, Math.PI / 2); opening(g, -0.8, 0.8, 4.5, 1.1, 2.1, 0, { door: M.green, frame: M.white });
    chimney(g, -2.6, 6.6, 1);
    // Garden: beds, well, woodpile, picket fence
    for (let i = 0; i < 4; i++) { addBox(g, 4.4, 0.18, 0.7, M.earth, 6.4, 0.2, -7.4 + i * 1.3); for (let k = 0; k < 7; k++) addSphere(g, 0.2, M.leaf, 4.6 + k * 0.6, 0.5, -7.4 + i * 1.3, 6); }
    addCyl(g, 0.8, 0.85, 0.9, M.stone, 6.4, 0.2, 2, 12); for (const s of [-1, 1]) addBox(g, 0.12, 2, 0.12, M.logDark, 6.4 + s * 0.8, 0.2, 2); addGableRoof(g, 2.2, 0.6, 1.5, M.shingle, 6.4, 2.2, 2);
    for (let r = 0; r < 3; r++) for (let i = 0; i < 8 - r; i++) { const l = addCyl(g, 0.16, 0.16, 1, M.plank, -7.2 + i * 0.34 + r * 0.17, 0.2, -5, 7); l.rotation.x = Math.PI / 2; l.position.y = 0.38 + r * 0.29; }
    fence(g, -9.2, 9.2, -2, 9.2); fence(g, 0.4, 9.2, 9.2, 9.2); fence(g, 9.2, 9.2, 9.2, -9.2); fence(g, -9.2, 9.2, -9.2, -9.2); addBox(g, 1.6, 0.05, 3, M.earth, -0.8, 0.2, 7.8);
    tree(g, 6.6, 6.4, 5); tree(g, -6.6, -7.4, 5.4);
    return g;
  },
  'market-houses'() {
    // Small gable-fronted houses of a market town, a workshop door in each.
    const g = lot('market-houses', M.earth, 19);
    [[-6.2, M.log, M.blue], [0, M.white, M.green], [6.2, M.plank, M.awning]].forEach(([x, wall, paint], i) => {
      addBox(g, 5.4, 0.4, 9.4, M.stone, x, 0.2, 2.6); addBox(g, 5.2, 3 + (i % 2) * 0.5, 9.2, wall, x, 0.6, 2.6); const top = 3.6 + (i % 2) * 0.5;
      addGableRoof(g, 10.4, 3.2, 6.1, i === 1 ? M.tile : M.shingle, x, top, 2.6, Math.PI / 2);
      opening(g, x - 1.3, 1.5, 7.2, 1, 1.35, 0, { frame: M.white, shutters: paint }); opening(g, x + 1.1, 0.6, 7.2, 1.1, 2.2, 0, { door: paint, frame: M.white });
      addBox(g, 0.75, 0.9, 0.1, M.pane, x, top + 0.8, 7.58); addBox(g, 1, 1.15, 0.06, M.white, x, top + 0.68, 7.56); addBox(g, 0.07, 0.07, 1, M.iron, x + 2.2, 3.1, 7.7); addBox(g, 0.06, 0.6, 0.8, paint, x + 2.2, 2.45, 7.8);
      for (const z of [0, 3, 5.4]) if (i !== 1) opening(g, x + (i ? 2.6 : -2.6), 1.5, z, 0.85, 1.25, (i ? 1 : -1) * Math.PI / 2, { frame: M.white });
      chimney(g, x + 0.8, top + 1.9, 1); addBox(g, 3.2, 2.2, 2.6, M.plank, x, 0.2, -6.4); const r = addBox(g, 3.5, 0.12, 3, M.shingle, x, 2.5, -6.4); r.rotation.x = 0.14;
    });
    fence(g, -9.2, -8.8, 9.2, -8.8); tree(g, 3.2, -4.4, 4.6); addBox(g, 1.8, 0.1, 0.4, M.plank, -3.1, 0.65, 8.2); for (const s of [-1, 1]) addBox(g, 0.12, 0.45, 0.4, M.logDark, -3.1 + s * 0.7, 0.2, 8.2);
    return g;
  },
  'town-hall'() {
    const g = lot('town-hall', M.cobble, 24);
    addBox(g, 20, 1, 11, M.stone, 0, 0.2, 0); addBox(g, 19.4, 8.6, 10.4, M.cream, 0, 1.2, 0);
    addBox(g, 20, 0.3, 11, M.trim, 0, 5.2, 0); addBox(g, 20.4, 0.6, 11.4, M.trim, 0, 9.6, 0); addGableRoof(g, 20, 3.4, 11.2, M.tile, 0, 10.2, 0);
    for (const x of [-8, -5.6, -3.4 - 0.3, 3.7, 5.6, 8]) for (const [y, h] of [[2, 2.2], [6.2, 2.2]]) { opening(g, x, y, 5.2, 1.1, h, 0, { arch: y < 3 }); opening(g, x, y, -5.2, 1.1, h, Math.PI); }
    for (const s of [-1, 1]) for (const z of [-2.8, 0, 2.8]) for (const y of [2, 6.2]) opening(g, s * 9.7, y, z, 1.1, 2.1, s * Math.PI / 2);
    // Clock tower
    addBox(g, 5.6, 14.4, 5.6, M.cream, 0, 0.8, 4.4); for (const s of [-1, 1]) for (const z of [1.7, 7.1]) addBox(g, 0.7, 14.4, 0.7, M.trim, s * 2.6, 0.8, z);
    addBox(g, 6.6, 0.6, 6.6, M.trim, 0, 15.2, 4.4); addBox(g, 4.4, 4.2, 4.4, M.cream, 0, 15.8, 4.4); addBox(g, 5.2, 0.45, 5.2, M.trim, 0, 20, 4.4);
    const cap = addCyl(g, 1.5, 3, 2, M.copper, 0, 20.4, 4.4, 8); cap.rotation.y = Math.PI / 8; addCyl(g, 1.05, 1.15, 1.6, M.trim, 0, 22.4, 4.4, 8); addSphere(g, 1.4, M.copper, 0, 24.3, 4.4, 14); addCone(g, 0.3, 3, M.copper, 0, 25.4, 4.4, 8); addSphere(g, 0.22, M.gold, 0, 28.3, 4.4, 8);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, f = new THREE.Group(); const disc = addCyl(f, 1.4, 1.4, 0.12, M.white, 0, 0, 0, 24); disc.rotation.x = Math.PI / 2; const ring = addCyl(f, 1.55, 1.55, 0.08, M.gold, 0, 0, -0.04, 24); ring.rotation.x = Math.PI / 2; addBox(f, 0.1, 1, 0.05, M.iron, 0, 0, 0.12); const hand = addBox(f, 0.1, 0.7, 0.05, M.iron, 0.3, -0.35, 0.12); hand.rotation.z = -Math.PI / 2; f.position.set(Math.sin(a) * 2.26, 17.9, 4.4 + Math.cos(a) * 2.26); f.rotation.y = a; g.add(f); }
    opening(g, 0, 1.2, 7.2, 2.2, 3, 0, { door: M.logDark, arch: true }); opening(g, 0, 7, 7.2, 1.6, 2.8, 0, { arch: true }); opening(g, 0, 11.6, 7.2, 1.3, 2, 0, { arch: true });
    for (let i = 0; i < 4; i++) addBox(g, 5 - i * 0.2, 0.25, 2 - i * 0.45, M.stone, 0, 0.2 + i * 0.25, 8.2 - i * 0.22);
    // White over red on the staff.
    addCyl(g, 0.06, 0.08, 7, M.iron, 7.4, 0.2, 8.6, 8); addBox(g, 2, 0.65, 0.04, M.white, 8.4, 6.4, 8.6); addBox(g, 2, 0.65, 0.04, M.awning, 8.4, 5.75, 8.6);
    for (const x of [-9.6, 10.4]) tree(g, x, 9.4, 5);
    return g;
  },
  'parish-church'() {
    const g = lot('parish-church', M.cobble, 24);
    addBox(g, 10, 9.4, 16, M.cream, 0, 0.2, -1.6); addGableRoof(g, 16.4, 4.8, 10.8, M.tile, 0, 9.6, -1.6, Math.PI / 2);
    for (const s of [-1, 1]) { addBox(g, 3, 5, 13, M.cream, s * 6.4, 0.2, -1.6); const a = addBox(g, 3.5, 0.2, 13.4, M.tile, s * 6.3, 5.9, -1.6); a.rotation.z = -s * 0.38;
      for (const z of [-6, -3, 0, 3]) { opening(g, s * 7.9, 1.7, z, 1, 2.2, s * Math.PI / 2, { arch: true }); opening(g, s * 5, 7, z, 0.9, 1.2, s * Math.PI / 2, { arch: true }); addBox(g, 0.5, 5, 0.6, M.trim, s * 8, 0.2, z + 1.5); }
      // Towers with baroque helmets
      const x = s * 4.6; addBox(g, 4, 15, 4, M.cream, x, 0.2, 7.6); for (const y of [5.4, 10.2, 15]) addBox(g, 4.5, 0.4, 4.5, M.trim, x, y, 7.6);
      opening(g, x, 2, 9.6, 0.9, 2, 0, { arch: true }); opening(g, x, 6.6, 9.6, 0.9, 2, 0, { arch: true }); for (const yaw of [0, s * Math.PI / 2]) opening(g, x + (yaw ? s * 2 : 0), 11.4, 7.6 + (yaw ? 0 : 2), 1.1, 2.2, yaw, { arch: true });
      addCyl(g, 1.2, 2.3, 1.6, M.copper, x, 15.4, 7.6, 8); addSphere(g, 1.35, M.copper, x, 17.7, 7.6, 14); addCyl(g, 0.5, 0.6, 1, M.trim, x, 18.7, 7.6, 8); addCone(g, 0.65, 2.2, M.copper, x, 19.7, 7.6, 8); addBox(g, 0.1, 1.3, 0.1, M.gold, x, 21.8, 7.6); addBox(g, 0.7, 0.1, 0.1, M.gold, x, 22.5, 7.6); }
    addBox(g, 5.4, 12, 1.4, M.cream, 0, 0.2, 7.6); addGableRoof(g, 1.4, 2.6, 5.4, M.trim, 0, 12.2, 7.6, Math.PI / 2); opening(g, 0, 0.6, 8.3, 2, 3.2, 0, { door: M.logDark, arch: true });
    const rose = addCyl(g, 1.1, 1.1, 0.2, M.pane, 0, 7.4, 8.34, 20); rose.rotation.x = Math.PI / 2; const rim = addCyl(g, 1.35, 1.35, 0.1, M.trim, 0, 7.45, 8.3, 20); rim.rotation.x = Math.PI / 2;
    addCyl(g, 4, 4, 8.4, M.cream, 0, 0.2, -9.4, 14); addCone(g, 4.4, 3, M.tile, 0, 8.6, -9.4, 14); for (const x of [-9.8, 9.8]) for (const z of [-7, 5]) tree(g, x, z, 5.6);
    return g;
  },
  'wooden-synagogue'() {
    // After the timber synagogues of the old Commonwealth, with their tiered roofs. All were destroyed.
    const g = lot('wooden-synagogue', M.grass, 22);
    addBox(g, 14, 0.6, 14, M.stone, 0, 0.2, -1); addBox(g, 13.4, 6, 13.4, M.log, 0, 0.8, -1);
    for (let i = 0; i < 12; i++) { for (const s of [-1, 1]) { addBox(g, 13.6, 0.07, 0.08, M.logDark, 0, 1.2 + i * 0.47, -1 + s * 6.72); addBox(g, 0.08, 0.07, 13.6, M.logDark, s * 6.72, 1.2 + i * 0.47, -1); } }
    // Three roofs, each curving up into the next
    const skirt = (r0, r1, h, y) => { const m = addCyl(g, r1 * Math.SQRT2, r0 * Math.SQRT2, h, M.shingle, 0, y, -1, 4); m.rotation.y = Math.PI / 4; };
    skirt(8, 5.9, 1.7, 6.7); addBox(g, 11.2, 1.1, 11.2, M.plank, 0, 8.3, -1); skirt(6.7, 4.2, 1.9, 9.3); addBox(g, 7.8, 1, 7.8, M.plank, 0, 11.1, -1);
    addGableRoof(g, 9.4, 3.6, 9.2, M.shingle, 0, 12, -1); for (const s of [-1, 1]) for (let i = 0; i < 5; i++) addBox(g, 0.06, 2.9 - Math.abs(i - 2) * 1.3, 0.14, M.plank, s * 4.73, 12.05, -1 + (i - 2) * 1.5);
    for (const s of [-1, 1]) for (const z of [-5, -1, 3]) { opening(g, s * 6.7, 3.2, z, 1.2, 2, s * Math.PI / 2, { arch: true, frame: M.plank }); }
    for (const x of [-4.4, 4.4]) opening(g, x, 3.2, 5.7, 1.2, 2, 0, { arch: true, frame: M.plank });
    // Corner pavilions and the entrance hall with its gallery
    for (const s of [-1, 1]) { addBox(g, 3.6, 5.2, 3.6, M.plank, s * 7.4, 0.4, 6.6); const r1 = addCyl(g, 0.9, 3.2, 2.2, M.shingle, s * 7.4, 5.5, 6.6, 4); r1.rotation.y = Math.PI / 4; addSphere(g, 0.25, M.gold, s * 7.4, 7.9, 6.6, 8); opening(g, s * 7.4, 3.2, 8.4, 0.9, 1.4, 0, { frame: M.white }); }
    addBox(g, 8.4, 3.4, 3.4, M.log, 0, 0.6, 7.2); addBox(g, 9.6, 0.2, 4.4, M.shingle, 0, 4, 7.3); for (let i = 0; i < 6; i++) addCyl(g, 0.13, 0.15, 1.9, M.plank, -4 + i * 1.6, 4.2, 9, 8); addBox(g, 9, 0.12, 0.12, M.plank, 0, 5, 9); const e = addBox(g, 9.8, 0.2, 4.2, M.shingle, 0, 6.3, 7.5); e.rotation.x = 0.2;
    opening(g, 0, 0.7, 8.9, 1.8, 2.5, 0, { door: M.logDark, frame: M.plank, arch: false }); fence(g, -10.6, 10.6, -1.6, 10.6); fence(g, 1.6, 10.6, 10.6, 10.6); tree(g, 9.2, -8.6, 6); tree(g, -9.2, -8.6, 5.4);
    return g;
  },
  'railway-station'() {
    const g = lot('railway-station', M.cobble, 24);
    addBox(g, 9, 7.2, 8, M.brick, 0, 0.2, 0); addGableRoof(g, 9.6, 3.4, 9.2, M.tile, 0, 7.4, 0, Math.PI / 2);
    for (const s of [-1, 1]) { addBox(g, 6.2, 4.2, 6.6, M.cream, s * 7.6, 0.2, 0); addGableRoof(g, 6.8, 2.2, 7.6, M.tile, s * 7.8, 4.4, 0); for (const x of [-1.6, 1.4]) { opening(g, s * 7.6 + x, 1.3, 3.3, 1.1, 1.9); opening(g, s * 7.6 + x, 1.3, -3.3, 1.1, 1.9, Math.PI); } }
    for (const x of [-2.9, 2.9]) for (const y of [1.3, 4.7]) opening(g, x, y, 4, 1.1, 1.9, 0, { arch: y < 2 }); opening(g, 0, 0.3, 4, 1.9, 2.6, 0, { door: M.green, arch: true }); opening(g, 0, 4.7, 4, 1.4, 1.9);
    const c = addCyl(g, 0.7, 0.7, 0.12, M.white, 0, 8.3, 4.5, 20); c.rotation.x = Math.PI / 2; addBox(g, 0.07, 0.5, 0.05, M.iron, 0, 8.35, 4.62);
    addBox(g, 22.6, 0.7, 4, M.stone, 0, 0.2, -6.6); addBox(g, 22, 0.18, 4.6, M.slate, 0, 4.3, -6.4); for (let i = 0; i < 8; i++) { addCyl(g, 0.1, 0.13, 3.5, M.green, -10 + i * 2.86, 0.8, -7.8, 8); }
    for (const x of [-7, 4]) { addBox(g, 2, 0.12, 0.5, M.plank, x, 1.4, -5.8); addBox(g, 2, 0.5, 0.08, M.plank, x, 1.6, -5.5); }
    chimney(g, 3.2, 9, -1); tree(g, -10, 8.6, 6); tree(g, 10, 8.6, 6);
    return g;
  },
  'market-stalls'() {
    const g = lot('market-stalls', M.cobble, 12);
    addBox(g, 10.4, 3.4, 4.6, M.white, 0, 0.2, -2.8); addGableRoof(g, 11, 2.2, 5.6, M.tile, 0, 3.6, -2.8); for (const x of [-3.8, 0, 3.8]) { opening(g, x - 0.7, 1.1, -0.5, 1.2, 1.6, 0, { frame: M.green }); opening(g, x + 0.8, 0.3, -0.5, 0.9, 2.2, 0, { door: M.green }); }
    addBox(g, 9.6, 0.5, 0.1, M.logDark, 0, 3.05, -0.42); chimney(g, 3, 4.8, -3);
    for (const [x, m] of [[-3.5, M.awning], [0, M.linen], [3.5, M.blue]]) { for (const sx of [-1, 1]) for (const z of [2.4, 4.4]) addBox(g, 0.09, 2.2, 0.09, M.plank, x + sx * 1.1, 0.2, z); addGableRoof(g, 2.7, 0.7, 2.6, m, x, 2.4, 3.4); addBox(g, 2.3, 0.12, 1.5, M.plank, x, 1, 3.4); for (let i = 0; i < 6; i++) addSphere(g, 0.2, i % 2 ? M.leaf : M.awning, x - 0.75 + (i % 3) * 0.7, 1.25, 3.05 + (i > 2 ? 0.6 : 0), 7); }
    return g;
  },
  'textile-mill'() {
    const g = lot('textile-mill', M.cobble, 19.4);
    addBox(g, 17.6, 11.4, 8, M.brick, 0, 0.2, 4); for (const y of [3.9, 7.7]) addBox(g, 17.8, 0.3, 8.2, M.brickDark, 0, y, 4); addBox(g, 18.2, 0.6, 8.6, M.stone, 0, 11.6, 4); addGableRoof(g, 17.6, 1.4, 8, M.slate, 0, 12.1, 4);
    for (const y of [1.2, 5, 8.6]) for (const x of spread(7, 17.2)) { opening(g, x, y, 8, 1.5, 1.9, 0, { arch: true, frame: M.brickDark }); opening(g, x, y, 0, 1.5, 1.9, Math.PI, { arch: true, frame: M.brickDark }); }
    addBox(g, 3.4, 15, 3.4, M.brick, -7.4, 0.2, 1.4); addBox(g, 3.9, 0.5, 3.9, M.stone, -7.4, 15.2, 1.4);
    // Saw-tooth weaving shed
    addBox(g, 12, 4, 8, M.brick, -2.6, 0.2, -5); for (let i = 0; i < 4; i++) { const r = addBox(g, 3.3, 0.16, 8.2, M.slate, -7.1 + i * 3, 4.9, -5); r.rotation.z = 0.5; addBox(g, 0.12, 1.4, 7.8, M.pane, -5.7 + i * 3, 4.2, -5); }
    addBox(g, 3, 2.4, 3, M.brickDark, 6.8, 0.2, -5.4); addCyl(g, 0.8, 1.25, 20, M.brick, 6.8, 2.6, -5.4, 16); addCyl(g, 1, 0.9, 0.7, M.brickDark, 6.8, 22.4, -5.4, 16);
    return g;
  },
};

/** One mesh per material, so a street of these stays cheap to draw. */
function merged(group) {
  group.updateMatrixWorld(true);
  const byMaterial = new Map();
  group.traverse(o => {
    if (!o.isMesh) return;
    let geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (geometry.index) geometry = geometry.toNonIndexed();
    geometry.deleteAttribute('uv'); geometry.clearGroups();
    if (!byMaterial.has(o.material)) byMaterial.set(o.material, []);
    byMaterial.get(o.material).push(geometry);
  });
  const out = new THREE.Group(); out.name = group.name;
  for (const [material, list] of byMaterial) { const mesh = new THREE.Mesh(mergeGeometries(list), material); mesh.name = `${group.name}-${Object.keys(M).find(k => M[k] === material)}`; out.add(mesh); }
  return out;
}
for (const [name, build] of Object.entries(models)) await exportGLB(merged(build()), path.join(OUT, `${name}.glb`));
console.log(`Built ${Object.keys(models).length} models`);
