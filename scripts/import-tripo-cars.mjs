// Import local Tripo car, bus, bus stop, building, ship, turbine and crane exports, whole or split into parts, as one mesh with one material each.
// node --max-old-space-size=8192 scripts/import-tripo-cars.mjs /path/to/cars [id ...]
// Without ids, everything whose file is in that directory is imported.
//
// Tripo splits a car into as many as 216 parts, each with its own pictures. Drawing those as they come
// would cost a draw call per part, so the parts are joined and their pictures packed into one atlas.
import { rigTankGun } from './lib/rigTankGun.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer-1';
import { chromium } from 'playwright-core';
import { TRIPO_BUILDINGS, TRIPO_BUSES, TRIPO_BUS_STOPS, TRIPO_CARS, TRIPO_STREET } from './lib/tripoCars.mjs';
import { TRIPO_MACHINES, TRIPO_VESSELS } from './lib/tripoVessels.mjs';
import { TRIPO_FLOATS, TRIPO_TEMPLES } from './lib/tripoTemples.mjs';
import { TRIPO_WALLS } from './lib/tripoWalls.mjs';

const [source, ...only] = process.argv.slice(2);
if (!source) throw new Error('Provide the directory containing the source GLBs');
const models = resolve(process.env.OUT_DIR || 'client/public/models');
const EXTRAS = 'dlc/modern-extras/models';
const TRIANGLES = 60000;
/** Atlas sides: paint carries the lettering and trim, so it gets the most. */
const SIZES = { base: 2048, normal: 1024, orm: 512 };
let SIZE = SIZES;
/** Clear texels round each tile, so mipmaps do not blend neighbours. */
const GUTTER = 4;
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

function readGlb(file) {
  const data = readFileSync(file);
  const jsonLength = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
  const binary = data.subarray(28 + jsonLength);
  const accessor = index => {
    const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView];
    const Type = TYPES[a.componentType], width = WIDTH[a.type], size = width * Type.BYTES_PER_ELEMENT;
    if (a.sparse || (view.byteStride && view.byteStride !== size)) throw new Error('Unsupported accessor layout');
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new Type(Uint8Array.from(binary.subarray(start, start + a.count * size)).buffer);
  };
  const image = texture => {
    if (!texture) return null;
    const entry = gltf.images[gltf.textures[texture.index].source], view = gltf.bufferViews[entry.bufferView];
    const start = view.byteOffset ?? 0;
    return { bytes: binary.subarray(start, start + view.byteLength), type: entry.mimeType };
  };
  return { gltf, accessor, image, bytes: data.length };
}

/** Side of a square JPEG or PNG. */
function side(bytes) {
  if (bytes[0] === 0x89) return bytes.readUInt32BE(16);
  for (let i = 2; i < bytes.length; i += 2 + bytes.readUInt16BE(i + 2)) {
    if (bytes[i + 1] >= 0xc0 && bytes[i + 1] <= 0xc3) return bytes.readUInt16BE(i + 7);
  }
  throw new Error('Unreadable texture');
}

/** Every mesh in the file with its place in the car, but for those of the nodes in `drop`. Tripo only ever moves parts. */
function readParts({ gltf, accessor, image }, move = {}, below = Infinity, drop = []) {
  const parts = [];
  const visit = (index, at) => {
    const node = gltf.nodes[index];
    if (node.matrix || node.rotation || node.scale) throw new Error('Only moved parts are supported');
    const place = at.map((v, k) => v + (node.translation?.[k] ?? 0) + (move[node.name]?.[k] ?? 0));
    for (const primitive of node.mesh === undefined || drop.includes(node.name) ? [] : gltf.meshes[node.mesh].primitives) {
      const material = gltf.materials[primitive.material], pbr = material.pbrMetallicRoughness ?? {};
      const position = accessor(primitive.attributes.POSITION);
      let top = -Infinity;
      for (let i = 0; i < position.length; i++) { position[i] += place[i % 3]; if (i % 3 === 1) top = Math.max(top, position[i]); }
      if (top > below) continue;
      parts.push({
        position, normal: accessor(primitive.attributes.NORMAL), uv: accessor(primitive.attributes.TEXCOORD_0),
        index: Uint32Array.from(accessor(primitive.indices)),
        base: image(pbr.baseColorTexture), normalMap: image(material.normalTexture), orm: image(pbr.metallicRoughnessTexture),
        // What the maps are multiplied by, or stand in for where a part has none.
        rough: pbr.roughnessFactor ?? 1, metal: pbr.metallicFactor ?? 1,
      });
    }
    for (const child of node.children ?? []) visit(child, place);
  };
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, [0, 0, 0]);
  return parts;
}

/** Only the triangles with their middle in the box, given as its two corners in the source file's units. */
function crop(part, [low, high]) {
  const { position, index } = part;
  part.index = index.filter((_, i) => {
    const first = i - i % 3;
    return [0, 1, 2].every(k => {
      const middle = (position[index[first] * 3 + k] + position[index[first + 1] * 3 + k] + position[index[first + 2] * 3 + k]) / 3;
      return middle >= low[k] && middle <= high[k];
    });
  });
}

/** Only the largest connected piece: some exports have stray ones floating beside them. */
function keepLargest(part) {
  const { position, index } = part, count = position.length / 3, parent = new Uint32Array(count), places = new Map();
  for (let i = 0; i < count; i++) {
    const key = [0, 1, 2].reduce((sum, k) => sum * 65536 + Math.round(position[i * 3 + k] * 8000) + 32768, 0);
    if (!places.has(key)) places.set(key, i);
    parent[i] = places.get(key);
  }
  const root = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) parent[root(index[i + k])] = root(index[i]);
  const sizes = new Map();
  for (let i = 0; i < index.length; i += 3) sizes.set(root(index[i]), (sizes.get(root(index[i])) ?? 0) + 1);
  const [largest] = [...sizes].sort((a, b) => b[1] - a[1])[0];
  part.index = index.filter((_, i) => root(index[i - i % 3]) === largest);
}

/** Shelf by shelf, largest first; null when they do not all fit. */
function pack(sizes) {
  const free = [{ x: 0, y: 0, w: SIZE.base, h: SIZE.base }];
  const order = sizes.map((s, i) => i).sort((a, b) => sizes[b] - sizes[a]);
  const placed = [];
  for (const i of order) {
    const s = sizes[i];
    let best = -1;
    free.forEach((f, k) => {
      if (f.w >= s && f.h >= s && (best < 0 || Math.min(f.w - s, f.h - s) < Math.min(free[best].w - s, free[best].h - s))) best = k;
    });
    if (best < 0) return null;
    const [f] = free.splice(best, 1);
    placed[i] = { x: f.x, y: f.y, size: s };
    const wide = f.w - s > f.h - s;
    free.push(wide ? { x: f.x + s, y: f.y, w: f.w - s, h: f.h } : { x: f.x + s, y: f.y, w: f.w - s, h: s });
    free.push(wide ? { x: f.x, y: f.y + s, w: s, h: f.h - s } : { x: f.x, y: f.y + s, w: f.w, h: f.h - s });
  }
  return placed;
}

/** The largest even scale at which every part's picture fits in the atlas. */
function layout(parts) {
  const sides = parts.map(part => part.base ? side(part.base.bytes) : 32);
  if (parts.length === 1) return [{ x: 0, y: 0, size: SIZE.base, gutter: 0 }];
  let low = 0, high = 1, tiles = null;
  for (let i = 0; i < 14; i++) {
    const scale = i ? (low + high) / 2 : 1;
    const fit = pack(sides.map(s => Math.max(16, Math.floor(s * scale)) + GUTTER * 2));
    if (fit) { tiles = fit; low = scale; if (scale === 1) break; } else high = scale;
  }
  return tiles.map(tile => ({ ...tile, gutter: GUTTER }));
}

async function paint(page, parts, tiles, map, size) {
  await page.evaluate(({ size }) => {
    window.atlas = new OffscreenCanvas(size, size);
    window.ink = window.atlas.getContext('2d', { willReadFrequently: true });
    window.ink.imageSmoothingQuality = 'high';
  }, { size });
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i], image = part[map];
    const fill = map === 'base' && part.tint ? part.tint : map === 'normalMap' ? [128, 128, 255] : map === 'orm' ? [255, part.rough * 255, part.metal * 255] : [255, 255, 255];
    const factor = !image ? null : map === 'orm' ? [1, part.rough, part.metal] : map === 'base' ? part.tone : null;
    await page.evaluate(async ({ image, type, tile, scale, fill, factor }) => {
      const { ink } = window, x = tile.x * scale, y = tile.y * scale, s = tile.size * scale, g = tile.gutter * scale;
      if (!image) { ink.fillStyle = `rgb(${fill.join()})`; ink.fillRect(x, y, s, s); return; }
      const bytes = Uint8Array.from(atob(image), c => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      // Stretched under itself first, which fills the gutter with the colours at the edge.
      if (g) ink.drawImage(bitmap, x, y, s, s);
      ink.drawImage(bitmap, x + g, y + g, s - 2 * g, s - 2 * g);
      if (factor && factor.some(f => f !== 1)) {
        const data = ink.getImageData(x, y, s, s);
        for (let k = 0; k < data.data.length; k++) if (k % 4 < 3) data.data[k] *= factor[k % 4];
        ink.putImageData(data, x, y);
      }
    }, { image: image && Buffer.from(image.bytes).toString('base64'), type: image?.type, tile: tiles[i], scale: size / SIZE.base, fill, factor });
  }
  const encoded = await page.evaluate(async quality => {
    const bytes = new Uint8Array(await (await window.atlas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  }, map === 'normalMap' ? .88 : .82);
  return Buffer.from(encoded, 'base64');
}

/** One mesh of all the parts, turned to face +X, with its UVs moved into the atlas. */
function joinParts(parts, tiles, angle) {
  const vertices = parts.reduce((n, p) => n + p.position.length / 3, 0);
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3), uv = new Float32Array(vertices * 2);
  const index = new Uint32Array(parts.reduce((n, p) => n + p.index.length, 0));
  const cos = Math.cos(angle), sin = Math.sin(angle);
  let v = 0, n = 0;
  parts.forEach((part, p) => {
    const { x, y, size, gutter } = tiles[p], span = size - 2 * gutter;
    const first = v;
    for (let i = 0; i < part.position.length / 3; i++, v++) {
      for (const [from, to] of [[part.position, position], [part.normal, normal]]) {
        const a = from[i * 3], c = from[i * 3 + 2];
        to[v * 3] = cos * a + sin * c; to[v * 3 + 1] = from[i * 3 + 1]; to[v * 3 + 2] = -sin * a + cos * c;
      }
      const s = part.uv[i * 2], t = part.uv[i * 2 + 1];
      if (s < -.001 || s > 1.001 || t < -.001 || t > 1.001) throw new Error('A repeating picture cannot go in an atlas');
      uv[v * 2] = (x + gutter + s * span) / SIZE.base; uv[v * 2 + 1] = (y + gutter + t * span) / SIZE.base;
    }
    for (const i of part.index) index[n++] = first + i;
  });
  return { position, normal, uv, index };
}

/** Joins vertices at the same place on the car and in the atlas; Tripo repeats them along its patches. */
function weld({ position, normal, uv, index }) {
  const count = position.length / 3;
  const slots = new Int32Array(2 ** Math.ceil(Math.log2(count * 2))).fill(-1);
  const keys = new Int32Array(count * 5), remap = new Uint32Array(count);
  let used = 0;
  for (let i = 0; i < count; i++) {
    const key = [position[i * 3] * 20000, position[i * 3 + 1] * 20000, position[i * 3 + 2] * 20000, uv[i * 2] * 8192, uv[i * 2 + 1] * 8192];
    let hash = 0;
    for (let k = 0; k < 5; k++) { keys[used * 5 + k] = Math.round(key[k]); hash = Math.imul(hash ^ keys[used * 5 + k], 0x9e3779b1); hash ^= hash >>> 15; }
    let slot = (hash >>> 0) & (slots.length - 1);
    while (slots[slot] >= 0) {
      const at = slots[slot] * 5;
      if (keys[at] === keys[used * 5] && keys[at + 1] === keys[used * 5 + 1] && keys[at + 2] === keys[used * 5 + 2]
        && keys[at + 3] === keys[used * 5 + 3] && keys[at + 4] === keys[used * 5 + 4]) break;
      slot = (slot + 1) & (slots.length - 1);
    }
    if (slots[slot] < 0) {
      slots[slot] = used;
      position.copyWithin(used * 3, i * 3, i * 3 + 3); uv.copyWithin(used * 2, i * 2, i * 2 + 2);
      normal.copyWithin(used * 3, i * 3, i * 3 + 3);
      used++;
    }
    remap[i] = slots[slot];
  }
  const joined = index.map(i => remap[i]);
  let kept = 0;
  for (let i = 0; i < joined.length; i += 3) {
    const [a, b, c] = [joined[i], joined[i + 1], joined[i + 2]];
    if (a === b || b === c || a === c) continue;
    joined[kept++] = a; joined[kept++] = b; joined[kept++] = c;
  }
  return { position: position.slice(0, used * 3), normal: normal.slice(0, used * 3), uv: uv.slice(0, used * 2), index: joined.slice(0, kept) };
}

function simplify(mesh, triangles, seams) {
  if (mesh.index.length / 3 <= triangles) return mesh;
  const count = mesh.position.length / 3, attributes = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) {
    attributes.set(mesh.normal.subarray(i * 3, i * 3 + 3), i * 5);
    attributes.set(mesh.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  // Tripo's atlas is a patchwork of tiny charts. "Permissive" may cross their seams; the UV weight
  // makes it dear to, so the pictures stay where they were.
  const [index] = MeshoptSimplifier.simplifyWithAttributes(mesh.index, mesh.position, 3, attributes, 5,
    [.3, .3, .3, seams, seams], null, triangles * 3, .02, ['Permissive', 'Prune']);
  return { ...mesh, index };
}

function compact(mesh) {
  const [remap, count] = MeshoptEncoder.reorderMesh(mesh.index, true, true); // Also rewrites mesh.index.
  const take = (from, width) => {
    const to = new Float32Array(count * width);
    remap.forEach((target, i) => { if (target !== 0xffffffff) for (let k = 0; k < width; k++) to[target * width + k] = from[i * width + k]; });
    return to;
  };
  return { index: mesh.index, position: take(mesh.position, 3), normal: take(mesh.normal, 3), uv: take(mesh.uv, 2) };
}

/** Height and plan of the parts once turned. */
function turnedBounds(parts, angle) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], cos = Math.cos(angle), sin = Math.sin(angle);
  for (const { position } of parts) for (let i = 0; i < position.length; i += 3) {
    const at = [cos * position[i] + sin * position[i + 2], position[i + 1], -sin * position[i] + cos * position[i + 2]];
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], at[k]); max[k] = Math.max(max[k], at[k]); }
  }
  return { min, max };
}

/**
 * The ground a building stands on, as one more part: a square `side` metres across with the building in the middle
 * of it, drawn up to within a metre of its front (+Z). It gives a building its size on a lot, as the packs' own have.
 */
function plotPart(parts, angle, height, { side, color }) {
  const { min, max } = turnedBounds(parts, angle), metre = (max[1] - min[1]) / height, half = side * metre / 2;
  const x = (min[0] + max[0]) / 2, z = max[2] + metre - half;
  if (min[0] < x - half || min[2] < z - half) throw new Error('The building does not fit its plot');
  // The top is a little above the building's foot, which hides its open underside.
  const lo = [x - half, min[1] - .3 * metre, z - half], hi = [x + half, min[1] + .04 * metre, z + half];
  return boxPart(angle, [[lo, hi]], color);
}

/** Boxes of one colour as a part, each given as its two corners once turned. */
function boxPart(angle, boxes, color) {
  const position = [], normal = [], uv = [], index = [], cos = Math.cos(angle), sin = Math.sin(angle);
  const unturned = ([a, b, c]) => [cos * a - sin * c, b, sin * a + cos * c];
  let face = 0;
  for (const [lo, hi] of boxes) for (let axis = 0; axis < 3; axis++) for (const end of [0, 1]) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3, first = position.length / 3, n = [0, 0, 0];
    n[axis] = end ? 1 : -1;
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const at = [0, 0, 0];
      at[axis] = (end ? hi : lo)[axis]; at[u] = (s ? hi : lo)[u]; at[v] = (t ? hi : lo)[v];
      position.push(...unturned(at)); normal.push(...unturned(n));
      uv.push(.2 + .1 * (face % 6), .5); // One colour throughout; a spot for each face keeps its edges sharp.
    }
    index.push(...(end ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(i => first + i));
    face++;
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), uv: Float32Array.from(uv), index: Uint32Array.from(index),
    tint: color, rough: .95, metal: 0 };
}

/** Walls, posts and a stone terrace under a model that is only a roof, `height` metres tall. Sizes are in metres. */
function hallParts(parts, angle, height, { half, height: walls }) {
  const { min, max } = turnedBounds(parts, angle), metre = (max[1] - min[1]) / height;
  const x = (min[0] + max[0]) / 2, z = (min[2] + max[2]) / 2, top = min[1] + .5 * metre, foot = min[1] - walls * metre;
  const box = (x0, x1, y0, y1, z0, z1) => [[x + x0 * metre, y0, z + z0 * metre], [x + x1 * metre, y1, z + z1 * metre]];
  const posts = [], doors = [], bays = 5, step = 2 * half / bays;
  for (let i = 0; i <= bays; i++) for (const side of [-half, half]) {
    const at = i * step - half;
    posts.push(box(at - .25, at + .25, foot, top, side - .25, side + .25));
    if (i && i < bays) posts.push(box(side - .25, side + .25, foot, top, at - .25, at + .25));
  }
  // Paper screens between the posts on every side, in the three middle bays.
  for (let i = 1; i < bays - 1; i++) for (const side of [-half, half]) {
    const from = i * step - half + .5, to = from + step - 1, low = foot + .9 * metre, high = foot + 3.2 * metre;
    doors.push(box(from, to, low, high, side - .08, side + .08), box(side - .08, side + .08, low, high, from, to));
  }
  const inner = half - .05, wide = half + 2.2;
  const terrace = [box(-wide, wide, foot - 1 * metre, foot, -wide, wide)];
  for (let i = 0; i < 4; i++) terrace.push(box(-2.5, 2.5, foot - 1 * metre, foot - .25 * i * metre, wide, wide + .4 * (i + 1)));
  return [boxPart(angle, [box(-inner, inner, foot, top, -inner, inner)], [74, 46, 38]), boxPart(angle, posts, [126, 44, 32]),
    boxPart(angle, doors, [226, 214, 186]), boxPart(angle, terrace, [158, 152, 140])];
}

/** Unit length along X, or `height` metres tall without its plot; centred, lowest point on the ground. */
function settle({ position }, metre) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  position.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
  const length = metre ?? max[0] - min[0], origin = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  position.forEach((v, i) => { position[i] = (v - origin[i % 3]) / length; });
  return max.map((v, k) => (v - min[k]) / length);
}

function writeGlb(file, id, mesh, maps, constants) {
  const count = mesh.position.length / 3, chunks = [], views = [], accessors = [];
  let offset = 0, plain = 0;
  const push = bytes => {
    const start = offset, padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes); chunks.push(padded); offset += padded.length;
    return start;
  };
  const packed = (raw, items, stride, mode, filter, target, accessor) => {
    const bytes = MeshoptEncoder.encodeGltfBuffer(raw, items, stride, mode, 0);
    const length = items * stride;
    views.push({ buffer: 1, byteOffset: plain, byteLength: length, target, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), extensions: { EXT_meshopt_compression: {
      buffer: 0, byteOffset: push(bytes), byteLength: bytes.length, byteStride: stride, count: items, mode, ...(filter && { filter }) } } });
    plain += Math.ceil(length / 4) * 4;
    accessors.push({ bufferView: views.length - 1, count: items, ...accessor });
  };
  const floats = (array, width, bits, extra) => packed(MeshoptEncoder.encodeFilterExp(array, count, width * 4, bits), count, width * 4, 'ATTRIBUTES', 'EXPONENTIAL', 34962,
    { componentType: 5126, type: width === 2 ? 'VEC2' : 'VEC3', ...extra });
  // Floats throughout: the game bakes transforms into these arrays, which normalised integers would clip.
  const min = [0, 1, 2].map(k => mesh.position.reduce((m, v, i) => i % 3 === k ? Math.min(m, v) : m, Infinity));
  const max = [0, 1, 2].map(k => mesh.position.reduce((m, v, i) => i % 3 === k ? Math.max(m, v) : m, -Infinity));
  floats(mesh.position, 3, 15, { min, max }); floats(mesh.normal, 3, 9); floats(mesh.uv, 2, 14);
  packed(new Uint8Array(mesh.index.buffer, mesh.index.byteOffset, mesh.index.byteLength), mesh.index.length, 4, 'TRIANGLES', null, 34963, { componentType: 5125, type: 'SCALAR' });
  const images = Object.values(maps).map(bytes => {
    views.push({ buffer: 0, byteOffset: push(bytes), byteLength: bytes.length });
    return { bufferView: views.length - 1, mimeType: 'image/webp' };
  });
  const texture = name => ({ index: Object.keys(maps).indexOf(name) });
  const gltf = {
    asset: { version: '2.0', generator: 'CityZen import-tripo-cars' },
    extensionsUsed: ['EXT_meshopt_compression', 'EXT_texture_webp'], extensionsRequired: ['EXT_meshopt_compression', 'EXT_texture_webp'],
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: id, mesh: 0 }],
    meshes: [{ name: id, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: id, doubleSided: true, ...(maps.normal && { normalTexture: texture('normal') }), pbrMetallicRoughness: {
      baseColorTexture: texture('base'), ...(maps.orm ? { metallicRoughnessTexture: texture('orm') } : constants) } }],
    textures: images.map((_, source) => ({ sampler: 0, extensions: { EXT_texture_webp: { source } } })), samplers: [{ magFilter: 9729, minFilter: 9987 }], images,
    accessors, bufferViews: views,
    buffers: [{ byteLength: offset }, { byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + offset, 8);
  header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  binHeader.writeUInt32LE(offset, 0); binHeader.writeUInt32LE(0x004e4942, 4);
  const bytes = Buffer.concat([header, json, binHeader, ...chunks]);
  writeFileSync(file, bytes);
  return bytes.length;
}

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
});
try {
  const page = await browser.newPage();
  for (const { id, file, angle, move, drop, below, above, triangles: limit = TRIANGLES, seams = 1, folder = 'tripo-vehicles', out: packDir, sizes = SIZES, height, plot, box, largest, tone, hall } of [...TRIPO_CARS, ...TRIPO_BUSES, ...TRIPO_BUS_STOPS, ...TRIPO_BUILDINGS, ...TRIPO_STREET, ...TRIPO_VESSELS, ...TRIPO_MACHINES, ...TRIPO_TEMPLES, ...TRIPO_FLOATS, ...TRIPO_WALLS]) {
    if (only.length ? !only.includes(id) : !existsSync(join(source, file))) continue;
    SIZE = sizes;
    // Most of the modern city's are in a pack, and go back where they are.
    const outDir = packDir ?? (existsSync(join(EXTRAS, id + '.glb')) ? EXTRAS : undefined);
    const out = outDir ? resolve(process.env.OUT_DIR || outDir) : join(models, folder);
    mkdirSync(out, { recursive: true });
    const glb = readGlb(join(source, file)), parts = readParts(glb, move, below, drop), sourceParts = parts.length;
    const sourceTriangles = parts.reduce((n, part) => n + part.index.length / 3, 0);
    if (above) for (const part of parts) part.index = part.index.filter((_, i) => {
      const first = i - i % 3;
      return [0, 1, 2].some(k => part.position[part.index[first + k] * 3 + 1] > above);
    });
    if (box) for (const part of parts) crop(part, box);
    if (largest) for (const part of parts) keepLargest(part);
    // What was cut off must not count towards the size of what is left.
    if (box || largest || above) for (const part of parts) Object.assign(part, compact(part));
    if (tone) for (const part of parts) part.tone = tone;
    let metre;
    if (height) {
      const { min, max } = turnedBounds(parts, angle);
      metre = (max[1] - min[1]) / height;
      if (plot) parts.push(plotPart(parts, angle, height, plot));
      if (hall) parts.push(...hallParts(parts, angle, height, hall));
    }
    const tiles = layout(parts);
    const maps = { base: await paint(page, parts, tiles, 'base', SIZE.base) };
    if (parts.some(part => part.normalMap)) maps.normal = await paint(page, parts, tiles, 'normalMap', SIZE.normal);
    if (parts.some(part => part.orm)) maps.orm = await paint(page, parts, tiles, 'orm', SIZE.orm);
    const mesh = compact(simplify(weld(joinParts(parts, tiles, angle)), limit, seams));
    const size = settle(mesh, metre);
    let fileBytes = writeGlb(join(out, id + '.glb'), id, mesh, maps, { roughnessFactor: parts[0].rough, metallicFactor: parts[0].metal });
    if (id === 'abrams-tank') { rigTankGun(join(out, id + '.glb'), id); fileBytes = readFileSync(join(out, id + '.glb')).length; }
    const triangles = mesh.index.length / 3;
    // A pack ships everything in its folder; its README keeps these records instead.
    if (!outDir) writeFileSync(join(out, id + '.json'), JSON.stringify({ source: basename(file), sourceBytes: glb.bytes, sourceTriangles, sourceParts,
      triangles, fileBytes, forward: '+X', up: '+Y', length: 1, size }, null, 2) + '\n');
    console.log(`${id}: ${sourceParts} parts, ${sourceTriangles} -> ${triangles} triangles; ${size.map(v => v.toFixed(2)).join(' x ')}; ${(fileBytes / 1e6).toFixed(2)} MB`);
  }
} finally {
  await browser.close();
}
