#!/usr/bin/env node
// Builds the Hydrofoil Ferry of the Cyberpunk 2099 pack: npm run dlc:cyberpunk-ferry (needs Bob, github.com/bndrwe/bob).
// Bob models it in hydrofoil-ferry.pipe, beside the GLB. The game draws each mesh of a boat separately, so the parts
// of a surface are joined here into one mesh, with the paint's colours in its vertices.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { void blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};

const MODELS = path.resolve('dlc/cyberpunk-2099/models');
/** A lit surface: `color` is what shows unlit, `emissive` what glows. */
const glow = (color, emissive, emissiveIntensity) => ({ color, emissive, emissiveIntensity, roughness: 0.25, metalness: 0.1 });
const SURFACES = {
  paint: { vertexColors: true, roughness: 0.45, metalness: 0.4 },
  metal: { vertexColors: true, roughness: 0.25, metalness: 0.85 },
  glow_window: glow(0x0a2a38, 0x12b8d8, 0.85),
  glow_cyan: glow(0x19e6ff, 0x19e6ff, 1.4),
  glow_magenta: glow(0xff2bd6, 0xff2bd6, 1.6),
  glow_red: glow(0xff3048, 0xff3048, 1.8),
};

const work = await mkdtemp(path.join(os.tmpdir(), 'hydrofoil-ferry-'));
try {
  const raw = path.join(work, 'raw.glb');
  execFileSync(process.env.BOB ?? 'bob', ['eval', '-q', '--scene', '--out', raw, path.join(MODELS, 'hydrofoil-ferry.pipe')], { stdio: ['ignore', 'inherit', 'inherit'] });
  const bytes = await readFile(raw);
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.updateMatrixWorld(true);
  const pieces = new Map(Object.keys(SURFACES).map(surface => [surface, []]));
  scene.traverse(node => {
    if (!node.isMesh) return;
    const surface = node.material.name;
    if (!pieces.has(surface)) throw new Error(`${node.name} has the unknown material "${surface}"`);
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    geometry.applyMatrix4(node.matrixWorld);
    if (SURFACES[surface].vertexColors) {
      const { r, g, b } = node.material.color;
      const colors = new Uint8Array(geometry.attributes.position.count * 4);
      for (let i = 0; i < colors.length; i += 4) colors.set([r * 255 + 0.5, g * 255 + 0.5, b * 255 + 0.5, 255], i);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4, true));
    }
    pieces.get(surface).push(geometry);
  });
  const group = new THREE.Group();
  group.name = 'hydrofoil-ferry';
  let triangles = 0;
  for (const [surface, settings] of Object.entries(SURFACES)) {
    const geometry = mergeGeometries(pieces.get(surface));
    triangles += geometry.attributes.position.count / 3;
    const mesh = new THREE.Mesh(mergeVertices(geometry, 1e-5), new THREE.MeshStandardMaterial({ name: surface, ...settings }));
    mesh.name = `ferry-${surface}`;
    group.add(mesh);
  }
  const glb = Buffer.from(await new GLTFExporter().parseAsync(group, { binary: true }));
  await writeFile(path.join(MODELS, 'hydrofoil-ferry.glb'), glb);
  const { min, max } = new THREE.Box3().setFromObject(group, true);
  console.log(`hydrofoil-ferry: ${group.children.length} meshes, ${triangles} triangles, ${glb.length} bytes, ${[min, max].map(v => v.toArray().map(n => n.toFixed(3)).join(' ')).join(' to ')}`);
} finally {
  await rm(work, { recursive: true, force: true });
}
