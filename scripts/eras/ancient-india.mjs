/** Ancient India, 415 AD: a trading city of the Deccan in the age of the Guptas. */
import {
  CELL, COMMON, HATS, THREE, addBox, addCone, addCyl, addSphere, at, bar, carried, corners, dome, doorway, drawn, elephant, flag, frustum,
  gable, hipRoof, horse, hull, jar, jetty, lathe, lot, mat, named, ox, person, pond, porch, put, ridden, rider, rod, sacks,
  sitter, spread, stall, steps, still, thatchCone, tiers, train, tree, vault, windows, yardWall,
} from '../lib/eraModelKit.mjs';
import GHAT from '../../client/src/world/riverGhatLayout.json' with { type: 'json' };
import ARENA from '../../client/src/world/festivalArenaLayout.json' with { type: 'json' };

const M = {
  ...COMMON,
  sand: mat(0xd9b27c, { roughness: 0.94 }),
  sandPale: mat(0xead0a2, { roughness: 0.94 }),
  sandRed: mat(0xb8623f, { roughness: 0.94 }),
  brick: mat(0xb4583a, { roughness: 0.95 }),
  plaster: mat(0xf3e9d3, { roughness: 0.93 }),
  ochre: mat(0xd9983a, { roughness: 0.92 }),
  tile: mat(0xa8492f, { roughness: 0.9 }),
  tileDark: mat(0x7d3322, { roughness: 0.92 }),
  teak: mat(0x6f4125, { roughness: 0.86 }),
  basalt: mat(0x5a5350, { roughness: 0.97 }),
  basaltPale: mat(0x7a706a, { roughness: 0.97 }),
  saffron: mat(0xe58a1f, { roughness: 0.85 }),
  turmeric: mat(0xf0b92e, { roughness: 0.85 }),
  madder: mat(0xb02c33, { roughness: 0.85 }),
  indigo: mat(0x2c4a86, { roughness: 0.85 }),
  peacock: mat(0x147a7e, { roughness: 0.8 }),
  lotus: mat(0xe58fae, { roughness: 0.85 }),
  cotton: mat(0xf4eee0, { roughness: 0.95 }),
  skin: mat(0x9a6540, { roughness: 0.8 }),
  elephant: mat(0x726a68, { roughness: 0.96 }),
  zebu: mat(0xe9e1d2, { roughness: 0.92 }),
  zebuGrey: mat(0xa69c90, { roughness: 0.92 }),
  chestnut: mat(0x86502f, { roughness: 0.88 }),
  copper: mat(0xb06a3a, { roughness: 0.45, metalness: 0.35 }),
  spice: mat(0xc85a23, { roughness: 0.97 }),
};
const farmer = { robe: M.cotton, skin: M.skin, bare: true, hat: HATS.turban(M.cotton), skirt: 0.45, sash: M.madder };
const porter = { robe: M.saffron, skin: M.skin, bare: true, hat: HATS.turban(M.madder), skirt: 0.45, sash: M.madder };
const merchant = { robe: M.peacock, skin: M.skin, legs: M.cotton, hat: HATS.turban(M.turmeric), skirt: 0.6, sash: M.gold };
const monk = { robe: M.saffron, skin: M.skin, skirt: 0.75, sash: M.ochre };
const noble = { robe: M.madder, skin: M.skin, hat: HATS.turban(M.gold), skirt: 0.55, sash: M.gold };
const guard = { robe: M.indigo, skin: M.skin, legs: M.cotton, hat: HATS.turban(M.madder), skirt: 0.45, sash: M.black };

/** A carved column: square foot, round shaft, bell and block. */
function pillar(g, x, y, z, h, r = 0.18, m = M.sand) {
  addBox(g, r * 2.6, h * 0.12, r * 2.6, m, x, y, z); addCyl(g, r * 0.9, r, h * 0.72, m, x, y + h * 0.12, z, 10);
  lathe(g, [[0, 0], [r, 0], [r * 1.5, h * 0.05], [r * 1.05, h * 0.1], [0, h * 0.1]], m, x, y + h * 0.82, z, 12); addBox(g, r * 3, h * 0.08, r * 2.6, m, x, y + h * 0.92, z);
}
const colonnade = (g, x, y, z, w, h, n, m = M.sand, r = 0.18) => { spread(n, w - r * 3, px => pillar(g, x + px, y, z, h, r, m)); addBox(g, w, 0.32, r * 3.4, m, x, y + h, z); };

/** The horseshoe arch over a doorway, as on cave halls and wooden gables. */
function chaitya(g, x, y, z, w, m = M.sandPale, dark = M.black, depth = 0.3) {
  const h = w * 0.62, s = new THREE.Shape(); s.moveTo(-w * 0.4, 0); s.bezierCurveTo(-w * 0.72, h * 0.5, -w * 0.45, h, 0, h * 1.35); s.bezierCurveTo(w * 0.45, h, w * 0.72, h * 0.5, w * 0.4, 0);
  put(g, new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 }), m, x, y, z); put(g, new THREE.CylinderGeometry(w * 0.33, w * 0.33, 0.1, 18).rotateX(Math.PI / 2), dark, x, y + h * 0.5, z + depth);
}

/** A temple tower of curving tiers with a ribbed stone and a pot on top. */
function shikhara(g, x, y, z, w, h, m = M.sand, trim = M.sandRed) {
  const n = 9;
  for (let i = 0; i < n; i++) {
    const t = i / n, k = w * (1 - 0.62 * t ** 1.7), s = h * 0.8 / n;
    addBox(g, k, s * 0.74, k * 0.84, m, x, y + i * s, z); addBox(g, k * 0.84, s * 0.74, k, m, x, y + i * s, z); addBox(g, k * 0.44, s * 0.9, k * 1.07, m, x, y + i * s, z); addBox(g, k * 1.07, s * 0.9, k * 0.44, m, x, y + i * s, z); addBox(g, k * 0.93, s * 0.28, k * 0.93, trim, x, y + (i + 0.72) * s, z);
  }
  const top = y + h * 0.8, r = w * 0.25; addCyl(g, r * 0.8, r * 0.8, h * 0.04, m, x, top, z, 12); put(g, new THREE.SphereGeometry(r * 1.25, 16, 8).scale(1, 0.36, 1), trim, x, top + h * 0.075, z); lathe(g, [[0, 0], [r * 0.3, 0], [r * 0.5, h * 0.03], [r * 0.15, h * 0.07], [0, h * 0.13]], M.gold, x, top + h * 0.11, z, 10);
}

/**
 * The river ghat: stairs up from the street, a terrace with a shrine and a pavilion, and broad steps down into the
 * water. Built at GHAT.cell units to a lot's cell and to the height of the game's people (about 0.8 here). Everyone on it
 * is the game's own: client/src/world/RiverGhat.ts places them, and what can be walked on, by the same layout.
 */
function riverGhat(g) {
  const { half, back, base, terrace, rise, street, steps: s, wet, shrine, pavilion: p, umbrellas } = GHAT;
  // Tells the game that nobody is painted on, and how large to draw it: the steps run on past the lot into the water.
  Object.assign(g.userData, { riverGhat: true, unitsPerCell: GHAT.cell, keepOrigin: true });
  const n = Math.round((terrace - base) / rise), recess = back + (n - 1) * street.run, W = half * 2, side = half - street.half;
  addBox(g, W, terrace, s.z - recess, M.sand, 0, 0, (s.z + recess) / 2);
  for (const k of [-1, 1]) addBox(g, side, terrace, recess - back, M.sand, k * (street.half + side / 2), 0, (recess + back) / 2);
  for (let i = 1; i < n; i++) addBox(g, street.half * 2, base + i * rise, recess - back - (i - 1) * street.run, i % 2 ? M.sandPale : M.sand, 0, 0, (recess + back + (i - 1) * street.run) / 2);
  // Paving, with a red border along the edge of the terrace.
  addBox(g, W, 0.02, 0.3, M.sandRed, 0, terrace, s.z - 0.15);
  for (const k of [-1, 1]) addBox(g, 0.2, 0.3, recess - back, M.sandRed, k * (street.half + 0.1), terrace, (recess + back) / 2);
  for (const k of [-1, 1]) addBox(g, side - 0.2, 0.34, 0.16, M.ochre, k * (street.half + 0.2 + (side - 0.2) / 2), terrace, back + 0.08);
  // The dry steps, and the wet ones that the river covers.
  for (let i = 1; i <= s.count; i++) {
    const top = terrace - i * rise, z = s.z + (i - 1) * s.run;
    addBox(g, W, top + 1, s.run, i % 2 ? M.sandPale : M.sand, 0, -1, z + s.run / 2);
    addBox(g, W, 0.012, 0.07, M.sandRed, 0, top, z + s.run - 0.05);
  }
  const shore = s.z + s.count * s.run;
  for (let i = 1; i <= wet.count; i++) addBox(g, wet.half * 2, 1, wet.run, i % 2 ? M.sand : M.sandPale, 0, base - i * wet.rise - 1, shore + (i - 0.5) * wet.run);
  // Mooring posts at the corners, where the boats land.
  for (const x of [-5.1, -3.2, 3.2, 5.1]) { addCyl(g, 0.045, 0.06, 1.35, M.teak, x, -1, shore + 0.1, 8); addCyl(g, 0.065, 0.065, 0.05, M.madder, x, 0.22, shore + 0.1, 8); }
  // The shrine, its door to the river.
  const w = shrine.size;
  addBox(g, w + 0.3, 0.14, w + 0.3, M.sandRed, shrine.x, terrace, shrine.z); addBox(g, w, 1.5, w, M.sandPale, shrine.x, terrace + 0.14, shrine.z); addBox(g, w + 0.24, 0.12, w + 0.24, M.sandRed, shrine.x, terrace + 1.64, shrine.z);
  shikhara(g, shrine.x, terrace + 1.76, shrine.z, w * 0.94, 3.1); addBox(g, 0.84, 1.16, 0.06, M.ochre, shrine.x, terrace + 0.14, shrine.z + w / 2); addBox(g, 0.62, 1.02, 0.08, M.black, shrine.x, terrace + 0.14, shrine.z + w / 2 + 0.01);
  for (const k of [-1, 1]) { addCyl(g, 0.03, 0.09, 0.5, M.gold, shrine.x + k * 0.75, terrace, shrine.z + w / 2 + 0.45, 10); addCyl(g, 0.13, 0.05, 0.07, M.gold, shrine.x + k * 0.75, terrace + 0.5, shrine.z + w / 2 + 0.45, 12); addCone(g, 0.035, 0.12, M.turmeric, shrine.x + k * 0.75, terrace + 0.57, shrine.z + w / 2 + 0.45, 6); }
  // The pavilion, open on all sides, with a bench along its back.
  const d = p.half * 2;
  for (const a of [-1, 1]) for (const b of [-1, 1]) pillar(g, p.x + a * (p.half - 0.15), terrace, p.z + b * (p.half - 0.15), p.height, 0.09, M.sandRed);
  addBox(g, d + 0.3, 0.16, d + 0.3, M.sandRed, p.x, terrace + p.height + 0.1, p.z); dome(g, p.half * 0.86, M.plaster, p.x, terrace + p.height + 0.26, p.z, 0.8, 24); lathe(g, [[0, 0], [0.1, 0.03], [0.04, 0.12], [0, 0.34]], M.gold, p.x, terrace + p.height + 0.24 + p.half * 0.68, p.z, 10);
  addBox(g, d - 0.7, 0.22, 0.4, M.sandPale, p.x, terrace, p.z - p.half + 0.35);
  // Umbrellas of palm leaf, pots, washing spread to dry, and flags.
  umbrellas.forEach(([x, z], i) => { const y = terrace - Math.ceil((z - s.z) / s.run) * rise; addCyl(g, 0.03, 0.035, 1.35, M.teak, x, y, z, 6); thatchCone(g, 0.95, 0.32, M.thatch, x, y + 1.25, z, 18); addCyl(g, 0.1, 0.13, 0.08, i % 2 ? M.basalt : M.sandRed, x, y, z, 10); });
  [[-1.75, -2.1], [-1.95, -1.8], [-1.7, -1.55], [2.0, 0.1], [2.25, 0.2]].forEach(([x, z], i) => jar(g, x, terrace, z, 0.42, i % 2 ? M.clay : M.copper));
  [[-4.6, 3, M.saffron], [-3.7, 3, M.indigo], [4.3, 4, M.madder], [3.5, 4, M.turmeric], [4.6, 2, M.peacock], [-4.7, 5, M.lotus]].forEach(([x, row, m]) => addBox(g, 0.7, 0.014, 0.78, m, x, terrace - row * rise, s.z + (row - 0.5) * s.run));
  for (const k of [-1, 1]) flag(g, k * (half - 0.25), terrace, back + 0.4, 2.3, k > 0 ? M.saffron : M.madder, { w: 0.7, tall: 0.42 });
}

/** A stupa: drum, dome, railed box and a mast of parasols. */
function stupa(g, x, y, z, r, m = M.plaster, rail = true) {
  addCyl(g, r * 1.16, r * 1.2, r * 0.3, M.sand, x, y, z, 32); dome(g, r, m, x, y + r * 0.28, z, 0.86, 28); addBox(g, r * 0.56, r * 0.24, r * 0.56, M.sand, x, y + r * 1.1, z); addCyl(g, r * 0.03, r * 0.04, r * 0.85, M.teak, x, y + r * 1.3, z, 6);
  [0.3, 0.23, 0.15].forEach((k, i) => addCyl(g, r * k * 0.8, r * k, r * 0.05, M.gold, x, y + r * (1.5 + i * 0.2), z, 16));
  if (rail) { const R = r * 1.42, n = 28; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (Math.abs(Math.sin(a - Math.PI / 2)) < 0.14 && Math.sin(a) > 0) continue; addBox(g, 0.13, r * 0.3, 0.13, M.sandRed, x + Math.cos(a) * R, y, z + Math.sin(a) * R, -a); } for (const k of [0.13, 0.28]) put(g, new THREE.TorusGeometry(R, 0.055, 5, 40, Math.PI * 1.9).rotateX(Math.PI / 2).rotateY(-Math.PI * 0.55), M.sandRed, x, y + r * k, z); }
}

/** A torana: two posts and three curved beams. */
function torana(g, x, y, z, w, h, m = M.sandRed) {
  for (const s of [-1, 1]) { addBox(g, w * 0.13, h, w * 0.13, m, x + s * w * 0.34, y, z); addSphere(g, w * 0.07, m, x + s * w * 0.34, y + h * 1.02, z, 8); }
  for (let i = 0; i < 3; i++) { const b = put(g, new THREE.TorusGeometry(w * 1.6, w * 0.05, 6, 14, 0.66).rotateZ(Math.PI / 2 - 0.33), m, x, y + h * (0.72 + i * 0.15) - w * 1.6 + 0.12, z); b.scale.z = 1.5; for (const s of [-1, 1]) put(g, new THREE.CylinderGeometry(w * 0.075, w * 0.075, w * 0.13, 12).rotateX(Math.PI / 2), m, x + s * w * 0.52, y + h * (0.7 + i * 0.15) - w * 0.04, z); }
  addCyl(g, w * 0.09, w * 0.09, 0.12, M.gold, x, y + h * 1.12, z, 14).rotation.x = Math.PI / 2;
}

/** A town house of plaster and teak: flat or tiled roof, balcony and arched windows. */
function house(g, { w, h, d, x = 0, y = 0.3, z = 0, rows = 1, wall = M.plaster, roof = 'tile', balcony = false, clear = 1.3 }) {
  const b = { w, h, d, x, y, z }; addBox(g, w, h, d, wall, x, y, z); addBox(g, w + 0.16, 0.45, d + 0.16, M.brick, x, y, z);
  windows(g, b, { rows, first: 1.1, rise: 2.6, win: [0.75, 0.95], pane: M.teak, frame: M.ochre, gap: 2.1, clear, arch: true }); doorway(g, b, 1.2, 2.1, { leaf: M.teak, frame: M.madder });
  if (rows > 1) addBox(g, w + 0.2, 0.16, d + 0.2, M.sandRed, x, y + 2.75, z);
  if (balcony) { addBox(g, w * 0.6, 0.14, 1.2, M.teak, x, y + 2.75, z + d / 2 + 0.6); spread(5, w * 0.56, p => addBox(g, 0.09, 0.8, 0.09, M.teak, x + p, y + 2.9, z + d / 2 + 1.1)); addBox(g, w * 0.6, 0.09, 0.09, M.teak, x, y + 3.65, z + d / 2 + 1.1); for (const s of [-1, 1]) addCyl(g, 0.09, 0.1, 2.75, M.teak, x + s * w * 0.27, y, z + d / 2 + 1.1, 8); }
  if (roof === 'tile') { hipRoof(g, w + 1.2, d * 0.32, d + 1.2, M.tile, x, y + h, z, { cap: M.tileDark }); spread(3, w * 0.4, p => addCone(g, 0.12, 0.5, M.tileDark, x + p, y + h + d * 0.3, z, 7)); }
  else if (roof === 'barrel') { vault(g, d / 2 + 0.35, w + 0.5, M.tile, x, y + h, z, 0.72); for (const s of [-1, 1]) at(g, x + s * (w / 2 + 0.2), y + h, z, s * Math.PI / 2, q => chaitya(q, 0, 0, 0, d * 0.62, M.ochre, M.teak, 0.12)); spread(4, w * 0.8, p => addCone(g, 0.12, 0.5, M.gold, x + p, y + h + d * 0.36 + 0.2, z, 7)); }
  else { addBox(g, w + 0.36, 0.2, d + 0.36, M.sandRed, x, y + h, z); for (const s of [-1, 1]) { addBox(g, w + 0.2, 0.55, 0.22, wall, x, y + h + 0.2, z + s * d / 2); addBox(g, 0.22, 0.55, d + 0.2, wall, x + s * w / 2, y + h + 0.2, z); } }
  return b;
}

/**
 * The festival ground: stands a person can climb round a sand arena, a royal pavilion and a gate. Built to the height of
 * the game's people (about 0.86 here), not of this file's `person`. Everyone on it, the elephants and the chariots are
 * the game's own: client/src/world/FestivalArena.ts places them, and what can be walked on, by the same layout.
 */
function festivalGround(g) {
  const { floor, ring, tiers, stands, pavilion: p, gate } = ARENA;
  // Tells the game that this ground is empty and laid out as it expects.
  g.userData.festivalGround = true;
  addBox(g, 66.4, floor - 0.3, 55.2, M.sand, 0, 0.3, 0);
  for (const [r, top, m] of [[ring.radius + 0.5, ring.top - 0.1, M.sandRed], [ring.radius, ring.top, M.earth]]) addCyl(g, r, r, top - floor, m, 0, floor, 0, 48);
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; addSphere(g, 0.11, [M.saffron, M.turmeric, M.lotus][i % 3], Math.cos(a) * (ring.radius + 0.24), ring.top - 0.06, Math.sin(a) * (ring.radius + 0.24), 6); }
  const { rows, rise, run, aisle, wall, parapet } = tiers, deep = rows * run;
  for (const { x, z, turn, half, aisles } of stands) at(g, x, floor, z, turn * Math.PI / 2, q => {
    for (let i = 0; i < rows; i++) addBox(q, half * 2, rise, deep - i * run, i % 2 ? M.sandPale : M.sand, 0, i * rise, (deep + i * run) / 2);
    // Aisles: a runner of red stone with a half step before every row.
    for (const ax of aisles) for (let i = 0; i < rows; i++) { addBox(q, aisle, rise / 2, run / 2, M.sandRed, ax, i * rise, i * run - run / 4); addBox(q, aisle, 0.015, run / 2, M.sandRed, ax, (i + 1) * rise, (i + 0.25) * run); }
    addBox(q, half * 2 + 0.3, rows * rise + parapet, wall, M.ochre, 0, 0, deep + wall / 2); addBox(q, half * 2 + 0.5, 0.12, wall + 0.16, M.sandRed, 0, rows * rise + parapet, deep + wall / 2);
    // Buttresses behind, and a string of pennants along the top.
    spread(Math.round(half / 2.2), half * 2 - 1, dx => { addBox(q, 0.5, rows * rise * 0.8, 0.28, M.sandRed, dx, 0, deep + wall + 0.1); });
    spread(Math.round(half / 1.6), half * 2 - 0.6, (dx, i) => flag(q, dx, rows * rise + parapet + 0.1, deep + wall / 2, 2.1, [M.saffron, M.madder, M.indigo, M.peacock][i % 4], { w: 0.8, tall: 0.5 }));
  });
  // The royal pavilion, open on every side but the back.
  const mid = (p.front + p.back) / 2, depth = p.front - p.back, rp = p.top - floor;
  addBox(g, p.half * 2, rp, depth, M.sandPale, 0, floor, mid); addBox(g, p.half * 2 + 0.2, 0.14, depth + 0.2, M.sandRed, 0, p.top - 0.14, mid);
  for (let i = 1; i < p.steps; i++) addBox(g, p.stepHalf * 2, rp - i * rise, run, M.sand, 0, floor, p.front + (i - 0.5) * run);
  for (const s of [-1, 1]) addBox(g, 0.4, rp * 0.7, (p.steps - 1) * run, M.sandRed, s * (p.stepHalf + 0.2), floor, p.front + (p.steps - 1) * run / 2);
  addBox(g, 4.8, 0.03, depth - 1.6, M.madder, 0, p.top, mid + 0.4);
  const w = p.half * 2 - 1; addBox(g, w, p.columns, 0.3, M.ochre, 0, p.top, p.back + 0.5);
  for (const dx of [-5, -2.5, 2.5, 5]) addBox(g, 1.3, 1.7, 0.08, [M.madder, M.indigo, M.peacock][Math.abs(Math.round(dx)) % 3], dx, p.top + 0.5, p.back + 0.7);
  colonnade(g, 0, p.top, p.front - 0.6, w, p.columns, 6, M.sandRed, 0.15); for (const s of [-1, 1]) for (const z of [mid - 0.9, mid + 1]) pillar(g, s * (w / 2 - 0.3), p.top, z, p.columns, 0.15, M.sandRed);
  addBox(g, w + 1, 0.3, depth, M.sandRed, 0, p.top + p.columns + 0.3, mid); hipRoof(g, w + 1.6, 1.9, depth + 0.7, M.tile, 0, p.top + p.columns + 0.6, mid, { cap: M.tileDark }); spread(5, 7, dx => addCone(g, 0.14, 0.7, M.gold, dx, p.top + p.columns + 2.35, mid, 8));
  for (const s of [-1, 1]) { at(g, s * 0.75, p.top, p.back + 1.9, 0, q => { addBox(q, 0.95, 0.25, 0.7, M.gold, 0, 0, -0.12); addBox(q, 0.95, 1.2, 0.12, M.madder, 0, 0, -0.5); addSphere(q, 0.12, M.gold, 0, 1.3, -0.5, 8); }); }
  torana(g, 0, 0.3, gate.z, gate.width, gate.height);
}

/** A stone-pillared hall on a plinth, for courts, schools and hospitals. */
function hall(g, { w, h = 3.2, d, x = 0, y = 0.3, z = 0, plinth = 0.8, wall = M.plaster, roof = 'barrel', n = Math.max(4, Math.round(w / 2)), stone = M.sand }) {
  addBox(g, w + 1.4, plinth, d + 2.6, stone, x, y, z + 0.5); addBox(g, w + 1.6, 0.14, d + 2.8, M.sandRed, x, y + plinth - 0.14, z + 0.5); steps(g, x, y, z + d / 2 + 1.95, 2.8, 4, stone, 0.3, plinth / 4);
  const b = house(g, { w, h, d, x, y: y + plinth, z, wall, roof, clear: 1.2 }); colonnade(g, x, y + plinth, z + d / 2 + 1.2, w, h - 0.5, n, stone); addBox(g, w + 0.6, 0.18, 1.7, M.tile, x, y + plinth + h - 0.18, z + d / 2 + 0.8); return b;
}
const lotuses = (g, x, y, z, w, d, n = 7) => { for (let i = 0; i < n; i++) { const a = Math.sin(i * 12.9) * 0.5, b = Math.sin(i * 7.7 + 1) * 0.5; addCyl(g, 0.28, 0.28, 0.04, M.leaf, x + a * w, y, z + b * d, 9); if (i % 2) addCone(g, 0.14, 0.24, M.lotus, x + a * w, y + 0.04, z + b * d, 7); } };
const lampStand = (g, x, y, z, s = 1) => { addCyl(g, 0.05 * s, 0.08 * s, 1.1 * s, M.copper, x, y, z, 8); addCyl(g, 0.24 * s, 0.08 * s, 0.14 * s, M.copper, x, y + 1.1 * s, z, 10); addSphere(g, 0.1 * s, M.glow, x, y + 1.3 * s, z, 7); };
/** A stepped tank: rings of stairs that go down to the water. */
function tank(g, x, y, z, w, d, n = 3) { for (let i = 0; i < n; i++) { const k = 1 - i * 0.2, h = 0.9 * (1 - i / n); for (const s of [-1, 1]) { addBox(g, w * k, h, w * 0.1, i % 2 ? M.sandPale : M.sand, x, y, z + s * (d * k / 2 - w * 0.05)); addBox(g, w * 0.1, h, d * k, i % 2 ? M.sandPale : M.sand, x + s * (w * k / 2 - w * 0.05), y, z); } } addBox(g, w * 0.62, 0.12, d * 0.62, M.water, x, y, z); }

const civic = {
  gov_parliament: { id: 'gupta-palace', name: 'Royal Palace', description: 'Pillared audience hall, painted chambers and an elephant court for the king.', build: lot(4, 4, g => {
    yardWall(g, 22, 22, { h: 2.4, gate: 6, t: 0.7, wall: M.sandRed, cap: M.sandPale, posts: false }); addBox(g, 17, 1.4, 9, M.sand, 0, 0.3, -5.2); addBox(g, 17.3, 0.2, 9.3, M.sandRed, 0, 1.5, -5.2); steps(g, 0, 0.3, -0.55, 5, 7, M.sandPale, 0.34, 0.2);
    house(g, { w: 14, h: 5.8, d: 5, y: 1.7, z: -6.4, rows: 2, roof: 'flat', clear: 2 }); colonnade(g, 0, 1.7, -2.4, 14.4, 2.7, 9, M.sandPale, 0.22); addBox(g, 15, 0.24, 3, M.tile, 0, 4.7, -2.9); house(g, { w: 6.4, h: 2.8, d: 4.2, y: 7.7, z: -6.4, roof: 'barrel', wall: M.ochre });
    for (const s of [-1, 1]) { addBox(g, 3.2, 8.6, 3.2, M.plaster, s * 8.2, 0.3, -7.4); windows(g, { w: 3.2, h: 8.6, d: 3.2, x: s * 8.2, y: 0.3, z: -7.4 }, { rows: 3, first: 1.6, win: [0.7, 1], pane: M.teak, frame: M.ochre, clear: 0, arch: true }); shikhara(g, s * 8.2, 8.9, -7.4, 3, 3.6, M.ochre); at(g, s * 8.4, 0, 3, -s * Math.PI / 2, q => house(q, { w: 8, h: 2.8, d: 3, roof: 'barrel' })); addBox(g, 2, 4.4, 2.2, M.sandRed, s * 4, 0.3, 10.2); dome(g, 1.1, M.plaster, s * 4, 4.7, 10.2, 1.1); flag(g, s * 4, 5.8, 10.2, 2.6, M.saffron, { w: 1.2 }); }
    at(g, 3.6, 0.3, 4.6, 0.4, q => still(q, elephant(q, 0, 0, { skin: M.elephant, cloth: M.madder }))); at(g, -4, 0.3, 4.6, -0.5 + Math.PI, q => still(q, elephant(q, 0, 0, { skin: M.elephant, cloth: M.indigo })));
  }) },
  gov_city_hall: { id: 'city-council', name: 'City Council Hall', description: 'Seat of the guild chiefs, the scribe and the governor’s officer who run the city together.', build: lot(3, 3, g => {
    hall(g, { w: 12, d: 5, h: 3.6, z: -3.6, plinth: 1.1, wall: M.ochre }); for (const s of [-1, 1]) { house(g, { w: 3.6, h: 5.2, d: 4, x: s * 6, z: -4, rows: 2, roof: 'tile' }); ashoka(g, s * 5.6, 0.3, 4.6, 0.62, false); flag(g, s * 3.6, 0.3, 5, 4.6, M.saffron); } torana(g, 0, 0.3, 6.6, 4.4, 4);
  }) },
  gov_courthouse: { id: 'justice-hall', name: 'Hall of Justice', description: 'Open pillared hall where learned judges hear both sides.', build: lot(2, 2, g => {
    addBox(g, 9.6, 1, 7.6, M.sand, 0, 0.3, -0.8); steps(g, 0, 0.3, 3.15, 3.4, 5, M.sandPale, 0.3, 0.2); for (const z of [-4, -0.8, 2.4]) colonnade(g, 0, 1.3, z, 9, 3, 5, M.sandPale, 0.2); hipRoof(g, 10.4, 2.2, 8.4, M.tile, 0, 4.65, -0.8, { cap: M.tileDark }); addBox(g, 2.4, 0.5, 1.4, M.madder, 0, 1.3, -2.8); addBox(g, 1, 1.3, 0.2, M.gold, 0, 1.8, -3.3); for (const s of [-1, 1]) lampStand(g, s * 2.4, 1.3, 1, 1.2);
  }) },
  gov_monument: { id: 'iron-pillar', name: 'Iron Pillar', description: 'Single shaft of forged iron that has hardly rusted in sixteen centuries.', build: lot(1, 1, g => {
    addCyl(g, 1.7, 1.8, 0.35, M.sand, 0, 0.3, 0, 24); addCyl(g, 1.2, 1.3, 0.3, M.sandRed, 0, 0.65, 0, 24); addCyl(g, 0.26, 0.38, 6, M.iron, 0, 0.95, 0, 18); lathe(g, [[0, 0], [0.26, 0], [0.42, 0.2], [0.44, 0.5], [0.28, 0.6], [0.4, 0.7], [0.4, 0.8], [0.28, 0.88], [0, 0.88]], M.iron, 0, 6.95, 0, 18); addBox(g, 0.6, 0.35, 0.6, M.iron, 0, 7.83, 0); corners((a, b) => addBox(g, 0.35, 0.9, 0.35, M.sandRed, a * 2.2, 0.3, b * 2.2));
  }) },
  tour_museum: { id: 'tower-temple', name: 'Tower Temple', description: 'Temple with a tower of stone, every course carved with gods and dancers.', supplied: true },
  tour_landmark: { id: 'great-stupa', name: 'Great Stupa', description: 'Vast white dome over relics, ringed by a stone rail with carved gateways.', build: lot(2, 2, g => {
    stupa(g, 0, 0.3, -0.4, 3.3); for (let i = 0; i < 4; i++) at(g, 0, 0.3, -0.4, i * Math.PI / 2, q => torana(q, 0, 0, i ? 4.85 : 5.2, 2.4, 3.2));
  }) },
  tour_stadium: { id: 'festival-arena', name: 'Festival Arena', description: 'Walk in among the crowd for wrestling, chariot races and the autumn procession of elephants.', build: lot(12, 10, festivalGround, M.earth) },
  art_theater: { id: 'natya-stage', name: 'Natya Theatre', description: 'Open hall on carved pillars, where plays by Kalidasa are acted to the rules of the old book of drama.', supplied: true },
  art_gallery: { id: 'painted-cave', name: 'Painted Cave Hall', description: 'Cave cut from a cliff and painted wall to ceiling with stories of the Buddha.', build: lot(2, 2, g => {
    for (let i = 0; i < 9; i++) put(g, new THREE.DodecahedronGeometry(2.4 + (i % 3) * 0.4).scale(1, 1.1, 0.8), i % 2 ? M.basalt : M.basaltPale, -4 + i, 2.4 + (i % 3) * 0.8, -3.4 - (i % 2) * 0.6).rotation.set(i, i * 1.3, 0); addBox(g, 10.6, 5.6, 4.4, M.basalt, 0, 0.3, -3); addBox(g, 8.4, 3, 0.5, M.black, 0, 0.6, -0.95); spread(5, 7.6, x => pillar(g, x, 0.6, -0.5, 2.6, 0.26, M.basaltPale)); addBox(g, 9, 0.5, 1.2, M.basaltPale, 0, 3.2, -0.5); chaitya(g, 0, 3.7, -0.8, 2.8, M.ochre); for (const s of [-1, 1]) { chaitya(g, s * 3.2, 3.8, -0.8, 1.2, M.sandRed); addBox(g, 1.1, 1.5, 0.1, s < 0 ? M.madder : M.peacock, s * 3, 1.2, -0.62); } addBox(g, 9, 0.25, 2.6, M.basaltPale, 0, 0.3, 0.6); for (const s of [-1, 1]) tree(g, s * 4.4, 0.3, 3.4, 0.9); addBox(g, 2, 0.08, 4, M.sand, 0, 0.3, 3.4);
  }, M.grass) },
  art_concert_hall: { id: 'gilded-vimana', name: 'Gilded Temple', description: 'Golden dome over a square shrine, filled with hymns morning and evening.', supplied: true },
  art_sculpture_park: { id: 'sculptors-garden', name: 'Sculptors’ Garden', description: 'River goddesses, a seated Buddha and stone elephants among flowering trees.', build: lot(2, 2, g => {
    at(g, 0, 0.3, -2.8, 0, q => { addBox(q, 3, 0.8, 2.2, M.sandRed); buddha(q, 0, 0.8, 0, 1.4); }); for (const s of [-1, 1]) { at(g, s * 3.6, 0.3, 1.4, -s * 0.5 - Math.PI / 2, q => { addBox(q, 1.8, 0.4, 1.4, M.sand); at(q, 0, 0.4, 0, 0, p => still(p, elephant(p, 0, 0, { skin: M.sandPale })), 0.5); }); addBox(g, 1, 0.7, 1, M.sand, s * 3.4, 0.3, -2.4); at(g, s * 3.4, 1, -2.4, -Math.PI / 2, q => still(q, person(q, 0, 0, { robe: M.sandPale, skin: M.sandPale, shoes: M.sandPale, skirt: 0.7 }))); tree(g, s * 4.6, 0.3, -4.4, 0.95, 'round', s < 0 ? M.saffron : M.leaf); } pond(g, 0, 0.3, 2.6, 3.4, 2.4, M.sand); lotuses(g, 0, 0.6, 2.6, 2.8, 1.8);
  }, M.grass) },
  park: { id: 'banyan-green', name: 'Banyan Green', description: 'Shade, a swing and a stone bench under a spreading banyan.', build: lot(1, 1, g => {
    tree(g, -0.4, 0.3, -0.6, 1.25, 'flat', M.leafDark); for (let i = 0; i < 6; i++) { const a = i * 1.05; addCyl(g, 0.04, 0.05, 2.6, M.timber, -0.4 + Math.cos(a) * 1.1, 0.3, -0.6 + Math.sin(a) * 1.1, 5); } addCyl(g, 0.8, 0.9, 0.4, M.sand, -0.4, 0.3, -0.6, 14); addBox(g, 1.6, 0.4, 0.5, M.sandPale, 1.2, 0.3, 1.8); addSphere(g, 0.3, M.lotus, -2, 0.5, 1.8, 7); addSphere(g, 0.26, M.saffron, -1.4, 0.45, 2.1, 7);
  }, M.grass) },
  edu_university: { id: 'nalanda', name: 'Great Monastery University', description: 'Rows of brick monasteries and temples, with students from across Asia.', build: lot(4, 4, g => {
    for (const s of [-1, 1]) for (const z of [-6, 3.4]) at(g, s * 6.6, 0.3, z, 0, q => { yard(q, 8, 7.6, 3); addCyl(q, 0.5, 0.55, 0.5, M.sand, 0, 0, 0, 10); }); addBox(g, 3.6, 0.1, 21, M.sandPale, 0, 0.3, 0); addBox(g, 4.4, 1.4, 4.4, M.brick, 0, 0.3, -8); shikhara(g, 0, 1.7, -8, 4, 7, M.brick, M.sandPale); doorway(g, { w: 4.4, h: 1.4, d: 4.4, y: 0.3, z: -8 }, 1.2, 1.8, { leaf: M.black, frame: M.sandPale }); stupa(g, 0, 0.3, 0.6, 1.3, M.plaster, false); torana(g, 0, 0.3, 9.6, 4, 4.4); for (const [x, z] of [[-1.4, 5], [1.4, 5.6], [-1.2, -3]]) at(g, x, 0.4, z, -1.2, q => still(q, person(q, 0, 0, monk))); for (const s of [-1, 1]) for (const z of [9.4, 8]) tree(g, s * (z === 8 ? 9.6 : 5), 0.3, 9.4, 1, 'round', M.leafDark);
  }, M.sand) },
  edu_elementary: { id: 'gurukul', name: 'Gurukul', description: 'A teacher’s thatched home, where pupils live and learn under a tree.', build: lot(2, 2, g => {
    for (const [x, z, r] of [[-3, -2.8, 2.1], [2.8, -3.2, 1.7]]) { addCyl(g, r * 0.86, r * 0.9, 1.9, M.earth, x, 0.3, z, 18); addBox(g, 0.9, 1.6, 0.2, M.teak, x, 0.3, z + r * 0.86); thatchCone(g, r * 1.25, 1.9, M.thatch, x, 2.15, z); } tree(g, 2.6, 0.3, 1.4, 1.3, 'flat', M.leafDark); addBox(g, 1.6, 0.35, 1.2, M.sand, 2.6, 0.3, 1.8); at(g, 2.4, 0.4, 1.8, Math.PI, q => torso2(q, monk)); for (let i = 0; i < 5; i++) at(g, -0.8 - (i % 2) * 1, 0.05, 0.6 + i * 0.7, 0, q => torso2(q, { ...farmer, hat: HATS.bun(M.black) })); addBox(g, 9.8, 0.7, 0.16, M.timber, 0, 0.3, 5.2);
  }, M.grass) },
  edu_library: { id: 'palm-leaf-library', name: 'Palm-Leaf Library', description: 'Dry stone store for books written on strips of palm leaf.', build: lot(1, 1, g => {
    addBox(g, 5, 0.6, 5, M.sand, 0, 0.3, 0); house(g, { w: 3.8, h: 2.6, d: 3, y: 0.9, z: -0.5, roof: 'barrel', clear: 0.9 }); colonnade(g, 0, 0.9, 1.7, 3.8, 2, 3, M.sandPale, 0.13); addBox(g, 4.2, 0.14, 1.4, M.tile, 0, 3.1, 1.4); steps(g, 0, 0.3, 2.4, 1.6, 2, M.sandPale, 0.2, 0.3); for (let i = 0; i < 3; i++) addBox(g, 0.7, 0.1, 0.18, M.thatch, -1.5, 0.95 + i * 0.12, 2);
  }) },
  health_hospital: { id: 'arogya-hospital', name: 'House of Healing', description: 'Charitable hospital of the kind that a Chinese pilgrim admired around 405.', build: lot(3, 3, g => {
    hall(g, { w: 12, d: 4.6, h: 3.2, z: -4.6, plinth: 0.8, roof: 'tile' }); for (const s of [-1, 1]) at(g, s * 6, 0, 2.4, -s * Math.PI / 2, q => { house(q, { w: 7.6, h: 2.7, d: 3.2 }); porch(q, 0, 0.3, 2.2, 7.4, 2, 5, M.teak); }); pond(g, 0, 0.3, 1.6, 3, 3, M.sand); lotuses(g, 0, 0.6, 1.6, 2.4, 2.4, 5); for (let i = 0; i < 4; i++) addBox(g, 1.5, 0.35, 0.8, [M.leaf, M.leafPale][i % 2], (i % 2 ? 1 : -1) * 1.4, 0.3, 4.6 + Math.floor(i / 2) * 1.3); tree(g, 0, 0.3, -1, 0.7);
  }) },
  health_clinic: { id: 'ayurveda-clinic', name: 'Vaidya’s Clinic', description: 'Physician’s house with herbs, oils and the surgeon’s fine steel tools.', build: lot(2, 2, g => {
    house(g, { w: 8.6, h: 3, d: 4.2, z: -2.6 }); porch(g, 0, 0.3, 0.6, 8.4, 2.2, 5, M.teak); addBox(g, 8.8, 0.14, 2, M.tile, 0, 2.7, 0.2); for (const x of [-3.4, -2.4, 2.6, 3.6]) jar(g, x, 0.3, 1.6, 0.9, x < 0 ? M.clay : M.copper); addCyl(g, 0.5, 0.35, 0.6, M.sand, 0, 0.3, 3, 12); addCyl(g, 0.07, 0.07, 1, M.teak, 0.1, 0.6, 3, 6).rotation.z = 0.3; for (let i = 0; i < 3; i++) addBox(g, 2.4, 0.3, 0.7, [M.leaf, M.leafPale, M.leafDark][i], -3.2 + i * 3.1, 0.3, 4.5);
  }) },
  health_cemetery: { id: 'memorial-ghat', name: 'Memorial Ghat', description: 'Steps, small shrines and floating lamps where families remember their dead.', build: lot(2, 2, g => {
    for (let i = 0; i < 4; i++) addBox(g, 11.2, 0.4 * (4 - i), 1.1, i % 2 ? M.sandPale : M.sand, 0, 0.1, 0.4 + i * 0.9); addBox(g, 11.2, 1.7, 5.4, M.sand, 0, 0.1, -2.8); addBox(g, 11.2, 0.1, 1.8, M.water, 0, 0.3, 4.6); for (const [x, s] of [[-3.6, 1], [0, 1.35], [3.6, 1]]) { addBox(g, 1.6 * s, 1.3 * s, 1.6 * s, M.sandPale, x, 1.8, -3.2); addBox(g, 0.6 * s, 0.9 * s, 0.1, M.black, x, 1.8, -3.2 + 0.8 * s); shikhara(g, x, 1.8 + 1.3 * s, -3.2, 1.5 * s, 2.4 * s); } for (let i = 0; i < 6; i++) { addCyl(g, 0.16, 0.1, 0.07, M.leaf, -4.5 + i * 1.8, 0.4, 4.4 + (i % 2) * 0.5, 8); addSphere(g, 0.07, M.glow, -4.5 + i * 1.8, 0.52, 4.4 + (i % 2) * 0.5, 6); } for (const s of [-1, 1]) tree(g, s * 5, 1.8, -4.6, 0.7);
  }) },
  police_station: { id: 'city-watch', name: 'City Watch', description: 'Guardhouse at the crossroads that checks travellers after dark.', build: lot(2, 2, g => {
    house(g, { w: 6, h: 3, d: 4, x: -1.8, z: -2.6 }); addBox(g, 2.8, 5.4, 2.8, M.sandRed, 3.2, 0.3, -2.8); addBox(g, 3.4, 0.2, 3.4, M.teak, 3.2, 5.7, -2.8); corners((a, b) => addCyl(g, 0.09, 0.1, 1.7, M.teak, 3.2 + a * 1.4, 5.9, -2.8 + b * 1.4, 7)); hipRoof(g, 4, 1.2, 4, M.tile, 3.2, 7.6, -2.8, { ridge: 0.05 }); at(g, 2.4, 0.3, 1.6, -1.4, q => { still(q, person(q, 0, 0, guard)); addCyl(q, 0.025, 0.025, 2.4, M.teak, 0.3, 0, 0.32, 6); addCone(q, 0.07, 0.3, M.iron, 0.3, 2.4, 0.32, 6); }); for (let i = 0; i < 4; i++) { rod(g, 0.42, 0.08, i % 2 ? M.madder : M.indigo, -4 + i * 1, 0.75, 1.4, 'z', 14); addSphere(g, 0.1, M.gold, -4 + i, 0.75, 1.48, 6); }
  }) },
  police_hq: { id: 'elephant-barracks', name: 'Elephant Barracks', description: 'Walled fort for the four arms of the army: elephants, cavalry, chariots and foot.', build: lot(3, 3, g => {
    yardWall(g, 16.2, 16.2, { h: 3, gate: 4.4, t: 0.9, wall: M.sandRed, cap: M.sandPale }); corners((a, b) => { addCyl(g, 1.5, 1.7, 4.4, M.sandRed, a * 7, 0.3, b * 7, 16); for (let i = 0; i < 8; i++) addBox(g, 0.45, 0.5, 0.45, M.sandPale, a * 7 + Math.cos(i * 0.785) * 1.3, 4.7, b * 7 + Math.sin(i * 0.785) * 1.3); flag(g, a * 7, 4.7, b * 7, 3, M.saffron); }); hall(g, { w: 9, d: 3.2, h: 2.8, z: -4.8, plinth: 0.4, roof: 'tile' }); for (const s of [-1, 1]) at(g, s * 3.6, 0.3, 2.4, s > 0 ? 2.2 : 0.9, q => { still(q, elephant(q, 0, 0, { skin: M.elephant, cloth: s > 0 ? M.madder : M.indigo })); addBox(q, 1.1, 0.7, 1, M.teak, -0.1, 2.5, 0); });
  }, M.earth) },
  fire_station: { id: 'water-guild', name: 'Water-Pot Guild', description: 'Rows of full pots, hooks and ladders, as the old law books ask of every street.', build: lot(2, 2, g => {
    house(g, { w: 6.4, h: 2.9, d: 3.8, x: -1.6, z: -2.8 }); addBox(g, 2.4, 6.2, 2.4, M.brick, 3.4, 0.3, -3); addBox(g, 3, 0.2, 3, M.teak, 3.4, 6.5, -3); corners((a, b) => addCyl(g, 0.08, 0.09, 1.6, M.teak, 3.4 + a * 1.2, 6.7, -3 + b * 1.2, 7)); hipRoof(g, 3.6, 1.1, 3.6, M.thatch, 3.4, 8.3, -3, { ridge: 0.05 }); lathe(g, [[0, 0.5], [0.16, 0.48], [0.26, 0.05], [0.32, 0]], M.copper, 3.4, 7.7, -3, 10); for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) jar(g, -4 + c * 0.85, 0.3, 1 + r * 0.9, 0.85, r % 2 ? M.clay : M.copper); for (const x of [2.6, 3.4]) { for (const s of [-1, 1]) bar(g, [x + s * 0.2, 0.3, 1.6], [x + s * 0.2, 4.4, -1.6], 0.05, M.timber); for (let i = 1; i < 9; i++) rod(g, 0.03, 0.4, M.timber, x, 0.3 + i * 0.45, 1.6 - i * 0.355); }
  }) },
  trans_harbor: { id: 'spice-port', name: 'Spice Port', description: 'Pepper, cotton and ivory going out, and Roman gold coming in.', build: name => {
    const g = named(name), W = 4 * CELL, D = 3 * CELL; addBox(g, W, 0.7, D * 0.44, M.sand, 0, 0, -D * 0.28); at(g, 0, 0.4, 0, 0, q => { house(q, { w: 8, h: 3.4, d: 4, x: -6, z: -5.6, roof: 'barrel' }); house(q, { w: 8, h: 5, d: 4, x: 5.6, z: -5.6, rows: 2, roof: 'tile' }); }); for (const x of [-6, 0.4, 7]) jetty(g, x, -1.2, 7.8, 2.6, 0.75, M.teak); at(g, -2.9, 0.3, 4, Math.PI / 2, q => ship(q, 0.72)); at(g, 3.8, 0.3, 4.2, Math.PI / 2, q => ship(q, 0.6)); [M.spice, M.turmeric, M.madder, M.black].forEach((m, i) => { addCyl(g, 0.55, 0.45, 0.4, M.sack, -2.4 + i * 1.5, 0.7, -2.4, 12); addCone(g, 0.5, 0.5, m, -2.4 + i * 1.5, 1.08, -2.4, 12); }); for (let i = 0; i < 6; i++) jar(g, 6 + (i % 3) * 0.9, 0.7, -2.8 + Math.floor(i / 3) * 0.9, 1, M.clay); return g;
  } },
  waterfront_dock: { id: 'bathing-ghat', name: 'River Ghat', description: 'Walk down the broad steps among bathers, washers and pilgrims, to where the river boats land.', upgrades: [
    { name: 'Washing Stones & Shade', description: 'Flat stones for the washers and wide umbrellas for the bathers.' },
    { name: 'Boat Landing', description: 'Mooring posts bring in ferrymen and fishers with the morning catch.' },
    { name: 'Lamp Terrace', description: 'A broad upper terrace, where food is shared and lamps are lit at dusk.' },
  ], landing: 'steps', mapIcon: '🪔', build: name => { const g = named(name); riverGhat(g); return g; } },
  waterfront_ferry: { id: 'river-ferry', name: 'River Ferry', description: 'Crossing for traders, pilgrims and their bullocks.', build: name => {
    const g = named(name); addBox(g, 16.8, 0.7, 4.4, M.sand, 0, 0, -3.4); at(g, 0, 0.4, 0, 0, q => house(q, { w: 6, h: 2.8, d: 3, x: -4.6, z: -3.8 })); porch(g, 4, 0.7, -2, 7, 2.3, 5, M.teak); porch(g, 4, 0.7, -4.6, 7, 2.3, 5, M.teak); hipRoof(g, 8, 1.5, 4, M.thatch, 4, 3.25, -3.3, { cap: M.teak }); jetty(g, -5, -1.2, 5.4, 3, 0.75, M.teak); jetty(g, 5, -1.2, 5.4, 3, 0.75, M.teak); at(g, 0, 0.2, 2.8, 0, q => riverboat(q, 1.15)); return g;
  } },
  water_pump_station: { id: 'stepwell', name: 'Stepwell', description: 'Stairs down through cool stone galleries to water that lasts all summer.', build: lot(2, 2, g => {
    tank(g, 0, 0.3, 1.2, 8.8, 7, 4); addBox(g, 9, 2.6, 2.4, M.sand, 0, 0.3, -4); spread(5, 7.4, x => { addBox(g, 1, 1.7, 0.1, M.black, x, 0.6, -2.78); }); colonnade(g, 0, 2.9, -3.2, 8.6, 1.9, 5, M.sandPale, 0.15); colonnade(g, 0, 2.9, -4.8, 8.6, 1.9, 5, M.sandPale, 0.15); addBox(g, 9.4, 0.3, 2.8, M.sandRed, 0, 5, -4); for (const s of [-1, 1]) dome(g, 0.7, M.plaster, s * 3.4, 5.3, -4, 1); shikhara(g, 0, 5.3, -4, 1.8, 2.4);
  }) },
  water_tower: { id: 'village-well', name: 'Draw Well', description: 'Deep well with a pulley frame, where the neighbourhood meets every morning.', build: lot(1, 1, g => {
    addCyl(g, 1.9, 2.1, 0.4, M.sand, 0, 0.3, 0, 20); addCyl(g, 1, 1.1, 0.8, M.sandRed, 0, 0.7, 0, 18); addCyl(g, 0.82, 0.82, 0.05, M.water, 0, 1.48, 0, 16); for (const s of [-1, 1]) addBox(g, 0.2, 2.8, 0.2, M.teak, s * 1.3, 0.7, 0); rod(g, 0.09, 3.2, M.teak, 0, 3.4, 0); rod(g, 0.3, 0.14, M.teak, 0, 3.4, 0, 'x', 14); addCyl(g, 0.015, 0.015, 1.4, M.sack, 0, 1.9, 0.3, 4); jar(g, 0, 1.5, 0.3, 0.5, M.copper); jar(g, 1.9, 0.3, 1.9, 0.9); jar(g, -1.9, 0.3, 2, 0.8, M.copper);
  }) },
};

/** An Ashokan column with its bell, and lions if `lions`. */
function ashoka(g, x, y, z, s = 1, lions = true) { addCyl(g, 0.34 * s, 0.46 * s, 7 * s, M.sandPale, x, y, z, 16); lathe(g, [[0, 0], [0.35, 0], [0.6, 0.35], [0.4, 0.8], [0.62, 0.85], [0.62, 1.1], [0, 1.1]].map(([r, h]) => [r * s, h * s]), M.sandPale, x, y + 7 * s, z, 16); if (lions) for (const k of [-1, 1]) { put(g, new THREE.SphereGeometry(0.34 * s, 9, 7).scale(1, 1.3, 1), M.sandPale, x + k * 0.22 * s, y + 8.5 * s, z); addSphere(g, 0.28 * s, M.sandPale, x + k * 0.42 * s, y + 9 * s, z, 8); } else { put(g, new THREE.TorusGeometry(0.5 * s, 0.09 * s, 6, 18), M.gold, x, y + 8.7 * s, z); for (let i = 0; i < 4; i++) put(g, new THREE.BoxGeometry(1 * s, 0.05 * s, 0.05 * s).rotateZ(i * Math.PI / 4), M.gold, x, y + 8.7 * s, z); } }
/** The Buddha seated in meditation. */
function buddha(g, x, y, z, s = 1, m = M.sandPale) { put(g, new THREE.SphereGeometry(0.75 * s, 14, 8).scale(1.25, 0.36, 0.85), m, x, y + 0.24 * s, z + 0.1 * s); put(g, new THREE.CylinderGeometry(0.42 * s, 0.5 * s, 1.1 * s, 14), m, x, y + 0.95 * s, z - 0.05 * s); for (const k of [-1, 1]) bar(g, [x + k * 0.44 * s, y + 1.35 * s, z], [x + k * 0.2 * s, y + 0.5 * s, z + 0.5 * s], 0.13 * s, m); addSphere(g, 0.3 * s, m, x, y + 1.82 * s, z, 12); addSphere(g, 0.13 * s, m, x, y + 2.14 * s, z, 8); put(g, new THREE.CylinderGeometry(0.75 * s, 0.75 * s, 0.1 * s, 24).rotateX(Math.PI / 2), M.sandRed, x, y + 1.75 * s, z - 0.35 * s); }
/** Someone sitting on the ground. */
function torso2(g, look) { put(g, new THREE.SphereGeometry(0.3, 9, 6).scale(1.2, 0.5, 1.3), look.robe, 0.05, 0.4, 0); at(g, 0, 0.45, 0, 0, q => { put(q, new THREE.CylinderGeometry(0.16, 0.2, 0.55, 9), look.bare ? look.skin : look.robe, 0, 0.27, 0); addSphere(q, 0.125, look.skin, 0, 0.7, 0, 9); look.hat?.(q, 0, 0.7, 0); }); }
/** A brick monastery: cells round an open court. */
function yard(g, w, d, h) { for (const s of [-1, 1]) { addBox(g, w, h, 1.7, M.brick, 0, 0, s * (d / 2 - 0.85)); addBox(g, 1.7, h, d, M.brick, s * (w / 2 - 0.85), 0, 0); addBox(g, w + 0.2, 0.2, 1.9, M.sandPale, 0, h, s * (d / 2 - 0.85)); addBox(g, 1.9, 0.2, d + 0.2, M.sandPale, s * (w / 2 - 0.85), h, 0); spread(4, w - 3.6, x => addBox(g, 0.12, 1.9, 0.12, M.teak, x, 0, s * (d / 2 - 2.2))); } windows(g, { w, h, d, x: 0, y: 0, z: 0 }, { first: 1.4, win: [0.5, 0.6], gap: 1.7, clear: 1, frame: M.sandPale }); doorway(g, { w, h, d }, 1.2, 2, { leaf: M.teak, frame: M.sandPale }); addBox(g, 2.4, 0.5, 2, M.sandPale, 0, h, d / 2 - 0.85); }

const homes = [
  { id: 'merchant-house', name: 'Merchant’s House', description: 'Two storeys of plaster and teak with a balcony over the street.', build: lot(3, 3, g => { house(g, { w: 9.6, h: 5.6, d: 6, x: -2, z: -3.4, rows: 2, balcony: true }); house(g, { w: 4.4, h: 3, d: 5, x: 5.6, z: -3.8, roof: 'flat' }); yardWall(g, 16, 16, { h: 1.4, wall: M.plaster, cap: M.sandRed, t: 0.3 }); tree(g, 5.4, 0.3, 3.4, 1.1, 'palm', M.leaf); tree(g, -5.4, 0.3, 4.6, 1); for (let i = 0; i < 4; i++) jar(g, 1.6 + i * 0.8, 0.3, 1, 0.9, i % 2 ? M.copper : M.clay); addBox(g, 1.2, 1, 1.2, M.sand, 0, 0.3, 4.4); addSphere(g, 0.4, M.leafDark, 0, 1.6, 4.4, 8); }) },
  { id: 'courtyard-home', name: 'Courtyard Home', description: 'Rooms round a sunny court with a sacred basil plant in the middle.', build: lot(3, 3, g => { house(g, { w: 14, h: 3.4, d: 4.4, z: -5 }); for (const s of [-1, 1]) at(g, s * 5.4, 0, 1.2, -s * Math.PI / 2, q => { house(q, { w: 8, h: 2.8, d: 3.4 }); porch(q, 0, 0.3, 2.2, 7.6, 2, 5, M.teak); }); addBox(g, 14, 1.8, 0.4, M.plaster, 0, 0.3, 6.6); addBox(g, 2, 1.85, 0.5, M.teak, 0, 0.3, 6.6); addBox(g, 1.2, 1, 1.2, M.sandRed, 0, 0.3, 0.8); addSphere(g, 0.42, M.leaf, 0, 1.6, 0.8, 8); addBox(g, 2.4, 0.03, 2.4, M.cotton, 0, 0.3, 3.6, Math.PI / 4); addBox(g, 1.4, 0.05, 1.4, M.madder, 0, 0.3, 3.6); }) },
  { id: 'farm-huts', name: 'Farm Huts', description: 'Round huts, a bullock shed and a plot of millet and cotton.', build: lot(3, 3, g => { for (const [x, z, r] of [[-4.8, -4.6, 2.5], [0.6, -5.2, 2]]) { addCyl(g, r * 0.86, r * 0.92, 2.1, M.earth, x, 0.3, z, 18); addCyl(g, r * 0.93, r * 0.93, 0.35, M.plaster, x, 1.2, z, 18); addBox(g, 1, 1.8, 0.24, M.teak, x, 0.3, z + r * 0.86); thatchCone(g, r * 1.28, 2.2, M.thatch, x, 2.35, z); } porch(g, 5.6, 0.3, -3.2, 5, 1.9, 4, M.timber); porch(g, 5.6, 0.3, -6.4, 5, 1.9, 4, M.timber); hipRoof(g, 6, 1.3, 4.6, M.thatch, 5.6, 2.45, -4.8); at(g, 5.6, 0.3, -4.4, 0.3, q => still(q, ox(q, 0, 0, { coat: M.zebu, hump: true }))); addBox(g, 15.6, 0.08, 7.4, M.earth, 0, 0.3, 4); for (let r = 0; r < 6; r++) for (let c = 0; c < 14; c++) { const x = -7 + c * 1.08, z = 1.2 + r * 1.15; addCone(g, 0.2, 0.8, M.leafPale, x, 0.36, z, 5); if (r < 3) addSphere(g, 0.12, M.cotton, x, 1.12, z, 5); else addSphere(g, 0.12, M.ochre, x, 1.15, z, 5); } tree(g, -7, 0.3, -1, 1, 'palm', M.leaf); }, M.grass) },
  { id: 'noble-haveli', name: 'Noble’s Residence', description: 'High house of a guild chief, with roof terraces, a lotus tank and a gate.', lot: 4, build: lot(4, 4, g => { yardWall(g, 21.6, 21.6, { h: 2.2, gate: 4, wall: M.ochre, cap: M.sandRed }); house(g, { w: 12, h: 8, d: 6, z: -6.4, rows: 3, roof: 'flat', balcony: true, wall: M.plaster }); house(g, { w: 5, h: 2.6, d: 4, y: 8.4, z: -6.4, roof: 'barrel' }); for (const s of [-1, 1]) at(g, s * 7.8, 0, 1, -s * Math.PI / 2, q => { house(q, { w: 8, h: 3, d: 3.8, roof: 'barrel' }); porch(q, 0, 0.3, 2.5, 7.6, 2.1, 5, M.teak); }); tank(g, 0, 0.3, 3.4, 6, 5, 3); for (const s of [-1, 1]) { tree(g, s * 8, 0.3, 8, 1.2, 'palm', M.leaf); tree(g, s * 4.8, 0.3, 8, 0.9); } }) },
  { id: 'temple-quarter', name: 'Temple Quarter', description: 'Homes of priests and garland makers, round the courts and gate tower of their temple.', supplied: true, lot: 4, densities: ['medium', 'high'] },
];
const shops = [
  { id: 'spice-shop', name: 'Spice & Cloth Shops', description: 'Heaped spices, printed cotton and copper pots under striped awnings.', build: lot(2, 2, g => { house(g, { w: 10, h: 5.6, d: 5.4, z: -2.2, rows: 2, clear: 5 }); for (const x of [-3.2, 0, 3.2]) { addBox(g, 2.5, 2.1, 0.12, M.black, x, 0.6, 0.55); addBox(g, 2.4, 0.7, 1, M.teak, x, 0.3, 1.2); put(g, new THREE.BoxGeometry(2.9, 0.07, 2).rotateX(0.3), x ? M.saffron : M.madder, x, 3, 1.6); } [M.spice, M.turmeric, M.madder, M.leafDark].forEach((m, i) => addCone(g, 0.27, 0.4, m, -4.1 + i * 0.6, 1, 1.2, 10)); [M.indigo, M.madder, M.turmeric, M.peacock].forEach((m, i) => addBox(g, 0.45, 0.4, 0.7, m, -0.85 + i * 0.57, 1, 1.2)); for (let i = 0; i < 4; i++) jar(g, 2.3 + i * 0.6, 1, 1.2, 0.5, M.copper); sacks(g, -4.4, 0.3, 3.6, 5); sacks(g, 2.6, 0.3, 3.8, 5, M.cotton); }) },
  { id: 'grand-bazaar', name: 'Grand Bazaar', description: 'Pillared arcade of jewellers, weavers and perfumers round a busy square.', build: lot(3, 3, g => { house(g, { w: 15, h: 5.4, d: 3.8, z: -6, rows: 2, roof: 'barrel', clear: 1.4 }); colonnade(g, 0, 0.3, -3.2, 15, 2.6, 8, M.sandPale); addBox(g, 15.2, 0.18, 1.8, M.tile, 0, 3.2, -3.4); const goods = [[M.spice, M.turmeric, M.madder], [M.indigo, M.peacock, M.cotton], [M.gold, M.copper, M.gold], [M.leaf, M.saffron, M.leafPale]]; for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) stall(g, -6 + i * 3, 0.3, 0.4 + r * 4, [M.saffron, M.madder, M.peacock, M.turmeric][(i + r) % 4], goods[(i + r * 2) % 4], r ? Math.PI : 0); at(g, 0, 0.3, 6.9, 0, q => torana(q, 0, 0, 0, 3.6, 4)); at(g, 5.6, 0.3, 7, Math.PI, q => still(q, ox(q, 0, 0, { coat: M.zebu, hump: true, cloth: M.madder }))); }) },
];
const workshops = [
  { id: 'cotton-loom', name: 'Weavers’ & Dyers’ Yard', description: 'Pit looms, dye vats and long cloths of indigo and madder drying in the sun.', build: lot(2, 2, g => { house(g, { w: 8.4, h: 2.9, d: 4, x: -0.8, z: -3, roof: 'tile' }); [M.indigo, M.madder, M.turmeric].forEach((m, i) => { addCyl(g, 0.65, 0.6, 0.6, M.clay, -3.8 + i * 1.7, 0.3, 0.6, 14); addCyl(g, 0.55, 0.55, 0.04, m, -3.8 + i * 1.7, 0.88, 0.6, 14); }); for (const z of [2.6, 4.2]) { for (const x of [-4.6, 0.2, 4.8]) addCyl(g, 0.06, 0.07, 2.4, M.timber, x, 0.3, z, 6); rod(g, 0.03, 9.6, M.sack, 0.1, 2.6, z); [M.indigo, M.cotton, M.madder, M.turmeric, M.peacock].forEach((m, i) => addBox(g, 1.5, 1.6, 0.05, m, -3.8 + i * 1.9 + (z > 3 ? 0.3 : 0), 1, z)); } sacks(g, 3.6, 0.3, 0.2, 5, M.cotton); }, M.earth) },
  { id: 'iron-forge', name: 'Iron & Bronze Foundry', description: 'Clay furnaces, bellows and the finest steel of the ancient world.', build: lot(3, 3, g => { house(g, { w: 9, h: 3.2, d: 4.6, x: -3, z: -5.2 }); porch(g, 4.8, 0.3, -2.6, 5.6, 2.4, 4, M.timber); porch(g, 4.8, 0.3, -7, 5.6, 2.4, 4, M.timber); hipRoof(g, 6.6, 1.6, 6, M.tile, 4.8, 2.95, -4.8, { cap: M.tileDark }); for (const x of [-5, -1.6, 1.8]) { lathe(g, [[0, 0], [1.2, 0], [1, 1.4], [0.55, 2.8], [0.65, 3], [0, 3]], M.clay, x, 0.3, 0.6, 16); addBox(g, 0.7, 0.6, 0.3, M.glow, x, 0.4, 1.65); addSphere(g, 0.24, M.glow, x, 3.3, 0.6, 7); put(g, new THREE.SphereGeometry(0.5, 9, 7).scale(1.4, 0.6, 0.8), M.teak, x + 1.4, 0.65, 1.8); } addBox(g, 0.9, 0.7, 0.6, M.iron, 5, 0.3, 1); for (let i = 0; i < 6; i++) rod(g, 0.08, 2.4, M.iron, 5.4, 0.4 + Math.floor(i / 3) * 0.17, 3 + (i % 3) * 0.18); at(g, 0.6, 0.3, 5.6, 0, q => { addBox(q, 1.4, 0.4, 1.4, M.sand); buddha(q, 0, 0.4, 0, 0.6, M.copper); }); addCone(g, 1.3, 1.3, M.basalt, -5.4, 0.3, 5.6, 10); for (let i = 0; i < 4; i++) jar(g, 3 + i * 0.9, 0.3, 6.2, 0.9, M.copper); }, M.earth) },
];

// ── Traffic ─────────────────────────────────────────────────────────────────

const zebu = (coat, cloth) => f => ox(f, 1.2, 0, { coat, hump: true, cloth, collar: M.madder });
const pair = f => [...ox(f, 1.2, 0.45, { coat: M.zebu, hump: true, collar: M.madder }), ...ox(f, 1.2, -0.45, { coat: M.zebuGrey, hump: true, collar: M.saffron })];
const canopy = (r, x, y, len, wide, m) => { corners((a, b) => addCyl(r, 0.03, 0.03, 1.35, M.teak, x + a * len / 2, y, b * wide / 2, 6)); put(r, new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(len * 0.62, 0.42, wide * 0.66), m, x, y + 1.33, 0); addSphere(r, 0.08, M.gold, x, y + 1.8, 0, 7); };
const vehicles = [
  { id: 'bullock-cart', name: 'Bullock Cart', description: 'Pair of zebu bulls with sacks of rice and pepper.', speedFactor: 0.45, drawnBy: 'ox', draftBuild: 'heavy', build: drawn({ animal: pair, r: 0.66, wide: 1.3, shaft: 0.05, load: (r, x, y) => { sacks(r, x - 0.6, y, -0.25, 5); sacks(r, x - 0.5, y, 0.3, 3, M.cotton); sitter(r, x + 0.85, y + 0.2, 0, farmer); } }) },
  { id: 'horse-chariot', name: 'Horse Chariot', description: 'Light chariot of a noble, with a parasol and a driver.', speedFactor: 0.8, drawnBy: 'horse', draftBuild: 'light', build: drawn({ animal: f => horse(f, 1.15, 0, { coat: M.cotton, cloth: M.madder }), r: 0.6, len: 1.2, wheel: { spokes: 16, spoke: M.gold }, side: 0, load: (r, x, y) => { addBox(r, 0.08, 0.8, 1.1, M.madder, x + 0.55, y, 0); for (const s of [-1, 1]) addBox(r, 1.1, 0.55, 0.07, M.madder, x, y, s * 0.55); at(r, x - 0.15, y, 0, 0, q => still(q, person(q, 0, 0, noble))); addCyl(r, 0.025, 0.025, 2.2, M.gold, x - 0.5, y, 0, 6); addCone(r, 0.75, 0.3, M.saffron, x - 0.4, y + 2.2, 0, 16); } }) },
  { id: 'royal-elephant', name: 'Royal Elephant', description: 'Painted elephant with a gilded howdah.', speedFactor: 0.45, drawnBy: 'ox', draftBuild: 'heavy', build: ridden(f => { const l = elephant(f, 1.4, 0, { skin: M.elephant, cloth: M.madder }); rider(f, 2.3, 2.6, 0, porter, 0.4); addBox(f, 1.2, 0.45, 1, M.gold, 1.15, 2.5, 0); sitter(f, 1, 2.85, 0, noble); canopy(f, 1.15, 2.9, 1.1, 0.95, M.saffron); return l; }) },
  { id: 'palanquin', name: 'Palanquin', description: 'Curtained litter on the shoulders of four bearers.', speedFactor: 0.42, drawnBy: 'human', build: carried({ bearers: [porter], body: (r, y) => { addBox(r, 1.5, 0.12, 0.8, M.gold, 0, y - 0.35, 0); addBox(r, 1.3, 0.12, 0.7, M.madder, 0, y - 0.24, 0); sitter(r, -0.2, y - 0.12, 0, { ...noble, robe: M.lotus }); canopy(r, 0, y - 0.3, 1.4, 0.8, M.peacock); for (const s of [-1, 1]) addBox(r, 0.35, 1.1, 0.03, M.turmeric, -0.5, y - 0.2, s * 0.4); } }) },
  { id: 'lancer-guard', name: 'Mounted Guard', description: 'Horseman of the city watch with lance and round shield.', speedFactor: 0.75, drawnBy: 'horse', draftBuild: 'light', serviceRole: 'police', build: ridden(f => { const l = horse(f, 0.9, 0, { coat: M.chestnut, cloth: M.indigo }); rider(f, 0.82, 1.5, 0, guard); addCyl(f, 0.022, 0.022, 2.6, M.teak, 1.05, 0.75, 0.42, 6); addCone(f, 0.06, 0.28, M.iron, 1.05, 3.35, 0.42, 6); rod(f, 0.34, 0.05, M.madder, 0.65, 1.55, -0.42, 'z', 16); return l; }) },
  { id: 'water-pot-cart', name: 'Water-Pot Cart', description: 'Bullock cart stacked with full pots for a fire.', speedFactor: 0.52, drawnBy: 'ox', draftBuild: 'heavy', serviceRole: 'fire', build: drawn({ animal: zebu(M.zebuGrey, M.saffron), beside: porter, load: (r, x, y) => { for (const a of [-0.7, -0.05, 0.6]) for (const s of [-0.28, 0.28]) jar(r, x + a, y, s, 0.72, s > 0 ? M.copper : M.clay); } }) },
  { id: 'vaidya-litter', name: 'Physician’s Litter', description: 'Brings the sick to the House of Healing.', speedFactor: 0.5, drawnBy: 'human', serviceRole: 'ambulance', build: carried({ bearers: [{ ...farmer, sash: M.leafDark }], pairs: false, len: 3.8, y: 1.02, body: (r, y) => { addBox(r, 1.9, 0.08, 0.62, M.timber, 0, y, 0); put(r, new THREE.SphereGeometry(0.2, 10, 8).scale(3, 0.8, 1.15), M.cotton, -0.15, y + 0.15, 0); addSphere(r, 0.125, M.skin, 0.68, y + 0.2, 0, 10); corners((a, b) => addCyl(r, 0.02, 0.02, 0.85, M.teak, a * 0.85, y, b * 0.32, 5)); addBox(r, 1.9, 0.05, 0.8, M.leafDark, 0, y + 0.85, 0); addBox(r, 1.94, 0.14, 0.84, M.cotton, 0, y + 0.74, 0); } }) },
  { id: 'sweeper-cart', name: 'Sweeper’s Cart', description: 'Gathers dung and sweepings for the fields.', speedFactor: 0.42, drawnBy: 'ox', draftBuild: 'heavy', serviceRole: 'garbage', build: drawn({ animal: zebu(M.zebuGrey, null), wheel: { solid: true }, beside: farmer, load: (r, x, y) => { addBox(r, 1.8, 0.4, 1, M.earth, x, y, 0); put(r, new THREE.SphereGeometry(0.6, 10, 7).scale(1.3, 0.55, 0.8), M.timberDark, x, y + 0.42, 0); addCyl(r, 0.02, 0.02, 1.4, M.timber, x + 0.6, y + 0.3, 0.2, 5).rotation.z = 0.5; } }) },
  { id: 'pilgrim-wagon', name: 'Pilgrim Wagon', description: 'Hooded bullock wagon taking a family to the stupa.', speedFactor: 0.46, drawnBy: 'ox', draftBuild: 'heavy', serviceRole: 'bus', build: drawn({ animal: pair, r: 0.7, len: 2.8, wide: 1.4, shaft: 0.05, load: (r, x, y) => { vault(r, 0.72, 1.9, M.thatch, x - 0.4, y + 0.35, 0, 1.45); sitter(r, x + 0.95, y + 0.15, 0.3, farmer); sitter(r, x + 0.75, y + 0.15, -0.32, { robe: M.lotus, skin: M.skin, hat: HATS.bun(M.black), sash: M.gold }); } }) },
  { id: 'hired-gig', name: 'Hired Bullock Gig', description: 'Light trotting bullock with a seat for two.', speedFactor: 0.55, drawnBy: 'ox', draftBuild: 'light', serviceRole: 'taxi', build: drawn({ animal: zebu(M.zebu, M.peacock), r: 0.66, len: 1.4, wheel: { spokes: 16 }, side: 0.25, load: (r, x, y) => { sitter(r, x + 0.35, y + 0.2, 0, farmer); sitter(r, x - 0.35, y + 0.2, 0, merchant); canopy(r, x - 0.1, y, 1.2, 1, M.turmeric); } }) },
  { id: 'stone-cart', name: 'Stone Cart', description: 'Bullocks with carved blocks for the temple masons.', speedFactor: 0.4, drawnBy: 'ox', draftBuild: 'heavy', serviceRole: 'construction', build: drawn({ animal: pair, r: 0.6, len: 2.4, wide: 1.3, shaft: 0.05, wheel: { solid: true }, side: 0.15, beside: porter, load: (r, x, y) => { addBox(r, 1, 0.6, 0.9, M.sand, x - 0.6, y, 0); addBox(r, 0.8, 0.5, 0.8, M.sandRed, x + 0.5, y, 0); rod(r, 0.2, 1.6, M.sandPale, x - 0.2, y + 0.8, 0, 'x', 12); } }) },
];

/** A two-masted trader like the one painted at Ajanta. */
function ship(g, s = 1) { at(g, 0, 0, 0, 0, q => { hull(q, 10, 3, 1.7, M.teak, { rise: 1.4, bow: 0.12, stern: 0.4 }); addBox(q, 7, 0.1, 2.2, M.timber, 0, 1, 0); addBox(q, 1.8, 1, 1.8, M.madder, -3.4, 1.1, 0); vault(q, 0.95, 2, M.thatch, -3.4, 2.1, 0, 0.7); for (const [x, h, w] of [[2.4, 4.4, 2], [0.2, 5.2, 2.4], [-1.9, 4.2, 1.8]]) { addCyl(q, 0.07, 0.1, h + 0.6, M.timberDark, x, 1, 0, 7); addBox(q, 0.07, h * 0.66, w, M.cotton, x + 0.12, 1.7, 0); rod(q, 0.05, w + 0.3, M.timberDark, x + 0.1, 1.7 + h * 0.66, 0, 'z'); addBox(q, 0.09, 0.3, w, M.saffron, x + 0.13, 1.9, 0); } for (let i = 0; i < 4; i++) jar(q, -0.9 + i * 0.6, 1.1, 0.8, 0.7); for (const k of [-1, 1]) { addSphere(q, 0.2, M.cotton, 4.45, 1.7, k * 0.35, 8); addSphere(q, 0.09, M.black, 4.6, 1.72, k * 0.42, 6); bar(q, [-4.2, 1.8, k * 0.9], [-5, -0.6, k * 1.1], 0.09, M.timber); } }, s); }
/** The boat the game's own people travel in, 7.4 long with its waterline at 0. */
function emptyRiverboat(g) {
  g.userData.keepOrigin = true;
  hull(g, 7.4, 1.75, 0.85, M.teak, { rise: 0.75, bow: 0.08, stern: 0.12 });
  // The hull is solid to its deck, 0.6 up amidships and higher towards the ends.
  addBox(g, 2.9, 0.03, 1.3, M.timber, 0, 0.6, 0);
  // Benches: a sitter's hips are half a metre up and 0.3 behind their feet.
  for (const [x, y, w] of [[2.62, 1.14, 0.8], [0.2, 1, 1.3], [-1.1, 1, 1.3]]) { addBox(g, 0.32, 0.06, w, M.timber, x, y, 0); for (const s of [-1, 1]) addBox(g, 0.2, 0.42, 0.06, M.timberDark, x, y - 0.42, s * (w / 2 - 0.12)); }
  // The hood, an arch of mats open at both ends, for the passengers to sit in.
  const arch = k => [Math.cos(k / 12 * Math.PI) * 0.84, 0.66 + Math.sin(k / 12 * Math.PI) * 1.55];
  for (let k = 0; k < 12; k++) {
    const [z0, y0] = arch(k), [z1, y1] = arch(k + 1);
    put(g, new THREE.BoxGeometry(2.3, 0.05, Math.hypot(z1 - z0, y1 - y0) + 0.03).rotateX(-Math.atan2(y1 - y0, z1 - z0)), M.thatch, -0.35, (y0 + y1) / 2, (z0 + z1) / 2);
    for (const x of [-1.5, -0.35, 0.8]) bar(g, [x, y0 + 0.03, z0 * 1.03], [x, y1 + 0.03, z1 * 1.03], 0.03, M.timberDark, 5);
  }
  bar(g, [-2.1, 2.5, 0.4], [-3.0, -0.3, 1.0], 0.035, M.timber);
  jar(g, 1.55, 0.66, -0.35, 0.6, M.clay); jar(g, 1.6, 0.66, 0.35, 0.5, M.copper);
}
function riverboat(g, s = 1) { at(g, 0, 0, 0, 0, q => { hull(q, 5.6, 1.5, 0.7, M.teak, { rise: 0.8, bow: 0.08, stern: 0.1 }); addBox(q, 3.4, 0.06, 1, M.timber, 0, 0.38, 0); vault(q, 0.62, 1.7, M.thatch, -0.3, 0.45, 0, 1.2); at(q, 1.6, 0.35, 0, 0, p => still(p, person(p, 0, 0, farmer))); at(q, -1.8, 0.35, 0, 0, p => still(p, person(p, 0, 0, porter))); bar(q, [-1.7, 2.6, 0.3], [-2.6, -0.4, 0.6], 0.035, M.timber); }, s); }
const boats = [
  { id: 'ocean-trader', name: 'Ocean Trader', description: 'Three-masted ship with painted eyes, bound for Ceylon, Arabia or Java.', roles: ['cargo', 'superyacht'], draft: 0.08, build: name => { const g = named(name); ship(g, 1.6); return g; } },
  // In metres, for the game's own people, who are 1.7 tall and come aboard by `crew`.
  { id: 'river-boat', name: 'River Boat', description: 'Poled boat with a mat hood.', roles: ['fishing', 'sailboat'], length: 0.62, draft: 0.045,
    crew: [{ at: [-2.45, 0.85, 0], pose: 'pole' }, { at: [2.3, 0.77, 0], turn: 180, pose: 'talk' }, { at: [0.5, 0.63, 0.12], pose: 'sit' }, { at: [-0.8, 0.63, -0.12], pose: 'talk' }],
    build: name => { const g = named(name); emptyRiverboat(g); return g; } },
  { id: 'peacock-barge', name: 'Peacock Barge', description: 'Pleasure barge with a peacock’s head at the bow and a canopy amidships.', roles: ['ferry', 'yacht'], draft: 0.05, build: name => { const g = named(name); hull(g, 9, 2.4, 1, M.peacock, { rise: 0.9, bow: 0.15, stern: 0.3, rim: M.gold }); addBox(g, 6, 0.1, 1.8, M.timber, 0, 0.6, 0); bar(g, [4, 1.1, 0], [4.7, 2.5, 0], 0.17, M.peacock); addSphere(g, 0.27, M.indigo, 4.8, 2.65, 0, 9); addCone(g, 0.1, 0.4, M.gold, 5.12, 2.45, 0, 7).rotation.z = -Math.PI / 2; for (let i = 0; i < 7; i++) { const f = put(g, new THREE.BoxGeometry(0.06, 1.9, 0.3).translate(0, 0.95, 0), i % 2 ? M.peacock : M.leaf, -4, 1.1, 0); f.rotation.x = (i - 3) * 0.24; f.rotation.z = 0.35; } canopy(g, -0.4, 0.7, 2.8, 1.5, M.madder); sitter(g, -0.6, 1.1, 0, noble); for (const s of [-1, 1]) for (const x of [-2.4, 1.6, 2.6]) { at(g, x, 0.6, s * 0.55, 0, q => torso2(q, porter)); bar(g, [x, 1.4, s * 0.6], [x - 0.5, -0.3, s * 2.2], 0.03, M.timber); } return g; } },
];

const lamp = { id: 'temple-lamp', build: name => { const g = named(name); addCyl(g, 0.42, 0.48, 0.25, M.sand, 0, 0, 0, 12); addCyl(g, 0.11, 0.15, 1.9, M.sandPale, 0, 0.25, 0, 10); lathe(g, [[0, 0], [0.12, 0], [0.24, 0.14], [0.14, 0.26], [0, 0.26]], M.sandRed, 0, 2.1, 0, 12); addCyl(g, 0.42, 0.16, 0.2, M.copper, 0, 2.36, 0, 14); addSphere(g, 0.18, M.glow, 0, 2.68, 0, 8); for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; addSphere(g, 0.07, M.glow, Math.cos(a) * 0.32, 2.62, Math.sin(a) * 0.32, 6); } return g; } };
const wall = name => { const g = named(name); for (const s of [-1, 1]) { frustum(g, 5, 3.6, 2, 0.15, M.sandRed, s * 5, 0, 0); spread(6, 4.4, x => { addBox(g, 0.5, 0.45, 0.5, M.sandPale, s * 5 + x, 3.6, 0.6); }); addCyl(g, 1.5, 1.7, 5, M.sandRed, s * 2.6, 0, 0.2, 16); dome(g, 1.4, M.plaster, s * 2.6, 5, 0.2, 0.9); } addBox(g, 3.4, 4.6, 2, M.sandRed, 0, 0, 0); addBox(g, 2, 3, 0.2, M.teak, 0, 0, 1); chaitya(g, 0, 3, 0.95, 2, M.ochre); addBox(g, 3.8, 0.3, 2.4, M.sandPale, 0, 4.6, 0); return g; };

const W = 'https://en.wikipedia.org/wiki/';
export default {
  version: '1.1.0',
  // Drawn by the game's own code: see PACK_PARTS in client/src/world/ExtraModels.ts. Kept out of models/, which a rebuild clears.
  extras: { parts: [
    { id: 'festival-elephant', name: 'Festival elephant', description: 'An Asian elephant in festival cloth and howdah. It walks in the procession of the Festival Arena.', category: 'Animals', file: 'parts/elephant.glb' },
    ...['festival.json', 'festival.bin', 'river.json', 'river.bin'].map(id => ({ id, file: `parts/${id}` })),
  ] },
  id: 'ancient-india', prefix: 'india', walls: 'stone', wallModel: 'city-wall', maxBuildingHeight: 1, pitchedRoofs: true,
  civic, homes, shops, workshops, vehicles, boats, lamp, wall,
  // Illustrated icons supplied as pictures: dlc:world-art keeps these instead of rendering the model.
  suppliedIcons: [
    'city-wall', 'bullock-cart', 'temple-lamp', 'royal-elephant', 'merchant-house', 'grand-bazaar', 'iron-forge', 'farm-huts', 'banyan-green',
    'river-boat', 'bathing-ghat', 'river-ferry', 'spice-port', 'gupta-palace', 'city-council', 'justice-hall', 'iron-pillar',
  ],
  views: { 'festival-arena': [15, 1.35], 'bullock-cart': [42, 1.1], 'palanquin': [48, 1.1], 'royal-elephant': [50, 1.05], 'river-boat': [40, 1.1], 'temple-lamp': [30, 1.05], 'spice-port': [20, 1.15] },
  town: {
    sky: '#a9d0e8', haze: '#d9dcc8', dry: '#c0a765', lush: '#8fa050', rock: '#a5764c', water: '#3f8c97', road: '#c2a478', hills: 24, sun: '#ffe2b0',
    homes: ['merchant-house', 'courtyard-home', 'spice-shop', 'cotton-loom', 'courtyard-home'],
    layout: [['gupta-palace', -6, -34, 0, 1.6], ['tower-temple', 31, -30, -6, 1.55], ['great-stupa', 11, 3.6, 0, 1.6], ['nalanda', 33, 3.6, 0, 0.88], ['city-council', -26, 3.4, 0, 1], ['elephant-barracks', 68, -30, -14, 1.1], ['noble-haveli', -62, 3.4, 0, 0.84], ['grand-bazaar', -9, 4, 0, 0.92], ['arogya-hospital', -64, -30, 16, 1.05], ['natya-stage', 57, 4.6, 0, 0.9], ['painted-cave', -39, -24, 8, 1.3], ['bathing-ghat', -12, 31.4, 0, 0.95, -0.8], ['iron-pillar', 6, -16.5, 0, 0.9]],
    rows: [[24.6, [-84, -72, -60, -44, -32, 8, 20, 32, 52, 64, 76]], [4.6, [-80, 72, 84]], [-18, [-84, -54, 54, 82]], [-34, [-48, 50, 86]], [-52, [-62, -48, -34, 20, 36, 52, 68]]],
    traffic: [['bullock-cart', -12, 17, 0], ['royal-elephant', 9, 17, 0], ['horse-chariot', 38, 18.4, 180], ['palanquin', 24, 16.8, 0], ['royal-elephant', -34, 18.2, 180], ['pilgrim-wagon', -56, 17, 0], ['stone-cart', 60, 17, 0], ['lancer-guard', 0, 9, 90], ['bullock-cart', 26, -10, 0], ['hired-gig', -28, -10, 180]],
    fleet: [['ocean-trader', 26, 1, 172, 0.95], ['peacock-barge', -28, 0, 8, 1.2], ['river-boat', 2, 1.5, 20, 1.4], ['river-boat', -44, 2, 170, 1.4], ['river-boat', 50, -2, 10, 1.4]],
    trees: [['ball', '#6f9440', 300], ['flat', '#587f38', 160], ['ball', '#87a548', 46, true]],
  },
  identity: {
    name: 'Ancient India (415)', eraLabel: 'Age of the Guptas', allowedLocations: { countries: ['India'], label: 'India' },
    description: 'A trading city of the Deccan in the golden age of ancient India, with temple towers and white stupas, painted caves, a great university, royal elephants, and ships that carry pepper and cotton across the ocean.',
    startYear: 415, currencySymbol: 'Dn', baseStyle: 'mediterranean', climate: 'tropical', streetTheme: 'heritage',
    streetNames: { roots: ['Ashoka', 'Kamala', 'Surya', 'Chandra', 'Nandi', 'Mayura', 'Kalidasa', 'Godavari', 'Vasanta', 'Padma', 'Vihara', 'Sarathi', 'Champaka', 'Gajendra', 'Ratna', 'Indra'], xSuffixes: [' Marga', ' Vithi'], zSuffixes: [' Patha', ' Vithika'], separator: '' },
    townNames: ['Pratishthana', 'Ujjayini', 'Vatsagulma', 'Nashika', 'Tagara', 'Vidisha', 'Pataliputra', 'Varanasi', 'Mathura', 'Kanchi', 'Muziris', 'Bharuch'],
    palette: { asphalt: '#b39a74', dirt: '#b58a58', walk: '#d0b68a', kerb: '#a98a62', concrete: '#d9bf95', lawn: '#8fa050', paint: '#e8d8b4', centreLine: '#b8a07a', downtown: ['#f3e9d3', '#d9b27c', '#b8623f'], apartments: ['#f3e9d3', '#d9983a', '#e6cfa2'], shops: ['#f3e9d3', '#d9983a', '#b02c33'], houses: ['#f5ecd9', '#ead0a2', '#d9b27c', '#b58a58'], industry: ['#b58a58', '#b4583a', '#c9a06c'], flatRoof: '#d9b27c', houseRoofs: ['#a8492f', '#b85a3a', '#c09a55'], leaves: ['#6f9440', '#87a548', '#5d8a3c'], pines: ['#4f7a3a', '#5d8a3c', '#456f35'] },
    citizenColors: { tops: ['#f4eee0', '#e58a1f', '#b02c33', '#147a7e', '#f0b92e', '#9a6540'], bottoms: ['#f4eee0', '#e9dcc0', '#2c4a86', '#d98f3a'] },
  },
  labels: {
    city_wall: ['City Rampart', 'Stone rampart with round towers. Roads through it pass under a gate.', 'city-wall'],
    road_dirt: ['Bullock Track', 'Red earth track for carts and herds.', 'bullock-cart'],
    road_street: ['Lamp Street', 'Paved street lit by stone oil lamps.', 'temple-lamp'],
    road_avenue: ['Royal Road', 'Broad shaded road for chariots, elephants and processions.', 'royal-elephant'],
    zone_residential: ['Homes', 'Courtyard homes, merchant houses, huts and high residences.', 'merchant-house'],
    zone_commercial: ['Bazaars', 'Spices, printed cotton, jewels and copper.', 'grand-bazaar'],
    zone_industrial: ['Guild Workshops', 'Weavers, dyers, smiths and bronze casters.', 'iron-forge'],
    zone_agriculture: ['Millet & Cotton Fields', 'Millet, cotton and pasture for zebu cattle.', 'farm-huts'],
    utility_water_pipe: ['Water Channel', 'Brick-lined channel that leads water from the tanks.', 'stepwell'],
  },
  toolbar: {
    water: 'Tanks & Wells',
    categories: { Walls: ['City Rampart', 'city-wall'], Roads: ['Tracks & Roads', 'bullock-cart'], Zones: ['Quarters', 'merchant-house'], Parks: ['Groves', 'banyan-green'], Waterfront: ['River & Sea', 'river-boat'], Services: ['City Services', 'city-council'] },
    services: [
      ['government', 'Palace & Council', 'gupta-palace', ['gov_city_hall', 'gov_parliament', 'gov_courthouse', 'gov_monument']],
      ['culture', 'Temples & Arts', 'tower-temple', ['tour_museum', 'tour_landmark', 'tour_stadium', 'art_theater', 'art_gallery', 'art_sculpture_park', 'art_concert_hall']],
      ['learning', 'Learning', 'nalanda', ['edu_elementary', 'edu_library', 'edu_university']],
      ['healing', 'Healing', 'arogya-hospital', ['health_clinic', 'health_hospital', 'health_cemetery']],
      ['watch', 'Watch & Fire', 'city-watch', ['police_station', 'police_hq', 'fire_station']],
      ['water', 'Stepwells', 'stepwell', ['utility_water_pipe', 'water_pump_station', 'water_tower']],
    ],
  },
  life: {
    farmAnimals: { cattle: ['brown-cow', 'sheep'], horse: ['horse'] },
    worship: { defaultStyle: 'chanting', gatheringLabel: 'Temple Worship', sites: [
      { buildingType: 'art_concert_hall', style: 'chanting', gatheringLabel: 'Evening Hymns', draw: 1.3 },
      { buildingType: 'tour_museum', style: 'chanting', gatheringLabel: 'Puja at the Temple', draw: 1.6 }, { buildingType: 'tour_landmark', style: 'prostration', gatheringLabel: 'Walking Round the Stupa', draw: 1.5 }, { buildingType: 'art_gallery', style: 'contemplation', gatheringLabel: 'Meditation in the Cave', draw: 0.9 }, { buildingType: 'health_cemetery', style: 'contemplation', gatheringLabel: 'Lamps for the Departed', draw: 0.8 }] },
    exclusiveOutfits: true,
    outfits: [
      { id: 'cotton-dhoti', name: 'Cotton Dhoti', price: 0, note: 'White wrap and a light shoulder cloth', outfit: { jacket: '#f4eee0', shirt: '#9a6540', trousers: '#f4eee0' }, accessories: ['toga-drape'], accessoryColor: '#f4eee0', default: true },
      { id: 'trader-tunic', name: 'Trader’s Tunic', price: 180, note: 'Peacock-blue tunic with a yellow sash', outfit: { jacket: '#147a7e', shirt: '#f0b92e', trousers: '#f4eee0' }, accessories: ['haori-sash'], accessoryColor: '#f0b92e', keeper: true },
      { id: 'monk-robe', name: 'Monk’s Robe', price: 60, note: 'Saffron robe over one shoulder', outfit: { jacket: '#e58a1f', shirt: '#9a6540', trousers: '#e58a1f' }, accessories: ['toga-drape'], accessoryColor: '#e58a1f' },
      { id: 'festival-silk', name: 'Festival Silk', price: 640, note: 'Madder red with a gold border', outfit: { jacket: '#b02c33', shirt: '#e3ab35', trousers: '#f4eee0' }, accessories: ['lei'], accessoryColor: '#e58a1f' },
      { id: 'court-dress', name: 'Court Dress', price: 1500, note: 'Fine muslin and a broad jewelled collar', outfit: { jacket: '#f3e9d3', shirt: '#b02c33', trousers: '#e3ab35' }, accessories: ['usekh'], accessoryColor: '#e3ab35' },
    ],
    shopSign: { style: 'terracotta', background: '#a8492f', borderColor: '#e3ab35', textColor: '#f7ecd0' },
    shopOverrides: {
      clothes: { name: 'Cotton & Silk House', icon: '🧵', color: '#b02c33', tagline: 'Muslin, printed cotton and silk', keeper: 'cloth seller', hours: [7, 19], weight: 0.3, listLabel: 'Wraps & Tunics' },
      barber: { name: 'Barber & Oil Massage', icon: '✂', color: '#147a7e', tagline: 'Sesame oil, combs and garlands', keeper: 'barber', hours: [7, 18], weight: 0.22, listLabel: 'Hair & Oils' },
      laundry: { name: 'Riverside Washers', icon: '💧', color: '#3f8fa8', tagline: 'Washed at the ghat before noon', keeper: 'washer', hours: [6, 17], weight: 0.18, listLabel: 'Washing' },
      cars: { name: 'Bullock & Chariot Yard', icon: '🐂', color: '#6f4125', tagline: 'Carts, chariots and an elephant', keeper: 'stable master', hours: [7, 19], weight: 0.2, listLabel: 'Carts & Animals' },
      tattoo: { enabled: false }, guns: { enabled: false },
    },
    shopProducts: {
      barber: [{ id: 'hair-oiled', name: 'Oiled & Combed', price: 16, note: 'With warm sesame oil', hair: {} }, { id: 'hair-monk', name: 'Monk’s Shave', price: 20, note: 'Close-shaved', hair: { crop: 0.85 } }, { id: 'hair-henna', name: 'Henna Red', price: 48, note: 'A copper shine', hair: { shade: '#6e2f1c' } }, { id: 'hair-raven', name: 'Raven Black', price: 50, note: 'Dark as the monsoon', hair: { shade: '#120f0e' } }],
      laundry: [{ id: 'wash-ghat', name: 'Ghat Wash & Sun Bleach', price: 10, note: 'Spread on the steps to dry' }],
      cars: [{ id: 'veh-chariot', name: 'Horse Chariot', price: 0, note: 'Quick and light on its wheels', vehicleId: 'horse-chariot', paint: '#b02c33', mark: '🐎', default: true }, { id: 'veh-bullock', name: 'Bullock Cart', price: 1500, note: 'Carries anything, slowly', vehicleId: 'bullock-cart', paint: '#e9e1d2', mark: '🐂' }, { id: 'veh-palanquin', name: 'Palanquin', price: 4600, note: 'Four bearers and silk curtains', vehicleId: 'palanquin', paint: '#147a7e', mark: '🛋' }, { id: 'veh-elephant', name: 'Royal Elephant', price: 12000, note: 'Everyone will make way', vehicleId: 'royal-elephant', paint: '#726a68', mark: '🐘' }],
    },
  },
  facts: [
    ['india-guptas', 'The Gupta Age', 'c. 320 – 550', 'politics', 'The Gupta kings ruled much of northern India from the 4th century to the 6th. Art, science and literature flourished in their time.', 'Around 415 the throne passed to Kumaragupta I. The Deccan belonged to the Vakatakas, who were allied with the Guptas by marriage.', `${W}Gupta_Empire`, ['gov_parliament', 'gov_city_hall'], true],
    ['india-vakatakas', 'Kings of the Deccan', '3rd – 5th century', 'politics', 'The Vakataka dynasty ruled the Deccan plateau. Prabhavatigupta, a Gupta princess, governed there for her young sons.', 'The painted caves of the later group at Ajanta were cut under Vakataka rule, in the 5th century.', `${W}Vakataka_dynasty`, ['gov_parliament', 'gov_courthouse'], true],
    ['india-ajanta', 'The Painted Caves of Ajanta', '2nd century BC – 5th century AD', 'culture', 'About thirty Buddhist halls and monasteries were cut into a horseshoe-shaped cliff at Ajanta.', 'Their wall paintings show stories of the Buddha’s earlier lives, with palaces, ships, elephants and crowds. They are among the finest that survive from the ancient world.', `${W}Ajanta_Caves`, ['art_gallery'], false],
    ['india-nalanda', 'Nalanda', '5th – 12th century', 'society', 'The monastery of Nalanda was founded in the 5th century and became a famous centre of learning.', 'A seal names a Gupta king, probably Kumaragupta I, as its founder. Chinese scholars such as Xuanzang later studied there for years.', `${W}Nalanda_mahavihara`, ['edu_university'], false],
    ['india-iron', 'The Pillar that Does Not Rust', 'c. 400', 'engineering', 'The Iron Pillar of Delhi is over seven metres tall, weighs more than six tonnes, and has resisted rust for some sixteen centuries.', 'Its iron contains a good deal of phosphorus, which helped a thin protective film to form. An inscription praises a king called Chandra, usually taken to be Chandragupta II.', `${W}Iron_pillar_of_Delhi`, ['gov_monument', 'zone_industrial'], true],
    ['india-stupa', 'What Is a Stupa?', '3rd century BC onward', 'culture', 'A stupa is a solid mound that holds Buddhist relics. Pilgrims walk round it clockwise.', 'The Great Stupa at Sanchi was begun under Ashoka in the 3rd century BC. It was later enlarged and given four carved gateways.', `${W}Sanchi`, ['tour_landmark'], true],
    ['india-temples', 'The First Stone Towers', 'c. 500', 'engineering', 'Early Hindu stone temples were small square shrines. In the Gupta age some began to rise into towers.', 'The Dashavatara temple at Deogarh is one of the earliest known with a tower. Later temples grew much taller.', `${W}Dashavatara_Temple,_Deogarh`, ['tour_museum'], false],
    ['india-zero', 'Counting with Nothing', '5th – 7th century', 'society', 'Indian mathematicians wrote numbers with place values and came to treat zero as a number.', 'Aryabhata wrote his great work in 499, and Brahmagupta set out rules for zero in 628. The digits used around the world today descend from Indian ones.', `${W}Hindu%E2%80%93Arabic_numeral_system`, ['edu_elementary', 'edu_library'], false],
    ['india-kalidasa', 'Kalidasa', 'c. 4th – 5th century', 'culture', 'Kalidasa, often called the greatest poet of classical Sanskrit, wrote plays and poems that are still performed.', 'His play about Shakuntala tells of a king who forgets the woman he loves. Little is known about his life.', `${W}Kalidasa`, ['art_theater'], false],
    ['india-faxian', 'A Pilgrim’s Report', 'c. 399 – 412', 'society', 'The Chinese monk Faxian walked to India to find Buddhist books and wrote about what he saw.', 'At Pataliputra he described houses where the poor and sick were given food and medicine free of charge, paid for by wealthy citizens.', `${W}Faxian`, ['health_hospital', 'road_avenue'], false],
    ['india-sushruta', 'The Surgeon’s Book', 'Antiquity', 'society', 'The Sushruta Samhita, an old Sanskrit medical text, describes surgical tools and operations in detail.', 'It includes a way to rebuild a nose with a flap of skin. Surgeons in Europe took an interest in the Indian method in the 1790s.', `${W}Sushruta_Samhita`, ['health_clinic', 'health_hospital'], false],
    ['india-guilds', 'The Guilds', 'Ancient era', 'economy', 'Merchants and craftsmen belonged to guilds, called shreni, that set rules, trained members and held money on trust.', 'An inscription from Mandasor tells how a guild of silk weavers paid for a temple of the Sun in the 430s.', `${W}Shreni`, ['gov_city_hall', 'zone_industrial', 'zone_commercial'], true],
    ['india-trade', 'Pepper for Gold', '1st century BC onward', 'economy', 'Ships used the monsoon winds to cross between India and the Red Sea. Pepper, cotton and ivory went west, and gold and wine came back.', 'Muziris on the Kerala coast was among the best-known ports. By the 5th century trade with Southeast Asia was growing too.', `${W}Muziris`, ['trans_harbor', 'waterfront_dock'], true],
    ['india-cotton', 'The Cloth of India', 'Ancient era', 'economy', 'Cotton was grown and woven in South Asia thousands of years ago.', 'Indian dyers learned to make colours that did not wash out. Their cloth was worn from Egypt to Indonesia.', `${W}History_of_cotton`, ['zone_agriculture', 'zone_industrial'], true],
    ['india-stepwells', 'Stairs to the Water', 'Ancient era onward', 'engineering', 'Stepwells and stepped tanks let people walk down to the water as its level fell in the dry season.', 'The most splendid ones, with carved galleries many storeys deep, were built in Gujarat and Rajasthan some centuries after this era.', `${W}Stepwell`, ['water_pump_station', 'water_tower'], true],
    ['india-elephants', 'Four Arms of War', 'Ancient era', 'military', 'Old Indian texts count four parts of an army: elephants, chariots, cavalry and infantry.', 'Elephants broke lines and carried commanders. By Gupta times cavalry had grown in importance and chariots had faded from battle.', `${W}War_elephant`, ['police_hq', 'tour_stadium'], false],
  ],
  missions: [
    { id: 'india-m1-water', title: 'Steps to the Water', subtitle: 'Stepwell & First Homes', briefing: 'The monsoon is months away and the ground is hard. Build a stepwell that will not run dry, lead its water into town and mark out the first homes.', completionText: 'Copper pots flash on the steps, and a sacred basil is planted in every new courtyard.', factIds: ['india-stepwells'], objectives: [{ id: 'obj-well', description: 'Build a Stepwell', kind: 'build', buildingType: 'water_pump_station', count: 1 }, { id: 'obj-channels', description: 'Lay 4 water channels', kind: 'build', buildingType: 'utility_water_pipe', count: 4 }, { id: 'obj-homes', description: 'Zone 3 Home lots', kind: 'zone_count', zone: 'residential', count: 3 }], reward: { money: 10000000, badge: 'Keeper of the Tank' } },
    { id: 'india-m2-guilds', title: 'The Guilds Arrive', subtitle: 'Cotton, Iron & Bazaar', briefing: 'Weavers and smiths will settle here if they can find cotton, charcoal and customers. Give them fields, workshops and a bazaar.', completionText: 'Looms knock, hammers ring, and the bazaar smells of pepper and sandalwood.', factIds: ['india-guilds', 'india-cotton'], prerequisiteMissionIds: ['india-m1-water'], objectives: [{ id: 'obj-fields', description: 'Zone 2 Millet & Cotton Field lots', kind: 'zone_count', zone: 'agriculture', count: 2 }, { id: 'obj-workshop', description: 'Zone 1 Guild Workshop lot', kind: 'zone_count', zone: 'industrial', count: 1 }, { id: 'obj-bazaar', description: 'Zone 2 Bazaar lots', kind: 'zone_count', zone: 'commercial', count: 2 }], reward: { money: 20000000, badge: 'Friend of the Guilds' } },
    { id: 'india-m3-stupa', title: 'The White Dome', subtitle: 'Stupa & Painted Cave', briefing: 'Monks have come from the hills with a casket of relics. Raise a stupa over it, and let their painters have a cave hall to fill with stories.', completionText: 'Pilgrims walk round the dome at dawn. In the cave a painter holds up a lamp, and a whole palace appears on the wall.', factIds: ['india-stupa', 'india-ajanta'], prerequisiteMissionIds: ['india-m2-guilds'], objectives: [{ id: 'obj-stupa', description: 'Build the Great Stupa', kind: 'build', buildingType: 'tour_landmark', count: 1 }, { id: 'obj-cave', description: 'Build a Painted Cave Hall', kind: 'build', buildingType: 'art_gallery', count: 1 }], reward: { money: 80000000, badge: 'Patron of Painters' } },
    { id: 'india-m4-healing', title: 'Medicine and Numbers', subtitle: 'Clinic & Gurukul', briefing: 'A travelling physician and a teacher of arithmetic both ask for a roof. Give each of them one.', completionText: 'The physician grinds turmeric while next door the pupils argue about how to write down nothing at all.', factIds: ['india-sushruta', 'india-zero'], prerequisiteMissionIds: ['india-m3-stupa'], objectives: [{ id: 'obj-clinic', description: 'Build a Vaidya’s Clinic', kind: 'build', buildingType: 'health_clinic', count: 1 }, { id: 'obj-gurukul', description: 'Build a Gurukul', kind: 'build', buildingType: 'edu_elementary', count: 1 }], reward: { money: 260000000, badge: 'Friend of the Learned' } },
    { id: 'india-m5-tower', title: 'Towers of the Golden Age', subtitle: 'Palace & Temple', briefing: 'The king will hold court here if the city is worthy. Build him a palace, and beside it a temple with a tower of stone.', completionText: 'Elephants kneel at the palace gate, bells ring from the tower, and a poet is already looking for a rhyme.', factIds: ['india-temples', 'india-guptas'], prerequisiteMissionIds: ['india-m4-healing'], objectives: [{ id: 'obj-palace', description: 'Build the Royal Palace', kind: 'build', buildingType: 'gov_parliament', count: 1 }, { id: 'obj-temple', description: 'Build the Tower Temple', kind: 'build', buildingType: 'tour_museum', count: 1 }], reward: { money: 10000000, badge: 'Light of the Deccan' } },
  ],
  storyEvents: [
    { id: 'india-ev-founding', title: 'Where the Trade Roads Meet', yearLabel: '415', narrative: 'Bullock carts creak in from the coast with sea salt on their wheels, and others come down from the north with news of the Gupta court. This is a good place for a city. First, it needs water.', factIds: ['india-guptas'], trigger: { kind: 'on_start' }, cue: { animationCue: 'construction_boom' } },
    { id: 'india-ev-monsoon', title: 'The Late Monsoon', yearLabel: 'Second Year', narrative: 'The clouds pile up every evening and drift away every night. The fields are cracking. The guilds offer to dig new tanks if the treasury feeds the diggers.', factIds: ['india-stepwells'], trigger: { kind: 'game_year', gameYear: 2 }, cue: { weather: 'clear' }, choices: [
      { id: 'dig-tanks', label: 'Dig the Tanks', description: 'Feed the diggers from the treasury and store every drop.', outcomeText: 'A thousand baskets of earth go up the bank before the first thunder.', moneyDelta: -250000, unlockFactIds: ['india-guilds'], cue: { animationCue: 'construction_boom' } },
      { id: 'hold-festival', label: 'Wait for the Rain', description: 'Keep the gold and ask the temples to pray.', outcomeText: 'Drums and chanting go on through the night.', moneyDelta: 0, unlockFactIds: ['india-faxian'] }] },
    { id: 'india-ev-full-tanks', title: 'Every Tank Is Full', yearLabel: 'Second Year', narrative: 'The rain comes all at once and the new tanks catch it. Lotuses open on water that was dust a month ago.', factIds: ['india-stepwells'], trigger: { kind: 'choice_made', eventId: 'india-ev-monsoon', choiceId: 'dig-tanks' }, cue: { weather: 'rain', animationCue: 'celebration' } },
    { id: 'india-ev-thin-harvest', title: 'A Thin Harvest', yearLabel: 'Second Year', narrative: 'The rain comes late and most of it runs away to the river. The harvest is thin, and rich families open their doors to feed their neighbours until spring.', factIds: ['india-faxian'], trigger: { kind: 'choice_made', eventId: 'india-ev-monsoon', choiceId: 'hold-festival' }, cue: { weather: 'storm' } },
    { id: 'india-ev-ship', title: 'A Ship with Painted Eyes', yearLabel: 'Trade Season', narrative: 'The first big trader of the season ties up with silver, coral and wine. Her captain swears that he steered by the wind alone, straight across the open sea.', factIds: ['india-trade'], trigger: { kind: 'building_built', buildingType: 'trans_harbor' }, cue: { focusBuildingType: 'trans_harbor', animationCue: 'parade' } },
    { id: 'india-ev-festival', title: 'The Procession of Elephants', yearLabel: 'Festival Day', narrative: 'Forty elephants in red and gold walk from the palace to the temple. The youngest one steals a garland, and the whole city laughs.', factIds: ['india-elephants', 'india-kalidasa'], trigger: { kind: 'mission_completed', missionId: 'india-m5-tower' }, cue: { weather: 'clear', focusBuildingType: 'tour_museum', animationCue: 'celebration' } },
  ],
  scenarios: [{ id: 'india-pratishthana-415', title: 'Pratishthana, 415: City of Guilds', yearLabel: '415', startYear: 415, siteId: 'deccan-plateau', cityName: 'Pratishthana', description: 'Turn a crossroads on the Deccan into a golden-age city, from its first stepwell to its temple tower.', historicalContext: 'Pratishthana, today’s Paithan, was an old trading city on the Godavari river. Around 415 northern India was ruled by the Guptas, and the Deccan by their allies the Vakatakas. The site is the game’s Deccan Plateau, west of the real city.', startingMoney: 75000000, difficulty: 'story', missionIds: ['india-m1-water', 'india-m2-guilds', 'india-m3-stupa', 'india-m4-healing', 'india-m5-tower'], eventIds: ['india-ev-founding', 'india-ev-monsoon', 'india-ev-full-tanks', 'india-ev-thin-harvest', 'india-ev-ship', 'india-ev-festival'], factIds: ['india-guptas', 'india-vakatakas', 'india-guilds', 'india-trade'] }],
};
