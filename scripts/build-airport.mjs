import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadForma } from 'forma-3d';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const directory = new URL('../client/public/models/airport/', import.meta.url);
const lines = ['units("m")'];
const palette = {
  grass: ['0.31,0.43,0.27', 0, .95], runway: ['0.16,0.19,0.22', 0, .96], taxi: ['0.23,0.26,0.29', 0, .95],
  apron: ['0.48,0.51,0.53', 0, .92], white: ['0.9,0.92,0.91', 0, .68], yellow: ['0.94,0.68,0.12', 0, .73],
  roof: ['0.75,0.79,0.79', .15, .62], wall: ['0.69,0.73,0.75', .08, .72], glass: ['0.1,0.24,0.32', .28, .3],
  blue: ['0.12,0.32,0.48', .18, .52], dark: ['0.13,0.18,0.22', .1, .79], red: ['0.72,0.16,0.12', 0, .65],
};
for (const [name, [color, metal, rough]] of Object.entries(palette))
  lines.push(`def ${name}(s) = s | mat("${name}", color=(${color}), metallic=${metal}, roughness=${rough})`);
const box = (name, x, y, base, width, depth, height, material) =>
  lines.push(`${name} = ${material}(box(${width},${depth},${height},at=(${x},${y},${base + height / 2})))`);
const cyl = (name, x, y, z, radius, length, axis, material) =>
  lines.push(`${name} = ${material}(cyl(${radius},${length},segs=24,axis=${axis},at=(${x},${y},${z})))`);

// 120 × 84 m site: airside at -Y, landside street at +Y.
box('site', 0, 0, 0, 120, 84, .12, 'grass');
box('runway', 0, -30, .12, 114, 12, .07, 'runway');
for (const end of [-51, 51]) {
  for (const offset of [-3, -1.8, -.6, .6, 1.8, 3])
    box(`threshold_${end < 0 ? 'west' : 'east'}_${Math.round((offset + 3) * 10)}`, end, -30 + offset, .2, 3.5, .36, .018, 'white');
}
for (let x = -42; x <= 42; x += 12) box(`runway_dash_${x + 42}`, x, -30, .2, 5, .28, .018, 'white');
for (const y of [-34.9, -25.1]) box(`runway_edge_${y < -30 ? 'south' : 'north'}`, 0, y, .2, 108, .12, .015, 'white');
box('parallel_taxiway', 0, -18.5, .12, 106, 5.5, .06, 'taxi');
box('taxi_centerline', 0, -18.5, .19, 103, .16, .018, 'yellow');
for (const x of [-45, 45]) {
  box(`runway_link_${x < 0 ? 'west' : 'east'}`, x, -23.5, .13, 5.5, 9.5, .06, 'taxi');
  box(`link_line_${x < 0 ? 'west' : 'east'}`, x, -23.5, .2, .16, 9, .018, 'yellow');
}
box('apron', 0, 2, .12, 111, 33, .08, 'apron');
for (const x of [-38, -19, 0, 19, 38]) {
  box(`gate_stand_${x + 38}`, x, 2, .21, .14, 25, .018, 'yellow');
  box(`gate_stop_${x + 38}`, x, 10.5, .21, 4, .16, .018, 'yellow');
  box(`taxi_spur_${x + 38}`, x, -10.5, .2, .14, 13.5, .018, 'yellow');
}
// Terminal roof follows the reference's central hall and two long piers.
box('terminal_body', 0, 27.5, .2, 88, 16, 5.3, 'wall');
box('terminal_glass_front', 0, 19.42, .6, 84, .16, 3.6, 'glass');
box('terminal_roof', 0, 27.5, 5.5, 90, 17.5, .48, 'roof');
box('terminal_roof_ridge', 0, 27.5, 5.98, 86, 1.2, .12, 'white');
box('central_concourse', 0, 13.2, .2, 23, 13, 4.6, 'wall');
box('central_concourse_roof', 0, 13.2, 4.8, 24, 14, .4, 'roof');
cyl('rotunda', 0, 18, 5.3, 7.6, .55, 'z', 'white');
cyl('rotunda_skylight', 0, 18, 5.87, 3.3, .18, 'z', 'glass');
for (const x of [-35, -17.5, 17.5, 35]) {
  const id = x < 0 ? `n${-x}`.replace('.', '_') : `p${x}`.replace('.', '_');
  box(`bridge_${id}`, x, 14.5, 2.25, 2.1, 10.2, 1.5, 'wall');
  box(`bridge_glass_${id}`, x, 14.5, 3.08, 1.75, 9.8, .48, 'glass');
  box(`bridge_roof_${id}`, x, 14.5, 3.75, 2.4, 10.4, .15, 'roof');
  box(`gate_head_${id}`, x, 9.3, 2.1, 3.1, 2, 1.7, 'blue');
}
// Access road and curb on the public side.
box('front_curb', 0, 38.1, .13, 112, 1.7, .14, 'white');
box('front_road', 0, 40.5, .12, 112, 3, .035, 'runway');
for (let x = -48; x <= 48; x += 12) box(`front_road_dash_${x + 48}`, x, 40.5, .16, 5, .12, .012, 'yellow');
// Control tower sits on the right-hand end of the terminal.
box('tower_base', 49, 27.5, .2, 9, 9, 5.8, 'wall');
box('tower_roof', 49, 27.5, 6, 9.8, 9.8, .3, 'roof');
cyl('tower_shaft', 49, 27.5, 9.9, 2, 7.3, 'z', 'wall');
cyl('tower_cab', 49, 27.5, 14, 3.4, 1.2, 'z', 'glass');
cyl('tower_cap', 49, 27.5, 14.7, 3.8, .24, 'z', 'roof');
// Parked narrowbody aircraft: fuselage aligned with each gate stand.
for (const [i, x] of [-38, 0, 38].entries()) {
  const y = i === 1 ? -1.8 : -1;
  box(`aircraft_${i}_fuselage`, x, y, .9, 2.5, 14, 2, 'white');
  box(`aircraft_${i}_cockpit`, x, y + 6.8, 1.6, 2.1, 1.4, .24, 'dark');
  box(`aircraft_${i}_wing`, x, y - 1.8, 1.55, 19, 2.1, .23, 'white');
  box(`aircraft_${i}_wing_left_tip`, x - 9.6, y - 2, 1.55, 1.2, 1.5, .32, 'white');
  box(`aircraft_${i}_wing_right_tip`, x + 9.6, y - 2, 1.55, 1.2, 1.5, .32, 'white');
  box(`aircraft_${i}_tailplane`, x, y - 6, 1.8, 7, 1.1, .2, 'white');
  box(`aircraft_${i}_fin`, x, y - 6, 2.5, .4, 2.6, 2.5, i === 1 ? 'red' : 'blue');
  for (const side of [-1, 1]) cyl(`aircraft_${i}_engine_${side < 0 ? 'left' : 'right'}`, x + side * 4.2, y - 2.4, 1.05, .65, 2.3, 'y', 'dark');
}
const source = lines.join('\n') + '\n';
await fs.writeFile(new URL('airport.forma', directory), source);
const session = (await loadForma()).createSession();
try {
  const observation = session.eval(source, { strict: true });
  assert.ok(observation.ok, observation.text);
  for (const [name, part] of Object.entries(observation.parts)) {
    assert.ok(part.watertight && part.consistent_winding, name);
    assert.equal(part.non_manifold_edges + part.boundary_edges + part.degenerate_faces + part.nan_verts, 0, name);
  }
  const glb = session.exportSceneBytes();
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  let triangles = 0, meshes = 0;
  scene.traverse(child => { if (child.isMesh) { meshes++; triangles += (child.geometry.index?.count ?? child.geometry.attributes.position.count) / 3; } });
  assert.equal(meshes, Object.keys(observation.parts).length);
  assert.ok(triangles < 18000, `Triangle budget: ${triangles}`);
  assert.ok(size.x <= 120.001 && size.z <= 84.001, `Lot bounds: ${size.toArray()}`);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  await fs.writeFile(new URL('airport.glb', directory), glb);
  await fs.writeFile(new URL('preview.png', directory), session.exportScenePngBytes(1200));
  const result = { generator: 'forma-3d@0.4.4', lotCells: [10, 7], dimensionsMetres: size.toArray(), triangles, meshes, bytes: glb.byteLength, strictGeometry: true };
  await fs.writeFile(new URL('validation.json', directory), JSON.stringify(result, null, 2) + '\n');
  console.log(result);
} finally { session.free(); }
