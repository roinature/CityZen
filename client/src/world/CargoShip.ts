import * as THREE from 'three';
import { FREIGHT_CONTAINER_20, yardContainer } from './FreightContainers.js';

import { FREIGHT_BAY_OFFSETS, FREIGHT_SHIP_LENGTH } from './MaritimeLayout.js';
import { addCargoWeatherDeck, CARGO_DECK_HEIGHT } from './CargoShipDecks.js';

export const CARGO_SHIP_MODEL = 'cargo-ship-09-variant-b';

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

export const CARGO_BAY_NAMES = ['freight-bay-forward', 'freight-bay-aft'] as const;

/** Fit ISO-sized stacks inside the cargo deck, with two top-level bays for the quay cranes. */
export function addShipContainers(ship: THREE.Group, deck: number, length: number): void {
  for (const [i, name] of CARGO_BAY_NAMES.entries()) {
    const bay = new THREE.Group();
    bay.name = name;
    bay.position.set(FREIGHT_BAY_OFFSETS[i] * length, deck, 0);
    bay.add(yardContainer(i === 0 ? 0x973a31 : 0x7b6a38));
    ship.add(bay);
  }
  const rows = length === FREIGHT_SHIP_LENGTH ? [-.37, .37] : [0];
  for (const x of rows) for (const side of [-1, 1]) {
    for (let tier = 0; tier < 2; tier++) {
      const box = yardContainer(side < 0 ? (tier ? 0x893d36 : 0x49647a) : (tier ? 0x62754c : 0x977445));
      box.position.set(x, deck + FREIGHT_CONTAINER_20.h * tier, side * .108);
      ship.add(box);
    }
  }
}

export function createCargoShip(length: number): THREE.Group | null {
  if (!template) return null;
  const group = new THREE.Group();
  group.name = CARGO_SHIP_MODEL;
  template.updateMatrixWorld(true);
  template.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    // The supplied hull's painted stacks are compressed. Replace their material
    // primitives with separate containers of the same dimensions as the yard cargo.
    if (!Array.isArray(child.material) && /^acmat_1[1-9]$/.test(child.material.name)) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).scale(length, length, length);
    const material = Array.isArray(child.material)
      ? child.material.map(m => m.clone()) : child.material.clone();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  if (length === FREIGHT_SHIP_LENGTH) addCargoWeatherDeck(group);
  addShipContainers(group, length === FREIGHT_SHIP_LENGTH ? CARGO_DECK_HEIGHT : .055 * length, length);
  return group;
}
