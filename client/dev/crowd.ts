import * as THREE from 'three';
import { CrowdRenderer, traits } from '../src/world/people/CrowdRenderer.js';
import { WALK_SPEED, type Walker } from '../src/world/people/Crowd.js';
import { CELL_SIZE } from '@cityzen/shared';
import { WALK_Y } from '../src/world/RoadSurface.js';

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bbbbb);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(3, 6, 4); sun.castShadow = true;
sun.shadow.camera.left = sun.shadow.camera.bottom = -2; sun.shadow.camera.right = sun.shadow.camera.top = 2;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x888888 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = WALK_Y + 0.002; ground.receiveShadow = true; scene.add(ground);
const crowd = new CrowdRenderer();
scene.add(crowd.group);
const walkers: Walker[] = [];
const params0 = new URLSearchParams(location.search);
const seed = Number(params0.get('seed') ?? 0);
for (let i = 0; i < 16; i++) {
  const back = i >= 8;
  const k = i % 8;
  walkers.push({ x: (k - 3.5) * 0.06, z: back ? -0.09 : 0, fx: back ? 0 : 1, fz: back ? 1 : 0.35, look: ((i + 1) * 0.6180339887 + seed) % 1, stride: i * 0.037, scale: 1, idle: back, onRoad: false, presence: 1, child: i % 5 === 2 });
}
if (params0.has('figure')) {
  // One figure of each kind, by index: looks that land on adult f of 19, or with &child on child f of 4.
  walkers.length = 0;
  const f = Number(params0.get('figure'));
  walkers.push({ x: 0, z: 0, fx: 0.5, fz: 1, look: Array.from({ length: 1000 }, (_, k) => k / 1000).find(l => Math.floor(traits(l, [0])[0] * (params0.has('child') ? 4 : 19)) === f)!, stride: 0, scale: 1, idle: !params0.has('walk'), onRoad: false, presence: 1, child: params0.has('child') });
}
const camera = new THREE.PerspectiveCamera(30, 900 / 500, 0.01, 100);
const zoom = Number(params0.get('zoom') ?? 1);
const ly = Number(params0.get('ly') ?? 0.07);
camera.position.set(0.05 * CELL_SIZE / zoom + Number(params0.get('cx') ?? 0), ly - 0.01 + 0.14 / zoom, -0.04 + 0.9 / zoom); camera.lookAt(Number(params0.get('cx') ?? 0), WALK_Y + ly, -0.04);
let last = performance.now();
const params = new URLSearchParams(location.search);
const frozen = params.has('t') ? Number(params.get('t')) : null;
function frame(now: number) {
  const dt = (now - last) / 1000; last = now;
  for (const w of walkers) if (!w.idle) w.stride += frozen !== null ? 0 : WALK_SPEED * dt;
  if (frozen !== null) for (const w of walkers) w.stride = frozen + walkers.indexOf(w) * 0.037;
  void CELL_SIZE;
  crowd.update(dt, walkers);
  renderer.render(scene, camera);
  (window as any).ready = crowd.group.children.some(c => c.name.startsWith("crowd-") && c.name !== "crowd-fallback");
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
