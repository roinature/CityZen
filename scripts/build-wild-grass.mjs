// Builds client/public/models/wild-grass/wild-grass.glb from a wild grass patch FBX.
// The source models every blade (thousands of triangles a patch, for a square metre of grass); the game
// scatters tufts over whole towns, so each patch is rebuilt as a few broad blades: one in `every` kept,
// redrawn as a tapered strip and widened to cover for the rest. Each tuft comes at two levels of detail.
// No texture: blades carry a dark-to-light vertex shade and the game tints them to its ground.
//
// node scripts/build-wild-grass.mjs [source.fbx]   (default: client/assets-src/wild-grass.fbx, not in Git)
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// FBXLoader asks the page for images and the window's size; neither is used here.
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) };
globalThis.window ??= { innerWidth: 1, innerHeight: 1 };
const THREE = await import('three');
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');

const source = process.argv[2] ?? fileURLToPath(new URL('../client/assets-src/wild-grass.fbx', import.meta.url));
const directory = new URL('../client/public/models/wild-grass/', import.meta.url);

/** Blades kept and cross-sections along each, by level of detail. Every triangle is written facing both ways. */
const LEVELS = [
  { name: 'near', blades: 36, rungs: [0, 0.3, 0.62], width: 2.6 },
  { name: 'far', blades: 12, rungs: [0, 0.55], width: 5 },
];
/** How dark a blade is at its foot; its tip is 1. */
const FOOT_SHADE = 0.55;
/** How far a blade's shading normal leans the way the blade does; the rest points up, as the ground's does. */
const NORMAL_LEAN = 0.45;

const warn = console.warn;
console.warn = () => {};
const file = await fs.readFile(source);
const scene = new FBXLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
console.warn = warn;
scene.updateMatrixWorld(true);

/** The loose pieces of a triangle soup, each one blade: lists of its corner positions. */
function blades(geometry) {
  const position = geometry.getAttribute('position');
  const corner = i => geometry.index?.getX(i) ?? i;
  const count = geometry.index?.count ?? position.count;
  const ids = new Map();
  const points = [];
  const welded = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, corner(i));
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, id = points.length);
      points.push(p);
    }
    welded[i] = id;
  }
  const parent = Int32Array.from(points, (_, i) => i);
  const find = a => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  for (let i = 0; i < count; i += 3) {
    const a = find(welded[i]);
    parent[find(welded[i + 1])] = a;
    parent[find(welded[i + 2])] = a;
  }
  const pieces = new Map();
  points.forEach((point, id) => {
    const root = find(id);
    if (!pieces.has(root)) pieces.set(root, []);
    pieces.get(root).push(point);
  });
  return [...pieces.values()];
}

/** A blade as its centre line and half width at each of `rungs` (0 foot to 1 tip), then its tip. */
function spine(points, rungs) {
  const low = Math.min(...points.map(p => p.y));
  const foot = points.filter(p => p.y <= low + 1e-4 + (Math.max(...points.map(q => q.y)) - low) * 0.08);
  const base = foot.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(foot.length);
  const tip = points.reduce((far, p) => p.distanceToSquared(base) > far.distanceToSquared(base) ? p : far, base);
  const reach = tip.distanceTo(base);
  // Across the blade: the way its foot is spread, flat on the ground.
  const across = new THREE.Vector3();
  let widest = 0;
  for (const a of foot) for (const b of foot) {
    const d = (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
    if (d > widest) {
      widest = d;
      across.set(a.x - b.x, 0, a.z - b.z);
    }
  }
  if (widest < 1e-10) across.set(tip.z - base.z, 0, base.x - tip.x);
  if (across.lengthSq() < 1e-10) across.set(1, 0, 0);
  across.normalize();
  const half = Math.max(Math.sqrt(widest) / 2, reach * 0.01);
  const sections = rungs.map(t => {
    if (t === 0) return { centre: base.clone(), half, t };
    // The blade's own points about this far along it, so the strip bends as the blade does.
    const near = points.filter(p => Math.abs(p.distanceTo(base) / reach - t) < 0.12);
    const centre = near.length
      ? near.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(near.length)
      : base.clone().lerp(tip, t);
    return { centre, half: half * (1 - t * 0.55), t };
  });
  return { sections, tip: tip.clone(), across, height: tip.y - low, base };
}

function tuft(points, level) {
  const all = blades(points).map(blade => spine(blade, level.rungs)).filter(blade => blade.height > 0);
  // One in every few, in the model's own order, which runs all over the patch: the tuft keeps its spread.
  const stride = all.length / level.blades;
  const kept = Array.from({ length: Math.min(level.blades, all.length) }, (_, i) => all[Math.floor(i * stride)]);
  const top = Math.max(...kept.map(blade => blade.tip.y));
  const position = [], normal = [], color = [], index = [];
  kept.forEach((blade, n) => {
    const first = position.length / 3;
    const lean = blade.tip.clone().sub(blade.base).setY(0);
    const facing = new THREE.Vector3(0, 1, 0).addScaledVector(lean.lengthSq() ? lean.normalize() : lean, NORMAL_LEAN).normalize();
    // Blades differ a little in shade, so a tuft isn't one flat green.
    const own = 0.9 + ((n * 0.618) % 1) * 0.2;
    const vertex = (p, t) => {
      position.push(p.x, p.y, p.z);
      normal.push(facing.x, facing.y, facing.z);
      const shade = Math.min(1, own * (FOOT_SHADE + (1 - FOOT_SHADE) * Math.min(1, Math.max(t, p.y / top))));
      color.push(shade, shade, shade);
    };
    for (const { centre, half, t } of blade.sections) {
      vertex(centre.clone().addScaledVector(blade.across, -half * level.width), t);
      vertex(centre.clone().addScaledVector(blade.across, half * level.width), t);
    }
    vertex(blade.tip, 1);
    const last = first + blade.sections.length * 2;
    const triangle = (a, b, c) => index.push(a, b, c, a, c, b);
    for (let s = 0; s + 1 < blade.sections.length; s++) {
      const a = first + s * 2;
      triangle(a, a + 1, a + 2);
      triangle(a + 1, a + 3, a + 2);
    }
    triangle(last - 2, last - 1, last);
  });
  return { position, normal, color, index };
}

const patches = [];
scene.traverse(object => {
  if (!object.isMesh || !object.geometry.getAttribute('normal')) return;
  // Centimetres to metres, standing on the origin.
  const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld).scale(0.01, 0.01, 0.01);
  geometry.computeBoundingBox();
  const centre = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-centre.x, -geometry.boundingBox.min.y, -centre.z);
  patches.push({ name: object.name, geometry });
});
assert.ok(patches.length, `${source} holds no grass meshes`);
patches.sort((a, b) => a.name.localeCompare(b.name));

// One GLB: a mesh for each tuft at each level, named tuft-<n>-<level>, sharing one untextured material.
const chunks = [];
let bytes = 0;
const bufferViews = [], accessors = [], meshes = [], nodes = [];
const summary = [];
function accessor(array, type, target, bounds = false) {
  const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const padded = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]);
  bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: data.length, target });
  chunks.push(padded);
  bytes += padded.length;
  const size = { SCALAR: 1, VEC3: 3 }[type];
  const entry = { bufferView: bufferViews.length - 1, componentType: array instanceof Uint16Array ? 5123 : 5126, count: array.length / size, type };
  if (bounds) {
    entry.min = [0, 1, 2].map(k => Math.min(...array.filter((_, i) => i % 3 === k)));
    entry.max = [0, 1, 2].map(k => Math.max(...array.filter((_, i) => i % 3 === k)));
  }
  accessors.push(entry);
  return accessors.length - 1;
}
patches.forEach((patch, n) => {
  const size = patch.geometry.boundingBox.getSize(new THREE.Vector3());
  for (const level of LEVELS) {
    const built = tuft(patch.geometry, level);
    const triangles = built.index.length / 3;
    assert.ok(triangles > 0 && triangles <= 400, `${patch.name} ${level.name}: ${triangles} triangles`);
    assert.ok(Math.min(...built.position.filter((_, i) => i % 3 === 1)) > -0.01, `${patch.name} ${level.name}: stands on the ground`);
    meshes.push({
      name: `tuft-${n + 1}-${level.name}`,
      primitives: [{
        attributes: {
          POSITION: accessor(new Float32Array(built.position), 'VEC3', 34962, true),
          NORMAL: accessor(new Float32Array(built.normal), 'VEC3', 34962),
          COLOR_0: accessor(new Float32Array(built.color), 'VEC3', 34962),
        },
        indices: accessor(new Uint16Array(built.index), 'SCALAR', 34963),
        material: 0,
      }],
    });
    nodes.push({ name: `tuft-${n + 1}-${level.name}`, mesh: meshes.length - 1 });
    summary.push({ mesh: `tuft-${n + 1}-${level.name}`, source: patch.name, triangles, metres: size.toArray().map(v => +v.toFixed(3)) });
  }
});
const json = Buffer.from(JSON.stringify({
  asset: { version: '2.0', generator: 'CityZen scripts/build-wild-grass.mjs' },
  scene: 0,
  scenes: [{ nodes: nodes.map((_, i) => i) }],
  nodes, meshes, accessors, bufferViews,
  materials: [{ name: 'wild-grass', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 } }],
  buffers: [{ byteLength: bytes }],
}));
const jsonChunk = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bytes, 8);
const chunkHeader = (length, type) => {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(length, 0);
  head.writeUInt32LE(type, 4);
  return head;
};
const glb = Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(bytes, 0x004e4942), ...chunks]);
await fs.mkdir(directory, { recursive: true });
await fs.writeFile(new URL('wild-grass.glb', directory), glb);
console.log(JSON.stringify({ bytes: glb.length, meshes: summary }, null, 2));
