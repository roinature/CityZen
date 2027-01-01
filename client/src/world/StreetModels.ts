import * as THREE from 'three';

/**
 * Street equipment from the user's Tripo files, prepared by scripts/import-tripo-cars.mjs (TRIPO_STREET).
 * Rollers are one unit long, nose to +X. Signals are in metres, standing on y = 0 with their lamps to +Z.
 */
export const STREET_MODELS = [
  { id: 'cab-roller', name: 'Cab road roller', description: 'A yellow tandem roller with a glazed cab. Works on new roads in modern towns.' },
  { id: 'open-roller', name: 'Open road roller', description: 'An old yellow tandem roller without a roof. Works on new roads in modern towns.' },
  { id: 'canopy-roller', name: 'Canopy road roller', description: 'An orange tandem roller under a white canopy. Works on new roads in modern towns.' },
  { id: 'signal-arm', name: 'Mast arm traffic light', description: 'Reaches out over the lanes at the large junctions of modern towns.' },
  { id: 'signal-post', name: 'Traffic light', description: 'Stands at the ordinary signalled crossings of modern towns.' },
  { id: 'signal-walk', name: 'Pedestrian light', description: 'Shows people on foot when to cross at the signals of modern towns.' },
] as const;
export type StreetModelId = typeof STREET_MODELS[number]['id'];
export const ROLLERS = ['cab-roller', 'open-roller', 'canopy-roller'] as const satisfies readonly StreetModelId[];
/** A compact tandem roller, fitted to the width of one street. */
export const ROLLER_METRES = 3.6;

export interface StreetModel { geometry: THREE.BufferGeometry; material: THREE.Material }
const ready = new Map<StreetModelId, StreetModel>();
const pending = new Map<StreetModelId, Promise<StreetModel>>();

/** The model, if it has loaded. Its geometry and material are shared by every user. */
export const streetModel = (id: StreetModelId): StreetModel | undefined => ready.get(id);

export function loadStreetModel(id: StreetModelId): Promise<StreetModel> {
  const loaded = ready.get(id);
  if (loaded) return Promise.resolve(loaded);
  let task = pending.get(id);
  if (!task) {
    task = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
    ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${import.meta.env.BASE_URL}models/tripo-street/${id}.glb`);
      gltf.scene.updateMatrixWorld(true);
      let model: StreetModel | undefined;
      gltf.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        model = { geometry, material: child.material };
        child.geometry.dispose();
      });
      if (!model) throw new Error(`${id} contains no mesh`);
      ready.set(id, model);
      return model;
    }).finally(() => pending.delete(id));
    pending.set(id, task);
  }
  return task;
}
