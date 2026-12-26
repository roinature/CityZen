// Builds models/ak-74/ak-74.glb from ak-74.pipe: Bob geometry, wood and bakelite textures, Draco.
// Run from the repository root: node scripts/build-ak74.mjs [output folder]
// BOB=path overrides bob. GLTF_TRANSFORM=path uses an installed CLI in place of npx.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const folder = fileURLToPath(new URL('../client/public/models/ak-74/', import.meta.url));
const out = path.resolve(process.argv[2] ?? folder);
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ak74-'));

// The five material names of the model this replaced, in the same order, and worn steel for the handled parts.
const PARTS = [
  ['steel', 'AK-74 parkerized steel receiver and barrel', { color: 0x55585e, metallic: 0.65, roughness: 0.4 }],
  ['stock', 'AK-74 laminated wood stock', { texture: 'wood', metallic: 0, roughness: 0.38 }],
  ['grip', 'AK-74 laminated wood pistol grip', { texture: 'wood', metallic: 0, roughness: 0.45 }],
  ['handguard', 'AK-74 laminated wood handguard', { texture: 'wood', metallic: 0, roughness: 0.38 }],
  ['magazine', 'AK-74 bakelite magazine', { texture: 'bakelite', metallic: 0, roughness: 0.3 }],
  ['worn', 'AK-74 worn steel', { color: 0x9a9da3, metallic: 0.75, roughness: 0.32 }],
];
// Metres of the rifle that one copy of the texture covers, along and across.
const TILE = [0.32, 0.08];

/** An RGB PNG of the given colour function. */
function png(width, height, colour) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set(colour(x / width, y / height), y * (width * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((value, i) => Math.round(value + (b[i] - value) * t));
const TAU = Math.PI * 2;
// Whole numbers of waves across the tile, so it repeats without a seam.
const textures = {
  // Laminated birch: thin glue lines that wander a little, over broad darker figure.
  wood: png(512, 128, (u, v) => {
    const warp = 0.012 * Math.sin(TAU * (u + 2 * v)) + 0.004 * Math.sin(TAU * (3 * u - v));
    const line = Math.pow(0.5 + 0.5 * Math.sin(TAU * 9 * (v + warp)), 6);
    const figure = 0.5 + 0.5 * Math.sin(TAU * (u + 3 * (v + warp)) + Math.sin(TAU * 2 * u));
    return mix(mix([146, 82, 38], [120, 62, 28], figure * 0.7), [88, 44, 20], line * 0.3);
  }),
  // Orange-brown bakelite with soft mottling.
  bakelite: png(128, 128, (u, v) => {
    const t = 0.5 + 0.25 * Math.sin(TAU * (2 * u + 3 * v) + 2 * Math.sin(TAU * (u - v))) + 0.25 * Math.sin(TAU * (5 * u - 4 * v) + 3 * Math.sin(TAU * 2 * v));
    return mix([172, 74, 28], [186, 86, 32], t);
  }),
};

const linear = hex => [16, 8, 0].map(shift => Math.pow(((hex >> shift) & 255) / 255, 2.2));

const raw = path.join(temp, 'parts.glb');
execFileSync(process.env.BOB ?? 'bob', ['eval', path.join(folder, 'ak-74.pipe'), '-q', '--scene', '--out', raw], { stdio: 'inherit' });
const data = await fs.readFile(raw);
const jsonLength = data.readUInt32LE(12);
const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
let binary = data.subarray(28 + jsonLength);
binary = Buffer.concat([binary, Buffer.alloc(-binary.length & 3)]);

function append(bytes, target) {
  gltf.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: bytes.length, ...(target && { target }) });
  binary = Buffer.concat([binary, bytes, Buffer.alloc(-bytes.length & 3)]);
  return gltf.bufferViews.length - 1;
}

const lo = [Infinity, Infinity, Infinity];
const hi = [-Infinity, -Infinity, -Infinity];
let triangles = 0;
const imageNames = Object.keys(textures);
const images = imageNames.map(name => ({ name: `ak-74 ${name}`, mimeType: 'image/png', bufferView: append(textures[name]) }));
const primitives = [];
const materials = [];
for (const [part, name, finish] of PARTS) {
  const node = gltf.nodes.find(n => n.name === part);
  if (!node || node.translation || node.rotation || node.scale || node.matrix) throw new Error(`Unexpected node for ${part}`);
  const [primitive] = gltf.meshes[node.mesh].primitives;
  const position = gltf.accessors[primitive.attributes.POSITION];
  position.min.forEach((value, i) => { lo[i] = Math.min(lo[i], value); });
  position.max.forEach((value, i) => { hi[i] = Math.max(hi[i], value); });
  triangles += gltf.accessors[primitive.indices].count / 3;
  const pbr = { metallicFactor: finish.metallic, roughnessFactor: finish.roughness };
  if (finish.texture) {
    // Projected from the side: grain runs along the rifle.
    const view = gltf.bufferViews[position.bufferView];
    const start = (view.byteOffset ?? 0) + (position.byteOffset ?? 0);
    const stride = view.byteStride ?? 12;
    const uv = Buffer.alloc(position.count * 8);
    for (let i = 0; i < position.count; i++) {
      const at = start + i * stride;
      uv.writeFloatLE(binary.readFloatLE(at) / TILE[0], i * 8);
      uv.writeFloatLE((binary.readFloatLE(at + 4) + binary.readFloatLE(at + 8) * 0.4) / TILE[1], i * 8 + 4);
    }
    gltf.accessors.push({ bufferView: append(uv, 34962), componentType: 5126, count: position.count, type: 'VEC2' });
    primitive.attributes.TEXCOORD_0 = gltf.accessors.length - 1;
    pbr.baseColorTexture = { index: imageNames.indexOf(finish.texture) };
  } else {
    pbr.baseColorFactor = [...linear(finish.color), 1];
  }
  primitives.push({ ...primitive, material: materials.length });
  materials.push({ name, pbrMetallicRoughness: pbr });
}
Object.assign(gltf, {
  nodes: [{ name: 'ak-74', mesh: 0 }], meshes: [{ name: 'ak-74', primitives }], materials,
  images, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  textures: imageNames.map((_, source) => ({ source, sampler: 0 })),
  scenes: [{ nodes: [0] }], scene: 0, buffers: [{ byteLength: binary.length }],
});

let text = Buffer.from(JSON.stringify(gltf));
text = Buffer.concat([text, Buffer.alloc(-text.length & 3, 0x20)]);
const head = (...values) => { const b = Buffer.alloc(values.length * 4); values.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return b; };
const plain = path.join(temp, 'plain.glb');
await fs.writeFile(plain, Buffer.concat([head(0x46546c67, 2, 28 + text.length + binary.length, text.length, 0x4e4f534a), text, head(binary.length, 0x004e4942), binary]));

const file = path.join(out, 'ak-74.glb');
const cli = process.env.GLTF_TRANSFORM;
execFileSync(cli ?? 'npx', [...(cli ? [] : ['--yes', '@gltf-transform/cli@4']), 'draco', plain, file, '--method', 'edgebreaker'], { stdio: 'inherit' });
await fs.rm(temp, { recursive: true });

const round = values => values.map(value => Number(value.toFixed(4)));
const report = {
  source: 'ak-74.pipe',
  parts: PARTS.map(([part]) => part),
  triangles,
  bytes: (await fs.stat(file)).size,
  compression: 'KHR_draco_mesh_compression',
  compressedWith: 'KHR_draco_mesh_compression (glTF-Transform)',
  boundsMin: round(lo),
  boundsMax: round(hi),
  muzzle: [0.77, 0.04],
  axis: "Y-up, barrel along +X, grip origin at (0, 0, 0) (matches createGun('rifle'))",
  materials: materials.map(material => material.name),
  notes: 'Classic wooden AK-74 modelled for CityZen with Bob: parkerized steel receiver and barrel, laminated wood stock, handguard and pistol grip, bakelite 30-round magazine, iron sights and muzzle brake.',
  license: 'Original CityZen work; no third-party mesh or texture.',
};
await fs.writeFile(path.join(out, 'manifest.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`ak-74.glb: ${triangles} triangles, ${report.bytes} bytes, ${JSON.stringify([report.boundsMin, report.boundsMax])}`);
