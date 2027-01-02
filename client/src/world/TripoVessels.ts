import * as THREE from 'three';
import type { BoatKind } from './BoatManager.js';
import { extraModelUrl } from './ExtraModels.js';

/**
 * Modern ships from the user's Tripo files, prepared by scripts/import-tripo-cars.mjs (TRIPO_VESSELS).
 * Each is one mesh a unit long, bow to +X, with its keel at Y = 0.
 */
export interface TripoVessel {
  id: string;
  name: string;
  description: string;
  /** The traffic it sails as, which sets its speed and the channels it keeps to. */
  kind: BoatKind;
  /** In cells. */
  length: number;
  beam: number;
  /** Depth of the keel below the waterline, as a share of the length. */
  draft: number;
  /** Where it goes: 'berths' calls at the docks of its kind, 'passing' never comes in, and 'night' passes only after dark. */
  sails: 'berths' | 'passing' | 'night';
}

// The freight port works containers from its own ship and the ferry terminal loads cars onto its own ferry, so
// these cargo ships call at the harbor only, and these ferries sail past.
export const TRIPO_VESSELS: readonly TripoVessel[] = [
  { id: 'dark-sail-yacht', name: 'Dark-sailed yacht', description: 'A cruising yacht with teak decks and charcoal sails. Visits marinas and fishing docks.', kind: 'sailboat', length: 0.7, beam: 0.25, draft: 0.03, sails: 'berths' },
  { id: 'white-sloop', name: 'White sloop', description: 'A tall white racing cruiser. Visits marinas and fishing docks.', kind: 'sailboat', length: 0.7, beam: 0.23, draft: 0.1, sails: 'berths' },
  { id: 'racing-dinghy', name: 'Racing dinghy', description: 'A blue two-hander heeling in the wind with its crew hiked out. Visits marinas and fishing docks.', kind: 'sailboat', length: 0.46, beam: 0.18, draft: 0.03, sails: 'berths' },
  { id: 'general-freighter', name: 'General freighter', description: 'A white coaster with containers in its open hold. Calls at the harbor.', kind: 'cargo', length: 3.1, beam: 0.6, draft: 0.03, sails: 'berths' },
  { id: 'supply-ship', name: 'Supply ship', description: 'A blue offshore supply ship with a tall funnel. Calls at the harbor.', kind: 'cargo', length: 2.5, beam: 0.9, draft: 0.08, sails: 'berths' },
  { id: 'container-feeder', name: 'Container feeder', description: 'An old short-sea ship with containers stacked on its foredeck. Calls at the harbor.', kind: 'cargo', length: 2.9, beam: 0.73, draft: 0.045, sails: 'berths' },
  { id: 'island-ferry', name: 'Island ferry', description: 'A cream overnight ferry with green decks that sails past the city.', kind: 'ferry', length: 3.3, beam: 0.69, draft: 0.025, sails: 'passing' },
  { id: 'commuter-ferry', name: 'Commuter ferry', description: 'A fast passenger ferry with two glazed decks that sails past the city.', kind: 'ferry', length: 1.9, beam: 0.57, draft: 0.04, sails: 'passing' },
  { id: 'coast-guard-cutter', name: 'Coast guard cutter', description: 'A red and white cutter that patrols open water.', kind: 'superyacht', length: 2.4, beam: 0.58, draft: 0.04, sails: 'passing' },
  { id: 'attack-craft', name: 'Fast attack craft', description: 'A small navy boat in grey camouflage that patrols open water.', kind: 'superyacht', length: 1.2, beam: 0.39, draft: 0.06, sails: 'passing' },
  { id: 'attack-submarine', name: 'Attack submarine', description: 'A navy submarine running on the surface.', kind: 'superyacht', length: 2.2, beam: 0.24, draft: 0.06, sails: 'passing' },
  { id: 'flying-dutchman', name: 'Flying Dutchman', description: 'A three-master that never makes port. Passes some nights and is gone by morning.', kind: 'superyacht', length: 1.8, beam: 0.5, draft: 0.05, sails: 'night' },
  { id: 'ghost-ship', name: 'Ghost ship', description: 'A black hull hung with tentacles and torn sails. Passes some nights and is gone by morning.', kind: 'superyacht', length: 1.7, beam: 0.61, draft: 0.06, sails: 'night' },
];

const templates = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }>();
const pending = new Map<string, Promise<void>>();

export const tripoVessel = (id: string): TripoVessel | undefined => TRIPO_VESSELS.find(vessel => vessel.id === id);
export const hasTripoVessel = (id: string): boolean => templates.has(id);

export function loadTripoVessel(id: string): Promise<void> {
  if (templates.has(id)) return Promise.resolve();
  let task = pending.get(id);
  if (!task) {
    task = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
    ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
      const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(extraModelUrl(id, 'models/tripo-vessels'));
      scene.updateMatrixWorld(true);
      scene.traverse(child => {
        if (child instanceof THREE.Mesh) templates.set(id, { geometry: child.geometry.applyMatrix4(child.matrixWorld), material: child.material });
      });
      if (!templates.has(id)) throw new Error(`${id} contains no mesh`);
    }).finally(() => pending.delete(id));
    pending.set(id, task);
  }
  return task;
}

/** The vessel at its size in cells, floating at Y = 0; null until it has loaded. */
export function createTripoVessel(id: string): THREE.Group | null {
  const template = templates.get(id), vessel = tripoVessel(id);
  if (!template || !vessel) return null;
  const group = new THREE.Group();
  group.name = id;
  // Each vessel owns its geometry and material, which go when it does. The pictures are shared.
  const mesh = new THREE.Mesh(template.geometry.clone(), template.material.clone());
  mesh.scale.setScalar(vessel.length);
  mesh.position.y = -vessel.draft * vessel.length;
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}
