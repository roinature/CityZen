#!/usr/bin/env node
// Splits and optimizes a Tripo medieval weapon set GLB into individual CityZen weapon GLBs.
// Usage: node scripts/import-medieval-weapons.mjs /path/to/medieval\ weapon\ set\ 3d\ model.glb

import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const sourcePath = process.argv[2] ?? '/tmp/medieval_weapon_set.glb';
const outDir = resolve('dlc/medieval-europe/models');
mkdirSync(outDir, { recursive: true });

const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

const data = readFileSync(sourcePath);
const jsonLength = data.readUInt32LE(12);
const gltf = JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8'));
const binary = data.subarray(28 + jsonLength);

function readAccessor(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const Type = TYPES[accessor.componentType];
  const width = WIDTH[accessor.type];
  if (!Type || !width || accessor.sparse) throw new Error(`Unsupported accessor ${index}`);
  const size = width * Type.BYTES_PER_ELEMENT;
  const bytes = new Uint8Array(accessor.count * size);
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  for (let i = 0; i < accessor.count; i++) {
    const from = start + i * (view.byteStride ?? size);
    bytes.set(binary.subarray(from, from + size), i * size);
  }
  return { array: new Type(bytes.buffer), width, accessor };
}

// Optimize embedded textures once (512x512 JPEG for compact DLC cart size while preserving PBR detail).
const workDir = mkdtempSync(join(tmpdir(), 'cityzen-weapons-'));
const optimizedImages = [];
try {
  for (let i = 0; i < (gltf.images?.length ?? 0); i++) {
    const img = gltf.images[i];
    const view = gltf.bufferViews[img.bufferView];
    const raw = binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const ext = img.mimeType === 'image/png' ? 'png' : 'jpg';
    const inFile = join(workDir, `tex_${i}.${ext}`);
    const outFile = join(workDir, `tex_${i}_opt.jpg`);
    writeFileSync(inFile, raw);
    execFileSync('/usr/bin/sips', ['-Z', '512', '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', inFile, '--out', outFile], { stdio: 'ignore' });
    optimizedImages.push({
      name: img.name,
      mimeType: 'image/jpeg',
      bytes: readFileSync(outFile),
    });
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}

// Identify connected mesh components sorted by min X (left-to-right in the Tripo weapon set).
const prim = gltf.meshes[0].primitives[0];
const posData = readAccessor(prim.attributes.POSITION);
const nrmData = readAccessor(prim.attributes.NORMAL);
const uvData = readAccessor(prim.attributes.TEXCOORD_0);
const idxData = readAccessor(prim.indices);

const vertCount = posData.accessor.count;
const parent = new Int32Array(vertCount);
for (let i = 0; i < vertCount; i++) parent[i] = i;
function find(x) {
  while (parent[x] !== x) {
    parent[x] = parent[parent[x]];
    x = parent[x];
  }
  return x;
}
function unite(a, b) {
  a = find(a);
  b = find(b);
  if (a !== b) parent[a] = b;
}

const posMap = new Map();
for (let i = 0; i < vertCount; i++) {
  const k = `${Math.round(posData.array[i * 3] * 1000)},${Math.round(posData.array[i * 3 + 1] * 1000)},${Math.round(posData.array[i * 3 + 2] * 1000)}`;
  const prev = posMap.get(k);
  if (prev !== undefined) unite(prev, i);
  else posMap.set(k, i);
}
for (let t = 0; t < idxData.array.length; t += 3) {
  unite(idxData.array[t], idxData.array[t + 1]);
  unite(idxData.array[t + 1], idxData.array[t + 2]);
}

const rootMinX = new Map();
const rootTris = new Map();
for (let t = 0; t < idxData.array.length; t += 3) {
  const r = find(idxData.array[t]);
  const x = posData.array[idxData.array[t] * 3];
  if (!rootMinX.has(r) || x < rootMinX.get(r)) rootMinX.set(r, x);
  let list = rootTris.get(r);
  if (!list) { list = []; rootTris.set(r, list); }
  list.push(idxData.array[t], idxData.array[t + 1], idxData.array[t + 2]);
}
const sortedRoots = [...rootMinX.keys()].sort((a, b) => rootMinX.get(a) - rootMinX.get(b));
if (sortedRoots.length < 5) {
  throw new Error(`Expected 5 connected components in weapon set GLB, found ${sortedRoots.length}`);
}

// Weapons in CityZen's gun frame: grip at origin (0,0,0), length along +X, strike edge / up along +Y.
const WEAPON_SPECS = [
  {
    id: 'medieval-falchion',
    components: [0],
    targetTris: 5000,
    targetLength: 0.86,
    gripFrac: 0.16,
    // Map source (x, y, z) -> (y, x, -z): length (+Y) -> +X, blade edge (+X) -> +Y.
    orient: (x, y, z) => [y, x, -z],
  },
  {
    id: 'medieval-battle-axe',
    components: [1],
    targetTris: 5500,
    targetLength: 0.84,
    gripFrac: 0.16,
    // Map source (x, y, z) -> (y, x, -z): haft (+Y) -> +X, bearded axe blade (+X) -> +Y.
    orient: (x, y, z) => [y, x, -z],
  },
  {
    id: 'medieval-hex-shield',
    components: [2, 3], // Hexagonal shield body + central metal boss
    targetTris: 7000,
    targetLength: 0.64,
    gripFrac: null, // Centered at grip
    // Keep upright with central boss facing +Z toward viewer / outward from arm.
    orient: (x, y, z) => [x, y, z],
  },
  {
    id: 'medieval-war-hammer',
    components: [4],
    targetTris: 5500,
    targetLength: 0.84,
    gripFrac: 0.16,
    // Map source (x, y, z) -> (y, x, -z): haft (+Y) -> +X, hammer face (+X) -> +Y, beak (-X) -> -Y.
    orient: (x, y, z) => [y, x, -z],
  },
];

await MeshoptSimplifier.ready;

for (const spec of WEAPON_SPECS) {
  const rawIndices = [];
  for (const ci of spec.components) {
    const tris = rootTris.get(sortedRoots[ci]);
    for (let i = 0; i < tris.length; i++) rawIndices.push(tris[i]);
  }

  // Compact subset of vertices used by this weapon.
  const subRemap = new Map();
  const subIdx = new Uint32Array(rawIndices.length);
  for (let i = 0; i < rawIndices.length; i++) {
    const v = rawIndices[i];
    let mapped = subRemap.get(v);
    if (mapped === undefined) {
      mapped = subRemap.size;
      subRemap.set(v, mapped);
    }
    subIdx[i] = mapped;
  }

  const subPos = new Float32Array(subRemap.size * 3);
  const subNrm = new Float32Array(subRemap.size * 3);
  const subUv = new Float32Array(subRemap.size * 2);
  for (const [from, to] of subRemap) {
    subPos.set(posData.array.subarray(from * 3, from * 3 + 3), to * 3);
    subNrm.set(nrmData.array.subarray(from * 3, from * 3 + 3), to * 3);
    subUv.set(uvData.array.subarray(from * 2, from * 2 + 2), to * 2);
  }

  // Weld matching position + UV vertices to preserve UV atlas seams during simplification.
  const welded = new Uint32Array(subRemap.size);
  const vKeyMap = new Map();
  for (let i = 0; i < subRemap.size; i++) {
    const key = [
      subPos[i * 3], subPos[i * 3 + 1], subPos[i * 3 + 2],
      subUv[i * 2], subUv[i * 2 + 1],
    ].map(v => Math.round(v * 10000)).join(',');
    const existing = vKeyMap.get(key);
    if (existing === undefined) {
      vKeyMap.set(key, i);
      welded[i] = i;
    } else {
      welded[i] = existing;
    }
  }
  let indices = subIdx.map(i => welded[i]);
  const beforeTris = indices.length / 3;
  const targetIndexCount = Math.min(indices.length, spec.targetTris * 3);
  [indices] = MeshoptSimplifier.simplify(indices, subPos, 3, targetIndexCount, 0.02);
  const afterTris = indices.length / 3;

  // Compact surviving vertices & compute oriented bounds.
  const finalRemap = new Map();
  const compactIndices = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    let to = finalRemap.get(v);
    if (to === undefined) {
      to = finalRemap.size;
      finalRemap.set(v, to);
    }
    compactIndices[i] = to;
  }

  const finalPos = new Float32Array(finalRemap.size * 3);
  const finalNrm = new Float32Array(finalRemap.size * 3);
  const finalUv = new Float32Array(finalRemap.size * 2);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  for (const [from, to] of finalRemap) {
    const p = spec.orient(subPos[from * 3], subPos[from * 3 + 1], subPos[from * 3 + 2]);
    const n = spec.orient(subNrm[from * 3], subNrm[from * 3 + 1], subNrm[from * 3 + 2]);
    const nLen = Math.hypot(n[0], n[1], n[2]) || 1;
    finalPos[to * 3] = p[0];
    finalPos[to * 3 + 1] = p[1];
    finalPos[to * 3 + 2] = p[2];
    finalNrm[to * 3] = n[0] / nLen;
    finalNrm[to * 3 + 1] = n[1] / nLen;
    finalNrm[to * 3 + 2] = n[2] / nLen;
    finalUv[to * 2] = subUv[from * 2];
    finalUv[to * 2 + 1] = subUv[from * 2 + 1];
    for (let k = 0; k < 3; k++) {
      if (p[k] < min[k]) min[k] = p[k];
      if (p[k] > max[k]) max[k] = p[k];
    }
  }

  const ext = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const majorDim = Math.max(ext[0], ext[1], ext[2]) || 1;
  const scale = spec.targetLength / majorDim;

  // Place grip at origin (0, 0, 0): for hafted/bladed weapons, align X grip at gripFrac along length,
  // and center Y along the handle (using lower 25% of vertices along X so wide axe/hammer heads don't pull the handle off-center!).
  let originX = (min[0] + max[0]) / 2;
  let originY = (min[1] + max[1]) / 2;
  let originZ = (min[2] + max[2]) / 2;

  if (spec.gripFrac !== null) {
    originX = min[0] + ext[0] * spec.gripFrac;
    const gripCutoff = min[0] + ext[0] * 0.30;
    let sumY = 0, sumZ = 0, cnt = 0;
    for (let i = 0; i < finalRemap.size; i++) {
      if (finalPos[i * 3] <= gripCutoff) {
        sumY += finalPos[i * 3 + 1];
        sumZ += finalPos[i * 3 + 2];
        cnt++;
      }
    }
    if (cnt > 0) {
      originY = sumY / cnt;
      originZ = sumZ / cnt;
    }
  }

  const outMin = [Infinity, Infinity, Infinity];
  const outMax = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < finalRemap.size; i++) {
    const x = (finalPos[i * 3] - originX) * scale;
    const y = (finalPos[i * 3 + 1] - originY) * scale;
    const z = (finalPos[i * 3 + 2] - originZ) * scale;
    finalPos[i * 3] = x;
    finalPos[i * 3 + 1] = y;
    finalPos[i * 3 + 2] = z;
    if (x < outMin[0]) outMin[0] = x;
    if (y < outMin[1]) outMin[1] = y;
    if (z < outMin[2]) outMin[2] = z;
    if (x > outMax[0]) outMax[0] = x;
    if (y > outMax[1]) outMax[1] = y;
    if (z > outMax[2]) outMax[2] = z;
  }

  // Pack GLB
  const chunks = [];
  const views = [];
  const accessors = [];
  let offset = 0;

  function addView(bytes, target) {
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    chunks.push(padded);
    offset += padded.length;
    return views.length - 1;
  }

  const posAccIdx = accessors.push({
    bufferView: addView(Buffer.from(finalPos.buffer), 34962),
    componentType: 5126,
    count: finalRemap.size,
    type: 'VEC3',
    min: outMin,
    max: outMax,
  }) - 1;

  const nrmAccIdx = accessors.push({
    bufferView: addView(Buffer.from(finalNrm.buffer), 34962),
    componentType: 5126,
    count: finalRemap.size,
    type: 'VEC3',
  }) - 1;

  const uvAccIdx = accessors.push({
    bufferView: addView(Buffer.from(finalUv.buffer), 34962),
    componentType: 5126,
    count: finalRemap.size,
    type: 'VEC2',
  }) - 1;

  const useUint16 = finalRemap.size <= 65535;
  const idxTyped = useUint16 ? Uint16Array.from(compactIndices) : compactIndices;
  const idxAccIdx = accessors.push({
    bufferView: addView(Buffer.from(idxTyped.buffer), 34963),
    componentType: useUint16 ? 5123 : 5125,
    count: idxTyped.length,
    type: 'SCALAR',
  }) - 1;

  const images = optimizedImages.map(im => ({
    name: im.name,
    mimeType: im.mimeType,
    bufferView: addView(im.bytes),
  }));

  const outGltf = {
    asset: { version: '2.0', generator: 'CityZen import-medieval-weapons.mjs' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: spec.id, mesh: 0 }],
    meshes: [{
      name: spec.id,
      primitives: [{
        attributes: {
          POSITION: posAccIdx,
          NORMAL: nrmAccIdx,
          TEXCOORD_0: uvAccIdx,
        },
        indices: idxAccIdx,
        material: 0,
      }],
    }],
    materials: [{
      name: `${spec.id}_material`,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicRoughnessTexture: { index: 1 },
        metallicFactor: 1,
        roughnessFactor: 1,
      },
      normalTexture: { index: 2 },
    }],
    textures: images.map((_, i) => ({ sampler: 0, source: i })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(outGltf));
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + jsonBuf.length + offset, 8);
  header.writeUInt32LE(jsonBuf.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(offset, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  const glb = Buffer.concat([header, jsonBuf, binHeader, ...chunks]);
  const outPath = join(outDir, `${spec.id}.glb`);
  writeFileSync(outPath, glb);
  console.log(
    `${spec.id}.glb: ${beforeTris} -> ${afterTris} tris, ${(glb.length / 1024).toFixed(1)} KB, ` +
    `bounds X=[${outMin[0].toFixed(2)}, ${outMax[0].toFixed(2)}] Y=[${outMin[1].toFixed(2)}, ${outMax[1].toFixed(2)}] Z=[${outMin[2].toFixed(2)}, ${outMax[2].toFixed(2)}]`
  );
}
