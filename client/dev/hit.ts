// A car runs through a row of people, to see them knocked down and bleed.
// ?speed= the car's speed in cells/s (default 1.2), ?t= seconds to jump to and hold.
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { CrowdRenderer } from '../src/world/people/CrowdRenderer.js';
import { Crowd, makeRandom, type CrowdStriker, type Walker } from '../src/world/people/Crowd.js';
import { WALK_Y } from '../src/world/RoadSurface.js';

const params = new URLSearchParams(location.search);
const speed = Number(params.get('speed') ?? 1.2);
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

const view = new CrowdRenderer();
scene.add(view.group);
const crowd = new Crowd(makeRandom(4));
const walkers: Walker[] = [];
for (let i = 0; i < 5; i++) {
  walkers.push({ x: 0.2 + i * 0.25, z: (i - 2) * 0.035, fx: 0, fz: 1, look: (i * 0.618 + 0.1) % 1, stride: 0, scale: 1, idle: true, onRoad: false, presence: 1 });
}

const car = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.1), new THREE.MeshStandardMaterial({ color: 0x2255aa }));
scene.add(car);
let carX = -1;

const camera = new THREE.PerspectiveCamera(35, 900 / 500, 0.01, 100);
// ?cam=x,y,z,lookX,lookZ
const [cx, cy, cz, lx, lz] = (params.get('cam') ?? '0.9,0.55,1.3,0.9,0').split(',').map(Number);
camera.position.set(cx, cy, cz);
camera.lookAt(lx, 0, lz);

const step = (dt: number) => {
  carX += speed * dt;
  car.position.set(carX * CELL_SIZE, WALK_Y + 0.05, 0);
  const striker: CrowdStriker = { x: carX, z: 0, yaw: 0, vx: speed, vz: 0, halfLength: 0.13, halfWidth: 0.05 };
  crowd.update(dt, [], [striker]);
  for (let i = walkers.length - 1; i >= 0; i--) {
    // eslint-disable-next-line @typescript-eslint/dot-notation
    if (crowd['struck'](walkers[i] as never, [striker])) walkers.splice(i, 1);
  }
  view.update(dt, walkers, crowd.fallen, crowd.takeHits());
};

let last = performance.now();
let simulated = 0;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const loaded = view.group.children.some(c => c.name.startsWith('crowd-') && c.name !== 'crowd-fallback' && c.name !== 'crowd-foot-shadows');
  // Held: wait for the people to load, then run straight to the moment.
  if (hold === null) step(dt);
  else if (!loaded) view.update(0, walkers);
  else for (; simulated < hold; simulated += 1 / 60) step(1 / 60);
  renderer.render(scene, camera);
  (window as { ready?: boolean }).ready = loaded && (hold === null || simulated >= hold);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
