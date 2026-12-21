// Vehicles with their lamps lit (brake and hazards, at night), to check where the lamps sit.
// ?view=front|rear|side  ?only=<key> for a close-up of one (keys below)  ?day to see them in daylight.  ?zoom= camera distance (1 = the trio's).
import * as THREE from 'three';
import { createServiceVehicleMesh } from '../src/world/ServiceVehicles.js';
import { CarLights } from '../src/world/CarLights.js';
import { createContactShadow } from '../src/world/CarManager.js';
import { CAR_SCALE } from '../src/world/CarScale.js';
import { createPickupTruck, loadPickupTruck } from '../src/world/PickupTruck.js';
import { createCheetah, loadCheetah } from '../src/world/Cheetah.js';
import { createMiniCountryman, loadMiniCountryman } from '../src/world/MiniCountryman.js';
import { createCivic, loadCivic } from '../src/world/Civic.js';
import { createFiesta, loadFiesta } from '../src/world/Fiesta.js';
import { createKansaiSpirit, loadKansaiSpirit } from '../src/world/KansaiSpirit.js';
import { createKawasakiNinja, loadKawasakiNinja } from '../src/world/KawasakiNinja.js';
import { createDafTruck, loadDafTruck } from '../src/world/DafTruck.js';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'front';
const day = params.has('day');
const only = params.get('only');

const paint = 0xd0d6de;
/** Each vehicle's key, how to load it and how to make one; scaled as traffic draws it. */
const VEHICLES: Record<string, [() => Promise<unknown>, () => THREE.Group | null]> = {
  police: [async () => {}, () => createServiceVehicleMesh('police').group],
  taxi: [async () => {}, () => createServiceVehicleMesh('taxi').group],
  fire: [async () => {}, () => createServiceVehicleMesh('fire').group],
  pickup: [loadPickupTruck, () => createPickupTruck(paint, createContactShadow)],
  cheetah: [loadCheetah, () => createCheetah(paint, createContactShadow)],
  mini: [loadMiniCountryman, () => createMiniCountryman(paint, createContactShadow)],
  civic: [loadCivic, () => createCivic(paint, createContactShadow)],
  fiesta: [loadFiesta, () => createFiesta(paint, createContactShadow)],
  kansai: [loadKansaiSpirit, () => createKansaiSpirit(paint, createContactShadow)],
  kawasaki: [loadKawasakiNinja, () => createKawasakiNinja(createContactShadow)],
  daf: [loadDafTruck, () => createDafTruck(createContactShadow)],
};
const keys = only ? [only] : (params.get('set') ?? 'police,taxi,fire').split(',');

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
const vehicles: THREE.Group[] = [];
for (const [i, key] of keys.entries()) {
  const [load, create] = VEHICLES[key];
  await load();
  const group = create()!;
  // Service vehicles carry their own scale; the everyday cars are scaled by traffic.
  if (!['police', 'taxi', 'fire'].includes(key) && group.scale.x === 1) group.scale.setScalar(CAR_SCALE);
  group.position.set(0, 0, keys.length > 1 ? (i - (keys.length - 1) / 2) * 0.5 : 0);
  scene.add(group);
  vehicles.push(group);
}

const camera = new THREE.PerspectiveCamera(30, 1200 / 520, 0.01, 50);
const far = Number(params.get('zoom') ?? (only ? 0.42 : Math.max(1, keys.length / 3)));
if (view === 'front') camera.position.set(1.6, 0.35, 0.25);
else if (view === 'rear') camera.position.set(-1.6, 0.35, 0.25);
else camera.position.set(0.5, 0.3, 2.1);
camera.position.multiplyScalar(far);
if (only && view !== 'side') camera.position.z += 0.35;
camera.lookAt(0, 0.06, 0);

const state = { brake: true, left: true, right: true };
renderer.setAnimationLoop(() => {
  lights.begin();
  for (const v of vehicles) lights.add(v, state);
  lights.end();
  renderer.render(scene, camera);
  (window as any).loaded = vehicles.map(v => v.name).join(',');
});
