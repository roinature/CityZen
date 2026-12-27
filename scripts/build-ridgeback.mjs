// Ridgeback 1200: an original V-twin cruiser, modelled entirely in code.
// Sculpted in metres (+X forward, Y up, +Z the rider's right), then centred, grounded and scaled to unit length.
// Run: node scripts/build-ridgeback.mjs
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptEncoder } from 'meshoptimizer';

const OUT = 'client/public/models/ridgeback';
const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const FRONT = { x: .82, y: .33, r: .33, w: .13 }, REAR = { x: -.80, y: .325, r: .325, w: .19 };

const MATERIALS = {
  'ridgeback-paint': [0x9a3412, .26, .45], 'ridgeback-cream': [0xe9dcc0, .4, .1],
  'ridgeback-black': [0x17181a, .42, .45], 'ridgeback-chrome': [0xd8dcdf, .16, .95],
  'ridgeback-alloy': [0x8d9297, .36, .85], 'ridgeback-gold': [0xb98a3c, .28, .9],
  'ridgeback-leather': [0x7a4a28, .72, 0], 'ridgeback-grip': [0x1b1a19, .9, 0],
  'ridgeback-headlight': [0xf4f7f8, .08, .1], 'ridgeback-taillight': [0xb3130f, .25, .05], 'ridgeback-amber': [0xe07a12, .3, .05],
  'ridgeback-tyre': [0x141414, .92, 0], 'ridgeback-rim': [0x2b2d30, .34, .8], 'ridgeback-disc': [0xa9adb0, .3, .9],
};
const parts = new Map(Object.keys(MATERIALS).map(k => [k, []]));
/** Files a piece under its material. Edges sharper than `crease` radians stay crisp. */
function put(material, geometry, crease = .6) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
  parts.get(`ridgeback-${material}`).push(toCreasedNormals(g, crease));
}
/** Turns a closed skin the right way out: its enclosed volume must be positive. */
function outward(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, p = g.attributes.position, a = V(0, 0), b = V(0, 0), c = V(0, 0);
  let volume = 0;
  for (let i = 0; i < p.count; i += 3) volume += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2)));
  if (volume < 0) for (let i = 0; i < p.count; i += 3) { b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); p.setXYZ(i + 1, c.x, c.y, c.z); p.setXYZ(i + 2, b.x, b.y, b.z); }
  return g;
}
const both = fn => { fn(1); fn(-1); };

/** A cylinder (or cone) between two points. */
function rod(m, a, b, r, r2 = r, seg = 12) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  put(m, g.translate(...a.clone().add(b).multiplyScalar(.5).toArray()));
}
const tube = (m, points, r, steps = 24, seg = 10) =>
  put(m, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'centripetal'), steps, r, seg));
const ball = (m, at, r, sx = 1, sy = 1, sz = 1) => put(m, new THREE.SphereGeometry(r, 12, 7).scale(sx, sy, sz).translate(at.x, at.y, at.z), 1.2);
/** A plate drawn in the XY plane, bevelled, centred at depth z and optionally turned about its own origin. */
function plate(m, outline, depth, z, bevel = .004, holes = []) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(.0005, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 });
  put(m, g.translate(0, 0, z - depth / 2 + bevel));
}
/** Superellipse sections skinned along X: { x, y, up, down, w, n } with n the squareness (2 is round). */
function loft(m, sections, seg = 36, crease = .75) {
  const pos = [], idx = [];
  const curve = k => new THREE.CatmullRomCurve3(sections.map((s, i) => V(i, s[k], 0)), false, 'catmullrom', .5);
  const curves = Object.fromEntries(['x', 'y', 'up', 'down', 'w', 'n'].map(k => [k, curve(k)]));
  const rows = (sections.length - 1) * 3;
  for (let i = 0; i <= rows; i++) {
    const s = Object.fromEntries(Object.entries(curves).map(([k, c]) => [k, c.getPoint(i / rows).y]));
    for (let j = 0; j < seg; j++) {
      const a = j / seg * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a), e = 2 / s.n;
      pos.push(s.x, s.y + Math.sign(q) * Math.abs(q) ** e * (q > 0 ? s.up : s.down), Math.sign(c) * Math.abs(c) ** e * s.w);
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg;
    idx.push(a, b, a + seg, b, b + seg, a + seg);
  }
  for (const [row, flip] of [[0, true], [rows, false]]) {
    const c = pos.length / 3, first = row * seg;
    let y = 0; for (let j = 0; j < seg; j++) y += pos[(first + j) * 3 + 1] / seg;
    pos.push(pos[first * 3], y, 0);
    for (let j = 0; j < seg; j++) idx.push(...(flip ? [c, first + (j + 1) % seg, first + j] : [c, first + j, first + (j + 1) % seg]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  put(m, outward(g), crease);
}
/** A mudguard: a crowned channel swept round an axle between two angles (degrees, 0 ahead, 90 up). */
function fender(m, axle, radius, width, from, to, skirt = .05) {
  const outer = [], n = 12;
  for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1; outer.push([radius + .022 * (1 - t * t) - (Math.abs(t) > .8 ? skirt * (Math.abs(t) - .8) / .2 : 0), t * width / 2]); }
  const ring = [...outer, ...outer.map(([r, z]) => [r - .006, z * .95]).reverse()];
  const pos = [], idx = [], steps = 28, k = ring.length;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, a = THREE.MathUtils.degToRad(from + (to - from) * t);
    const taper = 1 - .45 * Math.max(0, Math.abs(t * 2 - 1) - .8) / .2;
    for (const [r, z] of ring) pos.push(axle.x + Math.cos(a) * r, axle.y + Math.sin(a) * r, z * taper);
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < k; j++) { const a = i * k + j, b = i * k + (j + 1) % k; idx.push(a, a + k, b, b, a + k, b + k); }
  for (const [row, flip] of [[0, false], [steps, true]]) for (let j = 0; j < k / 2 - 1; j++) {
    const a = row * k + j, b = a + 1, c = row * k + k - 1 - j, d = c - 1;
    idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); put(m, outward(g), .9);
}
const lathe = (m, profile, x, y, z = 0, seg = 40, crease = .6) =>
  put(m, outward(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg)).rotateX(Math.PI / 2).translate(x, y, z), crease);

// ── Wheels: chunky blocks on a round carcass, five split-spoke cast rims, discs ──────────────────────
for (const w of [FRONT, REAR]) {
  const h = w.w / 2, rim = w.r - (w === FRONT ? .088 : .105), tread = [];
  for (let i = 0; i <= 14; i++) { const a = -1.45 + 2.9 * i / 14; tread.push([rim + .005 + (w.r - rim - .011) * Math.cos(a) ** .62, h * Math.sin(a)]); }
  lathe('tyre', [[rim - .008, -h * .72], ...tread, [rim - .008, h * .72], [rim - .008, -h * .72]], w.x, w.y, 0, 56, 1);
  const blocks = w === FRONT ? 44 : 38;
  for (let i = 0; i < blocks; i++) for (const side of [-1, 1]) {
    const a = (i + (side > 0 ? .5 : 0)) / blocks * 2 * Math.PI;
    const g = new THREE.BoxGeometry(.022, w.r * 4.3 / blocks, h * .62);
    g.rotateY(side * -.42).translate(w.r - .0165, 0, side * h * .40).rotateZ(a).translate(w.x, w.y, 0);
    put('tyre', g);
  }
  lathe('rim', [[rim - .022, -h * .74], [rim + .006, -h * .78], [rim + .006, -h * .68], [rim - .014, -h * .5], [rim - .014, h * .5], [rim + .006, h * .68], [rim + .006, h * .78], [rim - .022, h * .74], [rim - .03, 0], [rim - .022, -h * .74]], w.x, w.y, 0, 48);
  lathe('rim', [[0, -h * .7], [.036, -h * .7], [.046, -h * .4], [.046, h * .4], [.036, h * .7], [0, h * .7]], w.x, w.y, 0, 24);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    const a = i / 5 * 2 * Math.PI + .3, spoke = new THREE.CylinderGeometry(.011, .017, rim - .055, 8);
    spoke.scale(1, 1, 1.5).rotateZ(s * .17).translate(-s * .012 - s * (rim - .05) * .085, (rim + .012) / 2 + .008, 0).rotateZ(a).translate(w.x, w.y, 0);
    put('rim', spoke);
  }
  for (const side of w === FRONT ? [-1, 1] : [1]) {
    const z = side * h * .86, R = w === FRONT ? .150 : .135, disc = new THREE.Shape(); disc.absarc(0, 0, R, 0, 2 * Math.PI);
    const hole = new THREE.Path(); hole.absarc(0, 0, R - .042, 0, 2 * Math.PI, true); disc.holes.push(hole);
    for (let i = 0; i < 20; i++) { const a = i / 20 * 2 * Math.PI, r = R - (i % 2 ? .014 : .028), p = new THREE.Path(); p.setFromPoints(Array.from({ length: 6 }, (_, j) => new THREE.Vector2(Math.cos(a) * r + .0048 * Math.cos(-j * Math.PI / 3), Math.sin(a) * r + .0048 * Math.sin(-j * Math.PI / 3)))); disc.holes.push(p); }
    put('disc', new THREE.ExtrudeGeometry(disc, { depth: .005, bevelEnabled: false, curveSegments: 20 }).translate(w.x, w.y, z - .0025));
    for (let i = 0; i < 5; i++) { const a = i / 5 * 2 * Math.PI; put('disc', new THREE.BoxGeometry(R - .06, .012, .005).translate((R - .06) / 2 + .03, 0, 0).rotateZ(a).translate(w.x, w.y, z)); }
  }
}
// Belt pulley on the left of the back wheel.
lathe('rim', [[.03, -.012], [.112, -.012], [.112, .012], [.03, .012], [.03, -.012]], REAR.x, REAR.y, -.088, 36);

// ── Fork, yokes, bars ───────────────────────────────────────────────────────────────────────────────
const axleF = V(FRONT.x, FRONT.y), headTop = V(.455, .955), rake = headTop.clone().sub(axleF).normalize();
const along = d => axleF.clone().addScaledVector(rake, d), L = headTop.distanceTo(axleF), square = V(rake.y, -rake.x);
both(s => {
  const z = s * .108, at = d => along(d).setZ(z);
  rod('gold', at(-.02), at(.30), .0205, .0205, 18);
  rod('black', at(.27), at(L + .02), .029, .029, 18);
  rod('alloy', at(.262), at(.285), .033, .033, 18);
  rod('alloy', at(L + .018), at(L + .034), .022, .019, 14);
  ball('black', at(-.004), .027, 1, 1.2, .8);
  // Radial caliper behind the leg.
  const c = at(.135).addScaledVector(square, -.055);
  put('gold', new THREE.CapsuleGeometry(.024, .055, 4, 10).rotateZ(.55 + Math.PI / 6).translate(c.x, c.y, s * .078));
  rod('black', at(.10), at(.10).addScaledVector(square, -.045), .010);
  tube('black', [c.clone().setZ(s * .085), at(.30).addScaledVector(square, -.05), at(.5).addScaledVector(square, -.045), at(L - .02).setZ(s * .06)], .0045, 12, 5);
});
rod('chrome', along(0).setZ(-.13), along(0).setZ(.13), .014, .014, 14);
for (const d of [L - .015, L - .19]) {
  const c = along(d), g = new THREE.BoxGeometry(.075, .032, .275, 1, 1, 1);
  put('black', g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), rake)).translate(c.x, c.y, 0));
}
rod('black', along(L - .2).addScaledVector(square, -.045), along(L).addScaledVector(square, -.045), .034, .034, 18);
both(s => rod('alloy', along(L).setZ(s * .04).addScaledVector(square, -.01), V(.42, 1.035, s * .04), .015));
const GRIP = V(.262, 1.045, .40);
tube('black', [V(.275, 1.045, -.355), V(.345, 1.052, -.25), V(.405, 1.05, -.13), V(.42, 1.045, 0), V(.405, 1.05, .13), V(.345, 1.052, .25), V(.275, 1.045, .355)], .0128, 30, 8);
both(s => {
  const a = V(.302, 1.049, s * .315), b = V(.215, 1.040, s * .462), dir = b.clone().sub(a).normalize();
  rod('grip', a, b, .0178, .0178, 14);
  for (let i = 1; i < 9; i++) { const p = a.clone().addScaledVector(dir, i * .019); rod('grip', p, p.clone().addScaledVector(dir, .007), .0198, .0198, 14); }
  rod('alloy', b, b.clone().addScaledVector(dir, .014), .0205, .016, 14);
  const sw = a.clone().addScaledVector(dir, -.028); ball('black', sw, .026, 1.1, 1, 1.2);
  // Lever, reservoir and a bar-end mirror hung below the grip line.
  tube('alloy', [sw.clone().add(V(.035, 0, 0)), a.clone().add(V(.062, -.004, s * .03)), b.clone().add(V(.062, -.006, 0))], .0062, 12, 7);
  put('black', new THREE.CylinderGeometry(.019, .017, .03, 14).translate(sw.x + .03, sw.y + .032, sw.z - s * .015));
  const m = b.clone().add(V(.02, .062, s * .05));
  tube('black', [b.clone().addScaledVector(dir, .008), b.clone().add(V(.012, .02, s * .035)), m], .0055, 8, 7);
  put('black', new THREE.CylinderGeometry(.046, .040, .014, 28).rotateZ(Math.PI / 2).rotateY(s * .22).translate(m.x, m.y, m.z), .5);
  put('chrome', new THREE.CylinderGeometry(.041, .041, .002, 28).rotateZ(Math.PI / 2).rotateY(s * .22).translate(m.x - .008, m.y, m.z), .5);
  const t = along(L - .12).setZ(s * .165); ball('amber', t, .018, 1.3, .8, .8); rod('black', along(L - .12).setZ(s * .13), t, .007);
});
// Single clock on the yoke.
put('black', new THREE.CylinderGeometry(.043, .036, .04, 28).rotateZ(.55).translate(.452, 1.085, 0));
put('cream', new THREE.CylinderGeometry(.036, .036, .003, 28).rotateZ(.55).translate(.441, 1.103, 0));

// ── Headlight in a small pointed cowl ───────────────────────────────────────────────────────────────
loft('paint', [
  { x: .505, y: .895, up: .115, down: .085, w: .112, n: 2.6 }, { x: .56, y: .890, up: .112, down: .085, w: .115, n: 2.7 },
  { x: .61, y: .880, up: .094, down: .076, w: .104, n: 2.8 }, { x: .640, y: .874, up: .076, down: .066, w: .092, n: 3 },
], 40);
loft('black', [{ x: .632, y: .874, up: .066, down: .058, w: .084, n: 3 }, { x: .640, y: .874, up: .066, down: .058, w: .084, n: 3 }, { x: .648, y: .873, up: .062, down: .054, w: .080, n: 3 }], 36);
loft('headlight', [{ x: .640, y: .873, up: .054, down: .047, w: .072, n: 3 }, { x: .653, y: .873, up: .051, down: .044, w: .069, n: 3 }, { x: .660, y: .873, up: .034, down: .030, w: .050, n: 2.6 }], 36, 1.2);
put('chrome', new THREE.BoxGeometry(.006, .007, .135).translate(.659, .873, 0));

// ── Tank: a high shoulder falling to a narrow tail, sharp spine, cream flash and ridge badge ────────
const TANK = [
  { x: .425, y: .815, up: .030, down: .040, w: .040, n: 2.2 }, { x: .405, y: .825, up: .090, down: .075, w: .100, n: 2.5 },
  { x: .335, y: .830, up: .132, down: .095, w: .143, n: 2.5 }, { x: .235, y: .822, up: .130, down: .098, w: .150, n: 2.4 },
  { x: .115, y: .800, up: .104, down: .086, w: .128, n: 2.3 }, { x: -.005, y: .772, up: .068, down: .064, w: .088, n: 2.2 },
  { x: -.095, y: .750, up: .034, down: .040, w: .050, n: 2.1 }, { x: -.115, y: .746, up: .010, down: .015, w: .020, n: 2 },
];
loft('paint', TANK, 48, .9);
// The spine: a raised cream blade that follows the crown.
tube('cream', [V(.395, .918), V(.335, .960), V(.235, .950), V(.115, .902), V(-.005, .838), V(-.09, .784)], .0085, 40, 8);
rod('chrome', V(.300, .945, .052), V(.303, .974, .056), .031, .027, 24);
both(s => {
  // Knee flash with three peaks: the Ridgeback mark.
  const x = .235, y = .822, z = s * .1505;
  plate('black', [[x - .085, y - .022], [x + .075, y - .022], [x + .092, y + .004], [x + .070, y + .030], [x - .070, y + .030], [x - .098, y + .004]], .007, z, .002);
  plate('chrome', [[x - .070, y - .012], [x - .036, y + .014], [x - .020, y + .002], [x + .004, y + .023], [x + .028, y + .002], [x + .042, y + .012], [x + .070, y - .012], [x + .040, y - .004], [x + .004, y + .010], [x - .036, y + .003]], .004, z + s * .0045, .001);
});

// ── Frame ───────────────────────────────────────────────────────────────────────────────────────────
const neck = along(L - .1).addScaledVector(square, -.05);
tube('black', [neck, V(.2, .790), V(-.05, .728), V(-.22, .660)], .024, 16, 10);
both(s => {
  tube('black', [neck.clone().add(V(-.01, -.05, s * .02)), V(.375, .60, s * .085), V(.335, .28, s * .115), V(.26, .165, s * .12), V(-.05, .155, s * .12), V(-.27, .20, s * .115), V(-.32, .33, s * .115), V(-.24, .64, s * .075)], .0165, 40, 8);
  tube('black', [V(-.10, .690, s * .03), V(-.27, .625, s * .095), V(-.50, .50, s * .128), V(-.80, .325, s * .135)], .0155, 18, 8);
  tube('black', [V(-.29, .26, s * .115), V(-.5, .285, s * .132), V(-.80, .325, s * .135)], .019, 10, 8);
  put('alloy', new THREE.CylinderGeometry(.030, .030, .024, 20).rotateX(Math.PI / 2).translate(REAR.x, REAR.y, s * .140));
  put('chrome', new THREE.CylinderGeometry(.016, .016, .04, 6).rotateX(Math.PI / 2).translate(REAR.x, REAR.y, s * .146));
  // Side cover, faceted, under the saddle.
  plate('paint', [[-.305, .375], [-.150, .355], [-.125, .455], [-.175, .625], [-.245, .615], [-.320, .470]], .022, s * .108, .006);
  for (let i = 0; i < 3; i++) plate('black', [[-.275 + i * .034, .425], [-.260 + i * .034, .425], [-.238 + i * .030, .540], [-.253 + i * .030, .540]], .005, s * .1205, .001);
  // Forward pegs on their brackets.
  tube('black', [V(.30, .20, s * .115), V(.37, .255, s * .15), V(.385, .275, s * .17)], .011, 10, 8);
  rod('grip', V(.385, .275, s * .165), V(.385, .275, s * .275), .0165, .0165, 12);
  for (let i = 0; i < 5; i++) rod('grip', V(.385, .275, s * (.178 + i * .02)), V(.385, .275, s * (.186 + i * .02)), .0195, .0195, 12);
  rod('alloy', V(.385, .275, s * .275), V(.385, .275, s * .283), .018, .018, 12);
});
tube('alloy', [V(.375, .255, -.16), V(.44, .325, -.165), V(.455, .345, -.20)], .0065, 10, 7);
tube('alloy', [V(.375, .255, .16), V(.445, .315, .165), V(.455, .335, .21)], .0075, 10, 7);
plate('black', [[-.22, .10], [.24, .10], [.30, .19], [.27, .21], [-.24, .21], [-.27, .17]], .19, 0, .012);
tube('black', [V(-.08, .15, -.13), V(-.18, .10, -.19), V(-.30, .075, -.235)], .0095, 12, 8);

// ── Engine: 56-degree V-twin, square-shouldered finned barrels, all original castings ───────────────
const CRANK = V(.055, .318);
lathe('alloy', [[0, -.115], [.118, -.115], [.140, -.095], [.140, .095], [.118, .115], [0, .115]], CRANK.x, CRANK.y, 0, 40, .5);
plate('alloy', [[-.235, .215], [-.03, .20], [-.02, .40], [-.13, .435], [-.225, .40], [-.255, .30]], .215, 0, .014);
const LIFT = .038, tilt = THREE.MathUtils.degToRad(28), cyl = [];
for (const s of [-1, 1]) {
  const dir = V(Math.sin(tilt) * s, Math.cos(tilt)), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
  const place = (m, g, d, side = 0, z = 0) => put(m, g.translate(side, 0, z).applyQuaternion(q).translate(CRANK.x + dir.x * (d + LIFT), CRANK.y + dir.y * (d + LIFT), 0));
  const block = (w, h, d, r) => { const o = new THREE.Shape(), a = w / 2, b = d / 2; o.moveTo(-a + r, -b); o.lineTo(a - r, -b); o.quadraticCurveTo(a, -b, a, -b + r); o.lineTo(a, b - r); o.quadraticCurveTo(a, b, a - r, b); o.lineTo(-a + r, b); o.quadraticCurveTo(-a, b, -a, b - r); o.lineTo(-a, -b + r); o.quadraticCurveTo(-a, -b, -a + r, -b); return new THREE.ExtrudeGeometry(o, { depth: h, bevelEnabled: false, curveSegments: 2 }).rotateX(-Math.PI / 2).translate(0, -h / 2, 0); };
  place('black', block(.102, .27, .118, .03), .165);
  for (let i = 0; i < 12; i++) place(i % 12 === 11 ? 'alloy' : 'black', block(.134, .0045, .160, .034), .137 + i * .0128);
  // Machined edge on every third fin catches the light.
  for (let i = 1; i < 11; i += 3) place('alloy', block(.1355, .0022, .1615, .034), .137 + i * .0128 + .0024);
  place('alloy', block(.146, .038, .168, .036), .308);
  place('black', block(.128, .034, .150, .040), .343);
  place('alloy', block(.080, .014, .110, .025), .366);
  for (const x of [-.052, .052]) for (const z of [-.062, .062]) place('chrome', new THREE.CylinderGeometry(.0065, .0065, .012, 6), .364, x, z);
  // Pushrod tubes in a slanted pair on the right.
  for (const k of [-.018, .018]) rod('chrome', V(CRANK.x + s * .035 + k, CRANK.y + .085, .105), V(CRANK.x + dir.x * .30 + k, CRANK.y + dir.y * .30, .088), .0078);
  cyl.push(dir);
}
// Right cover: a five-sided timing case; left: a long primary with ribs.
plate('chrome', [[CRANK.x - .085, CRANK.y - .070], [CRANK.x + .075, CRANK.y - .075], [CRANK.x + .105, CRANK.y + .015], [CRANK.x + .005, CRANK.y + .098], [CRANK.x - .100, CRANK.y + .025]], .036, .128, .010);
plate('black', [[CRANK.x - .040, CRANK.y - .034], [CRANK.x + .010, CRANK.y + .044], [CRANK.x + .052, CRANK.y - .034]], .008, .149, .002);
const primary = new THREE.Shape(); primary.absarc(CRANK.x, CRANK.y, .118, -Math.PI / 2, Math.PI / 2); primary.absarc(-.185, .315, .098, Math.PI / 2, Math.PI * 1.5);
put('alloy', new THREE.ExtrudeGeometry(primary, { depth: .035, bevelEnabled: true, bevelSize: .010, bevelThickness: .012, bevelSegments: 3, curveSegments: 18 }).translate(0, 0, -.172));
for (let i = 0; i < 5; i++) put('black', new THREE.BoxGeometry(.18, .006, .006).rotateZ(-.04).translate(-.07, .270 + i * .020, -.186));
put('chrome', new THREE.CylinderGeometry(.046, .050, .010, 30).rotateX(Math.PI / 2).translate(CRANK.x, CRANK.y, -.188));
for (const [x, y] of [[-.262, .315], [-.185, .405], [-.185, .225], [-.06, .412], [-.06, .206], [.055, .412], [.055, .198], [.160, .305]]) rod('chrome', V(x, y, -.180), V(x, y, -.190), .006, .006, 6);
// Belt guard to the back wheel.
plate('black', [[-.24, .385], [-.24, .368], [-.80, .428], [-.86, .405], [-.875, .425], [-.80, .450]], .034, -.128, .004);
// Wedge air intake in the V, right side.
const airY = .618;
plate('black', [[CRANK.x - .078, airY + .052], [CRANK.x + .092, airY + .040], [CRANK.x + .060, airY - .040], [CRANK.x, airY - .076], [CRANK.x - .055, airY - .040]], .070, .125, .010);
plate('paint', [[CRANK.x - .060, airY + .038], [CRANK.x + .072, airY + .028], [CRANK.x + .046, airY - .030], [CRANK.x, airY - .056], [CRANK.x - .042, airY - .030]], .012, .166, .004);
for (let i = 0; i < 3; i++) put('chrome', new THREE.BoxGeometry(.088 - i * .022, .005, .004).rotateZ(-.07).translate(CRANK.x + .003, airY + .015 - i * .020, .173));
rod('black', V(CRANK.x, airY - .01, .02), V(CRANK.x, airY - .01, .10), .030, .034, 16);

// ── Exhaust: two stacked, upswept megaphones on the right ───────────────────────────────────────────
const port = s => CRANK.clone().addScaledVector(cyl[s], .295 + LIFT);
const front = port(1), rear = port(0);
const pipe = (pts, a, b) => {
  tube('black', pts, .0225, 32, 12);
  rod('black', a, b, .027, .043, 24); const d = b.clone().sub(a).normalize();
  rod('alloy', b, b.clone().addScaledVector(d, .035), .0445, .0445, 24);
  put('grip', new THREE.CylinderGeometry(.036, .036, .002, 24).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d)).translate(...b.clone().addScaledVector(d, .0355).toArray()));
  rod('chrome', a.clone().addScaledVector(d, -.012), a.clone().addScaledVector(d, .012), .029, .029, 20);
  // Slotted heat shield.
  for (let i = 0; i < 6; i++) { const p = a.clone().addScaledVector(d, .09 + i * .045); put('alloy', new THREE.BoxGeometry(.028, .006, .004).rotateZ(Math.atan2(-d.y, -d.x)).translate(p.x, p.y, p.z + .030 + i * .0024)); }
};
pipe([front.clone().add(V(.055, 0, .03)), front.clone().add(V(.115, -.03, .07)), V(.330, .36, .165), V(.235, .185, .180), V(.03, .155, .185), V(-.22, .185, .190), V(-.36, .205, .192)], V(-.35, .203, .192), V(-.90, .285, .205));
pipe([rear.clone().add(V(-.055, 0, .03)), rear.clone().add(V(-.085, -.05, .09)), V(-.115, .40, .165), V(-.19, .315, .185), V(-.36, .308, .192)], V(-.35, .307, .192), V(-.84, .385, .205));
both(s => { if (s > 0) rod('black', V(-.62, .40, .13), V(-.62, .34, .175), .008); });

// ── Saddle, springs, tail ───────────────────────────────────────────────────────────────────────────
loft('leather', [
  { x: -.095, y: .735, up: .014, down: .016, w: .035, n: 2.2 }, { x: -.135, y: .733, up: .024, down: .026, w: .058, n: 2.4 },
  { x: -.225, y: .720, up: .026, down: .032, w: .105, n: 2.6 }, { x: -.325, y: .716, up: .030, down: .036, w: .152, n: 2.7 },
  { x: -.405, y: .730, up: .046, down: .040, w: .158, n: 2.7 }, { x: -.450, y: .752, up: .050, down: .036, w: .138, n: 2.5 }, { x: -.472, y: .765, up: .022, down: .022, w: .090, n: 2.2 },
], 40, 1.1);
for (let i = 0; i < 6; i++) { const w = [.075, .098, .120, .138, .146, .146][i], x = -.18 - i * .038, y = [.7475, .7445, .7435, .7445, .7490, .7620][i]; tube('leather', [V(x, y - .006, -w * .82), V(x, y - .001, -w * .5), V(x, y, 0), V(x, y - .001, w * .5), V(x, y - .006, w * .82)], .0032, 12, 5); }
plate('black', [[-.11, .700], [-.46, .690], [-.45, .672], [-.12, .682]], .10, 0, .004);
both(s => { // Coil springs under the back of the saddle.
  const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60; pts.push(V(-.395 + Math.cos(t * 31.4) * .020, .592 + t * .105, s * .085 + Math.sin(t * 31.4) * .020)); }
  put('chrome', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, .0042, 5)); rod('black', V(-.395, .575, s * .085), V(-.395, .592, s * .085), .025);
});
fender('paint', REAR, .357, .228, 40, 158, .06);
fender('cream', REAR, .3640, .030, 46, 152, 0);
fender('paint', FRONT, .350, .158, 62, 158, .035);
both(s => {
  rod('black', along(.30).setZ(s * .09), V(FRONT.x + Math.cos(2.0) * .345, FRONT.y + Math.sin(2.0) * .345, s * .070), .009);
  tube('black', [V(-.30, .612, s * .100), V(-.50, .640, s * .124), V(-.76, .655, s * .121), V(-.98, .600, s * .117)], .0135, 16, 8);
  const t = V(-1.02, .565, s * .155); ball('amber', t, .018, 1.3, .8, .8); rod('black', V(-1.0, .578, s * .11), t, .007);
});
rod('black', V(-.40, .580, -.095), V(-.40, .580, .095), .012);
// Tail lamp: a slim blade on the end of the guard, plate below.
const tailA = THREE.MathUtils.degToRad(150), tail = V(REAR.x + Math.cos(tailA) * .383, REAR.y + Math.sin(tailA) * .383);
put('black', new THREE.BoxGeometry(.026, .034, .118).rotateZ(-.45).translate(tail.x, tail.y, 0));
put('taillight', new THREE.BoxGeometry(.012, .022, .104).rotateZ(-.45).translate(tail.x - .013, tail.y + .006, 0));
put('black', new THREE.BoxGeometry(.006, .095, .165).rotateZ(-.30).translate(-1.150, .400, 0));
put('cream', new THREE.BoxGeometry(.003, .080, .150).rotateZ(-.30).translate(-1.1545, .4015, 0));
both(s => rod('black', V(-1.120, .500, s * .05), V(-1.142, .430, s * .05), .007));

// ── Merge, normalise and pack ───────────────────────────────────────────────────────────────────────
if (process.argv.includes('--stats')) for (const [n, l] of parts) console.log(n, l.reduce((a, g) => a + g.attributes.position.count / 3, 0));
const merged = [...parts].map(([name, list]) => [name, mergeGeometries(list)]);
const bounds = new THREE.Box3(); for (const [, g] of merged) { g.computeBoundingBox(); bounds.union(g.boundingBox); }
const k = 1 / (bounds.max.x - bounds.min.x), cx = (bounds.max.x + bounds.min.x) / 2, cy = bounds.min.y;
await MeshoptEncoder.ready;
const chunks = []; let offset = 0, fallback = 0, triangles = 0;
const gltf = { asset: { version: '2.0', generator: 'CityZen build-ridgeback' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], extensionsUsed: ['EXT_meshopt_compression', 'KHR_mesh_quantization'], extensionsRequired: ['EXT_meshopt_compression', 'KHR_mesh_quantization'] };
function view(typed, count, stride, mode, target) {
  const packed = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength), count, stride, mode);
  gltf.bufferViews.push({ buffer: 1, byteOffset: fallback, byteLength: count * stride, target, ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
    extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: offset, byteLength: packed.length, byteStride: stride, count, mode } } });
  const pad = (4 - packed.length % 4) % 4; chunks.push(Buffer.from(packed), Buffer.alloc(pad)); offset += packed.length + pad; fallback += Math.ceil(count * stride / 4) * 4;
  return gltf.bufferViews.length - 1;
}
for (const [name, raw] of merged) {
  raw.translate(-cx, -cy, 0).scale(k, k, k);
  const g = mergeVertices(raw, 1e-6), p = g.attributes.position, n = g.attributes.normal;
  let index = new Uint32Array(g.index.array); const [remap, unique] = MeshoptEncoder.reorderMesh(index, true, true);
  const P = new Int16Array(unique * 4), N = new Int8Array(unique * 4), min = [1, 1, 1], max = [-1, -1, -1];
  for (let i = 0; i < p.count; i++) { const to = remap[i]; if (to === 0xffffffff) continue; for (let c = 0; c < 3; c++) { const q = Math.round(p.getComponent(i, c) * 32767); P[to * 4 + c] = q; min[c] = Math.min(min[c], q); max[c] = Math.max(max[c], q); N[to * 4 + c] = Math.round(n.getComponent(i, c) * 127); } }
  for (let c = 0; c < 3; c++) { min[c] = Infinity; max[c] = -Infinity; for (let i = 0; i < unique; i++) { min[c] = Math.min(min[c], P[i * 4 + c]); max[c] = Math.max(max[c], P[i * 4 + c]); } }
  const small = unique < 65535, I = small ? new Uint16Array(index) : index; triangles += I.length / 3;
  const [hex, roughness, metallic] = MATERIALS[name], color = new THREE.Color(hex), m = gltf.materials.length;
  gltf.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [color.r, color.g, color.b, 1], roughnessFactor: roughness, metallicFactor: metallic } });
  const a = gltf.accessors.length;
  gltf.accessors.push({ bufferView: view(P, unique, 8, 'ATTRIBUTES', 34962), componentType: 5122, normalized: true, count: unique, type: 'VEC3', min, max },
    { bufferView: view(N, unique, 4, 'ATTRIBUTES', 34962), componentType: 5120, normalized: true, count: unique, type: 'VEC3' },
    { bufferView: view(I, I.length, small ? 2 : 4, 'TRIANGLES', 34963), componentType: small ? 5123 : 5125, count: I.length, type: 'SCALAR' });
  gltf.meshes.push({ name, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: m }] });
  gltf.nodes.push({ name, mesh: m }); gltf.scenes[0].nodes.push(m);
}
gltf.buffers = [{ byteLength: offset }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }];
let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
const bin = Buffer.concat(chunks), header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + bin.length, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
binHeader.writeUInt32LE(bin.length, 0); binHeader.writeUInt32LE(0x004e4942, 4);
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(`${OUT}/ridgeback.glb`, Buffer.concat([header, json, binHeader, bin]));
const unit = p => [(p.x - cx) * k, (p.y - cy) * k, p.z * k].map(n => +n.toFixed(4)), size = bounds.getSize(new THREE.Vector3());
const manifest = { name: 'Ridgeback 1200', source: 'scripts/build-ridgeback.mjs (original design, modelled in code)', triangles, bytes: 28 + json.length + bin.length, metres: size.toArray().map(n => +n.toFixed(3)),
  axis: 'Y-up, +X nose, grounded, unit length', unit: { perMetre: +k.toFixed(4), frontAxle: unit(FRONT), frontRadius: +(FRONT.r * k).toFixed(4), rearAxle: unit(REAR), rearRadius: +(REAR.r * k).toFixed(4), grip: unit(GRIP), peg: unit(V(.385, .275, .225)), saddle: unit(V(-.30, .747)), headlight: unit(V(.66, .873)), tail: unit(tail) } };
for (const key of ['frontAxle', 'rearAxle']) manifest.unit[key][2] = 0;
await fs.writeFile(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 1));
