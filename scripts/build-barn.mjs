// Builds client/public/models/barn/barn.glb from a 3DS barn: a gabled hall with a lean-to along one side, a pair
// of gates in one gable and two cupolas on the ridge. The source has one white material and no texture, so the
// script paints vertex colours by part and by where a face sits on the hall. The result is one mesh in metres:
// the ridge runs along X, the lean-to is on +Z, the gates face -X, and the hall's footprint is centred on the
// origin at Y=0. Door furniture and the lamps under the lean-to are left out: they are too small to see.
//
// node scripts/build-barn.mjs [source.3ds]   (default: client/assets-src/barn.3ds, not in Git)
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { read3ds, writeGlb } from './lib-3ds.mjs';

const source = process.argv[2] ?? fileURLToPath(new URL('../client/assets-src/barn.3ds', import.meta.url));
const directory = new URL('../client/public/models/barn/', import.meta.url);

const WALL = '#a3402f', ROOF = '#57504c', TRIM = '#ece5d6', BASE = '#8f897d', GLASS = '#2c3942';
const DOOR = '#7c3024', POST = '#75593f', LOUVRE = '#b3ad9f', IRON = '#2b2b2b';
/** The source is in centimetres. Its hall's walls stand on these planes; its eaves are at EAVE. */
const EAST = 836, WEST = -415, NORTH = 1269, SOUTH = -1121, EAVE = 620, PLINTH = 115;
const near = (a, b, slack = 2) => Math.abs(a - b) < slack;

/** The colour of a triangle of the hall, from its centre, its normal and its height range (source axes). */
function paintHall(c, n, low, high) {
  if (low >= EAVE) return Math.abs(n.y) > 0.9 ? TRIM : ROOF;
  if (high <= PLINTH) return BASE;
  if (Math.abs(n.x) > 0.9) {
    if (near(c.x, EAST) || near(c.x, WEST)) return WALL;
    // Panes sit a hand's width inside the wall, and the side doors a little deeper.
    if ((c.x > EAST - 14 && c.x < EAST - 9) || (c.x < WEST + 14 && c.x > WEST + 9)) return GLASS;
    if (c.x < WEST + 25 && c.x > WEST + 17) return DOOR;
  }
  if (Math.abs(n.y) > 0.9 && (near(c.y, NORTH) || near(c.y, SOUTH))) return WALL;
  return TRIM;
}
/** The parts kept, and the colour of each triangle. */
const PARTS = [
  [/^IBuilding/, paintHall],
  [/^IB10Cover/, () => ROOF],
  [/^IB10corner/, () => TRIM],
  [/^IB10Gates/, c => c.y < -1082 ? TRIM : DOOR],
  [/^IB10Slabs/, () => POST],
  [/^TopVent/, (c, n) => n.z > 0.3 ? ROOF : TRIM],
  [/^VentGrids/, () => LOUVRE],
  [/^Top\d|Arrlw/i, () => IRON],
];

const ids = new Map();
const position = [], normal = [], color = [], index = [];
const tint = new THREE.Color();
const edgeA = new THREE.Vector3(), edgeB = new THREE.Vector3();
const centre = new THREE.Vector3((EAST + WEST) / 2, (NORTH + SOUTH) / 2, 0);
const used = new Set();
for (const mesh of read3ds(source)) {
  const paint = PARTS.find(([name]) => name.test(mesh.name))?.[1];
  if (!paint) continue;
  used.add(mesh.name);
  for (let i = 0; i < mesh.corners.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => mesh.points[mesh.corners[i + k]]);
    const n = new THREE.Vector3().crossVectors(edgeA.subVectors(b, a), edgeB.subVectors(c, a));
    if (n.lengthSq() < 1e-9) continue;
    n.normalize();
    const middle = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);
    tint.set(paint(middle, n, Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)));
    for (const p of [a, b, c]) {
      // Source X, Y, Z (up) become Z, X, Y (up), in metres.
      const v = [(p.y - centre.y) / 100, p.z / 100, (p.x - centre.x) / 100];
      const key = [...v.map(x => x.toFixed(3)), ...[n.y, n.z, n.x].map(x => x.toFixed(2)), tint.getHex()].join();
      let id = ids.get(key);
      if (id === undefined) {
        ids.set(key, id = ids.size);
        position.push(...v);
        normal.push(n.y, n.z, n.x);
        color.push(tint.r, tint.g, tint.b);
      }
      index.push(id);
    }
  }
}
assert.ok(index.length, `${source} holds none of the barn's parts`);
const size = new THREE.Box3().setFromArray(position);
assert.ok(Math.abs(size.min.y) < 0.01, 'The barn stands on the ground');
const glb = writeGlb('CityZen scripts/build-barn.mjs', 'barn', [{
  name: 'barn',
  attributes: { POSITION: new Float32Array(position), NORMAL: new Float32Array(normal), COLOR_0: new Float32Array(color) },
  index: ids.size > 65535 ? new Uint32Array(index) : new Uint16Array(index),
}]);
await fs.mkdir(directory, { recursive: true });
await fs.writeFile(new URL('barn.glb', directory), glb);
console.log(JSON.stringify({
  bytes: glb.length, triangles: index.length / 3, vertices: ids.size, parts: [...used],
  min: size.min.toArray().map(v => +v.toFixed(2)), max: size.max.toArray().map(v => +v.toFixed(2)),
}));
