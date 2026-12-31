/** Ming China, 1405: Nanjing in the year that the treasure fleet first sailed. */
import {
  CELL, COMMON, HATS, THREE, addBox, addCone, addCyl, addSphere, at, axle, bar, carried, corners, dome, doorway, drawn, flag, frustum,
  gable, hipRoof, horse, hull, jar, jetty, lathe, lot, mat, named, ox, person, pond, porch, put, ridden, rider, rod, sacks,
  sitter, spread, stall, steps, still, train, tree, vault, windows, yardWall,
} from '../lib/eraModelKit.mjs';

const M = {
  ...COMMON,
  plaster: mat(0xefe9dc, { roughness: 0.94 }),
  vermilion: mat(0xa8321f, { roughness: 0.82 }),
  wallRed: mat(0x9c3a2b, { roughness: 0.93 }),
  tile: mat(0x4b5257, { roughness: 0.85 }),
  tileDark: mat(0x33393d, { roughness: 0.85 }),
  imperial: mat(0xdd9f2c, { roughness: 0.5, metalness: 0.08 }),
  imperialDark: mat(0xb47a1c, { roughness: 0.55, metalness: 0.08 }),
  jade: mat(0x3d8a72, { roughness: 0.5 }),
  marble: mat(0xe9e6dc, { roughness: 0.8 }),
  brick: mat(0x8d8a83, { roughness: 0.96 }),
  porcelain: mat(0xf4f6f3, { roughness: 0.3 }),
  cobalt: mat(0x2d55a5, { roughness: 0.4 }),
  paper: mat(0xf1e6c8, { roughness: 0.9 }),
  silkRed: mat(0xc2352c, { roughness: 0.65 }),
  silkBlue: mat(0x35629f, { roughness: 0.65 }),
  bamboo: mat(0xb9a55c, { roughness: 0.85 }),
  blossom: mat(0xe9a3b4, { roughness: 0.95 }),
  skin: mat(0xd9a679, { roughness: 0.8 }),
  indigo: mat(0x2f4468, { roughness: 0.94 }),
  hemp: mat(0xb8a27a, { roughness: 0.96 }),
  official: mat(0x8f2430, { roughness: 0.8 }),
  buffalo: mat(0x4a4644, { roughness: 0.95 }),
  bay: mat(0x7a4a2c, { roughness: 0.88 }),
  sail: mat(0xb5683d, { roughness: 0.96 }),
};
const worker = { robe: M.hemp, skin: M.skin, legs: M.hemp, hat: HATS.cone(M.bamboo), skirt: 0.3, sash: M.indigo };
const porter = { robe: M.indigo, skin: M.skin, legs: M.indigo, hat: HATS.bun(M.black), skirt: 0.3, sash: M.silkRed };
const scholar = { robe: M.silkBlue, skin: M.skin, legs: M.black, hat: HATS.cap(M.black), skirt: 0.75, sash: M.black };
const official = { robe: M.official, skin: M.skin, legs: M.black, hat: HATS.cap(M.black), skirt: 0.75, sash: M.gold };
const soldier = { robe: M.wallRed, skin: M.skin, legs: M.black, hat: HATS.helmet(M.iron), skirt: 0.45, sash: M.black };

/** A tiled roof with lifted corners, a heavy ridge and painted brackets below the eaves. */
function tiled(g, w, h, d, x, y, z, { roof = M.tile, cap = M.tileDark, over = 1.1, brackets = true, ridge } = {}) {
  if (brackets) { addBox(g, w + 0.25, 0.2, d + 0.25, M.jade, x, y - 0.2, z); addBox(g, w + 0.5, 0.14, d + 0.5, M.vermilion, x, y, z); }
  const W = w + over * 2, D = d + over * 2, half = ridge ?? Math.max(0.3, (W - D) / 2 + D * 0.16);
  hipRoof(g, W, h, D, roof, x, y + 0.1, z, { sag: 1.5, lift: 0.2, ridge: half, cap });
  for (const s of [-1, 1]) { addBox(g, 0.28, h * 0.22 + 0.25, 0.3, cap, x + s * half, y + h - 0.02, z); addSphere(g, 0.13, cap, x + s * (half + 0.1), y + h * 1.22 + 0.25, z, 6); }
}

/** A hall: platform, walls, a porch of red pillars and a tiled roof, or two roofs with `double`. */
function hall(g, { w, h = 3.2, d, x = 0, y = 0.3, z = 0, wall = M.plaster, plat = 0.5, roof = M.tile, cap, rise = d * 0.32, cols = Math.max(4, Math.round(w / 2.2)), double = false, stair = true, stone = M.marble, over, win = true }) {
  if (plat) { addBox(g, w + 1.6, plat, d + 2, stone, x, y, z + 0.2); if (stair) steps(g, x, y, z + d / 2 + 1.3, Math.min(3, w * 0.4), Math.max(2, Math.round(plat / 0.2)), stone, 0.26, plat / Math.max(2, Math.round(plat / 0.2))); }
  const b = { w, h, d, x, y: y + plat, z };
  addBox(g, w, h, d, wall, x, b.y, z);
  spread(cols, w - 0.2, px => addCyl(g, 0.15, 0.17, h, M.vermilion, x + px, b.y, z + d / 2 + 0.55, 10));
  addBox(g, w + 0.3, 0.3, 0.36, M.jade, x, b.y + h - 0.32, z + d / 2 + 0.55);
  if (win) windows(g, b, { first: 1, win: [0.9, 1.3], pane: M.paper, frame: M.vermilion, sides: [0], gap: w / Math.max(2, cols - 1), clear: 0.8, bars: 2 });
  doorway(g, b, 1.5, Math.min(2.4, h * 0.8), { leaf: M.vermilion, frame: M.timberDark });
  let top = b.y + h;
  const opts = { roof, cap: cap ?? (roof === M.imperial ? M.imperialDark : M.tileDark), over };
  if (double) {
    tiled(g, w + 0.6, rise * 0.55, d + 1.2, x, top, z, { ...opts, ridge: (w + 0.6) / 2 - 0.6 });
    addBox(g, w * 0.8, 1.5, d * 0.72, M.vermilion, x, top + rise * 0.3, z);
    spread(cols, w * 0.76, px => addBox(g, 0.5, 0.5, 0.08, M.paper, x + px, top + rise * 0.3 + 0.75, z + d * 0.36));
    top += rise * 0.3 + 1.5;
    tiled(g, w * 0.8, rise, d * 0.72, x, top, z, opts);
  } else tiled(g, w, rise, d + 1.1, x, top, z + 0.2, opts);
  return { ...b, top: top + rise };
}

/** A white-walled southern house with a black gable roof and stepped fire-walls at its ends. */
function townhouse(g, w, h, d, x, y, z, { rows = 1, turn = false, wall = M.plaster, clear = 1.2 } = {}) {
  at(g, x, y, z, turn ? Math.PI / 2 : 0, q => {
    const b = { w, h, d, y: 0 };
    addBox(q, w, h, d, wall); addBox(q, w + 0.06, 0.5, d + 0.06, M.brick);
    gable(q, w, d * 0.3, d + 1.1, M.tile, 0, h, 0);
    addBox(q, w, 0.2, 0.3, M.tileDark, 0, h + d * 0.3 - 0.08, 0);
    for (const s of [-1, 1]) for (const [k, up] of [[1, 0.5], [0.62, d * 0.17 + 0.4], [0.28, d * 0.3 + 0.45]]) {
      addBox(q, 0.34, h + up, (d + 0.7) * k, wall, s * w / 2, 0, 0); addBox(q, 0.6, 0.14, (d + 0.7) * k + 0.24, M.tileDark, s * w / 2, h + up, 0);
    }
    windows(q, b, { rows, first: 1, rise: 2.5, win: [0.9, 1], pane: M.paper, frame: M.timberDark, sides: [0, 2], gap: 2.1, clear, bars: 2 });
    doorway(q, b, 1.2, 2.1, { leaf: M.timberDark, frame: M.brick });
  });
}

/** An open pavilion. */
function pavilion(g, x, y, z, r = 1.5, h = 2.4, roof = M.tile) {
  addBox(g, r * 2 + 0.6, 0.25, r * 2 + 0.6, M.marble, x, y, z);
  corners((a, b) => addCyl(g, 0.1, 0.11, h, M.vermilion, x + a * r * 0.9, y + 0.25, z + b * r * 0.9, 8));
  tiled(g, r * 2, r * 0.85, r * 2, x, y + 0.25 + h, z, { roof, over: 0.55, ridge: 0.06 });
}

/** A pagoda of eight sides. */
function pagoda(g, x, y, z, levels, r, step, { wall = M.plaster, roof = M.tile, trim = M.vermilion } = {}) {
  const oct = (r0, r1, h, m, py) => put(g, new THREE.CylinderGeometry(r0, r1, h, 8).rotateY(Math.PI / 8), m, x, py + h / 2, z);
  oct(r * 1.35, r * 1.45, 0.6, M.marble, y); y += 0.6;
  for (let i = 0; i < levels; i++) {
    const q = r * (1 - i * 0.055), h = step * (1 - i * 0.03);
    oct(q * 0.97, q, h, wall, y);
    for (let k = 0; k < 8; k++) at(g, x, y, z, k * Math.PI / 4, s => {
      addBox(s, q * 0.34, h * 0.5, 0.12, k % 2 ? trim : M.black, 0, h * 0.16, q * 0.91);
      put(s, new THREE.SphereGeometry(0.07, 6, 5), M.gold, 0, h - 0.12, q * 1.42);
    });
    oct(q * 1.02, q * 1.02, 0.14, trim, y + h - 0.3);
    oct(q * 0.9, q * 1.48, 0.42, roof, y + h - 0.12);
    y += h + 0.18;
  }
  const s = r * 0.5;
  addCone(g, r * 0.6, s * 1.3, roof, x, y, z, 8); y += s * 1.1;
  for (let i = 0; i < 6; i++) addCyl(g, (0.3 - i * 0.035) * s * 2, (0.33 - i * 0.035) * s * 2, 0.13, M.gold, x, y + i * 0.24, z, 10);
  addCone(g, 0.1, 1, M.gold, x, y + 1.4, z, 8); addSphere(g, 0.17, M.gold, x, y + 1.5, z, 8);
}

/** Paifang: the painted gate of beams on tall posts. */
function paifang(g, x, y, z, w, h, roof = M.tile) {
  for (const [px, k] of [[-w / 2, 0.8], [-w / 5, 1], [w / 5, 1], [w / 2, 0.8]]) { addBox(g, 0.34, h * k, 0.34, M.vermilion, x + px, y, z); addBox(g, 0.7, 0.7, 0.9, M.marble, x + px, y, z); }
  for (const [px, len, k] of [[-w * 0.35, w * 0.3, 0.8], [w * 0.35, w * 0.3, 0.8], [0, w * 0.4, 1]]) {
    addBox(g, len, 0.4, 0.28, M.jade, x + px, y + h * k - 0.4, z); addBox(g, len, 0.35, 0.24, M.vermilion, x + px, y + h * k - 1, z); addBox(g, len * 0.4, 0.4, 0.3, M.gold, x + px, y + h * k - 0.75, z);
    tiled(g, len - 0.2, 0.7, 0.5, x + px, y + h * k + 0.1, z, { roof, over: 0.4, brackets: false });
  }
}

const lantern = (g, x, y, z, s = 1) => { put(g, new THREE.SphereGeometry(0.24 * s, 10, 8).scale(1, 0.85, 1), M.glow, x, y, z); for (const k of [-0.2, 0.17]) addCyl(g, 0.12 * s, 0.12 * s, 0.06 * s, M.gold, x, y + k * s, z, 8); addBox(g, 0.05 * s, 0.25 * s, 0.05 * s, M.silkRed, x, y - 0.45 * s, z); };
const lion = (g, x, y, z) => { addBox(g, 0.8, 0.6, 1, M.marble, x, y, z); put(g, new THREE.SphereGeometry(0.36, 9, 7).scale(0.9, 1.2, 1), M.stone, x, y + 0.95, z - 0.1); addSphere(g, 0.3, M.stone, x, y + 1.45, z + 0.15, 9); for (const s of [-1, 1]) addCyl(g, 0.09, 0.11, 0.6, M.stone, x + s * 0.18, y + 0.6, z + 0.3, 6); };
/** A pierced scholar's rock. */
const rock = (g, x, y, z, s = 1) => { for (let i = 0; i < 5; i++) put(g, new THREE.DodecahedronGeometry((0.6 - i * 0.07) * s).scale(1, 1.25, 0.75), M.stone, x + Math.sin(i * 2.1) * 0.28 * s, y + (0.4 + i * 0.52) * s, z + Math.cos(i * 1.7) * 0.2 * s).rotation.set(i, i * 2, 0); };
/** A garden wall along x with a round moon gate in its middle. */
function moonWall(g, x, y, z, w, h = 2.6) {
  const shape = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]].map(p => new THREE.Vector2(...p)));
  shape.holes.push(new THREE.Path().absarc(0, 1.15, 1, 0, Math.PI * 2, true));
  put(g, new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 20 }), M.plaster, x, y, z);
  put(g, new THREE.TorusGeometry(1.03, 0.08, 6, 26), M.brick, x, y + 1.15, z + 0.3);
  gable(g, w, 0.35, 0.9, M.tile, x, y + h, z + 0.15);
}
const fence = (g, x, y, z, w) => { spread(Math.max(2, Math.round(w / 1.2)), w, px => addBox(g, 0.16, 0.9, 0.16, M.marble, x + px, y, z)); for (const k of [0.35, 0.72]) addBox(g, w, 0.12, 0.1, M.marble, x, y + k, z); };

/** A Chinese junk's battened sail. */
function battened(g, x, y, z, w, h, m = M.sail) {
  addCyl(g, 0.09 * w / 3, 0.14 * w / 3, h * 1.25, M.timberDark, x, y - h * 0.12, z, 8);
  slab2(g, [[-w * 0.4, 0], [w * 0.6, h * 0.08], [w * 0.5, h * 0.78], [-w * 0.3, h]], m, x, y, z + 0.12);
  for (let i = 0; i <= 5; i++) bar(g, [x - w * (0.4 - i * 0.02), y + h * i * 0.198, z + 0.2], [x + w * (0.6 - i * 0.02), y + h * (0.08 + i * 0.14), z + 0.2], 0.035 * w / 3 + 0.015, M.timberDark, 5);
}
const slab2 = (g, pts, m, x, y, z) => put(g, new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth: 0.05, bevelEnabled: false }), m, x, y, z);

const civic = {
  gov_parliament: { id: 'imperial-palace', name: 'Imperial Palace', description: 'Gate, courtyard and throne hall on three marble terraces, all under golden tiles.', build: lot(4, 4, g => {
    yardWall(g, 22, 22, { h: 2.6, gate: 7, t: 0.8, wall: M.wallRed, cap: M.imperial, posts: false });
    [[17, 12, 0.7], [15.4, 10.4, 0.7], [13.8, 8.8, 0.7]].forEach(([w, d, h], i) => { addBox(g, w, h, d, M.marble, 0, 0.3 + i * 0.7, -4.4); fence(g, -w / 4 - 0.8, 1 + i * 0.7, -4.4 + d / 2 - 0.15, w / 2 - 2); fence(g, w / 4 + 0.8, 1 + i * 0.7, -4.4 + d / 2 - 0.15, w / 2 - 2); });
    steps(g, 0, 0.3, 1.5, 3.2, 10, M.marble, 0.26, 0.21);
    hall(g, { w: 11.4, h: 3.4, d: 5.2, y: 2.4, z: -5, wall: M.wallRed, plat: 0, roof: M.imperial, rise: 2.2, cols: 8, double: true });
    addBox(g, 7.4, 3, 3, M.wallRed, 0, 0.3, 9.4); for (const x of [-2, 0, 2]) slab2(g, [[-0.6, 0], [0.6, 0], [0.6, 1.5], [0.3, 2], [-0.3, 2], [-0.6, 1.5]], M.black, x, 0.3, 10.9);
    hall(g, { w: 5.6, h: 1.8, d: 1.7, y: 3.3, z: 9.3, wall: M.vermilion, plat: 0, roof: M.imperial, rise: 1.2, cols: 5, over: 0.8 });
    for (const s of [-1, 1]) {
      at(g, s * 9, 0, 1.5, -s * Math.PI / 2, q => hall(q, { w: 8, h: 2.3, d: 2.2, wall: M.wallRed, plat: 0.3, roof: M.imperial, rise: 1.1, cols: 5, over: 0.6 }));
      pavilion(g, s * 9.6, 2.6, 9.6, 1, 1.3, M.imperial); pavilion(g, s * 9.6, 2.6, -9.6, 1, 1.3, M.imperial); lion(g, s * 3, 0.3, 6);
    }
  }) },
  gov_city_hall: { id: 'yamen', name: 'Yamen', description: 'Office and home of the magistrate, who taxes, judges and governs from behind a drum gate.', build: lot(3, 3, g => {
    yardWall(g, 16.2, 16.2, { h: 2.2, gate: 5, wall: M.brick, cap: M.tile, posts: false });
    hall(g, { w: 10, d: 4.4, h: 3.4, z: -4.6, plat: 0.8, rise: 2, wall: M.vermilion });
    for (const s of [-1, 1]) at(g, s * 6, 0, 1.6, -s * Math.PI / 2, q => hall(q, { w: 7, h: 2.4, d: 2.4, plat: 0.3, cols: 4, rise: 1.1, over: 0.6 }));
    hall(g, { w: 5, h: 2.5, d: 1.9, z: 7, plat: 0.3, rise: 1.2, cols: 4, over: 0.8 });
    for (const s of [-1, 1]) flag(g, s * 3.6, 0.3, 5, 5.5, M.silkRed, { w: 0.6, tall: 2.6 });
    at(g, 2, 0.3, 2, 0, q => { for (const s of [-1, 1]) addBox(q, 0.12, 1.5, 0.12, M.timberDark, s * 0.6); rod(q, 0.5, 0.7, M.vermilion, 0, 1.1, 0, 'z', 16); rod(q, 0.44, 0.74, M.paper, 0, 1.1, 0, 'z', 16); });
  }) },
  gov_courthouse: { id: 'magistrate-court', name: 'Court of Review', description: 'Hall where hard cases are heard again before a sentence is carried out.', build: lot(2, 2, g => {
    hall(g, { w: 8.4, d: 3.8, h: 3.2, z: -2, plat: 0.9, wall: M.wallRed, rise: 1.9, double: true });
    for (const s of [-1, 1]) { lion(g, s * 2.6, 0.3, 3.2); flag(g, s * 4.4, 0.3, 3.8, 5, M.black, { w: 0.6, tall: 2.2 }); }
  }) },
  gov_monument: { id: 'tortoise-stele', name: 'Tortoise Stele', description: 'Tall inscribed stone on the back of Bixi, the dragon’s son who bears any weight.', build: lot(1, 1, g => {
    addBox(g, 4, 0.4, 4.6, M.marble, 0, 0.3, 0);
    put(g, new THREE.SphereGeometry(1.15, 14, 9).scale(1, 0.62, 1.35), M.stone, 0, 1.15, 0); addSphere(g, 0.42, M.stone, 0, 1.6, 1.8, 10); bar(g, [0, 1.1, 1.1], [0, 1.6, 1.75], 0.28, M.stone);
    corners((a, b) => addBox(g, 0.5, 0.4, 0.8, M.stone, a * 0.95, 0.7, b * 0.95));
    addBox(g, 1.5, 4.4, 0.5, M.marble, 0, 1.6, 0); addBox(g, 1.1, 3, 0.56, M.stoneDark, 0, 2.2, 0); addBox(g, 1.8, 0.9, 0.66, M.stone, 0, 6, 0); dome(g, 0.88, M.stone, 0, 6.9, 0, 0.5, 14);
  }) },
  tour_museum: { id: 'confucius-temple', name: 'Temple of Confucius', description: 'Hall of Great Perfection, where students bow to the Sage before their examinations.', build: lot(3, 2, g => {
    hall(g, { w: 10.4, d: 4, h: 3.2, z: -2.2, plat: 1, wall: M.wallRed, roof: M.imperial, rise: 1.9, double: true });
    paifang(g, 0, 0.3, 4.7, 7, 4.2);
    for (const s of [-1, 1]) { tree(g, s * 6.6, 0.3, 2.6, 1.3, 'conifer', M.leafDark); addCyl(g, 0.4, 0.3, 0.7, M.imperialDark, s * 2, 0.3, 2.4, 10); }
  }) },
  tour_landmark: { id: 'porcelain-tower', name: 'Porcelain Tower', description: 'Nine storeys of white glazed brick, hung with bells and lit at night by oil lamps.', build: lot(2, 2, g => {
    pagoda(g, 0, 0.3, 0, 9, 2.6, 2.15, { wall: M.porcelain, roof: M.jade, trim: M.imperial });
    corners((a, b) => { tree(g, a * 4.5, 0.3, b * 4.5, 0.75, 'pine', M.leafDark); }); fence(g, -2.9, 0.3, 5.2, 3.6); fence(g, 2.9, 0.3, 5.2, 3.6);
  }) },
  tour_stadium: { id: 'parade-ground', name: 'Drill & Festival Ground', description: 'Wide field for archery, horsemanship and the lantern fair.', build: lot(12, 10, g => {
    addBox(g, 52, 0.12, 40, M.earth, 0, 0.3, 2); addBox(g, 44, 0.08, 30, M.grass, 0, 0.4, 3);
    hall(g, { w: 22, d: 7, h: 4.6, z: -21, plat: 2.4, wall: M.wallRed, roof: M.imperial, rise: 3.4, double: true, cols: 10 });
    for (const s of [-1, 1]) {
      at(g, s * 28, 0, 2, -s * Math.PI / 2, q => { hall(q, { w: 30, d: 4, h: 3.2, plat: 1, rise: 1.8, cols: 12 }); });
      hall(g, { w: 9, d: 5, h: 5, x: s * 21, z: -21, plat: 1, rise: 2.4, cols: 5 });
      for (let i = 0; i < 6; i++) flag(g, s * 23, 0.4, -10 + i * 5.4, 7, [M.silkRed, M.yellow, M.silkBlue][i % 3], { w: 1.2, tall: 3 });
      for (let i = 0; i < 3; i++) at(g, s * (6 + i * 4), 0.4, 14, 0, q => { rod(q, 1, 0.3, M.paper, 0, 1.5, 0, 'z', 20); rod(q, 0.45, 0.36, M.silkRed, 0, 1.5, 0, 'z', 16); for (const k of [-0.7, 0.7]) addBox(q, 0.12, 1.4, 0.12, M.timberDark, k, 0, -0.1); });
      for (let i = 0; i < 4; i++) at(g, s * (4 + i * 3.6), 0.45, -4 + (i % 2) * 3, s > 0 ? Math.PI : 0, q => { still(q, horse(q, 0, 0, { coat: i % 2 ? M.bay : M.hemp, cloth: M.silkRed })); rider(q, -0.05, 1.5, 0, soldier); });
    }
    paifang(g, 0, 0.3, 26, 14, 7.5, M.imperial);
    spread(13, 40, (x, i) => { addCyl(g, 0.08, 0.1, 3.4, M.timberDark, x, 0.3, 21, 6); lantern(g, x, 3.5, 21, 1.5); if (i % 2) stall(g, x, 0.3, 23.6, [M.silkRed, M.silkBlue, M.yellow][i % 3], [M.imperial, M.blossom, M.green], 0); });
  }, M.earth) },
  art_theater: { id: 'opera-stage', name: 'Opera Stage', description: 'Roofed stage with swept eaves, open to the crowd on three sides.', build: lot(3, 2, g => {
    addBox(g, 8.4, 1.5, 5.6, M.brick, 0, 0.3, -1.8); addBox(g, 8.8, 0.2, 6, M.timber, 0, 1.8, -1.8);
    corners((a, b) => addCyl(g, 0.17, 0.19, 3.4, M.vermilion, a * 3.7, 2, -1.8 + b * 2.4, 10)); addBox(g, 7.8, 3.2, 0.2, M.silkRed, 0, 2, -4.1); addBox(g, 2.6, 2.2, 0.26, M.imperial, 0, 2.4, -4);
    addBox(g, 8, 0.4, 5.4, M.jade, 0, 5.2, -1.8); tiled(g, 8, 2.3, 5.4, 0, 5.6, -1.8);
    for (const x of [-3, 3]) lantern(g, x, 4.7, 0.9, 1.3);
    at(g, -1.2, 2, -1.6, -1.2, q => still(q, person(q, 0, 0, { ...official, hat: HATS.plume(M.gold, M.silkRed) }))); at(g, 1.3, 2, -1.6, -1.9, q => still(q, person(q, 0, 0, { ...scholar, robe: M.jade })));
    for (let r = 0; r < 2; r++) spread(6, 11, x => addBox(g, 1.6, 0.42, 0.45, M.timber, x, 0.3, 3 + r * 1.3));
  }) },
  art_gallery: { id: 'scroll-pavilion', name: 'Scroll Pavilion', description: 'Two storeys over a lotus pond, for ink landscapes and calligraphy.', build: lot(2, 2, g => {
    pond(g, 0, 0.3, 2.6, 9, 4.4, M.marble); for (let i = 0; i < 9; i++) { addCyl(g, 0.34, 0.34, 0.04, M.leaf, -3.8 + i * 0.95, 0.6, 2 + (i % 3) * 0.8, 9); if (i % 2) addSphere(g, 0.15, M.blossom, -3.8 + i * 0.95, 0.75, 2 + (i % 3) * 0.8, 6); }
    hall(g, { w: 6.6, d: 3.4, h: 2.7, z: -2.4, plat: 0.6, rise: 1.7, double: true, stair: false }); rock(g, 4.4, 0.3, -1, 0.9); tree(g, -4.4, 0.3, -1.4, 0.9, 'pine', M.leafDark);
    for (const x of [-2.2, 0, 2.2]) addBox(g, 0.8, 1.7, 0.06, M.paper, x, 1.2, 0.05);
  }) },
  art_sculpture_park: { id: 'scholars-garden', name: 'Scholar’s Garden', description: 'Moon gate, strange rocks, a zigzag bridge and a pavilion to write poems in.', build: lot(2, 2, g => {
    addBox(g, 10.8, 0.1, 10.8, M.grass, 0, 0.3, 0); moonWall(g, 0, 0.3, 4.6, 10.6); addBox(g, 7, 0.08, 5, M.water, -0.6, 0.38, -0.4); addBox(g, 7.4, 0.12, 5.4, M.stone, -0.6, 0.3, -0.4);
    [[-0.2, 2.2, 0], [0.8, 1, 1], [-0.2, -0.2, 0], [0.8, -1.4, 1], [-0.2, -2.6, 0]].forEach(([x, z, k], i) => addBox(g, k ? 1.1 : 1.1, 0.16, 1.5, M.marble, x, 0.62, z, i % 2 ? 0.5 : -0.5));
    pavilion(g, -3, 0.35, -3.4, 1.2, 2.1); rock(g, 3.6, 0.3, -1.6, 1.15); rock(g, 4.4, 0.3, 0.6, 0.7); rock(g, -4.4, 0.3, 1.4, 0.8); tree(g, 3.8, 0.3, 2.9, 0.9, 'bamboo'); tree(g, 3, 0.3, -4.2, 1, 'pine', M.leafDark); tree(g, -4.2, 0.3, 3, 0.8, 'round', M.blossom);
  }, M.paving) },
  park: { id: 'plum-garden', name: 'Plum & Bamboo Garden', description: 'Small green with plum blossom, bamboo and a stone table for chess.', build: lot(1, 1, g => {
    tree(g, -1.2, 0.3, -1, 0.95, 'round', M.blossom); tree(g, 1.6, 0.3, -1.4, 0.75, 'bamboo'); addCyl(g, 0.6, 0.5, 0.6, M.stone, 0.9, 0.3, 1.2, 12); for (const a of [0, 2.1, 4.2]) addCyl(g, 0.22, 0.22, 0.4, M.marble, 0.9 + Math.cos(a) * 1.05, 0.3, 1.2 + Math.sin(a) * 1.05, 9); rock(g, -1.5, 0.3, 1.5, 0.5);
  }, M.grass) },
  edu_university: { id: 'imperial-academy', name: 'Imperial Academy', description: 'The empire’s highest school, with a round lecture pool, book halls and rows of dormitories.', build: lot(4, 4, g => {
    yardWall(g, 22, 22, { h: 2, gate: 6, wall: M.wallRed, cap: M.tile, posts: false }); paifang(g, 0, 0.3, 9.4, 8, 5, M.imperial);
    addCyl(g, 5, 5, 0.3, M.marble, 0, 0.3, 1, 32); addCyl(g, 4.7, 4.7, 0.06, M.water, 0, 0.58, 1, 32); addBox(g, 2, 0.5, 11, M.marble, 0, 0.3, 1); addBox(g, 11, 0.5, 2, M.marble, 0, 0.3, 1);
    hall(g, { w: 5, d: 4.4, h: 2.6, z: 0.8, y: 0.4, plat: 0.6, wall: M.vermilion, roof: M.imperial, rise: 2, double: true, over: 0.8 });
    hall(g, { w: 13, d: 4, h: 3.2, z: -8, plat: 0.8, rise: 2 });
    for (const s of [-1, 1]) for (const z of [-3.4, 4.2]) at(g, s * 8.6, 0, z, -s * Math.PI / 2, q => hall(q, { w: 6, d: 2.4, h: 2.4, plat: 0.3, cols: 4, rise: 1.1, over: 0.6 }));
    for (const s of [-1, 1]) tree(g, s * 5.4, 0.3, 7.6, 1.3, 'conifer', M.leafDark);
  }) },
  edu_elementary: { id: 'community-school', name: 'Community School', description: 'Village school where children chant the Three Character Classic.', build: lot(2, 2, g => {
    townhouse(g, 8.6, 3, 4, 0, 0.3, -2.6); yardWall(g, 10.4, 10.4, { h: 1.5, wall: M.plaster, cap: M.tile, gate: 2.4, t: 0.3 }); for (let r = 0; r < 2; r++) spread(4, 6.4, x => { addBox(g, 1, 0.5, 0.5, M.timber, x, 0.3, 1.2 + r * 1.5); addBox(g, 0.4, 0.04, 0.3, M.paper, x, 0.8, 1.2 + r * 1.5); }); tree(g, 4, 0.3, 3.6, 0.8);
  }) },
  edu_library: { id: 'book-hall', name: 'Book Hall', description: 'Fireproof brick store for books, with a sunny loft for airing them.', build: lot(1, 1, g => {
    addBox(g, 4.4, 2.6, 3.4, M.brick, 0, 0.3, -0.5); const b = { w: 4.4, h: 2.6, d: 3.4, y: 0.3, z: -0.5 }; doorway(g, b, 1, 1.8, { leaf: M.vermilion, frame: M.marble }); addBox(g, 4.6, 0.16, 3.6, M.jade, 0, 2.9, -0.5);
    addBox(g, 3.8, 1.9, 2.8, M.vermilion, 0, 3.06, -0.5); windows(g, { w: 3.8, h: 1.9, d: 2.8, y: 3.06, z: -0.5 }, { first: 0.5, win: [0.7, 1], pane: M.paper, frame: M.timberDark, gap: 1.1, clear: 0, bars: 2 }); tiled(g, 3.8, 1.2, 2.8, 0, 4.96, -0.5, { over: 0.65, roof: M.black, cap: M.jade });
  }) },
  health_hospital: { id: 'medical-bureau', name: 'Imperial Medical Bureau', description: 'Physicians, needles and pulse charts, with a bronze figure for learning acupuncture.', build: lot(3, 3, g => {
    hall(g, { w: 12, d: 4.4, h: 3.2, z: -4.8, plat: 0.7, rise: 2 }); for (const s of [-1, 1]) at(g, s * 6, 0, 2, -s * Math.PI / 2, q => hall(q, { w: 7.6, h: 2.5, d: 2.6, plat: 0.3, cols: 4, rise: 1.2, over: 0.6 }));
    for (let i = 0; i < 6; i++) addBox(g, 2, 0.35, 0.7, [M.leaf, M.leafPale, M.leafDark][i % 3], i % 2 ? 1.6 : -1.6, 0.3, 0.6 + Math.floor(i / 2) * 1.3); addCyl(g, 0.7, 0.8, 0.4, M.marble, 0, 0.3, 5.6, 12); at(g, 0, 0.7, 5.6, -Math.PI / 2, q => still(q, person(q, 0, 0, { robe: M.imperialDark, skin: M.imperialDark, shoes: M.imperialDark, skirt: 0.1 })));
  }) },
  health_clinic: { id: 'herbal-pharmacy', name: 'Herbal Pharmacy', description: 'Public pharmacy with a wall of little drawers and roots drying in the yard.', build: lot(2, 2, g => {
    townhouse(g, 9, 3.4, 4.4, 0, 0.3, -2.4, { clear: 2 }); for (const s of [-1, 1]) flag(g, s * 3.6, 0.3, 0.8, 3.8, M.leafDark, { w: 0.6, tall: 2 });
    for (const x of [-3.2, 0, 3.2]) { addCyl(g, 1, 1, 0.12, M.bamboo, x, 0.8, 3, 16); addCyl(g, 0.85, 0.85, 0.08, [M.leafPale, M.clay, M.imperial][(x + 4) % 3 | 0], x, 0.88, 3, 16); addCyl(g, 0.12, 0.3, 0.5, M.timberDark, x, 0.3, 3, 8); } jar(g, 4.6, 0.3, 1.2, 1.2, M.cobalt); jar(g, -4.6, 0.3, 1.2, 1.2, M.porcelain);
  }) },
  health_cemetery: { id: 'ancestral-tombs', name: 'Ancestral Tombs', description: 'Grassy mounds, a spirit road and incense at Qingming.', build: lot(2, 2, g => {
    for (const [x, z, r] of [[0, -2.8, 1.9], [-3.6, -1.4, 1.2], [3.6, -1.4, 1.2]]) { dome(g, r, M.leaf, x, 0.3, z, 0.75); addBox(g, r * 0.8, r * 0.95, 0.24, M.marble, x, 0.3, z + r + 0.1); addBox(g, r, 0.3, 0.6, M.stone, x, 0.3, z + r + 0.7); }
    addBox(g, 1.8, 0.06, 6, M.paving, 0, 0.3, 2.4); for (const s of [-1, 1]) { lion(g, s * 1.7, 0.3, 2.2); lion(g, s * 1.7, 0.3, 4.4); tree(g, s * 4.5, 0.3, 3.6, 1.1, 'conifer', M.leafDark); tree(g, s * 4.6, 0.3, -4.4, 1, 'conifer', M.leafDark); } addCyl(g, 0.4, 0.3, 0.6, M.imperialDark, 0, 0.3, 0.9, 10);
  }, M.grass) },
  police_station: { id: 'watch-house', name: 'Night Watch House', description: 'Lanterns, clappers and patrolmen who call the five watches of the night.', build: lot(2, 2, g => {
    townhouse(g, 6, 3, 3.8, -1.8, 0.3, -2.6); addBox(g, 3, 5, 3, M.brick, 3.2, 0.3, -2.6); pavilion(g, 3.2, 5.3, -2.6, 1.2, 1.8); lantern(g, -3.6, 2.6, -0.2, 1.3); lantern(g, 0, 2.6, -0.2, 1.3);
    addBox(g, 3, 0.9, 0.1, M.timber, -2, 0.3, 2.6); for (let i = 0; i < 6; i++) { addCyl(g, 0.03, 0.03, 2.6, M.timberDark, -3.2 + i * 0.5, 0.3, 2.6, 5); addCone(g, 0.07, 0.35, M.iron, -3.2 + i * 0.5, 2.9, 2.6, 6); } at(g, 3, 0.3, 1.4, -1.6, q => still(q, person(q, 0, 0, soldier)));
  }) },
  police_hq: { id: 'garrison-gate', name: 'Garrison Gate', description: 'Barracks behind a great brick gate with a two-storey tower.', build: lot(3, 3, g => {
    yardWall(g, 16.2, 16.2, { h: 3, gate: 6, t: 0.9, wall: M.brick, cap: M.stoneDark, posts: false });
    frustum(g, 9, 5, 4.4, 0.4, M.brick, 0, 0.3, 5.6); slab2(g, [[-1.2, 0], [1.2, 0], [1.2, 2], [0.7, 2.8], [-0.7, 2.8], [-1.2, 2]], M.black, 0, 0.3, 7.75); spread(8, 7.8, x => { addBox(g, 0.6, 0.6, 0.3, M.brick, x, 5.3, 7.2); });
    hall(g, { w: 6.4, d: 2.2, h: 2.4, y: 5.3, z: 5.4, plat: 0, wall: M.vermilion, rise: 1.6, double: true, over: 0.8 });
    for (const s of [-1, 1]) { at(g, s * 5.6, 0, -2.4, -s * Math.PI / 2, q => hall(q, { w: 8, h: 2.4, d: 2.8, plat: 0.3, cols: 4, rise: 1.2, over: 0.6 })); flag(g, s * 3.8, 5.3, 6.9, 4, M.silkRed, { w: 1.2, tall: 0.9 }); }
    at(g, 0, 0.3, -5.6, 0, q => { for (const x of [-1.4, 1.4]) { rod(q, 0.75, 0.2, M.paper, x, 1.2, 0, 'z', 18); rod(q, 0.3, 0.26, M.silkRed, x, 1.2, 0, 'z', 14); addBox(q, 0.1, 1, 0.1, M.timberDark, x, 0, -0.2); } });
  }, M.earth) },
  fire_station: { id: 'fire-watch', name: 'Fire Watchtower', description: 'Lookout over the roofs, with great vats of water kept full below.', build: lot(2, 2, g => {
    frustum(g, 4.4, 7, 4.4, 0.7, M.brick, -1.6, 0.3, -2); windows(g, { w: 3.5, h: 7, d: 3.5, x: -1.6, y: 0.3, z: -2 }, { rows: 2, first: 1.4, win: [0.5, 0.9], gap: 2, clear: 0, frame: M.stone }); addBox(g, 3.6, 0.2, 3.6, M.timber, -1.6, 7.3, -2); pavilion(g, -1.6, 7.4, -2, 1.3, 1.9); lathe(g, [[0, 0.7], [0.2, 0.68], [0.32, 0.1], [0.4, 0]], M.imperialDark, -1.6, 8.6, -2, 12);
    for (let i = 0; i < 4; i++) { const x = 3.2 - (i % 2) * 1.9, z = -0.4 + Math.floor(i / 2) * 2.2; lathe(g, [[0, 0], [0.55, 0], [0.85, 0.7], [0.75, 1.1], [0.65, 1.1], [0, 0.95]], M.imperialDark, x, 0.3, z, 14); addCyl(g, 0.68, 0.68, 0.04, M.water, x, 1.3, z, 14); }
    townhouse(g, 4.4, 2.4, 2.8, 3, 0.3, -3.8, { clear: 0.8 }); for (let i = 0; i < 3; i++) bar(g, [-4.6 + i * 0.5, 0.3, 2.2], [-4.4 + i * 0.5, 3.6, 0.6], 0.05, M.bamboo);
  }) },
  trans_harbor: { id: 'treasure-shipyard', name: 'Treasure Shipyard', description: 'Dry docks and timber stacks where the great ocean fleet is built.', build: name => {
    const g = named(name), W = 4 * CELL, D = 3 * CELL; addBox(g, W, 0.6, D * 0.42, M.paving, 0, 0, -D * 0.29);
    for (const s of [-1, 1]) addBox(g, 1.2, 0.6, D * 0.58, M.paving, s * (W / 2 - 0.6), 0, D * 0.21); addBox(g, 1.2, 0.6, D * 0.58, M.paving, 1.5, 0, D * 0.21);
    at(g, -5, 1.1, 3.6, Math.PI / 2, q => { hull(q, 8.6, 3.6, 1.7, M.timber, { rise: 1, bow: 0.4, stern: 0.6 }); for (let i = 0; i < 7; i++) for (const s of [-1, 1]) bar(q, [-3.2 + i, 0.6, s * 1.5], [-3.2 + i, 2.3, s * 1.8], 0.07, M.timberDark); });
    at(g, 6.4, 0.3, 3.8, Math.PI / 2, q => { hull(q, 7.4, 2.8, 1.5, M.timberDark, { rise: 1, bow: 0.4, stern: 0.6 }); battened(q, 0.6, 1, 0, 3, 4.6); battened(q, -2, 1.2, 0, 2.2, 3.4); });
    hall(g, { w: 9, d: 3.2, h: 2.8, x: -5.4, y: 0.6, z: -5.2, plat: 0.2, rise: 1.6, over: 0.8 }); townhouse(g, 7, 3.4, 3.4, 5.6, 0.6, -5.2, { rows: 1 });
    for (let i = 0; i < 6; i++) rod(g, 0.24, 4.4, M.timber, 0, 0.85 + Math.floor(i / 3) * 0.42, -3.2 + (i % 3) * 0.5); for (const x of [-9.8, 9.8]) flag(g, x, 0.6, -2, 6, M.silkRed, { w: 1.3 }); return g;
  } },
  waterfront_dock: { id: 'canal-wharf', name: 'Canal Wharf', description: 'Stone steps, rice sacks and sampans.', build: name => {
    const g = named(name); addBox(g, 11.2, 0.7, 5, M.brick, 0, 0, -3.1); steps(g, 0, 0, -0.45, 3.4, 4, M.stone, 0.4, 0.17); townhouse(g, 6, 2.8, 3.2, -1.8, 0.7, -3.6); jetty(g, 3.6, -0.7, 5.4); sacks(g, 2.4, 0.7, -2.4, 5); sacks(g, 3.6, 0.7, -3.8, 5); at(g, -2.6, 0.2, 3, 0.2, q => sampan(q, 0.85)); return g;
  } },
  waterfront_ferry: { id: 'moon-bridge-ferry', name: 'Ferry Stage', description: 'Landing for passenger boats beside a high-backed moon bridge.', build: name => {
    const g = named(name); addBox(g, 16.8, 0.7, 4.4, M.brick, 0, 0, -3.4); pavilion(g, 0, 0.7, -3, 1.6, 2.4); paifang(g, 5.4, 0.7, -1.7, 4, 3.4); jetty(g, -5, -1.2, 5.4, 3); jetty(g, 0, -1.2, 4, 2.4);
    const arch = new THREE.Shape(); arch.moveTo(-3.4, 0); arch.quadraticCurveTo(0, 5.4, 3.4, 0); arch.lineTo(2, 0); arch.absarc(0, 0, 1.7, 0, Math.PI, false); arch.lineTo(-3.4, 0);
    put(g, new THREE.ExtrudeGeometry(arch, { depth: 1.8, bevelEnabled: false, curveSegments: 16 }), M.marble, 4.9, 0, 1.6); for (const x of [-7.6, 7.8]) tree(g, x, 0.7, -4.4, 1, 'round', M.leafPale); return g;
  } },
  water_pump_station: { id: 'dragon-bone-pump', name: 'Dragon-Bone Pump', description: 'Treadle pump whose chain of paddles lifts canal water up a wooden trough.', build: lot(2, 2, g => {
    pond(g, 2.4, 0.3, 1.4, 5.4, 7, M.stone); addBox(g, 4.6, 1.9, 10, M.earth, -3, 0.3, 0); addBox(g, 1.2, 0.08, 9.6, M.water, -3.4, 2.2, 0); for (const s of [-1, 1]) addBox(g, 0.2, 0.4, 9.6, M.stone, -3.4 + s * 0.7, 2.1, 0);
    for (const z of [-0.6, 2.4]) { for (const s of [-1, 1]) bar(g, [2.6, 0.55, z + s * 0.35], [-2.4, 2.7, z + s * 0.35], 0.07, M.timber); bar(g, [2.6, 0.5, z], [-2.4, 2.6, z], 0.18, M.timberDark); for (let i = 0; i < 12; i++) addBox(g, 0.06, 0.4, 0.55, M.timber, 2.5 - i * 0.43, 0.45 + i * 0.185, z); rod(g, 0.09, 2.2, M.timberDark, -2.4, 2.8, z, 'z'); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; bar(g, [-2.4, 2.8, z + 0.8], [-2.4 + Math.cos(a) * 0.4, 2.8 + Math.sin(a) * 0.4, z + 0.8], 0.05, M.timber); } at(g, -2.35, 2.75, z + 0.75, Math.PI, q => still(q, person(q, 0, 0, worker))); rod(g, 0.05, 2.4, M.timber, -2.9, 3.9, z, 'z'); for (const s of [-1, 1]) addCyl(g, 0.05, 0.05, 1.8, M.timber, -2.9, 2.2, z + s * 1.15, 6); }
    pavilion(g, 2.8, 0.3, -3.8, 1.1, 1.9);
  }, M.grass) },
  water_tower: { id: 'well-pavilion', name: 'Well Pavilion', description: 'Deep brick-lined well under a roof, with a windlass and tall jars.', build: lot(1, 1, g => {
    pavilion(g, 0, 0.3, 0, 1.5, 2.6); addCyl(g, 0.7, 0.8, 0.8, M.marble, 0, 0.55, 0, 8); addCyl(g, 0.55, 0.55, 0.04, M.water, 0, 1.33, 0, 12); rod(g, 0.1, 2, M.timber, 0, 2.1, 0); for (const s of [-1, 1]) addBox(g, 0.12, 1.7, 0.12, M.timberDark, s * 0.95, 0.55, 0); jar(g, -1.9, 0.3, 2, 1.1, M.cobalt); jar(g, 2, 0.3, 2, 1.1, M.clay);
  }) },
};

const homes = [
  { id: 'courtyard-house', name: 'Courtyard House', description: 'Four halls round a quiet yard, with the grandparents in the warm north hall.', build: lot(3, 3, g => {
    townhouse(g, 13.4, 3.4, 4.4, 0, 0.3, -5); for (const s of [-1, 1]) townhouse(g, 7.6, 2.7, 3.2, s * 5.6, 0.3, 1.2, { turn: true, clear: 0.9 }); townhouse(g, 13.4, 2.6, 2.8, 0, 0.3, 6.4); tree(g, 0, 0.3, 0.4, 1.2, 'round', M.blossom); jar(g, 2.2, 0.3, -1.4, 1.2, M.cobalt); addCyl(g, 0.5, 0.5, 0.55, M.stone, -2, 0.3, 2.6, 12);
  }) },
  { id: 'canal-house', name: 'Canal House', description: 'White walls, black tiles and stone steps down to the water.', build: lot(3, 3, g => {
    addBox(g, 16.8, 0.05, 3.6, M.water, 0, 0.3, 6.6); addBox(g, 16.8, 0.3, 0.4, M.brick, 0, 0.3, 4.7); townhouse(g, 7.6, 5.8, 6, -4, 0.3, -2.6, { rows: 2 }); townhouse(g, 6.6, 4.6, 5, 4.2, 0.3, -3); addBox(g, 6.2, 0.14, 1.4, M.timber, -4, 3.2, 1); spread(4, 5.8, x => addCyl(g, 0.08, 0.09, 2.9, M.timberDark, -4 + x, 0.3, 1.6, 6)); fence(g, -4, 3.3, 1.6, 5.8); lantern(g, 2.4, 2.8, -0.2, 1.2); lantern(g, 6, 2.8, -0.2, 1.2); tree(g, 6.4, 0.3, 2.8, 1.1, 'round', M.leafPale); at(g, 2, 0.4, 6.6, 0, q => sampan(q, 0.8));
  }) },
  { id: 'rice-farmhouse', name: 'Rice Farmhouse', description: 'Earth walls and a deep thatched roof beside the paddy.', build: lot(3, 3, g => {
    const b = { w: 9, h: 2.7, d: 4.6, x: -2.6, y: 0.3, z: -4.4 }; addBox(g, b.w, b.h, b.d, M.earth, b.x, b.y, b.z); windows(g, b, { win: [0.8, 0.8], pane: M.paper, frame: M.timberDark, bars: 2 }); doorway(g, b, 1.2, 2); hipRoof(g, 11, 2.7, 6.8, M.thatch, b.x, 3, b.z, { sag: 1.1, cap: M.bamboo });
    addBox(g, 3.8, 2.1, 3.8, M.earth, 5.4, 0.3, -4.6); hipRoof(g, 5, 1.8, 5, M.thatch, 5.4, 2.4, -4.6); for (const x of [-4.2, 4.2]) { addBox(g, 7.6, 0.16, 7, M.earth, x, 0.3, 4.4); addBox(g, 7.1, 0.06, 6.5, M.water, x, 0.42, 4.4); for (let r = 0; r < 6; r++) for (let c = 0; c < 8; c++) addCone(g, 0.13, 0.55, M.leafPale, x - 3 + c * 0.86, 0.45, 1.8 + r * 1.05, 5); }
    at(g, 3.2, 0.42, 3.6, 0.4, q => still(q, ox(q, 0, 0, { coat: M.buffalo, horns: 'back' }))); tree(g, 7.2, 0.3, -1.2, 1, 'bamboo');
  }, M.grass) },
  { id: 'scholar-mansion', name: 'Scholar’s Mansion', description: 'Home of a family that passed the examinations, with a gate tower and a garden.', lot: 4, build: lot(4, 4, g => {
    yardWall(g, 21.6, 21.6, { h: 2.4, gate: 5, wall: M.plaster, cap: M.tile, posts: false }); hall(g, { w: 13, d: 4.6, h: 3.4, z: -6.4, plat: 0.7, rise: 2, double: true }); for (const s of [-1, 1]) townhouse(g, 8.4, 3, 3.6, s * 7.8, 0.3, 1.4, { turn: true }); hall(g, { w: 5.4, d: 2, h: 2.8, z: 9.4, plat: 0.3, rise: 1.4, cols: 4, over: 0.8 });
    pond(g, 0, 0.3, 2.4, 6, 3.4); rock(g, 2.4, 0.3, 4.6, 0.9); pavilion(g, -2.6, 0.3, 5.4, 1.1, 2); tree(g, 3.6, 0.3, -1.4, 1.1, 'pine', M.leafDark); tree(g, -3.6, 0.3, -1.4, 1, 'round', M.blossom);
  }) },
];

const shops = [
  { id: 'teahouse-shop', name: 'Teahouse Row', description: 'Tea, silk and noodles under red lanterns.', build: lot(2, 2, g => {
    townhouse(g, 10, 5.6, 6, 0, 0.3, -1.8, { rows: 2, clear: 4 }); for (const x of [-3.2, 0, 3.2]) { addBox(g, 2.4, 2, 0.1, M.timberDark, x, 0.6, 1.22); addBox(g, 2.3, 0.8, 0.8, M.timber, x, 0.3, 1.8); for (let i = 0; i < 4; i++) addBox(g, 0.4, 0.3, 0.5, [M.silkRed, M.cobalt, M.imperial, M.jade, M.porcelain][(i + x + 4 | 0) % 5], x - 0.8 + i * 0.53, 1.1, 1.8); } tiled(g, 9.6, 0.8, 1.2, 0, 3.1, 1.8, { over: 0.3, brackets: false }); for (const x of [-4.6, -1.6, 1.6, 4.6]) lantern(g, x, 2.6, 2.6, 1.1); for (const x of [-4.9, 4.9]) addBox(g, 0.1, 2.4, 0.6, M.silkRed, x, 3.4, 2.2);
    for (const x of [-2.4, 2.4]) { addCyl(g, 0.6, 0.6, 0.1, M.timber, x, 0.95, 4.2, 12); addCyl(g, 0.1, 0.25, 0.65, M.timberDark, x, 0.3, 4.2, 8); addCyl(g, 0.12, 0.1, 0.16, M.porcelain, x, 1.05, 4.2, 8); }
  }) },
  { id: 'silk-market', name: 'Silk Market Street', description: 'Bolts of silk, blue-and-white bowls and a gate at the head of the street.', build: lot(3, 3, g => {
    for (const s of [-1, 1]) at(g, s * 5.4, 0.3, -1.6, -s * Math.PI / 2, q => townhouse(q, 11.6, 5, 4.4, 0, 0, 0, { rows: 2, clear: 6 })); hall(g, { w: 5.4, d: 3, h: 3, z: -6.2, plat: 0.4, rise: 1.7, double: true, cols: 4, over: 0.7 }); paifang(g, 0, 0.3, 6.8, 9, 5.2);
    const goods = [[M.silkRed, M.silkBlue, M.yellow], [M.porcelain, M.cobalt, M.porcelain], [M.imperial, M.leaf, M.clay], [M.jade, M.blossom, M.silkRed]]; for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { stall(g, s * 2, 0.3, -2.6 + i * 2.3, [M.silkRed, M.silkBlue, M.yellow, M.paper][(i + (s > 0 ? 2 : 0)) % 4], goods[(i + (s > 0 ? 1 : 0)) % 4], -s * Math.PI / 2); } spread(5, 9, (x, i) => lantern(g, x, 5.6 - Math.abs(i - 2) * -0.15, 1, 1.1)); bar(g, [-4.6, 6.2, 1], [4.6, 6.2, 1], 0.03, M.black);
  }) },
];
const workshops = [
  { id: 'silk-workshop', name: 'Silk Workshop', description: 'Mulberry trays, reeling basins and draw looms.', build: lot(2, 2, g => {
    townhouse(g, 9, 3.2, 4.6, 0, 0.3, -2.6); for (const x of [-3, 0.4]) { for (const s of [-1, 1]) addBox(g, 0.14, 2.2, 0.14, M.timberDark, x + s * 1.1, 0.3, 2); addBox(g, 2.4, 0.14, 1.8, M.timber, x, 1, 2.4); addBox(g, 1.8, 0.05, 1.7, x < 0 ? M.silkRed : M.silkBlue, x, 1.15, 2.4); rod(g, 0.14, 2.2, M.timber, x, 2.3, 2); } for (let i = 0; i < 4; i++) { addCyl(g, 0.7, 0.7, 0.1, M.bamboo, 3.8, 0.5 + i * 0.5, 2, 14); addCyl(g, 0.6, 0.6, 0.06, i % 2 ? M.leaf : M.porcelain, 3.8, 0.6 + i * 0.5, 2, 14); } tree(g, -4.6, 0.3, 4.4, 0.7);
  }) },
  { id: 'dragon-kiln', name: 'Dragon Kiln', description: 'Long climbing kiln that fires thousands of porcelain bowls at once.', build: lot(3, 3, g => {
    for (let i = 0; i < 8; i++) { addBox(g, 4.4, 0.3 + i * 0.36, 1.7, M.earth, -3.6, 0.3, 5.4 - i * 1.6); at(g, -3.6, 0.6 + i * 0.36, 5.4 - i * 1.6, 0, q => { put(q, new THREE.CylinderGeometry(1.5, 1.5, 1.66, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), M.clay, 0, 0, 0); addBox(q, 0.5, 0.5, 0.5, M.black, 1.35, 0.1, 0); }); } addBox(g, 1.2, 0.9, 0.2, M.glow, -3.6, 0.6, 6.3); addCyl(g, 0.6, 0.9, 3.4, M.clay, -3.6, 3, -7.2, 10);
    townhouse(g, 7, 3, 4.2, 4, 0.3, -5.4); for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) jar(g, 1.6 + c * 1, 0.3, -0.6 + r * 1.3, 0.75, (r + c) % 3 ? M.porcelain : M.cobalt); for (let i = 0; i < 9; i++) rod(g, 0.15, 1.8, M.timber, 1.2 + (i % 3) * 0.02, 0.45 + Math.floor(i / 3) * 0.28, 5.6 + (i % 3) * 0.32); addCone(g, 1, 1.1, M.porcelain, 5.8, 0.3, 6, 12);
  }, M.earth) },
];

// ── Traffic ─────────────────────────────────────────────────────────────────

const buffalo = f => ox(f, 1.2, 0, { coat: M.buffalo, horns: 'back', collar: M.timber });
const mule = f => horse(f, 1.15, 0, { coat: M.bay, long: true, s: 0.95 });
const hood = (r, x, y, len, wide, m = M.indigo) => { vault(r, wide / 2, len, m, x, y + 0.75, 0); for (const s of [-1, 1]) addBox(r, len, 0.75, 0.06, m, x, y, s * (wide / 2 - 0.03)); };
const chair = (roof, wall) => (r, y) => { addBox(r, 1.1, 1.3, 0.86, wall, 0, y - 0.5, 0); for (const s of [-1, 1]) addBox(r, 0.5, 0.5, 0.04, M.paper, 0, y + 0.1, s * 0.44); addBox(r, 0.04, 0.95, 0.6, M.black, 0.55, y - 0.35, 0); hipRoof(r, 1.4, 0.36, 1.16, roof, 0, y + 0.8, 0, { sag: 1.4, lift: 0.2, ridge: 0.1 }); addSphere(r, 0.09, M.gold, 0, y + 1.22, 0, 8); };

const vehicles = [
  { id: 'buffalo-cart', name: 'Buffalo Cart', description: 'Rice and tea behind a patient water buffalo.', speedFactor: 0.42, drawnBy: 'ox', draftBuild: 'heavy', build: drawn({ animal: buffalo, r: 0.6, wheel: { solid: true }, beside: worker, load: (r, x, y) => { sacks(r, x - 0.6, y, -0.2, 5); sacks(r, x - 0.55, y, 0.3, 3); } }) },
  { id: 'mule-carriage', name: 'Mule Carriage', description: 'Hooded travelling cart with a driver on the shaft.', speedFactor: 0.6, drawnBy: 'horse', draftBuild: 'coach', build: drawn({ animal: mule, r: 0.68, wheel: { spokes: 16 }, side: 0, load: (r, x, y) => { hood(r, x - 0.1, y, 1.6, 1.1); sitter(r, x + 0.85, y + 0.1, 0, porter); } }) },
  { id: 'official-chair', name: 'Official’s Sedan Chair', description: 'Green chair of a magistrate on the shoulders of four bearers.', speedFactor: 0.42, drawnBy: 'human', build: carried({ bearers: [porter], body: chair(M.black, M.jade) }) },
  { id: 'wheelbarrow', name: 'Great Wheelbarrow', description: 'One big central wheel takes all the weight, so one man can push a heavy load.', speedFactor: 0.4, drawnBy: 'human', build: name => train(name, f => { const a = named('w'); f.add(a); return []; }, r => { axle(r, 1, 0.5, 0.5, 0.02, { spokes: 12 }); for (const s of [-1, 1]) { bar(r, [1.1, 0.75, s * 0.2], [-1, 0.8, s * 0.34], 0.04, M.timber); addBox(r, 1.2, 0.06, 0.42, M.timber, 0.4, 0.78, s * 0.42); sacks(r, 0.1, 0.8, s * 0.42, 2, s > 0 ? M.sack : M.hemp); } addBox(r, 1.2, 0.35, 0.05, M.timberDark, 0.4, 0.78, 0.18); return person(r, -1.15, 0, worker); }) },
  { id: 'scholar-rider', name: 'Scholar on Horseback', description: 'On the way to the provincial examination.', speedFactor: 0.72, drawnBy: 'horse', draftBuild: 'light', build: ridden(f => { const l = horse(f, 0.9, 0, { coat: M.hemp, cloth: M.silkBlue }); rider(f, 0.82, 1.5, 0, scholar); return l; }) },
  { id: 'imperial-guard', name: 'Mounted Guard', description: 'Garrison horseman with spear and pennant.', speedFactor: 0.75, drawnBy: 'horse', draftBuild: 'light', serviceRole: 'police', build: ridden(f => { const l = horse(f, 0.9, 0, { coat: M.bay, cloth: M.wallRed }); rider(f, 0.82, 1.5, 0, soldier); addCyl(f, 0.022, 0.022, 2.6, M.timber, 1.05, 0.75, 0.42, 6); addCone(f, 0.06, 0.28, M.iron, 1.05, 3.35, 0.42, 6); addBox(f, 0.5, 0.34, 0.03, M.yellow, 0.8, 2.9, 0.42); return l; }) },
  { id: 'water-vat-cart', name: 'Water-Vat Cart', description: 'Carries a full bronze vat and leather buckets to a fire.', speedFactor: 0.55, drawnBy: 'horse', draftBuild: 'heavy', serviceRole: 'fire', build: drawn({ animal: mule, beside: porter, load: (r, x, y) => { lathe(r, [[0, 0], [0.42, 0], [0.56, 0.5], [0.5, 0.8], [0.42, 0.8], [0, 0.7]], M.imperialDark, x, y, 0, 14); addCyl(r, 0.45, 0.45, 0.03, M.water, x, y + 0.72, 0, 14); for (const s of [-1, 1]) addCyl(r, 0.14, 0.11, 0.26, M.vermilion, x + s * 0.8, y, 0.3, 9); flag(r, x - 0.9, y, -0.4, 1.7, M.silkRed, { w: 0.5, tall: 0.35 }); } }) },
  { id: 'physician-litter', name: 'Physician’s Litter', description: 'Covered litter that brings the sick to the pharmacy.', speedFactor: 0.5, drawnBy: 'human', serviceRole: 'ambulance', build: carried({ bearers: [porter], pairs: false, len: 3.8, y: 1.02, body: (r, y) => { addBox(r, 1.9, 0.08, 0.62, M.bamboo, 0, y, 0); put(r, new THREE.SphereGeometry(0.2, 10, 8).scale(3, 0.8, 1.15), M.silkBlue, -0.15, y + 0.15, 0); addSphere(r, 0.125, M.skin, 0.68, y + 0.2, 0, 10); for (const a of [-0.85, 0.85]) for (const s of [-1, 1]) addCyl(r, 0.02, 0.02, 0.8, M.bamboo, a, y, s * 0.32, 5); hipRoof(r, 2.1, 0.25, 0.9, M.paper, 0, y + 0.8, 0, {}); } }) },
  { id: 'night-soil-cart', name: 'Night-Soil Cart', description: 'Collects the city’s waste before dawn and sells it to the farms.', speedFactor: 0.42, drawnBy: 'ox', draftBuild: 'heavy', serviceRole: 'garbage', build: drawn({ animal: buffalo, wheel: { solid: true }, beside: worker, load: (r, x, y) => { for (const a of [-0.55, 0, 0.55]) for (const s of [-0.27, 0.27]) { addCyl(r, 0.24, 0.2, 0.55, M.timber, x + a, y, s, 11); addCyl(r, 0.26, 0.26, 0.05, M.timberDark, x + a, y + 0.55, s, 11); } } }) },
  { id: 'passenger-cart', name: 'Passenger Cart', description: 'Long hooded cart that takes six to the next market town.', speedFactor: 0.5, drawnBy: 'horse', draftBuild: 'heavy', serviceRole: 'bus', build: drawn({ animal: mule, r: 0.68, len: 2.6, wide: 1.3, wheel: { spokes: 16 }, load: (r, x, y) => { hood(r, x - 0.3, y, 1.9, 1.3, M.bamboo); sitter(r, x + 1, y + 0.12, 0.3, worker); sitter(r, x + 0.85, y + 0.12, -0.3, scholar); } }) },
  { id: 'hired-chair', name: 'Hired Sedan Chair', description: 'Bamboo chair with two quick bearers.', speedFactor: 0.52, drawnBy: 'human', serviceRole: 'taxi', build: carried({ bearers: [worker], pairs: false, len: 3.6, body: (r, y) => { addBox(r, 0.7, 0.07, 0.66, M.bamboo, 0, y - 0.35, 0); addBox(r, 0.07, 0.8, 0.66, M.bamboo, -0.34, y - 0.35, 0); sitter(r, -0.05, y - 0.24, 0, { ...scholar, robe: M.official }); for (const s of [-1, 1]) addCyl(r, 0.02, 0.02, 1.2, M.bamboo, -0.32, y, s * 0.32, 5); addBox(r, 1.1, 0.05, 0.86, M.silkBlue, 0, y + 1.2, 0); } }) },
  { id: 'timber-cart', name: 'Timber Cart', description: 'Buffalo hauling pillars and roof tiles to a building site.', speedFactor: 0.4, drawnBy: 'ox', draftBuild: 'heavy', serviceRole: 'construction', build: drawn({ animal: buffalo, len: 2.4, wheel: { solid: true }, side: 0.2, beside: worker, load: (r, x, y) => { for (let i = 0; i < 5; i++) rod(r, 0.13, 3, M.timber, x - 0.25, y + 0.14 + (i > 2 ? 0.24 : 0), -0.3 + (i % 3) * 0.3 + (i > 2 ? 0.15 : 0)); addBox(r, 0.7, 0.3, 0.8, M.tile, x + 0.7, y + 0.5, 0); } }) },
];

// ── Boats ───────────────────────────────────────────────────────────────────

/** A river sampan with a mat hood. */
function sampan(g, s = 1) {
  at(g, 0, 0, 0, 0, q => { hull(q, 5, 1.4, 0.6, M.timber, { rise: 0.45, bow: 0.4, stern: 0.5 }); addBox(q, 3.6, 0.05, 1, M.timberDark, 0, 0.32, 0); vault(q, 0.6, 1.8, M.bamboo, 0.1, 0.4, 0, 1.2); at(q, -1.7, 0.32, 0, 0, p => still(p, person(p, 0, 0, worker))); bar(q, [-1.4, 1.5, 0.25], [-3.1, -0.2, 0.5], 0.035, M.timber); }, s);
}
const boats = [
  { id: 'treasure-ship', name: 'Treasure Ship', description: 'Many-masted giant of the ocean fleet, high at the stern and bright with banners.', roles: ['cargo', 'superyacht'], build: name => {
    const g = named(name); hull(g, 30, 8, 4.4, M.timber, { y: 0.4, rise: 2.4, bow: 0.45, stern: 0.65, flat: 0.6 }); addBox(g, 23, 0.2, 6.4, M.timberDark, 0, 3.2, 0); addBox(g, 7, 2.4, 5.8, M.vermilion, -10, 3.4, 0); addBox(g, 7.4, 0.25, 6.2, M.jade, -10, 5.8, 0); hall(g, { w: 4.6, d: 3.4, h: 1.9, x: -10.4, y: 6, z: -0.3, plat: 0, wall: M.vermilion, rise: 1.2, cols: 4, over: 0.5, win: false }); addBox(g, 4, 1.4, 5, M.vermilion, 10.6, 4, 0);
    for (const s of [-1, 1]) { addBox(g, 20, 0.35, 0.1, M.vermilion, 0, 2.6, s * 3.95); for (let i = 0; i < 9; i++) addBox(g, 0.7, 0.6, 0.1, M.imperial, -8 + i * 2, 1.7, s * 3.75); addSphere(g, 0.42, M.porcelain, 14.2, 4, s * 1.7, 10); addSphere(g, 0.2, M.black, 14.55, 4, s * 1.75, 8); }
    for (const [x, w, h] of [[11, 5, 9], [6, 6.4, 13], [0.4, 7.4, 16], [-5, 6.2, 13], [-12.6, 4, 7]]) { battened(g, x, x < -10 ? 7.4 : 4, 0, w, h); flag(g, x, (x < -10 ? 7.4 : 4) + h * 1.1, 0, 1.6, M.silkRed, { w: 1.8, tall: 0.6 }); } return g;
  } },
  { id: 'river-sampan', name: 'River Sampan', description: 'Mat-roofed boat sculled from the stern, home and workplace in one.', roles: ['fishing', 'sailboat'], build: name => { const g = named(name); sampan(g, 1); return g; } },
  { id: 'canal-barge', name: 'Grand Canal Barge', description: 'Flat boat for grain tax and passengers, with one tall sail.', roles: ['ferry', 'yacht'], build: name => { const g = named(name); hull(g, 12, 3.2, 1.3, M.timber, { rise: 0.6, bow: 0.65, stern: 0.7, flat: 0.8 }); addBox(g, 10, 0.1, 2.6, M.timberDark, 0, 0.75, 0); addBox(g, 4.4, 1.6, 2.2, M.vermilion, -2.6, 0.85, 0); for (const s of [-1, 1]) spread(4, 3.4, x => addBox(g, 0.6, 0.7, 0.05, M.paper, -2.6 + x, 1.3, s * 1.12)); gable(g, 5, 0.6, 2.8, M.bamboo, -2.6, 2.45, 0); battened(g, 2.4, 1, 0, 3.4, 6); sacks(g, 3.4, 0.85, 0.4, 5); sacks(g, 3.4, 0.85, -0.5, 5); for (const [x, z] of [[-5.2, 0], [1, 0.7]]) at(g, x, 0.85, z, 0, q => still(q, person(q, 0, 0, x < 0 ? worker : scholar))); return g; } },
];

const lamp = { id: 'palace-lantern', build: name => { const g = named(name); addBox(g, 0.6, 0.35, 0.6, M.marble); addCyl(g, 0.08, 0.1, 2.1, M.vermilion, 0, 0.35, 0, 8); addBox(g, 0.7, 0.08, 0.1, M.vermilion, 0, 2.35, 0); addBox(g, 0.36, 0.5, 0.36, M.glow, 0, 2.45, 0); corners((a, b) => addBox(g, 0.05, 0.52, 0.05, M.timberDark, a * 0.19, 2.44, b * 0.19)); hipRoof(g, 0.8, 0.3, 0.8, M.tile, 0, 2.96, 0, { sag: 1.4, lift: 0.25, ridge: 0.03 }); addSphere(g, 0.06, M.gold, 0, 3.28, 0, 6); return g; } };

/** The town wall, drawn only for its icon. */
const wall = name => { const g = named(name); for (const s of [-1, 1]) { frustum(g, 5, 3.6, 2.2, 0.2, M.brick, s * 5, 0, 0); spread(5, 4.2, x => addBox(g, 0.55, 0.6, 0.35, M.brick, s * 5 + x, 3.6, 0.75)); } frustum(g, 5.6, 4.4, 3.2, 0.25, M.brick, 0, 0, 0); slab2(g, [[-1, 0], [1, 0], [1, 1.9], [0.6, 2.6], [-0.6, 2.6], [-1, 1.9]], M.black, 0, 0, 1.58); hall(g, { w: 4, d: 1.7, h: 1.8, y: 4.4, plat: 0, wall: M.vermilion, rise: 1.2, cols: 4, over: 0.7 }); return g; };

const W = 'https://en.wikipedia.org/wiki/';
export default {
  id: 'ming-china', prefix: 'ming', walls: 'stone', maxBuildingHeight: 3, pitchedRoofs: true,
  civic, homes, shops, workshops, vehicles, boats, lamp, wall,
  identity: {
    name: 'Ming China (1405)', eraLabel: 'Ming Dynasty', allowedLocations: { siteIds: ['yangtze-delta'], label: 'Yangtze Delta' },
    description: 'Canal towns of white walls and black tiles under the Yongle emperor, with golden palace roofs, a tower of porcelain, dragon kilns and a shipyard for the greatest wooden fleet of its age.',
    startYear: 1405, currencySymbol: '文', baseStyle: 'classic', streetTheme: 'heritage',
    streetNames: { roots: ['Zhuque', 'Chang’an', 'Hongwu', 'Yongle', 'Qinhuai', 'Meihua', 'Longjiang', 'Zijin', 'Jubao', 'Taiping', 'Pingjiang', 'Bailu', 'Yuhua', 'Shiban', 'Gulou', 'Lianhua'], xSuffixes: [' Dajie', ' Lu', ' Xiang'], zSuffixes: [' Jie', ' Hutong', ' Long'], separator: '' },
    townNames: ['Nanjing', 'Suzhou', 'Hangzhou', 'Yangzhou', 'Taicang', 'Songjiang', 'Changzhou', 'Wuxi', 'Shaoxing', 'Jiaxing', 'Zhenjiang', 'Ningbo'],
    palette: { asphalt: '#8d897f', dirt: '#a58c66', walk: '#b9b3a4', kerb: '#87837a', concrete: '#c0baab', lawn: '#7f9a4e', paint: '#d8d0bd', centreLine: '#96907f', downtown: ['#efe9dc', '#9c3a2b', '#d8cfbc'], apartments: ['#efe9dc', '#dcd4c2', '#9c3a2b'], shops: ['#efe9dc', '#a8321f', '#c9b48a'], houses: ['#f2ede1', '#e6dfd0', '#d8cfbc', '#b08d62'], industry: ['#b08d62', '#8d8a83', '#b5653f'], flatRoof: '#4b5257', houseRoofs: ['#4b5257', '#3f464a', '#5a6063'], leaves: ['#5d8a3c', '#8fae56', '#e9a3b4'], pines: ['#3f6b35', '#4a7740', '#365c30'] },
    citizenColors: { tops: ['#2f4468', '#b8a27a', '#35629f', '#8f2430', '#efe9dc', '#4f6b52'], bottoms: ['#2b2a2c', '#2f4468', '#8d7c5c', '#4a4644'] },
  },
  labels: {
    city_wall: ['City Wall', 'Thick wall of stamped brick. Roads through it pass under a gate.', 'city-wall'],
    road_dirt: ['Country Track', 'Beaten earth between the paddies.', 'buffalo-cart'],
    road_street: ['Lantern Street', 'Flagstone street lit by palace lanterns.', 'palace-lantern'],
    road_avenue: ['Imperial Way', 'Broad avenue for officials, processions and market days.', 'official-chair'],
    zone_residential: ['Courtyard Homes', 'Courtyard houses, canal houses, farms and mansions.', 'courtyard-house'],
    zone_commercial: ['Market Streets', 'Teahouses, silk sellers and porcelain shops.', 'silk-market'],
    zone_industrial: ['Kilns & Looms', 'Silk workshops and dragon kilns.', 'dragon-kiln'],
    zone_agriculture: ['Rice Paddies', 'Rice, mulberry and grazing for the buffalo.', 'rice-farmhouse'],
    utility_water_pipe: ['Water Channel', 'Covered brick channel that leads canal water through the town.', 'dragon-bone-pump'],
  },
  toolbar: {
    water: 'Canals & Wells',
    categories: { Walls: ['City Wall', 'city-wall'], Roads: ['Streets & Ways', 'buffalo-cart'], Zones: ['Wards', 'courtyard-house'], Parks: ['Gardens', 'plum-garden'], Waterfront: ['Canal & River', 'river-sampan'], Services: ['Town Services', 'yamen'] },
    services: [
      ['government', 'Palace & Yamen', 'imperial-palace', ['gov_city_hall', 'gov_parliament', 'gov_courthouse', 'gov_monument']],
      ['culture', 'Temples & Arts', 'porcelain-tower', ['tour_museum', 'tour_landmark', 'tour_stadium', 'art_theater', 'art_gallery', 'art_sculpture_park']],
      ['learning', 'Scholars', 'imperial-academy', ['edu_elementary', 'edu_library', 'edu_university']],
      ['healing', 'Medicine', 'medical-bureau', ['health_clinic', 'health_hospital', 'health_cemetery']],
      ['watch', 'Watch & Fire', 'watch-house', ['police_station', 'police_hq', 'fire_station']],
      ['water', 'Pumps & Wells', 'dragon-bone-pump', ['utility_water_pipe', 'water_pump_station', 'water_tower']],
    ],
  },
  life: {
    farmAnimals: { cattle: ['pig', 'brown-cow'], horse: ['horse', 'donkey'] },
    worship: { defaultStyle: 'bowing', gatheringLabel: 'Incense Offering', sites: [
      { buildingType: 'tour_museum', style: 'bowing', gatheringLabel: 'Bow to the Sage', draw: 1.5 }, { buildingType: 'tour_landmark', style: 'bowing', gatheringLabel: 'Incense at the Pagoda', draw: 1.4 }, { buildingType: 'health_cemetery', style: 'kneeling', gatheringLabel: 'Honouring the Ancestors', draw: 0.8 }] },
    exclusiveOutfits: true,
    outfits: [
      { id: 'hemp-jacket', name: 'Hemp Jacket', price: 0, note: 'Everyday crossed-collar jacket and trousers', outfit: { jacket: '#b8a27a', shirt: '#efe9dc', trousers: '#4a4644' }, accessories: ['kasa'], accessoryColor: '#b9a55c', default: true },
      { id: 'shopkeeper-robe', name: 'Shopkeeper’s Robe', price: 160, note: 'Indigo cotton with a plain sash', outfit: { jacket: '#2f4468', shirt: '#efe9dc', trousers: '#2b2a2c' }, accessories: ['haori-sash'], accessoryColor: '#efe9dc', keeper: true },
      { id: 'scholar-robe', name: 'Scholar’s Robe', price: 420, note: 'Long blue robe with black borders', outfit: { jacket: '#35629f', shirt: '#231e1c', trousers: '#231e1c' }, accessories: ['haori-sash'], accessoryColor: '#231e1c' },
      { id: 'court-robe', name: 'Court Robe', price: 1500, note: 'Crimson silk with a golden belt', outfit: { jacket: '#8f2430', shirt: '#efe9dc', trousers: '#231e1c' }, accessories: ['haori-sash'], accessoryColor: '#e3ab35' },
      { id: 'sailor-coat', name: 'Fleet Sailor’s Coat', price: 300, note: 'Short red coat of the treasure fleet', outfit: { jacket: '#9c3a2b', shirt: '#efe9dc', trousers: '#2f4468' }, accessories: ['haori-sash'], accessoryColor: '#2f4468' },
    ],
    shopSign: { style: 'wood-carved', background: '#231e1c', borderColor: '#e3ab35', textColor: '#f1e6c8' },
    shopOverrides: {
      clothes: { name: 'Silk Tailor', icon: '🧵', color: '#a8321f', tagline: 'Hemp, cotton and Suzhou silk', keeper: 'tailor', hours: [7, 19], weight: 0.3, listLabel: 'Robes & Jackets' },
      barber: { name: 'Hairdresser & Comb Shop', icon: '🪮', color: '#35629f', tagline: 'Topknots, combs and oils', keeper: 'hairdresser', hours: [8, 19], weight: 0.22, listLabel: 'Hair' },
      laundry: { name: 'Canal Washers', icon: '💧', color: '#3f8fa8', tagline: 'Beaten clean on the canal steps', keeper: 'washer', hours: [6, 18], weight: 0.18, listLabel: 'Washing' },
      cars: { name: 'Stable & Chair Hire', icon: '🐎', color: '#8a5a34', tagline: 'Horses, carts and sedan chairs', keeper: 'stable master', hours: [7, 19], weight: 0.2, listLabel: 'Horses & Carts' },
      tattoo: { enabled: false }, guns: { enabled: false },
    },
    shopProducts: {
      barber: [{ id: 'hair-topknot', name: 'Neat Topknot', price: 20, note: 'Combed, oiled and pinned', hair: {} }, { id: 'hair-novice', name: 'Novice’s Shave', price: 24, note: 'Close-shaved, as in the monasteries', hair: { crop: 0.85 } }, { id: 'hair-ink', name: 'Ink Black', price: 50, note: 'Darkened with herbs', hair: { shade: '#121011' } }, { id: 'hair-sage', name: 'Sage’s Silver', price: 70, note: 'The white of a respected elder', hair: { shade: '#d3d2cd' } }],
      laundry: [{ id: 'wash-canal', name: 'Canal Wash & Bamboo Dry', price: 10, note: 'Hung on poles across the lane' }],
      cars: [{ id: 'veh-horse', name: 'Riding Horse', price: 0, note: 'Steady on flagstones', vehicleId: 'scholar-rider', paint: '#b8a27a', mark: '🐎', default: true }, { id: 'veh-buffalo', name: 'Buffalo Cart', price: 1600, note: 'Slow and strong', vehicleId: 'buffalo-cart', paint: '#4a4644', mark: '🐃' }, { id: 'veh-mule', name: 'Mule Carriage', price: 3200, note: 'Hooded against sun and rain', vehicleId: 'mule-carriage', paint: '#2f4468', mark: '🛖' }, { id: 'veh-chair', name: 'Official’s Chair', price: 5200, note: 'Four bearers and a clear road', vehicleId: 'official-chair', paint: '#3d8a72', mark: '🪑' }],
    },
  },
  views: { 'parade-ground': [15, 1.35], 'scholars-garden': [205, 1.05], 'buffalo-cart': [40, 1.1], 'official-chair': [48, 1.1], 'river-sampan': [40, 1.1], 'palace-lantern': [30, 1.05], 'treasure-shipyard': [20, 1.15] },
  town: {
    sky: '#b7d3df', haze: '#c9d9dc', dry: '#9fa262', lush: '#7f9f52', rock: '#5f8055', water: '#4d8f9c', road: '#aaa394', hills: 26,
    homes: ['courtyard-house', 'canal-house', 'teahouse-shop', 'silk-workshop', 'courtyard-house'],
    layout: [['imperial-palace', -6, -34, 0, 1.6], ['porcelain-tower', 33, -26, 0, 1.55], ['confucius-temple', -26, 4, 0, 1], ['imperial-academy', 30, 3.6, 0, 0.88], ['yamen', 9, 3.6, 0, 1], ['garrison-gate', 66, -28, -14, 1.1], ['scholar-mansion', -62, 3.4, 0, 0.84], ['silk-market', -8.4, 4.4, 0, 0.9], ['medical-bureau', -64, -30, 16, 1.05], ['opera-stage', 56, 4.6, 0, 0.9], ['scroll-pavilion', -38, -22, 8, 1.1], ['canal-wharf', -12, 31.4, 0, 0.95, -0.4], ['fire-watch', 52, -21, 0, 0.9]],
    rows: [[24.6, [-84, -72, -60, -44, -32, 8, 20, 32, 52, 64, 76]], [4.6, [-80, 72, 84]], [-18, [-84, -54, 72, 86]], [-34, [-46, 48, 86]], [-52, [-62, -48, -34, 20, 36, 52, 68]]],
    traffic: [['buffalo-cart', -12, 17, 0], ['official-chair', 7, 17.4, 0], ['mule-carriage', 38, 18.4, 180], ['scholar-rider', 22, 16.8, 0], ['wheelbarrow', -34, 18.2, 180], ['passenger-cart', -54, 17, 0], ['timber-cart', 60, 17, 0], ['imperial-guard', 2, 9, 90], ['buffalo-cart', 26, -10, 0], ['mule-carriage', -28, -10, 180]],
    fleet: [['treasure-ship', 17, 1.5, 172, 0.72], ['canal-barge', -26, 0, 8, 1], ['river-sampan', -4, 3, 20, 1.3], ['river-sampan', -42, 2, 170, 1.5], ['river-sampan', 48, -2, 10, 1.5]],
    trees: [['cone', '#46704a', 320], ['ball', '#6d9a4a', 260], ['ball', '#93b45c', 50, true]],
  },
  // id, title, date, category, summary, body, source, buildings, known from the start
  facts: [
    ['ming-voyages', 'The Treasure Voyages', '1405 – 1433', 'military', 'In 1405 a huge fleet under the admiral Zheng He sailed from the Yangtze. It was the first of seven voyages.', 'The fleets reached Southeast Asia, India, Arabia and the coast of East Africa, carrying gifts, soldiers and envoys. The voyages ended in the 1430s, and no later emperor resumed them.', `${W}Ming_treasure_voyages`, ['trans_harbor', 'waterfront_dock'], true],
    ['ming-ships', 'How Big Were the Ships?', '15th century', 'engineering', 'Chinese records give the largest treasure ships a length of over 120 metres. Many historians doubt that wooden ships could be so long.', 'Estimates by modern scholars vary widely, and many are around 60 to 75 metres. Even these would have been among the largest wooden ships ever built.', `${W}Chinese_treasure_ship`, ['trans_harbor'], false],
    ['ming-yongle', 'The Yongle Emperor’s Two Capitals', '1402 – 1421', 'politics', 'Zhu Di took the throne in 1402 after a civil war against his nephew. He ruled from Nanjing at first and then built a new capital at Beijing.', 'Work on the Beijing palace, the Forbidden City, began in 1406 and finished in 1420. The court moved in 1421, and Nanjing stayed on as a second capital.', `${W}Yongle_Emperor`, ['gov_parliament', 'gov_city_hall'], true],
    ['ming-wall', 'A Wall of Signed Bricks', '14th century', 'engineering', 'Nanjing’s city wall was built under the first Ming emperor and ran for about 35 kilometres.', 'Bricks were stamped with the names of the places and people that made them, so that bad work could be traced. Long stretches still stand.', `${W}City_Wall_of_Nanjing`, ['city_wall', 'police_hq'], true],
    ['ming-tower', 'The Porcelain Tower', '15th century', 'culture', 'The Yongle emperor ordered a pagoda of white glazed bricks at the Bao’en Temple in Nanjing.', 'It stood almost 80 metres high, with bells on its eaves and lamps in its windows. It was destroyed in the 1850s during the Taiping civil war.', `${W}Porcelain_Tower_of_Nanjing`, ['tour_landmark'], false],
    ['ming-exams', 'Office by Examination', 'Ming era', 'society', 'Officials were chosen by written examinations on the Confucian classics.', 'Candidates spent years memorising texts and sat the papers in small cells. Few passed, but a poor family with a gifted son could hope to rise.', `${W}Imperial_examination`, ['edu_university', 'edu_elementary', 'tour_museum'], false],
    ['ming-encyclopedia', 'An Encyclopedia of Everything', '1403 – 1408', 'culture', 'The Yongle Encyclopedia was completed in 1408 with more than 11,000 handwritten volumes.', 'Over two thousand scholars copied out texts on every subject. Only a few hundred volumes survive today.', `${W}Yongle_Encyclopedia`, ['edu_library'], false],
    ['ming-porcelain', 'Blue and White', '14th century onward', 'economy', 'Jingdezhen’s potters painted white porcelain with cobalt blue and fired it under a clear glaze.', 'The best early cobalt came from Persia. Ming blue-and-white was sold across Asia and copied from Iran to the Netherlands.', `${W}Blue_and_white_pottery`, ['zone_industrial', 'zone_commercial'], true],
    ['ming-silk', 'From Worm to Robe', 'Traditional', 'economy', 'Silk is reeled from the cocoons of moths that eat mulberry leaves.', 'The towns of the lower Yangtze were famous for it. Farm families raised the worms, and city workshops wove the finest cloth on tall draw looms.', `${W}History_of_silk`, ['zone_industrial', 'zone_agriculture'], false],
    ['ming-canal', 'The Grand Canal', '1411 – 1415', 'engineering', 'The Yongle emperor had the northern part of the Grand Canal repaired so that grain could reach Beijing by boat.', 'New reservoirs and locks kept its highest stretch full of water. Thousands of grain barges then went north every year.', `${W}Grand_Canal_(China)`, ['waterfront_ferry', 'waterfront_dock'], true],
    ['ming-brackets', 'Roofs on Brackets', 'Traditional', 'engineering', 'Interlocking wooden brackets, called dougong, carry the wide eaves of important Chinese buildings.', 'The pieces fit together without glue. The timber frame holds up the roof, and the walls between the posts carry very little.', `${W}Dougong`, ['gov_parliament', 'art_theater'], false],
    ['ming-courtyard', 'Homes Round a Yard', 'Traditional', 'daily-life', 'Many Chinese families lived in halls built round a courtyard, closed to the street.', 'The main hall usually faced south and belonged to the eldest generation. In the warm south the yards were often small and shady.', `${W}Siheyuan`, ['zone_residential'], true],
    ['ming-pump', 'Water Uphill', 'Han era onward', 'engineering', 'Chain pumps with square wooden paddles raised water from canals to fields and towns.', 'People turned them by walking on treadles. Farmers nicknamed the pump “dragon backbone” for the look of its links.', `${W}Chain_pump`, ['water_pump_station', 'zone_agriculture'], true],
    ['ming-barrow', 'One Wheel, Heavy Load', 'Han era onward', 'daily-life', 'The Chinese wheelbarrow has its wheel in the middle, so the wheel and not the pusher carries the load.', 'It could take goods or several passengers along paths too narrow for a cart.', `${W}Wheelbarrow`, ['road_dirt', 'road_street'], true],
    ['ming-bixi', 'The Tortoise that Carries Stones', 'Traditional', 'culture', 'Bixi, a dragon in the shape of a tortoise, bears the weight of memorial stones.', 'In 1413 the Yongle emperor set up a giant one for his father’s tomb at Nanjing.', `${W}Bixi`, ['gov_monument'], false],
  ],
  missions: [
    { id: 'ming-m1-canal', title: 'Water for the Lanes', subtitle: 'Pump & First Homes', briefing: 'The town sits between a river and a canal, but the wells are few. Set up a dragon-bone pump, lead the water in and mark out lots for the first families.', completionText: 'Paddles clack, water climbs the trough, and the first courtyard gates are painted red.', factIds: ['ming-pump', 'ming-courtyard'], objectives: [{ id: 'obj-pump', description: 'Build a Dragon-Bone Pump', kind: 'build', buildingType: 'water_pump_station', count: 1 }, { id: 'obj-channel', description: 'Lay 4 water channels', kind: 'build', buildingType: 'utility_water_pipe', count: 4 }, { id: 'obj-homes', description: 'Zone 3 Courtyard Home lots', kind: 'zone_count', zone: 'residential', count: 3 }], reward: { money: 10000000, badge: 'Keeper of the Canal' } },
    { id: 'ming-m2-trade', title: 'Rice, Silk and Porcelain', subtitle: 'Paddies, Kilns & Market', briefing: 'The fleet will need cargo that the whole world wants. Plant rice, light a kiln and open a market street.', completionText: 'The kiln glows all night, and bolts of silk are stacked to the rafters.', factIds: ['ming-porcelain', 'ming-silk'], prerequisiteMissionIds: ['ming-m1-canal'], objectives: [{ id: 'obj-rice', description: 'Zone 2 Rice Paddy lots', kind: 'zone_count', zone: 'agriculture', count: 2 }, { id: 'obj-kiln', description: 'Zone 1 Kiln & Loom lot', kind: 'zone_count', zone: 'industrial', count: 1 }, { id: 'obj-market', description: 'Zone 2 Market Street lots', kind: 'zone_count', zone: 'commercial', count: 2 }], reward: { money: 40000000, badge: 'Master of Markets' } },
    { id: 'ming-m3-fleet', title: 'The Admiral’s Order', subtitle: 'Shipyard & Wharf', briefing: 'Admiral Zheng He has orders to sail for the western oceans. Build a shipyard for his fleet, and a wharf for its stores.', completionText: 'Drums beat, red banners lift, and sail after sail slides down the river to the sea.', factIds: ['ming-voyages', 'ming-ships'], prerequisiteMissionIds: ['ming-m2-trade'], objectives: [{ id: 'obj-yard', description: 'Build a Treasure Shipyard', kind: 'build', buildingType: 'trans_harbor', count: 1 }, { id: 'obj-wharf', description: 'Build a Canal Wharf', kind: 'build', buildingType: 'waterfront_dock', count: 1 }], reward: { money: 80000000, badge: 'Shipwright of the Fleet' } },
    { id: 'ming-m4-books', title: 'Every Book Under Heaven', subtitle: 'School & Book Hall', briefing: 'The emperor wants all knowledge copied into one great work. Give the scholars a book hall, and give the children a school.', completionText: 'Brushes scratch in the book hall while, across the yard, small voices chant their first characters.', factIds: ['ming-encyclopedia', 'ming-exams'], prerequisiteMissionIds: ['ming-m3-fleet'], objectives: [{ id: 'obj-books', description: 'Build a Book Hall', kind: 'build', buildingType: 'edu_library', count: 1 }, { id: 'obj-school', description: 'Build a Community School', kind: 'build', buildingType: 'edu_elementary', count: 1 }], reward: { money: 220000000, badge: 'Friend of Scholars' } },
    { id: 'ming-m5-tower', title: 'Gold Roofs, White Tower', subtitle: 'Palace & Porcelain Tower', briefing: 'Crown the city. Raise a palace on marble terraces, and a tower of white porcelain that sailors will see from the river.', completionText: 'At dusk the lamps are lit storey by storey, and the white tower shines over the golden roofs.', factIds: ['ming-tower', 'ming-yongle', 'ming-brackets'], prerequisiteMissionIds: ['ming-m4-books'], objectives: [{ id: 'obj-palace', description: 'Build the Imperial Palace', kind: 'build', buildingType: 'gov_parliament', count: 1 }, { id: 'obj-tower', description: 'Build the Porcelain Tower', kind: 'build', buildingType: 'tour_landmark', count: 1 }], reward: { money: 10000000, badge: 'Builder Under Heaven' } },
  ],
  storyEvents: [
    { id: 'ming-ev-founding', title: 'A City on the Great River', yearLabel: '1405', narrative: 'Barges crowd the canal and hammers ring from the riverbank. The emperor in Nanjing wants ships, books and temples, and he wants them soon. Your town can supply all three, once it has water and homes.', factIds: ['ming-yongle'], trigger: { kind: 'on_start' }, cue: { animationCue: 'construction_boom' } },
    { id: 'ming-ev-flood', title: 'The River Rises', yearLabel: 'Second Year', narrative: 'The summer rains will not stop, and the river is a hand’s width below the dyke. The headman asks for money to raise it tonight.', factIds: ['ming-canal'], trigger: { kind: 'game_year', gameYear: 2 }, cue: { weather: 'storm' }, choices: [
      { id: 'raise-dyke', label: 'Raise the Dyke', description: 'Pay every household to carry earth through the night.', outcomeText: 'Lanterns move along the dyke like a second river.', moneyDelta: -250000, unlockFactIds: ['ming-canal'], cue: { animationCue: 'construction_boom' } },
      { id: 'open-granary', label: 'Save the Silver', description: 'Trust the dyke, and move the rice to high ground.', outcomeText: 'Families carry their rice up to the temple steps and wait.', moneyDelta: 0, unlockFactIds: ['ming-barrow'] }] },
    { id: 'ming-ev-dyke-held', title: 'The Dyke Holds', yearLabel: 'Second Year', narrative: 'At dawn the water is falling. Children slide down the new earth bank, and someone has already planted a willow on it.', factIds: ['ming-canal'], trigger: { kind: 'choice_made', eventId: 'ming-ev-flood', choiceId: 'raise-dyke' }, cue: { weather: 'clear', animationCue: 'celebration' } },
    { id: 'ming-ev-mud', title: 'Mud in the Lanes', yearLabel: 'Second Year', narrative: 'The water came over in one place and left the low lanes knee-deep in mud. The rice is dry, though, and nobody goes hungry while the town digs itself out.', factIds: ['ming-pump'], trigger: { kind: 'choice_made', eventId: 'ming-ev-flood', choiceId: 'open-granary' }, cue: { weather: 'rain' } },
    { id: 'ming-ev-giraffe', title: 'A Beast from Beyond the Sea', yearLabel: '1414', narrative: 'An envoy from Bengal has brought the emperor a tall spotted animal with a neck like a mast. The court calls it a qilin, the creature that appears when a ruler is wise. It is a giraffe.', factIds: ['ming-voyages'], trigger: { kind: 'game_year', gameYear: 10 }, cue: { animationCue: 'parade' } },
    { id: 'ming-ev-lanterns', title: 'The Night of Lanterns', yearLabel: 'Festival Night', narrative: 'Every lane has hung out its lanterns. From the top of the white tower the city looks like a piece of the sky.', factIds: ['ming-tower'], trigger: { kind: 'mission_completed', missionId: 'ming-m5-tower' }, cue: { weather: 'clear', focusBuildingType: 'tour_landmark', animationCue: 'celebration' } },
  ],
  scenarios: [{ id: 'ming-nanjing-1405', title: 'Nanjing, 1405: The Treasure Fleet', yearLabel: '1405', startYear: 1405, siteId: 'yangtze-delta', cityName: 'Nanjing', description: 'Grow a canal town into a capital: launch the fleet, fill the book halls and raise the Porcelain Tower.', historicalContext: 'In 1405 Nanjing was the capital of Ming China. The Yongle emperor had won the throne three years earlier, and the first treasure fleet under Zheng He sailed that year. The court moved north to Beijing in 1421. The site is the game’s Yangtze Delta, downstream of the real city.', startingMoney: 75000000, difficulty: 'story', missionIds: ['ming-m1-canal', 'ming-m2-trade', 'ming-m3-fleet', 'ming-m4-books', 'ming-m5-tower'], eventIds: ['ming-ev-founding', 'ming-ev-flood', 'ming-ev-dyke-held', 'ming-ev-mud', 'ming-ev-giraffe', 'ming-ev-lanterns'], factIds: ['ming-voyages', 'ming-yongle', 'ming-wall', 'ming-porcelain'] }],
};
