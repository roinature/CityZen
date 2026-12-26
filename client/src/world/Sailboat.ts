import * as THREE from 'three';

export const SAILBOAT_MODEL = 'sailboat';
export const SAILBOAT_FILE = 'models/sailboat/sailboat.glb';

let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;

/** Modelled in Bob from sailboat.pipe, in cells: bow along +X, waterline at Y = 0. */
export function loadSailboat(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}${SAILBOAT_FILE}`);
    if (!scene.getObjectByName('hull')) throw new Error('Sailboat contains no hull');
    template = scene;
  }).catch(error => {
    pending = undefined;
    console.warn('Sailboat model unavailable; using the procedural vessel.', error);
    throw error;
  });
}

/** Each boat owns its geometry and materials, except the shared window material. */
export function createSailboat(hullColor: number, windows?: THREE.Material): THREE.Group | null {
  if (!template) return null;
  const group = new THREE.Group();
  group.name = SAILBOAT_MODEL;
  template.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const source = child.material as THREE.MeshStandardMaterial;
    const material = source.name === 'portlight' && windows ? windows : source.clone();
    if (source.name === 'hull') (material as THREE.MeshStandardMaterial).color.setHex(hullColor);
    const mesh = new THREE.Mesh(child.geometry.clone(), material);
    mesh.name = child.name;
    group.add(mesh);
  });
  return group;
}
