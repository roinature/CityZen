import * as THREE from 'three';

export const PASSENGER_FERRY_MODEL = 'passenger-ferry';
export const PASSENGER_FERRY_FILE = 'models/passenger-ferry/passenger-ferry.glb';
const WINDOW_MATERIAL = 'dark_panes';

let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;

/** Keep the source cached; each vessel owns its geometry and materials. */
export function loadPassengerFerry(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${PASSENGER_FERRY_FILE}`);
    if (!scene.getObjectByProperty('isMesh', true)) throw new Error('Passenger ferry contains no geometry');
    scene.updateMatrixWorld(true);
    template = scene;
  }).catch(error => {
    console.warn('Passenger ferry model unavailable; using the procedural vessel.', error);
    throw error;
  });
}

/** Modelled at game scale: bow along +X, base at Y = 0. Null until the model has loaded. */
export function createPassengerFerry(windowMaterial?: THREE.Material): THREE.Group | null {
  if (!template) return null;
  const group = new THREE.Group();
  group.name = PASSENGER_FERRY_MODEL;
  template.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const source = child.material as THREE.Material;
    const mesh = new THREE.Mesh(
      child.geometry.clone().applyMatrix4(child.matrixWorld),
      windowMaterial && source.name === WINDOW_MATERIAL ? windowMaterial : source.clone(),
    );
    mesh.name = child.name;
    group.add(mesh);
  });
  return group;
}
