// The ridden horse's face and the saddles the saddle shop sells, modelled with Bob and fitted to the farm horse:
// every piece is laid on its skin by casting rays at livestock/horse.glb. Rebuild after the horse changes:
//   node scripts/build-horse-tack.mjs      (needs `bob` on the PATH)
// Writes client/public/models/horse-tack/horse-tack.pipe and .glb. The GLB's parts are named face_* and
// saddle_<style>_*, in the horse model's own units (it faces +X, stands on y = 0); HorseFigure.ts reads them.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

globalThis.self ??= globalThis;
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'client/public/models/horse-tack');

const file = await readFile(path.join(root, 'client/public/models/livestock/horse.glb'));
const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
const horse = scene.children[0];
horse.morphTargetInfluences?.fill(0);
horse.material.side = THREE.DoubleSide;
horse.updateMatrixWorld(true);

const ray = new THREE.Raycaster();
const v = (x, y, z) => new THREE.Vector3(x, y, z);
/** The first skin met coming in from `from` towards `dir`. */
const cast = (from, dir) => {
  ray.set(from, dir.clone().normalize());
  const hit = ray.intersectObject(horse, false)[0];
  if (!hit) throw new Error(`Nothing of the horse from ${from.toArray()} towards ${dir.toArray()}`);
  return hit.point;
};
/** The side of the head at (x, y): `side` 1 is the horse's right (+Z). `lift` stands proud of the skin. */
const flank = (x, y, side, lift = 0) => cast(v(x, y, side), v(0, 0, -side)).add(v(0, 0, side * lift));
/** The top of the head or neck at (x, z). */
const top = (x, z, lift = 0) => cast(v(x, 1.2, z), v(0, -1, 0)).add(v(0, lift, 0));
/** The front of the face at height y, looking back along the head. */
const brow = (x, z, lift = 0) => {
  const dir = v(-0.6, -0.8, 0);
  return cast(v(x, 0.9, z).addScaledVector(dir, -0.3), dir).addScaledVector(dir, -lift);
};

// ── Bob ──────────────────────────────────────────────────
// Bob is Z up and its GLB is Y up: Bob (x, y, z) is the game's (x, z, -y).
const n = value => Number(value.toFixed(5));
const at = p => `(${n(p.x)},${n(-p.z)},${n(p.y)})`;
const list = points => `[${points.map(at).join(',')}]`;
const look = (color, roughness, metallic = 0) => `mat(color="${color}",roughness=${roughness},metallic=${metallic})`;
const lines = [];
const part = (name, shapes, material) => {
  const body = shapes.length === 1 ? shapes[0] : `join(${shapes.join(',\n  ')})`;
  lines.push(`${name} = ${body} | ${material} | smooth(50)`);
};
const tube = (points, radius) => `tube(${list(points)}, ${Array.isArray(radius) ? `[${radius.map(n)}]` : n(radius)}, segs=8)`;
/** A squashed ball lying on the side of the head, turned with the head's taper. */
const bead = (centre, rx, ry, rz, turn = 0, tilt = 0) =>
  `sphere(1, segs=16, rings=10) | scale(${n(rx)},${n(ry)},${n(rz)}) | rot(0,${n(tilt)},${n(turn)}) | move(${n(centre.x)},${n(-centre.z)},${n(centre.y)})`;
/** How far the side of the head turns in towards the nose at (x, y), in Bob's degrees about the upright. */
const taper = (x, y, side) => THREE.MathUtils.radToDeg(Math.atan((flank(x + 0.008, y, side).z - flank(x - 0.008, y, side).z) / 0.016));

// ── The face ─────────────────────────────────────────────
const EYE = { x: 0.372, y: 0.752 }, NOSTRIL = { x: 0.475, y: 0.674 };
const eyes = [], whites = [], pupils = [], glints = [], lids = [], nostrils = [], rims = [], mouth = [], blaze = [], forelock = [];
for (const side of [-1, 1]) {
  const turn = -taper(EYE.x, EYE.y, side);
  const eye = flank(EYE.x, EYE.y, side, -0.001);
  eyes.push(bead(eye, 0.0145, 0.0058, 0.0108, turn, 8));
  // The white at either corner is what shows on a dark coat from the saddle or the street.
  for (const dx of [-0.0095, 0.0095]) whites.push(bead(eye.clone().add(v(dx, -dx * 0.12, side * 0.0036)), 0.0046, 0.0022, 0.0046, turn));
  pupils.push(bead(eye.clone().add(v(0.0008, 0, side * 0.0048)), 0.0082, 0.0018, 0.0072, turn, 8));
  glints.push(bead(eye.clone().add(v(0.0042, 0.0032, side * 0.0068)), 0.003, 0.0014, 0.003, turn));
  // Upper and lower lids, each following the skull round the eye.
  const lid = (rise, reach) => [-1, -0.5, 0, 0.5, 1].map(t =>
    flank(EYE.x + t * 0.0165 * reach, EYE.y + rise * (1 - t * t) - t * 0.002, side, 0.0036));
  lids.push(tube(lid(0.012, 1), [0.0016, 0.0028, 0.0032, 0.0028, 0.0016]));
  lids.push(tube(lid(-0.01, 0.9), [0.0012, 0.0018, 0.002, 0.0018, 0.0012]));
  const nose = flank(NOSTRIL.x, NOSTRIL.y, side, -0.0008);
  const noseTurn = -taper(NOSTRIL.x, NOSTRIL.y, side);
  nostrils.push(bead(nose, 0.0062, 0.0034, 0.0092, noseTurn, 38));
  rims.push(tube([[-0.007, 0.006], [0.001, 0.0115], [0.0085, 0.006], [0.008, -0.003]]
    .map(([dx, dy]) => flank(NOSTRIL.x + dx, NOSTRIL.y + dy, side, 0.0012)), [0.0016, 0.003, 0.0028, 0.0014]));
  mouth.push(tube([[0.492, 0.646], [0.478, 0.643], [0.464, 0.643], [0.450, 0.647]]
    .map(([x, y]) => flank(x, y, side, 0.0006)), [0.0022, 0.0022, 0.0018, 0.001]));
}
// A white blaze down the nose, half sunk in the skin.
blaze.push(tube([0.362, 0.378, 0.396, 0.415, 0.436, 0.455, 0.47].map(x => brow(x, 0, -0.0062)),
  [0.0095, 0.016, 0.0135, 0.0105, 0.01, 0.0115, 0.009]));
// A forelock falling between the ears.
for (const [z, end, sway] of [[-0.016, 0.372, -0.006], [-0.004, 0.388, 0.003], [0.01, 0.38, -0.002], [0.019, 0.362, 0.006]]) {
  forelock.push(tube([top(0.312, z * 0.4, 0.002), top(0.336, z * 0.8, 0.012), top((0.336 + end) / 2, z + sway, 0.009), top(end, z + sway * 1.6, 0.003)],
    [0.009, 0.0075, 0.0055, 0.0008]));
}
part('face_eyes', eyes, look('#5a3214', 0.14));
part('face_whites', whites, look('#e9e3d8', 0.35));
part('face_pupils', pupils, look('#0b0807', 0.1));
part('face_glints', glints, look('#ffffff', 0.2));
part('face_lids', lids, look('#3b2a23', 0.8));
part('face_nostrils', nostrils, look('#160d0c', 0.9));
part('face_rims', rims, look('#43302a', 0.75));
part('face_mouth', mouth, look('#2a1a17', 0.8));
part('face_blaze', blaze, look('#efe8dc', 0.9));
part('face_forelock', forelock, look('#2c211c', 0.95));

// ── The saddles ──────────────────────────────────────────
/** The skin of the back at x, `a` radians round from the spine towards +Z, and `gap` above it. */
const back = (x, a, gap) => {
  const middle = v(x, 0.47, 0), away = v(0, Math.cos(a), Math.sin(a));
  ray.set(middle.clone().addScaledVector(away, 0.4), away.clone().negate());
  const hits = ray.intersectObject(horse, false).filter(hit => hit.distance > 0.2 && hit.distance <= 0.4);
  const radius = hits.length ? 0.4 - hits[hits.length - 1].distance : 0.1;
  return middle.addScaledVector(away, radius + gap);
};
/** Along the back at `u` of the way from x0 to x1: the ends draw in down the flanks (`s` -1..1), so corners are round. */
const reachX = (x0, x1, u, s) => (x0 + x1) / 2 + (u - 0.5) * (x1 - x0) * (1 - (x1 - x0 < 0.2 ? 0.34 : 0.14) * s ** 4);
const range = count => Array.from({ length: count + 1 }, (_, i) => i / count);
/** A sheet over the back from x0 to x1; `down(u)` radians either side, `gap(u, a)` off the skin, `t` thick. */
const sheet = (x0, x1, down, gap, t = 0.004, [columns, rows] = [12, 20]) =>
  `sheet([${range(columns).map(u => list(range(rows).map(s => {
    const a = (s * 2 - 1) * down(u);
    return back(reachX(x0, x1, u, s * 2 - 1), a, gap(u, a) + t / 2);
  }))).join(',\n  ')}], t=${t})`;
const smooth = THREE.MathUtils.smoothstep;
/** Piping along one side of a sheet: `s` -1..1 across it, or along one end at `u`. */
const along = (x0, x1, down, gap, side, radius) =>
  tube(range(14).map(u => back(reachX(x0, x1, u, side), side * down(u), gap(u, side * down(u)) + 0.004)), radius);
/** `inset` in from the end at `u` of the sheet from x0 to x1. */
const across = (x0, x1, u, inset, down, gap, radius, reach = 1) =>
  tube(range(18).map(s => {
    const side = (s * 2 - 1) * reach, a = side * down(u);
    return back(reachX(x0, x1, u, side) + (u ? -inset : inset), a, gap(u, a) + 0.004);
  }), radius);
/** Where the rider sits: the middle of the seat stands this far off the spine, whatever the saddle. */
const seatGap = (pommel, cantle) => (u, a) => {
  const spine = Math.max(0, 1 - (a / 0.62) ** 2);
  return 0.01 + spine * (0.014 + cantle * (1 - smooth(u, 0, 0.32)) + pommel * smooth(u, 0.68, 1));
};
const lay = lift => () => lift;
/** A horn on the pommel. */
const horn = (x, gap) => {
  const foot = back(x, 0, gap);
  return [tube([foot, foot.clone().add(v(0.004, 0.024, 0)), foot.clone().add(v(0.008, 0.034, 0))], [0.012, 0.0075, 0.008]),
    bead(foot.clone().add(v(0.0085, 0.035, 0)), 0.013, 0.012, 0.0065)];
};
const studs = (x0, x1, down, gap, count, radius) => [-1, 1].flatMap(side => range(count).map(u => {
  const p = back(reachX(x0, x1, u, side), side * down(u), gap(u, side * down(u)) + 0.006);
  return `sphere(${radius}, segs=10, rings=6, at=${at(p)})`;
}));

const STEEL = look('#c3c6ca', 0.3, 0.9), GOLD = look('#d9ab3c', 0.28, 0.95);

// Farm: the plain brown saddle on a red wool blanket.
{
  const seat = seatGap(0.024, 0.032), blanket = () => 1.3, pad = () => 1.12;
  part('saddle_farm_blanket', [sheet(-0.18, 0.03, blanket, lay(0.004))], look('#8c3129', 0.95));
  part('saddle_farm_stripe', [across(-0.18, 0.03, 0, 0.008, blanket, lay(0.006), 0.0028), across(-0.18, 0.03, 1, 0.008, blanket, lay(0.006), 0.0028)], look('#e6d2a4', 0.9));
  part('saddle_farm_seat', [sheet(-0.155, 0.012, pad, seat, 0.007)], look('#6b3d20', 0.55));
  part('saddle_farm_piping', [along(-0.155, 0.012, pad, seat, -1, 0.0032), along(-0.155, 0.012, pad, seat, 1, 0.0032),
    across(-0.155, 0.012, 0, 0.002, pad, seat, 0.0045, 0.75), across(-0.155, 0.012, 1, 0.002, pad, seat, 0.0045, 0.6)], look('#3d200f', 0.5));
}
// English: a small flat black saddle with knee flaps, on a white quilted cloth.
{
  const seat = seatGap(0.014, 0.02), pad = u => 0.62 + 0.52 * Math.sin(Math.PI * smooth(u, 0.2, 1)), cloth = u => 1.22 - 0.12 * u;
  part('saddle_english_blanket', [sheet(-0.165, 0.022, cloth, lay(0.004))], look('#eceae3', 0.95));
  part('saddle_english_binding', [along(-0.165, 0.022, cloth, lay(0.004), -1, 0.0032), along(-0.165, 0.022, cloth, lay(0.004), 1, 0.0032)], look('#1d2c52', 0.8));
  part('saddle_english_seat', [sheet(-0.145, 0.005, pad, seat, 0.006)], look('#211915', 0.38));
  part('saddle_english_piping', [across(-0.145, 0.005, 0, 0.002, pad, seat, 0.0042), across(-0.145, 0.005, 1, 0.002, pad, seat, 0.004, 0.85),
    along(-0.145, 0.005, pad, seat, -1, 0.0022), along(-0.145, 0.005, pad, seat, 1, 0.0022)], look('#3a2a22', 0.4));
  part('saddle_english_studs', studs(-0.138, -0.11, pad, seat, 1, 0.0042), STEEL);
}
// Western: a deep tan stock saddle with a horn, broad skirts and a striped blanket.
{
  const seat = seatGap(0.036, 0.048), pad = () => 1.2, skirt = () => 1.32, blanket = () => 1.45;
  part('saddle_western_blanket', [sheet(-0.2, 0.045, blanket, lay(0.004))], look('#2f6f6a', 0.95));
  part('saddle_western_stripe', [[0, 0.008], [0, 0.018], [1, 0.017], [1, 0.007]].map(([u, inset]) => across(-0.2, 0.045, u, inset, blanket, lay(0.006), 0.0032)), look('#d8662f', 0.9));
  part('saddle_western_skirt', [sheet(-0.178, 0.02, skirt, lay(0.0095), 0.005)], look('#8a5528', 0.6));
  part('saddle_western_seat', [sheet(-0.158, 0.014, pad, seat, 0.009)], look('#b4763a', 0.55));
  part('saddle_western_horn', horn(-0.002, seat(0.92, 0) + 0.004), look('#7a4520', 0.45));
  part('saddle_western_tooling', [along(-0.178, 0.02, skirt, lay(0.0095), -1, 0.0036), along(-0.178, 0.02, skirt, lay(0.0095), 1, 0.0036),
    across(-0.158, 0.014, 0, 0.003, pad, seat, 0.0062, 0.7), across(-0.158, 0.014, 1, 0.003, pad, seat, 0.0055, 0.6)], look('#5a3216', 0.5));
  part('saddle_western_conchos', studs(-0.165, 0.008, skirt, lay(0.0095), 2, 0.006), STEEL);
}
// Royal: crimson velvet and gold, with a long parade cloth.
{
  const seat = seatGap(0.03, 0.04), pad = () => 1.08, cloth = u => 1.62 - 0.1 * Math.sin(Math.PI * u);
  part('saddle_royal_blanket', [sheet(-0.235, 0.048, cloth, lay(0.004))], look('#20316b', 0.85));
  part('saddle_royal_trim', [along(-0.235, 0.048, cloth, lay(0.005), -1, 0.0055), along(-0.235, 0.048, cloth, lay(0.005), 1, 0.0055),
    across(-0.235, 0.048, 0, 0.002, cloth, lay(0.005), 0.005), across(-0.235, 0.048, 1, 0.002, cloth, lay(0.005), 0.005)], GOLD);
  part('saddle_royal_seat', [sheet(-0.155, 0.012, pad, seat, 0.008)], look('#8d1226', 0.72));
  part('saddle_royal_gilt', [along(-0.155, 0.012, pad, seat, -1, 0.0038), along(-0.155, 0.012, pad, seat, 1, 0.0038),
    across(-0.155, 0.012, 0, 0.002, pad, seat, 0.0062, 0.72), across(-0.155, 0.012, 1, 0.002, pad, seat, 0.0058, 0.6),
    ...horn(-0.002, seat(0.92, 0)), ...studs(-0.22, 0.032, cloth, lay(0.004), 6, 0.0055)], GOLD);
}

await mkdir(out, { recursive: true });
const pipe = path.join(out, 'horse-tack.pipe');
await writeFile(pipe, `# Written by scripts/build-horse-tack.mjs: change that and run it again.\n${lines.join('\n')}\n`);
console.log(execFileSync('bob', ['eval', pipe, '--scene', '--out', path.join(out, 'horse-tack.glb')], { encoding: 'utf8', maxBuffer: 1 << 25 }));
