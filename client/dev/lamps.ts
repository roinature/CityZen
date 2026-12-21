// The police car, taxi and fire truck with their lamps lit (brake and hazards, at night), to check where the lamps sit.
// ?view=front|rear|side  ?only=police|taxi|fire for a close-up  ?day to see them in daylight.
import * as THREE from 'three';
import { createServiceVehicleMesh, type ServiceKind } from '../src/world/ServiceVehicles.js';
import { CarLights } from '../src/world/CarLights.js';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'front';
const day = params.has('day');

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: true });
const scene = new THREE.Scene();
scene.background = new THREE.Color(day ? 0x9bbbbb : 0x0c1424);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, day ? 1.4 : 0.35));
const sun = new THREE.DirectionalLight(day ? 0xffffff : 0x8899cc, day ? 2.5 : 0.5);
sun.position.set(3, 6, 4);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x3a3d44 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const lights = new CarLights(scene);
lights.setNight(!day);
const only = params.get('only') as ServiceKind | null;
const kinds: ServiceKind[] = only ? [only] : ['police', 'taxi', 'fire'];
const vehicles = kinds.map((kind, i) => {
  const { group } = createServiceVehicleMesh(kind);
  group.position.set(0, 0, only ? 0 : (i - 1) * 0.5);
  scene.add(group);
  return group;
});

const camera = new THREE.PerspectiveCamera(30, 1200 / 520, 0.01, 50);
if (view === 'front') camera.position.set(1.6, 0.35, 0.25);
else if (view === 'rear') camera.position.set(-1.6, 0.35, 0.25);
else camera.position.set(0.5, 0.3, 2.1);
if (only) camera.position.multiplyScalar(0.42).add(new THREE.Vector3(0, 0, view === 'side' ? 0 : 0.35));
camera.lookAt(0, 0.06, 0);

const state = { brake: true, left: true, right: true };
renderer.setAnimationLoop(() => {
  lights.begin();
  for (const v of vehicles) lights.add(v, state);
  lights.end();
  renderer.render(scene, camera);
  (window as any).loaded = vehicles.map(v => v.name).join(',');
});
