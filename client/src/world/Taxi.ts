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
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // Baked by img2threejs-taxi: unit length, nose +X, wheels on Y=0.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.52, 0.52, 0.52);
      child.geometry.dispose();
      loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
    });
    if (!loaded.length) throw new Error('Taxi GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

/** A yellow cab; it always wears its own livery, so traffic paint colours do not apply. */
export function createTaxi(createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group(); group.name = 'yellow-cab';
  for (const part of parts) {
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
