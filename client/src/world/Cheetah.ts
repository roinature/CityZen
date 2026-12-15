import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { CAR_SCALE } from './CarScale.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load once, only when traffic first needs a cheetah. Geometry stays shared. */
export function loadCheetah(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/cheetah/cheetah.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // The source GLB is unit length, nose +X, with its wheels on Y=0.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.53, 0.53, 0.53);
      child.geometry.dispose();
      loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
    });
    if (!loaded.length) throw new Error('Cheetah GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createCheetah(color: number, createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group(); group.name = 'generic-supercar-cheetah';
  const owned: THREE.Material[] = [];
  for (const part of parts) {
    let material = part.material;
    if (material.name === 'cheetah-paint') {
      material = material.clone(); material.color.setHex(color); owned.push(material);
      material.userData.paint = true; // The one thing that differs between cars: see CarBatches.
    }
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.receiveShadow = true;
    // Match ordinary traffic: use a contact shadow instead of redrawing sun shadows.
    group.add(mesh);
  }
  const shadow = createShadow(); group.add(shadow);
  group.scale.setScalar(CAR_SCALE);
  group.userData.disposeVehicle = () => {
    for (const material of owned) material.dispose();
    shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(group, 'cheetah');
  return group;
}
