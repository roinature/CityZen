// Builds client/public/models/chickens/chickens.glb from a 3DS file that holds a rooster, two hens and a chick
// welded into one untextured mesh. Each bird becomes its own mesh (hen, rooster, chick): facing +X, standing on
// Y=0, centred, and one unit long. The source has no rig and its texture images are missing, so the script paints
// vertex colours by body region and bakes the poses the game instances: the base shape is the standing bird,
// followed by eight equally spaced walk frames and one pecking pose (the layout the dairy cow uses).
//
// node scripts/build-chickens.mjs [source.3ds]   (default: client/assets-src/chickens.3ds, not in Git)
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const source = process.argv[2] ?? fileURLToPath(new URL('../client/assets-src/chickens.3ds', import.meta.url));
const directory = new URL('../client/public/models/chickens/', import.meta.url);
const WALK_FRAMES = 8;

const WHITE = '#f4efe2', RED = '#c2332b', BEAK = '#dba43a', LEG = '#d59a35', DOWN = '#f1cf5c';
const RUSSET = '#8f4a2a', TAIL = '#27332f', HACKLE = '#d49a45';
/** 0 at `from`, 1 at `to`, eased; `from` may be the larger. */
const smooth = (from, to, v) => from < to ? THREE.MathUtils.smoothstep(v, from, to) : 1 - THREE.MathUtils.smoothstep(v, to, from);
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

// Measurements are in body lengths, in the built bird's axes (X forward, Y up, Z to its right).
//   triangles  picks the bird out of the source mesh
//   hip        where the legs meet the body; foot is the top of the toes
//   neck, head the neck's base and the middle of the head: the neck bends between them
//   swing      how far a leg swings each way when walking; tip and bow pitch the body and bend the neck to peck
//   paint      the colour of a point on the standing bird, given how far up the neck it is (0 to 1)
const BIRDS = [
  {
    name: 'hen', triangles: 1492, hip: 0.2, foot: 0.04, neck: [0.25, 0.55], head: [0.42, 0.67],
    swing: 0.6, tip: 0.5, bow: 0.9,
    paint: ({ x, y, z }) => y < 0.165 ? LEG
      : x > 0.455 && y < 0.685 ? BEAK
        : x > 0.36 && Math.abs(z) < 0.036 && (y > 0.7 || (y < 0.635 && y > 0.57 && x > 0.385)) ? RED
          : WHITE,
  },
  {
    name: 'rooster', triangles: 1688, hip: 0.19, foot: 0.04, neck: [0.3, 0.6], head: [0.42, 0.93],
    swing: 0.6, tip: 0.6, bow: 1.1,
    paint: ({ x, y, z }, neck) => y < 0.15 ? LEG
      : x > 0.46 && y > 0.912 && y < 0.94 ? BEAK
        : Math.abs(z) < 0.04 && (y > 0.945 || (x > 0.42 && y > 0.79 && y < 0.912 && Math.abs(z) < 0.03)) ? RED
          : mix(mix(RUSSET, TAIL, smooth(-0.05, -0.2, x)), HACKLE, smooth(0.15, 0.6, neck)),
  },
  {
    name: 'chick', triangles: 556, hip: 0.17, foot: 0.04, neck: [0.15, 0.6], head: [0.38, 0.7],
    swing: 0.6, tip: 0.5, bow: 0.6,
    paint: ({ x, y }) => y < 0.14 ? LEG : x > 0.43 && y < 0.62 ? BEAK : DOWN,
  },
];

// --- Read the 3DS triangle mesh ---------------------------------------------------------------------------------
const file = await fs.readFile(source);
function chunks(start, end, id) {
  const found = [];
  for (let at = start; at + 6 <= end; at += file.readUInt32LE(at + 2)) {
    if (file.readUInt16LE(at) === id) found.push([at + 6, at + file.readUInt32LE(at + 2)]);
  }
  return found;
}
const points = [];
const corners = [];
const [main] = chunks(0, file.length, 0x4d4d);
const [editor] = chunks(...main, 0x3d3d);
for (const [start, end] of chunks(...editor, 0x4000)) {
  const [mesh] = chunks(file.indexOf(0, start) + 1, end, 0x4100);
  const [vertices] = mesh ? chunks(...mesh, 0x4110) : [];
  const [faces] = mesh ? chunks(...mesh, 0x4120) : [];
  if (!vertices || !faces) continue;
  const first = points.length;
  for (let i = 0; i < file.readUInt16LE(vertices[0]); i++) {
    const at = vertices[0] + 2 + 12 * i;
    points.push(new THREE.Vector3(file.readFloatLE(at), file.readFloatLE(at + 4), file.readFloatLE(at + 8)));
  }
  for (let i = 0; i < file.readUInt16LE(faces[0]); i++) {
    for (let j = 0; j < 3; j++) corners.push(first + file.readUInt16LE(faces[0] + 2 + 8 * i + 2 * j));
  }
}
assert.ok(corners.length, `${source} holds no triangles`);

// Weld the seams the texture mapping split, then separate the birds: each is one connected piece.
const welded = new Map();
const weld = points.map(p => {
  const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
  if (!welded.has(key)) welded.set(key, welded.size);
  return welded.get(key);
});
const spots = [];
points.forEach((p, i) => { spots[weld[i]] = p; });
const parent = spots.map((_, i) => i);
const root = a => {
  while (parent[a] !== a) a = parent[a] = parent[parent[a]];
  return a;
};
for (let i = 0; i < corners.length; i += 3) {
  const a = root(weld[corners[i]]);
  parent[root(weld[corners[i + 1]])] = a;
  parent[root(weld[corners[i + 2]])] = a;
}
const pieces = new Map();
for (let i = 0; i < corners.length; i += 3) {
  const piece = root(weld[corners[i]]);
  if (!pieces.has(piece)) pieces.set(piece, []);
  pieces.get(piece).push(weld[corners[i]], weld[corners[i + 1]], weld[corners[i + 2]]);
}

// --- Pose a bird ------------------------------------------------------------------------------------------------
function turn(p, pivot, angle) {
  const dx = p.x - pivot.x, dy = p.y - pivot.y;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  p.x = pivot.x + dx * cos - dy * sin;
  p.y = pivot.y + dx * sin + dy * cos;
  return p;
}

function build(bird) {
  const triangles = [...pieces.values()].find(piece => piece.length === bird.triangles * 3);
  assert.ok(triangles, `${bird.name}: no piece of ${bird.triangles} triangles in ${source}`);
  const ids = [...new Set(triangles)];
  const local = new Map(ids.map((id, i) => [id, i]));
  // The source is Z up and the birds face -Y.
  const rest = ids.map(id => new THREE.Vector3(-spots[id].y, spots[id].z, -spots[id].x));
  const bounds = new THREE.Box3().setFromPoints(rest);
  const centre = bounds.getCenter(new THREE.Vector3());
  const scale = 1 / (bounds.max.x - bounds.min.x);
  for (const p of rest) p.set((p.x - centre.x) * scale, (p.y - bounds.min.y) * scale, (p.z - centre.z) * scale);
  const index = triangles.map(id => local.get(id));
  let volume = 0;
  for (let i = 0; i < index.length; i += 3) {
    volume += rest[index[i]].dot(new THREE.Vector3().crossVectors(rest[index[i + 1]], rest[index[i + 2]]));
  }
  if (volume < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];

  const blend = 0.04;
  const shins = rest.filter(p => p.y > bird.foot && p.y < bird.hip - blend);
  const hip = new THREE.Vector2(shins.reduce((sum, p) => sum + p.x, 0) / shins.length, bird.hip);
  const ankle = new THREE.Vector2(hip.x, bird.foot);
  const neck = new THREE.Vector2(...bird.neck);
  const along = new THREE.Vector2(...bird.head).sub(neck);
  /** 1 on a leg, 0 on the body. */
  const legWeight = p => 1 - smooth(bird.hip - blend, bird.hip, p.y);
  /** 0 at the base of the neck, rising to 1 at the head. */
  const neckWeight = p => smooth(0.1, 0.9, ((p.x - neck.x) * along.x + (p.y - neck.y) * along.y) / along.lengthSq())
    * (1 - legWeight(p));

  const swingLeg = (p, angle, lift) => {
    const weight = legWeight(p);
    if (!weight) return;
    // The toes stay level: they follow the ankle without turning.
    const foot = 1 - smooth(bird.foot, bird.foot + 0.04, p.y);
    const swung = turn(p.clone(), hip, angle * weight);
    const carried = turn(new THREE.Vector3(ankle.x, ankle.y, 0), hip, angle).sub(new THREE.Vector3(ankle.x, ankle.y, 0)).add(p);
    p.x = THREE.MathUtils.lerp(swung.x, carried.x, foot);
    p.y = THREE.MathUtils.lerp(swung.y, carried.y, foot) + lift * weight;
  };
  const walk = frame => rest.map(q => {
    const p = q.clone();
    const phase = 2 * Math.PI * frame / WALK_FRAMES;
    const side = Math.sign(p.z) || 1;
    // A leg is lifted while it swings forward and planted while it pushes back.
    swingLeg(p, bird.swing * Math.sin(phase) * side, 0.035 * Math.max(0, Math.cos(phase) * side));
    const body = 1 - legWeight(q);
    p.y += 0.012 * Math.cos(2 * phase) * body;
    // The head is thrust forward once a step.
    p.x += 0.045 * Math.sin(2 * phase) * neckWeight(q);
    return p;
  });
  const peck = () => {
    const bent = turn(new THREE.Vector3(neck.x, neck.y, 0), hip, -bird.tip);
    return rest.map(q => {
      const p = turn(q.clone(), hip, -bird.tip * (1 - legWeight(q)));
      turn(p, bent, -bird.bow * neckWeight(q));
      p.y = Math.max(p.y, Math.min(q.y, 0.012));
      return p;
    });
  };
  const poses = [...Array.from({ length: WALK_FRAMES }, (_, frame) => walk(frame)), peck()];

  const flat = list => new Float32Array(list.flatMap(p => [p.x, p.y, p.z]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(flat(rest), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const tint = new THREE.Color();
  const color = new Float32Array(rest.flatMap(p => tint.set(bird.paint(p, neckWeight(p))).toArray()));
  for (const pose of poses) assert.ok(pose.every(p => p.y > -0.02), `${bird.name}: a pose sinks into the ground`);
  return {
    name: bird.name, position: flat(rest), normal: geometry.getAttribute('normal').array, color,
    index: new Uint16Array(index), targets: poses.map(pose => flat(pose.map((p, i) => p.sub(rest[i])))),
    size: new THREE.Box3().setFromPoints(rest).getSize(new THREE.Vector3()),
  };
}

// --- Write one GLB: a mesh for each bird, sharing one untextured material ---------------------------------------
const buffers = [];
let bytes = 0;
const bufferViews = [], accessors = [];
function accessor(array, type, target) {
  const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const padded = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]);
  bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: data.length, ...(target && { target }) });
  buffers.push(padded);
  bytes += padded.length;
  const entry = { bufferView: bufferViews.length - 1, componentType: array instanceof Uint16Array ? 5123 : 5126, count: array.length / (type === 'SCALAR' ? 1 : 3), type };
  if (type === 'VEC3') {
    entry.min = [0, 1, 2].map(k => array.reduce((min, v, i) => i % 3 === k ? Math.min(min, v) : min, Infinity));
    entry.max = [0, 1, 2].map(k => array.reduce((max, v, i) => i % 3 === k ? Math.max(max, v) : max, -Infinity));
  }
  accessors.push(entry);
  return accessors.length - 1;
}
const birds = BIRDS.map(build);
const meshes = birds.map(bird => ({
  name: bird.name,
  weights: bird.targets.map(() => 0),
  primitives: [{
    attributes: {
      POSITION: accessor(bird.position, 'VEC3', 34962),
      NORMAL: accessor(bird.normal, 'VEC3', 34962),
      COLOR_0: accessor(bird.color, 'VEC3', 34962),
    },
    targets: bird.targets.map(target => ({ POSITION: accessor(target, 'VEC3') })),
    indices: accessor(bird.index, 'SCALAR', 34963),
    material: 0,
  }],
}));
const json = Buffer.from(JSON.stringify({
  asset: { version: '2.0', generator: 'CityZen scripts/build-chickens.mjs' },
  scene: 0,
  scenes: [{ nodes: meshes.map((_, i) => i) }],
  nodes: meshes.map((mesh, i) => ({ name: mesh.name, mesh: i })),
  meshes, accessors, bufferViews,
  materials: [{ name: 'chicken', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 } }],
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
const glb = Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(bytes, 0x004e4942), ...buffers]);
await fs.mkdir(directory, { recursive: true });
await fs.writeFile(new URL('chickens.glb', directory), glb);
console.log(JSON.stringify({
  bytes: glb.length,
  meshes: birds.map(bird => ({
    mesh: bird.name, triangles: bird.index.length / 3, vertices: bird.position.length / 3,
    size: bird.size.toArray().map(v => +v.toFixed(3)),
  })),
}, null, 2));
