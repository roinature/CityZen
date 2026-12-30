import * as THREE from 'three';

/** The model is life-size in metres, with its front steps towards +z and its middle over the origin. */
const MODEL_WIDTH = 137;
/** Cells the building spans on its 5 × 4 lot, which leaves a strip of lawn around it. A life-size one would need 11 × 9. */
const WIDTH_IN_CELLS = 4.6;
export const REICHSTAG_METRES_TO_CELLS = WIDTH_IN_CELLS / MODEL_WIDTH;

/** What stops a walker, in the model's metres. The front steps are a slope up to the columns. */
const COLLISION_BOXES = [
  { x: 0, z: -7, w: 124, d: 86, top: 31 },
  { x: 0, z: 40, w: 36, d: 8, top: 37 },
  { x: 0, z: 50, w: 30, d: 12, top: 4, walkable: true, slopeLow: 0 },
];

let template: THREE.Mesh[] | undefined;
let pending: Promise<void> | undefined;

export const hasReichstag = (): boolean => Boolean(template);

/** Cache one template; a failed request can be tried again. */
export function loadReichstag(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/reichstag/reichstag.glb`);
    const parts: THREE.Mesh[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Expected one material per Reichstag part');
      const mesh = new THREE.Mesh(child.geometry.applyMatrix4(child.matrixWorld), child.material);
      mesh.name = `reichstag-${child.material.name.toLowerCase()}`;
      parts.push(mesh);
    });
    if (!parts.length) throw new Error('Reichstag contains no meshes');
    template = parts;
  }).catch(error => { pending = undefined; throw error; });
}

/** Independent resources follow the city building disposal contract. */
export function createReichstag(): THREE.Group {
  if (!template) throw new Error('Reichstag has not loaded');
  const group = new THREE.Group();
  group.name = 'reichstag';
  group.userData.collisionBoxes = COLLISION_BOXES;
  for (const part of template) {
    const mesh = new THREE.Mesh(part.geometry.clone(), (part.material as THREE.Material).clone());
    mesh.name = part.name;
    mesh.castShadow = mesh.receiveShadow = true;
    // The boxes above stand in for the mesh, whose bounds would wall off the steps.
    mesh.userData.passable = true;
    group.add(mesh);
  }
  group.scale.setScalar(REICHSTAG_METRES_TO_CELLS);
  group.position.y = 0.03; // on top of the lot's lawn
  return group;
}
