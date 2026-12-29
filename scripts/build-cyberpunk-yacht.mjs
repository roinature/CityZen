#!/usr/bin/env node
// Builds the Stealth Yacht of the Cyberpunk 2099 pack: node scripts/build-cyberpunk-yacht.mjs (needs Bob,
// github.com/bndrwe/bob). Bob models it in stealth-yacht.pipe, beside the GLB; this joins the parts of each
// material into one mesh, so a boat costs one draw call per material.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { void blob.arrayBuffer().then(buffer => { this.result = buffer; this.onloadend?.(); }); }
};

const MODELS = path.resolve('dlc/cyberpunk-2099/models');

// The pack's own materials (see build-cyberpunk-models.mjs), by the names the .pipe file gives them.
const solid = (color, roughness, metalness) => ({ color, roughness, metalness });
const neon = (color, emissiveIntensity) => ({ color, emissive: color, emissiveIntensity, roughness: 0.3, metalness: 0.1 });
const SURFACES = {
  obsidian: solid(0x14171d, 0.42, 0.55),
  graphite: solid(0x22262e, 0.7, 0.3),
  gunmetal: solid(0x3b424e, 0.48, 0.7),
  chrome: solid(0xc9d2dc, 0.18, 0.95),
  glass: solid(0x0d1a26, 0.12, 0.6),
  hullblack: solid(0x0d0e11, 0.95, 0.02),
  magenta: neon(0xff2bd6, 1.9),
  cyan: neon(0x19e6ff, 1.4),
  violet: neon(0x9b5cff, 1.8),
  red: neon(0xff3048, 1.9),
  green: neon(0x2dff9a, 1.7),
};

const work = await mkdtemp(path.join(os.tmpdir(), 'stealth-yacht-'));
try {
  const raw = path.join(work, 'raw.glb');
  execFileSync('bob', ['eval', '-q', '--scene', '--out', raw, path.join(MODELS, 'stealth-yacht.pipe')], { stdio: ['inherit', 'inherit', 'ignore'] });
  const bytes = await readFile(raw);
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.updateMatrixWorld(true);
  const pieces = new Map();
  scene.traverse(node => {
    if (!node.isMesh) return;
    const surface = node.material.name;
    if (!SURFACES[surface]) throw new Error(`${node.name} has the unknown material "${surface}"`);
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    geometry.applyMatrix4(node.matrixWorld);
    if (!pieces.has(surface)) pieces.set(surface, []);
    pieces.get(surface).push(geometry);
  });
  const group = new THREE.Group();
  group.name = 'stealth-yacht';
  let triangles = 0;
  for (const [surface, params] of Object.entries(SURFACES)) {
    if (!pieces.has(surface)) continue;
    const geometry = mergeGeometries(pieces.get(surface));
    triangles += geometry.attributes.position.count / 3;
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: surface, ...params }));
    mesh.name = `stealth-yacht-${surface}`;
    group.add(mesh);
  }
  const glb = Buffer.from(await new GLTFExporter().parseAsync(group, { binary: true }));
  await writeFile(path.join(MODELS, 'stealth-yacht.glb'), glb);
  const { min, max } = new THREE.Box3().setFromObject(group, true);
  console.log(`stealth-yacht: ${group.children.length} meshes, ${triangles} triangles, ${glb.length} bytes, ${[min, max].map(v => v.toArray().map(n => n.toFixed(3)).join(' ')).join(' to ')}`);
} finally {
  await rm(work, { recursive: true, force: true });
}
