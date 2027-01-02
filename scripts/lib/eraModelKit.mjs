/**
 * Shapes shared by the DLC eras in scripts/eras: roofs, walls, trees, people, animals and carts.
 *
 * Buildings are authored at CELL units per lot cell with their front to +Z. Vehicles and boats are in metres with their
 * nose to +X. Whatever leads a vehicle hangs from `joint-horse`, wheels hang from `axle-<n>`, and legs carry the shape
 * keys `walk0`…`walk7` that the game plays as the vehicle travels (see client/src/world/DLCVehicleJoints.ts).
 */
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, mat, addBox, addCyl, addCone, addSphere } from './dlcModelKit.mjs';

export { THREE, mat, addBox, addCyl, addCone, addSphere, addGableRoof, exportGLB } from './dlcModelKit.mjs';

export const CELL = 5.6;
const WALK_FRAMES = 8;
const JOINT = /^(joint-horse|axle-\d+)$/;

/** Colours that every era needs. An era spreads these and adds its own. */
export const COMMON = {
  timber: mat(0x8a5a34, { roughness: 0.88 }),
  timberDark: mat(0x4a2f1f, { roughness: 0.9 }),
  stone: mat(0x9a948a, { roughness: 0.96 }),
  stoneDark: mat(0x6b665f, { roughness: 0.97 }),
  paving: mat(0xb3aa9b, { roughness: 0.95 }),
  earth: mat(0xb08d62, { roughness: 0.98 }),
  grass: mat(0x7f9a4e, { roughness: 0.97 }),
  water: mat(0x3f8fa8, { roughness: 0.2, metalness: 0.1 }),
  leaf: mat(0x5d8a3c, { roughness: 0.95 }),
  leafDark: mat(0x3f6b35, { roughness: 0.95 }),
  leafPale: mat(0x8fae56, { roughness: 0.95 }),
  thatch: mat(0xc09a55, { roughness: 0.99 }),
  sack: mat(0xc0a274, { roughness: 0.97 }),
  gold: mat(0xe3ab35, { roughness: 0.38, metalness: 0.35 }),
  iron: mat(0x55565a, { roughness: 0.6, metalness: 0.4 }),
  black: mat(0x231e1c, { roughness: 0.92 }),
  white: mat(0xf3eee2, { roughness: 0.93 }),
  red: mat(0xb5322a, { roughness: 0.88 }),
  blue: mat(0x2f5f9f, { roughness: 0.88 }),
  green: mat(0x3a7d4e, { roughness: 0.88 }),
  yellow: mat(0xe6b93a, { roughness: 0.88 }),
  clay: mat(0xb5653f, { roughness: 0.94 }),
  glow: mat(0xffd98a, { roughness: 0.6, emissive: 0xffa838, emissiveIntensity: 1.1 }),
  hoof: mat(0x1c1817, { roughness: 0.9 }),
  horn: mat(0xd6cbb0, { roughness: 0.6 }),
};

// ── Basics ──────────────────────────────────────────────────────────────────

export const named = name => { const g = new THREE.Group(); g.name = name; return g; };

export function put(g, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

/** Runs `build` in a group of its own, placed and turned as one. */
export function at(g, x, y, z, turn, build, scale = 1) {
  const h = new THREE.Group();
  build(h);
  h.position.set(x, y, z);
  h.rotation.y = turn;
  h.scale.setScalar(scale);
  g.add(h);
  return h;
}

export const base = (g, cw, cd, material = COMMON.paving, h = 0.3) => addBox(g, cw * CELL, h, cd * CELL, material);

/** Calls `fn(x, i)` for n places evenly spread over `span`, centred on 0. */
export function spread(n, span, fn) {
  for (let i = 0; i < n; i++) fn(n === 1 ? 0 : (i / (n - 1) - 0.5) * span, i);
}

/** Calls `fn(sx, sz, i)` for the four corners. */
export const corners = fn => [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([sx, sz], i) => fn(sx, sz, i));

/** A block whose walls lean in by `lean` on every side. */
export function frustum(g, w, h, d, lean, material, x = 0, y = 0, z = 0) {
  const geo = new THREE.BoxGeometry(w, h, d), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
    p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * lean);
    p.setZ(i, p.getZ(i) - Math.sign(p.getZ(i)) * lean);
  }
  geo.computeVertexNormals();
  return put(g, geo, material, x, y + h / 2, z);
}

/** An upright polygon in x/y, `depth` thick, with its front at z. */
export function slab(g, points, depth, material, x = 0, y = 0, z = 0) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, b)));
  return put(g, new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), material, x, y, z - depth);
}

/** A turned solid from [radius, height] pairs. */
export const lathe = (g, profile, material, x = 0, y = 0, z = 0, segs = 18) =>
  put(g, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), segs), material, x, y, z);

export const dome = (g, r, material, x = 0, y = 0, z = 0, tall = 1, segs = 18) =>
  put(g, new THREE.SphereGeometry(r, segs, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, tall, 1), material, x, y, z);

export const rod = (g, r, len, material, x, y, z, axis = 'x', segs = 8) =>
  put(g, axis === 'x' ? new THREE.CylinderGeometry(r, r, len, segs).rotateZ(Math.PI / 2) : new THREE.CylinderGeometry(r, r, len, segs).rotateX(Math.PI / 2), material, x, y, z);

/** A half-round hood or vault along x, `r` wide to each side and high. */
export const vault = (g, r, len, material, x, y, z, tall = 1) =>
  put(g, new THREE.CylinderGeometry(r, r, len, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, tall, 1), material, x, y, z);

/** A straight bar between two points. */
export function bar(g, a, b, r, material, segs = 6) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), along = B.clone().sub(A);
  const mesh = put(g, new THREE.CylinderGeometry(r, r, along.length(), segs), material, ...A.clone().add(B).multiplyScalar(0.5).toArray());
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
  return mesh;
}

/** Steps that climb towards -Z, `n` high, with the lowest one furthest forward. */
export function steps(g, x, y, z, w, n, material = COMMON.paving, run = 0.32, rise = 0.2) {
  for (let i = 0; i < n; i++) addBox(g, w, rise * (n - i), run, material, x, y, z + i * run);
}

// ── Roofs ───────────────────────────────────────────────────────────────────

/**
 * A hipped roof. `sag` above 1 hollows the slope, `lift` raises the corners as a share of the height, and `ridge` is half
 * the ridge's length (0 makes a pyramid).
 */
export function hipRoof(g, w, h, d, material, x, y, z, { sag = 1, lift = 0, ridge = Math.max(0.05, (w - d) / 2 + d * 0.12), cap = null } = {}) {
  const RINGS = sag === 1 ? 1 : 5, SIDE = lift ? 6 : 1, pos = [], idx = [];
  for (let r = 0; r <= RINGS; r++) {
    const t = r / RINGS, hw = w / 2 + (ridge - w / 2) * t, hd = d / 2 * (1 - t) + 0.05 * t, up = h * t ** sag;
    for (let s = 0; s < 4; s++) for (let i = 0; i < SIDE; i++) {
      const u = i / SIDE * 2 - 1, raise = h * lift * Math.abs(u) ** 4 * (1 - t) ** 2;
      const [px, pz] = [[u * hw, hd], [hw, -u * hd], [-u * hw, -hd], [-hw, u * hd]][s];
      pos.push(px, up + raise, pz);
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
  put(g, flat, material, x, y, z);
  if (cap) addBox(g, ridge * 2 + 0.3, Math.max(0.16, h * 0.1), 0.24, cap, x, y + h - 0.06, z);
}

/** A gable roof with its ridge along x, or along z when `turn` is set. */
export function gable(g, w, h, d, material, x, y, z, turn = false) {
  const span = turn ? w : d, len = turn ? d : w;
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape([[-span / 2, 0], [span / 2, 0], [0, h]].map(p => new THREE.Vector2(...p))), { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2);
  if (!turn) geo.rotateY(Math.PI / 2);
  return put(g, geo, material, x, y, z);
}

/** A round roof of thatch with a drooping edge. */
export function thatchCone(g, r, h, material, x, y, z, segs = 16) {
  lathe(g, [[0, h], [r * 0.12, h * 0.94], [r * 0.6, h * 0.45], [r, 0], [r * 0.97, -h * 0.07], [r * 0.8, 0.02], [0, 0.02]].reverse(), material, x, y, z, segs);
}

// ── Walls ───────────────────────────────────────────────────────────────────

/** Hangs a child on one side of a block. `side`: 0 front, 1 right, 2 back, 3 left. */
function onSide(g, b, side, along, up, build) {
  const half = (side % 2 ? b.w : b.d) / 2, pivot = new THREE.Group();
  build(pivot, along, up, half);
  pivot.rotation.y = side * Math.PI / 2;
  pivot.position.set(b.x ?? 0, b.y ?? 0, b.z ?? 0);
  g.add(pivot);
}

/**
 * Rows of windows around a block { w, h, d, x, y, z }. `clear` keeps that much of the front's middle free for a door, on
 * the ground floor only.
 */
export function windows(g, b, { rows = 1, gap = 2.2, first = 0.9, rise = 2.6, win = [0.8, 1.1], pane = COMMON.black, frame = COMMON.timber, sides = [0, 1, 2, 3], clear = 1.4, bars = 0, arch = false } = {}) {
  for (const side of sides) {
    const span = (side % 2 ? b.d : b.w) - 0.8, n = Math.max(1, Math.floor(span / gap));
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
      const along = (i - (n - 1) / 2) * (span / n);
      if (side === 0 && r === 0 && Math.abs(along) < clear) continue;
      onSide(g, b, side, along, first + r * rise, (p, a, up, half) => {
        addBox(p, win[0] + 0.22, win[1] + 0.22, 0.12, frame, a, up - 0.11, half);
        addBox(p, win[0], win[1], 0.14, pane, a, up, half + 0.02);
        if (arch) put(p, new THREE.CylinderGeometry(win[0] / 2 + 0.1, win[0] / 2 + 0.1, 0.12, 12).rotateX(Math.PI / 2), frame, a, up + win[1], half);
        for (let k = 1; k <= bars; k++) addBox(p, 0.05, win[1], 0.06, frame, a - win[0] / 2 + k * win[0] / (bars + 1), up, half + 0.09);
      });
    }
  }
}

/** A framed door on a block's front, or on another side. */
export function doorway(g, b, w = 1.3, h = 2.2, { leaf = COMMON.timberDark, frame = COMMON.timber, along = 0, side = 0, trapeze = 0 } = {}) {
  onSide(g, b, side, along, 0, (p, a, _up, half) => {
    slab(p, [[-w / 2 - 0.2, 0], [w / 2 + 0.2, 0], [w / 2 + 0.2 - trapeze, h + 0.2], [-w / 2 - 0.2 + trapeze, h + 0.2]], 0.16, frame, a, 0, half + 0.09);
    slab(p, [[-w / 2, 0], [w / 2, 0], [w / 2 - trapeze, h], [-w / 2 + trapeze, h]], 0.08, leaf, a, 0, half + 0.14);
  });
}

/** A row of posts across x with a beam on top. */
export function porch(g, x, y, z, w, h, n, material, beam = material, r = 0.16, round = true) {
  spread(n, w - r * 3, px => round ? addCyl(g, r, r * 1.1, h, material, x + px, y, z, 9) : addBox(g, r * 2, h, r * 2, material, x + px, y, z));
  addBox(g, w, 0.28, r * 2.6, beam, x, y + h, z);
}

/** A wall round a yard with a gap for the gate at the front. */
export function yardWall(g, w, d, { x = 0, y = 0.3, z = 0, h = 1.8, gate = 2.6, t = 0.4, wall = COMMON.white, cap = COMMON.clay, posts = true } = {}) {
  const part = (len, px, pz, along) => {
    if (len <= 0) return;
    addBox(g, along ? len : t, h, along ? t : len, wall, x + px, y, z + pz);
    if (cap) addBox(g, along ? len : t + 0.24, 0.2, along ? t + 0.24 : len, cap, x + px, y + h, z + pz);
  };
  part(w, 0, -d / 2 + t / 2, true);
  for (const s of [-1, 1]) {
    part(d, s * (w / 2 - t / 2), 0, false);
    part((w - gate) / 2, s * (gate + (w - gate) / 2) / 2, d / 2 - t / 2, true);
    if (posts && gate) addBox(g, t + 0.2, h + 0.7, t + 0.2, wall, x + s * (gate / 2 + 0.1), y, z + d / 2 - t / 2);
  }
}

/** A solid stepped pyramid with `n` tiers. Returns the height of its top. */
export function tiers(g, n, w0, d0, w1, d1, h, material, { x = 0, y = 0, z = 0, lean = 0.12, trim = null } = {}) {
  const rise = h / n;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1), w = w0 + (w1 - w0) * t, d = d0 + (d1 - d0) * t;
    frustum(g, w, rise, d, rise * lean, material, x, y + i * rise, z);
    if (trim) addBox(g, w - rise * lean * 2 + 0.14, rise * 0.16, d - rise * lean * 2 + 0.14, trim, x, y + (i + 1) * rise - rise * 0.16, z);
  }
  return y + h;
}

/** A steep flight up the front of a pyramid from z0 (foot) to z1 (head), with side ramps. */
export function stair(g, x, y, z0, z1, w, h, material, ramp = null, n = Math.max(6, Math.round(h / 0.38))) {
  for (let i = 0; i < n; i++) {
    const z = z0 + (z1 - z0) * (i + 0.5) / n;
    addBox(g, w, h * (i + 1) / n, Math.abs(z1 - z0) / n + 0.01, material, x, y, z);
  }
  if (ramp) for (const s of [-1, 1]) {
    const side = new THREE.Shape([[0, 0], [z0 - z1, 0], [0, h + 0.3]].map(p => new THREE.Vector2(...p)));
    put(g, new THREE.ExtrudeGeometry(side, { depth: 0.45, bevelEnabled: false }).rotateY(-Math.PI / 2), ramp, x + s * (w / 2 + 0.2) + 0.225, y, z1);
  }
}

// ── Plants and small things ─────────────────────────────────────────────────

export function tree(g, x, y, z, s = 1, kind = 'round', leaf = COMMON.leaf, trunk = COMMON.timberDark) {
  const blob = (r, a, b, c, sy = 0.85, sx = 1) => put(g, new THREE.IcosahedronGeometry(r * s, 1).scale(sx, sy, sx), leaf, x + a * s, y + b * s, z + c * s);
  if (kind === 'palm') {
    for (let i = 0; i < 4; i++) addCyl(g, 0.1 * s, 0.13 * s, 0.95 * s, trunk, x + i * i * 0.03 * s, y + i * 0.92 * s, z, 7);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2, frond = new THREE.BoxGeometry(1.7 * s, 0.05 * s, 0.34 * s, 3, 1, 1), p = frond.attributes.position;
      for (let k = 0; k < p.count; k++) { const t = p.getX(k) / (1.7 * s) + 0.5; p.setY(k, p.getY(k) + (0.35 * t - 0.95 * t * t) * s); p.setZ(k, p.getZ(k) * (1.15 - t)); }
      frond.translate(0.85 * s, 0, 0).computeVertexNormals();
      put(g, frond, leaf, x + 0.27 * s, y + 3.75 * s, z).rotation.y = a;
    }
    return;
  }
  if (kind === 'pine') {
    addCyl(g, 0.1 * s, 0.17 * s, 2.4 * s, trunk, x, y, z, 6);
    for (const [a, b, c, r] of [[-0.45, 1.8, 0.1, 0.75], [0.5, 2.25, -0.1, 0.7], [0, 2.75, 0, 0.65]]) blob(r, a, b, c, 0.32, 1.25);
    return;
  }
  if (kind === 'conifer') {
    addCyl(g, 0.1 * s, 0.17 * s, 0.9 * s, trunk, x, y, z, 6);
    for (let i = 0; i < 3; i++) addCone(g, (0.95 - i * 0.24) * s, 1.4 * s, leaf, x, y + (0.7 + i * 0.8) * s, z, 8);
    return;
  }
  if (kind === 'flat') { // Acacias and old spreading figs.
    addCyl(g, 0.09 * s, 0.17 * s, 1.9 * s, trunk, x, y, z, 6);
    for (const [a, c] of [[0.6, 0.2], [-0.55, 0.3], [0, -0.6]]) bar(g, [x, y + 1.3 * s, z], [x + a * s, y + 2.2 * s, z + c * s], 0.06 * s, trunk);
    for (const [a, b, c, r] of [[0, 2.45, 0, 1.2], [0.8, 2.25, 0.3, 0.8], [-0.75, 2.3, -0.3, 0.8]]) blob(r, a, b, c, 0.3, 1.1);
    return;
  }
  if (kind === 'bamboo') {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.12 * Math.sqrt(i) * s * 1.6, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, h = (2.6 + (i % 3) * 0.5) * s;
      addCyl(g, 0.035 * s, 0.045 * s, h, COMMON.leafPale, px, y, pz, 5);
      for (const k of [0.6, 0.8, 1]) put(g, new THREE.IcosahedronGeometry(0.3 * s, 0).scale(1, 0.55, 1), leaf, px + Math.cos(a + k * 5) * 0.12 * s, y + h * k, pz + Math.sin(a + k * 5) * 0.12 * s);
    }
    return;
  }
  addCyl(g, 0.1 * s, 0.17 * s, 1.5 * s, trunk, x, y, z, 6);
  for (const [a, b, c, r] of [[0, 2.3, 0, 1], [0.6, 1.9, 0.3, 0.72], [-0.6, 1.95, -0.2, 0.75], [0, 1.85, -0.6, 0.65]]) blob(r, a, b, c);
}

export function sacks(g, x, y, z, n = 5, material = COMMON.sack) {
  for (let i = 0; i < n; i++) put(g, new THREE.SphereGeometry(0.34, 8, 6).scale(1.15, 0.8, 0.9), material, x + (i % 3) * 0.62 + (i > 2 ? 0.3 : 0), y + 0.25 + (i > 2 ? 0.42 : 0), z);
}

export function jar(g, x, y, z, s = 1, material = COMMON.clay) {
  lathe(g, [[0, 0], [0.2, 0], [0.36, 0.32], [0.34, 0.58], [0.17, 0.78], [0.22, 0.9], [0.15, 0.9], [0, 0.6]].map(([r, h]) => [r * s, h * s]), material, x, y, z, 12);
}

export function stall(g, x, y, z, cloth, goods, turn = 0) {
  at(g, x, y, z, turn, s => {
    corners((a, b) => addBox(s, 0.08, b > 0 ? 1.7 : 2, 0.08, COMMON.timberDark, a * 0.95, 0, b * 0.65));
    put(s, new THREE.BoxGeometry(2.2, 0.07, 1.7).rotateX(0.2), cloth, 0, 1.9, 0);
    addBox(s, 1.9, 0.7, 0.9, COMMON.timber, 0, 0, 0.1);
    goods.forEach((m, i) => put(s, new THREE.SphereGeometry(0.21, 8, 6).scale(1, 0.75, 1.3), m, (i - (goods.length - 1) / 2) * 0.45, 0.78, 0.1));
  });
}

/** A pole with a flag or a long banner. */
export function flag(g, x, y, z, h, cloth, { w = 1, tall = 0.7, pole = COMMON.timberDark, tip = COMMON.gold } = {}) {
  addCyl(g, 0.05, 0.07, h, pole, x, y, z, 6);
  addBox(g, w, tall, 0.04, cloth, x + w / 2, y + h - tall - 0.1, z);
  if (tip) addSphere(g, 0.1, tip, x, y + h + 0.05, z, 6);
}

export function pond(g, x, y, z, w, d, rim = COMMON.stone) {
  addBox(g, w + 0.5, 0.3, d + 0.5, rim, x, y, z);
  addBox(g, w, 0.06, d, COMMON.water, x, y + 0.27, z);
}

/** A timber jetty that runs out along +Z. */
export function jetty(g, x, z0, z1, w = 2.6, y = 0.7, deck = COMMON.timber) {
  addBox(g, w, 0.22, z1 - z0, deck, x, y, (z0 + z1) / 2);
  for (const s of [-1, 1]) spread(3, z1 - z0 - 0.6, dz => addCyl(g, 0.12, 0.14, y + 0.7, COMMON.timberDark, x + s * (w / 2 - 0.15), 0, (z0 + z1) / 2 + dz, 6));
}

// ── Legs ────────────────────────────────────────────────────────────────────

/** A leg to be posed by the walk: `phase` is its place in the stride, `reach` its swing and `lift` how high the foot goes. */
const leg = (legs, geometry, material, x, y, z, phase, reach = 0.42, lift = 0.1) => legs.push({ geometry, material, x, y, z, phase, reach, lift });
const shank = (r0, r1, len) => new THREE.CylinderGeometry(r0, r1, len, 7).translate(0, -len / 2, 0);
const plain = geometry => {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const key of Object.keys(geo.attributes)) if (key !== 'position' && key !== 'normal') geo.deleteAttribute(key);
  return geo;
};

/** Bakes legs into one mesh per material, standing at rest, with a shape key for every frame of the stride. */
export function addLegs(g, legs) {
  const pose = (l, angle, up) => plain(l.geometry).applyMatrix4(new THREE.Matrix4().makeTranslation(l.x, l.y + up, l.z).multiply(new THREE.Matrix4().makeRotationZ(angle)));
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

/** Legs that never walk, for the people and animals of a building or a boat. */
export const still = (g, legs) => { for (const l of legs) put(g, l.geometry, l.material, l.x, l.y, l.z); };

// ── People ──────────────────────────────────────────────────────────────────

/** Hats, each drawn on a head whose centre is at (x, y, z). */
export const HATS = {
  hair: m => (g, x, y, z) => put(g, new THREE.SphereGeometry(0.138, 8, 6), m, x - 0.02, y + 0.03, z),
  bun: m => (g, x, y, z) => { put(g, new THREE.SphereGeometry(0.138, 8, 6), m, x - 0.02, y + 0.03, z); addSphere(g, 0.06, m, x - 0.03, y + 0.19, z, 6); },
  cone: m => (g, x, y, z) => addCone(g, 0.33, 0.2, m, x, y + 0.06, z, 14),
  cap: m => (g, x, y, z) => { addCyl(g, 0.12, 0.14, 0.13, m, x, y + 0.05, z, 10); addBox(g, 0.05, 0.05, 0.62, m, x - 0.1, y + 0.1, z); },
  turban: m => (g, x, y, z) => { put(g, new THREE.TorusGeometry(0.115, 0.065, 7, 12).rotateX(Math.PI / 2), m, x, y + 0.08, z); addSphere(g, 0.11, m, x, y + 0.11, z, 8); },
  plume: (band, feather) => (g, x, y, z) => { addCyl(g, 0.14, 0.135, 0.08, band, x, y + 0.04, z, 10); for (let i = -2; i <= 2; i++) { const f = put(g, new THREE.BoxGeometry(0.03, 0.4, 0.08).translate(0, 0.2, 0), feather, x - 0.05, y + 0.1, z); f.rotation.x = i * 0.32; } },
  helmet: m => (g, x, y, z) => { dome(g, 0.155, m, x, y + 0.02, z, 1.1, 10); addCone(g, 0.03, 0.16, m, x, y + 0.17, z, 6); },
};

/** Upper body and head, with the belt at y. */
export function torso(g, x, y, z, { robe, skin, sash = robe, hat = null, bare = false }) {
  const chest = bare ? skin : robe;
  put(g, new THREE.CylinderGeometry(0.17, 0.23, 0.6, 10), chest, x, y + 0.28, z);
  addCyl(g, 0.235, 0.24, 0.08, sash, x, y, z, 10);
  addSphere(g, 0.125, skin, x, y + 0.72, z, 10);
  for (const s of [-1, 1]) put(g, new THREE.CylinderGeometry(0.055, 0.07, 0.5, 7).rotateX(s * -0.25).rotateZ(0.5), chest, x + 0.12, y + 0.28, z + s * 0.25);
  hat?.(g, x, y + 0.72, z);
}

/** A person on foot. `skirt` is how far the robe hangs below the belt. Returns the legs. */
export function person(g, x, z, look, phase = 0) {
  const { robe, skin, legs: hose = skin, shoes = COMMON.timberDark, skirt = 0.5 } = look;
  torso(g, x, 0.98, z, look);
  put(g, new THREE.CylinderGeometry(0.23, 0.23 + skirt * 0.14, skirt, 10), robe, x, 1.0 - skirt / 2, z);
  const legs = [];
  for (const [s, p] of [[1, 0], [-1, 0.5]]) {
    leg(legs, shank(0.085, 0.07, 0.62), hose, x, 0.68, z + s * 0.11, phase + p, 0.45, 0.05);
    leg(legs, new THREE.BoxGeometry(0.25, 0.08, 0.12).translate(0.05, -0.64, 0), shoes, x, 0.68, z + s * 0.11, phase + p, 0.45, 0.05);
  }
  return legs;
}

/** Someone astride, with the belt at y. */
export function rider(g, x, y, z, look, wide = 0.28) {
  torso(g, x, y, z, look);
  for (const s of [-1, 1]) {
    put(g, new THREE.CylinderGeometry(0.1, 0.085, 0.55, 7).rotateZ(0.7).rotateX(s * -0.35), look.robe, x + 0.15, y - 0.12, z + s * wide);
    put(g, new THREE.CylinderGeometry(0.07, 0.06, 0.42, 7), look.legs ?? look.skin, x + 0.3, y - 0.48, z + s * (wide + 0.1));
    addBox(g, 0.24, 0.08, 0.11, look.shoes ?? COMMON.timberDark, x + 0.35, y - 0.75, z + s * (wide + 0.1));
  }
}

/** Someone sitting on a seat at y, facing +X. */
export function sitter(g, x, y, z, look) {
  torso(g, x, y + 0.08, z, look);
  for (const s of [-1, 1]) {
    rod(g, 0.09, 0.42, look.robe, x + 0.22, y + 0.06, z + s * 0.11);
    addCyl(g, 0.06, 0.07, 0.4, look.legs ?? look.skin, x + 0.42, y - 0.34, z + s * 0.11, 7);
  }
}

// ── Animals ─────────────────────────────────────────────────────────────────

const ball = (g, r, [sx, sy, sz], m, x, y, z) => put(g, new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz), m, x, y, z);

/** A horse, or with `long` ears a mule or donkey (`s` sets its size). The back is at 1.34 × s. */
export function horse(g, x, z, { coat, mane = COMMON.black, cloth = null, trim = COMMON.gold, long = false, s = 1 }) {
  const legs = [];
  at(g, x, 0, z, 0, h => {
    ball(h, 0.34, [1.9, 0.95, 0.88], coat, 0, 1.05, 0);
    ball(h, 0.33, [1, 1.05, 0.9], coat, -0.45, 1.08, 0);
    put(h, new THREE.CylinderGeometry(0.13, 0.24, 0.75, 9), coat, 0.72, 1.38, 0).rotation.z = -0.6;
    put(h, new THREE.BoxGeometry(0.12, long ? 0.6 : 0.8, 0.08), mane, 0.6, 1.5, 0).rotation.z = -0.6;
    put(h, new THREE.CylinderGeometry(0.085, 0.15, 0.55, 9), coat, 1.13, 1.56, 0).rotation.z = 4.23;
    for (const k of [-1, 1]) addCone(h, 0.045, long ? 0.32 : 0.15, coat, 0.95, 1.7, k * 0.08, 6);
    put(h, new THREE.SphereGeometry(0.12, 8, 8).scale(long ? 0.4 : 0.7, long ? 2.3 : 2.9, long ? 0.4 : 0.8), mane, -0.76, 0.9, 0);
    if (cloth) {
      addBox(h, 0.75, 0.05, 0.66, cloth, -0.05, 1.34, 0);
      for (const k of [-1, 1]) { addBox(h, 0.7, 0.42, 0.04, cloth, -0.05, 0.95, k * 0.31); addBox(h, 0.7, 0.06, 0.05, trim, -0.05, 0.95, k * 0.315); }
    }
  }, s);
  for (const [lx, lz, p] of [[0.45, 0.15, 0], [0.45, -0.15, 0.5], [-0.5, 0.15, 0.75], [-0.5, -0.15, 0.25]]) {
    leg(legs, shank(0.1, 0.055, 0.84).scale(s, s, s), coat, x + lx * s, 0.92 * s, z + lz * s, p, 0.42, 0.08);
    leg(legs, new THREE.CylinderGeometry(0.06, 0.08, 0.1, 7).translate(0, -0.87, 0).scale(s, s, s), COMMON.hoof, x + lx * s, 0.92 * s, z + lz * s, p, 0.42, 0.08);
  }
  return legs;
}

/** An ox. `hump` makes a zebu, and `horns` is 'up' (zebu), 'back' (water buffalo) or 'wide' (sanga cattle). */
export function ox(g, x, z, { coat, hump = false, horns = 'up', cloth = null, collar = null }) {
  ball(g, 0.42, [1.95, 0.95, 0.85], coat, x - 0.05, 1.05, z);
  ball(g, 0.34, [1, 1.05, 0.85], coat, x + 0.55, 1.16, z);
  if (hump) ball(g, 0.2, [1.1, 1.1, 0.75], coat, x + 0.5, 1.5, z);
  put(g, new THREE.CylinderGeometry(0.17, 0.27, 0.55, 9), coat, x + 0.9, 1.26, z).rotation.z = -1.05;
  if (hump) addBox(g, 0.4, 0.34, 0.06, coat, x + 0.86, 0.78, z); // dewlap
  put(g, new THREE.CylinderGeometry(0.1, 0.16, 0.46, 9), coat, x + 1.27, 1.26, z).rotation.z = 4.35;
  const curve = { up: [[0, 0, 0.08], [0.02, 0.12, 0.2], [0.06, 0.34, 0.2], [0.04, 0.5, 0.13]], back: [[0, 0, 0.1], [-0.08, 0.05, 0.3], [-0.3, 0.12, 0.4], [-0.5, 0.2, 0.3]], wide: [[0, 0, 0.08], [0.02, 0.1, 0.32], [0.04, 0.4, 0.5], [0.02, 0.78, 0.42]] }[horns];
  for (const s of [-1, 1]) {
    put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve.map(([a, b, c]) => new THREE.Vector3(a, b, s * c))), 9, 0.04, 6), horns === 'back' ? COMMON.hoof : COMMON.horn, x + 1.12, 1.4, z);
    addBox(g, 0.1, 0.07, 0.22, coat, x + 1.1, 1.26, z + s * 0.24);
  }
  addCyl(g, 0.025, 0.035, 0.7, coat, x - 0.88, 0.5, z, 5);
  addSphere(g, 0.07, COMMON.hoof, x - 0.88, 0.5, z, 6);
  if (cloth) { addBox(g, 0.95, 0.05, 0.72, cloth, x - 0.1, 1.43, z); for (const s of [-1, 1]) addBox(g, 0.9, 0.4, 0.04, cloth, x - 0.1, 1.02, z + s * 0.36); }
  if (collar) put(g, new THREE.TorusGeometry(0.27, 0.05, 6, 14).rotateY(Math.PI / 2).rotateZ(0.35), collar, x + 0.72, 1.2, z);
  const legs = [];
  for (const [lx, lz, p] of [[0.52, 0.2, 0], [0.52, -0.2, 0.5], [-0.62, 0.2, 0.75], [-0.62, -0.2, 0.25]]) {
    leg(legs, shank(0.12, 0.07, 0.78), coat, x + lx, 0.88, z + lz, p, 0.34, 0.06);
    leg(legs, new THREE.CylinderGeometry(0.075, 0.095, 0.1, 7).translate(0, -0.83, 0), COMMON.hoof, x + lx, 0.88, z + lz, p, 0.34, 0.06);
  }
  return legs;
}

/** A llama, its back at 1.12. */
export function llama(g, x, z, { coat, cloth = null }) {
  ball(g, 0.3, [1.6, 0.95, 0.85], coat, x, 0.9, z);
  put(g, new THREE.CylinderGeometry(0.1, 0.17, 0.75, 9), coat, x + 0.5, 1.28, z).rotation.z = -0.22;
  ball(g, 0.13, [1.45, 0.9, 0.85], coat, x + 0.66, 1.68, z);
  for (const s of [-1, 1]) addCone(g, 0.035, 0.18, coat, x + 0.57, 1.74, z + s * 0.06, 6);
  ball(g, 0.09, [1, 1.5, 1], coat, x - 0.5, 0.95, z);
  if (cloth) { addBox(g, 0.55, 0.05, 0.5, cloth, x - 0.02, 1.17, z); for (const s of [-1, 1]) put(g, new THREE.BoxGeometry(0.5, 0.36, 0.22), cloth, x - 0.02, 0.98, z + s * 0.34); }
  const legs = [];
  for (const [lx, lz, p] of [[0.32, 0.12, 0], [0.32, -0.12, 0.5], [-0.34, 0.12, 0.75], [-0.34, -0.12, 0.25]]) {
    leg(legs, shank(0.085, 0.045, 0.7), coat, x + lx, 0.76, z + lz, p, 0.4, 0.06);
    leg(legs, new THREE.BoxGeometry(0.12, 0.07, 0.09).translate(0.02, -0.72, 0), COMMON.hoof, x + lx, 0.76, z + lz, p, 0.4, 0.06);
  }
  return legs;
}

/** An Asian elephant, its back at 2.5. */
export function elephant(g, x, z, { skin, cloth = null, trim = COMMON.gold }) {
  ball(g, 0.85, [1.45, 0.98, 0.88], skin, x, 1.65, z);
  ball(g, 0.5, [0.95, 1.12, 0.92], skin, x + 1.38, 2.0, z);
  for (const s of [-1, 1]) {
    const ear = put(g, new THREE.SphereGeometry(0.42, 12, 8).scale(0.75, 1.05, 0.12), skin, x + 1.22, 1.88, z + s * 0.52);
    ear.rotation.y = s * -0.5;
    put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0.28, -0.2, 0.03], [0.6, -0.12, 0.04]].map(([a, b, c]) => new THREE.Vector3(a, b, s * c))), 8, 0.045, 6), COMMON.horn, x + 1.68, 1.72, z + s * 0.2);
  }
  put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0.24, -0.35, 0], [0.26, -0.95, 0], [0.38, -1.32, 0], [0.55, -1.3, 0]].map(p => new THREE.Vector3(...p))), 14, 0.13, 9), skin, x + 1.72, 1.85, z);
  addCyl(g, 0.03, 0.05, 1, skin, x - 1.22, 0.85, z, 5);
  if (cloth) {
    addBox(g, 1.35, 0.06, 1.1, cloth, x - 0.05, 2.45, z);
    for (const s of [-1, 1]) { addBox(g, 1.3, 1.05, 0.06, cloth, x - 0.05, 1.42, z + s * 0.76); addBox(g, 1.34, 0.12, 0.08, trim, x - 0.05, 1.38, z + s * 0.77); }
    put(g, new THREE.BoxGeometry(0.06, 0.62, 0.42).rotateZ(0.32), cloth, x + 1.76, 2.28, z);
  }
  const legs = [];
  for (const [lx, lz, p] of [[0.72, 0.38, 0], [0.72, -0.38, 0.5], [-0.72, 0.38, 0.75], [-0.72, -0.38, 0.25]]) {
    leg(legs, shank(0.27, 0.22, 1.3), skin, x + lx, 1.32, z + lz, p, 0.26, 0.05);
    leg(legs, new THREE.CylinderGeometry(0.23, 0.25, 0.08, 10).translate(0, -1.27, 0), COMMON.hoof, x + lx, 1.32, z + lz, p, 0.26, 0.05);
  }
  return legs;
}

// ── Vehicles ────────────────────────────────────────────────────────────────

/** A pair of wheels that rolls: `r` is the radius and `track` the distance between them. */
export function axle(g, n, x, r, track, { rim = COMMON.timberDark, spoke = COMMON.timber, spokes = 12, solid = false, z = 0 } = {}) {
  const a = named(`axle-${n}`);
  rod(a, 0.05, track + 0.24, rim, 0, 0, 0, 'z');
  for (const s of [-1, 1]) {
    const wz = s * track / 2;
    if (solid) {
      rod(a, r, 0.1, spoke, 0, 0, wz, 'z', 22);
      for (const k of [-0.45, 0.45]) addBox(a, 0.1, r * 1.5, 0.15, rim, k * r, -r * 0.75, wz);
    } else {
      put(a, new THREE.TorusGeometry(r - 0.05, 0.05, 6, 24).scale(1, 1, 1.2), rim, 0, 0, wz);
      for (let i = 0; i < spokes / 2; i++) put(a, new THREE.BoxGeometry(r * 1.88, 0.045, 0.05).rotateZ(i / spokes * Math.PI * 2), spoke, 0, 0, wz);
    }
    rod(a, 0.1, 0.2, rim, 0, 0, wz, 'z', 10);
  }
  a.position.set(x, r, z);
  g.add(a);
}

/** A flat bed with side rails, centred on x, its floor at y. */
export function bed(g, x, y, len, wide, { floor = COMMON.timber, rail = COMMON.timberDark, side = 0.35 } = {}) {
  addBox(g, len, 0.1, wide, floor, x, y - 0.1, 0);
  if (!side) return;
  for (const s of [-1, 1]) {
    addBox(g, len, 0.07, 0.06, rail, x, y + side, s * wide / 2);
    spread(Math.max(3, Math.round(len / 0.4)), len - 0.08, dx => addBox(g, 0.05, side, 0.05, rail, x + dx, y, s * wide / 2));
  }
}

/** Two shafts from the bed at (x0, y0) to the draught animal at (x1, y1). */
export const shafts = (g, x0, y0, x1, y1, apart = 0.4, material = COMMON.timber) => { for (const s of [-1, 1]) bar(g, [x0, y0, s * apart], [x1, y1, s * apart], 0.04, material); };

/** Two poles carried on shoulders, `len` long and `apart` from the middle, at height y. */
export const poles = (g, x, y, len, apart, material = COMMON.timber) => { for (const s of [-1, 1]) rod(g, 0.04, len, material, x, y, s * apart); };

/** A vehicle in two halves about a hitch at x = 0: `lead` goes ahead of it, `rear` behind. Each returns its legs. */
export function train(name, lead, rear) {
  const g = named(name), front = named('joint-horse');
  addLegs(front, lead(front) ?? []);
  g.add(front);
  if (rear) addLegs(g, rear(g) ?? []);
  return g;
}

/** A boat's hull along x with its waterline at y = 0. `rise` lifts the bow and stern. */
export function hull(g, len, beam, depth, material, { x = 0, y = 0, z = 0, rise = 0.6, bow = 0.15, stern = 0.15, flat = 0.55, rim = COMMON.timberDark } = {}) {
  const N = 14, geo = new THREE.BoxGeometry(len, depth, beam, N, 1, 2), p = geo.attributes.position;
  const width = t => { const end = t > 0 ? bow : stern; return end + (1 - end) * (1 - Math.abs(t) ** 2.4); };
  const lift = t => rise * Math.abs(t) ** 2.6;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / (len / 2), low = p.getY(i) < 0;
    p.setZ(i, p.getZ(i) * width(t) * (low ? flat : 1));
    p.setY(i, p.getY(i) + lift(t) * (low ? 0.75 : 1));
    if (low) p.setX(i, p.getX(i) * 0.9);
  }
  geo.computeVertexNormals();
  put(g, geo, material, x, y + depth * 0.2, z);
  for (const s of [-1, 1]) for (let i = 0; i < N; i++) {
    const end = k => { const t = k / N * 2 - 1; return [x + t * len / 2, y + depth * 0.7 + lift(t), z + s * beam / 2 * width(t)]; };
    bar(g, end(i), end(i + 1), 0.05 + beam * 0.012, rim, 5);
  }
}

/** A model builder for a lot of cw × cd cells, on ground of the given material. */
export const lot = (cw, cd, build, ground = COMMON.paving, h = 0.3) => name => { const g = named(name); base(g, cw, cd, ground, h); build(g); return g; };

/**
 * A two-wheeled cart behind an animal. `animal(front)` draws it with its middle near x = 1.15 and returns its legs, and
 * `load(rear, x, y)` fills the bed, whose middle is x and whose floor is y. `beside` is someone walking along.
 */
export const drawn = ({ animal, load, r = 0.62, len = 2, wide = 1.15, wheel = {}, side = 0.35, beside = null, shaft = 0.4 }) => name => train(name,
  f => { const legs = animal(f); shafts(f, -0.15, r + 0.18, 1.6, 1.0, shaft); return legs; },
  rear => {
    const x = -len / 2 - 0.15, y = r + 0.24;
    axle(rear, 1, x, r, wide + 0.3, wheel);
    bed(rear, x, y, len, wide, { side });
    load?.(rear, x, y);
    return beside ? person(rear, -0.2, wide / 2 + 0.55, beside) : [];
  });

/** A chair or litter on poles. `bearers` are the looks of those in front, then of those behind. `body(rear, y)` is built about x = 0. */
export const carried = ({ bearers: [front, back = front], body, len = 4.2, apart = 0.36, pairs = true, y = 1.12, pole = COMMON.timber }) => name => {
  const ends = pairs ? [apart, -apart] : [0], x = len / 2 - 0.5;
  return train(name,
    f => ends.flatMap((z, i) => person(f, x, z, front, i * 0.5)),
    rear => { poles(rear, 0, y, len, pairs ? apart + 0.14 : 0.32, pole); body(rear, y); return ends.flatMap((z, i) => person(rear, -x, z, back, 0.25 + i * 0.5)); });
};

/** An animal that is ridden or carries a load, with whoever walks along. */
export const ridden = (animal, extra = null) => name => train(name, f => [...animal(f), ...(extra?.(f) ?? [])]);

// ── Finishing ───────────────────────────────────────────────────────────────

/** Bakes transforms and merges the plain meshes of each joint by material, so a model costs one draw call per colour. */
export function optimise(root) {
  root.updateMatrixWorld(true);
  const out = named(root.name);
  Object.assign(out.userData, root.userData);
  for (const joint of [root, ...root.children.filter(c => JOINT.test(c.name))]) {
    const target = joint === root ? out : named(joint.name), byMaterial = new Map(), inverse = joint.matrixWorld.clone().invert();
    target.position.copy(joint.position);
    const visit = node => {
      if (node !== joint && JOINT.test(node.name)) return;
      if (node.isMesh) {
        if (node.geometry.morphAttributes.position) target.add(node.clone());
        else {
          const geo = plain(node.geometry).applyMatrix4(node.matrixWorld).applyMatrix4(inverse);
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
