import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadForma } from 'forma-3d';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const directory = new URL('../client/public/models/fire-hydrant/', import.meta.url);
const session = (await loadForma()).createSession();
try {
  const observation = session.eval(await fs.readFile(new URL('fire-hydrant.forma', directory), 'utf8'), { strict: true });
  assert.ok(observation.ok, 'Forma strict evaluation succeeds');
  const parts = Object.entries(observation.parts);
  for (const [name, part] of parts) {
    assert.ok(part.watertight && part.consistent_winding, `${name}: watertight with consistent winding`);
    assert.equal(part.non_manifold_edges + part.boundary_edges + part.degenerate_faces + part.nan_verts, 0, `${name}: valid solid`);
  }
  const glb = session.exportSceneBytes();
  // Count actual exported triangles and check transformed bounds with the game's loader.
  const buffer = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  let triangles = 0;
  let meshes = 0;
  const materials = new Set();
  scene.traverse(child => {
    if (!child.isMesh) return;
    meshes++;
    triangles += (child.geometry.index?.count ?? child.geometry.attributes.position.count) / 3;
    assert.ok(Array.from(child.geometry.attributes.position.array).every(Number.isFinite));
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) materials.add(material);
  });
  assert.equal(meshes, parts.length, 'Every named part is exported');
  assert.ok(triangles > 0 && triangles < 2000, `Triangle budget: ${triangles}`);
  assert.ok(Math.abs(size.y - 0.82) < 1e-6, 'Height is 0.82 metres');
  assert.ok(Math.abs(bounds.min.y) < 1e-6, 'Base is on the ground');
  assert.ok(Math.abs(center.x) < 1e-6, 'Asset is centred across its side outlets');
  assert.equal(materials.size, 3, 'Three simple PBR materials');
  assert.ok([...materials].every(material => material.isMeshStandardMaterial && !material.map));
  const base = scene.getObjectByName('base_flange');
  const frontCap = scene.getObjectByName('front_cap');
  assert.ok(base && frontCap, 'Base and front outlet are present');
  const baseCenter = new THREE.Box3().setFromObject(base).getCenter(new THREE.Vector3());
  const frontCenter = new THREE.Box3().setFromObject(frontCap).getCenter(new THREE.Vector3());
  assert.ok(Math.abs(baseCenter.x) < 1e-6 && Math.abs(baseCenter.z) < 1e-6, 'Flange centre anchors the asset at the origin');
  assert.ok(frontCenter.z > 0.25 && Math.abs(frontCenter.x) < 1e-6, 'Main outlet points toward +Z');
  assert.ok(['side_caps', 'side_nuts', 'operating_nut', 'base_bolts'].every(name => scene.getObjectByName(name)), 'Outlet caps, valve nut and flange bolts are exported');
  const result = {
    generator: 'forma-3d@0.4.4', triangles, meshes, materials: materials.size, bytes: glb.byteLength,
    dimensionsMetres: size.toArray(), boundsMin: bounds.min.toArray(), boundsMax: bounds.max.toArray(),
    strictGeometry: true, allPartsExported: true, groundLevel: true, baseAtOrigin: true, front: '+Z',
  };
  await fs.writeFile(new URL('fire-hydrant.glb', directory), glb);
  // CLI 0.4.4 --render renders only the last part; the scene API includes all parts.
  await fs.writeFile(new URL('preview.png', directory), session.exportScenePngBytes(1024));
  await fs.writeFile(new URL('validation.json', directory), JSON.stringify(result, null, 2) + '\n');
  scene.traverse(child => { if (child.isMesh) child.geometry.dispose(); });
  materials.forEach(material => material.dispose());
  console.log(JSON.stringify(result, null, 2));
} finally {
  session.free();
}
