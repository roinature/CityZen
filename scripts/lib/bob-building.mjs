// What the buildings modelled with Bob share: see build-ww2-terrace.mjs, build-ww2-cabinet-hall.mjs and
// build-cyberpunk-capsule-stack.mjs.
// A .pipe file beside each GLB models it. This joins the parts of each surface into one mesh with the colours in its
// vertices, to keep the draw calls few, drops the faces nothing can see, and lays tiling pictures, drawn here, over
// the surfaces that have one.
// Surfaces stay apart rather than share one mesh: far away the game gathers a mesh's corners (SimpleMesh.ts), and
// one with every colour in it would smear them together.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { void blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};

export const MODELS = path.resolve('dlc/ww2-times/models');
/** Tape is stuck on glass, so only its outer face is kept: +1 faces the street, -1 the yard, and likewise the sides. */
const TAPE = { tape_front: ['getZ', 1], tape_rear: ['getZ', -1], tape_right: ['getX', 1], tape_left: ['getX', -1] };

/** The same numbers every time, so a rebuild gives the same file. */
export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Flemish bond: long and short faces in turn, each course shifted by half a pair. Near white, for the vertex colour to tint. */
export function drawBrick() {
  const size = 384, rand = random(1940), pixels = new Uint8Array(size * size * 3);
  const mortar = [236, 226, 208];
  const tones = Array.from({ length: 12 * 8 }, () => {
    const light = 178 + rand() * 62, warm = rand() * 14;
    return rand() < 0.06 ? [142, 138, 146] : [light + warm, light, light - warm * 0.5];
  });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const course = Math.floor(y / 32), along = (x + (course % 2) * 48) % size;
    const pair = Math.floor(along / 96), inPair = along % 96;
    const header = inPair >= 64, left = header ? inPair - 64 : inPair, width = header ? 32 : 64;
    const joint = left < 2 || left >= width - 2 || y % 32 < 2 || y % 32 >= 30;
    const shade = y % 32 >= 27 && !joint ? 0.84 : 1; // the lower arris, in its own shadow
    const tone = joint ? mortar : tones[course * 8 + pair * 2 + (header ? 1 : 0)];
    pixels.set(tone.map(v => Math.min(255, v * shade)), (y * size + x) * 3);
  }
  return png(size, pixels);
}

/** Slates in courses that break joint, each with a dark lower edge where it laps the next. */
export function drawSlate() {
  const size = 384, rand = random(1939), pixels = new Uint8Array(size * size * 3);
  const tones = Array.from({ length: 8 * 6 }, () => {
    const light = 188 + rand() * 60, cool = rand() * 12;
    return [light - cool * 0.5, light, Math.min(255, light + cool)];
  });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const course = Math.floor(y / 48), along = (x + (course % 2) * 32) % size;
    const slate = Math.floor(along / 64), left = along % 64, down = y % 48;
    const shade = down >= 43 ? 0.5 : left < 2 ? 0.55 : down < 5 ? 0.86 : 1;
    pixels.set(tones[course * 6 + slate].map(v => v * shade), (y * size + x) * 3);
  }
  return png(size, pixels);
}

export function png(size, rgb) {
  const crc32 = bytes => {
    let c = 0xffffffff;
    for (const byte of bytes) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) rows.set(rgb.subarray(y * size * 3, (y + 1) * size * 3), y * (1 + size * 3) + 1);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** A part as loose triangles in place, coloured by its Bob material. */
function painted(mesh) {
  const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
  geometry.applyMatrix4(mesh.matrixWorld);
  const { r, g, b } = mesh.material.color;
  const colors = new Uint8Array(geometry.attributes.position.count * 4);
  for (let i = 0; i < colors.length; i += 4) colors.set([r * 255 + 0.5, g * 255 + 0.5, b * 255 + 0.5, 255], i);
  return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
}

/** Unit vectors spread evenly over the sphere, for looking out from a face. */
const DIRECTIONS = Array.from({ length: 96 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 96, a = i * Math.PI * (3 - Math.sqrt(5)), s = Math.sqrt(1 - y * y);
  return new THREE.Vector3(s * Math.cos(a), y, s * Math.sin(a));
});
/** Points spread evenly over a face, n to a side, as shares of its corners. */
const spread = n => Array.from({ length: n * n }, (_, i) => [Math.floor(i / n) + 1 / 3, i % n + 1 / 3])
  .filter(([u, v]) => u + v < n).map(([u, v]) => [1 - (u + v) / n, u / n, v / n]);
const SPREADS = Array.from({ length: 41 }, (_, n) => spread(n));

/** Leaves out the faces nothing can see: under the slab, and where one solid is sunk into another. */
function visibleOnly(geometries, whole) {
  const faces = geometries.map(({ attributes: { position } }) => Array.from({ length: position.count / 3 }, (_, i) =>
    new THREE.Triangle(...[0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, i * 3 + k)))));
  // The largest first: walls and slopes block most rays, so few of the rest are tried.
  const all = faces.flat().map(face => [face.getArea(), face]).sort((a, b) => b[0] - a[0]).map(([, face]) => face), origin = new THREE.Vector3(), normal = new THREE.Vector3();
  // A corner and the two edges from it, nine numbers a face: this loop is nearly all the work.
  const solid = Float64Array.from(all.flatMap(({ a, b, c }) => [a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z]));
  const blocks = (i, d) => {
    const ux = solid[i + 3], uy = solid[i + 4], uz = solid[i + 5], vx = solid[i + 6], vy = solid[i + 7], vz = solid[i + 8];
    const px = d.y * vz - d.z * vy, py = d.z * vx - d.x * vz, pz = d.x * vy - d.y * vx;
    const det = ux * px + uy * py + uz * pz;
    if (Math.abs(det) < 1e-12) return false;
    const tx = origin.x - solid[i], ty = origin.y - solid[i + 1], tz = origin.z - solid[i + 2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) return false;
    const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
    const v = (d.x * qx + d.y * qy + d.z * qz) / det;
    return v >= 0 && u + v <= 1 && (vx * qx + vy * qy + vz * qz) / det >= 0;
  };
  let last = 0; // the face that blocked the ray before often blocks the next
  const escapes = direction => {
    if (blocks(last, direction)) return false;
    for (let i = 0; i < solid.length; i += 9) if (blocks(i, direction)) { last = i; return false; }
    return true;
  };
  const seen = face => {
    if (face.getArea() < 1e-7) return false;
    face.getNormal(normal);
    if (normal.y < -0.99 && face.a.y < 1e-4) return false;
    // Close together, so that a long face showing only along an edge or in a corner still counts.
    const longest = Math.max(face.a.distanceTo(face.b), face.b.distanceTo(face.c), face.c.distanceTo(face.a));
    return SPREADS[Math.min(40, Math.max(3, Math.ceil(longest / 0.3)))].some(([a, b, c]) => {
      origin.set(0, 0, 0).addScaledVector(face.a, a).addScaledVector(face.b, b).addScaledVector(face.c, c).addScaledVector(normal, 1e-4);
      return DIRECTIONS.some(direction => direction.y > -0.3 && direction.dot(normal) > 0.05 && escapes(direction));
    });
  };
  return geometries.map((geometry, g) => {
    const kept = faces[g].flatMap((face, i) => whole[g] || seen(face) ? [i * 3, i * 3 + 1, i * 3 + 2] : []);
    return kept.length ? geometry.setIndex(kept).toNonIndexed() : null;
  });
}

/** Lays a picture flat on every face, upright, at the same size everywhere. */
function layPicture(geometry, [width, height]) {
  const { position } = geometry.attributes, uv = new Float32Array(position.count * 2);
  const corners = [0, 1, 2].map(() => new THREE.Vector3()), n = new THREE.Vector3(), up = new THREE.Vector3(), across = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 3) {
    corners.forEach((corner, k) => corner.fromBufferAttribute(position, i + k));
    new THREE.Triangle(...corners).getNormal(n);
    up.set(0, 1, 0).addScaledVector(n, -n.y);
    if (up.lengthSq() < 1e-4) up.set(0, 0, 1);
    across.crossVectors(up.normalize(), n);
    // glTF pictures start at the top.
    corners.forEach((corner, k) => uv.set([corner.dot(across) / width, -corner.dot(up) / height], (i + k) * 2));
  }
  return geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Puts the pictures into the GLB; three.js needs a browser to do so itself. */
function withPictures(glb, pictures) {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  let bin = glb.subarray(28 + jsonLength, 28 + jsonLength + json.buffers[0].byteLength);
  const pad = (bytes, fill) => Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4, fill)]);
  json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  json.images = []; json.textures = [];
  for (const [name, bytes] of pictures) {
    bin = pad(bin, 0);
    json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: bytes.length });
    bin = Buffer.concat([bin, bytes]);
    json.images.push({ name, mimeType: 'image/png', bufferView: json.bufferViews.length - 1 });
    json.textures.push({ sampler: 0, source: json.images.length - 1 });
    json.materials.find(material => material.name === name).pbrMetallicRoughness.baseColorTexture = { index: json.textures.length - 1 };
  }
  bin = pad(bin, 0);
  json.buffers[0].byteLength = bin.length;
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20), head = Buffer.alloc(20), binHead = Buffer.alloc(8);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8);
  head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
  binHead.writeUInt32LE(bin.length, 0); binHead.write('BIN\0', 4);
  return Buffer.concat([head, text, binHead, bin]);
}

/**
 * Builds `<file>.glb` from `<file>.pipe`. `surfaces` maps Bob's material names to what they are made of:
 * `tile` is how much wall one picture covers, `draw` draws it, `emissive` and `emissiveIntensity` make it glow.
 * `topOnly` leaves out the faces that look down, as for slates.
 * `whole` names the parts that keep every face: the shell of a building open to view, whose hidden inner faces are
 * what casts its shadow.
 * The meshes are named `<prefix>-<surface>`. `models` is the folder of the pipe and the GLB.
 */
export async function buildFromPipe({ file, name, prefix, surfaces, whole = [], models = MODELS }) {
  const work = await mkdtemp(path.join(os.tmpdir(), `${name}-`));
  try {
    const raw = path.join(work, `${file}.glb`);
    execFileSync('bob', ['eval', '-q', '--scene', '--out', raw, path.join(models, `${file}.pipe`)], { stdio: ['inherit', 'inherit', 'ignore'] });
    const bytes = await readFile(raw);
    const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    scene.updateMatrixWorld(true);
    const names = [], pieces = [], parts = [];
    scene.traverse(node => {
      if (!node.isMesh) return;
      const surface = node.material.name, tape = TAPE[surface];
      if (!tape && !surfaces[surface]) throw new Error(`${node.name} has the unknown material "${surface}"`);
      const geometry = painted(node);
      if (tape) {
        const [axis, side] = tape, { normal } = geometry.attributes, outer = [];
        for (let i = 0; i < normal.count; i += 3) if (normal[axis](i) * side > 0.9) outer.push(i, i + 1, i + 2);
        geometry.setIndex(outer);
      }
      // Far away the underside of the slates would be gathered into the slope, and darken it.
      if (surface === 'slate' || surfaces[surface]?.topOnly) {
        const { normal } = geometry.attributes, upper = [];
        for (let i = 0; i < normal.count; i += 3) if (normal.getY(i) > -0.1) upper.push(i, i + 1, i + 2);
        geometry.setIndex(upper);
      }
      names.push(tape ? 'trim' : surface);
      parts.push(node.name);
      pieces.push(geometry.index ? geometry.toNonIndexed() : geometry);
    });
    for (const part of whole) if (!parts.includes(part)) throw new Error(`No part is named "${part}"`);
    const visible = visibleOnly(pieces, parts.map(part => whole.includes(part)));
    const group = new THREE.Group();
    group.name = name;
    const pictures = [];
    let triangles = 0;
    for (const [surface, { roughness, metalness, tile, draw, topOnly, ...glow }] of Object.entries(surfaces)) {
      let geometry = mergeGeometries(visible.filter((piece, i) => piece && names[i] === surface));
      const count = geometry.attributes.position.count / 3;
      triangles += count;
      console.log(`  ${surface}: ${count}`);
      if (tile) { layPicture(geometry, tile); pictures.push([surface, draw()]); }
      geometry = mergeVertices(geometry, 1e-5);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: surface, vertexColors: true, roughness, metalness, ...glow }));
      mesh.name = `${prefix}-${surface}`;
      group.add(mesh);
    }
    const glb = withPictures(Buffer.from(await new GLTFExporter().parseAsync(group, { binary: true })), pictures);
    await writeFile(path.join(models, `${file}.glb`), glb);
    const { min, max } = new THREE.Box3().setFromObject(group, true);
    console.log(`${file}: ${group.children.length} meshes, ${triangles} triangles, ${glb.length} bytes, ${[min, max].map(v => v.toArray().map(n => n.toFixed(3)).join(' ')).join(' to ')}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
