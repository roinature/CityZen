// A car runs down a row of bins, benches, signs, lamps and hydrants, to see them knocked over.
// ?speed= the car's speed in cells/s (default 1.4), ?t= seconds to jump to and hold, ?cam=x,y,z,lookX,lookZ.
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { TrashBins } from '../src/world/TrashBins.js';
import { ParkBenches } from '../src/world/ParkBenches.js';
import { StreetSigns } from '../src/world/StreetSigns.js';
import { Streetlights } from '../src/world/Streetlights.js';
import { FireHydrants } from '../src/world/FireHydrants.js';
import { KnockedProps, type KnockableSet } from '../src/world/KnockableProps.js';
import type { CrowdStriker } from '../src/world/people/Crowd.js';
import { WALK_Y } from '../src/world/RoadSurface.js';

const params = new URLSearchParams(location.search);
const speed = Number(params.get('speed') ?? 1.4);
const hold = params.has('t') ? Number(params.get('t')) : null;

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bbbbb);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(3, 6, 4);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x8a8a8a }));
ground.rotation.x = -Math.PI / 2;
ground.position.y = WALK_Y;
scene.add(ground);

const bins = new TrashBins(() => {});
const benches = new ParkBenches(() => {});
const signs = new StreetSigns(() => {});
const lamps = new Streetlights(() => {});
const row = (x0: number) => [0, 1].map(k => ({ x: x0 + k * 0.08, z: (k - 0.5) * 0.06, fx: 0, fz: 1 }));
bins.rebuild(row(0.3));
benches.rebuild(row(0.8));
signs.rebuild(row(1.3).map((p, k) => ({ ...p, upperName: k ? 'Elm St' : 'Main St', lowerName: '1st Ave' })));
lamps.rebuild(row(1.8).map(p => ({ x: p.x, z: p.z, dx: 0, dz: 1 })));
const hydrants = new FireHydrants(() => {});
hydrants.rebuild(row(2.3));
const sets: Array<KnockableSet & { group: THREE.Group }> = [bins, benches, signs, lamps, hydrants];
const knocked = new KnockedProps(() => WALK_Y);
for (const set of sets) {
  scene.add(set.group);
  knocked.add(set);
}
scene.add(knocked.group, knocked.water.group);

const car = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.1), new THREE.MeshStandardMaterial({ color: 0x2255aa }));
scene.add(car);
let carX = -0.6;

const camera = new THREE.PerspectiveCamera(35, 900 / 500, 0.01, 100);
const [cx, cy, cz, lx, lz] = (params.get('cam') ?? '1.1,0.7,1.9,1.1,0').split(',').map(Number);
camera.position.set(cx, cy, cz);
camera.lookAt(lx, 0.1, lz);

const step = (dt: number) => {
  carX += speed * dt;
  car.position.set(carX * CELL_SIZE, WALK_Y + 0.05, 0);
  const striker: CrowdStriker = { x: carX, z: 0, yaw: 0, vx: speed, vz: 0, halfLength: 0.13, halfWidth: 0.05, player: true };
  knocked.update(dt, carX < 3 ? [striker] : [], null);
};

let last = performance.now();
let simulated = 0;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const loaded = sets.every(s => s.items().length > 0);
  if (loaded && hold === null) step(dt);
  else if (loaded) for (; simulated < hold!; simulated += 1 / 60) step(1 / 60);
  renderer.render(scene, camera);
  (window as { ready?: boolean }).ready = loaded && (hold === null || simulated >= hold);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
