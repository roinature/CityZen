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
  blue: ['0.12,0.32,0.48', .18, .52], cab_glass: ['0.07,0.2,0.24', .3, .22], concrete: ['0.62,0.62,0.59', 0, .9], steel: ['0.5,0.55,0.58', .55, .45],
  dark: ['0.13,0.18,0.22', .1, .79], red: ['0.72,0.16,0.12', 0, .65],
};
for (const [name, [color, metal, rough]] of Object.entries(palette))
  lines.push(`def ${name}(s) = s | mat("${name}", color=(${color}), metallic=${metal}, roughness=${rough})`);
const box = (name, x, y, base, width, depth, height, material) =>
  lines.push(`${name} = ${material}(box(${width},${depth},${height},at=(${x},${y},${base + height / 2})))`);
const cyl = (name, x, y, z, radius, length, axis, material, segs = 24) =>
  lines.push(`${name} = ${material}(cyl(${radius},${length},segs=${segs},axis=${axis},at=(${x},${y},${z})))`);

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
const part = (name, shape, material) => lines.push(`${name} = ${material}(${shape})`);
const n3 = v => Number(v.toFixed(3));
const points = list => `[${list.map(p => `(${p.map(n3).join(',')})`).join(',')}]`;
/** A (y, height) outline drawn out along X, and an (x, height) outline drawn out along Y. */
const alongX = (name, outline, x0, x1, material) =>
  part(name, `extrude2d(${points(outline)},z0=${x0},z1=${x1}) | rot(90,0,0) | rot(0,0,90)`, material);
const alongY = (name, outline, y0, y1, material) =>
  part(name, `extrude2d(${points(outline)},z0=${-y1},z1=${-y0}) | rot(90,0,0)`, material);
const steps = (from, to, count) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);

// Two glazed wings under one long curved roof, which sweeps down over the kerb as a canopy.
const roofAt = y => 4.9 + 2.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, (y - 18) / 20.5)) ** .85);
const roofYs = steps(18, 38, 16);
alongX('wing_roof', [...roofYs.map(y => [y, roofAt(y)]), ...roofYs.toReversed().map(y => [y, roofAt(y) + .32])], -45.5, 43.8, 'roof');
const hallYs = steps(20, 35.2, 10);
alongX('wing_glass', [[35.2, .9], ...hallYs.toReversed().map(y => [y, roofAt(y) + .05]), [20, .9]], -44.2, 43, 'glass');
box('wing_plinth', -.6, 27.6, .2, 87.8, 15.6, .75, 'concrete');
for (const x of [-44.4, 43.2]) alongX(`wing_end_${x < 0 ? 'west' : 'east'}`, [[35.4, .2], ...hallYs.toReversed().map(y => [y, roofAt(y) + .08]), [19.8, .2]], x - .25, x + .25, 'wall');
for (const [side, y] of [['air', 19.93], ['land', 35.27]]) {
  const top = roofAt(y) + .1;
  box(`wing_floor_${side}`, -.6, y, 2.75, 87.4, .2, .42, 'wall');
  steps(-44, 42.8, 28).forEach((x, i) => { if (Math.abs(x) > 11.6) box(`wing_mullion_${side}_${i}`, x, y, .9, .16, .24, top - .9, 'white'); });
}
for (const [i, x] of [-40, -31, -22, 22, 31, 40].entries()) {
  box(`canopy_column_${i}`, x, 37, .2, .3, .3, roofAt(37) - .1, 'steel');
  box(`skylight_${i}`, x, 27, roofAt(27) + .2, 5.6, 2.6, .3, 'glass');
  box(`skylight_frame_${i}`, x, 27, roofAt(27) + .18, 6, 3, .2, 'white');
  box(`roof_plant_${i}`, x - Math.sign(x) * 4.4, 31.5, roofAt(31.5) + .1, 1.7, 2.2, .95, 'steel');
}

// The departures hall: a taller glass vault crossing the wings from kerb to apron.
const vault = (half, rise, spring) => steps(0, Math.PI, 20).map(a => [half * Math.cos(a), spring + rise * Math.sin(a)]);
const hallTop = (x, half, rise, spring) => spring + rise * Math.sqrt(Math.max(0, 1 - (x / half) ** 2));
alongY('hall_glass', [[-10.6, .9], [10.6, .9], ...vault(10.6, 4.9, 4.2)], 13.4, 36.2, 'glass');
box('hall_plinth', 0, 24.8, .2, 21.6, 23.2, .75, 'concrete');
alongY('hall_roof', [...vault(11.7, 5.55, 4.1), ...vault(11.1, 5.05, 4.1).toReversed()], 12.2, 37.8, 'white');
for (const y of [16, 20, 24, 28, 32]) alongY(`hall_skylight_${y}`, [...vault(11.78, 5.63, 4.1).slice(6, 15), ...vault(11.6, 5.45, 4.1).slice(6, 15).toReversed()], y, y + 2, 'glass');
for (const x of [-11.1, 11.1]) box(`hall_wall_${x < 0 ? 'west' : 'east'}`, x, 24.8, .2, .5, 23.2, 4.2, 'wall');
for (const [side, y] of [['air', 13.34], ['land', 36.26]]) {
  for (const [i, x] of [-9, -6, -3, 0, 3, 6, 9].entries()) box(`hall_mullion_${side}_${i}`, x, y, .9, .2, .26, hallTop(x, 10.6, 4.9, 4.2) - .85, 'white');
  box(`hall_floor_${side}`, 0, y, 3.1, 21.2, .22, .34, 'wall');
  box(`hall_transom_${side}`, 0, y, 6, 19.4, .2, .16, 'white');
}

// Boarding bridges. Stands 0, 2 and 4 are where client/src/world/Airport.ts parks its planes, whose forward
// left doors are at `door`; the bridges of the two spare stands are drawn back.
for (const [i, { x, door }] of [{ x: -38, door: 3.8 }, { x: -19 }, { x: 0, door: 2.2 }, { x: 19 }, { x: 38, door: 3.8 }].entries()) {
  const from = [x - 5, x === 0 ? 11.6 : 18], to = door === undefined ? [x - 5, 8.6] : [x - 2.4, door];
  const high = 2.45, low = door === undefined ? 2.1 : 1.45;
  cyl(`bridge_${i}_column`, from[0], from[1], 1.3, .55, 2.2, 'z', 'steel', 16);
  cyl(`bridge_${i}_rotunda`, from[0], from[1], 3.3, 1.3, 1.9, 'z', 'wall', 20);
  cyl(`bridge_${i}_rotunda_roof`, from[0], from[1], 4.32, 1.42, .16, 'z', 'roof', 20);
  box(`bridge_${i}_link`, from[0], from[1] + 1.5, high, 1.7, 1.6, 1.6, 'wall');
  const dx = to[0] - from[0], dy = to[1] - from[1], run = Math.hypot(dx, dy), length = Math.hypot(run, low - high);
  const yaw = Math.atan2(dy, dx) * 180 / Math.PI, pitch = Math.atan2(high - low, run) * 180 / Math.PI;
  /** A box on the sloping tunnel, between two fractions of its length, `up` above its floor. */
  const section = (name, t0, t1, width, height, up, material) => {
    const t = (t0 + t1) / 2;
    part(`bridge_${i}_${name}`, `box(${n3(length * (t1 - t0))},${width},${height}) | rot(0,${n3(pitch)},0) | rot(0,0,${n3(yaw)})`
      + ` | move(${n3(from[0] + dx * t)},${n3(from[1] + dy * t)},${n3(high + (low - high) * t + up + height / 2)})`, material);
  };
  section('tunnel_inner', .05, .6, 1.45, 1.4, .06, 'wall');
  section('tunnel_inner_glass', .12, .53, 1.5, .55, .55, 'glass');
  section('tunnel_outer', .5, .96, 1.75, 1.65, -.04, 'white');
  section('tunnel_outer_glass', .55, .9, 1.8, .6, .55, 'glass');
  section('tunnel_stripe', .55, .9, 1.81, .12, .28, 'blue');
  // The cab at the end, its bellows against the fuselage, on a wheeled lift.
  const cab = door === undefined ? 0 : .12;
  box(`bridge_${i}_cab`, to[0] + cab, to[1], low - .05, 1.9, 2, 1.85, 'wall');
  box(`bridge_${i}_cab_roof`, to[0] + cab, to[1], low + 1.8, 2, 2.1, .12, 'roof');
  box(`bridge_${i}_cab_window`, to[0] + cab, to[1] - 1, low + .75, 1.3, .1, .65, 'glass');
  if (door !== undefined) box(`bridge_${i}_bellows`, to[0] + 1.16, to[1], low, .2, 1.5, 1.6, 'dark');
  const leg = [from[0] + dx * .84, from[1] + dy * .84];
  const floor = high + (low - high) * .84;
  for (const side of [-.62, .62]) {
    box(`bridge_${i}_lift_${side < 0 ? 'a' : 'b'}`, leg[0] + side, leg[1], .45, .2, .24, floor - .4, 'steel');
    cyl(`bridge_${i}_wheel_${side < 0 ? 'a' : 'b'}`, leg[0] + side, leg[1], .46, .26, .24, 'x', 'dark', 14);
  }
  box(`bridge_${i}_axle`, leg[0], leg[1], .4, 1.4, .18, .16, 'steel');
}
// Access road and curb on the public side.
box('front_curb', 0, 38.1, .13, 112, 1.7, .14, 'white');
box('front_road', 0, 40.5, .12, 112, 3, .035, 'runway');
for (let x = -48; x <= 48; x += 12) box(`front_road_dash_${x + 48}`, x, 40.5, .16, 5, .12, .012, 'yellow');
// Control tower: a tapering shaft flaring into a cab whose panes lean outwards.
const tower = (name, outline, material, segs) => part(name, `revolve(${points(outline)},segs=${segs}) | move(50.5,27.5,0)`, material);
tower('tower_base', [[0, .2], [5, .2], [5, 3.7], [0, 3.7]], 'wall', 8);
tower('tower_base_glass', [[0, 1.5], [5.06, 1.5], [5.06, 2.7], [0, 2.7]], 'glass', 8);
tower('tower_base_roof', [[0, 3.7], [5.3, 3.7], [5.3, 4], [0, 4]], 'roof', 8);
tower('tower_shaft', [[0, 4], [2.3, 4], [1.75, 7], [1.5, 11], [1.55, 13.6], [2.1, 15], [3, 15.9], [0, 15.9]], 'concrete', 24);
tower('tower_deck', [[0, 15.9], [3.7, 15.9], [3.7, 16.12], [0, 16.12]], 'steel', 24);
tower('tower_cab_sill', [[0, 16.12], [2.75, 16.12], [2.85, 16.55], [0, 16.55]], 'wall', 8);
tower('tower_cab_glass', [[0, 16.55], [2.8, 16.55], [3.35, 18.3], [0, 18.3]], 'cab_glass', 8);
tower('tower_cab_roof', [[0, 18.3], [3.8, 18.3], [3.75, 18.6], [2, 18.95], [0, 18.95]], 'white', 24);
for (let k = 0; k < 8; k++) {
  const [c, s] = [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)];
  part(`tower_cab_post_${k}`, `tube(${points([[50.5 + 2.82 * c, 27.5 + 2.82 * s, 16.5], [50.5 + 3.37 * c, 27.5 + 3.37 * s, 18.35]])},r=0.07)`, 'white');
  part(`tower_rail_post_${k}`, `tube(${points([[50.5 + 3.6 * c, 27.5 + 3.6 * s, 16.05], [50.5 + 3.6 * c, 27.5 + 3.6 * s, 16.75]])},r=0.035)`, 'steel');
}
part('tower_rail', 'torus(3.6,0.045,segs=32) | move(50.5,27.5,16.75)', 'steel');
for (const z of [8.2, 10.4, 12.6]) box(`tower_slit_${z * 10}`, 50.5, 27.5, z - .6, .4, z < 9 ? 3.6 : 3.2, 1.2, 'glass');
part('tower_radome', 'sphere(0.75,segs=16) | move(51.5,27.5,19.5)', 'white');
cyl('tower_mast', 49.6, 27.5, 20.4, .07, 3.1, 'z', 'steel', 8);
cyl('tower_mast_light', 49.6, 27.5, 22.05, .16, .24, 'z', 'red', 10);
// The aircraft are a model of their own (scripts/build-airliner.mjs), parked by client/src/world/Airport.ts.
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
