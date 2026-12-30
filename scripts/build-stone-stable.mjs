// Builds client/public/models/stone-stable/stone-stable.glb: the stable that eras of the ancient and medieval Near East
// keep in place of the red barn. A flat-roofed hall of limestone and lime plaster, with arched stalls that open under
// a reed awning towards the pasture, an upper room, and stairs to the roof.
//
// One mesh in metres with vertex colours, laid out as the barn is (see scripts/build-barn.mjs): the hall runs along X
// with its footprint centred on the origin at Y=0, the awning is on +Z and the gate faces -X.
//
// node scripts/build-stone-stable.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { writeGlb } from './lib-3ds.mjs';

const directory = new URL('../client/public/models/stone-stable/', import.meta.url);
/** The hall, as FarmModels.ts places it: its walls, and how far anything may reach past its middle. */
const L = 23.9, D = 12.52, WALL = 4.4, PARAPET = 0.7;
const REACH = { x: 13.68, back: 6.56, front: 10.76 };
const HX = L / 2 - 0.12, HZ = D / 2 - 0.12;

const PLASTER = '#d9c6a0', STONES = ['#cdb88f', '#c2ab80', '#d8c59e', '#b9a27a', '#cbb791'], VOUSSOIR = '#e0d0ac';
const ROOF = '#bda47b', TIMBER = '#6d4c31', PALE_TIMBER = '#8a6644', DARK = '#33271d', FLOOR = '#8d7550';
const REEDS = ['#b79a5b', '#a88a4d', '#c4a868', '#9b7f48'], HAY = ['#d2ae55', '#c49d45', '#dcbd6c'], CLAY = '#a9623d', WATER = '#5b8488';

let seed = 7;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a, b) => a + (b - a) * random();
const pick = list => list[Math.floor(random() * list.length)];

const position = [], normal = [], color = [];
const tint = new THREE.Color(), at = new THREE.Vector3(), out = new THREE.Vector3();
/** Adds a part, flat shaded. `shade` varies its colour, and stone near the ground is a little darker. */
function add(geometry, paint, { shade = 0.05, keep } = {}) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.computeVertexNormals();
  const p = flat.getAttribute('position'), n = flat.getAttribute('normal');
  const light = 1 + between(-shade, shade);
  for (let i = 0; i < p.count; i += 3) {
    out.fromBufferAttribute(n, i);
    if (keep && !keep(out)) continue;
    for (let k = i; k < i + 3; k++) {
      at.fromBufferAttribute(p, k);
      position.push(at.x, at.y, at.z);
      normal.push(n.getX(k), n.getY(k), n.getZ(k));
      const l = light * (0.84 + 0.16 * Math.min(1, Math.max(0, at.y) / 1.6));
      tint.set(paint);
      color.push(tint.r * l, tint.g * l, tint.b * l);
    }
  }
}
const seen = n => n.y > -0.9;
/** A box standing on `y`. */
const box = (w, h, d, x, y, z, paint, options = {}) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (options.lean) g.rotateZ(options.lean);
  if (options.turn) g.rotateY(options.turn);
  add(g.translate(x, y + h / 2, z), paint, { keep: options.whole ? undefined : seen, ...options });
};
/** A pole from one point to another. */
const pole = (from, to, r0, r1, paint, sides = 6) => {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), way = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, way.length(), sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()));
  add(g.translate(...a.add(b).multiplyScalar(0.5).toArray()), paint, { shade: 0.1 });
};
const jar = (x, y, z, s, paint = CLAY) => add(new THREE.LatheGeometry(
  [[0.02, 0], [0.2, 0.02], [0.36, 0.35], [0.34, 0.6], [0.16, 0.8], [0.2, 0.92], [0.1, 0.9], [0.02, 0.7]].map(([r, h]) => new THREE.Vector2(r * s, h * s)), 9)
  .translate(x, y, z), paint, { shade: 0.12 });

/** Walls, each in its own plane: `u` runs along it, `v` up, and `face` turns that to the model. */
const SIDES = {
  front: g => g.translate(0, 0, HZ), back: g => g.rotateY(Math.PI).translate(0, 0, -HZ),
  gate: g => g.rotateY(-Math.PI / 2).translate(-HX, 0, 0), stairs: g => g.rotateY(Math.PI / 2).translate(HX, 0, 0),
};
const THICK = 0.6;
/** An arch `w` wide springing at `v`, standing on `base`; `segments` round its head. */
const archPath = (path, u, base, w, v, segments = 10) => {
  path.moveTo(u - w / 2, base);
  path.lineTo(u + w / 2, base);
  for (let i = 0; i <= segments; i++) {
    const a = i / segments * Math.PI;
    path.lineTo(u + Math.cos(a) * w / 2, v + Math.sin(a) * w / 2);
  }
  path.closePath();
  return path;
};
const inArch = ({ u, base, w, v }, x, y, room) => y > base - room && Math.abs(x - u) < w / 2 + room
  && (y < v || Math.hypot(x - u, y - v) < w / 2 + room);

function wall(side, width, openings) {
  const face = SIDES[side];
  const shape = new THREE.Shape([[-width / 2, 0], [width / 2, 0], [width / 2, WALL], [-width / 2, WALL]].map(p => new THREE.Vector2(...p)));
  for (const o of openings) shape.holes.push(archPath(new THREE.Path(), o.u, o.base, o.w, o.v));
  add(face(new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false }).translate(0, 0, -THICK)), PLASTER, { shade: 0 });

  // Stone shows at the foot of the wall and at its corners, and where the plaster has fallen away.
  const COURSE = 0.46, courses = Math.floor(WALL / COURSE);
  const bare = Array.from({ length: Math.round(width / 6) }, () => ({ u: between(-width / 2, width / 2), v: between(1.4, 3.6), r: between(0.7, 1.3) }));
  for (let row = 0; row < courses; row++) {
    for (let u = -width / 2; u < width / 2 - 0.05;) {
      let w = between(0.75, 1.35);
      if (width / 2 - u - w < 0.6) w = width / 2 - u;
      const x = u + w / 2, y = row * COURSE;
      const corner = Math.min(x + width / 2, width / 2 - x) < (row % 2 ? 0.55 : 0.95);
      const fallen = bare.some(b => Math.hypot((x - b.u) * 0.7, y + 0.2 - b.v) < b.r * 0.75);
      const clear = [u, x, u + w].every(e => [y, y + COURSE].every(h => !openings.some(o => inArch(o, e, h, 0.34))));
      if (clear && (row < 2 || corner || fallen)) {
        const proud = between(0.05, 0.12);
        const g = new THREE.BoxGeometry(w - 0.05, COURSE - 0.05, proud).translate(x, y + COURSE / 2, proud / 2);
        add(face(g.toNonIndexed()), pick(STONES), { shade: 0.06 });
      }
      u += w;
    }
  }
  for (const o of openings) {
    // Dressed stones round the head and down the sides.
    const stones = o.w > 1.5 ? 11 : 5, r = o.w / 2;
    for (let i = 0; i < stones; i++) {
      const a0 = i / stones * Math.PI + 0.02, a1 = (i + 1) / stones * Math.PI - 0.02, deep = i === (stones - 1) / 2 ? 0.44 : 0.32;
      const s = new THREE.Shape([[r, a0], [r + deep, a0], [r + deep, a1], [r, a1]].map(([q, a]) => new THREE.Vector2(o.u + Math.cos(a) * q, o.v + Math.sin(a) * q)));
      add(face(new THREE.ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: false })), VOUSSOIR, { shade: 0.07 });
    }
    const jambs = Math.max(1, Math.round((o.v - o.base) / 0.48)), h = (o.v - o.base) / jambs;
    for (let i = 0; i < jambs; i++) for (const s of [-1, 1]) {
      const w = i % 2 ? 0.3 : 0.4;
      add(face(new THREE.BoxGeometry(w, h - 0.04, 0.13).translate(o.u + s * (r + w / 2), o.base + (i + 0.5) * h, 0.065).toNonIndexed()), VOUSSOIR, { shade: 0.07 });
    }
  }
}

const bays = [-8.8, -4.4, 0, 4.4, 8.8].map(u => ({ u, base: 0, w: 2.8, v: 1.75 }));
const slit = u => ({ u, base: 2.6, w: 0.7, v: 3.15 });
const gate = { u: 0, base: 0, w: 3.4, v: 1.9 };
wall('front', HX * 2, bays);
wall('back', HX * 2, [-9, -4.5, 0, 4.5, 9].map(slit));
wall('gate', HZ * 2, [gate, slit(-4), slit(4)]);
wall('stairs', HZ * 2, []);

// Behind the arches: a floor, a dark back wall and a partition between stalls.
box(L - 1.5, 0.06, 4.4, 0, 0, HZ - 2.7, FLOOR, { shade: 0 });
box(L - 1.5, WALL - 0.5, 0.1, 0, 0.05, HZ - 4.4, DARK, { shade: 0 });
for (const x of [-11, -6.6, -2.2, 2.2, 6.6, 11]) box(0.35, WALL - 0.6, 3.8, x, 0.05, HZ - 2.5, '#7d684a', { shade: 0.03 });
for (const { u } of bays) {
  box(2.6, 0.12, 2.6, u, 0.05, HZ - 2.2, pick(HAY), { turn: between(-0.05, 0.05) });
  // A bar across the stall, hung low enough to look over.
  pole([u - 1.4, 1.0, HZ - 0.35], [u + 1.4, 1.05, HZ - 0.35], 0.07, 0.06, PALE_TIMBER, 5);
}
// Shutters set into the slits, behind the plane of the wall.
for (const u of [-9, -4.5, 0, 4.5, 9]) box(0.7, 1.0, 0.08, u, 2.6, -HZ + 0.32, DARK, { shade: 0 });
for (const z of [-4, 4]) box(0.08, 1.0, 0.7, -HX + 0.32, 2.6, z, DARK, { shade: 0 });
// The gate: two leaves of planks with ledges and a ring.
box(0.1, 3.7, 3.4, -HX + 0.5, 0, 0, DARK, { shade: 0 });
for (let i = 0; i < 8; i++) {
  const z = -1.48 + i * 0.423, top = 1.9 + Math.sqrt(Math.max(0, 1.7 ** 2 - (Math.abs(z) + 0.15) ** 2));
  box(0.12, top - 0.06, 0.4, -HX + 0.36, 0.04, z, i % 2 ? TIMBER : PALE_TIMBER, { shade: 0.12 });
}
for (const y of [0.55, 1.75]) for (const s of [-1, 1]) box(0.1, 0.2, 1.5, -HX + 0.27, y, s * 0.82, TIMBER);

// The roof: beaten earth inside a parapet, on beams whose ends show below it.
box(L - 0.6, 0.3, D - 0.6, 0, WALL - 0.12, 0, ROOF, { shade: 0 });
for (const s of [-1, 1]) {
  box(L - 0.1, PARAPET, 0.5, 0, WALL, s * (HZ - 0.22), PLASTER, { shade: 0.02 });
  box(0.5, PARAPET, D - 1.2, s * (HX - 0.22), WALL, 0, PLASTER, { shade: 0.02 });
  for (let x = -HX + 0.1; x < HX; x += 1.58) {
    const w = Math.min(1.52, HX - x);
    box(w, 0.13, 0.62, x + w / 2, WALL + PARAPET, s * (HZ - 0.22), pick(STONES));
  }
  for (let z = -HZ + 0.6; z < HZ - 0.7; z += 1.5) {
    const w = Math.min(1.44, HZ - 0.6 - z);
    box(0.62, 0.13, w, s * (HX - 0.22), WALL + PARAPET, z + w / 2, pick(STONES));
  }
}
for (let x = -11; x <= 11; x += 1.1) pole([x, 4.15, -HZ + 0.1], [x, 4.13, -REACH.back + 0.03], 0.11, 0.1, TIMBER);
for (let z = -5; z <= 5; z += 1.25) pole([-HX + 0.1, 4.15, z], [-HX - 0.55, 4.13, z], 0.11, 0.1, TIMBER);

// The upper room, at the far end from the gate.
const UP = { x: 7.6, z: -1.6, w: 7, d: 6.4, y: WALL + 0.15, h: 2.9 };
const upTop = UP.y + UP.h;
box(UP.w, UP.h, UP.d, UP.x, UP.y, UP.z, PLASTER, { shade: 0.01 });
box(UP.w + 0.3, 0.16, UP.d + 0.3, UP.x, upTop, UP.z, pick(STONES));
box(UP.w - 0.5, 0.05, UP.d - 0.5, UP.x, upTop + 0.16, UP.z, ROOF);
for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < 6; i++) {
  const long = i % 2 ? [0.95, 0.5] : [0.5, 0.95];
  box(long[0], 0.44, long[1], UP.x + sx * (UP.w / 2 + 0.06 - long[0] / 2), UP.y + i * 0.48, UP.z + sz * (UP.d / 2 + 0.06 - long[1] / 2), pick(STONES), { shade: 0.06 });
}
const upFront = UP.z + UP.d / 2, upSide = UP.x - UP.w / 2;
for (const x of [UP.x - 1.9, UP.x + 1.9]) {
  box(0.95, 1.05, 0.1, x, UP.y + 1.05, upFront, DARK, { shade: 0 });
  box(1.35, 0.2, 0.2, x, UP.y + 2.1, upFront + 0.03, TIMBER);
  box(1.35, 0.14, 0.26, x, UP.y + 0.9, upFront + 0.05, VOUSSOIR);
  for (const o of [-0.25, 0, 0.25]) box(0.07, 1.05, 0.08, x + o, UP.y + 1.05, upFront + 0.05, PALE_TIMBER);
}
box(0.12, 2.0, 1.15, upSide, UP.y, UP.z + 0.6, PALE_TIMBER);
box(0.22, 0.24, 1.7, upSide - 0.03, UP.y + 2, UP.z + 0.6, TIMBER);
for (let x = UP.x - 2.8; x <= UP.x + 2.8; x += 0.93) pole([x, upTop - 0.3, upFront - 0.1], [x, upTop - 0.31, upFront + 0.4], 0.09, 0.08, TIMBER);

// Things kept on the roof: a stone roller to firm the earth, jars, and fodder drying.
const roof = WALL + 0.18;
add(new THREE.CylinderGeometry(0.3, 0.3, 1.3, 10).rotateZ(Math.PI / 2).rotateY(0.5).translate(1.4, roof + 0.3, 3.4), STONES[2]);
jar(3.2, roof, -3.6, 0.95); jar(3.3, roof, -2.7, 0.75, '#b87a50'); jar(2.5, roof, -3.3, 0.7);
for (let i = 0; i < 9; i++) {
  add(new THREE.CylinderGeometry(0.16, 0.3, 1.5, 6).rotateZ(Math.PI / 2 + between(-0.08, 0.08)).rotateY(between(-0.25, 0.25))
    .translate(-6.8 + (i % 3) * 1.35, roof + 0.25 + (i > 5 ? 0.4 : 0), -2.6 + Math.floor(i / 3) % 2 * 0.75 + (i > 5 ? 0.35 : 0)), pick(HAY), { shade: 0.1 });
}

// Stairs up the far end, on solid stone.
const STEPS = 14, run = (D - 3.4) / STEPS, rise = WALL / STEPS;
for (let i = 0; i < STEPS; i++) box(REACH.x - HX - 0.05, rise * (i + 1), run + 0.01, (HX + REACH.x - 0.05) / 2, 0, HZ - 0.6 - run * (i + 0.5), pick(STONES), { shade: 0.04 });
box(REACH.x - HX - 0.05, WALL, 1.7, (HX + REACH.x - 0.05) / 2, 0, HZ - 0.6 - run * STEPS - 0.85, STONES[0]);

// The awning: forked posts, two beams, rafters, and reeds laid down the slope with ragged ends.
const eave = 10.1, high = 3.95, low = 3.0, slope = (low - high) / (eave - HZ);
const over = z => high + slope * (z - HZ);
for (const x of [-11.2, -6.7, -2.2, 2.2, 6.7, 11.2]) {
  const sway = between(-0.1, 0.1);
  pole([x + sway, 0, eave - 0.35], [x, over(eave - 0.35) - 0.2, eave - 0.35], 0.17, 0.12, TIMBER, 7);
  for (const s of [-1, 1]) pole([x, over(eave) - 0.8, eave - 0.35], [x + s * 0.6, over(eave - 0.35) - 0.2, eave - 0.35], 0.07, 0.06, TIMBER, 5);
  box(0.5, 0.2, 0.5, x + sway, 0, eave - 0.35, pick(STONES));
}
pole([-11.75, over(eave - 0.35) - 0.12, eave - 0.35], [11.75, over(eave - 0.35) - 0.12, eave - 0.35], 0.12, 0.11, TIMBER);
for (let x = -11.4; x <= 11.41; x += 1.52) pole([x, over(HZ) - 0.06, HZ - 0.05], [x + between(-0.05, 0.05), over(eave + 0.1) - 0.04, eave + 0.1], 0.07, 0.06, PALE_TIMBER, 5);
for (let x = -11.85; x < 11.8;) {
  const w = between(0.13, 0.24), end = eave + between(0.05, 0.6), length = Math.hypot(end - HZ, slope * (end - HZ));
  const g = new THREE.BoxGeometry(w, 0.09, length).rotateX(-Math.atan(slope)).translate(x + w / 2, (over(HZ) + over(end)) / 2 + between(0.05, 0.14), (HZ + end) / 2);
  add(g, pick(REEDS), { shade: 0.12 });
  x += w * 0.96;
}
// Withies hold the reeds down.
for (const z of [HZ + 0.9, HZ + 2.4, eave - 0.2]) pole([-11.8, over(z) + 0.18, z], [11.8, over(z) + 0.18, z], 0.045, 0.045, TIMBER, 4);

// Mangers between the arches, full of fodder; a water trough; jars and a heap of hay by the wall.
for (const x of [-6.6, -2.2, 2.2, 6.6]) {
  const z = HZ + 0.62;
  box(1.3, 0.62, 0.72, x, 0, z, pick(STONES));
  box(1.42, 0.14, 0.84, x, 0.6, z, VOUSSOIR);
  add(new THREE.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 0.45, 0.6).translate(x, 0.73, z), pick(HAY));
}
const TROUGH = { x: 4.4, z: 8.6 };
box(3, 0.5, 1, TROUGH.x, 0, TROUGH.z, STONES[3]);
for (const s of [-1, 1]) {
  box(3, 0.2, 0.16, TROUGH.x, 0.5, TROUGH.z + s * 0.42, VOUSSOIR);
  box(0.16, 0.2, 0.68, TROUGH.x + s * 1.42, 0.5, TROUGH.z, VOUSSOIR);
}
box(2.7, 0.1, 0.68, TROUGH.x, 0.5, TROUGH.z, WATER, { shade: 0 });
add(new THREE.SphereGeometry(1.15, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.15, 0.95, 0.85).translate(-10.4, 0, 8.1), HAY[0]);
add(new THREE.SphereGeometry(0.75, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(-9.1, 0, 8.6), HAY[1]);
jar(10.9, 0, HZ + 0.65, 1.15); jar(11.5, 0, HZ + 1.35, 0.9, '#b87a50'); jar(10.3, 0, HZ + 0.55, 0.8);

// Vertices that match are shared.
const ids = new Map(), index = [], packed = { position: [], normal: [], color: [] };
for (let i = 0; i < position.length; i += 3) {
  const v = [position, normal, color].map(list => list.slice(i, i + 3));
  const key = v.map((list, k) => list.map(n => n.toFixed(k ? 2 : 3)).join()).join('|');
  let id = ids.get(key);
  if (id === undefined) {
    ids.set(key, id = ids.size);
    packed.position.push(...v[0]); packed.normal.push(...v[1]); packed.color.push(...v[2].map(n => Math.min(1, n)));
  }
  index.push(id);
}
const { min, max } = new THREE.Box3().setFromArray(packed.position);
assert.ok(Math.abs(min.y) < 0.01, 'The stable stands on the ground');
assert.ok(-min.x <= REACH.x && max.x <= REACH.x && -min.z <= REACH.back && max.z <= REACH.front,
  `The stable keeps to the barn's plot: ${JSON.stringify([min, max])}`);
const glb = writeGlb('CityZen scripts/build-stone-stable.mjs', 'stone-stable', [{
  name: 'stone-stable',
  attributes: { POSITION: new Float32Array(packed.position), NORMAL: new Float32Array(packed.normal), COLOR_0: new Float32Array(packed.color) },
  index: ids.size > 65535 ? new Uint32Array(index) : new Uint16Array(index),
}]);
await fs.mkdir(directory, { recursive: true });
await fs.writeFile(new URL('stone-stable.glb', directory), glb);
console.log(JSON.stringify({ bytes: glb.length, triangles: index.length / 3, vertices: ids.size, min: min.toArray(), max: max.toArray() }));
