// Says whether a gate model can be fitted to the city walls (see WALL_GATES_TRIPO_HANDOFF.md).
// node scripts/check-wall-gate.mjs <gate.glb>   Sizes are shares of the gate's width.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadGltf } from './lib-gltf-node.mjs';

const file = process.argv[2];
if (!file) throw new Error('Provide a gate GLB');
const data = readFileSync(file), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString());
const problems = [], check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) problems.push(text); };

// What scripts/import-tripo-cars.mjs can read.
const packed = (json.extensionsRequired ?? []).filter(name => /meshopt|draco|quantization|webp|basisu/.test(name));
check(!packed.length, `plain GLB${packed.length ? `: convert it first, it needs ${packed.join(', ')}` : ''}`);
if (packed.length) process.exit(1);
const strided = json.meshes.flatMap(m => m.primitives).some(p => Object.values(p.attributes).some(i => {
  const a = json.accessors[i], size = { VEC2: 2, VEC3: 3, VEC4: 4 }[a.type] * 4, stride = json.bufferViews[a.bufferView].byteStride;
  return a.componentType !== 5126 || (stride && stride !== size);
}));
check(!strided, 'separate float attributes');
check(json.nodes.every(n => !n.matrix && !n.rotation && !n.scale), 'no turned or scaled nodes');
check((json.materials ?? []).every(m => m.pbrMetallicRoughness?.baseColorTexture), 'textured');
const primitives = json.meshes.reduce((n, m) => n + m.primitives.length, 0);
check(primitives === 1, `one piece (${primitives})`);

const { scene } = await loadGltf(file);
scene.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), middle = box.getCenter(new THREE.Vector3());
const turned = size.z > size.x, width = Math.max(size.x, size.z), COLUMNS = 400;
console.log(`     runs along ${turned ? 'z: import it with angle: Math.PI / 2' : 'x'}`);
/** The lowest stone over each place across the gate. */
const low = new Float64Array(COLUMNS).fill(Infinity), point = [0, 1, 2].map(() => new THREE.Vector3());
scene.traverse(mesh => {
  if (!mesh.isMesh) return;
  const { position } = mesh.geometry.attributes, index = mesh.geometry.index, count = index ? index.count : position.count;
  for (let i = 0; i < count; i += 3) {
    const at = point.map((p, k) => {
      p.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld);
      return [((turned ? p.z - middle.z : p.x - middle.x) / width + .5) * COLUMNS, (p.y - box.min.y) / width];
    });
    for (let k = 0; k < 3; k++) {
      const [a, b] = [at[k], at[(k + 1) % 3]].sort((p, q) => p[0] - q[0]);
      for (let c = Math.max(0, Math.ceil(a[0] - .5)); c < COLUMNS && c + .5 <= b[0]; c++) {
        low[c] = Math.min(low[c], a[1] + (b[1] - a[1]) * (c + .5 - a[0]) / (b[0] - a[0] || 1));
      }
    }
  }
});
const open = c => low[c] > .06;
let left = COLUMNS / 2, right = left;
while (left > 0 && open(left - 1)) left--;
while (right < COLUMNS && open(right)) right++;
const opening = (right - left) / COLUMNS, span = right - left, within = (min, v, max) => v >= min && v <= max;
check(open(COLUMNS / 2), 'nothing on the ground in the opening (floor, step, doors)');
if (span) {
  // Away from the corners, where a little rounding does no harm.
  const clear = Math.min(...low.slice(left + Math.ceil(span * .06), right - Math.floor(span * .06)));
  check(within(.25, opening, .55), `opening ${opening.toFixed(2)} of the width (.25 to .55, aim for .41)`);
  check(clear >= .2, `clear height at its sides ${clear.toFixed(2)} (at least .20)`);
  check(Math.abs(left + right - COLUMNS) / COLUMNS < .05, 'opening in the middle');
}
check(within(.48, size.y / width, .8), `height ${(size.y / width).toFixed(2)} of the width (.48 to .80, aim for .60)`);
check(within(.14, Math.min(size.x, size.z) / width, .4), `depth ${(Math.min(size.x, size.z) / width).toFixed(2)} of the width (.14 to .40, aim for .25)`);
console.log(problems.length ? `Not usable yet: ${problems.length} problem(s).` : 'Usable.');
process.exitCode = problems.length ? 1 : 0;
