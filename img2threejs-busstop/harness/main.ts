import * as THREE from 'three';
import {
  createBusStopShelterModel, createBusStopShelterLookDevLights, createBusStopShelterEnvironment,
  frameBusStopShelterCamera, configureBusStopShelterRenderer,
} from '../src/createObjectModel';

const q = new URLSearchParams(location.search);
const az = Number(q.get('az') ?? 0), el = Number(q.get('el') ?? 4);
const mode = (q.get('light') ?? 'reference') as 'neutral' | 'grazing' | 'reference';
const W = 1280, H = 882;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
configureBusStopShelterRenderer(renderer);
renderer.shadowMap.enabled = true;
renderer.toneMappingExposure = Number(q.get('exp') ?? 0.72);
document.body.style.margin = '0';
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aa0a4);
scene.environment = createBusStopShelterEnvironment(renderer);
const model = createBusStopShelterModel();
scene.add(model);
scene.add(createBusStopShelterLookDevLights(mode));
const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 100);
// frame on the shelter (roof + posts), not the pavement slab / pole / bin, to match the reference crop
model.updateMatrixWorld(true);
const fb = new THREE.Box3();
for (const id of ['roof-assembly', 'post-left', 'post-right']) {
  const n = (model.userData.sculptRuntime as any).nodes[id];
  if (n) fb.expandByObject(n);
}
const fs = fb.getSize(new THREE.Vector3()), fc = fb.getCenter(new THREE.Vector3());
const proxy = new THREE.Mesh(new THREE.BoxGeometry(fs.x, fs.y, fs.x * 0.01));
proxy.position.copy(fc); proxy.updateMatrixWorld(true);
frameBusStopShelterCamera(camera, proxy, { margin: 1.12, azimuthDeg: az, elevationDeg: el });
if (q.get('strip')) {
  // unlit, map-stripped evidence render: flat grey MeshBasicMaterial, no maps, no lights/env, plain background
  scene.environment = null; scene.background = new THREE.Color(0xffffff);
  scene.traverse((o: any) => { if (o.isLight) o.visible = false; if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ color: 0x555555 }); });
}
let frames = 0;
function tick() {
  renderer.render(scene, camera);
  frames += 1;
  if (frames === 120) (window as any).__ready = true; // textures load async; give them ~2 s of frames
  requestAnimationFrame(tick);
}
tick();
(window as any).__runtime = model.userData.sculptRuntime;
