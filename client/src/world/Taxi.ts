import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load once, only when a Taxi Station first sends out a cab. Geometry and materials stay shared. */
export function loadTaxi(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/taxi/taxi.glb`);
    parts = prepareTaxi(gltf.scene);
  }).catch(error => { pending = undefined; throw error; });
}

/** Loader scale for the unit-length taxi GLB. */
export const TAXI_SCALE = 0.40;

/** Bake-space GLB scene -> shared, traffic-scale parts (kept separate so it can be tested offline). */
export function prepareTaxi(scene: THREE.Object3D): Part[] {
  const loaded: Part[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    // Baked by img2threejs-taxi: unit length, nose +X, wheels on Y=0. Under the service wrapper's
    // 0.9 this lands at ~0.36, a full-size sedan a little longer than traffic (~0.34) and a
    // little shorter than the police cruiser (~0.385).
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(TAXI_SCALE, TAXI_SCALE, TAXI_SCALE);
    child.geometry.dispose();
    loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
  });
  if (!loaded.length) throw new Error('Taxi GLB contains no geometry');
  return loaded;
}

/**
 * A yellow cab body, as sent out by a Taxi Station (see ServiceVehicles): wheels rigged to spin,
 * no shadow or traffic scale of its own (the service vehicle wrapper supplies both).
 */
export function createTaxiBody(prepared: Part[] | undefined = parts): THREE.Group | null {
  if (!prepared) return null;
  const group = new THREE.Group(); group.name = 'imported-taxi';
  for (const part of prepared) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // Geometry and materials are shared by every cab, so there is nothing per-cab to free.
  group.userData.disposeVehicle = () => {};
  rigVehicleWheels(group, 'taxi');
  return group;
}
