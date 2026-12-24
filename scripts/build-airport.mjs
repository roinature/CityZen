import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { loadForma } from 'forma-3d';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const directory = new URL('../client/public/models/airport/', import.meta.url);
const lines = ['units("m")'];
const palette = {
  grass: ['0.31,0.43,0.27', 0, .95], runway: ['0.16,0.19,0.22', 0, .96], runway_twin: ['0.16,0.19,0.22', 0, .96], taxi: ['0.23,0.26,0.29', 0, .95],
  apron: ['0.48,0.51,0.53', 0, .92], white: ['0.9,0.92,0.91', 0, .68], yellow: ['0.94,0.68,0.12', 0, .73],
  roof: ['0.75,0.79,0.79', .15, .62], wall: ['0.69,0.73,0.75', .08, .72], glass: ['0.1,0.24,0.32', .28, .3],
  blue: ['0.12,0.32,0.48', .18, .52], cab_glass: ['0.07,0.2,0.24', .3, .22], concrete: ['0.62,0.62,0.59', 0, .9], steel: ['0.5,0.55,0.58', .55, .45],
  windscreen: ['0.08,0.14,0.18', .3, .25], orange: ['0.9,0.42,0.08', .05, .55], lamp_white: ['0.95,0.93,0.85', 0, .4], lamp_blue: ['0.15,0.3,0.85', 0, .4],
  lamp_green: ['0.15,0.65,0.3', 0, .4], lamp_red: ['0.75,0.12,0.1', 0, .4],
  dark: ['0.13,0.18,0.22', .1, .79], red: ['0.72,0.16,0.12', 0, .65],
};
for (const [name, [color, metal, rough]] of Object.entries(palette))
  lines.push(`def ${name}(s) = s | mat("${name}", color=(${color}), metallic=${metal}, roughness=${rough})`);
/** Upgrade levels the parts being drawn belong to: Airport.ts reads them back from the names. */
let levels = 'at0to3';
const atLevels = (from, to, draw) => { levels = `at${from}to${to}`; draw(); levels = 'at0to3'; };
const part = (name, shape, material) => lines.push(`${levels}_${name} = ${material}(${shape})`);
const box = (name, x, y, base, width, depth, height, material) =>
  part(name, `box(${width},${depth},${height},at=(${x},${y},${base + height / 2}))`, material);
const cyl = (name, x, y, z, radius, length, axis, material, segs = 24) =>
  part(name, `cyl(${radius},${length},segs=${segs},axis=${axis},at=(${x},${y},${z}))`, material);
const n3 = v => Number(v.toFixed(3));
const steps = (from, to, count) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);

// 120 × 84 m site: airside at -Y, landside street at +Y.
box('site', 0, 0, 0, 120, 84, .12, 'grass');
// Runway numbers, each read by a pilot coming in over that end, and the aiming marks planes touch down beside.
const STROKES = { top: [0, 1.75, 2, .5], middle: [0, 0, 2, .5], bottom: [0, -1.75, 2, .5],
  topLeft: [-.75, .875, .5, 2.25], topRight: [.75, .875, .5, 2.25], bottomLeft: [-.75, -.875, .5, 2.25], bottomRight: [.75, -.875, .5, 2.25] };
const DIGITS = { 0: ['top', 'bottom', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'], 9: ['top', 'middle', 'bottom', 'topLeft', 'topRight', 'bottomRight'],
  2: ['top', 'middle', 'bottom', 'topRight', 'bottomLeft'], 7: ['top', 'topRight', 'bottomRight'] };
const light = (name, x, y, material) => cyl(name, x, y, .28, .11, .22, 'z', material, 8);
/**
 * A runway along y, with its paint scaled to its width and its lights: white along it, green and red at its ends.
 * The links to the taxiway at x = ±45 are kept clear of lights on the sides listed in `crossed`.
 */
function runway(id, y, width, material, crossed) {
  const k = width / 12, half = width / 2;
  box(`${id}_paving`, 0, y, .12, 114, width, .07, material);
  for (const end of [-51, 51]) for (const [i, offset] of [-3, -1.8, -.6, .6, 1.8, 3].entries())
    box(`${id}_threshold_${end < 0 ? 'w' : 'e'}_${i}`, end, n3(y + offset * k), .2, 3.5, n3(.36 * Math.sqrt(k)), .018, 'white');
  for (let x = -30; x <= 30; x += 12) box(`${id}_dash_${x + 42}`, x, y, .2, 5, .28, .018, 'white');
  for (const side of [-1, 1]) box(`${id}_edge_${side < 0 ? 's' : 'n'}`, 0, n3(y + side * (half - 1.1 * k)), .2, 108, .12, .015, 'white');
  for (const [number, ahead] of [['09', 1], ['27', -1]]) {
    [...number].forEach((digit, i) => DIGITS[digit].forEach((stroke, j) => {
      const [right, up, w, h] = STROKES[stroke];
      box(`${id}_number_${number}_${i}_${stroke}`, n3(ahead * (up - 46.3)), n3(y - ahead * (right + (i - .5) * 3) * k), .2, h, n3(w * k), .018 + j * .002, 'white');
    }));
    for (const side of [-1, 1]) box(`${id}_aiming_${number}_${side < 0 ? 'a' : 'b'}`, ahead * -33, n3(y + side * 3 * k), .2, 6, n3(1.1 * k), .018, 'white');
  }
  steps(-54, 54, 12).forEach((x, i) => { for (const side of [-1, 1])
    if (!crossed.includes(side) || Math.abs(Math.abs(x) - 45) > 3) light(`${id}_light_${i}_${side < 0 ? 's' : 'n'}`, x, n3(y + side * (half - .4)), 'lamp_white'); });
  for (const x of [-56.4, 56.4]) [-4.5, -3, -1.5, 1.5, 3, 4.5].forEach((offset, i) =>
    light(`${id}_end_light_${x < 0 ? 'w' : 'e'}_${i}`, x, n3(y + offset * k), i % 2 ? 'lamp_red' : 'lamp_green'));
}
// Level 2 lays two narrower runways in the room of one: AirTraffic.ts takes off from the inner and lands on the outer.
atLevels(0, 1, () => runway('runway', -30, 12, 'runway', [1]));
atLevels(2, 3, () => {
  runway('runway_inner', -26, 7, 'runway_twin', [-1, 1]);
  runway('runway_outer', -34.3, 7, 'runway_twin', [1]);
  for (const x of [-45, 45]) box(`runway_cross_${x < 0 ? 'w' : 'e'}`, x, -30.15, .12, 5.5, 1.5, .06, 'taxi');
});
steps(-50, 50, 10).forEach((x, i) => { light(`taxi_light_${i}_s`, x, -21.7, 'lamp_blue'); if (i % 2 === 0) light(`taxi_light_${i}_n`, x, -15, 'lamp_blue'); });
box('parallel_taxiway', 0, -18.5, .12, 106, 5.5, .06, 'taxi');
box('taxi_centerline', 0, -18.5, .19, 103, .16, .018, 'yellow');
for (const x of [-45, 45]) {
  box(`runway_link_${x < 0 ? 'west' : 'east'}`, x, -22, .12, 5.5, 1.7, .06, 'taxi');
  atLevels(0, 1, () => box(`runway_link_far_${x < 0 ? 'west' : 'east'}`, x, -23.4, .12, 5.5, 1.3, .06, 'taxi'));
  box(`link_line_${x < 0 ? 'west' : 'east'}`, x, -21.9, .19, .16, 5.8, .018, 'yellow');
}
box('apron', 0, 2, .12, 111, 33, .08, 'apron');
for (const x of [-38, -19, 0, 19, 38]) {
  box(`gate_stand_${x + 38}`, x, 2, .21, .14, 25, .018, 'yellow');
  box(`gate_stop_${x + 38}`, x, 10.5, .21, 4, .16, .018, 'yellow');
  box(`taxi_spur_${x + 38}`, x, -10.5, .2, .14, 13.5, .018, 'yellow');
}
const points = list => `[${list.map(p => `(${p.map(n3).join(',')})`).join(',')}]`;
/** A (y, height) outline drawn out along X, and an (x, height) outline drawn out along Y. */
const alongX = (name, outline, x0, x1, material) =>
  part(name, `extrude2d(${points(outline)},z0=${x0},z1=${x1}) | rot(90,0,0) | rot(0,0,90)`, material);
const alongY = (name, outline, y0, y1, material) =>
  part(name, `extrude2d(${points(outline)},z0=${-y1},z1=${-y0}) | rot(90,0,0)`, material);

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

// Boarding bridges. Airport.ts parks planes on stands 0, 2 and 4, and from level 1 on the two between as well: their
// forward left doors are at `door`. The bridge of a spare stand is drawn back.
function bridge(i, x, door) {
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
bridge(0, -38, 3.8);
bridge(2, 0, 2.2);
bridge(4, 38, 3.8);
atLevels(0, 0, () => { bridge(1, -19); bridge(3, 19); });
atLevels(1, 3, () => { bridge(1, -19, 3.8); bridge(3, 19, 3.8); });

/** An upper concourse on the roof of a wing, with a glass front each way under a curved roof of its own. */
function upperConcourse(id, x0, x1) {
  const top = y => 9.7 + 1.5 * Math.sin(Math.PI * (y - 21.8) / 12.4);
  const ys = steps(21.8, 34.2, 12), inner = steps(23.2, 32.8, 8), middle = (x0 + x1) / 2, length = x1 - x0;
  alongX(`${id}_glass`, [[32.8, 6], ...inner.toReversed().map(y => [y, top(y) + .05]), [23.2, 6]], x0 + .4, x1 - .4, 'glass');
  alongX(`${id}_roof`, [...ys.map(y => [y, top(y)]), ...ys.toReversed().map(y => [y, top(y) + .28])], x0 - .8, x1 + .8, 'white');
  for (const x of [x0 + .2, x1 - .2]) alongX(`${id}_end_${x < middle ? 'w' : 'e'}`, [[33, 5.6], ...inner.toReversed().map(y => [y, top(y) + .08]), [23, 5.6]], x - .2, x + .2, 'wall');
  for (const [side, y] of [['air', 23.13], ['land', 32.87]]) {
    box(`${id}_sill_${side}`, middle, y, 6.2, length, .2, 1.25, 'blue');
    steps(x0 + .3, x1 - .3, 10).forEach((x, i) => box(`${id}_mullion_${side}_${i}`, n3(x), y, 7.3, .16, .22, n3(top(y) - 7.2), 'white'));
  }
}
atLevels(1, 3, () => upperConcourse('concourse_b', -43, -13.4));
atLevels(3, 3, () => {
  upperConcourse('concourse_c', 13.4, 41.6);
  // A glazed lantern along the crown of the departures hall.
  alongY('lantern_glass', [[-2.6, 9.2], [2.6, 9.2], [2.6, 10.5], [-2.6, 10.5]], 14, 36, 'glass');
  alongY('lantern_roof', [...vault(3.3, .9, 10.5), [-3.3, 10.35], [3.3, 10.35]], 13.2, 36.8, 'roof');
  for (const y of steps(14, 36, 11)) for (const x of [-2.65, 2.65]) box(`lantern_post_${Math.round(y)}_${x < 0 ? 'w' : 'e'}`, x, y, 9.2, .14, .16, 1.3, 'white');
  // The cargo terminal west of the passenger one, with its doors on the apron, and containers along the apron's edge.
  box('cargo_hall', -53.2, 27.8, .2, 11.6, 14, 6.6, 'wall');
  box('cargo_band', -53.2, 27.8, 5.2, 11.7, 14.1, .9, 'orange');
  alongX('cargo_roof', [[20.2, 6.8], [35.4, 6.8], [35.4, 7], [27.8, 8.1], [20.2, 7]], -59.3, -47.1, 'roof');
  for (const [i, x] of [-57, -53.2, -49.4].entries()) {
    box(`cargo_door_${i}`, x, 20.75, .25, 2.9, .12, 3.7, 'steel');
    for (let k = 0; k < 4; k++) box(`cargo_door_rib_${i}_${k}`, x, 20.68, .9 + k * .85, 2.9, .06, .1, 'dark');
    box(`cargo_dock_light_${i}`, x, 20.65, 4.25, 1.2, .2, .2, 'lamp_white');
  }
  box('cargo_yard', -53.2, 19.4, .12, 11.6, 2.9, .08, 'taxi');
  const colours = ['blue', 'orange', 'red', 'steel', 'white', 'blue', 'red', 'orange', 'steel'];
  let n = 0;
  for (const [y, high] of [[-9.5, 1], [-3.2, 2], [3.1, 3], [9.4, 2]]) for (let k = 0; k < high; k++) {
    const colour = colours[n];
    box(`container_${n}`, -54, y, .2 + k * 2.45, 2.3, 5.9, 2.4, colour);
    for (const side of [-1.17, 1.17]) for (const along of [-2, -1, 0, 1, 2]) box(`container_rib_${n}_${side < 0 ? 'w' : 'e'}_${along + 2}`, -54 + side, y + along, .35 + k * 2.45, .06, .14, 2.1, colour);
    n++;
  }
});
// Floodlights over the apron: Airport.ts draws the pools of light under them.
for (const [i, x] of [-48, -28, 28, 47.5].entries()) {
  cyl(`flood_${i}_mast`, x, 18, 5.2, .14, 10, 'z', 'steel', 10);
  cyl(`flood_${i}_foot`, x, 18, .4, .4, .4, 'z', 'concrete', 12);
  box(`flood_${i}_bar`, x, 18, 10.1, 2.6, .25, .2, 'steel');
  for (const [k, dx] of [-.95, 0, .95].entries()) {
    box(`flood_${i}_head_${k}`, x + dx, 17.75, 10.2, .7, .35, .5, 'dark');
    box(`flood_${i}_lamp_${k}`, x + dx, 17.55, 10.25, .58, .08, .4, 'lamp_white');
  }
}

// Vehicles parked on the apron, clear of the wings of planes on stands 0, 2 and 4. Each faces +X before it is turned.
const vehicle = (name, x, y, yaw, pieces) => pieces.forEach(([piece, px, py, base, w, d, h, material, round], i) => {
  const shape = piece === 'wheel' ? `cyl(${w / 2},${d},segs=12,axis=y)` : round ? `cyl(${d / 2},${w},segs=16,axis=x)` : `box(${w},${d},${h})`;
  part(`${name}_${piece}_${i}`, `${shape} | move(${px},${py},${n3(base + h / 2)}) | rot(0,0,${yaw}) | move(${x},${y},.2)`, material);
});
const wheels = (xs, half, radius) => xs.flatMap(x => [
  ...[-half, half].map(y => ['wheel', x, y, 0, radius * 2, .16, radius * 2, 'dark']),
  ...[-half, half].map(y => ['hub', x, y + (y < 0 ? -.015 : .015), radius * .45, radius * 1.1, .16, radius * 1.1, 'steel']),
]);
const baggageTrain = (name, x, y, yaw, carts) => vehicle(name, x, y, yaw, [
  ...wheels([-.52, .52], .42, .18), ['tug', 0, 0, .18, 1.65, .92, .42, 'yellow'], ['bumper', .84, 0, .2, .08, .9, .14, 'dark'],
  ['headlight_l', .84, -.28, .4, .06, .14, .1, 'lamp_white'], ['headlight_r', .84, .28, .4, .06, .14, .1, 'lamp_white'],
  ['seat', -.28, 0, .6, .42, .68, .38, 'dark'], ['roof', -.24, 0, 1.38, .98, .92, .06, 'yellow'],
  ['post', -.66, 0, .6, .06, .84, .78, 'dark'], ['post', .2, 0, .6, .05, .84, .78, 'windscreen'],
  ...Array.from({ length: carts }, (_, i) => -2.1 - i * 1.95).flatMap((cx, i) => [
    ...wheels([cx - .48, cx + .48], .42, .14), ['bar', cx + .96, 0, .22, .55, .06, .06, 'steel'], ['bed', cx, 0, .28, 1.55, .94, .1, 'steel'],
    ['bags', cx - .35, .08, .38, .62, .64, .42, i % 2 ? 'blue' : 'red'], ['bags', cx + .32, -.1, .38, .56, .6, .34, 'dark'], ['cover', cx, 0, 1.12, 1.6, .96, .05, 'blue'],
    ['post', cx - .74, 0, .38, .05, .88, .74, 'steel'], ['post', cx + .74, 0, .38, .05, .88, .74, 'steel'],
  ]),
]);
// Low-profile airport ramp Jet-A fuel bowser, scaled to human (~1.87 m) and regional jet (~15 m span) proportions.
const fuelTruck = (name, x, y, yaw) => vehicle(name, x, y, yaw, [
  ...wheels([-1.45, -.78, 1.38], .58, .24),
  ['frame', 0, 0, .28, 4.3, .92, .16, 'dark'],
  ['bumper_f', 2.18, 0, .26, .1, 1.28, .18, 'steel'],
  ['bumper_r', -2.16, 0, .26, .1, 1.18, .16, 'steel'],
  ['tank', -.65, 0, .46, 2.75, 1.08, 1.08, 'white', true],
  ['stripe', -.65, 0, .44, .36, 1.12, 1.12, 'red', true],
  ['walkway', -.65, 0, 1.54, 2.1, .38, .05, 'steel'],
  ['hose_box', -2.02, 0, .44, .28, .92, .56, 'steel'],
  ['hose_reel', -2.17, 0, .58, .08, .36, .36, 'dark'],
  ['cab', 1.52, 0, .38, 1.16, 1.28, 1.16, 'red'],
  ['grille', 2.11, 0, .44, .05, .72, .32, 'dark'],
  ['headlight_l', 2.11, -.46, .48, .05, .18, .12, 'lamp_white'],
  ['headlight_r', 2.11, .46, .48, .05, .18, .12, 'lamp_white'],
  ['windscreen', 1.84, 0, .96, .58, 1.16, .44, 'windscreen'],
  ['mirror_l', 1.88, -.68, .96, .08, .08, .22, 'dark'],
  ['mirror_r', 1.88, .68, .96, .08, .08, .22, 'dark'],
  ['beacon', 1.48, 0, 1.54, .16, .16, .1, 'orange'],
]);
fuelTruck('fuel_0', 50.8, 8, 90);
fuelTruck('fuel_1', 50.8, 0, 90);
fuelTruck('fuel_2', -50.5, 11, -90);
baggageTrain('baggage_1', -9.5, 8, 90, 3);
baggageTrain('baggage_2', -50.5, 0, -90, 2);
const towTractor = (name, x, y, yaw) => vehicle(name, x, y, yaw, [
  ...wheels([-.8, .8], .56, .24), ['body', 0, 0, .22, 2.6, 1.26, .54, 'orange'], ['bumper', 1.32, 0, .22, .08, 1.24, .18, 'dark'],
  ['cab', -.55, 0, .76, .88, 1.08, .54, 'windscreen'], ['roof', -.55, 0, 1.3, 1.02, 1.16, .06, 'orange'],
  ['headlight_l', 1.31, -.4, .48, .05, .16, .1, 'lamp_white'], ['headlight_r', 1.31, .4, .48, .05, .16, .1, 'lamp_white'],
  ['bar', 2.2, 0, .32, 1.9, .1, .1, 'steel'],
]);
atLevels(0, 0, () => {
  baggageTrain('baggage_0', 23.5, 11.5, 180, 3);
  towTractor('tow_0', 24.5, 2, 90);
  vehicle('stairs_0', -24.5, 4, 90, [
    ...wheels([-.95, .95], .46, .2), ['frame', 0, 0, .28, 2.9, .96, .16, 'white'],
    ...Array.from({ length: 8 }, (_, i) => ['step', -1.2 + i * .29, 0, .42 + i * .13, .32, .88, .09, 'steel']),
    ['landing', 1.26, 0, 1.44, .82, .96, .08, 'steel'], ['leg', 1.26, 0, .44, .16, .82, 1.0, 'white'],
    ['rail_l', 0, -.46, 1.1, 2.6, .05, .55, 'steel'], ['rail_r', 0, .46, 1.1, 2.6, .05, .55, 'steel'],
  ]);
});
// With every stand in use they wait between the wingtips instead.
atLevels(1, 3, () => { baggageTrain('baggage_0', 28.5, 8, 90, 3); towTractor('tow_0', -28.5, 3, 90); });
// The catering truck: AirTraffic.ts drives one out to each plane. Airport.ts takes it off the site by its name.
levels = 'truck';
vehicle('body', 0, 0, 0, [
  ...wheels([-1.05, 1.15], .54, .24), ['frame', 0, 0, .28, 3.8, .9, .16, 'dark'],
  ['cab', 1.38, 0, .36, .95, 1.24, .96, 'orange'], ['windscreen', 1.56, 0, .82, .62, 1.14, .4, 'windscreen'],
  ['box', -.6, 0, .68, 2.65, 1.26, 1.2, 'white'], ['stripe', -.6, 0, 1.1, 2.67, 1.28, .22, 'orange'], ['deck', 1.02, 0, 1.32, .8, 1.18, .06, 'steel'],
]);
levels = 'at0to3';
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

/** Positions as 16-bit fractions of this many metres, under 2 mm apart; normals as bytes. No texture coordinates. */
const EXTENT = 60;
function pack(batches) {
  const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = [], materials = [], used = new Map();
  let offset = 0;
  const view = (array, target, byteStride) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength), padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    padded.set(bytes);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target, ...(byteStride && { byteStride }) });
    chunks.push(padded);
    offset += padded.length;
    return bufferViews.length - 1;
  };
  for (const [name, { material, geometries }] of batches) {
    if (!used.has(material)) {
      const [color, metallicFactor, roughnessFactor] = palette[material];
      used.set(material, materials.push({ name: material, pbrMetallicRoughness: { baseColorFactor: [...color.split(',').map(Number), 1], metallicFactor, roughnessFactor } }) - 1);
    }
    const vertices = new Map(), position = [], normal = [], index = [], low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const { attributes } of geometries) for (let i = 0; i < attributes.position.count; i++) {
      const p = [0, 1, 2].map(k => Math.round(attributes.position.getComponent(i, k) / EXTENT * 32767));
      const n = [0, 1, 2].map(k => Math.round(attributes.normal.getComponent(i, k) * 127));
      const key = [...p, ...n].join();
      if (!vertices.has(key)) {
        vertices.set(key, vertices.size);
        position.push(...p, 0); normal.push(...n, 0);
        p.forEach((v, k) => { low[k] = Math.min(low[k], v); high[k] = Math.max(high[k], v); });
      }
      index.push(vertices.get(key));
    }
    const wide = vertices.size > 65535, count = vertices.size;
    const attribute = (array, componentType, stride, bounds) => accessors.push({ bufferView: view(array, 34962, stride), componentType, normalized: true, count, type: 'VEC3', ...bounds }) - 1;
    const primitive = { material: used.get(material), attributes: {
      POSITION: attribute(Int16Array.from(position), 5122, 8, { min: low, max: high }), NORMAL: attribute(Int8Array.from(normal), 5120, 4),
    } };
    primitive.indices = accessors.push({ bufferView: view(wide ? Uint32Array.from(index) : Uint16Array.from(index), 34963), componentType: wide ? 5125 : 5123, count: index.length, type: 'SCALAR' }) - 1;
    nodes.push({ name, mesh: meshes.push({ name, primitives: [primitive] }) - 1, scale: [EXTENT, EXTENT, EXTENT] });
  }
  const text = Buffer.from(JSON.stringify({
    asset: { version: '2.0', generator: 'CityZen build-airport.mjs' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: offset }],
  }));
  const json = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)]), header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + offset, 8); header.writeUInt32LE(json.length, 12); header.write('JSON', 16);
  binHeader.writeUInt32LE(offset, 0); binHeader.write('BIN\0', 4);
  return Buffer.concat([header, json, binHeader, ...chunks]);
}

const kernel = await loadForma(), session = kernel.createSession();
try {
  const observation = session.eval(source, { strict: true });
  assert.ok(observation.ok, observation.text);
  for (const [name, part] of Object.entries(observation.parts)) {
    assert.ok(part.watertight && part.consistent_winding, name);
    assert.equal(part.non_manifold_edges + part.boundary_edges + part.degenerate_faces + part.nan_verts, 0, name);
  }
  const exported = session.exportSceneBytes();
  const { scene } = await new GLTFLoader().parseAsync(exported.buffer.slice(exported.byteOffset, exported.byteOffset + exported.byteLength), '');
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene), size = bounds.getSize(new THREE.Vector3());
  assert.ok(size.x <= 120.001 && size.z <= 84.001, `Lot bounds: ${size.toArray()}`);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
  // One mesh for each set of levels and material.
  const batches = new Map();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = `${/^(at\dto\d|truck)_/.exec(mesh.name)[1]}_${mesh.material.name}`;
    const geometry = mesh.geometry.toNonIndexed().applyMatrix4(mesh.matrixWorld);
    if (!batches.has(name)) batches.set(name, { material: mesh.material.name, geometries: [] });
    batches.get(name).geometries.push(geometry);
  });
  const glb = pack(batches);
  await fs.writeFile(new URL('airport.glb', directory), glb);
  const triangles = [0, 1, 2, 3].map(level => [...batches].reduce((sum, [name, { geometries }]) => {
    const [, from, to] = /^at(\d)to(\d)/.exec(name) ?? [0, 0, 3];
    return level < from || level > to ? sum : sum + geometries.reduce((n, g) => n + g.attributes.position.count / 3, 0);
  }, 0));
  assert.ok(Math.max(...triangles) < 26000, `Triangle budget: ${triangles}`);
  const result = { generator: 'forma-3d@0.4.4', lotCells: [10, 7], dimensionsMetres: size.toArray().map(n3), trianglesByLevel: triangles, meshes: batches.size, bytes: glb.length, strictGeometry: true };
  await fs.writeFile(new URL('validation.json', directory), JSON.stringify(result, null, 2) + '\n');
  console.log(result);
  // The preview shows the airport fully upgraded.
  const preview = kernel.createSession();
  try {
    preview.eval(source.split('\n').filter(line => !/^(at\dto[012]|truck)_/.test(line)).join('\n'), { strict: true });
    await fs.writeFile(new URL('preview.png', directory), preview.exportScenePngBytes(1200));
  } finally { preview.free(); }
} finally { session.free(); }
