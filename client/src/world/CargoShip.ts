import * as THREE from 'three';

let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;

/** Keep the source cached; each vessel owns its geometry and materials. */
export function loadCargoShip(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/cargo-ship/cargo-ship.glb`);
    if (!gltf.scene.getObjectByProperty('isMesh', true)) throw new Error('Cargo ship contains no geometry');
    template = gltf.scene;
  }).catch(error => { pending = undefined; throw error; });
}

export function createCargoShip(length: number): THREE.Group | null {
  if (!template) return null;
  const group = new THREE.Group();
  group.name = 'cargo-ship-09-variant-b';
  template.updateMatrixWorld(true);
  template.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(length, length, length);
    const material = Array.isArray(child.material)
      ? child.material.map(m => m.clone()) : child.material.clone();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}
