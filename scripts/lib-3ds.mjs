// Reads the triangle meshes of a 3DS file for baking scripts: names, corner positions and triangles only.
// Positions are as stored: Z up, in the file's own units.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

/** @returns {{ name: string, points: THREE.Vector3[], corners: number[] }[]} one entry per mesh that has triangles */
export function read3ds(path) {
  const file = readFileSync(path);
  const chunks = (start, end, id) => {
    const found = [];
    for (let at = start; at + 6 <= end; at += file.readUInt32LE(at + 2)) {
      if (file.readUInt16LE(at) === id) found.push([at + 6, at + file.readUInt32LE(at + 2)]);
    }
    return found;
  };
  const meshes = [];
  const [main] = chunks(0, file.length, 0x4d4d);
  const [editor] = chunks(...main, 0x3d3d);
  for (const [start, end] of chunks(...editor, 0x4000)) {
    const named = file.indexOf(0, start);
    const [mesh] = chunks(named + 1, end, 0x4100);
    const [vertices] = mesh ? chunks(...mesh, 0x4110) : [];
    const [faces] = mesh ? chunks(...mesh, 0x4120) : [];
    if (!vertices || !faces) continue;
    const points = [];
    for (let i = 0; i < file.readUInt16LE(vertices[0]); i++) {
      const at = vertices[0] + 2 + 12 * i;
      points.push(new THREE.Vector3(file.readFloatLE(at), file.readFloatLE(at + 4), file.readFloatLE(at + 8)));
    }
    const corners = [];
    for (let i = 0; i < file.readUInt16LE(faces[0]); i++) {
      for (let j = 0; j < 3; j++) corners.push(file.readUInt16LE(faces[0] + 2 + 8 * i + 2 * j));
    }
    if (corners.length) meshes.push({ name: file.toString('latin1', start, named), points, corners });
  }
  return meshes;
}

/** Packs meshes of float and index arrays into one GLB. Each mesh: { name, attributes, targets?, index }. */
export function writeGlb(generator, material, meshes) {
  const buffers = [];
  let bytes = 0;
  const bufferViews = [], accessors = [];
  const accessor = (array, type, target) => {
    const data = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const padded = Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4)]);
    bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: data.length, ...(target && { target }) });
    buffers.push(padded);
    bytes += padded.length;
    const integers = array instanceof Uint16Array ? 5123 : array instanceof Uint32Array ? 5125 : 0;
    const entry = { bufferView: bufferViews.length - 1, componentType: integers || 5126, count: array.length / (type === 'SCALAR' ? 1 : 3), type };
    if (type === 'VEC3') {
      entry.min = [0, 1, 2].map(k => array.reduce((min, v, i) => i % 3 === k ? Math.min(min, v) : min, Infinity));
      entry.max = [0, 1, 2].map(k => array.reduce((max, v, i) => i % 3 === k ? Math.max(max, v) : max, -Infinity));
    }
    accessors.push(entry);
    return accessors.length - 1;
  };
  const written = meshes.map(mesh => ({
    name: mesh.name,
    ...(mesh.targets && { weights: mesh.targets.map(() => 0) }),
    primitives: [{
      attributes: Object.fromEntries(Object.entries(mesh.attributes).map(([name, array]) => [name, accessor(array, 'VEC3', 34962)])),
      ...(mesh.targets && { targets: mesh.targets.map(target => ({ POSITION: accessor(target, 'VEC3') })) }),
      indices: accessor(mesh.index, 'SCALAR', 34963),
      material: 0,
    }],
  }));
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0', generator },
    scene: 0,
    scenes: [{ nodes: written.map((_, i) => i) }],
    nodes: written.map((mesh, i) => ({ name: mesh.name, mesh: i })),
    meshes: written, accessors, bufferViews,
    materials: [{ name: material, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 } }],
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
  return Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(bytes, 0x004e4942), ...buffers]);
}
