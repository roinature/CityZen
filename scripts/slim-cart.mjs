#!/usr/bin/env node
// Makes the built game smaller before it is packed as a cart: node scripts/slim-cart.mjs [client/dist]
// Run by `npm run cart:build`. It changes the build only, never client/public, and needs cwebp (brew install webp).
//
// In every GLB, pictures become WebP where that is smaller, and floats lose the digits nobody can see, which lets
// the cart's zip squeeze them. Both read in a plain GLTFLoader, so no code has to know.
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const COLOUR_QUALITY = 82, DATA_QUALITY = 88;
/** Bits of mantissa kept, as import-tripo-cars.mjs does: 15 is a tenth of a millimetre on a three-metre model. */
const BITS = { POSITION: 15, NORMAL: 9, TANGENT: 9, TEXCOORD_0: 14, TEXCOORD_1: 14 };
const WIDTH = { VEC2: 2, VEC3: 3, VEC4: 4 };

/** Rounds a run of little-endian floats in place. Equal values stay equal, so seams stay shut. */
function roundFloats(bytes, start, count, width, stride, bits) {
  const view = new DataView(bytes.buffer, bytes.byteOffset), drop = 23 - bits, half = 1 << (drop - 1), mask = -1 << drop;
  for (let i = 0; i < count; i++) for (let k = 0; k < width; k++) {
    const at = start + i * stride + k * 4, raw = view.getUint32(at, true);
    if ((raw & 0x7f800000) !== 0x7f800000) view.setUint32(at, ((raw + half) & mask) >>> 0, true);
  }
}

/** The GLB with smaller pictures and rounder numbers; `toWebp(bytes, isData)` gives null to keep a picture. */
export async function slimGlb(data, toWebp) {
  const jsonLength = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
  const views = gltf.bufferViews ?? [], images = gltf.images ?? [];
  if (!views.length || gltf.buffers[0].uri) return data;
  const binary = Buffer.from(data.subarray(28 + jsonLength, 28 + jsonLength + data.readUInt32LE(20 + jsonLength)));

  const done = new Set();
  for (const mesh of gltf.meshes ?? []) for (const primitive of mesh.primitives) for (const [name, index] of Object.entries(primitive.attributes)) {
    const accessor = gltf.accessors[index], view = views[accessor.bufferView], width = WIDTH[accessor.type];
    if (!BITS[name] || done.has(index) || !view || !width || accessor.componentType !== 5126 || accessor.sparse || view.buffer || view.extensions) continue;
    done.add(index);
    roundFloats(binary, (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), accessor.count, width, view.byteStride ?? width * 4, BITS[name]);
    if (name === 'POSITION') for (const key of ['min', 'max']) if (accessor[key]) {
      const bounds = Buffer.from(Float32Array.from(accessor[key]).buffer);
      roundFloats(bounds, 0, 1, 3, 12, BITS[name]);
      accessor[key] = [0, 4, 8].map(at => bounds.readFloatLE(at));
    }
  }

  const data_ = new Set();
  for (const material of gltf.materials ?? []) {
    for (const use of [material.normalTexture, material.pbrMetallicRoughness?.metallicRoughnessTexture, material.occlusionTexture]) if (use) data_.add(gltf.textures[use.index].source);
  }
  const replaced = new Map(), converted = new Set();
  await Promise.all(images.map(async (image, i) => {
    if (image.bufferView === undefined || image.mimeType === 'image/webp') return;
    const view = views[image.bufferView], start = view.byteOffset ?? 0, bytes = binary.subarray(start, start + view.byteLength);
    const webp = await toWebp(bytes, data_.has(i));
    if (!webp || webp.length >= bytes.length) return;
    replaced.set(image.bufferView, webp); converted.add(i);
    image.mimeType = 'image/webp';
  }));
  for (const texture of gltf.textures ?? []) if (converted.has(texture.source)) {
    texture.extensions = { ...texture.extensions, EXT_texture_webp: { source: texture.source } };
    delete texture.source;
  }
  if (converted.size) for (const key of ['extensionsUsed', 'extensionsRequired']) gltf[key] = [...new Set([...(gltf[key] ?? []), 'EXT_texture_webp'])];

  const chunks = [];
  let offset = 0;
  const push = bytes => {
    const at = offset, padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes); chunks.push(padded); offset += padded.length;
    return at;
  };
  views.forEach((view, i) => {
    const packed = view.extensions?.EXT_meshopt_compression;
    for (const part of packed ? [packed] : [view]) {
      if (part.buffer) continue;
      const start = part.byteOffset ?? 0, bytes = replaced.get(i) ?? binary.subarray(start, start + part.byteLength);
      part.byteOffset = push(bytes); part.byteLength = bytes.length;
    }
  });
  gltf.buffers[0].byteLength = offset;
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + offset, 8);
  header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  binHeader.writeUInt32LE(offset, 0); binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, json, binHeader, ...chunks]);
}

async function main() {
  const root = path.resolve(process.argv[2] ?? 'client/dist');
  const files = (await readdir(root, { recursive: true })).filter(name => name.endsWith('.glb')).map(name => path.join(root, name));
  await run('cwebp', ['-version']).catch(() => { throw new Error('cwebp is missing: brew install webp'); });
  const temp = await mkdtemp(path.join(os.tmpdir(), 'slim-cart-'));
  let next = 0, serial = 0, before = 0, after = 0;
  const toWebp = async (bytes, isData) => {
    const from = path.join(temp, `${serial++}`), to = `${from}.webp`;
    await writeFile(from, bytes);
    try {
      await run('cwebp', ['-quiet', '-m', '5', '-sharp_yuv', '-q', String(isData ? DATA_QUALITY : COLOUR_QUALITY), from, '-o', to]);
      return await readFile(to);
    } catch { return null; } // Not a kind cwebp reads, such as KTX2: kept as it is.
    finally { await Promise.all([rm(from, { force: true }), rm(to, { force: true })]); }
  };
  try {
    await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 2)) }, async () => {
      while (next < files.length) {
        const file = files[next++], data = await readFile(file), slim = await slimGlb(data, toWebp);
        before += data.length; after += slim.length;
        if (slim !== data) await writeFile(file, slim);
      }
    }));
  } finally { await rm(temp, { recursive: true, force: true }); }
  console.log(`Slimmed ${files.length} models: ${(before / 1e6).toFixed(1)} -> ${(after / 1e6).toFixed(1)} MB before zipping`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
