#!/usr/bin/env node
// Builds the horse-drawn and camel-drawn vehicles of the Age of Pyramids pack: npm run dlc:egypt-carts (needs Bob, github.com/bndrwe/bob).
// Bob models each cart and its harness from the .pipe beside the GLB. This adds the game's own farm horse, with its
// painted coat and its walk as shape keys (or the camel, with its colour map), and merges the parts by surface within each moving section, to keep the
// draw calls few. The sections are the groups of the .pipe: `joint-horse` turns at the hitch and `axle-<n>` rolls (see
// client/src/world/DLCVehicleJoints.ts); the rest is the cart.
// Name a cart to build only that one: npm run dlc:egypt-carts -- nile-water-cart
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { straightenCamel } from '../client/src/world/explore/CamelShape.ts';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { void blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};

const MODELS = path.resolve('dlc/age-of-pyramids/models');
const HORSE = path.resolve('client/public/models/livestock/horse.glb');
const CAMEL = path.resolve('client/public/models/livestock/camel.glb');
/** The frames of its walk, evenly spaced over one stride. */
const WALK = Array.from({ length: 8 }, (_, i) => `walk${i}`);
/** Parts strapped to the horse move with its body. The reins do so towards the head only; the shafts stay straight. */
const STRAPPED = ['cloth_pad', 'girth', 'collar', 'collar_trim', 'noseband', 'browband', 'yoke_saddles', 'rug', 'rug_stripes', 'rug_band'];
const fitOf = (part, x) => STRAPPED.includes(part) ? 1 : part === 'reins' ? THREE.MathUtils.smoothstep(x, 0.3, 1.2) : 0;
/** HS and HX in the .pipe files. */
const HORSE_SCALE = 2.033;
/** CS in camel-wagon.pipe. */
const CAMEL_SCALE = 2.26;
/** How far each of a pair stands from the middle: PY in the .pipe files. */
const CHARIOT_PAIR = [-0.42, 0.42], WAGON_PAIR = [-0.43, 0.43];
/** The second horse of a pair is this many frames ahead, so that the two do not march in step. */
const PAIR_PHASE = 3;
const CARTS = [
  { file: 'egyptian-chariot', name: 'egypt-solar-chariot', horseX: 1.1585, horses: CHARIOT_PAIR },
  { file: 'medjay-chariot', name: 'egypt-medjay-chariot', horseX: 1.1585, horses: CHARIOT_PAIR, pipe: 'egyptian-chariot', set: 'MEDJAY=1' },
  { file: 'stone-sledge', name: 'egypt-stone-sledge', horseX: 1.4085, horses: WAGON_PAIR },
  { file: 'papyrus-cart', name: 'egypt-papyrus-cart', horseX: 1.2785 },
  { file: 'nile-water-cart', name: 'egypt-nile-water-cart', horseX: 1.2785 },
  { file: 'imhotep-litter', name: 'egypt-healer-cart', horseX: 1.3085 },
  { file: 'camel-wagon', name: 'egypt-camel-wagon', horseX: 1.42, camel: true },
];
/** Bob's material names, by surface. The colours go into the vertices. */
const SURFACES = {
  matte: { roughness: 0.88, metalness: 0 },
  glaze: { roughness: 0.38, metalness: 0.05 },
  gilt: { roughness: 0.32, metalness: 0.65 },
};

/** Splits a GLB into its JSON and its binary chunk. */
function readGlb(bytes) {
  const length = bytes.readUInt32LE(12);
  return { json: JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')), bin: bytes.subarray(28 + length, 28 + length + bytes.readUInt32LE(20 + length)) };
}

function writeGlb({ json, bin }) {
  const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc(-buffer.length & 3, fill)]);
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20), data = pad(bin, 0), head = Buffer.alloc(20), chunk = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + data.length, 8);
  head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
  chunk.writeUInt32LE(data.length, 0); chunk.write('BIN\0', 4);
  return Buffer.concat([head, text, chunk, data]);
}

/** The camel looking ahead, and its colour map, which three.js cannot carry through Node: it is put back by `paintCamel`. */
async function loadCamel() {
  const { json, bin } = readGlb(await readFile(CAMEL));
  const image = json.images[0], view = json.bufferViews[image.bufferView];
  const map = Buffer.from(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
  delete json.materials[0].pbrMetallicRoughness.baseColorTexture;
  delete json.images; delete json.textures;
  const bytes = writeGlb({ json, bin });
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  let mesh;
  scene.traverse(node => { if (node.isMesh) mesh = node; });
  mesh.geometry = straightenCamel(mesh.geometry);
  return { mesh, map, mimeType: image.mimeType };
}

async function paintCamel(file, { map, mimeType }) {
  const { json, bin } = readGlb(await readFile(file));
  const start = Buffer.concat([bin, Buffer.alloc(-bin.length & 3)]);
  json.bufferViews.push({ buffer: 0, byteOffset: start.length, byteLength: map.length });
  json.buffers[0].byteLength = start.length + map.length;
  json.images = [{ name: 'coat', mimeType, bufferView: json.bufferViews.length - 1 }];
  json.samplers = [{ magFilter: 9729, minFilter: 9987 }];
  json.textures = [{ source: 0, sampler: 0 }];
  json.materials.find(({ name }) => name === 'camel').pbrMetallicRoughness.baseColorTexture = { index: 0 };
  const bytes = writeGlb({ json, bin: Buffer.concat([start, map]) });
  await writeFile(file, bytes);
  return bytes.length;
}

async function load(file) {
  const bytes = await readFile(file);
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.updateMatrixWorld(true);
  return scene;
}

async function save(object, file) {
  const buffer = await new GLTFExporter().parseAsync(object, { binary: true });
  await writeFile(file, new Uint8Array(buffer));
  return buffer.byteLength;
}

const triangles = geometry => (geometry.index?.count ?? geometry.attributes.position.count) / 3;

/** The farm horse (or `camel`) in the cart's space, standing, with its walk as shape keys; a pair is one mesh. */
async function harnessedHorses({ horseX, horses = [0] }, camel) {
  let source = camel?.mesh;
  if (!source) (await load(HORSE)).traverse(node => { if (node.isMesh) source = node; });
  const { position, normal, color, uv } = source.geometry.attributes, scale = camel ? CAMEL_SCALE : HORSE_SCALE;
  const scaled = (attribute, offset = [0, 0, 0]) => {
    const points = new Float32Array(attribute.count * 3);
    for (let i = 0; i < attribute.count; i++) {
      for (let k = 0; k < 3; k++) points[i * 3 + k] = attribute.getComponent(i, k) * scale + offset[k];
    }
    return new THREE.BufferAttribute(points, 3);
  };
  const walk = WALK.map(name => scaled(source.geometry.morphAttributes.position[source.morphTargetDictionary[name]]));
  const geometry = mergeGeometries(horses.map((z, i) => {
    const horse = new THREE.BufferGeometry();
    horse.setIndex(source.geometry.index);
    horse.setAttribute('position', scaled(position, [horseX, 0, z]));
    horse.setAttribute('normal', normal);
    if (camel) horse.setAttribute('uv', uv);
    else horse.setAttribute('color', color);
    addWalk(horse, WALK.map((_, frame) => walk[(frame + i * PAIR_PHASE) % WALK.length].clone()));
    return horse;
  }));
  addWalk(geometry, geometry.morphAttributes.position);
  const material = new THREE.MeshStandardMaterial({ name: camel ? 'camel' : 'horse', roughness: 0.9, metalness: 0, vertexColors: !camel, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = material.name;
  return mesh;
}

function addWalk(geometry, frames) {
  frames.forEach((frame, i) => { frame.name = WALK[i]; });
  geometry.morphAttributes.position = frames;
  geometry.morphTargetsRelative = true;
}

/** Moves the harness with the skin under it: each vertex follows the nearest ones of the horse, as far as its `fit`. */
function followHorse(geometry, horse) {
  const { position, fit } = geometry.attributes, skin = horse.attributes.position, walk = horse.morphAttributes.position;
  const frames = walk.map(() => new THREE.BufferAttribute(new Float32Array(position.count * 3), 3));
  for (let i = 0; i < position.count; i++) {
    if (!fit.getX(i)) continue;
    const near = [];
    for (let j = 0; j < skin.count; j++) {
      const d = Math.hypot(position.getX(i) - skin.getX(j), position.getY(i) - skin.getY(j), position.getZ(i) - skin.getZ(j));
      if (near.length < 4 || d < near[3].d) { near.push({ j, d }); near.sort((a, b) => a.d - b.d); near.length = Math.min(4, near.length); }
    }
    const total = near.reduce((sum, { d }) => sum + 1 / (d + 0.005), 0);
    walk.forEach((offsets, f) => {
      for (let k = 0; k < 3; k++) {
        frames[f].setComponent(i, k, fit.getX(i) * near.reduce((sum, { j, d }) => sum + offsets.getComponent(j, k) / (d + 0.005), 0) / total);
      }
    });
  }
  addWalk(geometry, frames);
}

function painted(mesh) {
  const source = mesh.geometry.index ? mesh.geometry : mergeVertices(mesh.geometry);
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  geometry.setAttribute('position', source.attributes.position);
  geometry.setAttribute('normal', source.attributes.normal);
  const { r, g, b } = mesh.material.color;
  const colors = new Uint8Array(source.attributes.position.count * 4);
  for (let i = 0; i < colors.length; i += 4) colors.set([r * 255 + 0.5, g * 255 + 0.5, b * 255 + 0.5, 255], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
  geometry.applyMatrix4(mesh.matrixWorld);
  const { position } = geometry.attributes;
  const fit = Float32Array.from({ length: position.count }, (_, i) => fitOf(mesh.name, position.getX(i)));
  return geometry.setAttribute('fit', new THREE.BufferAttribute(fit, 1));
}

/** Unit vectors spread evenly over the sphere. */
const DIRECTIONS = Array.from({ length: 96 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 96, a = i * Math.PI * (3 - Math.sqrt(5)), s = Math.sqrt(1 - y * y);
  return [s * Math.cos(a), y, s * Math.sin(a)];
});

/** Drops the faces nothing can see: those of solids sunk into one another, such as the harness inside the horse. */
function dropHidden(geometries, horse) {
  const solid = mergeGeometries([...geometries, ...(horse ? [horse] : [])].map(geometry => {
    const bare = new THREE.BufferGeometry().setIndex(geometry.index);
    return bare.setAttribute('position', geometry.attributes.position);
  })).toNonIndexed().attributes.position.array;
  const count = solid.length / 9;
  let last = 0; // the face that blocked the ray before often blocks the next
  const blocks = (f, o, d) => {
    const i = f * 9, ax = solid[i], ay = solid[i + 1], az = solid[i + 2];
    const ux = solid[i + 3] - ax, uy = solid[i + 4] - ay, uz = solid[i + 5] - az;
    const vx = solid[i + 6] - ax, vy = solid[i + 7] - ay, vz = solid[i + 8] - az;
    const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx;
    const det = ux * px + uy * py + uz * pz;
    if (Math.abs(det) < 1e-12) return false;
    const tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) return false;
    const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    return v >= 0 && u + v <= 1 && (vx * qx + vy * qy + vz * qz) / det > 0;
  };
  const escapes = (o, d) => {
    if (blocks(last, o, d)) return false;
    for (let f = 0; f < count; f++) if (blocks(f, o, d)) { last = f; return false; }
    return true;
  };
  // The middle of a face and points towards its corners and sides.
  const spots = [[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [4, 4, 1], [1, 4, 4], [4, 1, 4]].map(w => w.map(n => n / (w[0] + w[1] + w[2])));
  let first = 0;
  return geometries.map(geometry => {
    const index = geometry.index.array, kept = [];
    for (let i = 0; i < index.length; i += 3, first++) {
      const p = solid.subarray(first * 9, first * 9 + 9);
      const u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const size = Math.hypot(...n);
      if (size < 1e-10) continue;
      const seen = spots.some(w => {
        const o = [0, 1, 2].map(k => w[0] * p[k] + w[1] * p[k + 3] + w[2] * p[k + 6] + n[k] / size * 1e-4);
        return DIRECTIONS.some(d => d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > 0.05 * size && escapes(o, d));
      });
      if (seen) kept.push(index[i], index[i + 1], index[i + 2]);
    }
    if (!kept.length) return null;
    // Leave out the vertices that no face uses any more.
    return mergeVertices(geometry.clone().setIndex(kept).toNonIndexed(), 1e-6);
  });
}

const materials = {};
const work = await mkdtemp(path.join(os.tmpdir(), 'egypt-carts-'));
try {
  for (const cart of CARTS.filter(({ file }) => !process.argv[2] || file === process.argv[2])) {
    const cartFile = path.join(work, `${cart.file}.glb`);
    const camel = cart.camel && await loadCamel(), set = cart.set ? ['--set', cart.set] : [];
    if (camel) {
      const straight = path.join(work, 'camel-straight.glb'), bare = new THREE.BufferGeometry().setIndex(camel.mesh.geometry.index);
      for (const name of ['position', 'normal']) bare.setAttribute(name, camel.mesh.geometry.attributes[name]);
      await save(new THREE.Mesh(bare), straight);
      set.push('--set', `CAMEL="${straight}"`);
    }
    execFileSync('bob', ['eval', '-q', '--scene', ...set, '--out', cartFile, path.join(MODELS, `${cart.pipe ?? cart.file}.pipe`)], { cwd: MODELS, stdio: 'inherit' });
    const horse = await harnessedHorses(cart, camel);
    const sections = new Map([['cart', { origin: new THREE.Vector3(), names: [], pieces: [] }]]);
    (await load(cartFile)).traverse(node => {
      if (!node.isMesh) return;
      if (!SURFACES[node.material.name]) throw new Error(`${cart.file}: ${node.name} has the unknown material "${node.material.name}"`);
      const joint = /^(joint-horse|axle-\d+)$/.test(node.parent.name) ? node.parent : undefined;
      const key = joint?.name ?? 'cart';
      if (!sections.has(key)) sections.set(key, { origin: joint.getWorldPosition(new THREE.Vector3()), names: [], pieces: [] });
      sections.get(key).names.push(node.material.name);
      sections.get(key).pieces.push(painted(node));
    });
    const group = new THREE.Group();
    group.name = cart.name;
    for (const [key, { origin, names, pieces }] of sections) {
      const parent = key === 'cart' ? group : new THREE.Group();
      if (parent !== group) {
        parent.name = key;
        parent.position.copy(origin);
        group.add(parent);
      }
      // Each section moves against the others, so only its own faces can hide one of its faces.
      const visible = dropHidden(pieces, key === 'joint-horse' ? horse.geometry : undefined);
      for (const [surface, look] of Object.entries(SURFACES)) {
        const geometries = visible.filter((geometry, i) => geometry && names[i] === surface);
        if (!geometries.length) continue;
        materials[surface] ??= new THREE.MeshStandardMaterial({ name: `cart-${surface}`, vertexColors: true, ...look });
        const geometry = mergeGeometries(geometries);
        if (key === 'joint-horse') followHorse(geometry, horse.geometry);
        geometry.deleteAttribute('fit');
        const mesh = new THREE.Mesh(geometry.translate(-origin.x, -origin.y, -origin.z), materials[surface]);
        mesh.name = `${key}-${surface}`;
        parent.add(mesh);
      }
      if (key === 'joint-horse') {
        horse.geometry.translate(-origin.x, -origin.y, -origin.z);
        parent.add(horse);
      }
    }
    const file = path.join(MODELS, `${cart.file}.glb`), saved = await save(group, file);
    const bytes = camel ? await paintCamel(file, camel) : saved;
    const { min, max } = new THREE.Box3().setFromObject(group, true);
    let total = 0, meshes = 0;
    group.traverse(node => { if (node.isMesh) { total += triangles(node.geometry); meshes++; } });
    console.log(`${cart.file}: ${meshes} meshes, ${total} triangles (${horse.name} ${triangles(horse.geometry)}), ${bytes} bytes, ${[min, max].map(v => v.toArray().map(n => n.toFixed(3)).join(' ')).join(' to ')}`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
