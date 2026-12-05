import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';

const source = process.argv[2] ?? '/Users/roibenhaim/Downloads/OC56_MelaleucaAlternifolia_OBJ';
const output = new URL('../client/public/models/tree/', import.meta.url).pathname;
const targetTriangles = 18_000;

function align(bytes) {
  const pad = (4 - (bytes.length % 4)) % 4;
  return pad ? Buffer.concat([bytes, Buffer.alloc(pad)]) : bytes;
}

function alignJson(bytes) {
  const pad = (4 - (bytes.length % 4)) % 4;
  return pad ? Buffer.concat([bytes, Buffer.alloc(pad, 0x20)]) : bytes;
}

function writeGlb(filename, materials) {
  let binary = Buffer.alloc(0);
  const views = [];
  const accessors = [];
  const meshes = [];
  const nodes = [];
  const gltfMaterials = [];
  const images = [];
  const textures = [];
  const samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  const textureByName = new Map();

  const addBytes = (data, target) => {
    const aligned = align(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    const view = { buffer: 0, byteOffset: binary.length, byteLength: data.byteLength };
    if (target) view.target = target;
    views.push(view);
    binary = Buffer.concat([binary, aligned]);
    return views.length - 1;
  };

  const addAccessor = (view, componentType, count, type, min, max) => {
    const accessor = { bufferView: view, componentType, count, type };
    if (min) accessor.min = min;
    if (max) accessor.max = max;
    accessors.push(accessor);
    return accessors.length - 1;
  };

  for (const [name, data] of materials) {
    const attributes = {};
    const position = new Float32Array(data.position);
    const normal = new Float32Array(data.normal);
    const uv = new Float32Array(data.uv);
    const count = position.length / 3;
    if (!count) continue;
    const pMin = [Infinity, Infinity, Infinity], pMax = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < position.length; i += 3) for (let k = 0; k < 3; k++) {
      pMin[k] = Math.min(pMin[k], position[i + k]);
      pMax[k] = Math.max(pMax[k], position[i + k]);
    }
    attributes.POSITION = addAccessor(addBytes(position, 34962), 5126, count, 'VEC3', pMin, pMax);
    attributes.NORMAL = addAccessor(addBytes(normal, 34962), 5126, count, 'VEC3');
    attributes.TEXCOORD_0 = addAccessor(addBytes(uv, 34962), 5126, count, 'VEC2');
    let materialIndex = gltfMaterials.length;
    const lower = name.toLowerCase();
    const match = lower.match(/(bark0[123]|branch01|leaf0[1-7]|flower01|fruit01)/);
    const textureName = match?.[1] ?? null;
    const material = { name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: lower.includes('bark') ? 0.94 : 0.82 } };
    if (textureName) {
      let textureIndex = textureByName.get(textureName);
      if (textureIndex === undefined) {
        const index = images.length;
        images.push({ uri: `textures/${textureName[0].toUpperCase()}${textureName.slice(1)}.png` });
        textures.push({ sampler: 0, source: index });
        textureByName.set(textureName, index);
        textureIndex = index;
      }
      material.pbrMetallicRoughness.baseColorTexture = { index: textureIndex };
    }
    if (/leaf|flower|fruit/.test(lower)) {
      material.alphaMode = 'MASK';
      material.alphaCutoff = 0.38;
      material.doubleSided = true;
    }
    gltfMaterials.push(material);
    const primitive = { attributes, material: materialIndex, mode: 4 };
    meshes.push({ name, primitives: [primitive] });
    nodes.push({ name, mesh: meshes.length - 1 });
  }

  const json = {
    asset: { version: '2.0', generator: 'CityZen Melaleuca tree asset converter' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, index) => index) }],
    nodes,
    meshes,
    materials: gltfMaterials,
    ...(images.length ? { images, textures, samplers } : {}),
    buffers: [{ byteLength: binary.length }],
    bufferViews: views,
    accessors,
  };
  let jsonBytes = Buffer.from(JSON.stringify(json));
  jsonBytes = alignJson(jsonBytes);
  const binBytes = align(binary);
  const totalLength = 12 + 8 + jsonBytes.length + 8 + binBytes.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBytes.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBytes.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  fs.writeFileSync(path.join(output, filename), Buffer.concat([header, jsonHeader, jsonBytes, binHeader, binBytes]));
}

await MeshoptSimplifier.ready;
for (let variant = 1; variant <= 6; variant++) {
  const filename = `OBJ_OC56_MelaleucaAlternifolia_${variant}.obj`;
  const obj = fs.readFileSync(path.join(source, filename), 'utf8');
  const root = new OBJLoader().parse(obj);
  const mesh = root.children.find(child => child instanceof THREE.Mesh);
  if (!mesh) throw new Error(`${filename} contains no mesh`);
  const sourceGeometry = mesh.geometry;
  const positionGeometry = new THREE.BufferGeometry();
  positionGeometry.setAttribute('position', sourceGeometry.attributes.position);
  positionGeometry.groups = sourceGeometry.groups.map(group => ({ ...group }));
  const geometry = mergeVertices(positionGeometry, 1e-5);
  const groups = geometry.groups;
  const sourceUv = sourceGeometry.attributes.uv;
  const sourceNormal = sourceGeometry.attributes.normal;
  const uv = new Float32Array(geometry.attributes.position.count * 2);
  const normal = new Float32Array(geometry.attributes.position.count * 3);
  const mapped = new Uint8Array(geometry.attributes.position.count);
  for (let i = 0; i < sourceGeometry.attributes.position.count; i++) {
    const unique = geometry.index.getX(i);
    if (mapped[unique]) continue;
    mapped[unique] = 1;
    if (sourceUv) { uv[unique * 2] = sourceUv.getX(i); uv[unique * 2 + 1] = sourceUv.getY(i); }
    if (sourceNormal) { normal[unique * 3] = sourceNormal.getX(i); normal[unique * 3 + 1] = sourceNormal.getY(i); normal[unique * 3 + 2] = sourceNormal.getZ(i); }
  }
  const materials = new Map();
  const byMaterial = new Map();
  for (const group of groups) {
    const material = mesh.material[group.materialIndex];
    if (!material) continue;
    const name = material.name || `material-${group.materialIndex}`;
    if (/bark|branch/i.test(name)) continue; // The game supplies a lightweight trunk for these variants.
    let list = byMaterial.get(name);
    if (!list) byMaterial.set(name, list = []);
    for (const index of geometry.index.array.subarray(group.start, group.start + group.count)) list.push(index);
  }
  const originalTriangles = [...byMaterial.values()].reduce((sum, indices) => sum + indices.length / 3, 0);
  let outputTriangles = 0;

  for (const [key, sourceIndices] of byMaterial) {
    const inputIndices = new Uint32Array(sourceIndices);
    const wanted = Math.max(3, Math.floor((inputIndices.length / 3) * Math.min(1, targetTriangles / originalTriangles)) * 3);
    const [indices] = MeshoptSimplifier.simplify(inputIndices, geometry.attributes.position.array, 3, wanted, 0.2);
    outputTriangles += indices.length / 3;
    let part = materials.get(key);
    if (!part) materials.set(key, part = { position: [], normal: [], uv: [] });
    for (const index of indices) {
      const positions = geometry.attributes.position;
      part.position.push(positions.getX(index), positions.getY(index), positions.getZ(index));
      part.normal.push(normal[index * 3], normal[index * 3 + 1], normal[index * 3 + 2]);
      part.uv.push(uv[index * 2], uv[index * 2 + 1]);
    }
  }

  writeGlb(`melaleuca-${variant}.glb`, materials);
  console.log(`${filename}: ${Math.round(originalTriangles).toLocaleString()} → ${outputTriangles.toLocaleString()} triangles; ${fs.statSync(path.join(output, `melaleuca-${variant}.glb`)).size.toLocaleString()} bytes`);
  geometry.dispose();
  for (const child of root.children) child.geometry?.dispose?.();
  global.gc?.();
}
