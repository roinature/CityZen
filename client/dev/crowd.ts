import * as THREE from 'three';
import { CrowdRenderer } from '../src/world/people/CrowdRenderer.js';
import { WALK_SPEED, type Walker } from '../src/world/people/Crowd.js';
import { CELL_SIZE } from '@cityzen/shared';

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
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const crowd = new CrowdRenderer();
scene.add(crowd.group);
const walkers: Walker[] = [];
for (let i = 0; i < 9; i++) walkers.push({ x: (i - 4) * 0.04, z: 0, fx: i % 2 ? 1 : 0.3, fz: i % 2 ? 0.2 : 1, variant: i % 3, stride: i * 0.037, scale: 1, idle: i === 8, onRoad: false, presence: 1 });
const camera = new THREE.PerspectiveCamera(30, 900 / 500, 0.01, 100);
camera.position.set(0.05 * CELL_SIZE, 0.16, 0.75); camera.lookAt(0, 0.07, 0);
let last = performance.now();
const params = new URLSearchParams(location.search);
const frozen = params.has('t') ? Number(params.get('t')) : null;
function frame(now: number) {
  const dt = (now - last) / 1000; last = now;
  for (const w of walkers) if (!w.idle) w.stride += frozen !== null ? 0 : WALK_SPEED * dt;
  if (frozen !== null) for (const w of walkers) w.stride = frozen + walkers.indexOf(w) * 0.037;
  crowd.update(dt, walkers);
  renderer.render(scene, camera);
  (window as any).ready = crowd.group.children.some(c => c.name.startsWith('crowd-rp'));
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
