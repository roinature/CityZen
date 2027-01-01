import * as THREE from 'three';
import { MODERN_MODEL_FOLDER } from './modernSites.js';

/** The model is in metres, its price sign and the lane between shop and pumps towards +z, its middle over the origin. */
const MODEL_WIDTH = 11.84;
const WIDTH_IN_CELLS = 0.94;
const SCALE = WIDTH_IN_CELLS / MODEL_WIDTH;
/** The model's paving, in its metres. It lies flush with the lot, which cars drive on. */
const PAVING = 0.2;
const LOT_TOP = 0.034;

/** What stops a walker or a car, in the model's metres. The lane between is open from the street to the back. */
const COLLISION_BOXES = [
  { x: -3.7, z: -0.45, w: 3.7, d: 6.8, top: 3.1 },
  { x: 3, z: -0.1, w: 1.4, d: 5.2, top: 2.85 },
  { x: 3.9, z: 3.76, w: 0.66, d: 0.2, top: 2.5 },
  { x: 0, z: 0, w: 9.3, d: 6.8, bottom: 4.2, top: 5.2 },
];

let template: THREE.Mesh[] | undefined;
let pending: Promise<void> | undefined;

export const hasGasStation = (): boolean => Boolean(template);

/** Cache one template; a failed request can be tried again. */
export function loadGasStation(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
  ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
      .loadAsync(`${import.meta.env.BASE_URL}${MODERN_MODEL_FOLDER}/gas-station.glb`);
    const parts: THREE.Mesh[] = [];
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (child instanceof THREE.Mesh) parts.push(new THREE.Mesh(child.geometry.applyMatrix4(child.matrixWorld), child.material));
    });
    if (!parts.length) throw new Error('Gas station contains no meshes');
    template = parts;
  }).catch(error => { pending = undefined; throw error; });
}

/** Independent resources follow the city building disposal contract. */
export function createGasStation(): THREE.Group {
  if (!template) throw new Error('Gas station has not loaded');
  const group = new THREE.Group();
  group.name = 'gas-station';
  group.userData.collisionBoxes = COLLISION_BOXES;
  for (const part of template) {
    const mesh = new THREE.Mesh(part.geometry.clone(), (part.material as THREE.Material).clone());
    mesh.castShadow = mesh.receiveShadow = true;
    // The boxes above stand in for the mesh, whose bounds would wall off the forecourt.
    mesh.userData.passable = true;
    group.add(mesh);
  }
  group.scale.setScalar(SCALE);
  group.position.y = LOT_TOP - PAVING * SCALE;
  return group;
}
