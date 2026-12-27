// Longhaul 121: an original V-twin touring bagger, modelled entirely in code: shark-nosed fairing, hard panniers, two-tone bolt livery.
// Sculpted in metres (+X forward, Y up, +Z the rider's right), then centred, grounded and scaled to unit length.
// Run: node scripts/build-longhaul.mjs
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { V, bikeKit, both, stripe } from './lib-bike.mjs';

const OUT = 'client/public/models/longhaul';
const FRONT = { x: .8134, y: .335, r: .335, w: .13 }, REAR = { x: -.811, y: .325, r: .325, w: .18 };

const MATERIALS = {
  'longhaul-lime': [0x86b81f, .28, .35], 'longhaul-gloss': [0x101114, .16, .5], 'longhaul-teal': [0x2f9c94, .35, .2],
  'longhaul-black': [0x191a1c, .45, .45], 'longhaul-alloy': [0x74787c, .34, .85], 'longhaul-chrome': [0xd8dcdf, .16, .95],
  'longhaul-leather': [0x1c1b1b, .74, 0], 'longhaul-grip': [0x0d0d0e, .85, 0], 'longhaul-screen': [0x1b2732, .12, .3],
  'longhaul-windshield': [0xa6d614, .08, .1, .62],
  'longhaul-headlight': [0xf1f5f7, .08, .1], 'longhaul-taillight': [0xc3140f, .25, .05], 'longhaul-amber': [0xe07a12, .3, .05],
  'longhaul-tyre': [0x141414, .92, 0], 'longhaul-rim': [0x1d1e20, .3, .75], 'longhaul-disc': [0xb4b8bb, .3, .9],
};
const { livery, put, sheet, rod, tube, ball, plate, loft, fender, lathe, pack } = bikeKit('longhaul', MATERIALS);
const box = (m, w, h, d, x, y, z, turn = 0) => put(m, new THREE.BoxGeometry(w, h, d).rotateZ(turn).translate(x, y, z));

// ── Livery: gloss black over lime, parted by lightning bolts with a teal pinstripe just inside the black ─────────
const over = (m, ...outlines) => outlines.map(outline => ({ m, outline }));
const pin = (...lines) => lines.flatMap(points => over('teal', ...stripe(points, .0055, .012)));
const onNose = x => x > .56;
const nose = (m, outline) => ({ m, outline, axes: 'zy', when: onNose });
const mirrorZ = outline => outline.map(([z, y]) => [-z, y]);
const wing = [[.188, 1.036], [.325, 1.040], [.255, .985], [.188, .945]];
livery('fairing', 'lime', [
  ...[.992, .968].map(y => nose('alloy', [[-.115, y], [.115, y], [.115, y - .005], [-.115, y - .005]])),
  nose('headlight', [[-.168, 1.036], [.168, 1.036], [.152, .945], [.105, .924], [-.105, .924], [-.152, .945]]), nose('headlight', wing), nose('headlight', mirrorZ(wing)),
  nose('black', [[-.350, 1.058], [.350, 1.058], [.268, .968], [.165, .908], [-.165, .908], [-.268, .968]]),
  nose('grip', [[-.145, 1.146], [.145, 1.146], [.120, 1.084], [-.120, 1.084]]),
  ...pin([[.95, 1.058], [.385, 1.066], [.505, 1.000], [.440, 1.000], [.570, .922], [.20, .922]].reverse()),
  ...over('gloss', [[.20, 1.068], [1, 1.056], [1, 1.5], [.20, 1.5]], [[.20, 1.068], [.385, 1.066], [.505, 1.000], [.20, 1.000]], [[.20, 1.000], [.440, 1.000], [.570, .922], [.20, .922]]),
]);
livery('tank', 'lime', [
  ...pin([[.40, .902], [.060, .816], [.135, .780], [.060, .780], [.165, .742], [-.30, .738]].reverse()),
  ...over('gloss', [[-.30, .725], [.40, .902], [.40, 1.2], [-.30, 1.2]], [[-.090, .778], [.060, .816], [.135, .780]], [[-.30, .782], [.060, .780], [.165, .742], [-.30, .738]]),
]);
livery('cover', 'lime', [
  ...pin([[-.10, .592], [-.375, .592], [-.325, .552], [-.375, .552], [-.315, .508], [-.70, .508]].reverse()),
  ...over('gloss', [[-.70, .592], [-.10, .592], [-.10, .8], [-.70, .8]], [[-.70, .592], [-.375, .592], [-.325, .552], [-.70, .552]], [[-.70, .552], [-.375, .552], [-.315, .508], [-.70, .508]]),
]);
livery('pannier', 'lime', [
  ...pin([[-.40, .571], [-1.070, .571], [-.975, .522], [-1.045, .522], [-.890, .428], [-1.40, .428]].reverse()),
  ...over('gloss', [[-1.40, .571], [-.40, .571], [-.40, .9], [-1.40, .9]], [[-1.40, .571], [-1.070, .571], [-.975, .522], [-1.40, .522]], [[-1.40, .522], [-1.045, .522], [-.890, .428], [-1.40, .428]]),
]);
// Two black flashes along the crown of the front mudguard, each edged in teal.
const flash = (m, a, b) => [1, -1].map(s => ({ m, outline: [[.62, s * a], [1.2, s * a], [1.2, s * b], [.62, s * b]], axes: 'xz', when: (x, y) => y > .45 }));
livery('mudguard', 'lime', [...flash('teal', .045, .049), ...flash('gloss', .016, .053)]);

// ── Wheels: fourteen thin spokes, black rims, big front discs ───────────────────────────────────────────────────
for (const w of [FRONT, REAR]) {
  const h = w.w / 2, rim = w.r - (w === FRONT ? .068 : .096), tread = [];
  for (let i = 0; i <= 12; i++) { const a = -1.45 + 2.9 * i / 12; tread.push([rim + .005 + (w.r - rim - .008) * Math.cos(a) ** .6, h * Math.sin(a)]); }
  lathe('tyre', [[rim - .008, -h * .72], ...tread, [rim - .008, h * .72], [rim - .008, -h * .72]], w.x, w.y, 0, 48, 1);
  // Low slanted ribs, so the tread reads up close.
  for (let i = 0; i < 24; i++) for (const side of [-1, 1]) {
    const a = (i + (side > 0 ? .5 : 0)) / 24 * 2 * Math.PI;
    put('tyre', new THREE.BoxGeometry(.008, .013, h * .55).rotateX(side * .6).rotateY(side * -.38).translate(w.r - .0108, 0, side * h * .40).rotateZ(a).translate(w.x, w.y, 0));
  }
  lathe('rim', [[rim - .018, -h * .74], [rim + .006, -h * .80], [rim + .006, -h * .68], [rim - .012, -h * .5], [rim - .012, h * .5], [rim + .006, h * .68], [rim + .006, h * .80], [rim - .018, h * .74], [rim - .024, 0], [rim - .018, -h * .74]], w.x, w.y, 0, 40);
  lathe('rim', [[0, -h * .8], [.034, -h * .8], [.044, -h * .4], [.044, h * .4], [.034, h * .8], [0, h * .8]], w.x, w.y, 0, 24);
  for (let i = 0; i < 14; i++) {
    const s = i % 2 ? 1 : -1, spoke = new THREE.CylinderGeometry(.0065, .0105, rim - .045, 6);
    put('rim', spoke.rotateX(s * -.10).translate(0, (rim + .025) / 2, s * h * .22).rotateZ(i / 14 * 2 * Math.PI + s * .05).translate(w.x, w.y, 0));
  }
  for (const side of w === FRONT ? [-1, 1] : [1]) {
    const z = side * (w === FRONT ? h * .95 : h * .85), R = w === FRONT ? .165 : .140, disc = new THREE.Shape(); disc.absarc(0, 0, R, 0, 2 * Math.PI);
    const hole = new THREE.Path(); hole.absarc(0, 0, R - .046, 0, 2 * Math.PI, true); disc.holes.push(hole);
    for (let i = 0; i < 18; i++) { const a = i / 18 * 2 * Math.PI, r = R - [.012, .024, .035][i % 3], p = new THREE.Path(); p.setFromPoints(Array.from({ length: 5 }, (_, j) => new THREE.Vector2(Math.cos(a) * r + .0045 * Math.cos(-j * Math.PI / 2.5), Math.sin(a) * r + .0045 * Math.sin(-j * Math.PI / 2.5)))); disc.holes.push(p); }
    put('disc', new THREE.ExtrudeGeometry(disc, { depth: .005, bevelEnabled: false, curveSegments: 18 }).translate(w.x, w.y, z - .0025));
    for (let i = 0; i < 7; i++) put('rim', new THREE.BoxGeometry(R - .070, .013, .006).translate((R - .070) / 2 + .032, 0, 0).rotateZ(i / 7 * 2 * Math.PI).translate(w.x, w.y, z));
  }
}
lathe('rim', [[.03, -.012], [.115, -.012], [.115, .012], [.03, .012], [.03, -.012]], REAR.x, REAR.y, -.088, 32);

// ── Fork ────────────────────────────────────────────────────────────────────────────────────────────────────────
const axleF = V(FRONT.x, FRONT.y), rake = V(-.477, .879).normalize(), square = V(rake.y, -rake.x), L = .70;
const along = d => axleF.clone().addScaledVector(rake, d);
both(s => {
  const at = d => along(d).setZ(s * .112);
  rod('black', at(-.03), at(.165), .029, .026, 16);
  rod('chrome', at(.16), at(.34), .0205, .0205, 16);
  rod('black', at(.33), at(L), .030, .030, 16);
  ball('black', at(-.01), .030, 1, 1.1, .8);
  // Radial caliper behind the leg, its hose running up to the yoke.
  const c = at(.115).addScaledVector(square, -.075);
  put('black', new THREE.CapsuleGeometry(.029, .070, 4, 10).rotateZ(.50).translate(c.x, c.y, s * .078));
  rod('black', at(.09), c.clone().setZ(s * .09), .012);
  tube('grip', [c.clone().setZ(s * .092), at(.26).addScaledVector(square, -.06), at(.44).addScaledVector(square, -.05), at(L - .06)], .0045, 12, 5);
  // Turn signal: an upright amber lens on the front of the leg.
  const t = at(.345).addScaledVector(square, .034);
  put('black', new THREE.BoxGeometry(.030, .100, .040).rotateZ(.497).translate(t.x - .008, t.y, t.z));
  put('amber', new THREE.BoxGeometry(.014, .084, .030).rotateZ(.497).translate(t.x + .010, t.y + .005, t.z));
});
rod('alloy', along(0).setZ(-.135), along(0).setZ(.135), .013, .013, 12);
for (const d of [L - .02, L - .19]) {
  const c = along(d);
  put('black', new THREE.BoxGeometry(.075, .034, .285).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), rake)).translate(c.x, c.y, 0));
}
rod('black', along(L - .2).addScaledVector(square, -.05), along(L).addScaledVector(square, -.05), .036, .036, 16);
fender('mudguard', FRONT, .350, .178, 38, 184, .060);

// ── Fairing: a frame-mounted shark nose, its beak overhanging one wide headlight ─────────────────────────────────
const shell = sheet('fairing', [
  [[.340, .765, .165], [.480, .762, .190], [.640, .782, .150], [.700, .800, 0]],
  [[.315, .845, .250], [.500, .842, .272], [.735, .858, .185], [.805, .872, 0]],
  [[.278, .925, .325], [.505, .930, .342], [.790, .925, .215], [.872, .925, 0]],
  [[.254, 1.010, .385], [.510, 1.030, .385], [.815, 1.038, .240], [.898, 1.044, 0]],
  [[.253, 1.050, .402], [.515, 1.062, .402], [.838, 1.056, .250], [.926, 1.056, 0]],
  [[.300, 1.115, .425], [.510, 1.125, .398], [.760, 1.115, .235], [.850, 1.110, 0]],
  [[.410, 1.190, .372], [.540, 1.190, .318], [.690, 1.172, .185], [.760, 1.160, 0]],
  [[.500, 1.222, .270], [.565, 1.218, .225], [.640, 1.205, .130], [.670, 1.200, 0]],
], 3, 5, V(.52, 1.0));
{ // Dash panel and the undersides, closing the shell.
  const pos = [], tri = (a, b, c) => { for (const p of [a, b, c]) pos.push(p.x, p.y, p.z); };
  const last = shell[0].length - 1;
  for (let i = 0; i + 1 < shell.length; i++) { const a = shell[i][0], b = shell[i][last], c = shell[i + 1][0], d = shell[i + 1][last]; tri(a, c, b); tri(b, c, d); }
  for (const [row, up] of [[shell[0], false], [shell.at(-1), true]]) for (let j = 0; j < last / 2; j++) {
    const a = row[j], b = row[j + 1], c = row[last - j], d = row[last - j - 1];
    if (up) { tri(a, b, c); tri(b, d, c); } else { tri(a, c, b); tri(b, c, d); }
  }
  put('black', new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)));
}
// Tinted screen on its two brackets.
sheet('windshield', [
  [[.470, 1.205, .312], [.570, 1.200, .262], [.690, 1.172, .150], [.745, 1.162, 0]],
  [[.455, 1.275, .288], [.530, 1.285, .240], [.625, 1.278, .135], [.665, 1.275, 0]],
  [[.450, 1.325, .225], [.500, 1.350, .190], [.560, 1.365, .110], [.585, 1.368, 0]],
], 3, 4, V(.3, 1.2));
both(s => { rod('black', V(.60, 1.195, s * .13), V(.632, 1.262, s * .13), .007); ball('chrome', V(.690, 1.215, s * .09), .008); });
// Dash: a wide touchscreen between two speakers, leaning with the panel.
const lean = -.84, onDash = (g, x, y, z, raise) => g.rotateZ(lean).translate(x - Math.cos(lean) * raise, y - Math.sin(lean) * raise, z);
const round = (r, r2, h) => new THREE.CylinderGeometry(r, r2, h, 28).rotateZ(Math.PI / 2);
put('black', onDash(new THREE.BoxGeometry(.030, .165, .300), .322, 1.128, 0, .012)); put('screen', onDash(new THREE.BoxGeometry(.006, .140, .270), .322, 1.128, 0, .027));
both(s => {
  put('grip', onDash(round(.066, .066, .020), .322, 1.128, s * .250, .012));
  put('black', onDash(new THREE.TorusGeometry(.068, .007, 6, 28).rotateY(Math.PI / 2), .322, 1.128, s * .250, .020));
  // Slim gauges at the foot of the panel.
  put('chrome', onDash(round(.030, .030, .016), .255, 1.045, s * .110, .010)); put('grip', onDash(round(.025, .025, .004), .255, 1.045, s * .110, .020));
});

// ── Lowers: a leg shield each side of the radiator ──────────────────────────────────────────────────────────────
both(s => {
  plate('lime', [[.325, .800], [.640, .800], [.572, .690], [.505, .610], [.458, .535], [.436, .450], [.432, .340], [.470, .172], [.318, .165], [.322, .330], [.348, .500], [.366, .560], [.350, .680]],
    .066, s * .176, .018, [], q => { q.z -= s * Math.max(0, q.y - .58) * .22; });
  for (let i = 0; i < 6; i++) box('grip', .034, .006, .050, .447, .225 + i * .020, s * .172, .25);
});
box('black', .070, .330, .270, .390, .335, 0);
for (let i = 0; i < 13; i++) box('alloy', .006, .004, .250, .427, .195 + i * .023, 0);
box('black', .090, .080, .300, .400, .505, 0);
both(s => { // Highway bar and floorboard.
  tube('black', [V(.400, .535, s * .150), V(.425, .540, s * .280), V(.432, .518, s * .350), V(.430, .430, s * .376), V(.415, .320, s * .368), V(.395, .262, s * .300), V(.350, .215, s * .140)], .0165, 26, 8);
  plate('black', [[-.010, .246], [.255, .246], [.318, .278], [.310, .290], [.250, .262], [-.010, .262]], .105, s * .285, .004);
  for (let i = 0; i < 6; i++) box('grip', .012, .006, .085, .015 + i * .042, .264, s * .285);
  rod('black', V(.06, .235, s * .12), V(.06, .240, s * .27), .012); rod('black', V(.21, .235, s * .12), V(.21, .240, s * .27), .012);
  // Passenger peg.
  rod('black', V(-.36, .335, s * .15), V(-.36, .345, s * .245), .014);
});
tube('alloy', [V(.18, .300, -.19), V(.27, .345, -.215), V(.335, .355, -.235)], .008, 10, 7); ball('grip', V(.335, .355, -.250), .016, 1, 1, 1.6);
tube('alloy', [V(.18, .255, .20), V(.27, .325, .215), V(.300, .345, .245)], .008, 10, 7); box('grip', .050, .014, .060, .302, .350, .265, .5);
tube('black', [V(-.06, .16, -.13), V(-.16, .11, -.19), V(-.28, .085, -.235)], .0095, 12, 8);

// ── Bars, grips, mirrors ────────────────────────────────────────────────────────────────────────────────────────
const GRIP = V(.080, 1.222, .405);
tube('black', [V(.120, 1.226, -.345), V(.185, 1.215, -.250), V(.235, 1.120, -.120), V(.262, 1.040, -.060), V(.268, 1.022, 0), V(.262, 1.040, .060), V(.235, 1.120, .120), V(.185, 1.215, .250), V(.120, 1.226, .345)], .0150, 28, 8);
rod('black', V(.300, .955), V(.268, 1.022), .030, .034, 14);
both(s => {
  const a = V(.122, 1.226, s * .345), b = V(.040, 1.217, s * .462), dir = b.clone().sub(a).normalize();
  rod('grip', a, b, .0185, .0185, 14);
  for (const k of [.022, .105]) rod('black', a.clone().addScaledVector(dir, k), a.clone().addScaledVector(dir, k + .012), .0205, .0205, 14);
  rod('lime', b, b.clone().addScaledVector(dir, .014), .0215, .0180, 16);
  const sw = a.clone().addScaledVector(dir, -.026); ball('black', sw, .029, 1.1, 1, 1.2);
  box('black', .042, .034, .046, sw.x + .036, sw.y + .024, sw.z - s * .010, -.2);
  tube('black', [sw.clone().add(V(.040, -.004, 0)), a.clone().add(V(.066, -.010, s * .03)), b.clone().add(V(.062, -.014, 0))], .0065, 12, 7);
  tube('grip', [sw.clone().add(V(.04, 0, -s * .01)), V(.275, 1.190, s * .235), V(.340, 1.090, s * .13)], .0055, 14, 5);
  // Mirror on a short stalk above the switchgear: a rounded trapezium of glass facing back.
  const m = V(.168, 1.330, s * .405);
  tube('black', [sw.clone().add(V(.030, .035, 0)), V(.195, 1.285, s * .365), m.clone().add(V(.012, -.010, 0))], .0065, 10, 7);
  for (const [mat, grow, x, thick] of [['black', 1, .006, .020], ['chrome', .86, -.0065, .002]]) {
    const o = [[-.070, -.026], [-.052, -.036], [.056, -.030], [.070, -.018], [.066, .030], [.052, .038], [-.056, .034], [-.070, .022]], shape = new THREE.Shape(o.map(([z, y]) => new THREE.Vector2(-s * z * grow, y * grow)));
    put(mat, new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2).rotateY(Math.PI / 2).rotateY(s * .15).translate(m.x + x, m.y, m.z));
  }
});

// ── Tank ────────────────────────────────────────────────────────────────────────────────────────────────────────
loft('tank', [
  { x: .345, y: .815, up: .080, down: .050, w: .090, n: 2.4 }, { x: .325, y: .820, up: .148, down: .092, w: .150, n: 2.6 },
  { x: .235, y: .822, up: .166, down: .102, w: .176, n: 2.6 }, { x: .120, y: .815, up: .162, down: .100, w: .178, n: 2.5 },
  { x: .000, y: .795, up: .134, down: .084, w: .152, n: 2.4 }, { x: -.105, y: .770, up: .086, down: .060, w: .112, n: 2.3 },
  { x: -.185, y: .752, up: .042, down: .036, w: .068, n: 2.2 }, { x: -.215, y: .746, up: .012, down: .016, w: .026, n: 2 },
], 40, .9);
// Console down the spine with a flush cap.
tube('black', [V(.300, .966), V(.220, .986), V(.110, .974), V(.010, .930), V(-.080, .866)], .0150, 26, 8);
put('chrome', new THREE.CylinderGeometry(.030, .033, .014, 24).rotateZ(-.05).translate(.175, .996, 0));
both(s => { // A bright winged chevron, the maker's mark.
  const x = .185, y = .838, z = s * .1785;
  for (const [w, h, dy] of [[.052, .016, .010], [.034, .014, -.010]]) plate('chrome', [[x - w, y + dy + h], [x, y + dy - h * .2], [x + w, y + dy + h], [x + w * .8, y + dy + h * .2], [x, y + dy - h * 1.3], [x - w * .8, y + dy + h * .2]], .006, z, .0015);
});

// ── Frame and side covers ───────────────────────────────────────────────────────────────────────────────────────
tube('black', [V(.42, .86), V(.20, .735), V(-.10, .705), V(-.30, .630)], .026, 16, 10);
both(s => {
  tube('black', [V(.40, .82, s * .03), V(.335, .60, s * .090), V(.300, .28, s * .115), V(.22, .185, s * .120), V(-.10, .180, s * .120), V(-.32, .215, s * .115), V(-.36, .36, s * .115), V(-.28, .64, s * .080)], .0165, 26, 6);
  tube('black', [V(-.30, .27, s * .120), V(-.52, .295, s * .135), V(REAR.x, REAR.y, s * .138)], .021, 10, 8);
  put('alloy', new THREE.CylinderGeometry(.028, .030, .024, 18).rotateX(Math.PI / 2).translate(REAR.x, REAR.y, s * .145));
  plate('cover', [[-.590, .470], [-.365, .462], [-.300, .500], [-.235, .622], [-.300, .640], [-.590, .640]], .036, s * .150, .010);
  plate('black', [[-.420, .450], [-.330, .280], [-.250, .280], [-.215, .440], [-.300, .480]], .030, s * .128, .006);
  rod('black', V(-.60, .60, s * .10), V(-.66, .36, s * .135), .014, .016, 12);
});
plate('black', [[-.24, .13], [.24, .13], [.30, .20], [.27, .235], [-.27, .235], [-.30, .19]], .20, 0, .012);

// ── Engine: a 45-degree V-twin, blacked out with machined fin edges ─────────────────────────────────────────────
const CRANK = V(.050, .345), cyl = [], tilt = THREE.MathUtils.degToRad(22.5);
lathe('black', [[0, -.118], [.118, -.118], [.138, -.095], [.138, .095], [.118, .118], [0, .118]], CRANK.x, CRANK.y, 0, 36, .5);
plate('black', [[-.300, .225], [-.03, .215], [-.02, .430], [-.14, .470], [-.270, .450], [-.320, .330]], .220, 0, .014);
for (const s of [-1, 1]) {
  const dir = V(Math.sin(tilt) * s, Math.cos(tilt)), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
  const place = (m, g, d, x = 0, z = 0) => put(m, g.translate(x, 0, z).applyQuaternion(q).translate(CRANK.x + dir.x * d, CRANK.y + dir.y * d, 0));
  const block = (w, h, d, r) => { const o = new THREE.Shape(), a = w / 2, b = d / 2; o.moveTo(-a + r, -b); for (const [x, y, u, v] of [[a, -b, 0, 1], [a, b, -1, 0], [-a, b, 0, -1], [-a, -b, 1, 0]]) { o.lineTo(x - (v ? Math.sign(x) * r : 0), y - (u ? Math.sign(y) * r : 0)); o.quadraticCurveTo(x, y, x + u * r, y + v * r); } return new THREE.ExtrudeGeometry(o, { depth: h, bevelEnabled: false, curveSegments: 2 }).rotateX(-Math.PI / 2).translate(0, -h / 2, 0); };
  place('black', block(.100, .230, .118, .030), .190);
  for (let i = 0; i < 9; i++) { place('black', block(.134, .0050, .164, .034), .140 + i * .0152); if (i % 2) place('chrome', block(.1352, .0018, .1652, .034), .140 + i * .0152 + .0026); }
  place('black', block(.146, .040, .172, .036), .300); place('alloy', block(.1475, .004, .1735, .036), .281);
  place('black', block(.128, .036, .152, .040), .336);
  for (const k of [-.018, .018]) rod('alloy', V(CRANK.x + s * .035 + k, CRANK.y + .085, .108), V(CRANK.x + dir.x * .285 + k, CRANK.y + dir.y * .285, .092), .0080);
  cyl.push(dir);
}
// Right: round timing cover and gearbox end cover. Left: long primary case.
put('black', new THREE.CylinderGeometry(.078, .088, .030, 32).rotateX(Math.PI / 2).translate(CRANK.x, CRANK.y, .132));
put('alloy', new THREE.TorusGeometry(.064, .0035, 6, 32).translate(CRANK.x, CRANK.y, .1475));
plate('chrome', [[CRANK.x - .032, CRANK.y + .020], [CRANK.x, CRANK.y - .004], [CRANK.x + .032, CRANK.y + .020], [CRANK.x + .024, CRANK.y - .004], [CRANK.x, CRANK.y - .026], [CRANK.x - .024, CRANK.y - .004]], .006, .149, .0015);
plate('black', [[-.275, .300], [-.150, .295], [-.135, .400], [-.185, .440], [-.265, .425]], .040, .125, .010);
for (const [x, y] of [[-.262, .312], [-.162, .308], [-.150, .392], [-.255, .412], [.110, .345], [-.010, .345], [.050, .405], [.050, .285]]) rod('chrome', V(x, y, .140), V(x, y, .151), .006, .006, 6);
const primary = new THREE.Shape(); primary.absarc(CRANK.x, CRANK.y, .118, -Math.PI / 2, Math.PI / 2); primary.absarc(-.205, .335, .098, Math.PI / 2, Math.PI * 1.5);
put('black', new THREE.ExtrudeGeometry(primary, { depth: .036, bevelEnabled: true, bevelSize: .010, bevelThickness: .012, bevelSegments: 3, curveSegments: 16 }).translate(0, 0, -.176));
put('alloy', new THREE.TorusGeometry(.070, .004, 6, 32).translate(CRANK.x, CRANK.y, -.188)); put('alloy', new THREE.TorusGeometry(.052, .004, 6, 28).translate(-.205, .335, -.188));
plate('black', [[-.24, .405], [-.24, .388], [-.80, .440], [-.86, .418], [-.875, .438], [-.80, .462]], .034, -.128, .004);
// Air cleaner: a long wedge out of the V, badged with the displacement.
plate('black', [[-.075, .640], [-.050, .558], [.215, .538], [.262, .560], [.262, .668], [.215, .682], [-.045, .672]], .100, .170, .014);
plate('alloy', [[.005, .640], [.018, .575], [.168, .570], [.190, .605], [.176, .645]], .006, .222, .002);
plate('grip', [[.013, .634], [.024, .582], [.163, .577], [.181, .605], [.170, .639]], .006, .2245, .001);
{ // "121" in plain strokes.
  const bar = (x, y, w, h) => box('chrome', w, h, .004, x, y, .229);
  for (const x of [.060, .134]) { bar(x, .608, .009, .038); bar(x - .006, .624, .008, .007); }
  for (const y of [.5925, .608, .6235]) bar(.097, y, .030, .007);
  bar(.1085, .616, .007, .016); bar(.0855, .600, .007, .016);
}
for (let i = 0; i < 7; i++) box('grip', .003, .085, .082, .2635 - .0002 * i, .612, .130 + i * .013);
both(s => rod('lime', V(CRANK.x + s * .115, .640, .080), V(CRANK.x + s * .150, .628, .086), .012, .012, 10));

// ── Exhaust: one long muffler under each pannier ────────────────────────────────────────────────────────────────
const port = i => CRANK.clone().addScaledVector(cyl[i], .290);
both(s => {
  const start = s > 0 ? [port(1).add(V(.060, 0, .040)), port(1).add(V(.105, -.05, .090)), V(.255, .340, .155), V(.190, .215, .170)] : [V(-.02, .200, -.120), V(-.10, .200, -.150)];
  tube('black', [...start, V(-.100, .205, s * .180), V(-.300, .240, s * .200), V(-.460, .280, s * .235)], .0260, s > 0 ? 26 : 14, 10);
  const a = V(-.430, .272, s * .230), b = V(-.620, .292, s * .252), c = V(-1.270, .300, s * .258), d = V(-1.305, .300, s * .258);
  rod('black', a, b, .034, .058, 24); rod('gloss', b, c, .058, .061, 28); rod('black', c, d, .064, .060, 28);
  put('grip', new THREE.CylinderGeometry(.047, .047, .003, 24).rotateZ(Math.PI / 2).translate(-1.3065, .300, s * .258));
  put('alloy', new THREE.TorusGeometry(.030, .005, 6, 20).rotateY(Math.PI / 2).translate(-1.308, .300, s * .258));
  rod('black', V(-.80, .33, s * .15), V(-.80, .33, s * .24), .012);
});
tube('black', [port(0).add(V(-.060, 0, .040)), port(0).add(V(-.085, -.07, .085)), V(-.110, .400, .165), V(-.150, .280, .175), V(-.260, .235, .195)], .0240, 18, 10);

// ── Saddle: deep rider's scoop, stepped passenger pad, lime piping ──────────────────────────────────────────────
loft('leather', [
  { x: -.135, y: .792, up: .012, down: .016, w: .040, n: 2.2 }, { x: -.180, y: .762, up: .022, down: .030, w: .082, n: 2.4 },
  { x: -.260, y: .698, up: .026, down: .040, w: .138, n: 2.7 }, { x: -.355, y: .668, up: .028, down: .040, w: .178, n: 2.8 },
  { x: -.455, y: .690, up: .042, down: .055, w: .186, n: 2.7 }, { x: -.530, y: .742, up: .070, down: .090, w: .172, n: 2.5 },
  { x: -.580, y: .775, up: .085, down: .105, w: .150, n: 2.4 }, { x: -.612, y: .780, up: .055, down: .100, w: .125, n: 2.3 },
], 28, 1.1);
loft('leather', [
  { x: -.590, y: .785, up: .040, down: .060, w: .110, n: 2.4 }, { x: -.625, y: .795, up: .060, down: .070, w: .138, n: 2.6 },
  { x: -.740, y: .792, up: .056, down: .070, w: .142, n: 2.7 }, { x: -.850, y: .775, up: .048, down: .060, w: .118, n: 2.5 }, { x: -.895, y: .762, up: .018, down: .040, w: .076, n: 2.2 },
], 26, 1.1);
both(s => tube('lime', [V(-.165, .776, s * .070), V(-.255, .708, s * .131), V(-.355, .680, s * .172), V(-.455, .712, s * .176), V(-.530, .787, s * .146), V(-.572, .842, s * .080), V(-.580, .861, 0)], .0036, 24, 5));
both(s => tube('lime', [V(-.640, .844, s * .108), V(-.740, .838, s * .112), V(-.835, .819, s * .090), V(-.872, .807, 0)], .0032, 18, 5));

// ── Rear mudguard, lamps, plate ─────────────────────────────────────────────────────────────────────────────────
fender('gloss', REAR, .352, .250, 48, 176, .070);
rod('black', V(-.45, .55, 0), V(-.62, .62, 0), .06, .05, 14);
const TAIL = V(-1.222, .470, .152);
both(s => {
  put('black', new THREE.BoxGeometry(.060, .235, .062).rotateZ(-.08).translate(-1.190, .470, s * .152));
  put('taillight', new THREE.BoxGeometry(.012, .205, .024).rotateZ(-.08).translate(TAIL.x, TAIL.y, s * .163));
  put('amber', new THREE.BoxGeometry(.010, .150, .013).rotateZ(-.08).translate(TAIL.x + .001, TAIL.y, s * .137));
  rod('black', V(-.95, .60, s * .10), V(-1.18, .52, s * .14), .012);
});
box('black', .012, .110, .190, -1.196, .370, 0, -.12); box('grip', .003, .096, .176, -1.2035, .370, 0, -.12);
box('taillight', .014, .012, .120, -1.196, .438, 0, -.12);

// ── Panniers: hard cases tapering to the ground, lids with a hinge line and a side marker ───────────────────────
both(s => {
  // The outer wall leans in towards the bottom and the tail; the inner wall stays upright by the wheel.
  const lean = q => { const out = THREE.MathUtils.clamp((s * q.z - .195) / .25, 0, 1); q.z -= s * out * (Math.max(0, .64 - q.y) * .22 + Math.max(0, -.95 - q.x) * .10); };
  plate('pannier', [[-1.316, .432], [-1.282, .366], [-1.220, .352], [-.800, .338], [-.760, .346], [-.655, .445], [-.548, .612], [-.548, .642], [-1.226, .642]], .250, s * .320, .022, [], lean);
  plate('gloss', [[-1.224, .650], [-.546, .650], [-.560, .690], [-.640, .738], [-.700, .744], [-1.020, .726], [-1.190, .690]], .242, s * .318, .026, [], lean);
  plate('grip', [[-1.212, .640], [-.556, .640], [-.556, .653], [-1.212, .653]], .232, s * .318, .002, [], lean);
  plate('leather', [[-.965, .735], [-.655, .748], [-.690, .754], [-.930, .744]], .150, s * .318, .004);
  box('black', .195, .030, .014, -1.000, .612, s * .440); box('taillight', .140, .018, .006, -1.015, .612, s * .4475);
  put('chrome', new THREE.CylinderGeometry(.010, .010, .008, 16).rotateX(Math.PI / 2).translate(-.925, .612, s * .448));
  rod('black', V(-.62, .50, s * .13), V(-.70, .50, s * .21), .013);
});

const { unit, k, triangles, bytes, metres } = await pack(OUT);
const manifest = { name: 'Longhaul 121', source: 'scripts/build-longhaul.mjs (original design, modelled in code)', triangles, bytes, metres,
  axis: 'Y-up, +X nose, grounded, unit length', unit: { perMetre: +k.toFixed(4), frontAxle: unit(FRONT), frontRadius: +(FRONT.r * k).toFixed(4), rearAxle: unit(REAR), rearRadius: +(REAR.r * k).toFixed(4),
    grip: unit(GRIP), board: unit(V(.14, .264, .285)), saddle: unit(V(-.355, .696)), headlight: unit(V(.898, .985)), tail: unit(TAIL), frontSignal: unit(along(.345).addScaledVector(square, .051).setZ(.112)), rearSignal: unit(TAIL.clone().setZ(.137)) } };
for (const key of ['frontAxle', 'rearAxle']) manifest.unit[key][2] = 0;
await fs.writeFile(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify(manifest, null, 1));
