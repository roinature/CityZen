import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { CAR_SCALE } from './CarScale.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load once, only when traffic first needs a yellow cab. Geometry and materials stay shared. */
export function loadTaxi(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/taxi/taxi.glb`);
    parts = prepareTaxi(gltf.scene);
  }).catch(error => { pending = undefined; throw error; });
}

/** Bake-space GLB scene -> shared, traffic-scale parts (kept separate so it can be tested offline). */
export function prepareTaxi(scene: THREE.Object3D): Part[] {
  const loaded: Part[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    // Baked by img2threejs-taxi: unit length, nose +X, wheels on Y=0. A full-size sedan, so a
    // little longer than the 0.52 compacts (the police cruiser is 0.54).
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.55, 0.55, 0.55);
    child.geometry.dispose();
    loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
  });
  if (!loaded.length) throw new Error('Taxi GLB contains no geometry');
  return loaded;
}

/** A yellow cab; it always wears its own livery, so traffic paint colours do not apply. */
export function createTaxi(createShadow: () => THREE.Mesh, prepared: Part[] | undefined = parts): THREE.Group | null {
  if (!prepared) return null;
  const group = new THREE.Group(); group.name = 'yellow-cab';
  for (const part of prepared) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    // Match ordinary traffic: use a contact shadow instead of redrawing sun shadows.
    group.add(mesh);
  }
  const shadow = createShadow(); group.add(shadow);
  group.scale.setScalar(CAR_SCALE);
  group.userData.disposeVehicle = () => {
    shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(group, 'taxi');
  return group;
}
