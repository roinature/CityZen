import * as THREE from 'three';
import { FERRY_CAR_DECK, FERRY_RAMP_HINGE, FERRY_RAMP_STOWED, ferryRampAngle } from './FerryDecks.js';

export const PASSENGER_FERRY_MODEL = 'passenger-ferry';
export const PASSENGER_FERRY_FILE = 'models/passenger-ferry/passenger-ferry.glb';
const WINDOW_MATERIAL = 'dark_panes';
/** The model's ramps are nodes of their own; the one at the bow is hung from a hinge to be lowered. */
const BOW_RAMP = 'bow_ramp';
const BOW_RAMP_HINGE = 'bow-ramp-hinge';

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

/** The car ferry, modelled at game scale: bow along +X, base at Y = 0. Null until the model has loaded. */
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
    if (child.name !== BOW_RAMP) {
      group.add(mesh);
      return;
    }
    const hinge = new THREE.Group();
    hinge.name = BOW_RAMP_HINGE;
    hinge.position.set(FERRY_RAMP_HINGE, FERRY_CAR_DECK, 0);
    mesh.geometry.translate(-FERRY_RAMP_HINGE, -FERRY_CAR_DECK, 0);
    hinge.add(mesh);
    group.add(hinge);
  });
  return group;
}

/** Turns the bow ramp between stowed (0) and down (1) on a quay at this height above the ferry's base. */
export function setFerryBowRamp(ferry: THREE.Object3D, down: number, quay = FERRY_CAR_DECK): void {
  const hinge = ferry.getObjectByName(BOW_RAMP_HINGE);
  const ease = down * down * (3 - 2 * down);
  if (hinge) hinge.rotation.z = (ferryRampAngle(quay) - FERRY_RAMP_STOWED) * ease;
}
