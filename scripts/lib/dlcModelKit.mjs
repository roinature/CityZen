/**
 * Shared procedural Three.js model authoring & GLB export kit for CityZen DLCs.
 * Keeps every DLC generator concise and guarantees valid, ground-aligned GLBs.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    result = null;
    onloadend = null;
    readAsArrayBuffer(blob) {
      void blob.arrayBuffer().then(buf => {
        this.result = buf;
        this.onloadend?.();
      });
    }
  };
}

export { THREE };

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0.04,
    ...(opts.emissive !== undefined ? { emissive: new THREE.Color(opts.emissive), emissiveIntensity: opts.emissiveIntensity ?? 0.9 } : {}),
    ...(opts.transparent ? { transparent: true, opacity: opts.opacity ?? 0.7 } : {}),
  });
}

export function addBox(g, w, h, d, material, x = 0, y = 0, z = 0, rotY = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y + h / 2, z);
  if (rotY) m.rotation.y = rotY;
  g.add(m);
  return m;
}

export function addCyl(g, rTop, rBot, h, material, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, segs), material);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

export function addCone(g, r, h, material, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, segs), material);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

export function addSphere(g, r, material, x = 0, y = 0, z = 0, segs = 12) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, segs, Math.max(8, Math.floor(segs * 0.75))), material);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

export function addGableRoof(g, w, h, d, material, x = 0, y = 0, z = 0, rotY = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geo.rotateY(Math.PI / 2);
  geo.translate(-w / 2, 0, 0);
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  g.add(m);
  return m;
}

export function addHipRoof(g, w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) / 2, h, 4), material);
  m.rotation.y = Math.PI / 4;
  m.scale.set(w / Math.hypot(w, d) * Math.SQRT2, 1, d / Math.hypot(w, d) * Math.SQRT2);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}

export function addColonnade(g, count, spanX, y, z, colR, colH, material) {
  for (let i = 0; i < count; i++) {
    const cx = count === 1 ? 0 : -spanX / 2 + (i * spanX) / (count - 1);
    addCyl(g, colR * 0.9, colR, colH, material, cx, y, z, 10);
  }
}

export function addArch(g, spanW, pillarH, depth, material, x = 0, y = 0, z = 0) {
  const pw = Math.max(0.45, spanW * 0.22);
  addBox(g, pw, pillarH, depth, material, x - spanW / 2 + pw / 2, y, z);
  addBox(g, pw, pillarH, depth, material, x + spanW / 2 - pw / 2, y, z);
  addBox(g, spanW, Math.max(0.5, pillarH * 0.24), depth * 1.06, material, x, y + pillarH, z);
}

export function addDockPier(g, w, d, deckMat, pilingMat, deckY = 1.0) {
  addBox(g, w, 0.35, d, deckMat, 0, deckY - 0.35, 0);
  const cols = Math.max(2, Math.round(w / 3.5));
  const rows = Math.max(2, Math.round(d / 3.5));
  for (let ix = 0; ix < cols; ix++) {
    const px = -w * 0.44 + (cols === 1 ? 0 : (ix * w * 0.88) / (cols - 1));
    for (let iz = 0; iz < rows; iz++) {
      const pz = -d * 0.44 + (rows === 1 ? 0 : (iz * d * 0.88) / (rows - 1));
      addCyl(g, 0.22, 0.26, deckY + 0.3, pilingMat, px, 0, pz, 8);
    }
  }
}

export function normalizeToGround(group) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) throw new Error(`Cannot export empty model "${group.name || 'unnamed'}"`);
  const size = box.getSize(new THREE.Vector3());
  if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error(`Invalid bounds for "${group.name || 'unnamed'}": ${size.toArray().join(', ')}`);
  }
  const center = box.getCenter(new THREE.Vector3());
  group.position.x -= center.x;
  group.position.z -= center.z;
  group.position.y -= box.min.y;
  group.updateMatrixWorld(true);
  return size;
}

const exporter = new GLTFExporter();

export async function exportGLB(group, outPath) {
  // A model whose parts are placed by its own coordinates (steps under water, seats for a crew) keeps them.
  if (!group.userData.keepOrigin) normalizeToGround(group);
  await mkdir(path.dirname(outPath), { recursive: true });
  const glb = await new Promise((resolve, reject) => {
    exporter.parse(group, resolve, reject, { binary: true });
  });
  await writeFile(outPath, Buffer.from(glb));
  return outPath;
}
