import { gunPartOf, gunRigSpecOf, prepareGunParts, installVehicleGunRig, type GunPart, type GunRigSpec } from './VehicleGunRig.js';
import * as THREE from 'three';
import { UNITS_PER_METRE } from './CarScale.js';
import { extraModelUrl } from './ExtraModels.js';

/**
 * Unit-length, grounded GLBs prepared by scripts/import-tripo-vehicles.mjs and import-tripo-cars.mjs.
 * A `long` car would stick out of a parking bay, so it is only met on the road.
 * A `bus` runs from the bus depots (see ServiceVehicles.ts). It gives where the line signs go at each end, in
 * the model's own units: x, y, width, and the lean of the surface there (radians, negative leaning back).
 * Most come with a pack: see ExtraModels.ts for which can be met now.
 * A `tank` is never in traffic: it stands in the yard of a modern town's barracks.
 */
export const TRIPO_VEHICLES = [
  { id: 'adventure-motorcycle', name: 'Adventure motorcycle', metres: 2.2, bike: true },
  { id: 'ducati-motorcycle', name: 'Ducati motorcycle', metres: 2.1, bike: true },
  { id: 'race-car', name: 'Race car', metres: 4.6 },
  { id: 'sports-car', name: 'Sports car', metres: 4.5 },
  { id: 'police-station-wagon', name: 'Police station wagon', metres: 4.9 },
  { id: 'haunted-carriage', name: 'Haunted carriage', metres: 7.2, long: true },
  { id: 'fifties-coupe', name: 'Fifties coupe', metres: 5 },
  { id: 'drag-muscle-car', name: 'Drag-strip muscle car', metres: 4.9 },
  { id: 'tailfin-coupe', name: 'Tailfin coupe', metres: 5.7, long: true },
  { id: 'lead-sled', name: 'Lead sled', metres: 5.2 },
  { id: 'hot-rod-coupe', name: 'Hot rod coupe', metres: 4.7 },
  { id: 'six-wheel-camper', name: 'Six-wheel camper', metres: 6.6, long: true },
  { id: 'bubble-car', name: 'Bubble car', metres: 2.4 },
  { id: 'eighties-hatchback', name: 'Eighties hatchback', metres: 3.8 },
  { id: 'ecto-1', name: 'Ecto-1', metres: 6.4, long: true },
  { id: 'military-jeep', name: 'Military jeep', metres: 3.5 },
  { id: 'wasteland-racer', name: 'Wasteland racer', metres: 5 },
  { id: 'rusty-muscle-car', name: 'Rusty muscle car', metres: 5.3 },
  { id: 'vintage-saloon', name: 'Vintage saloon', metres: 4.1 },
  { id: 'tin-snail', name: 'Tin snail', metres: 3.8 },
  { id: 'brass-era-tourer', name: 'Brass-era tourer', metres: 3.9 },
  { id: 'seventies-station-wagon', name: 'Seventies station wagon', metres: 5.4 },
  { id: 'white-pickup', name: 'White pickup', metres: 4.7 },
  { id: 'off-road-pickup', name: 'Off-road pickup', metres: 4.7 },
  { id: 'cafe-racer', name: 'Café racer', metres: 2.1, bike: true },
  { id: 'blue-bus', name: 'Blue city bus', metres: 10.5, bus: { front: [0.497, 0.206, 0.13, -0.093], rear: [-0.5, 0.17, 0.11, 0.01] } },
  { id: 'blue-minibus', name: 'Blue minibus', metres: 8, bus: { front: [0.395, 0.335, 0.15, -0.792], rear: [-0.489, 0.335, 0.13, -0.164] } },
  { id: 'city-bus', name: 'Green and white city bus', metres: 10, bus: { front: [0.471, 0.262, 0.15, -0.279], rear: [-0.49, 0.268, 0.14, -0.122] } },
  { id: 'futuristic-bus', name: 'Futuristic transit bus', metres: 7.5, bus: { front: [0.46, 0.277, 0.2, 0.069], rear: [-0.487, 0.288, 0.11, -0.001] } },
  { id: 'jitney-bus', name: 'Jitney bus', metres: 7.5, bus: { front: [0.46, 0.262, 0.15, -0.316], rear: [-0.48, 0.295, 0.13, -0.098] } },
  { id: 'school-bus', name: 'School bus', metres: 8.5, bus: { front: [0.303, 0.306, 0.13, 0.017], rear: [-0.481, 0.3, 0.08, 0.099] } },
  { id: 'transit-bus', name: 'Transit bus', metres: 10, bus: { front: [0.479, 0.266, 0.15, 0.026], rear: [-0.491, 0.27, 0.13, 0.002] } },
  { id: 'white-bus', name: 'White midibus', metres: 7, bus: { front: [0.45, 0.366, 0.22, -0.172], rear: [-0.49, 0.368, 0.18, -0.068] } },
  { id: 'yellow-city-bus', name: 'Yellow city bus', metres: 10.5, bus: { front: [0.48, 0.25, 0.15, -0.167], rear: [-0.501, 0.25, 0.13, -0.114] } },
  { id: 'abrams-tank', name: 'M1 Abrams', metres: 7.5, tank: true },
  { id: 'steampunk-airship', name: 'Steampunk airship', metres: 22, aircraft: true },
] as const;
export type TripoVehicleId = typeof TRIPO_VEHICLES[number]['id'];
export type TripoBikeId = Extract<typeof TRIPO_VEHICLES[number], { bike: true }>['id'];
export type TripoBusId = Extract<typeof TRIPO_VEHICLES[number], { bus: object }>['id'];
export type TripoRoadVehicleId = Exclude<TripoVehicleId, 'steampunk-airship' | TripoBusId>;
export const TRIPO_ROAD_VEHICLES = TRIPO_VEHICLES.filter(spec => !('aircraft' in spec) && !('bus' in spec) && !('tank' in spec));
export const TRIPO_BUSES = TRIPO_VEHICLES.filter(spec => 'bus' in spec);
/** How much heavier than a car a tank is for its size. */
const TANK_DENSITY = 12;
interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
const parts = new Map<TripoVehicleId, { body: Part[]; gunParts: GunPart[]; gunSpec?: GunRigSpec }>();
const pending = new Map<TripoVehicleId, Promise<void>>();

export function loadTripoVehicle(id: TripoVehicleId): Promise<void> {
  if (parts.has(id)) return Promise.resolve();
  const active = pending.get(id);
  if (active) return active;
  const task = Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(extraModelUrl(id, 'models/tripo-vehicles'));
    gltf.scene.updateMatrixWorld(true);
    const loaded: Part[] = [];
    const gunParts: GunPart[] = [], gunSpec = gunRigSpecOf(gltf.scene);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld), part = gunPartOf(child);
      if (part && gunSpec) gunParts.push({ geometry, material: child.material, part });
      else loaded.push({ geometry, material: child.material });
      child.geometry.dispose();
    });
    if (!loaded.length) throw new Error(`${id} contains no vehicle geometry`);
    if (gunSpec) prepareGunParts(gunParts, gunSpec, new THREE.Vector3());
    parts.set(id, { body: loaded, gunParts, gunSpec });
  }).finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}

/** Shared geometry and textures; only the contact shadow belongs to this instance. */
export function createTripoVehicle(id: TripoVehicleId, createShadow?: () => THREE.Mesh): THREE.Group | null {
  const loaded = parts.get(id);
  if (!loaded) return null;
  const spec = TRIPO_VEHICLES.find(entry => entry.id === id)!;
  const group = new THREE.Group();
  group.name = id;
  for (const part of loaded.body) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  installVehicleGunRig(group, loaded.gunParts, loaded.gunSpec);
  group.scale.setScalar(spec.metres * UNITS_PER_METRE);
  group.userData.trafficScale = group.scale.x;
  group.userData.vehicleModel = id;
  if ('tank' in spec) Object.assign(group.userData, { density: TANK_DENSITY, armoured: true, hasLights: false });
  if (id === 'haunted-carriage') group.userData.draft = { drawnBy: 'horse', build: 'coach' };
  group.userData.disposeVehicle = () => {}; // The loader owns cached geometry and materials.
  if (createShadow) {
    const shadow = createShadow();
    shadow.scale.set(1.9, 1, 1.9);
    group.add(shadow);
    group.userData.disposeVehicle = () => {
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
    };
  }
  return group;
}

/** Height of a line sign for its width: the shape of the picture ServiceVehicles draws on it. */
const SIGN_ASPECT = 92 / 512;

/** A bus with a sign at each end, hidden until it is given a line so the painted display shows. */
export function createTripoBus(id: TripoBusId): THREE.Group | null {
  const group = createTripoVehicle(id);
  if (!group) return null;
  const { bus } = TRIPO_BUSES.find(entry => entry.id === id)!;
  const signs = [bus.front, bus.rear].map(([x, y, width, lean], i) => {
    const end = i ? -1 : 1;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, width * SIGN_ASPECT), new THREE.MeshStandardMaterial({ roughness: .6 }));
    const up = new THREE.Vector3(end * Math.sin(lean), Math.cos(lean), 0);
    const out = new THREE.Vector3(end * Math.cos(lean), -Math.sin(lean), 0);
    sign.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(out), up, out));
    sign.position.set(x, y, 0);
    sign.name = 'bus-line-sign';
    sign.visible = false;
    group.add(sign);
    return sign;
  });
  group.userData.disposeVehicle = () => {
    for (const sign of signs) { sign.geometry.dispose(); sign.material.dispose(); }
  };
  return group;
}
