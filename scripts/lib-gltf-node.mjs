// Loads glTF/GLB files into three.js scenes under Node, for baking scripts: geometry,
// skins and animations only (images are dropped, since Node cannot decode them).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// three's FileLoader reports progress with a browser event, even for data: URIs.
globalThis.ProgressEvent ??= class ProgressEvent extends Event {
  constructor(type, init = {}) { super(type); Object.assign(this, init); }
};

function stripImages(json) {
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const material of json.materials ?? []) {
    const pbr = material.pbrMetallicRoughness ?? {};
    delete pbr.baseColorTexture;
    delete pbr.metallicRoughnessTexture;
    delete material.normalTexture;
    delete material.occlusionTexture;
    delete material.emissiveTexture;
  }
  return json;
}

/** Parses a .glb or a .gltf (with its .bin files beside it) into a GLTF result. */
export async function loadGltf(file) {
  const data = readFileSync(file);
  let json, binary;
  if (file.endsWith('.glb')) {
    const jsonLength = data.readUInt32LE(12);
    json = JSON.parse(data.subarray(20, 20 + jsonLength).toString());
    binary = data.subarray(28 + jsonLength);
    json.buffers[0] = { byteLength: binary.length, uri: `data:application/octet-stream;base64,${binary.toString('base64')}` };
  } else {
    json = JSON.parse(data.toString());
    for (const buffer of json.buffers) {
      const bytes = readFileSync(join(dirname(file), decodeURIComponent(buffer.uri)));
      buffer.uri = `data:application/octet-stream;base64,${bytes.toString('base64')}`;
    }
  }
  const text = JSON.stringify(stripImages(json));
  return new Promise((resolve, reject) => new GLTFLoader().parse(text, '', resolve, reject));
}
