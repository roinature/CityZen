#!/usr/bin/env node
// Packs the trees and Flora plants small without changing their triangles: node scripts/compress-plants.mjs [Tree.fbx]
// The last step of every models:* script that writes one of them. Safe to rerun; needs cwebp (brew install webp).
//
// - With a path to the supplied FBX tree, converts it to client/public/models/tree/tree.glb first.
// - PNGs in models/tree/textures become WebP.
// - Geometry gets EXT_meshopt_compression. Attributes are floats again once decoded, as the code that merges,
//   thins and instances plants expects, so there is no KHR_mesh_quantization here.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const MODELS = new URL('../client/public/models/', import.meta.url), TREE = new URL('tree/', MODELS), TEXTURES = new URL('textures/', TREE);
/** Bits kept of each number: a position within 1/130,000 of the plant's size, a texture coordinate within 1/8 pixel. */
const BITS = { POSITION: 18, NORMAL: 9, COLOR_0: 9, TEXCOORD_0: 13 };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
/**
 * Trees shaded flat. Their normals are worked out here, before positions are rounded: worked out afterwards, the two
 * halves of a leaf would no longer agree, and the leaf would come apart into triangles.
 */
const FLAT = /tree\/(tree|melaleuca-\d)\.glb$/;
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

function readGlb(data) {
  const length = data.readUInt32LE(12);
  return { gltf: JSON.parse(data.subarray(20, 20 + length).toString()), binary: data.subarray(28 + length) };
}

function writeGlb(gltf, chunks, length) {
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + length, 8);
  header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  binHeader.writeUInt32LE(length, 0); binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, json, binHeader, ...chunks]);
}

/** One normal to a triangle, for corners that no triangles share. */
function flatNormals(position) {
  const out = new Float32Array(position.length);
  for (let i = 0; i < position.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = position.subarray(i, i + 9);
    const ux = cx - bx, uy = cy - by, uz = cz - bz, vx = ax - bx, vy = ay - by, vz = az - bz;
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], length = Math.hypot(...n) || 1;
    for (let k = 0; k < 9; k++) out[i + k] = Math.round(n[k % 3] / length * 1e4) / 1e4;
  }
  return out;
}

const round = (array, count, width, bits) => MeshoptEncoder.encodeFilterExp(array, count, width * 4, bits, 'SharedComponent');

/** How many loose pieces, such as leaves, these triangles make: corners in one place are joined, as in SimpleMesh. */
function pieceCount(position, indices) {
  const count = position.length / 3, parent = Int32Array.from({ length: count }, (_, i) => i), places = new Map();
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < count; i++) {
    const key = position.subarray(i * 3, i * 3 + 3).join(), other = places.get(key);
    if (other === undefined) places.set(key, i); else parent[find(i)] = find(other);
  }
  for (let i = 0; i < indices.length; i += 3) for (const k of [1, 2]) parent[find(indices[i])] = find(indices[i + k]);
  return new Set(Array.from(indices, find)).size;
}

/** Whether rounding would join leaves that are apart, which changes what the far detail levels leave out. */
function joinsPieces(position, indices) {
  const count = position.length / 3, bytes = new Uint8Array(count * 12);
  const encoded = MeshoptEncoder.encodeGltfBuffer(round(position, count, 3, BITS.POSITION), count, 12, 'ATTRIBUTES');
  MeshoptDecoder.decodeGltfBuffer(bytes, count, 12, encoded, 'ATTRIBUTES', 'EXPONENTIAL');
  return pieceCount(new Float32Array(bytes.buffer), indices) !== pieceCount(position, indices);
}

function compress(data, flat, label) {
  const { gltf, binary } = readGlb(data);
  if (gltf.extensionsUsed?.includes('EXT_meshopt_compression')) return data;
  const chunks = [], views = [], accessors = [];
  let offset = 0, fallback = 0;
  const store = bytes => {
    const at = offset, padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes); chunks.push(padded); offset += padded.length;
    return at;
  };
  const read = index => {
    const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView], width = WIDTH[accessor.type];
    const Type = TYPES[accessor.componentType], size = width * Type?.BYTES_PER_ELEMENT;
    if (!Type || accessor.sparse) throw new Error('Unsupported accessor');
    const bytes = new Uint8Array(accessor.count * size), start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    for (let i = 0; i < accessor.count; i++) bytes.set(binary.subarray(start + i * (view.byteStride ?? size), start + i * (view.byteStride ?? size) + size), i * size);
    return { array: new Type(bytes.buffer), width, accessor };
  };
  const addView = (source, count, byteStride, mode, filter, target) => {
    const bytes = MeshoptEncoder.encodeGltfBuffer(source, count, byteStride, mode), byteLength = count * byteStride;
    views.push({
      buffer: 1, byteOffset: fallback, byteLength, ...(mode === 'ATTRIBUTES' && { byteStride }), target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: store(bytes), byteLength: bytes.length, byteStride, count, mode, ...(filter && { filter }) } },
    });
    fallback += Math.ceil(byteLength / 4) * 4;
    return views.length - 1;
  };

  for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
    if (primitive.targets || (primitive.mode ?? 4) !== 4) throw new Error('Only plain triangles are expected');
    const attributes = Object.entries(primitive.attributes).filter(([name]) => !flat || name !== 'NORMAL').map(([name, index]) => ({ name, ...read(index) }));
    if (flat) {
      if (primitive.indices !== undefined) throw new Error('Expected a flat tree without indices');
      const position = attributes.find(a => a.name === 'POSITION');
      attributes.push({ name: 'NORMAL', array: flatNormals(position.array), width: 3, accessor: position.accessor });
    }
    const corners = attributes[0].accessor.count;
    // Corners that are alike in every respect are shared if none were; an indexed plant keeps its own. Triangles keep their order.
    const indexed = primitive.indices !== undefined;
    const source = primitive.indices === undefined ? Uint32Array.from({ length: corners }, (_, i) => i) : read(primitive.indices).array;
    const seen = new Map(), kept = [];
    const indices = Uint32Array.from(source, i => {
      const key = indexed ? i : attributes.map(a => a.array.subarray(i * a.width, (i + 1) * a.width).join()).join('|');
      let at = seen.get(key);
      if (at === undefined) { seen.set(key, at = kept.length); kept.push(i); }
      return at;
    });
    for (const attribute of attributes) {
      const { array, width } = attribute, out = new array.constructor(kept.length * width);
      kept.forEach((from, to) => out.set(array.subarray(from * width, (from + 1) * width), to * width));
      attribute.array = out;
    }
    const exact = joinsPieces(attributes.find(a => a.name === 'POSITION').array, indices);
    if (exact) console.log(`${label}: ${mesh.name ?? 'mesh'} kept exact`);
    for (const { name, array: out, width, accessor } of attributes) {
      const entry = { componentType: accessor.componentType, ...(accessor.normalized && { normalized: true }), type: accessor.type, count: kept.length };
      if (accessor.componentType === 5126 && !exact) {
        if (!BITS[name]) throw new Error(`No precision set for ${name}`);
        const stride = width * 4;
        entry.bufferView = addView(round(out, kept.length, width, BITS[name]), kept.length, stride, 'ATTRIBUTES', 'EXPONENTIAL', 34962);
      } else {
        if (width * out.BYTES_PER_ELEMENT % 4) throw new Error(`${name} is not aligned`);
        entry.bufferView = addView(new Uint8Array(out.buffer), kept.length, width * out.BYTES_PER_ELEMENT, 'ATTRIBUTES', undefined, 34962);
      }
      if (name === 'POSITION') for (const [key, pick] of [['min', Math.min], ['max', Math.max]]) {
        entry[key] = [0, 1, 2].map(k => out.reduce((best, v, i) => i % 3 === k ? pick(best, v) : best, key === 'min' ? Infinity : -Infinity));
      }
      primitive.attributes[name] = accessors.push(entry) - 1;
    }
    const short = kept.length <= 65535, packed = short ? Uint16Array.from(indices) : indices;
    primitive.indices = accessors.push({
      bufferView: addView(new Uint8Array(packed.buffer), packed.length, short ? 2 : 4, 'TRIANGLES', undefined, 34963),
      componentType: short ? 5123 : 5125, type: 'SCALAR', count: packed.length,
    }) - 1;
  }
  const used = new Set(['EXT_meshopt_compression', ...gltf.extensionsUsed ?? []]), required = new Set(['EXT_meshopt_compression', ...gltf.extensionsRequired ?? []]);
  for (const image of gltf.images ?? []) {
    if (image.uri) { image.uri = image.uri.replace(/\.png$/, '.webp'); image.mimeType = 'image/webp'; continue; }
    const view = gltf.bufferViews[image.bufferView], start = view.byteOffset ?? 0;
    views.push({ buffer: 0, byteOffset: store(binary.subarray(start, start + view.byteLength)), byteLength: view.byteLength });
    image.bufferView = views.length - 1;
  }
  for (const texture of gltf.textures ?? []) if (texture.source !== undefined && gltf.images[texture.source].uri?.endsWith('.webp')) {
    texture.extensions = { ...texture.extensions, EXT_texture_webp: { source: texture.source } };
    delete texture.source;
    used.add('EXT_texture_webp'); required.add('EXT_texture_webp');
  }
  Object.assign(gltf, { accessors, bufferViews: views, extensionsUsed: [...used], extensionsRequired: [...required],
    buffers: [{ byteLength: offset }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }] });
  return writeGlb(gltf, chunks, offset);
}

/** The supplied FBX tree as a plain GLB. Its picture files never came with it, and its Phong look is kept in `extras`. */
async function convertFbx(path) {
  globalThis.window ??= globalThis;
  globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const file = readFileSync(path), root = new FBXLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '');
  const gltf = { asset: { version: '2.0', generator: 'CityZen compress-plants.mjs' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [] };
  const chunks = [];
  let offset = 0;
  root.updateMatrixWorld(true);
  root.traverse(object => {
    if (!object.isMesh) return;
    if (Array.isArray(object.material) && object.material.length > 1) throw new Error('Expected one material to a mesh');
    const material = [object.material].flat()[0], geometry = object.geometry.clone().applyMatrix4(object.matrixWorld), attributes = {};
    for (const [name, key] of [['POSITION', 'position'], ['TEXCOORD_0', 'uv']]) {
      const { array, count, itemSize } = geometry.getAttribute(key), bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
      gltf.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length });
      chunks.push(bytes); offset += bytes.length;
      attributes[name] = gltf.accessors.push({ bufferView: gltf.bufferViews.length - 1, componentType: 5126, type: `VEC${itemSize}`, count }) - 1;
    }
    gltf.materials.push({ name: material.name, extras: { phong: { color: material.color.getHex(), specular: material.specular.getHex(), shininess: material.shininess } } });
    gltf.meshes.push({ name: object.name, primitives: [{ attributes, material: gltf.materials.length - 1 }] });
    gltf.scenes[0].nodes.push(gltf.nodes.push({ name: object.name, mesh: gltf.meshes.length - 1 }) - 1);
  });
  gltf.buffers = [{ byteLength: offset }];
  writeFileSync(new URL('tree.glb', TREE), writeGlb(gltf, chunks, offset));
}

if (process.argv[2]) await convertFbx(process.argv[2]);

let before = 0, after = 0;
for (const folder of ['tree/', 'flora/']) for (const name of readdirSync(new URL(folder, MODELS)).filter(file => file.endsWith('.glb'))) {
  const file = new URL(folder + name, MODELS), data = readFileSync(file), small = compress(data, FLAT.test(file.pathname), name);
  before += data.length; after += small.length;
  if (small !== data) writeFileSync(file, small);
}
for (const name of readdirSync(TEXTURES).filter(file => file.endsWith('.png'))) {
  const from = new URL(name, TEXTURES), to = new URL(name.replace(/\.png$/, '.webp'), TEXTURES), quality = /normal/i.test(name) ? '92' : '85';
  execFileSync('cwebp', ['-quiet', '-m', '6', '-sharp_yuv', '-alpha_q', '100', '-q', quality, from.pathname, '-o', to.pathname]);
  before += readFileSync(from).length; after += readFileSync(to).length;
  rmSync(from);
}
console.log(`Plants: ${(before / 1e6).toFixed(2)} -> ${(after / 1e6).toFixed(2)} MB`);
