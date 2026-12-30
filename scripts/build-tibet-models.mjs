#!/usr/bin/env node
/**
 * Generates every 3D model of the Tibetan Plateau DLC (dlc/tibetan-plateau/models).
 *
 * Buildings are authored at CELL units per lot cell with their front to +Z. Vehicles and boats are in metres with their
 * nose to +X. Wheels never became widespread in Tibet, so road traffic is pack yaks, ponies, porters and sedan chairs:
 * the leading animal or bearer hangs from `joint-horse`, whose legs carry the `walk0`…`walk7` shape keys that the game
 * plays as the vehicle travels (see client/src/world/DLCVehicleJoints.ts).
 *
 * Usage: npm run dlc:tibet-models
 */
import path from 'node:path';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, mat, addBox, addCyl, addCone, addSphere, exportGLB } from './lib/dlcModelKit.mjs';

const OUT = path.resolve('dlc/tibetan-plateau/models');
const CELL = 5.6;
const WALK_FRAMES = 8;

const M = {
  white: mat(0xf2ece0, { roughness: 0.94 }),
  whiteShade: mat(0xd9cfbc, { roughness: 0.95 }),
  ochre: mat(0xd9a441, { roughness: 0.92 }),
  red: mat(0x8c2f25, { roughness: 0.92 }),
  maroon: mat(0x5f1f1d, { roughness: 0.97 }),
  black: mat(0x211c1b, { roughness: 0.92 }),
  pane: mat(0x4a2c1c, { roughness: 0.85 }),
  timber: mat(0x8a5430, { roughness: 0.88 }),
  timberDark: mat(0x4c2e1d, { roughness: 0.9 }),
  gold: mat(0xe3ab35, { roughness: 0.38, metalness: 0.35 }),
  goldDark: mat(0xb47b22, { roughness: 0.45, metalness: 0.35 }),
  clay: mat(0xb49a74, { roughness: 0.97 }),
  earth: mat(0xa98a63, { roughness: 0.98 }),
  paving: mat(0xa79f92, { roughness: 0.95 }),
  stone: mat(0x8b8379, { roughness: 0.96 }),
  stoneDark: mat(0x67605a, { roughness: 0.97 }),
  rock: mat(0x8f7a63, { roughness: 0.98 }),
  grass: mat(0x7f9453, { roughness: 0.97 }),
  willow: mat(0x7d9c48, { roughness: 0.95 }),
  poplar: mat(0x5f8440, { roughness: 0.95 }),
  water: mat(0x3f8fa8, { roughness: 0.2, metalness: 0.1 }),
  barley: mat(0xd8b257, { roughness: 0.95 }),
  tent: mat(0x2b2523, { roughness: 0.98 }),
  canvas: mat(0xf3eddf, { roughness: 0.94 }),
  blue: mat(0x2f66b0, { roughness: 0.85 }),
  flagWhite: mat(0xf7f5ee, { roughness: 0.85 }),
  flagRed: mat(0xc7372f, { roughness: 0.85 }),
  green: mat(0x3a8a4e, { roughness: 0.85 }),
  yellow: mat(0xedc23c, { roughness: 0.85 }),
  glow: mat(0xffd98a, { roughness: 0.6, emissive: 0xffa838, emissiveIntensity: 1.1 }),
  yakHair: mat(0x2c2220, { roughness: 0.99 }),
  yakPale: mat(0x6b5444, { roughness: 0.99 }),
  horn: mat(0xcabd9f, { roughness: 0.6 }),
  hoof: mat(0x1c1817, { roughness: 0.9 }),
  bay: mat(0x7a4a2c, { roughness: 0.88 }),
  dun: mat(0xc2a27a, { roughness: 0.88 }),
  mane: mat(0x2a1d17, { roughness: 0.95 }),
  skin: mat(0xb47b56, { roughness: 0.8 }),
  chuba: mat(0x553a2c, { roughness: 0.94 }),
  chubaBlue: mat(0x2f3f5c, { roughness: 0.94 }),
  monk: mat(0x7d2622, { roughness: 0.94 }),
  wool: mat(0xe6dcc6, { roughness: 0.98 }),
  sack: mat(0xb8976a, { roughness: 0.97 }),
  tea: mat(0x6d4a2d, { roughness: 0.97 }),
  hide: mat(0x8d6a48, { roughness: 0.85 }),
};
/** The five flag colours in their usual order: blue, white, red, green, yellow. */
const FLAGS = [M.blue, M.flagWhite, M.flagRed, M.green, M.yellow];

// ── Shapes ──────────────────────────────────────────────────────────────────

const named = name => { const g = new THREE.Group(); g.name = name; return g; };

function put(g, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

/** A block whose walls lean in by `lean` on every side, as Tibetan walls do. */
function frustum(g, w, h, d, lean, material, x = 0, y = 0, z = 0) {
  const geo = new THREE.BoxGeometry(w, h, d), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
    p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * lean);
    p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * lean);
  }
  geo.computeVertexNormals();
  return put(g, geo, material, x, y + h / 2, z);
}

/** An upright polygon in x/y, `depth` thick, with its front at z. */
function slab(g, points, depth, material, x = 0, y = 0, z = 0) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  return put(g, new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), material, x, y, z - depth);
}

/** A box against a wall, without the faces that can never be seen: its back and, for a bar, its two ends. */
function plate(g, w, h, d, material, x, y, z, bar = false) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const faces = bar ? (h > w ? [0, 1, 4] : [2, 3, 4]) : [0, 1, 2, 3, 4];
  geo.setIndex(faces.flatMap(f => Array.from(geo.index.array.slice(f * 6, f * 6 + 6))));
  return put(g, geo, material, x, y + h / 2, z);
}

/** A window or door: black surround widening to the sill, timber panes and a striped cloth valance. */
function opening(w, h, door = false) {
  const g = new THREE.Group();
  slab(g, [[-w * 0.72, 0], [w * 0.72, 0], [w * 0.58, h], [-w * 0.58, h]], 0.12, M.black, 0, 0, 0.07);
  plate(g, w * 0.78, h * (door ? 0.84 : 0.7), 0.06, door ? M.red : M.pane, 0, door ? 0 : h * 0.12, 0.09);
  if (door) {
    plate(g, 0.05, h * 0.84, 0.08, M.black, 0, 0, 0.1);
    for (const s of [-1, 1]) plate(g, 0.12, 0.12, 0.05, M.gold, s * w * 0.12, h * 0.4, 0.14);
  } else {
    for (const s of [-1, 0, 1]) plate(g, 0.05, h * 0.7, 0.08, M.ochre, s * w * 0.25, h * 0.12, 0.09, true);
    plate(g, w * 0.78, 0.05, 0.08, M.ochre, 0, h * 0.5, 0.09, true);
  }
  plate(g, w * 1.36, 0.12, 0.34, M.timber, 0, h, 0.12);
  plate(g, w * 1.28, h * 0.13, 0.05, M.canvas, 0, h * 0.88, 0.27);
  plate(g, w * 1.28, 0.05, 0.06, M.flagRed, 0, h * 0.88, 0.275, true);
  return g;
}

/** Hangs `child` on one leaning wall of a block. `side`: 0 front, 1 right, 2 back, 3 left. */
function onWall(g, b, side, along, up, child) {
  const wide = side % 2 === 0, half = (wide ? b.d : b.w) / 2;
  const pivot = new THREE.Group();
  child.position.set(along, up, half - b.lean * up / b.h);
  child.rotation.x = -Math.atan(b.lean / b.h);
  pivot.add(child);
  pivot.rotation.y = side * Math.PI / 2;
  pivot.position.set(b.x, b.y, b.z);
  g.add(pivot);
}

/**
 * A Tibetan block: leaning walls, rows of windows, a dark brushwood frieze with a pale course above and below, and a flat
 * clay roof behind the parapet. Returns the block, with `top` the height of its roof.
 */
function block(g, { w, h, d, x = 0, y = 0, z = 0, wall = M.white, lean = h * 0.06, rows = 1, first = 0.9, win = [0.9, 1.25],
  gap = 2.1, frieze = M.maroon, band = 0.75, sides = [0, 1, 2, 3], skip = () => false, discs = false }) {
  const b = { w, h, d, x, y, z, lean };
  frustum(g, w, h, d, lean, wall, x, y, z);
  const tw = w - 2 * lean, td = d - 2 * lean;
  if (frieze) {
    addBox(g, tw + 0.16, band, td + 0.16, frieze, x, y + h - band, z);
    addBox(g, tw + 0.3, 0.13, td + 0.3, M.timber, x, y + h - band - 0.13, z);
  }
  // The rim rises above the clay roof.
  for (const s of [-1, 1]) {
    addBox(g, tw + 0.34, 0.32, 0.4, wall === M.white ? M.whiteShade : M.canvas, x, y + h, z + s * (td / 2 - 0.05));
    addBox(g, 0.4, 0.32, td + 0.34, wall === M.white ? M.whiteShade : M.canvas, x + s * (tw / 2 - 0.05), y + h, z);
  }
  addBox(g, tw - 0.3, 0.1, td - 0.3, M.clay, x, y + h, z);
  const rise = rows ? (h - band - 0.35 - first) / rows : 0;
  for (const side of sides) {
    const span = (side % 2 === 0 ? w : d) - 2 * lean - 0.7, n = Math.max(1, Math.floor(span / gap));
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
      const along = (i - (n - 1) / 2) * (span / n);
      if (!skip(side, r, along)) onWall(g, b, side, along, first + r * rise, opening(win[0], Math.min(win[1], rise * 0.8)));
    }
    if (discs && frieze) for (let i = 0; i < n; i++) {
      const disc = new THREE.Group();
      put(disc, new THREE.CylinderGeometry(band * 0.26, band * 0.26, 0.08, 10).rotateX(Math.PI / 2), M.gold, 0, 0, 0.14);
      onWall(g, { ...b, lean }, side, (i - (n - 1) / 2) * (span / n), h - band / 2, disc);
    }
  }
  return { ...b, top: y + h };
}

const door = (g, b, w = 1.2, h = 2, along = 0) => onWall(g, b, 0, along, 0, opening(w, h, true));

/** A gilded hip roof with a sagging slope and lifted corners. */
function giltRoof(g, w, h, d, x, y, z, material = M.gold) {
  const RINGS = 5, SIDE = 6, pos = [], idx = [];
  const ridge = Math.max(0.3, (w - d) / 2 + d * 0.12);
  for (let r = 0; r <= RINGS; r++) {
    const t = r / RINGS, hw = w / 2 + (ridge - w / 2) * t, hd = d / 2 * (1 - t) + 0.05 * t, base = h * Math.pow(t, 1.55);
    for (let s = 0; s < 4; s++) for (let i = 0; i < SIDE; i++) {
      const u = i / SIDE * 2 - 1, lift = h * 0.22 * Math.pow(Math.abs(u), 4) * (1 - t) ** 2;
      const [px, pz] = [[u * hw, hd], [hw, -u * hd], [-u * hw, -hd], [-hw, u * hd]][s];
      pos.push(px, base + lift, pz);
    }
  }
  const N = SIDE * 4;
  for (let r = 0; r < RINGS; r++) for (let i = 0; i < N; i++) {
    const a = r * N + i, b = r * N + (i + 1) % N, c = a + N, e = b + N;
    idx.push(a, b, e, a, e, c);
  }
  for (let i = 1; i < N - 1; i++) idx.push(0, i + 1, i);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  flat.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position.count * 2), 2));
  put(g, flat, material, x, y, z);
  addBox(g, ridge * 2 + 0.2, 0.16, 0.18, M.goldDark, x, y + h - 0.05, z);
  for (const s of [-1, 0, 1]) finial(g, x + s * ridge, y + h + 0.08, z, s ? 0.55 : 0.85);
}

function finial(g, x, y, z, s = 1) {
  addCyl(g, 0.1 * s, 0.2 * s, 0.25 * s, M.gold, x, y, z, 8);
  addSphere(g, 0.2 * s, M.gold, x, y + 0.42 * s, z, 8);
  addCone(g, 0.12 * s, 0.6 * s, M.gold, x, y + 0.55 * s, z, 8);
}

/** Gyaltsen: the gilt victory banner standing on temple roofs. */
function banner(g, x, y, z, s = 1) {
  addCyl(g, 0.3 * s, 0.3 * s, 1.1 * s, M.gold, x, y, z, 10);
  for (const k of [0.2, 0.55, 0.9]) addCyl(g, 0.35 * s, 0.35 * s, 0.09 * s, M.goldDark, x, y + k * s, z, 10);
  addCone(g, 0.34 * s, 0.4 * s, M.gold, x, y + 1.1 * s, z, 10);
}

/** The Wheel of Dharma between two kneeling deer, over a temple's front. */
function wheelAndDeer(g, x, y, z, s = 1) {
  addBox(g, 3 * s, 0.14 * s, 0.6 * s, M.goldDark, x, y, z);
  put(g, new THREE.TorusGeometry(0.55 * s, 0.09 * s, 6, 18), M.gold, x, y + 0.85 * s, z);
  for (let i = 0; i < 4; i++) put(g, new THREE.BoxGeometry(1.1 * s, 0.06 * s, 0.06 * s).rotateZ(i * Math.PI / 4), M.gold, x, y + 0.85 * s, z);
  for (const f of [-1, 1]) {
    put(g, new THREE.SphereGeometry(0.3 * s, 8, 6).scale(1.5, 0.8, 0.75), M.gold, x + f * 1.1 * s, y + 0.36 * s, z);
    addCyl(g, 0.08 * s, 0.13 * s, 0.5 * s, M.gold, x + f * 0.82 * s, y + 0.45 * s, z, 6);
    addBox(g, 0.3 * s, 0.17 * s, 0.17 * s, M.gold, x + f * 0.72 * s, y + 0.9 * s, z);
  }
}

/** A sagging string of prayer flags from a to b. */
function flagLine(g, a, b, sag = 0.8, size = 0.42) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), n = Math.max(4, Math.round(A.distanceTo(B) / (size * 1.35)));
  const at = t => A.clone().lerp(B, t).add(new THREE.Vector3(0, -4 * sag * t * (1 - t), 0));
  const yaw = -Math.atan2(B.z - A.z, B.x - A.x);
  for (let i = 0; i < n; i++) {
    const p = at(i / n), q = at((i + 1) / n), mid = p.clone().add(q).multiplyScalar(0.5), len = p.distanceTo(q);
    const cord = put(g, new THREE.BoxGeometry(len, 0.035, 0.035), M.whiteShade, mid.x, mid.y, mid.z);
    cord.rotation.set(0, yaw, Math.asin((q.y - p.y) / len), 'YXZ');
    const flag = put(g, new THREE.BoxGeometry(size, size, 0.03), FLAGS[i % 5], mid.x, mid.y - size / 2, mid.z);
    flag.rotation.set(0.12 * Math.sin(i * 1.7), yaw, 0);
  }
}

/** Darchog: a pole with one tall flag down its length. */
function flagPole(g, x, y, z, h = 6, i = 0) {
  addCyl(g, 0.07, 0.1, h, M.timber, x, y, z, 6);
  addBox(g, 0.55, h * 0.72, 0.04, FLAGS[i % 5], x + 0.32, y + h * 0.22, z);
  addSphere(g, 0.15, M.gold, x, y + h + 0.05, z, 8);
}

/** Roof-corner bundles of branches with little flags. */
function roofFlags(g, b, h = 1.3) {
  const cx = b.w / 2 - b.lean - 0.25, cz = b.d / 2 - b.lean - 0.25;
  [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([sx, sz], i) => {
    const x = b.x + sx * cx, z = b.z + sz * cz;
    frustum(g, 0.55, 0.6, 0.55, 0.06, M.white, x, b.top + 0.1, z);
    addCyl(g, 0.04, 0.05, h, M.timberDark, x, b.top + 0.6, z, 5);
    for (let k = 0; k < 3; k++) addBox(g, 0.42, 0.26, 0.03, FLAGS[(i + k) % 5], x + 0.22, b.top + 0.75 + k * 0.32 * h / 1.3, z);
  });
}

function chorten(g, x, y, z, s = 1, gilt = true) {
  [[3.6, 0.45], [3.1, 0.45], [2.6, 0.9], [2.9, 0.25], [2.3, 0.3], [1.95, 0.3], [1.6, 0.3]].reduce((h, [w, t], i) => {
    addBox(g, w * s, t * s, w * s, i === 3 ? M.ochre : M.white, x, y + h * s, z);
    return h + t;
  }, 0);
  const profile = [[0, 0], [0.62, 0], [0.72, 0.15], [0.95, 1.0], [0.9, 1.25], [0.5, 1.45], [0, 1.5]].map(([r, h]) => new THREE.Vector2(r * s, h * s));
  put(g, new THREE.LatheGeometry(profile, 18), M.white, x, y + 2.95 * s, z);
  addBox(g, 0.5 * s, 0.6 * s, 0.1 * s, M.gold, x, y + 3.35 * s, z + 0.84 * s);
  addBox(g, 0.75 * s, 0.35 * s, 0.75 * s, M.ochre, x, y + 4.42 * s, z);
  const metal = gilt ? M.gold : M.ochre;
  for (let i = 0; i < 9; i++) addCyl(g, (0.32 - i * 0.026) * s, (0.35 - i * 0.026) * s, 0.15 * s, i % 2 ? M.goldDark : metal, x, y + (4.77 + i * 0.17) * s, z, 10);
  addCyl(g, 0.42 * s, 0.34 * s, 0.12 * s, metal, x, y + 6.3 * s, z, 12);
  put(g, new THREE.TorusGeometry(0.2 * s, 0.05 * s, 5, 10, Math.PI).rotateZ(Math.PI), metal, x, y + 6.72 * s, z);
  addSphere(g, 0.15 * s, metal, x, y + 6.78 * s, z, 8);
}

function tree(g, x, y, z, s = 1, poplar = false) {
  addCyl(g, 0.1 * s, 0.17 * s, 1.5 * s, M.timberDark, x, y, z, 6);
  if (poplar) put(g, new THREE.IcosahedronGeometry(0.75 * s, 1).scale(1, 2.9, 1), M.poplar, x, y + 3 * s, z);
  else for (const [a, b, c, r] of [[0, 2.3, 0, 1], [0.6, 1.9, 0.3, 0.72], [-0.6, 1.95, -0.2, 0.75], [0, 1.85, -0.6, 0.65]]) {
    put(g, new THREE.IcosahedronGeometry(r * s, 1).scale(1, 0.85, 1), M.willow, x + a * s, y + b * s, z + c * s);
  }
}

function prayerWheel(g, x, y, z, s = 1) {
  addCyl(g, 0.24 * s, 0.24 * s, 0.7 * s, M.gold, x, y + 0.25 * s, z, 10);
  addCyl(g, 0.26 * s, 0.26 * s, 0.12 * s, M.red, x, y + 0.53 * s, z, 10);
  addCyl(g, 0.05 * s, 0.05 * s, 1.2 * s, M.timberDark, x, y, z, 5);
}

/** A roofed row of prayer wheels along x. */
function wheelRow(g, x, y, z, n, step = 0.75) {
  const w = n * step + 0.4;
  addBox(g, w, 0.55, 0.9, M.white, x, y, z);
  for (let i = 0; i < n; i++) prayerWheel(g, x + (i - (n - 1) / 2) * step, y + 0.55, z);
  for (const s of [-1, 1]) addBox(g, 0.16, 1.4, 0.16, M.red, x + s * (w / 2 - 0.1), y + 0.55, z);
  addBox(g, w + 0.3, 0.16, 1.3, M.timber, x, y + 1.95, z);
  addBox(g, w + 0.2, 0.3, 1.15, M.maroon, x, y + 2.11, z);
  addBox(g, w + 0.4, 0.1, 1.35, M.whiteShade, x, y + 2.41, z);
}

function maniStones(g, x, y, z, w, d, h) {
  frustum(g, w, h, d, 0.15, M.stone, x, y, z);
  for (let i = 0; i < Math.round(w * 3); i++) {
    const a = Math.sin(i * 12.99) * 0.5 + 0.5, b = Math.sin(i * 7.23) * 0.5 + 0.5;
    const m = put(g, new THREE.BoxGeometry(0.5, 0.38, 0.12), [M.whiteShade, M.stoneDark, M.ochre, M.red][i % 4], x + (a - 0.5) * (w - 0.7), y + h * (0.25 + b * 0.55), z + (i % 2 ? 1 : -1) * (d / 2 - 0.04));
    m.rotation.x = i % 2 ? -0.1 : 0.1;
  }
  for (let i = 0; i < w; i++) addBox(g, 0.55, 0.16, d * 0.5, i % 2 ? M.whiteShade : M.stoneDark, x - w / 2 + 0.5 + i * (w - 1) / Math.max(1, w - 1), y + h, z, i);
}

/** Painted porch: red pillars with bracketed gold-blue beam. */
function porch(g, x, y, z, w, d, h, columns = 4) {
  for (let i = 0; i < columns; i++) {
    const px = x + (columns === 1 ? 0 : (i / (columns - 1) - 0.5) * (w - 0.5));
    addBox(g, 0.32, h, 0.32, M.red, px, y, z + d / 2 - 0.25);
    addBox(g, 1.0, 0.22, 0.36, M.blue, px, y + h - 0.22, z + d / 2 - 0.25);
    addBox(g, 0.6, 0.18, 0.38, M.gold, px, y + h - 0.4, z + d / 2 - 0.25);
  }
  addBox(g, w, 0.28, d, M.red, x, y + h, z);
  addBox(g, w + 0.1, 0.14, d + 0.1, M.gold, x, y + h + 0.28, z);
  addBox(g, w + 0.05, 0.6, d + 0.05, M.maroon, x, y + h + 0.42, z);
  addBox(g, w + 0.3, 0.16, d + 0.3, M.whiteShade, x, y + h + 1.02, z);
}

const steps = (g, x, y, z, w, n, material = M.paving, run = 0.32, rise = 0.2) => {
  for (let i = 0; i < n; i++) addBox(g, w, rise * (n - i), run, material, x, y, z + i * run);
};

function yardWall(g, w, d, y = 0.3, h = 1.7, gate = 2.6, material = M.white) {
  const t = 0.4;
  const seg = (len, x, z, along) => {
    if (len <= 0) return;
    addBox(g, along ? len : t, h, along ? t : len, material, x, y, z);
    addBox(g, along ? len : t + 0.16, 0.25, along ? t + 0.16 : len, M.maroon, x, y + h, z);
  };
  seg(w, 0, -d / 2 + t / 2, true);
  for (const s of [-1, 1]) {
    seg(d, s * (w / 2 - t / 2), 0, false);
    seg((w - gate) / 2, s * (gate + (w - gate) / 2) / 2, d / 2 - t / 2, true);
    addBox(g, 0.55, h + 0.9, 0.6, material, s * (gate / 2 + 0.1), y, d / 2 - t / 2);
  }
  addBox(g, gate + 1.1, 0.3, 0.85, M.timber, 0, y + h + 0.9, d / 2 - t / 2);
  addBox(g, gate + 0.9, 0.35, 0.75, M.maroon, 0, y + h + 1.2, d / 2 - t / 2);
}

function sacks(g, x, y, z, n = 5, material = M.sack) {
  for (let i = 0; i < n; i++) put(g, new THREE.SphereGeometry(0.34, 8, 6).scale(1.15, 0.8, 0.9), material, x + (i % 3) * 0.62 + (i > 2 ? 0.3 : 0), y + 0.25 + (i > 2 ? 0.42 : 0), z);
}

function stall(g, x, y, z, cloth, goods, rot = 0) {
  const s = new THREE.Group();
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) addBox(s, 0.08, b > 0 ? 1.7 : 2, 0.08, M.timberDark, a * 0.95, 0, b * 0.65);
  put(s, new THREE.BoxGeometry(2.2, 0.07, 1.7).rotateX(0.2), cloth, 0, 1.9, 0);
  addBox(s, 1.9, 0.7, 0.9, M.timber, 0, 0, 0.1);
  goods.forEach((m, i) => addBox(s, 0.36, 0.2, 0.5, m, (i - (goods.length - 1) / 2) * 0.45, 0.7, 0.1));
  s.position.set(x, y, z);
  s.rotation.y = rot;
  g.add(s);
}

const base = (g, cw, cd, material = M.paving, h = 0.3) => addBox(g, cw * CELL, h, cd * CELL, material);

/** Sangkang: the whitewashed juniper burner. */
function smoker(g, x, y, z) {
  frustum(g, 1.2, 1.1, 1.2, 0.15, M.white, x, y, z);
  put(g, new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.white, x, y + 1.1, z);
  addBox(g, 0.4, 0.45, 0.1, M.black, x, y + 0.3, z + 0.58);
  addCyl(g, 0.12, 0.16, 0.5, M.white, x, y + 1.5, z, 8);
}

// ── Homes ───────────────────────────────────────────────────────────────────

const HOMES = {
  'lhasa-stone-house'() {
    const g = named('lhasa-stone-house');
    base(g, 3, 3);
    const a = block(g, { w: 13.6, h: 6.4, d: 9.6, y: 0.3, z: -2.2, rows: 2, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.3 });
    door(g, a, 1.4, 2.2);
    const up = block(g, { w: 7.4, h: 2.7, d: 5, x: -2, y: a.top, z: -3.4, rows: 1, first: 0.5, band: 0.45 });
    roofFlags(g, a); roofFlags(g, up, 1);
    flagLine(g, [-5, up.top + 1.6, -1.4], [6, a.top + 1.7, 2], 0.6);
    for (const x of [-5, 5]) addBox(g, 1.6, 0.4, 0.8, M.timber, x, 0.3, 4);
    sacks(g, -5.8, 0.3, 5.4, 5); addBox(g, 2.4, 0.9, 0.9, M.tea, 5, 0.3, 5.6);
    tree(g, 6.4, 0.3, 6.4, 1.15);
    return g;
  },
  'courtyard-house'() {
    const g = named('courtyard-house');
    base(g, 3, 3, M.earth);
    const back = block(g, { w: 15.2, h: 5.8, d: 5.4, y: 0.3, z: -4.8, rows: 2, sides: [0, 1, 2, 3], skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.2 });
    door(g, back);
    for (const s of [-1, 1]) block(g, { w: 4.2, h: 3.4, d: 8.2, x: s * 5.5, y: 0.3, z: 1.8, rows: 1, band: 0.5, wall: s < 0 ? M.white : M.ochre });
    for (const s of [-1, 1]) addBox(g, 6, 1.9, 0.45, M.white, s * 4.6, 0.3, 6.8);
    addBox(g, 3.2, 0.35, 0.9, M.timber, 0, 2.7, 6.8); addBox(g, 3, 0.4, 0.8, M.maroon, 0, 3.05, 6.8);
    for (const s of [-1, 1]) addBox(g, 0.5, 2.4, 0.6, M.white, s * 1.45, 0.3, 6.8);
    roofFlags(g, back);
    addCyl(g, 0.7, 0.8, 0.7, M.stone, -1.2, 0.3, 2.4, 12); addCyl(g, 0.55, 0.55, 0.05, M.water, -1.2, 1.0, 2.4, 12);
    tree(g, 1.6, 0.3, 1, 0.95);
    flagLine(g, [-5.5, 5.2, 1], [5.5, 5.2, 1], 1);
    return g;
  },
  'barley-farmhouse'() {
    const g = named('barley-farmhouse');
    base(g, 3, 3, M.earth);
    const a = block(g, { w: 10, h: 5, d: 7.6, x: -2.6, y: 0.3, z: -3.6, wall: M.clay, rows: 2, band: 0.5, first: 0.6, win: [0.8, 1], skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.2 });
    door(g, a, 1.2, 1.9);
    // Fuel and fodder dry along the parapet.
    for (let i = 0; i < 9; i++) addBox(g, 0.8, 0.55 + (i % 3) * 0.12, 0.5, i % 2 ? M.tea : M.barley, -6.2 + i * 0.9, a.top + 0.3, -7);
    block(g, { w: 4.4, h: 2.8, d: 5.4, x: 5.2, y: 0.3, z: -4.4, wall: M.clay, band: 0.4, rows: 1, first: 0.6, win: [0.7, 0.9] });
    addBox(g, 15.4, 0.1, 5.6, M.barley, 0, 0.3, 4.9);
    for (let i = 0; i < 9; i++) addBox(g, 15.2, 0.55, 0.28, M.barley, 0, 0.35, 2.6 + i * 0.58);
    for (let i = 0; i < 4; i++) addCone(g, 0.6, 1.3, M.barley, 3.4 + (i % 2) * 1.4, 0.3, -0.4 + Math.floor(i / 2) * 1.3, 8);
    roofFlags(g, a, 1.1);
    return g;
  },
  'noble-mansion'() {
    const g = named('noble-mansion');
    base(g, 4, 4);
    const main = block(g, { w: 16, h: 9.2, d: 7.4, y: 0.3, z: -6.4, rows: 3, band: 1, discs: true, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 2.2 });
    steps(g, 0, 0.3, -2.7, 3.4, 3); door(g, main, 1.8, 2.5);
    // Rabsal: the great bay window over the door.
    addBox(g, 5.6, 2.5, 0.7, M.red, 0, 5.1, -2.95); addBox(g, 6, 0.25, 1, M.gold, 0, 7.6, -2.95); addBox(g, 6, 0.25, 1, M.timber, 0, 4.9, -2.95);
    for (let i = -3; i <= 3; i++) addBox(g, 0.55, 1.7, 0.1, i % 2 ? M.ochre : M.pane, i * 0.74, 5.5, -2.58);
    for (const s of [-1, 1]) {
      const wing = block(g, { w: 5, h: 5.2, d: 12.2, x: s * 8, y: 0.3, z: 3.6, rows: 2, band: 0.65 });
      roofFlags(g, wing);
    }
    const gate = block(g, { w: 11, h: 3.6, d: 2.8, y: 0.3, z: 8.4, rows: 0, band: 0.6 });
    door(g, gate, 2.2, 2.4);
    roofFlags(g, main, 1.6); banner(g, -3, main.top + 0.3, -3.6); banner(g, 3, main.top + 0.3, -3.6);
    tree(g, -3.4, 0.3, 3.4, 1.2); tree(g, 3.4, 0.3, 3.4, 1.2);
    flagLine(g, [-8, 7.2, 2], [8, 7.2, 2], 1.2);
    return g;
  },
};

// ── Civic buildings ─────────────────────────────────────────────────────────

const CIVIC = {
  /** gov_parliament, 4×4 */
  'potala-palace'() {
    const g = named('potala-palace');
    base(g, 4, 4, M.grass, 0.25);
    frustum(g, 22, 3.4, 17.5, 1.4, M.rock, 0, 0.2, -1.6);
    frustum(g, 20.4, 3.2, 13.6, 1.2, M.rock, 0, 3, -2.8);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      const r = put(g, new THREE.DodecahedronGeometry(1.1 + (i % 3) * 0.35), M.rock, Math.cos(a) * 10, 1 + (i % 4) * 0.4, -1.4 + Math.sin(a) * 8);
      r.rotation.set(i, i * 2, 0);
    }
    // Zigzag stairway walls climbing the hill.
    const ramp = (x0, y0, x1, y1, z, depth) => {
      const ordered = x0 < x1 ? [[x0, y0], [x1, y1]] : [[x1, y1], [x0, y0]], [[xa, ya], [xb, yb]] = ordered;
      slab(g, [[xa, 0], [xb, 0], [xb, yb], [xa, ya]], depth, M.rock, 0, 0.2, z);
      // A stepped white parapet, with the stairs showing behind it.
      const n = Math.max(3, Math.round((xb - xa) / 1.05)), wide = (xb - xa) / n;
      for (let i = 0; i < n; i++) {
        const y = 0.2 + ya + (yb - ya) * (i + 0.5) / n;
        addBox(g, wide + 0.02, 1.3, 0.3, M.white, xa + (i + 0.5) * wide, y - 0.75, z);
        addBox(g, wide + 0.06, 0.16, 0.42, M.maroon, xa + (i + 0.5) * wide, y + 0.55, z);
        for (const k of [0.25, 0.75]) addBox(g, wide / 2, 0.24, depth - 0.2, M.paving, xa + (i + k) * wide, 0.2 + ya + (yb - ya) * (i + k) / n - 0.1, z - depth / 2);
      }
    };
    ramp(-9.4, 0.9, 1.2, 4.4, 8.2, 1.5);
    ramp(9.4, 2.6, -1.6, 6.5, 6.6, 1.5);
    ramp(-8.8, 3.6, -1, 7.2, 5.1, 1.2);
    // The White Palace: long terraces of windows.
    const low = block(g, { w: 20.4, h: 6.8, d: 8.6, y: 4.6, z: -1.4, lean: 0.75, rows: 3, first: 1.5, win: [0.62, 1], gap: 1.45, band: 0.7 });
    const east = block(g, { w: 6.6, h: 6, d: 6.8, x: 6, y: low.top, z: -2.2, lean: 0.4, rows: 3, first: 0.7, win: [0.62, 1], gap: 1.45, band: 0.8, discs: true });
    const west = block(g, { w: 6, h: 4.4, d: 6.8, x: -6.2, y: low.top, z: -2.2, lean: 0.32, rows: 2, first: 0.6, win: [0.62, 1], gap: 1.45, band: 0.7 });
    // The Red Palace between them.
    const red = block(g, { w: 7.2, h: 13, d: 8, y: 6, z: -1.2, lean: 0.75, wall: M.red, rows: 6, first: 1.2, win: [0.62, 1.05], gap: 1.35, band: 1.1, discs: true });
    addBox(g, 4.6, 0.3, 0.6, M.gold, 0, 15.6, 2.25);
    for (const [x, w, z] of [[-1.7, 2.6, -2.6], [1.7, 2.6, -2.6], [0, 3.2, 0.2]]) {
      addBox(g, w * 0.7, 1, 1.5, M.red, x, red.top + 0.2, z);
      giltRoof(g, w, 1.1, 2.2, x, red.top + 1.2, z);
    }
    for (const [b, xs] of [[east, [3.9, 8.1]], [west, [-8.2, -4.2]]]) for (const x of xs) banner(g, x, b.top + 0.3, 0.6, 0.9);
    for (const s of [-1, 1]) {
      const t = block(g, { w: 3.4, h: 4.6, d: 3.4, x: s * 9.1, y: 3.4, z: 3.4, lean: 0.3, rows: 2, win: [0.55, 0.9], gap: 1.4, band: 0.6 });
      roofFlags(g, t, 0.9);
    }
    chorten(g, -8.6, 0.25, 9.4, 0.42); chorten(g, 8.6, 0.25, 9.4, 0.42);
    for (const x of [-6, -3.6, 3.6, 6]) tree(g, x, 0.25, 9.8, 0.7);
    return g;
  },
  /** gov_city_hall, 3×3 */
  'dzong-fortress'() {
    const g = named('dzong-fortress');
    base(g, 3, 3, M.earth);
    frustum(g, 16.2, 3, 16, 1.6, M.rock, 0, 0.2, 0);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, r = put(g, new THREE.DodecahedronGeometry(1 + (i % 3) * 0.3), M.rock, Math.cos(a) * 7, 1 + (i % 3) * 0.5, Math.sin(a) * 6.9); r.rotation.set(i, i, 0); }
    const wall = block(g, { w: 13.2, h: 4.2, d: 12.6, y: 3, z: -0.4, lean: 0.5, rows: 1, first: 1.6, win: [0.5, 1.1], gap: 2.4, band: 0.6, skip: (s, r, x) => s === 0 && Math.abs(x) < 1.6 });
    steps(g, 0, 0.3, 6.35, 3, 9, M.paving, 0.24, 0.32); door(g, wall, 1.9, 2.6);
    const keep = block(g, { w: 8.6, h: 8.6, d: 7.6, x: 0, y: wall.top, z: -2.2, lean: 0.7, rows: 3, first: 1, win: [0.8, 1.3], gap: 1.9, band: 1, discs: true });
    for (const [x, z] of [[-5, 4], [5, 4], [-5, -5], [5, -5]]) {
      const t = block(g, { w: 3.2, h: 3.6, d: 3.2, x, y: wall.top - 0.2, z: z - 0.2, lean: 0.25, rows: 1, first: 1, win: [0.6, 1], band: 0.6 });
      roofFlags(g, t, 1);
    }
    addBox(g, 4, 1.5, 3, M.red, 0, keep.top + 0.1, -2.2); giltRoof(g, 5.6, 1.6, 4.4, 0, keep.top + 1.6, -2.2);
    banner(g, -2.9, keep.top + 0.3, 0.7); banner(g, 2.9, keep.top + 0.3, 0.7);
    flagLine(g, [0, keep.top + 2.8, 0], [-5, wall.top + 4.8, 5], 1); flagLine(g, [0, keep.top + 2.8, 0], [5, wall.top + 4.8, 5], 1);
    return g;
  },
  /** tour_museum, 3×2 */
  'jokhang-temple'() {
    const g = named('jokhang-temple');
    base(g, 3, 2);
    const body = block(g, { w: 15.4, h: 5.6, d: 7.6, y: 0.3, z: -1.4, rows: 2, first: 0.8, band: 1.1, discs: true, skip: (s, r, x) => s === 0 && Math.abs(x) < 3 });
    porch(g, 0, 0.3, 2.6, 6.4, 1.8, 3.2, 5); door(g, body, 2, 2.6);
    for (const s of [-1, 1]) { addBox(g, 3.4, 1.2, 2.8, M.red, s * 4.6, body.top + 0.1, -2.4); giltRoof(g, 4.6, 1.4, 3.8, s * 4.6, body.top + 1.3, -2.4); }
    addBox(g, 4, 2, 3.2, M.red, 0, body.top + 0.1, -2.6); giltRoof(g, 5.6, 1.8, 4.6, 0, body.top + 2.1, -2.6);
    wheelAndDeer(g, 0, body.top + 0.32, 1.7);
    for (const x of [-7, -2.6, 2.6, 7]) banner(g, x, body.top + 0.3, 1.6, 0.9);
    flagPole(g, -6.6, 0.3, 4.4, 7, 0); flagPole(g, 6.6, 0.3, 4.4, 7, 2); smoker(g, -4.6, 0.3, 4.4); smoker(g, 4.6, 0.3, 4.4);
    return g;
  },
  /** tour_landmark, 2×2 */
  'great-chorten'() {
    const g = named('great-chorten');
    base(g, 2, 2);
    [[10, 1.4], [8.4, 1.3], [6.9, 1.2], [5.5, 1.1]].reduce((y, [w, h], tier) => {
      addBox(g, w, h, w * 0.72, M.white, 0, y, 0); addBox(g, w * 0.72, h, w, M.white, 0, y, 0); addBox(g, w * 0.88, h, w * 0.88, M.white, 0, y, 0);
      for (const [a, b] of [[w, w * 0.72], [w * 0.72, w], [w * 0.88, w * 0.88]]) { addBox(g, a + 0.2, 0.22, b + 0.2, M.maroon, 0, y + h - 0.3, 0); addBox(g, a + 0.3, 0.1, b + 0.3, M.ochre, 0, y + h - 0.08, 0); addBox(g, a, 0.03, b, M.whiteShade, 0, y + h + 0.02, 0); }
      for (let side = 0; side < 4; side++) for (const k of tier < 3 ? [-1, 0, 1] : [0]) onWall(g, { w, d: w, h, lean: 0, x: 0, y, z: 0 }, side, k * w * 0.22, 0.12, opening(0.55, h * 0.6, k === 0));
      return y + h;
    }, 0.3);
    const y = 5.3;
    addCyl(g, 2.05, 2.05, 2.2, M.white, 0, y, 0, 24); addCyl(g, 2.25, 2.15, 0.3, M.ochre, 0, y + 2.1, 0, 24); addCyl(g, 1.6, 2.1, 0.4, M.white, 0, y + 2.4, 0, 24);
    for (let s = 0; s < 4; s++) { const e = new THREE.Group(); addBox(e, 1, 1.4, 0.1, M.red, 0, 0, 0); addBox(e, 0.6, 1, 0.12, M.gold, 0, 0.1, 0.03); onWall(g, { w: 4.1, d: 4.1, h: 2, lean: 0, x: 0, y, z: 0 }, s, 0, 0.2, e); }
    addBox(g, 1.9, 1.1, 1.9, M.gold, 0, y + 2.8, 0);
    for (let s = 0; s < 4; s++) { // The painted eyes, as on the Kumbum at Gyantse.
      const e = new THREE.Group();
      for (const k of [-1, 1]) { addBox(e, 0.55, 0.2, 0.04, M.flagWhite, k * 0.42, 0, 0); addBox(e, 0.2, 0.2, 0.06, M.blue, k * 0.42, 0, 0); addBox(e, 0.6, 0.07, 0.05, M.black, k * 0.42, 0.28, 0); }
      onWall(g, { w: 1.9, d: 1.9, h: 1, lean: 0, x: 0, y: y + 2.8, z: 0 }, s, 0, 0.45, e);
    }
    for (let i = 0; i < 11; i++) addCyl(g, 0.78 - i * 0.055, 0.84 - i * 0.055, 0.2, i % 2 ? M.goldDark : M.gold, 0, y + 3.9 + i * 0.22, 0, 14);
    addCyl(g, 1, 0.75, 0.2, M.gold, 0, y + 6.35, 0, 16); finial(g, 0, y + 6.55, 0, 1.4);
    for (const [x, z] of [[-5, 5], [5, 5], [5, -5], [-5, -5]]) flagLine(g, [0, y + 6.3, 0], [x, 1.4, z], 0.8);
    return g;
  },
  /** edu_university, 4×4 */
  'monastic-university'() {
    const g = named('monastic-university');
    base(g, 4, 4, M.paving);
    const hall = block(g, { w: 15, h: 7.6, d: 8.4, y: 0.3, z: -6.2, rows: 2, first: 1.4, band: 1.4, wall: M.white, discs: true, skip: (s, r, x) => s === 0 && Math.abs(x) < 3.6 });
    steps(g, 0, 0.3, -0.3, 7, 4); porch(g, 0, 1, -1.2, 8, 2, 3.2, 6); door(g, hall, 2.2, 3);
    addBox(g, 6, 2, 4, M.red, 0, hall.top + 0.1, -7); giltRoof(g, 8, 2.1, 5.6, 0, hall.top + 2.1, -7);
    wheelAndDeer(g, 0, hall.top + 0.32, -2.9, 1.2); for (const x of [-6, 6]) banner(g, x, hall.top + 0.3, -2.9, 1.2);
    for (const s of [-1, 1]) for (const z of [2.2, 7.6]) {
      const c = block(g, { w: 5, h: z < 5 ? 5.4 : 4, d: 4.8, x: s * 8.3, y: 0.3, z, rows: z < 5 ? 2 : 1, band: 0.6, wall: z < 5 ? M.white : M.ochre });
      roofFlags(g, c, 1);
    }
    // Debate courtyard: gravel, trees and the teacher's stone seat.
    addBox(g, 9.6, 0.08, 7.4, M.whiteShade, 0, 0.3, 6.4);
    for (const [x, z] of [[-3.4, 4.2], [3.4, 4.2], [-3.4, 8.6], [3.4, 8.6]]) tree(g, x, 0.3, z, 1.15);
    steps(g, 0, 0.38, 3.6, 2.4, 3, M.stone, 0.4, 0.3);
    return g;
  },
  /** edu_elementary, 2×2 */
  'scripture-school'() {
    const g = named('scripture-school');
    base(g, 2, 2);
    const a = block(g, { w: 9.6, h: 4.4, d: 5.2, y: 0.3, z: -2.2, rows: 1, first: 1.2, win: [1, 1.5], band: 0.8, skip: (s, r, x) => s === 0 && Math.abs(x) < 1.6 });
    porch(g, 0, 0.3, 0.9, 3.6, 1.4, 2.4, 3); door(g, a, 1.4, 2.1); banner(g, 0, a.top + 0.3, -0.4, 0.9);
    addBox(g, 6.6, 0.12, 2.8, M.red, 0, 0.3, 3.4);
    for (const z of [2.8, 3.9]) for (let i = -2; i <= 2; i++) { addBox(g, 0.9, 0.32, 0.4, M.timber, i * 1.25, 0.42, z); addBox(g, 0.6, 0.06, 0.24, M.canvas, i * 1.25, 0.74, z); }
    roofFlags(g, a, 1.1); tree(g, 4.6, 0.3, 4.4, 0.9);
    return g;
  },
  /** edu_library, 1×1 */
  'scripture-printing-house'() {
    const g = named('scripture-printing-house');
    base(g, 1, 1, M.paving, 0.2);
    const a = block(g, { w: 5, h: 4.4, d: 4.2, y: 0.2, z: -0.3, wall: M.red, rows: 2, first: 0.7, win: [0.55, 0.9], gap: 1.3, band: 0.8, discs: true, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 0.7 });
    door(g, a, 0.9, 1.5); addBox(g, 1.8, 0.7, 1.4, M.red, 0, a.top + 0.1, -0.4); giltRoof(g, 2.9, 0.9, 2.3, 0, a.top + 0.8, -0.4);
    for (const s of [-1, 1]) { banner(g, s * 1.8, a.top + 0.3, 1.2, 0.55); for (let i = 0; i < 3; i++) addBox(g, 0.9, 0.12, 0.34, i % 2 ? M.canvas : M.timber, s * 1.75, 0.2 + i * 0.12, 2.2); }
    return g;
  },
  /** health_hospital, 3×3 */
  'medical-college'() {
    const g = named('medical-college');
    base(g, 3, 3, M.earth);
    frustum(g, 15.8, 2.4, 15, 1.5, M.rock, 0, 0.2, -0.6);
    const a = block(g, { w: 12, h: 5.4, d: 9, y: 2.5, z: -1.6, wall: M.ochre, rows: 2, first: 0.9, band: 0.9, discs: true, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.4 });
    steps(g, 0, 0.3, 5.3, 2.8, 10, M.paving, 0.3, 0.26); addBox(g, 2.8, 0.12, 2.6, M.paving, 0, 2.58, 4.1); door(g, a, 1.6, 2.2);
    // The round-cornered shrine tower that crowned Chakpori hill.
    addCyl(g, 2.5, 3, 4.2, M.white, 0, a.top + 0.1, -2.2, 20); addCyl(g, 2.62, 2.62, 0.8, M.maroon, 0, a.top + 3.4, -2.2, 20); addCyl(g, 2.75, 2.75, 0.16, M.whiteShade, 0, a.top + 4.2, -2.2, 20);
    giltRoof(g, 4, 1.3, 4, 0, a.top + 4.4, -2.2);
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) { // Beds of medicinal herbs on the hilltop.
      addBox(g, 3.6, 0.28, 0.6, M.earth, s * 3.9, 2.6, 3.7 + i * 1);
      for (let k = -2; k <= 2; k++) addSphere(g, 0.26, [M.willow, M.poplar, M.flagRed, M.yellow][(i + k + 4) % 4], s * 3.9 + k * 0.7, 3, 3.7 + i * 1, 6);
    }
    roofFlags(g, a, 1.1);
    return g;
  },
  /** health_clinic, 2×2 */
  'amchi-clinic'() {
    const g = named('amchi-clinic');
    base(g, 2, 2);
    const a = block(g, { w: 9, h: 4, d: 5.4, y: 0.3, z: -2, rows: 1, first: 1.1, band: 0.7, wall: M.ochre, skip: (s, r, x) => s === 0 && Math.abs(x) < 1.3 });
    door(g, a, 1.3, 2.1); addBox(g, 9, 0.1, 2.2, M.blue, 0, 3, 2); for (const x of [-4.2, 0, 4.2]) addBox(g, 0.14, 2.7, 0.14, M.timberDark, x, 0.3, 2.9);
    // Herbs drying on trays and hanging in bundles.
    for (let i = 0; i < 4; i++) { const x = -3.4 + i * 2.25; addBox(g, 1.6, 0.5, 0.9, M.timber, x, 0.3, 2.1); addBox(g, 1.4, 0.1, 0.75, [M.willow, M.flagRed, M.yellow, M.poplar][i], x, 0.8, 2.1); addCone(g, 0.22, 0.5, M.willow, x, 2.4, 2.8, 6); }
    addCyl(g, 0.4, 0.3, 0.6, M.stone, 4.2, 0.3, 4.2, 10); sacks(g, -4.4, 0.3, 4.4, 4, M.wool); roofFlags(g, a, 1); return g;
  },
  /** health_cemetery, 2×2 */
  'chorten-field'() {
    const g = named('chorten-field');
    base(g, 2, 2, M.grass, 0.25);
    chorten(g, 0, 0.25, -1.8, 0.95);
    for (const [x, z, s] of [[-3.7, -3.2, 0.5], [3.7, -3.2, 0.5], [-3.8, 0.6, 0.5], [3.8, 0.6, 0.5]]) chorten(g, x, 0.25, z, s, false);
    maniStones(g, 0, 0.25, 3.9, 7.6, 1, 0.9); smoker(g, -4.4, 0.25, 4.2);
    flagLine(g, [0, 6, -1.8], [-5.2, 2, 4.8], 0.6); flagLine(g, [0, 6, -1.8], [5.2, 2, 4.8], 0.6);
    for (const x of [-5.2, 5.2]) addCyl(g, 0.06, 0.08, 1.9, M.timber, x, 0.2, 4.8, 6);
    return g;
  },
  /** art_theater, 3×2 */
  'lhamo-opera-stage'() {
    const g = named('lhamo-opera-stage');
    base(g, 3, 2);
    const a = block(g, { w: 13, h: 5, d: 3.6, y: 0.3, z: -3.5, rows: 2, first: 0.8, band: 0.8, wall: M.ochre, discs: true, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.3 });
    door(g, a, 1.5, 2); giltRoof(g, 4.6, 1.3, 3, 0, a.top + 0.4, -3.5);
    addCyl(g, 3.9, 4.1, 0.35, M.stone, 0, 0.3, 1.6, 28);
    // Lhamo is played in the round under a white canopy with blue appliqué.
    addCyl(g, 0.12, 0.14, 5.2, M.red, 0, 0.3, 1.6, 8);
    const top = new THREE.CylinderGeometry(0.25, 5.4, 1.4, 8, 1, true).rotateY(Math.PI / 8).scale(1.25, 1, 0.75); put(g, top, M.canvas, 0, 5, 1.6);
    put(g, new THREE.CylinderGeometry(5.42, 5.42, 0.5, 8, 1, true).rotateY(Math.PI / 8).scale(1.25, 1, 0.75), M.blue, 0, 4.1, 1.6);
    put(g, new THREE.CylinderGeometry(0.9, 2.2, 0.36, 8, 1, true).rotateY(Math.PI / 8).scale(1.3, 1, 0.8), M.blue, 0, 5.36, 1.6);
    for (let i = 0; i < 8; i++) { const t = Math.PI / 8 + i * Math.PI / 4; addCyl(g, 0.07, 0.09, 4, M.timberDark, Math.sin(t) * 6.6, 0.3, 1.6 + Math.cos(t) * 3.95, 6); }
    for (const s of [-1, 1]) { addCyl(g, 0.7, 0.7, 0.4, M.green, s * 2, 1.1, 0.6, 14); addCyl(g, 0.62, 0.62, 0.44, M.canvas, s * 2, 1.08, 0.6, 14); addBox(g, 0.1, 0.6, 0.1, M.timber, s * 2, 0.6, 0.6); }
    return g;
  },
  /** art_gallery, 2×2 */
  'thangka-gallery'() {
    const g = named('thangka-gallery');
    base(g, 2, 2);
    // A stone display wall like Tashilhunpo's, with a great scroll unrolled down it.
    frustum(g, 7.6, 9, 3, 0.55, M.white, 0, 0.3, -3.2); addBox(g, 6.7, 0.7, 2.1, M.maroon, 0, 8.6, -3.2); addBox(g, 7, 0.16, 2.4, M.whiteShade, 0, 9.3, -3.2);
    const scroll = new THREE.Group();
    addBox(scroll, 4.6, 6.6, 0.08, M.blue, 0, 0, 0); addBox(scroll, 3.9, 5.8, 0.1, M.ochre, 0, 0.4, 0.02); addBox(scroll, 3.4, 5.2, 0.12, M.green, 0, 0.7, 0.03);
    put(scroll, new THREE.CylinderGeometry(1.25, 1.25, 0.06, 20).rotateX(Math.PI / 2), M.gold, 0, 3.6, 0.12); addBox(scroll, 1.4, 1.5, 0.08, M.red, 0, 2.2, 0.14); addSphere(scroll, 0.42, M.gold, 0, 4.1, 0.12, 10);
    put(scroll, new THREE.CylinderGeometry(1.2, 0.8, 0.5, 12).scale(1, 1, 0.2), M.flagRed, 0, 1.9, 0.15);
    for (const s of [-1, 1]) for (const y of [1.2, 5]) put(scroll, new THREE.CylinderGeometry(0.4, 0.4, 0.06, 12).rotateX(Math.PI / 2), M.flagWhite, s * 1.2, y, 0.12);
    put(scroll, new THREE.CylinderGeometry(0.16, 0.16, 5.2, 8).rotateZ(Math.PI / 2), M.timber, 0, 0, 0.05);
    onWall(g, { w: 7.6, d: 3, h: 9, lean: 0.55, x: 0, y: 0.3, z: -3.2 }, 0, 0, 1.3, scroll);
    for (const s of [-1, 1]) { const w = block(g, { w: 3, h: 3.4, d: 4.6, x: s * 3.8, y: 0.3, z: 1.4, rows: 1, first: 1, band: 0.6 }); roofFlags(g, w, 0.9); }
    for (const [x, m] of [[-1.3, M.flagRed], [0, M.blue], [1.3, M.green]]) { addBox(g, 0.8, 1.1, 0.06, m, x, 1, 3.8); addBox(g, 0.55, 0.8, 0.08, M.gold, x, 1.15, 3.82); for (const s of [-1, 1]) addBox(g, 0.06, 2, 0.06, M.timber, x + s * 0.42, 0.3, 3.8); }
    return g;
  },
  /** art_sculpture_park, 2×2 */
  'mani-wall-garden'() {
    const g = named('mani-wall-garden');
    base(g, 2, 2, M.grass, 0.25);
    addBox(g, 10.6, 0.05, 6.4, M.whiteShade, 0, 0.25, 0.4);
    maniStones(g, 0, 0.25, 0.3, 8, 1.6, 1.7); wheelRow(g, 0, 0.25, -3.6, 10, 0.85); chorten(g, -3.9, 0.25, 3.6, 0.55); smoker(g, 3.9, 0.25, 3.7);
    flagPole(g, -4.8, 0.25, -1.2, 6, 0); flagPole(g, 4.8, 0.25, -1.2, 6, 3); flagLine(g, [-4.8, 6, -1.2], [4.8, 6, -1.2], 1.4); tree(g, 0.4, 0.25, 4.2, 0.85); return g;
  },
  /** park, 1×1 */
  'willow-lingka'() {
    const g = named('willow-lingka');
    base(g, 1, 1, M.grass, 0.2);
    addBox(g, 1, 0.03, 5.4, M.whiteShade, 0, 0.2, 0);
    tree(g, -1.6, 0.2, -1.3, 0.85); tree(g, 1.7, 0.2, 1.1, 0.75); tree(g, -1.7, 0.2, 1.7, 0.6, true); wheelRow(g, 1.35, 0.2, -1.9, 3, 0.62);
    flagLine(g, [-1.6, 2.6, -1.3], [1.7, 2.4, 1.1], 0.5, 0.3); return g;
  },
  /** gov_monument, 1×1 */
  'treaty-pillar'() {
    const g = named('treaty-pillar');
    base(g, 1, 1, M.paving, 0.2);
    addBox(g, 3.4, 0.4, 3.4, M.stone, 0, 0.2, 0); addBox(g, 2.5, 0.4, 2.5, M.stoneDark, 0, 0.6, 0); frustum(g, 1.15, 5.4, 0.8, 0.1, M.stone, 0, 1, 0);
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) addBox(g, 0.7, 0.05, 0.03, M.stoneDark, 0, 1.9 + i * 0.42, s * (0.4 - (1.4 + i * 0.42) * 0.0185));
    addBox(g, 1.7, 0.22, 1.4, M.stoneDark, 0, 6.4, 0); frustum(g, 1.5, 0.5, 1.2, 0.5, M.stone, 0, 6.62, 0); addSphere(g, 0.28, M.stone, 0, 7.3, 0, 10);
    for (const [x, z] of [[-2.1, 2.1], [2.1, 2.1], [2.1, -2.1], [-2.1, -2.1]]) { addBox(g, 0.35, 0.9, 0.35, M.white, x, 0.2, z); addSphere(g, 0.2, M.gold, x, 1.25, z, 8); }
    return g;
  },
  /** gov_courthouse, 2×2 */
  'treasury-court'() {
    const g = named('treasury-court');
    base(g, 2, 2);
    const a = block(g, { w: 9.8, h: 6.6, d: 6.4, y: 0.3, z: -1.8, rows: 2, first: 1.6, band: 1.1, discs: true, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 2 });
    steps(g, 0, 0.3, 2.9, 4.4, 3); porch(g, 0, 0.9, 1.9, 4.6, 1.6, 2.6, 4); door(g, a, 1.6, 2.4);
    for (const s of [-1, 1]) { banner(g, s * 3.9, a.top + 0.3, 0.6); addBox(g, 1.1, 0.7, 0.8, M.timber, s * 4, 0.3, 3.8); addBox(g, 1.15, 0.12, 0.85, M.gold, s * 4, 0.7, 3.8); }
    addBox(g, 2.6, 0.9, 1.8, M.red, 0, a.top + 0.1, -2.4); giltRoof(g, 4, 1.2, 3, 0, a.top + 1, -2.4); roofFlags(g, a, 1.1); return g;
  },
  /** tour_stadium, 12×10 */
  'festival-ground'() {
    const g = named('festival-ground'), W = 12 * CELL, D = 10 * CELL;
    addBox(g, W, 0.3, D, M.grass);
    const oval = (rx, rz, m, y) => put(g, new THREE.CylinderGeometry(1, 1, 0.08, 56).scale(rx, 1, rz), m, 0, y, 4);
    oval(27, 18.5, M.earth, 0.34); oval(20.5, 12, M.grass, 0.38);
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; for (const [rx, rz] of [[27.4, 18.9], [20.2, 11.7]]) { addBox(g, 0.12, 1.1, 0.12, M.timber, Math.cos(a) * rx, 0.3, 4 + Math.sin(a) * rz); if (i % 2) addBox(g, 0.6, 0.35, 0.05, FLAGS[(i >> 1) % 5], Math.cos(a) * rx + 0.3, 1, 4 + Math.sin(a) * rz); } }
    // Official pavilion and the wide appliqué tents beside it.
    const p = block(g, { w: 18, h: 6, d: 6, y: 0.3, z: -23.5, rows: 2, band: 1, discs: true, skip: (s, r, x) => s === 0 && Math.abs(x) < 4.4 });
    porch(g, 0, 0.3, -19.6, 9, 3, 3.2, 6); giltRoof(g, 9, 2.4, 6, 0, p.top + 0.4, -23.5); banner(g, -7.6, p.top + 0.3, -21.4, 1.3); banner(g, 7.6, p.top + 0.3, -21.4, 1.3);
    const tent = (x, z, s, body, trim) => {
      frustum(g, 7 * s, 2 * s, 5 * s, 0.1, body, x, 0.3, z);
      const roof = new THREE.BoxGeometry(7.8 * s, 1.9 * s, 5.8 * s), q = roof.attributes.position;
      for (let i = 0; i < q.count; i++) if (q.getY(i) > 0) { q.setZ(i, 0); q.setX(i, q.getX(i) * 0.62); }
      roof.computeVertexNormals(); put(g, roof, body, x, 0.3 + 2.95 * s, z);
      addBox(g, 7.9 * s, 0.3 * s, 5.9 * s, trim, x, 0.3 + 1.9 * s, z); addBox(g, 1.7 * s, 1.6 * s, 0.1, trim === M.blue ? M.blue : M.black, x, 0.3, z + 2.52 * s);
      for (const e of [-1, 1]) addSphere(g, 0.2 * s, M.gold, x + e * 2.4 * s, 0.4 + 3.95 * s, z, 8);
    };
    for (const s of [-1, 1]) { tent(s * 16, -22.5, 1.15, M.canvas, M.blue); tent(s * 27, -22, 0.95, M.canvas, M.flagRed); tent(s * 29.6, -13.5, 0.7, M.tent, M.yakPale); tent(s * 29.4, 23, 0.75, M.tent, M.yakPale); }
    // The great pole that is raised in the middle, with its flag lines.
    addCyl(g, 0.25, 0.4, 17, M.timber, 0, 0.3, 4, 10); for (let i = 0; i < 5; i++) addCyl(g, 0.44, 0.44, 1.6, FLAGS[i], 0, 5 + i * 1.7, 4, 10); finial(g, 0, 17.2, 4, 2.2);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.3; flagLine(g, [0, 16.6, 4], [Math.cos(a) * 17.5, 0.8, 4 + Math.sin(a) * 10], 1.6, 0.85); }
    for (let i = 0; i < 9; i++) stall(g, -20 + i * 5, 0.3, 25.6, [M.flagRed, M.blue, M.canvas, M.ochre][i % 4], [M.barley, M.tea, M.wool, M.green], Math.PI);
    for (const [x, z] of [[-31, 9], [31, 9], [-31, 1], [31, 1], [-31, 16], [31, 16]]) tree(g, x, 0.3, z, 1.5, true);
    return g;
  },
  /** police_station, 2×2 */
  'watch-post'() {
    const g = named('watch-post');
    base(g, 2, 2);
    const a = block(g, { w: 6, h: 3.8, d: 5.4, x: 1.7, y: 0.3, z: -2, rows: 1, first: 1.1, band: 0.6, skip: (s, r, x) => s === 0 && Math.abs(x) < 1.1 }); door(g, a, 1.2, 2);
    const t = block(g, { w: 4, h: 8.4, d: 4, x: -3.3, y: 0.3, z: -2.4, lean: 0.55, rows: 3, first: 1.4, win: [0.5, 1], band: 0.8 });
    roofFlags(g, t, 1.4); roofFlags(g, a, 0.9);
    addBox(g, 3.4, 0.14, 0.3, M.timberDark, 2, 1.3, 3.4); for (const s of [-1, 1]) addBox(g, 0.14, 1.6, 0.14, M.timberDark, 2 + s * 1.5, 0.3, 3.4);
    for (let i = 0; i < 5; i++) { const m = addCyl(g, 0.04, 0.04, 2.6, M.timber, 0.8 + i * 0.6, 0.3, 3.2, 5); m.rotation.x = 0.1; addCone(g, 0.1, 0.36, M.stoneDark, 0.8 + i * 0.6, 2.9, 3.33, 5); }
    return g;
  },
  /** police_hq, 3×3 */
  'garrison-dzong'() {
    const g = named('garrison-dzong');
    base(g, 3, 3, M.earth); yardWall(g, 16, 15.6, 0.3, 2.6, 3);
    const a = block(g, { w: 10.6, h: 7.2, d: 5.6, y: 0.3, z: -4.2, lean: 0.55, rows: 2, first: 1.5, band: 1, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.4 }); door(g, a, 1.6, 2.4);
    for (const [x, z] of [[-6, 5.6], [6, 5.6]]) { const t = block(g, { w: 2.8, h: 5.4, d: 2.8, x, y: 0.3, z, lean: 0.3, rows: 2, win: [0.5, 0.9], band: 0.6 }); roofFlags(g, t, 1); }
    for (const s of [-1, 1]) block(g, { w: 3.4, h: 2.8, d: 5.4, x: s * 5.9, y: 0.3, z: 1.2, rows: 1, band: 0.45, win: [0.7, 1] });
    roofFlags(g, a, 1.4); flagPole(g, 0, 0.3, 1.4, 8, 2);
    for (const s of [-1, 1]) { addCyl(g, 0.9, 0.9, 0.16, M.canvas, s * 2.4, 0.9, 0.2, 16).rotation.x = Math.PI / 2; addCyl(g, 0.4, 0.4, 0.2, M.flagRed, s * 2.4, 0.9, 0.24, 12).rotation.x = Math.PI / 2; }
    return g;
  },
  /** police_jail, 2×3 */
  'dzong-prison'() {
    const g = named('dzong-prison');
    base(g, 2, 3, M.earth); yardWall(g, 10.6, 16, 0.3, 3, 2.4, M.whiteShade);
    const a = block(g, { w: 8.2, h: 5.2, d: 6.8, y: 0.3, z: -3.4, lean: 0.45, wall: M.stone, rows: 2, first: 1.6, win: [0.4, 0.55], band: 0.6, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.2 }); door(g, a, 1.2, 2);
    const t = block(g, { w: 2.8, h: 6.6, d: 2.8, x: -3.4, y: 0.3, z: 5.8, lean: 0.35, rows: 2, first: 2, win: [0.4, 0.8], band: 0.6 }); roofFlags(g, t, 1); return g;
  },
  /** fire_station, 2×2 */
  'fire-watch-tower'() {
    const g = named('fire-watch-tower');
    base(g, 2, 2);
    const t = block(g, { w: 4.8, h: 9.6, d: 4.8, x: -2.4, y: 0.3, z: -2.2, lean: 0.7, rows: 3, first: 1.4, win: [0.6, 1.1], band: 0.8, skip: (s, r) => s === 0 && r === 0 }); door(g, t, 1.3, 2);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) addBox(g, 0.2, 2, 0.2, M.red, -2.4 + a * 1.2, t.top + 0.1, -2.2 + b * 1.2);
    giltRoof(g, 3.8, 1.2, 3.8, -2.4, t.top + 2.1, -2.2, M.ochre); addCyl(g, 0.25, 0.5, 0.75, M.goldDark, -2.4, t.top + 1.1, -2.2, 12);
    // Water jars and hide buckets kept ready.
    block(g, { w: 4.6, h: 3, d: 4.4, x: 2.8, y: 0.3, z: -2.4, rows: 1, band: 0.5 });
    for (let i = 0; i < 6; i++) { const x = 1 + (i % 3) * 1.4, z = 1.2 + Math.floor(i / 3) * 1.3; addCyl(g, 0.36, 0.5, 0.9, M.goldDark, x, 0.3, z, 10); addCyl(g, 0.3, 0.3, 0.05, M.water, x, 1.18, z, 10); }
    addBox(g, 3, 1, 1.6, M.stone, -2.8, 0.3, 3.6); addBox(g, 2.6, 0.1, 1.2, M.water, -2.8, 1.24, 3.6); return g;
  },
  /** fire_hq, 3×3 */
  'fire-brigade-hall'() {
    const g = named('fire-brigade-hall');
    base(g, 3, 3);
    const a = block(g, { w: 14.4, h: 5.2, d: 7, y: 0.3, z: -4, rows: 2, first: 1, band: 0.9, wall: M.white, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 3.6 }); for (const x of [-2.2, 0, 2.2]) door(g, a, 1.4, 2.1, x);
    const t = block(g, { w: 4.8, h: 7, d: 4.8, y: a.top, z: -4, lean: 0.5, rows: 2, first: 1, band: 0.8 });
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) addBox(g, 0.2, 1.8, 0.2, M.red, p * 1.3, t.top + 0.1, -4 + q * 1.3);
    giltRoof(g, 4.4, 1.3, 4.4, 0, t.top + 1.9, -4, M.ochre); addCyl(g, 0.28, 0.55, 0.8, M.goldDark, 0, t.top + 0.9, -4, 12);
    addBox(g, 7, 0.9, 4, M.stone, 0, 0.3, 4.6); addBox(g, 6.4, 0.1, 3.4, M.water, 0, 1.14, 4.6); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) addCyl(g, 0.4, 0.55, 1, M.goldDark, s * 6, 0.3, 2 + i * 1.5, 10);
    roofFlags(g, a, 1.2); return g;
  },
  /** trans_harbor, 4×3 */
  'river-landing'() {
    const g = named('river-landing'), W = 4 * CELL, D = 3 * CELL;
    addBox(g, W, 0.5, D * 0.55, M.paving, 0, 0, -D * 0.225); addBox(g, W, 0.12, D * 0.45, M.earth, 0, 0, D * 0.275);
    const a = block(g, { w: 10, h: 5, d: 5.4, x: -5, y: 0.5, z: -4.8, rows: 2, band: 0.7, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.2 }); door(g, a, 1.5, 2); roofFlags(g, a);
    block(g, { w: 7.4, h: 3.2, d: 5.4, x: 6, y: 0.5, z: -4.8, rows: 1, band: 0.5, wall: M.clay });
    addBox(g, 4, 0.3, 8, M.timber, 0, 0.6, 4); for (const x of [-1.8, 1.8]) for (const z of [1, 4, 7.4]) addCyl(g, 0.14, 0.16, 1.3, M.timberDark, x, 0, z, 6);
    for (const x of [-7.6, -4.6]) coracle(g, x, 0.12, 4.4, 1); for (const x of [4.6, 7.8]) { const c = new THREE.Group(); coracle(c, 0, 0, 0, 1); c.position.set(x, 1.7, 4); c.rotation.z = Math.PI; g.add(c); }
    sacks(g, 2.6, 0.5, -0.6, 5, M.wool); sacks(g, 5.4, 0.5, -0.6, 5); for (let i = 0; i < 6; i++) addBox(g, 0.8, 0.5, 0.6, M.tea, -4 + (i % 3) * 0.9, 0.5 + Math.floor(i / 3) * 0.5, -0.8);
    flagLine(g, [-10, 4.5, 7.4], [10, 4.5, 7.4], 1.2); for (const x of [-10, 10]) addCyl(g, 0.1, 0.14, 4.6, M.timber, x, 0, 7.4, 6); return g;
  },
  /** waterfront_dock, 2×2 */
  'coracle-dock'() {
    const g = named('coracle-dock');
    addBox(g, 11.2, 0.5, 5, M.paving, 0, 0, -3.1); addBox(g, 3, 0.25, 6.4, M.timber, 0, 0.6, 2.4); for (const x of [-1.3, 1.3]) for (const z of [0, 2.7, 5.2]) addCyl(g, 0.12, 0.14, 1.4, M.timberDark, x, 0, z, 6);
    const a = block(g, { w: 6.4, h: 3.2, d: 3.6, x: -2, y: 0.5, z: -3.4, rows: 1, band: 0.5, skip: (s, r, x) => s === 0 && Math.abs(x) < 1 }); door(g, a, 1.2, 1.8); roofFlags(g, a, 0.9);
    coracle(g, -3.8, 0, 2.6, 0.95); coracle(g, 3.8, 0, 3, 0.95); const c = new THREE.Group(); coracle(c, 0, 0, 0, 0.9); c.position.set(3.6, 1.95, -2.6); c.rotation.z = Math.PI; g.add(c); return g;
  },
  /** waterfront_ferry, 3×2 */
  'river-ferry-stage'() {
    const g = named('river-ferry-stage');
    addBox(g, 16.8, 0.5, 5, M.paving, 0, 0, -3.1);
    const a = block(g, { w: 7, h: 3.8, d: 3.8, x: -4, y: 0.5, z: -3.4, rows: 1, first: 1.1, band: 0.6, skip: (s, r, x) => s === 0 && Math.abs(x) < 1 }); door(g, a, 1.2, 1.9); roofFlags(g, a);
    porch(g, 4.4, 0.5, -3, 6.4, 3, 2.6, 5); wheelRow(g, 4.4, 0.5, -3.8, 6);
    for (const x of [-4.4, 4.4]) { addBox(g, 3, 0.25, 6.4, M.timber, x, 0.6, 2.3); for (const p of [-1.3, 1.3]) for (const z of [0, 2.6, 5.2]) addCyl(g, 0.12, 0.14, 1.5, M.timberDark, x + p, 0, z, 6); }
    barge(g, 0, 0, 2.6, 0.7); flagLine(g, [-7.6, 4.2, 4.6], [7.6, 4.2, 4.6], 1); for (const x of [-7.6, 7.6]) addCyl(g, 0.08, 0.12, 4.3, M.timber, x, 0, 4.6, 6); return g;
  },
  /** water_pump_station, 2×2 */
  'spring-house'() {
    const g = named('spring-house');
    base(g, 2, 2);
    addBox(g, 6.4, 0.8, 3.6, M.stone, 0, 0.3, 1.9); addBox(g, 5.8, 0.1, 3, M.water, 0, 1.04, 1.9);
    const a = block(g, { w: 8.4, h: 3.6, d: 3.6, y: 0.3, z: -2.6, rows: 0, band: 0.8, discs: true });
    for (const x of [-2, 0, 2]) { const s = new THREE.Group(); addBox(s, 0.6, 0.5, 0.5, M.goldDark, 0, 0, 0.2); addBox(s, 0.16, 1.1, 0.14, M.water, 0, -1, 0.42); onWall(g, a, 0, x, 1.5, s); }
    addBox(g, 8.4, 0.8, 1, M.stone, 0, 0.3, -0.5);
    giltRoof(g, 4.4, 1.2, 3, 0, a.top + 0.35, -2.6, M.ochre); for (const x of [-4.4, 4.4]) for (const z of [1, 2.6]) { addCyl(g, 0.34, 0.45, 1, M.timber, x, 0.3, z, 10); addCyl(g, 0.47, 0.47, 0.08, M.goldDark, x, 0.7, z, 10); }
    tree(g, -4.4, 0.3, 4.4, 0.8); tree(g, 4.4, 0.3, 4.4, 0.8); return g;
  },
  /** water_tower, 1×1 */
  'stone-cistern'() {
    const g = named('stone-cistern');
    base(g, 1, 1, M.paving, 0.2); const a = block(g, { w: 4, h: 3.6, d: 4, y: 0.2, rows: 0, lean: 0.35, wall: M.stone, band: 0.5 });
    addBox(g, 2.6, 0.12, 2.6, M.water, 0, a.top + 0.08, 0); onWall(g, a, 0, 0, 1, (() => { const s = new THREE.Group(); addBox(s, 0.4, 0.35, 0.5, M.goldDark, 0, 0, 0.2); addBox(s, 0.12, 0.8, 0.1, M.water, 0, -0.75, 0.4); return s; })());
    addBox(g, 1.6, 0.4, 0.6, M.stoneDark, 0, 0.2, 2.35); roofFlags(g, a, 0.8); return g;
  },
};

// ── Shops and workshops ─────────────────────────────────────────────────────

const ZONES = {
  'barkhor-shop'() {
    const g = named('barkhor-shop');
    base(g, 2, 2);
    const a = block(g, { w: 10, h: 6, d: 7, y: 0.3, z: -1.6, rows: 2, first: 0.5, band: 0.7, skip: (s, r) => s === 0 && r === 0 });
    for (const x of [-3, 0, 3]) { addBox(g, 2.2, 1.9, 0.12, M.pane, x, 0.6, 1.82); addBox(g, 2.2, 0.7, 0.8, M.timber, x, 0.3, 2.2); for (let i = 0; i < 4; i++) addBox(g, 0.4, 0.26, 0.5, [M.flagRed, M.tea, M.barley, M.green, M.blue, M.wool][(i + x + 6) % 6], x - 0.75 + i * 0.5, 1, 2.2); put(g, new THREE.BoxGeometry(2.8, 0.07, 1.7).rotateX(0.28), x ? M.flagRed : M.canvas, x, 2.85, 2.5); }
    roofFlags(g, a); flagLine(g, [-4.4, 7, 1.7], [4.4, 7, 1.7], 0.5, 0.35); sacks(g, -4.6, 0.3, 4.2, 5); addBox(g, 1.6, 0.6, 1, M.tea, 3.8, 0.3, 4.3); return g;
  },
  'barkhor-market'() {
    const g = named('barkhor-market');
    base(g, 3, 3);
    const a = block(g, { w: 15, h: 6.8, d: 5.6, y: 0.3, z: -4.9, rows: 2, first: 0.9, band: 0.9, discs: true, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.4 }); door(g, a, 1.6, 2.2); roofFlags(g, a, 1.3);
    const cloths = [M.flagRed, M.blue, M.ochre, M.canvas], goods = [[M.tea, M.tea, M.barley], [M.wool, M.wool, M.flagRed], [M.green, M.gold, M.blue], [M.barley, M.sack, M.tea]];
    for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) stall(g, -6 + i * 3, 0.3, 0.6 + r * 4.2, cloths[(i + r) % 4], goods[(i + r * 2) % 4], r ? Math.PI : 0);
    for (const x of [-7.6, 7.6]) addCyl(g, 0.09, 0.12, 5, M.timber, x, 0.3, 7, 6); flagLine(g, [-7.6, 5.2, 7], [7.6, 5.2, 7], 1.1); flagLine(g, [-6.6, a.top + 1.4, -2.8], [7.6, 5.2, 7], 1.2); return g;
  },
  'thangka-workshop'() {
    const g = named('thangka-workshop');
    base(g, 2, 2, M.earth);
    const a = block(g, { w: 8.6, h: 4.2, d: 5, x: -0.6, y: 0.3, z: -2.4, rows: 1, first: 1.2, band: 0.6, wall: M.clay, skip: (s, r, x) => s === 0 && Math.abs(x) < 1.2 }); door(g, a, 1.3, 2); roofFlags(g, a, 1);
    // Looms, dyed wool on lines and a coppersmith's hearth.
    for (const x of [-3.6, -0.9]) { for (const s of [-1, 1]) addBox(g, 0.14, 2, 0.14, M.timberDark, x + s * 0.9, 0.3, 2.6); for (const y of [0.6, 2.2]) addBox(g, 2, 0.12, 0.14, M.timberDark, x, y, 2.6); [M.flagRed, M.blue, M.ochre].forEach((m, i) => addBox(g, 1.6, 0.5, 0.06, m, x, 0.72 + i * 0.5, 2.6)); }
    frustum(g, 1.8, 1.4, 1.6, 0.2, M.stone, 3.4, 0.3, 2.4); addBox(g, 0.9, 0.12, 0.7, M.glow, 3.4, 1.68, 2.4); addCyl(g, 0.55, 0.35, 0.5, M.goldDark, 1.6, 0.3, 3.6, 12); addCyl(g, 0.5, 0.3, 0.45, M.goldDark, 4.4, 0.3, 4.4, 12);
    FLAGS.forEach((m, i) => put(g, new THREE.SphereGeometry(0.34, 8, 6).scale(1, 0.7, 1), m, -4.2 + i * 0.8, 0.5, 4.6)); return g;
  },
  'tsampa-mill'() {
    const g = named('tsampa-mill');
    base(g, 3, 3, M.earth);
    const a = block(g, { w: 9, h: 5.4, d: 8, x: -3, y: 0.3, z: -3.4, rows: 2, first: 0.8, band: 0.7, skip: (s, r, x) => s === 0 && r === 0 && Math.abs(x) < 1.3 }); door(g, a, 1.5, 2); roofFlags(g, a);
    addBox(g, 2.8, 0.25, 16.4, M.stone, 4.4, 0.3, 0); addBox(g, 2, 0.06, 16.4, M.water, 4.4, 0.52, 0);
    block(g, { w: 5.6, h: 3, d: 4.4, x: 4.6, y: 0.9, z: -3.2, rows: 1, first: 0.8, win: [0.7, 0.9], band: 0.5, wall: M.stone, lean: 0.2 }); 
    const wheel = new THREE.CylinderGeometry(1.5, 1.5, 0.25, 14); put(g, wheel, M.timberDark, 4.4, 0.95, 0.6); for (let i = 0; i < 10; i++) { const q = i / 10 * Math.PI * 2; addBox(g, 0.9, 0.5, 0.1, M.timber, 4.4 + Math.cos(q) * 1.4, 0.7, 0.6 + Math.sin(q) * 1.4, -q); } addCyl(g, 0.14, 0.14, 1.8, M.timberDark, 4.4, 0.9, 0.6, 8);
    for (const x of [-6.4, -4]) sacks(g, x, 0.3, 3, 5, M.canvas); addBox(g, 6.6, 0.1, 3.4, M.barley, -3.8, 0.3, 6); for (let i = 0; i < 4; i++) addCone(g, 0.8, 1.7, M.barley, 0.8, 0.3, 2 + i * 1.6, 8); addCyl(g, 0.9, 0.9, 0.35, M.stone, -0.6, 0.3, 2.4, 16); return g;
  },
};

// ── Animals and people ──────────────────────────────────────────────────────

/**
 * Adds a leg to `legs`, to be posed by the walk: `phase` is its place in the stride, `reach` its swing in radians and
 * `lift` how far the foot leaves the ground.
 */
const leg = (legs, geometry, material, x, y, z, phase, reach = 0.42, lift = 0.1) => legs.push({ geometry, material, x, y, z, phase, reach, lift });

/** Bakes the legs into one mesh per material, standing at rest, with a shape key for every frame of the stride. */
function addLegs(g, legs) {
  const pose = (l, angle, up) => l.geometry.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(l.x, l.y + up, l.z).multiply(new THREE.Matrix4().makeRotationZ(angle)));
  for (const material of new Set(legs.map(l => l.material))) {
    const own = legs.filter(l => l.material === material);
    const geo = mergeGeometries(own.map(l => pose(l, 0, 0)));
    geo.morphAttributes.position = Array.from({ length: WALK_FRAMES }, (_, f) => mergeGeometries(own.map(l => {
      const a = (f / WALK_FRAMES + l.phase) * Math.PI * 2;
      return pose(l, Math.sin(a) * l.reach, Math.max(0, Math.cos(a)) * l.lift);
    })).attributes.position);
    const mesh = new THREE.Mesh(geo, material);
    mesh.updateMorphTargets();
    mesh.morphTargetDictionary = Object.fromEntries(Array.from({ length: WALK_FRAMES }, (_, f) => [`walk${f}`, f]));
    g.add(mesh);
  }
}
/** A leg hanging down from its hip. */
const shank = (r0, r1, len) => new THREE.CylinderGeometry(r0, r1, len, 7).translate(0, -len / 2, 0);

function yak(g, x, z, { coat = M.yakHair, saddle = M.flagRed } = {}) {
  const e = (r, sx, sy, sz, m, px, py, pz = 0) => put(g, new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz), m, x + px, py, z + pz);
  e(0.5, 1.7, 0.9, 0.86, coat, -0.05, 1.12); e(0.42, 1.05, 1, 0.85, coat, 0.5, 1.4); // barrel and hump
  // The long belly hair reaches the knees.
  const skirt = new THREE.CylinderGeometry(0.5, 0.44, 0.72, 14, 1, true).scale(1.72, 1, 0.9); put(g, skirt, coat, x - 0.04, 0.78, z);
  e(0.3, 1.2, 1, 0.8, coat, 0.98, 1.22); e(0.23, 1.45, 1, 0.92, coat, 1.3, 1.08); e(0.13, 1.1, 0.8, 1, M.yakPale, 1.56, 0.99);
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([[0, 0, 0.08], [0.02, 0.03, 0.32], [0.08, 0.2, 0.46], [0.16, 0.42, 0.42], [0.14, 0.56, 0.3]].map(([a, b, c]) => new THREE.Vector3(a, b, s * c)));
    put(g, new THREE.TubeGeometry(curve, 10, 0.042, 6), M.horn, x + 1.14, 1.34, z);
    addSphere(g, 0.07, M.flagRed, x + 1.22, 1.12, z + s * 0.24, 6);
    addBox(g, 0.1, 0.05, 0.2, coat, x + 1.18, 1.2, z + s * 0.27);
  }
  put(g, new THREE.SphereGeometry(0.17, 8, 8).scale(0.7, 2.2, 0.8), coat, x - 0.98, 0.92, z); // tail
  addCyl(g, 0.22, 0.25, 0.06, M.flagRed, x + 0.92, 1.0, z, 10); addSphere(g, 0.07, M.gold, x + 1.05, 0.86, z, 8);
  addBox(g, 0.95, 0.06, 0.8, saddle, x - 0.15, 1.56, z); addBox(g, 1.05, 0.04, 0.9, M.ochre, x - 0.15, 1.54, z);
  const legs = [];
  for (const [lx, lz, p] of [[0.55, 0.22, 0], [0.55, -0.22, 0.5], [-0.6, 0.22, 0.75], [-0.6, -0.22, 0.25]]) {
    leg(legs, shank(0.13, 0.1, 0.72), coat, x + lx, 0.8, z + lz, p, 0.34, 0.06);
    leg(legs, new THREE.CylinderGeometry(0.1, 0.12, 0.1, 7).translate(0, -0.75, 0), M.hoof, x + lx, 0.8, z + lz, p, 0.34, 0.06);
  }
  return legs;
}

function pony(g, x, z, coat = M.bay, blanket = M.flagRed) {
  const e = (r, sx, sy, sz, m, px, py, pz = 0) => put(g, new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz), m, x + px, py, z + pz);
  e(0.34, 1.9, 0.95, 0.88, coat, 0, 1.05); e(0.33, 1, 1.05, 0.9, coat, -0.45, 1.08);
  const neck = put(g, new THREE.CylinderGeometry(0.13, 0.24, 0.75, 9), coat, x + 0.72, 1.38, z); neck.rotation.z = -0.6;
  const mane = put(g, new THREE.BoxGeometry(0.12, 0.8, 0.08), M.mane, x + 0.6, 1.5, z); mane.rotation.z = -0.6;
  const head = put(g, new THREE.CylinderGeometry(0.085, 0.15, 0.55, 9), coat, x + 1.13, 1.56, z); head.rotation.z = -2.05 + Math.PI * 2;
  for (const s of [-1, 1]) addCone(g, 0.045, 0.15, coat, x + 0.95, 1.72, z + s * 0.07, 6);
  put(g, new THREE.SphereGeometry(0.12, 8, 8).scale(0.7, 2.9, 0.8), M.mane, x - 0.76, 0.86, z);
  addBox(g, 0.75, 0.05, 0.66, blanket, x - 0.05, 1.34, z); for (const s of [-1, 1]) { addBox(g, 0.7, 0.42, 0.04, blanket, x - 0.05, 0.95, z + s * 0.31); addBox(g, 0.7, 0.06, 0.05, M.gold, x - 0.05, 0.95, z + s * 0.315); }
  const legs = [];
  for (const [lx, lz, p] of [[0.45, 0.15, 0], [0.45, -0.15, 0.5], [-0.5, 0.15, 0.75], [-0.5, -0.15, 0.25]]) {
    leg(legs, shank(0.1, 0.055, 0.84), coat, x + lx, 0.92, z + lz, p, 0.42, 0.08);
    leg(legs, new THREE.CylinderGeometry(0.06, 0.08, 0.1, 7).translate(0, -0.87, 0), M.hoof, x + lx, 0.92, z + lz, p, 0.42, 0.08);
  }
  return legs;
}

/** Upper body and head, with the belt at y. */
function torso(g, x, y, z, robe, hat = 'fur', lean = 0) {
  put(g, new THREE.CylinderGeometry(0.17, 0.24, 0.6, 10), robe, x + lean * 0.3, y + 0.28, z);
  addCyl(g, 0.235, 0.24, 0.08, M.flagRed, x, y, z, 10);
  put(g, new THREE.BoxGeometry(0.1, 0.5, 0.07).rotateX(0.5), M.wool, x + 0.17 + lean * 0.3, y + 0.32, z);
  const hx = x + lean * 0.6;
  addSphere(g, 0.125, M.skin, hx, y + 0.72, z, 10);
  for (const s of [-1, 1]) put(g, new THREE.CylinderGeometry(0.06, 0.08, 0.5, 7).rotateX(s * -0.25).rotateZ(0.5), robe, x + 0.12 + lean * 0.3, y + 0.28, z + s * 0.25);
  if (hat === 'fur') { addCyl(g, 0.17, 0.17, 0.1, M.yakPale, hx, y + 0.76, z, 10); addCone(g, 0.13, 0.18, M.gold, hx, y + 0.85, z, 8); }
  else if (hat === 'fringe') { addCyl(g, 0.24, 0.26, 0.07, M.flagRed, hx, y + 0.82, z, 14); addSphere(g, 0.06, M.flagRed, hx, y + 0.92, z, 6); }
  else if (hat === 'monk') put(g, new THREE.TorusGeometry(0.1, 0.05, 6, 12, Math.PI).rotateY(Math.PI / 2 + Math.PI / 2), M.yellow, hx, y + 0.8, z);
  else put(g, new THREE.SphereGeometry(0.135, 8, 6), M.mane, hx - 0.02, y + 0.75, z);
}

function walker(g, x, z, robe = M.chuba, hat = 'fur', phase = 0) {
  torso(g, x, 0.98, z, robe, hat);
  put(g, new THREE.CylinderGeometry(0.23, 0.3, 0.52, 10), robe, x, 0.76, z);
  const legs = [];
  for (const [s, p] of [[1, 0], [-1, 0.5]]) {
    leg(legs, shank(0.085, 0.075, 0.6), M.mane, x, 0.66, z + s * 0.11, phase + p, 0.45, 0.05);
    leg(legs, new THREE.BoxGeometry(0.25, 0.1, 0.12).translate(0.05, -0.61, 0), M.flagRed, x, 0.66, z + s * 0.11, phase + p, 0.45, 0.05);
  }
  return legs;
}

function rider(g, x, y, z, robe, hat) {
  torso(g, x, y, z, robe, hat);
  for (const s of [-1, 1]) {
    put(g, new THREE.CylinderGeometry(0.1, 0.085, 0.55, 7).rotateZ(0.7).rotateX(s * -0.35), robe, x + 0.15, y - 0.12, z + s * 0.28);
    put(g, new THREE.CylinderGeometry(0.07, 0.065, 0.42, 7), M.mane, x + 0.3, y - 0.48, z + s * 0.38); addBox(g, 0.24, 0.09, 0.11, M.flagRed, x + 0.35, y - 0.76, z + s * 0.38);
  }
}

/** Bales slung on both flanks of a pack saddle. */
function packs(g, x, z, m, top = null) {
  for (const s of [-1, 1]) { put(g, new THREE.BoxGeometry(0.85, 0.55, 0.32), m, x - 0.15, 1.38, z + s * 0.6); for (const k of [-0.25, 0.25]) addBox(g, 0.05, 0.6, 0.36, M.timberDark, x - 0.15 + k, 1.08, z + s * 0.6); }
  if (top) put(g, new THREE.BoxGeometry(0.75, 0.32, 0.6), top, x - 0.15, 1.75, z);
}

const rope = (g, x0, y0, x1, y1, z = 0) => { const len = Math.hypot(x1 - x0, y1 - y0); put(g, new THREE.BoxGeometry(len, 0.03, 0.03).rotateZ(Math.atan2(y1 - y0, x1 - x0)), M.sack, (x0 + x1) / 2, (y0 + y1) / 2, z); };

/** A vehicle in two halves about a hitch at x = 0: `lead` is drawn ahead of it, `rear` behind. */
function train(name, lead, rear) {
  const g = named(name), front = named('joint-horse');
  addLegs(front, lead(front) ?? []);
  g.add(front);
  if (rear) addLegs(g, rear(g) ?? []);
  return g;
}

const VEHICLES = {
  'yak-caravan': () => train('yak-caravan',
    f => { const l = yak(f, 1.35, 0, { saddle: M.flagRed }); packs(f, 1.35, 0, M.tea, M.flagRed); return l; },
    r => { const l = yak(r, -1.75, 0, { coat: M.yakPale, saddle: M.blue }); packs(r, -1.75, 0, M.wool, M.sack); rope(r, -0.4, 1.1, 0.35, 1.2); return [...l, ...walker(r, -0.1, 0.95, M.chuba, 'fringe')]; }),
  'noble-pony': () => train('noble-pony', f => { const l = pony(f, 0.9, 0, M.dun, M.blue); rider(f, 0.82, 1.5, 0, M.ochre, 'fringe'); return l; }),
  'sedan-chair': () => train('sedan-chair',
    f => [...walker(f, 1.55, 0.36, M.chubaBlue, 'fringe'), ...walker(f, 1.55, -0.36, M.chubaBlue, 'fringe', 0.5)],
    r => {
      for (const s of [-1, 1]) put(r, new THREE.CylinderGeometry(0.04, 0.04, 4.3, 7).rotateZ(Math.PI / 2), M.red, -0.1, 1.12, s * 0.5);
      addBox(r, 1.15, 1.25, 0.9, M.ochre, -0.1, 0.62, 0); addBox(r, 1.19, 0.1, 0.94, M.gold, -0.1, 0.6, 0); for (const s of [-1, 1]) { addBox(r, 0.6, 0.55, 0.03, M.red, -0.1, 1.15, s * 0.46); addBox(r, 1.19, 0.14, 0.03, M.flagRed, -0.1, 1.72, s * 0.47); }
      giltRoof(r, 1.5, 0.4, 1.25, -0.1, 1.87, 0); return [...walker(r, -1.75, 0.36, M.chubaBlue, 'fringe', 0.25), ...walker(r, -1.75, -0.36, M.chubaBlue, 'fringe', 0.75)];
    }),
  'tea-porters': () => {
    const porter = (g, x, z, p) => { const l = walker(g, x, z, M.chuba, 'bare', p); for (let i = 0; i < 5; i++) addBox(g, 0.32, 0.2, 0.72, i % 2 ? M.tea : M.sack, x - 0.36, 0.95 + i * 0.21, z); for (const s of [-1, 1]) addBox(g, 0.05, 1.2, 0.05, M.timberDark, x - 0.19, 0.9, z + s * 0.28); addCyl(g, 0.025, 0.025, 1.05, M.timber, x + 0.36, 0, z + 0.3, 5); return l; };
    return train('tea-porters', f => porter(f, 0.95, 0.12, 0), r => [...porter(r, -0.35, -0.15, 0.3), ...porter(r, -1.65, 0.12, 0.6)]);
  },
  'mounted-guard': () => train('mounted-guard',
    f => { const l = pony(f, 0.9, 0, M.bay, M.flagRed); rider(f, 0.82, 1.5, 0, M.monk, 'fur'); addCyl(f, 0.022, 0.022, 2.6, M.timber, 1.05, 0.75, 0.42, 6); addCone(f, 0.06, 0.28, M.stoneDark, 1.05, 3.35, 0.42, 6); addBox(f, 0.5, 0.34, 0.03, M.yellow, 0.8, 2.9, 0.42); put(f, new THREE.CylinderGeometry(0.33, 0.33, 0.05, 14).rotateX(Math.PI / 2), M.goldDark, 0.65, 1.55, -0.42); return l; }),
  'water-yak': () => train('water-yak',
    f => { const l = yak(f, 1.1, 0, { saddle: M.blue }); for (const s of [-1, 1]) { put(f, new THREE.CylinderGeometry(0.29, 0.29, 0.95, 12).rotateZ(Math.PI / 2), M.timber, 0.95, 1.38, s * 0.68); for (const k of [-0.35, 0.35]) put(f, new THREE.CylinderGeometry(0.31, 0.31, 0.06, 12).rotateZ(Math.PI / 2), M.goldDark, 0.95 + k, 1.38, s * 0.68); } addCyl(f, 0.2, 0.16, 0.3, M.hide, 0.95, 1.62, 0, 10); return l; },
    r => { const l = walker(r, -0.6, 0.3, M.monk, 'bare'); addCyl(r, 0.17, 0.13, 0.32, M.hide, -0.42, 0.42, 0.66, 10); addCyl(r, 0.15, 0.15, 0.03, M.water, -0.42, 0.72, 0.66, 10); return l; }),
  'amchi-litter': () => train('amchi-litter',
    f => walker(f, 1.45, 0, M.monk, 'monk'),
    r => { for (const s of [-1, 1]) put(r, new THREE.CylinderGeometry(0.035, 0.035, 3.3, 7).rotateZ(Math.PI / 2), M.timber, 0, 1.0, s * 0.33); addBox(r, 1.9, 0.08, 0.62, M.canvas, 0, 0.98, 0); put(r, new THREE.SphereGeometry(0.2, 10, 8).scale(3, 0.8, 1.15), M.flagRed, -0.15, 1.12, 0); addSphere(r, 0.125, M.skin, 0.68, 1.18, 0, 10); addBox(r, 0.36, 0.1, 0.42, M.wool, 0.7, 1.04, 0);
      for (const x of [-0.8, 0.8]) for (const s of [-1, 1]) addCyl(r, 0.02, 0.02, 0.85, M.timber, x, 1, s * 0.33, 5); addBox(r, 1.8, 0.05, 0.8, M.blue, 0, 1.85, 0); addBox(r, 1.84, 0.12, 0.84, M.canvas, 0, 1.75, 0); return walker(r, -1.5, 0, M.monk, 'monk', 0.5); }),
  'fuel-basket-yak': () => train('fuel-basket-yak',
    f => { const l = yak(f, 1.1, 0, { coat: M.yakPale, saddle: M.ochre }); for (const s of [-1, 1]) { addCyl(f, 0.38, 0.27, 0.72, M.sack, 0.95, 1.0, s * 0.72, 12); put(f, new THREE.SphereGeometry(0.36, 10, 6).scale(1, 0.5, 1), M.tea, 0.95, 1.72, s * 0.72); } return l; },
    r => { const l = walker(r, -0.6, -0.25, M.chuba, 'bare'); addCyl(r, 0.28, 0.2, 0.55, M.sack, -0.88, 1.1, -0.25, 10); addCyl(r, 0.02, 0.02, 1.4, M.timber, -0.3, 0.1, 0.1, 5); return l; }),
  'pilgrim-yaks': () => train('pilgrim-yaks',
    f => { const l = yak(f, 1.35, 0, { saddle: M.ochre }); rider(f, 1.3, 1.72, 0, M.chubaBlue, 'fur'); rider(f, 0.85, 1.7, 0, M.chuba, 'bare'); return l; },
    r => { const l = yak(r, -1.75, 0, { saddle: M.green }); rider(r, -1.8, 1.72, 0, M.monk, 'monk'); rider(r, -2.25, 1.7, 0, M.chuba, 'fringe'); rope(r, -0.4, 1.1, 0.35, 1.2); return l; }),
  'hired-pony': () => train('hired-pony',
    f => { const l = pony(f, 0.9, 0, M.wool, M.green); rider(f, 0.82, 1.5, 0, M.chuba, 'fur'); return [...l, ...walker(f, 1.75, 0.55, M.chubaBlue, 'fringe')]; }),
  'timber-yaks': () => train('timber-yaks',
    f => { const l = yak(f, 1.2, 0, { saddle: M.flagRed }); return l; },
    r => { for (const s of [-1, 1]) { put(r, new THREE.CylinderGeometry(0.09, 0.11, 3.5, 8).rotateZ(Math.PI / 2 + 0.2), M.timber, -0.45, 0.72, s * 0.62); } for (const [x, y] of [[-1.7, 0.42], [-1.1, 0.55]]) put(r, new THREE.CylinderGeometry(0.06, 0.06, 1.4, 7).rotateX(Math.PI / 2), M.timberDark, x, y, 0);
      for (let i = 0; i < 4; i++) put(r, new THREE.CylinderGeometry(0.1, 0.1, 1.9, 8).rotateZ(Math.PI / 2 + 0.2), M.timber, -1.25, 0.66 + (i > 2 ? 0.18 : 0), -0.33 + (i % 3) * 0.33); return walker(r, -0.7, 1.05, M.chuba, 'bare'); }),
};

// ── Boats ───────────────────────────────────────────────────────────────────

/** Kowa: yak hides stretched over a light wooden frame, wider at the stern. Length runs along x. */
function coracle(g, x, y, z, s = 1) {
  const hull = new THREE.BoxGeometry(2.7, 0.75, 1.75, 4, 1, 4), p = hull.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = p.getY(i) < 0 ? 0.78 : 1; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k * (1 - 0.08 * p.getX(i))); }
  hull.computeVertexNormals(); put(g, hull.scale(s, s, s), M.hide, x, y + 0.38 * s, z);
  addBox(g, 2.4 * s, 0.03, 1.45 * s, M.timberDark, x, y + 0.755 * s, z);
  for (const e of [-1, 1]) { put(g, new THREE.CylinderGeometry(0.055 * s, 0.055 * s, 2.8 * s, 6).rotateZ(Math.PI / 2).rotateY(e * 0.07), M.timber, x, y + 0.8 * s, z + e * 0.88 * s); put(g, new THREE.CylinderGeometry(0.055 * s, 0.055 * s, (1.75 - e * 0.18) * s, 6).rotateX(Math.PI / 2), M.timber, x + e * 1.36 * s, y + 0.8 * s, z); }
  for (const k of [-0.6, 0, 0.6]) addBox(g, 0.09 * s, 0.05 * s, 1.6 * s, M.timber, x + k * s, y + 0.78 * s, z);
}

/** The long flat wooden river barge. */
function barge(g, x, y, z, s = 1) {
  slab(g, [[-3.6, 0.9], [-3.2, 0], [3.2, 0], [4.2, 1.2], [4, 1.25], [3, 0.9]].map(([a, b]) => [a * s, b * s]), 2.6 * s, M.timber, x, y, z + 1.3 * s);
  addBox(g, 6.4 * s, 0.06 * s, 2.2 * s, M.timberDark, x - 0.2 * s, y + 0.88 * s, z);
  for (const e of [-1, 1]) addBox(g, 6.9 * s, 0.3 * s, 0.12 * s, M.timber, x - 0.2 * s, y + 0.85 * s, z + e * 1.25 * s);
  addBox(g, 0.3 * s, 0.9 * s, 0.3 * s, M.red, x + 3.8 * s, y + 1 * s, z); addSphere(g, 0.2 * s, M.gold, x + 3.8 * s, y + 2 * s, z, 8);
}

const still = (g, legs) => { for (const l of legs) put(g, l.geometry, l.material, l.x, l.y, l.z); };
const lifted = (g, y, fn) => { const h = new THREE.Group(); fn(h); h.position.y = y; g.add(h); };

const BOATS = {
  'yak-hide-coracle'() {
    const g = named('yak-hide-coracle'); coracle(g, 0, 0, 0, 1); torso(g, -0.7, 0.95, 0, M.chuba, 'fringe'); addCyl(g, 0.24, 0.27, 0.25, M.chuba, -0.7, 0.75, 0, 10);
    for (const s of [-1, 1]) { // Oars, blade in the water.
      const oar = new THREE.Group(); addCyl(oar, 0.03, 0.03, 1.9, M.timber, 0, -0.95, 0, 6); addBox(oar, 0.24, 0.55, 0.04, M.timber, 0, -1.4, 0);
      oar.position.set(-0.3, 0.92, s * 1.05); oar.rotation.x = s * -1.1; g.add(oar);
    }
    put(g, new THREE.SphereGeometry(0.35, 8, 6).scale(1.2, 0.8, 1), M.wool, 0.55, 0.98, 0.3); put(g, new THREE.SphereGeometry(0.32, 8, 6).scale(1.1, 0.8, 1), M.sack, 0.65, 0.96, -0.35); return g;
  },
  'river-barge'() {
    const g = named('river-barge'); barge(g, 0, 0, 0, 1.15);
    lifted(g, 1.05, h => { still(h, yak(h, 0.9, -0.35)); packs(h, 0.9, -0.35, M.wool, M.flagRed); still(h, walker(h, -0.7, 0.6, M.chubaBlue, 'fur')); still(h, walker(h, -1.4, -0.5, M.monk, 'monk')); still(h, walker(h, -3, 0, M.chuba, 'fringe')); });
    put(g, new THREE.CylinderGeometry(0.05, 0.05, 5, 6).rotateZ(0.9), M.timber, -4.4, 1.6, 0.4);
    addCyl(g, 0.05, 0.07, 3.6, M.timber, 2.8, 1, 0, 6); flagLine(g, [2.8, 4.5, 0], [-3.4, 2.1, 1.3], 0.4, 0.3); return g;
  },
};

/** The street lamp: a butter-lamp lantern on a painted post, with a few flags. Same height as Edo's Tōrō. */
function butterLampPost() {
  const g = named('butter-lamp-post');
  addBox(g, 0.75, 0.3, 0.75, M.stone); addBox(g, 0.5, 0.25, 0.5, M.white, 0, 0.3, 0); addCyl(g, 0.09, 0.12, 1.5, M.red, 0, 0.55, 0, 8); addBox(g, 0.55, 0.1, 0.55, M.timber, 0, 2.05, 0);
  addBox(g, 0.36, 0.42, 0.36, M.glow, 0, 2.15, 0); for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) addBox(g, 0.06, 0.44, 0.06, M.red, x * 0.2, 2.14, z * 0.2);
  addBox(g, 0.62, 0.08, 0.62, M.maroon, 0, 2.57, 0); put(g, new THREE.ConeGeometry(0.46, 0.3, 4).rotateY(Math.PI / 4), M.gold, 0, 2.8, 0); addSphere(g, 0.07, M.gold, 0, 3, 0, 8); return g;
}

// ── Export ──────────────────────────────────────────────────────────────────

/** Bakes transforms and merges the plain meshes of each group by material, so a model costs one draw call per colour. */
function optimise(root) {
  root.updateMatrixWorld(true);
  const joints = [root, ...root.children.filter(c => c.name === 'joint-horse')];
  const out = new THREE.Group(); out.name = root.name;
  for (const joint of joints) {
    const target = joint === root ? out : named(joint.name), byMaterial = new Map();
    const visit = node => {
      if (node !== joint && node.name === 'joint-horse') return;
      if (node.isMesh) {
        if (node.geometry.morphAttributes.position) target.add(node.clone());
        else {
          const geo = (node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()).applyMatrix4(node.matrixWorld);
          for (const key of Object.keys(geo.attributes)) if (key !== 'position' && key !== 'normal') geo.deleteAttribute(key);
          if (!byMaterial.has(node.material)) byMaterial.set(node.material, []);
          byMaterial.get(node.material).push(geo);
        }
      }
      node.children.forEach(visit);
    };
    visit(joint);
    for (const [material, list] of byMaterial) target.add(new THREE.Mesh(mergeVertices(mergeGeometries(list), 1e-3), material));
    if (target !== out) out.add(target);
  }
  return out;
}

const only = process.argv.slice(2), sizes = [];
for (const [id, build] of Object.entries({ ...HOMES, ...CIVIC, ...ZONES, ...VEHICLES, ...BOATS, 'butter-lamp-post': butterLampPost })) {
  if (only.length && !only.includes(id)) continue;
  const model = optimise(build()), box = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  let triangles = 0; model.traverse(o => { if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
  await exportGLB(model, path.join(OUT, `${id}.glb`));
  sizes.push(`${id.padEnd(26)} ${box.toArray().map(n => n.toFixed(1)).join(' × ').padEnd(20)} ${triangles} triangles`);
}
console.log(sizes.join('\n'));
