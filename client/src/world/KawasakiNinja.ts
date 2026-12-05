import * as THREE from 'three';
import { rigVehicleWheels } from './VehicleWheels.js';
import { CAR_SCALE } from './CarScale.js';

interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

/** Share the colored motorcycle and rider geometry across the traffic fleet. */
export function loadKawasakiNinja(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kawasaki-ninja/kawasaki-ninja.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      // Unit-length GLB, +X forward, Y-up. A 2.1m bike is about half a car's length.
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(0.28, 0.28, 0.28);
      child.geometry.dispose();
      loaded.push({ geometry, material: child.material });
    });
    if (!loaded.length) throw new Error('Kawasaki Ninja GLB contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createKawasakiNinja(createShadow: () => THREE.Mesh): THREE.Group | null {
  if (!parts) return null;
  const group = new THREE.Group();
  group.name = 'kawasaki-ninja-zx10r-2007';
  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const shadow = createShadow();
  shadow.scale.set(0.54, 1, 0.4);
  group.add(shadow);
  group.scale.setScalar(CAR_SCALE);
  group.userData.disposeVehicle = () => {
    shadow.geometry.dispose();
    (shadow.material as THREE.Material).dispose();
  };
  rigVehicleWheels(group, 'kawasaki');
  return group;
}
