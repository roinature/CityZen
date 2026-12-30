import * as THREE from 'three';
import { UNITS_PER_METRE } from './CarScale.js';

/** Unit-length, grounded GLBs prepared by scripts/import-tripo-vehicles.mjs. */
export const TRIPO_VEHICLES = [
  { id: 'adventure-motorcycle', name: 'Adventure motorcycle', metres: 2.2, bike: true },
  { id: 'ducati-motorcycle', name: 'Ducati motorcycle', metres: 2.1, bike: true },
  { id: 'race-car', name: 'Race car', metres: 4.6 },
  { id: 'sports-car', name: 'Sports car', metres: 4.5 },
  { id: 'police-station-wagon', name: 'Police station wagon', metres: 4.9 },
  { id: 'haunted-carriage', name: 'Haunted carriage', metres: 7.2 },
  { id: 'steampunk-airship', name: 'Steampunk airship', metres: 22, aircraft: true },
] as const;
export type TripoVehicleId = typeof TRIPO_VEHICLES[number]['id'];
export const TRIPO_ROAD_VEHICLES = TRIPO_VEHICLES.filter(spec => !('aircraft' in spec));
interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
const parts = new Map<TripoVehicleId, Part[]>();
const pending = new Map<TripoVehicleId, Promise<void>>();

export function loadTripoVehicle(id: TripoVehicleId): Promise<void> {
  if (parts.has(id)) return Promise.resolve();
  const active = pending.get(id);
  if (active) return active;
  const task = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/tripo-vehicles/${id}.glb`);
    gltf.scene.updateMatrixWorld(true);
    const loaded: Part[] = [];
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      loaded.push({ geometry: child.geometry.clone().applyMatrix4(child.matrixWorld), material: child.material });
      child.geometry.dispose();
    });
    if (!loaded.length) throw new Error(`${id} contains no vehicle geometry`);
    parts.set(id, loaded);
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
  for (const part of loaded) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.scale.setScalar(spec.metres * UNITS_PER_METRE);
  group.userData.trafficScale = group.scale.x;
  group.userData.vehicleModel = id;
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
