import * as THREE from 'three';
import { CAR_SCALE } from './CarScale.js';
import { rigVehicleWheels } from './VehicleWheels.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Load the compact DAF tractor/trailer once; all traffic instances share its mesh buffers. */
export function loadDafTruck(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/daf-xf/daf-xf-2013.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
      child.geometry.dispose();
      loaded.push({ geometry, material: child.material });
    });
    if (!loaded.length) throw new Error('DAF XF GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createDafTruck(createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group(); group.name = 'daf-xf-2013';
  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const shadow = createShadow(); group.add(shadow);
  // The model includes its full trailer, so give it a little more road presence than a car.
  group.scale.setScalar(CAR_SCALE * 1.2);
  rigVehicleWheels(group, 'daf');
  group.userData.disposeVehicle = () => {
    shadow.geometry.dispose(); (shadow.material as THREE.Material).dispose();
  };
  return group;
}
