#!/usr/bin/env node
// Splits, simplifies and compresses the Tripo weapon GLBs into game-ready weapons.
// Usage: GLTF_TRANSFORM=/path/to/gltf-transform node scripts/import-tripo-weapons.mjs <folder with the source GLBs> [set]
// Sets: longsword, spear, scifi, collection, ballista (default: all, one after another).
// Needs cwebp and the gltf-transform CLI (Draco).

import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = process.env.GLTF_TRANSFORM ?? execFileSync('which', ['gltf-transform'], { encoding: 'utf8' }).trim();
// The CLI brings meshoptimizer 1.x, whose simplifier minds the UVs; the game's own 0.18 does not.
const { MeshoptSimplifier } = createRequire(realpathSync(cli))('meshoptimizer');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = id => join(root, 'client/public/models', id, `${id}.glb`);
const packFile = (dlc, id) => join(root, 'dlc', dlc, 'models', `${id}.glb`);

/**
 * Hand weapons use the game's gun frame: metres, grip at the origin, barrel or
 * blade along +X, sights or cutting edge up along +Y. `grip` is a point in
 * the turned model, as fractions of its length (from the butt or pommel) and height
 * (from the bottom), and it lands on `at` (x, y), by default the origin. `orient` is always a pure
 * rotation, so no weapon comes out mirrored. `hold` travels in the GLB as node extras
 * for a gun whose support hand or muzzle is not where its shape's own model has it.
 */
const SETS = {
  longsword: {
    file: 'elegant longsword 3d model.glb', texture: 512,
    parts: [{ id: 'knightly-longsword', name: 'Knightly longsword', tris: 7000, length: 1.08, orient: (x, y, z) => [-y, x, z], grip: [0.14, 0.5], out: [publicDir('knightly-longsword'), packFile('medieval-europe', 'knightly-longsword')] }],
  },
  spear: {
    file: 'spear weapon 3d model.glb', texture: 512,
    parts: [{ id: 'infantry-spear', name: 'Infantry spear', tris: 1418, length: 1.9, orient: (x, y, z) => [y, x, -z], grip: [0.42, 0.5], out: [publicDir('infantry-spear'), packFile('medieval-europe', 'infantry-spear')] }],
  },
  scifi: {
    file: 'sci-fi weapon 3d model.glb', texture: 1024,
    parts: [{ id: 'pulse-carbine', name: 'Pulse carbine', tris: 16000, length: 1.0, orient: (x, y, z) => [z, y, -x], grip: [0.26, 0.795], at: [0, 0.04], hold: { forend: [0.214, -0.1, 0], muzzle: [0.717, 0.04] }, out: [packFile('cyberpunk-2099', 'pulse-carbine')] }],
  },
  collection: {
    file: 'weapon collection 3d model.glb', texture: 1024,
    // Four weapons one above the other, muzzles towards -X; `pick` tells whose a source point is.
    // The pistol sits under the shotgun's barrel, beside its stock, so height alone does not part those two.
    parts: [
      { id: 'katana', name: 'Katana', pick: (x, y) => y > 0.628, tris: 7000, length: 1.0, orient: (x, y, z) => [-x, -y, z], grip: [0.17, 0.55], out: [packFile('edo-japan', 'katana')] },
      { id: 'm4-carbine', name: 'M4 carbine', pick: (x, y) => y > 0.3385 && y <= 0.628, tris: 15000, length: 1.0934, orient: (x, y, z) => [-x, y, -z], grip: [0.327, 0.71], at: [0, 0.04], out: [publicDir('m4-carbine')] },
      { id: 'walnut-pump-shotgun', name: 'Walnut pump shotgun', pick: (x, y) => y <= 0.3385 && (y > 0.205 || x > 0.19), tris: 10000, length: 0.9435, orient: (x, y, z) => [-x, y, -z], grip: [0.3, 0.93], at: [0, 0.045], out: [publicDir('walnut-pump-shotgun')] },
      { id: 'glock-19', name: 'Glock 19', pick: (x, y) => y <= 0.205 && x <= 0.19, tris: 6000, length: 0.187, orient: (x, y, z) => [-x, y, -z], grip: [0.2, 0.87], at: [0, 0.03], out: [publicDir('glock-19')] },
    ],
  },
  ballista: {
    file: 'ballista weapon 3d model_Clone1.glb', texture: 1024,
    // A field engine, not a hand weapon: wheels on y = 0, centred, bolts pointing +Z (a unit's heading).
    parts: [{ id: 'field-ballista', name: 'Field ballista', tris: 11229, length: 1, orient: (x, y, z) => [-x, y, -z], ground: true, out: [publicDir('field-ballista')] }],
  },
};


function readGlb(file) {
  // Read in two steps: the larger sources are over 160 MB.
  const fd = openSync(file, 'r');
  const head = Buffer.alloc(20);
  readSync(fd, head, 0, 20, 0);
  const jsonLength = head.readUInt32LE(12);
  const text = Buffer.alloc(jsonLength);
  readSync(fd, text, 0, jsonLength, 20);
  const size = statSync(file).size - 28 - jsonLength;
  const binary = Buffer.alloc(size);
  readSync(fd, binary, 0, size, 28 + jsonLength);
  closeSync(fd);
  return { gltf: JSON.parse(text.toString('utf8')), binary };
}

const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
function readAccessor({ gltf, binary }, index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const Type = TYPES[accessor.componentType];
  const width = WIDTH[accessor.type];
  if (!Type || !width || accessor.sparse || accessor.normalized) throw new Error(`Unsupported accessor ${index}`);
  const size = width * Type.BYTES_PER_ELEMENT;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const bytes = new Uint8Array(accessor.count * size);
  const stride = view.byteStride ?? size;
  if (stride === size) bytes.set(binary.subarray(start, start + bytes.length));
  else for (let i = 0; i < accessor.count; i++) bytes.set(binary.subarray(start + i * stride, start + i * stride + size), i * size);
  return new Type(bytes.buffer);
}

/** Merges vertices whose `arrays` are bit-for-bit equal: returns, for each vertex, the first one like it. */
function weld(count, arrays) {
  const bits = arrays.map(([a, width]) => [new Uint32Array(a.buffer, a.byteOffset, a.length), width]);
  let size = 1;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const first = new Uint32Array(count);
  for (let v = 0; v < count; v++) {
    let h = 0;
    for (const [b, w] of bits) for (let k = 0; k < w; k++) h = Math.imul(h ^ b[v * w + k], 0x9e3779b1) ^ (h >>> 15);
    let slot = (h ^ (h >>> 13)) & (size - 1);
    for (;;) {
      const other = table[slot];
      if (other < 0) { table[slot] = v; first[v] = v; break; }
      if (bits.every(([b, w]) => { for (let k = 0; k < w; k++) if (b[v * w + k] !== b[other * w + k]) return false; return true; })) { first[v] = other; break; }
      slot = (slot + 1) & (size - 1);
    }
  }
  return first;
}

function compact(indices, arrays) {
  const map = new Map();
  const out = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    let to = map.get(indices[i]);
    if (to === undefined) map.set(indices[i], to = map.size);
    out[i] = to;
  }
  const kept = arrays.map(([a, w]) => {
    const r = new Float32Array(map.size * w);
    for (const [from, to] of map) for (let k = 0; k < w; k++) r[to * w + k] = a[from * w + k];
    return r;
  });
  return { indices: out, arrays: kept, count: map.size };
}

function writeGlb(file, part, mesh, images) {
  const chunks = [], views = [];
  let offset = 0;
  const view = (bytes, target) => {
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    chunks.push(padded);
    offset += padded.length;
    return views.length - 1;
  };
  const raw = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const accessors = [
    { bufferView: view(raw(mesh.position), 34962), componentType: 5126, count: mesh.count, type: 'VEC3', min: mesh.min, max: mesh.max },
    { bufferView: view(raw(mesh.normal), 34962), componentType: 5126, count: mesh.count, type: 'VEC3' },
    { bufferView: view(raw(mesh.uv), 34962), componentType: 5126, count: mesh.count, type: 'VEC2' },
    { bufferView: view(raw(mesh.indices), 34963), componentType: 5125, count: mesh.indices.length, type: 'SCALAR' },
  ];
  const imageDefs = [], textures = [];
  const texture = kind => {
    if (!images[kind]) return undefined;
    imageDefs.push({ name: `${part.id}-${kind}`, mimeType: 'image/webp', bufferView: view(images[kind]) });
    textures.push({ sampler: 0, extensions: { EXT_texture_webp: { source: imageDefs.length - 1 } } });
    return { index: textures.length - 1 };
  };
  const color = texture('color'), orm = texture('orm'), normal = texture('normal');
  const gltf = {
    asset: { version: '2.0', generator: 'CityZen import-tripo-weapons.mjs' },
    extensionsUsed: ['EXT_texture_webp'], extensionsRequired: ['EXT_texture_webp'],
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: part.id, mesh: 0, ...(part.hold ? { extras: part.hold } : {}) }],
    meshes: [{ name: part.id, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{
      name: `${part.name} finish`,
      pbrMetallicRoughness: { baseColorTexture: color, ...(orm ? { metallicRoughnessTexture: orm, metallicFactor: 1, roughnessFactor: 1 } : { metallicFactor: 0.1, roughnessFactor: 0.7 }) },
      ...(normal ? { normalTexture: normal } : {}),
    }],
    textures, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], images: imageDefs,
    accessors, bufferViews: views, buffers: [{ byteLength: offset }],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const head = Buffer.alloc(20), binHead = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + offset, 8);
  head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  binHead.writeUInt32LE(offset, 0); binHead.writeUInt32LE(0x004e4942, 4);
  writeFileSync(file, Buffer.concat([head, json, binHead, ...chunks]));
}

const round = v => v.map(n => Number(n.toFixed(4)));

async function convert(folder, setName) {
  const set = SETS[setName];
  const source = join(folder, set.file);
  const glb = readGlb(source);
  const { gltf, binary } = glb;
  const work = mkdtempSync(join(tmpdir(), 'cityzen-weapon-'));
  try {
    const primitive = gltf.meshes[0].primitives[0];
    const material = gltf.materials[primitive.material ?? 0];
    const slots = { color: material.pbrMetallicRoughness?.baseColorTexture, orm: material.pbrMetallicRoughness?.metallicRoughnessTexture, normal: material.normalTexture };
    const images = {};
    for (const [kind, slot] of Object.entries(slots)) {
      if (!slot) continue;
      const image = gltf.images[gltf.textures[slot.index].source];
      const v = gltf.bufferViews[image.bufferView];
      const raw = join(work, kind), webp = join(work, `${kind}.webp`);
      writeFileSync(raw, binary.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
      execFileSync('cwebp', ['-quiet', '-q', kind === 'normal' ? '86' : '82', '-m', '6', '-resize', String(set.texture), String(set.texture), raw, '-o', webp]);
      images[kind] = readFileSync(webp);
    }

    const position = readAccessor(glb, primitive.attributes.POSITION);
    const uv = readAccessor(glb, primitive.attributes.TEXCOORD_0);
    const normal = readAccessor(glb, primitive.attributes.NORMAL);
    const first = weld(position.length / 3, [[position, 3], [uv, 2]]);
    const all = Uint32Array.from(readAccessor(glb, primitive.indices), i => first[i]);

    await MeshoptSimplifier.ready;
    for (const part of set.parts) {
      const own = compact(part.pick ? all.filter((_, i) => { const v = all[i - i % 3] * 3; return part.pick(position[v], position[v + 1]); }) : all, [[position, 3], [normal, 3], [uv, 2]]);
      const sourceTris = own.indices.length / 3;
      // UVs weigh in, so the texture does not slide as triangles go.
      let indices = own.indices;
      if (sourceTris > part.tris) {
        // Halfway first without the UVs' say on millions of triangles, then down to size with it.
        const flags = ['Prune'];
        if (indices.length > 1_200_000) [indices] = MeshoptSimplifier.simplify(indices, own.arrays[0], 3, 600_000, 0.002, flags);
        [indices] = MeshoptSimplifier.simplifyWithAttributes(indices, own.arrays[0], 3, own.arrays[2], 2, [0.6, 0.6], null, part.tris * 3, 0.03, flags);
      }
      const low = compact(indices, [[own.arrays[0], 3], [own.arrays[1], 3], [own.arrays[2], 2]]);
      const [p, n, t] = low.arrays;

      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) {
        p.set(part.orient(p[i], p[i + 1], p[i + 2]), i);
        const m = part.orient(n[i], n[i + 1], n[i + 2]);
        const l = Math.hypot(...m) || 1;
        n.set(m.map(v => v / l), i);
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[i + k]); max[k] = Math.max(max[k], p[i + k]); }
      }
      const scale = part.length / Math.max(...max.map((v, k) => v - min[k]));
      const middle = [0, 1, 2].map(k => (min[k] + max[k]) / 2);
      const pivot = part.ground
        ? [middle[0], min[1], middle[2]]
        : [min[0] + (max[0] - min[0]) * part.grip[0], min[1] + (max[1] - min[1]) * part.grip[1], middle[2]];
      const at = part.at ?? [0, 0];
      for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) p[i + k] = (p[i + k] - pivot[k]) * scale + (at[k] ?? 0);
      const lo = min.map((v, k) => (v - pivot[k]) * scale + (at[k] ?? 0)), hi = max.map((v, k) => (v - pivot[k]) * scale + (at[k] ?? 0));

      const plain = join(work, `${part.id}.glb`), packed = join(work, `${part.id}.draco.glb`);
      writeGlb(plain, part, { position: p, normal: n, uv: t, indices: low.indices, count: low.count, min: Array.from(lo, Math.fround), max: Array.from(hi, Math.fround) }, images);
      execFileSync(cli, ['draco', plain, packed, '--method', 'edgebreaker'], { stdio: 'ignore' });
      const bytes = statSync(packed).size;
      for (const out of part.out) {
        mkdirSync(dirname(out), { recursive: true });
        copyFileSync(packed, out);
        if (!out.includes('client/public')) continue;
        writeFileSync(join(dirname(out), 'manifest.json'), `${JSON.stringify({
          source: set.file, sourceBytes: statSync(source).size, sourceTriangles: sourceTris,
          triangles: low.indices.length / 3, bytes, compression: 'KHR_draco_mesh_compression',
          textures: `${set.texture}x${set.texture} WebP: ${Object.keys(images).join(', ')}`,
          boundsMin: round(lo), boundsMax: round(hi),
          axis: part.ground ? 'Y-up, wheels on y = 0, bolts along +Z, 1 unit long' : 'Y-up, barrel or blade along +X, grip origin at (0, 0, 0)',
          license: 'Generated with Tripo and supplied by the project owner.',
        }, null, 2)}\n`);
        writeFileSync(join(dirname(out), 'ATTRIBUTION.txt'), `${part.name}\nSource: "${set.file}", generated with Tripo and supplied by the project owner.\nChanges: ${set.parts.length > 1 ? 'split from a set of four; ' : ''}simplified from ${sourceTris.toLocaleString('en-US')} to ${(low.indices.length / 3).toLocaleString('en-US')} triangles;\nturned, scaled and re-centred for the game; ${set.texture} px WebP textures; Draco-compressed.\nBuilt by scripts/import-tripo-weapons.mjs.\n`);
      }
      console.log(`${part.id}: ${sourceTris} -> ${low.indices.length / 3} tris, ${(bytes / 1024).toFixed(0)} KB, min ${round(lo)} max ${round(hi)}`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const [folder, only] = process.argv.slice(2);
if (!folder || (only && !SETS[only])) {
  console.error(`Usage: node scripts/import-tripo-weapons.mjs <source folder> [${Object.keys(SETS).join('|')}]`);
  process.exit(1);
}
for (const name of only ? [only] : Object.keys(SETS)) await convert(resolve(folder), name);
