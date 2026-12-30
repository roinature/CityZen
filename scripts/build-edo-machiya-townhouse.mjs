#!/usr/bin/env node
// Builds the Edo Machiya Townhouse from its editable Bob source.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { void blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};

const models = path.resolve('dlc/edo-japan/models');
const work = await mkdtemp(path.join(os.tmpdir(), 'cityzen-machiya-townhouse-'));
try {
  const raw = path.join(work, 'machiya.glb');
  execFileSync('bob', ['eval', '-q', '--scene', '--out', raw, path.join(models, 'machiya-townhouse.pipe')], { stdio: 'inherit' });
  const bytes = await readFile(raw);
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.updateMatrixWorld(true);

  const parts = new Map();
  scene.traverse(node => {
    if (!node.isMesh) return;
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    geometry.applyMatrix4(node.matrixWorld);
    const material = node.material.clone();
    const name = material.name || node.name;
    if (!parts.has(name)) parts.set(name, { material, geometries: [] });
    parts.get(name).geometries.push(geometry);
  });

  const root = new THREE.Group();
  root.name = 'edo-machiya-townhouse';
  // Bob's +Y street maps to game -Z; flip it to retain the original +Z facing.
  root.rotation.y = Math.PI;
  let triangles = 0;
  for (const [name, { material, geometries }] of parts) {
    const geometry = mergeVertices(mergeGeometries(geometries), 1e-5);
    triangles += geometry.index ? geometry.index.count / 3 : geometry.attributes.position.count / 3;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    root.add(mesh);
  }
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const expected = [19.6, 10.406, 19.6];
  const actual = [size.x, size.y, size.z];
  if (actual.some((n, i) => Math.abs(n - expected[i]) > 0.12)) {
    throw new Error(`Machiya bounds ${actual.map(n => n.toFixed(3)).join(' x ')} differ from expected ${expected.join(' x ')}`);
  }
  const glb = Buffer.from(await new GLTFExporter().parseAsync(root, { binary: true }));
  await writeFile(path.join(models, 'machiya-townhouse.glb'), glb);
  console.log(`Machiya Townhouse: ${root.children.length} material meshes, ${triangles} triangles, bounds ${actual.map(n => n.toFixed(3)).join(' x ')}, ${glb.length} bytes`);
} finally {
  await rm(work, { recursive: true, force: true });
}
