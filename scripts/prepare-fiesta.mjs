// Convert ASCII FBX to a Blender-readable mesh snapshot. Source files stay untouched.
// node scripts/prepare-fiesta.mjs EXTRACTED_FIESTA.fbx OUTPUT.json
import fs from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
globalThis.window = { URL: globalThis.URL };
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(value) {} }) };
const data = fs.readFileSync(process.argv[2]);
const scene = new FBXLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '');
scene.updateMatrixWorld(true);
const meshes = [];
scene.traverse(o => {
  if (!o.isMesh) return;
  const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
  const materials = (Array.isArray(o.material) ? o.material : [o.material]).map(m => ({ name:m.name, color:m.color.toArray(), texture:m.map?.name }));
  meshes.push({name:o.name,positions:Array.from(g.attributes.position.array),uv:Array.from(g.attributes.uv?.array ?? []),indices:g.index ? Array.from(g.index.array) : null,groups:g.groups,materials});
});
fs.writeFileSync(process.argv[3],JSON.stringify(meshes));
console.log(meshes.map(m=>({name:m.name,vertices:m.positions.length/3,materials:m.materials})));
