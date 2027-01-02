#!/usr/bin/env node
/**
 * Builds the road vehicles of the Ancient Greece pack: npm run dlc:greek-vehicles   (needs ffmpeg, to read the cow's coat)
 * Name vehicles to build only those: npm run dlc:greek-vehicles -- greek-chariot olive-ox-cart
 *
 * The horses and oxen are the game's own farm horse and cow (client/public/models/livestock) with their walk as shape
 * keys; the cow gets horns and its coat as vertex colours. People, carts and wheels come from scripts/lib/eraModelKit.mjs.
 * Everybody aboard, and whoever pulls a handcart, is part of the model: list the animal-drawn ones in BAKED_RIDER_VEHICLES
 * of client/src/world/CarOccupants.ts. Lengths are in metres, and are written to pack.json.
 */
import { execFileSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  THREE, mat, COMMON, HATS, addBox, addCyl, addSphere, at, axle, bar, bed, exportGLB, jar, named, optimise, person, put, rod,
  sitter, still, torso, train,
} from './lib/eraModelKit.mjs';

const PACK = path.resolve('dlc/ancient-greece'), LIVESTOCK = path.resolve('client/public/models/livestock');

const C = {
  ...COMMON,
  linen: mat(0xf1ead8), ochre: mat(0xd09a3c), aegean: mat(0x2b679f), crimson: mat(0x9c3128), madder: mat(0xb5573a),
  olive: mat(0x6f7f3f), wool: mat(0xb9a98a), skin: mat(0xc98f63), skinDark: mat(0xa87148), hair: mat(0x2c1d14),
  straw: mat(0xd3b46c), bronze: mat(0xb98a42, { roughness: 0.4, metalness: 0.55 }), leather: mat(0x5b3822),
  marble: mat(0xf0ece2, { roughness: 0.7 }), marbleShade: mat(0xd9d3c5, { roughness: 0.75 }), basket: mat(0xa97d46), dung: mat(0x4b3a28),
};

// ── Animals ─────────────────────────────────────────────────────────────────

const WALK = Array.from({ length: 8 }, (_, i) => `walk${i}`);
/** Body length in metres of the unit-long livestock models. */
const HORSE = 2.03, OX = 2.3;

async function livestock(name) {
  const bytes = await readFile(path.join(LIVESTOCK, `${name}.glb`)), jsonLength = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')), bin = bytes.subarray(28 + jsonLength);
  let coat = null;
  if (json.images) {
    const view = json.bufferViews[json.images[0].bufferView], start = view.byteOffset ?? 0;
    coat = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-vf', 'scale=256:256', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { input: bin.subarray(start, start + view.byteLength) });
    // three.js cannot read pictures in Node.
    delete json.images; delete json.textures; delete json.samplers;
    for (const m of json.materials) delete m.pbrMetallicRoughness.baseColorTexture;
  }
  const text = Buffer.from(JSON.stringify(json)), padded = Buffer.concat([text, Buffer.alloc(-text.length & 3, 0x20)]);
  const head = Buffer.from(bytes.subarray(0, 20));
  head.writeUInt32LE(padded.length, 12);
  const glb = Buffer.concat([head, padded, bytes.subarray(20 + jsonLength)]);
  glb.writeUInt32LE(glb.length, 8);
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
  let mesh;
  scene.traverse(node => { if (node.isMesh) mesh = node; });
  return { mesh, coat };
}

/** One geometry of the animal at `scale`: welded across its texture seams, vertex-coloured, with the walk as shape keys. */
function animalGeometry({ mesh, coat }, scale) {
  const { position, uv, color } = mesh.geometry.attributes, index = mesh.geometry.index;
  const frames = WALK.map(name => mesh.geometry.morphAttributes.position[mesh.morphTargetDictionary[name]]);
  const slot = new Map(), from = [], sums = [], remap = new Uint32Array(position.count), tint = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const key = [position, ...frames].map(a => [0, 1, 2].map(k => Math.round(a.getComponent(i, k) * 2e4)).join()).join();
    if (!slot.has(key)) { slot.set(key, from.length); from.push(i); sums.push([0, 0, 0, 0]); }
    remap[i] = slot.get(key);
    if (coat) {
      const wrap = v => Math.min(255, Math.floor((v - Math.floor(v)) * 256)), p = (wrap(uv.getY(i)) * 256 + wrap(uv.getX(i))) * 3;
      tint.setRGB(coat[p] / 255, coat[p + 1] / 255, coat[p + 2] / 255, THREE.SRGBColorSpace);
    } else tint.setRGB(color.getX(i), color.getY(i), color.getZ(i));
    const sum = sums[remap[i]];
    sum[0] += tint.r; sum[1] += tint.g; sum[2] += tint.b; sum[3]++;
  }
  const take = a => {
    const out = new Float32Array(from.length * 3);
    from.forEach((i, j) => { for (let k = 0; k < 3; k++) out[j * 3 + k] = a.getComponent(i, k) * scale; });
    return new THREE.BufferAttribute(out, 3);
  };
  const geometry = new THREE.BufferGeometry(), colors = new Uint8Array(from.length * 4);
  sums.forEach(([r, g, b, n], j) => colors.set([r, g, b, n].map(v => Math.round(Math.min(1, v / n) * 255)), j * 4));
  geometry.setIndex(Array.from(index.array, i => remap[i]));
  geometry.setAttribute('position', take(position));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  geometry.computeVertexNormals();
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = frames.map(take);
  return geometry;
}

const horseGeometry = animalGeometry(await livestock('horse'), HORSE);
const oxGeometry = animalGeometry(await livestock('brown-cow'), OX);
/** The farm horse is painted pale, for its coat to be tinted. */
const coatOf = (name, color) => Object.assign(new THREE.MeshStandardMaterial({ name, color, roughness: 0.9, metalness: 0, vertexColors: true, side: THREE.DoubleSide }));
const COATS = { bay: coatOf('horse-bay', 0xa8683c), dun: coatOf('horse-dun', 0xc9a06a), grey: coatOf('horse-grey', 0xd8d4cb), dark: coatOf('horse-dark', 0x6b4630), ox: coatOf('ox', 0xffffff), oxPale: coatOf('ox-pale', 0xffe9c8) };

/** Height of an animal's back, or its greatest width, in a slice at x. */
function slice(geometry, x, near = 0.07) {
  const p = geometry.attributes.position;
  let top = 0, half = 0;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < near) { if (Math.abs(p.getZ(i)) < 0.06) top = Math.max(top, p.getY(i)); half = Math.max(half, Math.abs(p.getZ(i))); }
  return { top, half };
}

function animal(g, geometry, material, x, z) {
  const mesh = put(g, geometry, material, x, 0, z);
  mesh.updateMorphTargets();
  mesh.morphTargetInfluences.fill(0);
  mesh.morphTargetDictionary = Object.fromEntries(WALK.map((name, i) => [name, i]));
}

/** A strap round the animal at x. */
function strap(g, geometry, x, x0, z, material, { lean = 0, r = 0.022 } = {}) {
  const { top, half } = slice(geometry, x), low = top - half * 2.5, h = (top - low) / 2;
  put(g, new THREE.TorusGeometry(1, r / h, 5, 20).rotateY(Math.PI / 2).scale(h, h + 0.015, half + 0.015).rotateZ(lean), material, x0 + x, low + h, z);
}

const NECK = { horse: 0.4, ox: 0.5 };
/** Where the head carries its bit or halter. */
const MOUTH = { horse: [0.9, 1.36], ox: [1.06, 0.93] };

/** A pair either side of the draught pole, under one yoke. Reins or halter ropes run back to `hands`. */
function pair(g, kind, coats, { x = 1.4, apart = 0.42, pole: [px, py], hands = null }) {
  const geometry = kind === 'horse' ? horseGeometry : oxGeometry, neck = NECK[kind], { top } = slice(geometry, neck), yoke = top + 0.05;
  coats.forEach((coat, i) => {
    const z = i ? apart : -apart;
    animal(g, geometry, coat, x, z);
    strap(g, geometry, neck, x, z, C.leather, { r: 0.03 });
    if (kind === 'horse') strap(g, geometry, 0.1, x, z, C.leather);
    else for (const s of [-1, 1]) {
      const horn = [[0, 0, 0.05], [0.0, 0.05, 0.17], [0.05, 0.17, 0.24], [0.09, 0.3, 0.2]].map(([a, b, c]) => new THREE.Vector3(a, b, c * s));
      put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(horn), 8, 0.026, 6), C.horn, x + HORN[0], HORN[1], z);
    }
    if (hands) bar(g, [hands[0], hands[1], (i ? 1 : -1) * hands[2]], [x + MOUTH[kind][0], MOUTH[kind][1], z + (i ? -0.09 : 0.09)], 0.012, C.leather, 4);
  });
  rod(g, 0.045, apart * 2 + 0.5, C.timberDark, x + neck, yoke, 0, 'z');
  bar(g, [px, py, 0], [x + neck + 0.08, yoke - 0.05, 0], 0.045, C.timber);
}
const HORN = [0.86, 1.2];

// ── People ──────────────────────────────────────────────────────────────────

const petasos = m => (g, x, y, z) => { addCyl(g, 0.27, 0.27, 0.025, m, x, y + 0.07, z, 16); put(g, new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), m, x, y + 0.08, z); };
const pilos = m => (g, x, y, z) => put(g, new THREE.ConeGeometry(0.145, 0.24, 10), m, x - 0.01, y + 0.17, z);
/** Bronze helmet with a crest from front to back. */
const corinthian = crest => (g, x, y, z) => {
  put(g, new THREE.SphereGeometry(0.155, 10, 8).scale(1.05, 1.15, 0.95), C.bronze, x - 0.01, y + 0.02, z);
  put(g, new THREE.TorusGeometry(0.19, 0.045, 5, 12, Math.PI * 0.95).scale(1, 1, 0.7).rotateZ(0.25), crest, x - 0.03, y + 0.05, z);
};
const look = (robe, hat, more = {}) => ({ robe, skin: C.skin, sash: C.leather, shoes: C.leather, skirt: 0.46, hat, ...more });
const LOOKS = {
  drover: look(C.wool, petasos(C.straw)),
  carter: look(C.ochre, pilos(C.leather), { skin: C.skinDark }),
  porter: look(C.madder, pilos(C.wool), { skin: C.skinDark }),
  scavenger: look(C.wool, HATS.hair(C.hair), { skin: C.skinDark }),
  charioteer: look(C.linen, HATS.hair(C.hair), { sash: C.aegean, skirt: 0.72 }),
  hireDriver: look(C.olive, petasos(C.straw)),
  hoplite: look(C.crimson, corinthian(C.crimson), { sash: C.bronze, legs: C.bronze, skirt: 0.36 }),
  healer: look(C.linen, HATS.hair(C.white), { sash: C.linen, skirt: 0.75 }),
  citizen: look(C.linen, HATS.hair(C.hair), { sash: C.aegean }),
  lady: look(C.aegean, HATS.bun(C.hair), { sash: C.ochre }),
  merchant: look(C.madder, petasos(C.wool)),
  fireman: look(C.crimson, pilos(C.bronze)),
};
/** Someone standing in a cart, on a floor at y. */
const stand = (g, x, y, z, who, turn = 0) => at(g, x, y, z, turn, h => still(h, person(h, 0, 0, who)));
/** The height and spread of the hands of someone whose belt is at y. */
const handsAt = (x, belt) => [x + 0.24, belt + 0.07, 0.3];

// ── Carts ───────────────────────────────────────────────────────────────────

const WHEEL = { rim: C.timberDark, spoke: C.timber };

/** An ox wagon with its driver on a bench over the front board; `load(rear, back, y)` fills it from its tail at x = back. */
const oxWagon = ({ len = 2.1, wide = 1.3, r = 0.55, axles = [0.5], solid = true, side = 0.35, driver, coats = [COATS.ox, COATS.oxPale], load }) => name => {
  const floor = r + 0.2, seat = floor + 0.42, x = -0.42, belt = seat + 0.08;
  return train(name,
    f => pair(f, 'ox', coats, { x: 1.5, apart: 0.44, pole: [-0.3, floor - 0.12], hands: handsAt(x, belt) }),
    rear => {
      const back = -len - 0.12;
      axles.forEach((share, i) => axle(rear, i + 1, back + len * share, r, wide + 0.26, { ...WHEEL, solid }));
      bed(rear, back + len / 2, floor, len, wide, { side });
      addBox(rear, 0.34, 0.07, wide, C.timberDark, x - 0.04, seat - 0.07, 0);
      for (const s of [-1, 1]) addBox(rear, 0.3, seat - 0.07 - floor, 0.06, C.timber, x - 0.04, floor, s * (wide / 2 - 0.05));
      sitter(rear, x, seat, 0, driver);
      bar(rear, [x + 0.2, belt, -0.32], [x + 1.15, belt + 0.95, -0.42], 0.014, C.timber, 5); // the goad
      load(rear, back, floor);
    });
};

/** A light two-wheeled chariot behind two horses. `crew(rear, y)` stands on the floor at y. */
const chariot = ({ coats, panel, trim, driverZ = 0, driver, crew }) => name => {
  const r = 0.5, floor = 0.62, x = -0.76, belt = floor + 0.98;
  return train(name,
    f => pair(f, 'horse', coats, { x: 1.42, apart: 0.4, pole: [-0.35, floor - 0.06], hands: [x + 0.24, belt + 0.07, 0.26] }),
    rear => {
      axle(rear, 1, -0.95, r, 1.5, { rim: C.bronze, spoke: C.timberDark, spokes: 8 });
      addBox(rear, 1.0, 0.07, 1.16, C.timber, -0.88, floor - 0.07, 0);
      // The car: a breastwork curving round the front and dropping towards the open back.
      const N = 14, spot = i => { const a = (i / N - 0.5) * Math.PI; return [-0.85 + Math.cos(a) * 0.5, Math.sin(a) * 0.58, a]; };
      for (let i = 0; i < N; i++) {
        const [xa, za] = spot(i), [xb, zb] = spot(i + 1), run = Math.hypot(xb - xa, zb - za);
        put(rear, new THREE.BoxGeometry(0.035, 0.62, run + 0.02).rotateY(Math.atan2(xb - xa, zb - za)), panel, (xa + xb) / 2, floor + 0.31, (za + zb) / 2);
        for (const h of [0.03, 0.63]) bar(rear, [xa, floor + h, za], [xb, floor + h, zb], 0.028, trim, 6);
      }
      for (const s of [-1, 1]) {
        put(rear, new THREE.BoxGeometry(0.48, 0.42, 0.035), panel, -1.1, floor + 0.21, s * 0.58);
        bar(rear, [-0.85, floor + 0.63, s * 0.58], [-1.36, floor + 0.42, s * 0.58], 0.028, trim, 6);
        bar(rear, [-1.36, floor, s * 0.58], [-1.36, floor + 0.42, s * 0.58], 0.028, trim, 6);
      }
      stand(rear, x, floor, driverZ, driver);
      crew?.(rear, floor);
    });
};

/** A cart drawn by a man between its shafts. */
const handcart = ({ puller, load, behind = null }) => name => train(name,
  f => {
    const x = 0.85, grip = 1.05;
    for (const s of [-1, 1]) bar(f, [-0.2, 0.68, s * 0.42], [x + 0.3, grip, s * 0.31], 0.032, C.timber);
    rod(f, 0.028, 0.66, C.timberDark, x + 0.27, grip, 0, 'z');
    return person(f, x, 0, puller);
  },
  rear => {
    axle(rear, 1, -1.0, 0.48, 1.24, { ...WHEEL, spokes: 10 });
    bed(rear, -1.0, 0.7, 1.7, 1.0, { side: 0.3 });
    load(rear, 0.7);
    return behind ? behind(rear) : [];
  });

// ── Loads ───────────────────────────────────────────────────────────────────

const basket = (g, x, y, z, fill, s = 1) => { addCyl(g, 0.27 * s, 0.2 * s, 0.38 * s, C.basket, x, y, z, 12); put(g, new THREE.SphereGeometry(0.25 * s, 10, 6).scale(1, 0.5, 1), fill, x, y + 0.38 * s, z); };
const amphora = (g, x, y, z, s = 1, m = C.clay) => {
  jar(g, x, y, z, s, m);
  for (const k of [-1, 1]) put(g, new THREE.TorusGeometry(0.11 * s, 0.022 * s, 5, 8, Math.PI).rotateZ(-k * Math.PI / 2), m, x + k * 0.18 * s, y + 0.74 * s, z);
};
const shield = (g, x, y, z) => {
  put(g, new THREE.CylinderGeometry(0.43, 0.45, 0.05, 20).rotateX(Math.PI / 2), C.bronze, x, y, z);
  put(g, new THREE.CylinderGeometry(0.35, 0.35, 0.07, 20).rotateX(Math.PI / 2), C.crimson, x, y, z);
  addSphere(g, 0.09, C.bronze, x, y, z + Math.sign(z) * 0.03, 8);
};

const VEHICLES = {
  'amphora-handcart': handcart({
    puller: LOOKS.porter,
    load: (g, y) => [[-1.55, 0.24], [-1.55, -0.24], [-1.0, 0.24], [-1.0, -0.24], [-0.48, 0]].forEach(([x, z], i) => amphora(g, x, y, z, i % 2 ? 0.95 : 1.05, i % 2 ? C.madder : C.clay)),
  }),
  'kopros-refuse-cart': handcart({
    puller: LOOKS.scavenger,
    load: (g, y) => [[-1.5, 0.25], [-1.5, -0.25], [-0.95, 0.22], [-0.95, -0.25], [-0.45, 0]].forEach(([x, z], i) => basket(g, x, y, z, i % 2 ? C.straw : C.dung)),
    behind: g => { bar(g, [-2.1, 1.0, 0.36], [-2.32, 1.95, 0.3], 0.02, C.timber, 5); addBox(g, 0.05, 0.28, 0.22, C.timberDark, -2.34, 1.9, 0.3); return person(g, -2.3, 0, LOOKS.carter, 0.3); },
  }),
  'olive-ox-cart': oxWagon({
    driver: LOOKS.drover,
    load: (g, x, y) => { for (const [dx, z] of [[0.3, 0.32], [0.3, -0.32], [0.85, 0.32]]) basket(g, x + dx, y, z, C.olive, 1.1); amphora(g, x + 0.85, y, -0.32, 1.05); amphora(g, x + 1.3, y, 0.1, 0.95, C.madder); },
  }),
  'marble-ox-wagon': oxWagon({
    driver: LOOKS.carter, len: 2.7, axles: [0.2, 0.74], side: 0.16,
    load: (g, x, y) => { addBox(g, 0.95, 0.55, 0.9, C.marble, x + 0.55, y, 0); addBox(g, 0.75, 0.42, 0.75, C.marbleShade, x + 1.5, y, 0.05); for (const z of [-0.14, 0.08, 0.3]) rod(g, 0.07, 1.9, C.timber, x + 1.0, y + 0.62, z); },
  }),
  'water-amphora-wagon': oxWagon({
    driver: LOOKS.fireman, len: 2.8, axles: [0.2, 0.74], coats: [COATS.oxPale, COATS.ox],
    load: (g, x, y) => {
      for (const dx of [0.4, 1.1]) for (const z of [-0.32, 0.32]) { amphora(g, x + dx, y, z, 1.3, z > 0 ? C.clay : C.madder); put(g, new THREE.CylinderGeometry(0.19, 0.19, 0.02, 12), C.water, x + dx, y + 1.17, z); }
      for (const z of [-0.3, 0.05, 0.38]) addCyl(g, 0.15, 0.11, 0.26, C.leather, x + 1.72, y, z, 10);
      for (const s of [-1, 1]) addBox(g, 2.5, 0.2, 0.03, C.crimson, x + 1.4, y + 0.08, s * 0.69);
    },
  }),
  'asclepius-healer-wagon': oxWagon({
    driver: LOOKS.citizen, len: 3.0, axles: [0.2, 0.74], coats: [COATS.oxPale, COATS.oxPale],
    load: (g, x, y) => {
      // A patient lying under a blanket, and the healer at the bedside.
      addBox(g, 1.85, 0.14, 0.58, C.linen, x + 1.08, y + 0.18, -0.28); addBox(g, 1.15, 0.17, 0.48, C.aegean, x + 1.38, y + 0.32, -0.28);
      rod(g, 0.17, 0.42, C.linen, x + 0.66, y + 0.42, -0.28); addSphere(g, 0.125, C.skin, x + 0.3, y + 0.45, -0.28, 10); addSphere(g, 0.13, C.hair, x + 0.25, y + 0.47, -0.28, 8);
      addBox(g, 0.4, 0.36, 0.34, C.timberDark, x + 1.25, y, 0.44);
      at(g, x + 1.25, y + 0.36, 0.42, Math.PI / 2, h => { torso(h, 0, 0.08, 0, LOOKS.healer); put(h, new THREE.CylinderGeometry(0.2, 0.26, 0.42, 10), C.linen, 0.1, -0.13, 0); });
      // The linen awning.
      for (const dx of [0.12, 2.1]) for (const s of [-1, 1]) addCyl(g, 0.03, 0.03, 1.5, C.timberDark, x + dx, y, s * 0.6, 6);
      for (const s of [-1, 1]) { const cloth = put(g, new THREE.BoxGeometry(2.3, 0.035, 0.78), C.linen, x + 1.11, y + 1.63, s * 0.34); cloth.rotation.x = s * 0.38; addBox(g, 2.3, 0.12, 0.03, C.aegean, x + 1.11, y + 1.4, s * 0.7); }
      // The staff of Asclepius with its one snake.
      addCyl(g, 0.03, 0.03, 1.15, C.timberDark, x + 0.12, y + 1.45, 0.6, 6);
      const coil = Array.from({ length: 25 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.75) * 0.07, i * 0.034, Math.sin(i * 0.75) * 0.07));
      put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 40, 0.022, 5), C.green, x + 0.12, y + 1.68, 0.6);
    },
  }),
  'agora-handcart-omnibus': oxWagon({
    driver: LOOKS.drover, len: 3.1, axles: [0.2, 0.74],
    load: (g, x, y) => [[0.4, 'lady', 'merchant'], [1.35, 'citizen', 'healer']].forEach(([dx, a, b]) => {
      addBox(g, 0.36, 0.08, 1.2, C.timberDark, x + dx - 0.02, y + 0.34, 0); addBox(g, 0.06, 0.34, 1.1, C.timber, x + dx - 0.02, y, 0);
      sitter(g, x + dx, y + 0.42, -0.31, LOOKS[a]); sitter(g, x + dx, y + 0.42, 0.31, LOOKS[b]);
    }),
  }),
  'greek-chariot': chariot({ coats: [COATS.bay, COATS.grey], panel: C.aegean, trim: C.gold, driver: LOOKS.charioteer }),
  'hire-chariot': chariot({ coats: [COATS.dun, COATS.bay], panel: C.ochre, trim: C.timberDark, driver: LOOKS.hireDriver, driverZ: -0.26, crew: (g, y) => stand(g, -0.98, y, 0.26, LOOKS.citizen) }),
  'hoplite-patrol-chariot': chariot({
    coats: [COATS.dark, COATS.bay], panel: C.crimson, trim: C.bronze, driver: LOOKS.carter, driverZ: -0.26,
    crew: (g, y) => { stand(g, -0.98, y, 0.24, LOOKS.hoplite); shield(g, -0.92, y + 1.05, 0.68); bar(g, [-0.75, y, -0.02], [-0.9, y + 2.35, -0.02], 0.02, C.timber, 5); addCyl(g, 0, 0.045, 0.2, C.bronze, -0.91, y + 2.33, -0.02, 6); },
  }),
};

const only = process.argv.slice(2), packFile = path.join(PACK, 'pack.json'), pack = JSON.parse(await readFile(packFile, 'utf8'));
for (const id of only) if (!VEHICLES[id]) throw new Error(`No vehicle "${id}"`);
for (const [id, build] of Object.entries(VEHICLES)) {
  if (only.length && !only.includes(id)) continue;
  const model = optimise(build(id)), box = new THREE.Box3(), file = path.join(PACK, 'models', `${id}.glb`);
  let triangles = 0, meshes = 0;
  model.updateMatrixWorld(true);
  model.traverse(node => {
    if (!node.isMesh) return;
    meshes++; triangles += (node.geometry.index ?? node.geometry.attributes.position).count / 3;
    box.union(new THREE.Box3().setFromBufferAttribute(node.geometry.attributes.position).applyMatrix4(node.matrixWorld));
  });
  const size = box.getSize(new THREE.Vector3());
  await exportGLB(model, file);
  const entry = pack.cultures[0].vehicles.find(v => v.id === id);
  entry.lengthMeters = Number(size.x.toFixed(2));
  console.log(`${id}: ${size.toArray().map(n => n.toFixed(2)).join(' × ')} m, ${meshes} meshes, ${Math.round(triangles)} triangles, ${Math.round((await stat(file)).size / 1024)} KB`);
}
await writeFile(packFile, `${JSON.stringify(pack, null, 2)}\n`);
