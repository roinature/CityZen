// Remove diorama traffic from the static residential assets, including gallery previews.
// Safe to rerun after importing a fresh copy of either source GLB.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

for (const id of ['canal-ward', 'crimson-relay']) {
  const file = new URL(`../client/public/models/${id}/${id}.glb`, import.meta.url);
  const input = await readFile(file);
  assert.equal(input.readUInt32LE(0), 0x46546c67);
  assert.equal(input.readUInt32LE(4), 2);
  const jsonLength = input.readUInt32LE(12);
  assert.equal(input.readUInt32LE(16), 0x4e4f534a);
  const gltf = JSON.parse(input.subarray(20, 20 + jsonLength).toString());
  assert.ok(!gltf.skins?.length && !gltf.animations?.length, 'Residential assets must be static');

  if (gltf.extensionsUsed?.includes('EXT_meshopt_compression')) continue; // Already prepared and optimized.
  const removed = new Set(gltf.nodes.flatMap((node, i) =>
    /^SM_W04[35]_(Road|MeshyVehicles)$/.test(node.name ?? '') ? [i] : []));
  const nodeMap = new Map();
  const nodes = gltf.nodes.filter((_, i) => !removed.has(i));
  gltf.nodes.forEach((_, i) => { if (!removed.has(i)) nodeMap.set(i, nodeMap.size); });
  for (const node of nodes) if (node.children) node.children = node.children.filter(i => nodeMap.has(i)).map(i => nodeMap.get(i));
  for (const scene of gltf.scenes) scene.nodes = scene.nodes.filter(i => nodeMap.has(i)).map(i => nodeMap.get(i));
  gltf.nodes = nodes;

  // Crimson Relay combines its road surface and markings with the structural plinth.
  // Keep the concrete foundation; remove only that mesh's asphalt and paint primitives.
  for (const node of nodes) {
    if (node.name !== 'SM_W045_CityPlinth') continue;
    const mesh = gltf.meshes[node.mesh];
    mesh.primitives = mesh.primitives.filter(primitive =>
      !['M_Ink', 'M_Butter', 'M_Ivory'].includes(gltf.materials[primitive.material]?.name));
    assert.ok(mesh.primitives.length, 'Keep the plinth foundation');
  }

  const usedMeshes = new Set(nodes.flatMap(node => node.mesh === undefined ? [] : [node.mesh]));
  const meshMap = new Map();
  gltf.meshes = gltf.meshes.filter((_, i) => {
    if (!usedMeshes.has(i)) return false;
    meshMap.set(i, meshMap.size);
    return true;
  });
  for (const node of nodes) if (node.mesh !== undefined) node.mesh = meshMap.get(node.mesh);

  const json = Buffer.from(JSON.stringify(gltf));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(padded);
  // Preserve binary buffers/textures and their offsets exactly.
  const remainder = input.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + padded.length + remainder.length, 8);
  header.writeUInt32LE(padded.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  await writeFile(file, Buffer.concat([header, padded, remainder]));
  console.log(`${id}: removed ${removed.size} traffic nodes; retained ${gltf.meshes.length} architectural meshes`);
}
