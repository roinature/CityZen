// Cuts the city wall kits of the era packs from Tripo models (see scripts/lib/tripoWalls.mjs).
// node scripts/build-wall-kits.mjs /path/to/walls
// Each cart has to stand alone, so eras that share a kit each get a copy.
//
// A kit is a GLB in cells with the meshes client/src/world/WallKit.ts reads: wall-0 to wall-7, each half a cell along
// +x; deck-0 to deck-7, their tops alone, for over wide roads; a tower; and, for most, a gate over one cell of road.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MeshoptDecoder } from 'meshoptimizer-1';
import { TRIPO_WALLS, WALL_KITS } from './lib/tripoWalls.mjs';

const source = process.argv[2];
if (!source) throw new Error('Provide the directory containing the source GLBs');
/** Where the deck over a wide road is cut: GATE_CLEARANCE in client/src/world/CityWalls.ts. */
const CLEARANCE = .46;
/** How far feet go into the ground, in cells. */
const FOOTING = .06;

/** A vertex is [x, y, z, nx, ny, nz, u, v], and a mesh is a flat list of them, three to a triangle. */
function readPart(file) {
  const data = readFileSync(file), length = data.readUInt32LE(12);
  const gltf = JSON.parse(data.subarray(20, 20 + length).toString()), binary = data.subarray(28 + length);
  const bytes = index => {
    const view = gltf.bufferViews[index], packed = view.extensions?.EXT_meshopt_compression;
    if (!packed) return binary.subarray(view.byteOffset, view.byteOffset + view.byteLength);
    const out = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, binary.subarray(packed.byteOffset, packed.byteOffset + packed.byteLength), packed.mode, packed.filter);
    return out;
  };
  const primitive = gltf.meshes[0].primitives[0];
  const floats = name => new Float32Array(bytes(gltf.accessors[primitive.attributes[name]].bufferView).buffer);
  const position = floats('POSITION'), normal = floats('NORMAL'), uv = floats('TEXCOORD_0');
  const index = new Uint32Array(bytes(gltf.accessors[primitive.indices].bufferView).buffer);
  const vertices = Array.from(index, i => [...position.subarray(i * 3, i * 3 + 3), ...normal.subarray(i * 3, i * 3 + 3), ...uv.subarray(i * 2, i * 2 + 2)]);
  return { vertices, material: gltf.materials[0], textures: gltf.textures.map(t => t.extensions.EXT_texture_webp.source), images: gltf.images.map(i => bytes(i.bufferView)) };
}

/** Shades a mesh by its own shape: a normal kept from finer detail that is gone shows as a dark streak. */
function reshaded(vertices, crease = Math.cos(Math.PI / 4)) {
  const at = v => v.slice(0, 3).map(n => Math.round(n * 2e4)).join(), around = new Map(), faces = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const [a, b, c] = vertices.slice(i, i + 3), p = [0, 1, 2].map(k => b[k] - a[k]), q = [0, 1, 2].map(k => c[k] - a[k]);
    // As long as the face is large, so that large faces count for more.
    const face = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    faces.push(face);
    for (const v of new Set([a, b, c].map(at))) around.set(v, [...around.get(v) ?? [], face]);
  }
  return vertices.map((v, i) => {
    const face = faces[Math.floor(i / 3)], size = Math.hypot(...face), sum = [0, 0, 0];
    for (const other of around.get(at(v))) {
      const dot = face.reduce((n, f, k) => n + f * other[k], 0);
      if (dot >= crease * size * Math.hypot(...other)) other.forEach((n, k) => { sum[k] += n; });
    }
    const length = Math.hypot(...sum);
    return length ? [...v.slice(0, 3), ...sum.map(n => n / length), ...v.slice(6)] : v;
  });
}

/** What lies on one side of a plane: `side` 1 keeps what is over `at` along the axis, -1 what is under. */
function clip(vertices, axis, at, side) {
  const out = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const corners = vertices.slice(i, i + 3), kept = [];
    corners.forEach((a, k) => {
      const b = corners[(k + 1) % 3], da = (a[axis] - at) * side, db = (b[axis] - at) * side;
      if (da >= 0) kept.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
        const cut = a.map((v, j) => v + (b[j] - v) * da / (da - db));
        cut[axis] = at;
        kept.push(cut);
      }
    });
    for (let k = 2; k < kept.length; k++) out.push(kept[0], kept[k - 1], kept[k]);
  }
  return out;
}

const mapped = (vertices, fn) => vertices.map(v => {
  const [x, y, z, a, b, c] = fn(v), length = Math.hypot(a, b, c) || 1;
  return [x, y, z, a / length, b / length, c / length, v[6], v[7]];
});
const scaled = (vertices, sx, sy, sz) => mapped(vertices, ([x, y, z, a, b, c]) => [x * sx, y * sy, z * sz, a / sx, b / sy, c / sz]);
const moved = (vertices, dx) => mapped(vertices, ([x, ...rest]) => [x + dx, ...rest]);
/** Back to front along x, with the triangles turned to face outwards again. */
function mirrored(vertices) {
  const turned = mapped(vertices, ([x, y, z, a, b, c]) => [-x, y, z, -a, b, c]);
  for (let i = 0; i < turned.length; i += 3) [turned[i + 1], turned[i + 2]] = [turned[i + 2], turned[i + 1]];
  return turned;
}
/** Leaves out the underside, and sinks the foot a little so that none shows daylight on a slope. */
function footed(vertices) {
  const out = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const corners = vertices.slice(i, i + 3);
    if (corners.every(v => v[1] < .012)) continue;
    out.push(...corners.map(v => v[1] < .012 ? [v[0], -FOOTING, ...v.slice(2)] : v));
  }
  return out;
}

/** Closes what was cut off at its foot with a plain face, in the colour of the stone at the cut. */
function underside(vertices) {
  const edge = vertices.filter(v => v[1] === CLEARANCE), z = edge.map(v => v[2]), [u, v] = edge[0].slice(6);
  const at = (x, z, du, dv) => [x, CLEARANCE, z, 0, -1, 0, u + du, v + dv], low = Math.min(...z), high = Math.max(...z), d = .002;
  const [a, b, c, e] = [at(0, low, 0, 0), at(.5, low, d, 0), at(.5, high, d, d), at(0, high, 0, d)];
  return [...vertices, a, b, c, a, c, e];
}

/** The front of a mesh, and the same again in place of its back. */
function frontTwice(vertices) {
  const front = clip(vertices, 2, 0, 1), back = mapped(front, ([x, y, z, a, b, c]) => [x, y, -z, a, b, -c]);
  for (let i = 0; i < back.length; i += 3) [back[i + 1], back[i + 2]] = [back[i + 2], back[i + 1]];
  return [...front, ...back];
}

function wallMeshes({ run: [from, to], height, depth, middle = 0, twoFaced, lens: [thick, fall] = [1, 0] }, source) {
  const straight = mapped(source, ([x, y, z, a, b, c]) => {
    // The faces turn as the bulge goes, so that they meet their reflections without a crease.
    const left = thick - fall * x * x, even = thick / left;
    return [x, y, (z - middle) * even, a - c * (z - middle) * 2 * fall * x / left, b, c / even];
  });
  const vertices = twoFaced ? frontTwice(straight) : straight;
  const meshes = {}, half = (to - from) / 4;
  for (let i = 0; i < 4; i++) {
    const at = from + i * half;
    const piece = scaled(moved(clip(clip(vertices, 0, at, 1), 0, at + half, -1), -at), .5 / half, height, depth);
    // Two cells of it and then the same two back to front, so that every joint meets its own reflection.
    for (const [k, half] of [[i, piece], [7 - i, moved(mirrored(piece), .5)]]) {
      meshes[`wall-${k}`] = footed(half);
      meshes[`deck-${k}`] = underside(clip(half, 1, CLEARANCE, 1));
    }
  }
  return meshes;
}

function towerMesh({ width, scale, height = scale, across = scale, right = false, twoFaced }, source) {
  const sided = twoFaced ? frontTwice(source) : source, vertices = right ? mirrored(sided) : sided;
  const end = Math.min(...vertices.map(v => v[0]));
  const left = scaled(moved(clip(vertices, 0, end + width, -1), -(end + width)), across, height, scale);
  return footed([...left, ...mirrored(left)]);
}

/** Upright blocks side by side, each from just above the underside of the arch there, or from the ground beside it. */
function coreMesh({ half, jamb, top, depth: [back, front], jambFront, colour }, vertices) {
  const near = v => Math.hypot(v[0] - colour[0], v[1] - colour[1]) - v[2] * .2;
  const [u, v] = vertices.reduce((best, next) => near(next) < near(best) ? next : best).slice(6), out = [], columns = 16;
  const arch = x => Math.min(...vertices.filter(p => Math.abs(p[0] - x) < .006 && p[2] > back && p[2] < front && p[1] > .12).map(p => p[1])) + .006;
  const quad = (...corners) => {
    const [a, b, , d] = corners, [p, q] = [b, d].map(c => c.map((n, k) => n - a[k]));
    const normal = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], length = Math.hypot(...normal) || 1;
    const placed = corners.map((c, k) => [...c, ...normal.map(n => n / length), u + (k & 1) * .001, v + (k >> 1) * .001]);
    for (const k of [0, 1, 2, 0, 2, 3]) out.push(placed[k]);
  };
  const block = (x0, x1, y0, y1, front) => {
    quad([x0, y0, front], [x1, y1, front], [x1, top, front], [x0, top, front]);
    quad([x1, y1, back], [x0, y0, back], [x0, top, back], [x1, top, back]);
    quad([x0, y0, back], [x1, y1, back], [x1, y1, front], [x0, y0, front]);
    quad([x0, top, front], [x1, top, front], [x1, top, back], [x0, top, back]);
    quad([x1, y1, front], [x1, y1, back], [x1, top, back], [x1, top, front]);
    quad([x0, y0, back], [x0, y0, front], [x0, top, front], [x0, top, back]);
  };
  const edges = Array.from({ length: columns + 1 }, (_, i) => (i / columns * 2 - 1) * jamb);
  // The ends stand over the jambs, where the lowest stone is not the arch's.
  const feet = edges.map(x => arch(Math.sign(x) * Math.min(Math.abs(x), jamb - .008)));
  for (let i = 0; i < columns; i++) block(edges[i], edges[i + 1], feet[i], feet[i + 1], front);
  block(-half, -jamb, 0, 0, jambFront);
  block(jamb, half, 0, 0, jambFront);
  return out;
}

function gateMesh({ opening, across, along, height, depth, ends = Infinity, middle = 0, core }, source) {
  const vertices = clip(clip(mapped(source, ([x, y, z, ...normal]) => [x, y, z - middle, ...normal]), 0, -ends, 1), 0, ends, -1);
  if (core) vertices.push(...coreMesh(core, vertices));
  // Only what is between the jambs is widened; cut there first, so that no triangle is bent.
  const wide = opening * across, pieces = [
    scaled(moved(clip(vertices, 0, -opening, -1), opening), along, height, depth), scaled(clip(clip(vertices, 0, -opening, 1), 0, opening, -1), across, height, depth),
    scaled(moved(clip(vertices, 0, opening, 1), -opening), along, height, depth)];
  return footed([...moved(pieces[0], -wide), ...pieces[1], ...moved(pieces[2], wide)]);
}

function writeKit(file, parts, meshes) {
  const chunks = [], bufferViews = [], accessors = [];
  let offset = 0;
  const view = (bytes, target) => {
    const padded = Buffer.alloc(Math.ceil(bytes.byteLength / 4) * 4);
    padded.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, ...(target && { target }) });
    chunks.push(padded); offset += padded.length;
    return bufferViews.length - 1;
  };
  const accessor = (array, type, componentType, target, extra) => accessors.push({ bufferView: view(array, target), componentType, type,
    count: array.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type], ...extra }) - 1;
  const gltf = { asset: { version: '2.0', generator: 'CityZen build-wall-kits' }, extensionsUsed: ['EXT_texture_webp'], extensionsRequired: ['EXT_texture_webp'],
    scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: meshes.map(({ name }, mesh) => ({ name, mesh })), meshes: [],
    materials: [], textures: [], images: [], samplers: [{ magFilter: 9729, minFilter: 9987 }] };
  for (const { material, textures, images, open } of parts) {
    const first = gltf.textures.length, firstImage = gltf.images.length;
    images.forEach(bytes => gltf.images.push({ bufferView: view(bytes), mimeType: 'image/webp' }));
    textures.forEach(image => gltf.textures.push({ sampler: 0, extensions: { EXT_texture_webp: { source: firstImage + image } } }));
    // Every piece is closed or meets the next, so only its outside is drawn; but one with cracks shows its inside, not the sky.
    gltf.materials.push(JSON.parse(JSON.stringify({ ...material, doubleSided: Boolean(open) }), (key, value) => key === 'index' ? value + first : value));
  }
  let triangles = 0;
  for (const { name, part, vertices } of meshes) {
    const places = new Map(), unique = [], index = [];
    for (const v of vertices) {
      const key = v.map(n => Math.round(n * 1e5)).join();
      if (!places.has(key)) { places.set(key, unique.length); unique.push(v); }
      index.push(places.get(key));
    }
    const kept = index.flatMap((_, i) => i % 3 || new Set(index.slice(i, i + 3)).size < 3 ? [] : index.slice(i, i + 3));
    triangles += kept.length / 3;
    const take = (from, to) => Float32Array.from(unique.flatMap(v => v.slice(from, to)));
    const bound = pick => [0, 1, 2].map(k => unique.reduce((m, v) => pick(m, Math.fround(v[k])), pick === Math.min ? Infinity : -Infinity));
    gltf.meshes.push({ name, primitives: [{ material: part, attributes: {
      POSITION: accessor(take(0, 3), 'VEC3', 5126, 34962, { min: bound(Math.min), max: bound(Math.max) }),
      NORMAL: accessor(take(3, 6), 'VEC3', 5126, 34962), TEXCOORD_0: accessor(take(6, 8), 'VEC2', 5126, 34962),
    }, indices: accessor(Uint16Array.from(kept), 'SCALAR', 5123, 34963) }] });
    const p = accessors[gltf.meshes.at(-1).primitives[0].attributes.POSITION];
    console.log(`  ${name}: ${kept.length / 3} triangles, ${p.min.map((v, k) => `${v.toFixed(2)}..${p.max[k].toFixed(2)}`).join(' x ')}`);
  }
  Object.assign(gltf, { accessors, bufferViews, buffers: [{ byteLength: offset }] });
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
  const header = Buffer.alloc(20), binary = Buffer.alloc(8);
  [0x46546c67, 2, 28 + json.length + offset, json.length, 0x4e4f534a].forEach((v, i) => header.writeUInt32LE(v, i * 4));
  binary.writeUInt32LE(offset, 0); binary.writeUInt32LE(0x004e4942, 4);
  writeFileSync(file, Buffer.concat([header, json, binary, ...chunks]));
  console.log(`${file}: ${triangles} triangles, ${(statSync(file).size / 1e6).toFixed(2)} MB`);
}

await MeshoptDecoder.ready;
const kitPart = id => {
  const part = readPart(join(work, id + '.glb'));
  return TRIPO_WALLS.find(wall => wall.id === id).reshade ? { ...part, vertices: reshaded(part.vertices) } : part;
};
const work = mkdtempSync(join(tmpdir(), 'cityzen-walls-'));
try {
  execFileSync(process.execPath, ['--max-old-space-size=8192', 'scripts/import-tripo-cars.mjs', resolve(source), ...TRIPO_WALLS.map(part => part.id)],
    { stdio: 'inherit', env: { ...process.env, OUT_DIR: work } });
  for (const { out, wall, tower, gate } of WALL_KITS) {
    const ids = [...new Set([wall.part, tower.part, ...(gate ? [gate.part] : [])])], parts = ids.map(id => ({ ...kitPart(id), open: id === gate?.part && gate.core }));
    const of = ({ part }) => parts[ids.indexOf(part)].vertices;
    const built = (spec, meshes) => Object.entries(meshes).map(([name, vertices]) => ({ name, vertices, part: ids.indexOf(spec.part) }));
    const kit = [...built(wall, wallMeshes(wall, of(wall))), ...built(tower, { tower: towerMesh(tower, of(tower)) }), ...(gate ? built(gate, { gate: gateMesh(gate, of(gate)) }) : [])];
    for (const pack of out) writeKit(`dlc/${pack}/models/city-wall.glb`, parts, kit);
  }
} finally {
  rmSync(work, { recursive: true });
}
