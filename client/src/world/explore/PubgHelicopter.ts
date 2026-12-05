import * as THREE from 'three';

const templates = new Map<string, THREE.Group>();
const pending = new Map<string, Promise<void>>();
function load(kind: 'helicopter' | 'helipad'): Promise<void> {
  if (templates.has(kind)) return Promise.resolve();
  let request = pending.get(kind);
  if (!request) {
    request = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/pubg-helicopter/${kind}.glb`);
      scene.traverse(child => {
        if (child instanceof THREE.Mesh) { child.receiveShadow = true; child.castShadow = true; }
      });
      templates.set(kind, scene);
    }).catch(error => { pending.delete(kind); throw error; });
    pending.set(kind, request);
  }
  return request;
}
export const loadPubgHelicopter = () => load('helicopter');
export const loadPubgHelipad = () => load('helipad');
export const hasPubgHelipad = () => templates.has('helipad');

export function createPubgHelicopter() {
  const object = templates.get('helicopter')!.clone(true);
  object.name = 'pubg-helicopter';
  object.scale.setScalar(0.95);
  return { object, rotor: object.getObjectByName('main-rotor')!, tailRotor: object.getObjectByName('tail-rotor')!, dispose: () => {} };
}

/** Buildings own their cloned geometry/materials; textures stay in the session cache. */
export function createPubgHelipad(): THREE.Group {
  const object = templates.get('helipad')!.clone(true);
  object.name = 'pubg-helipad';
  object.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry = child.geometry.clone();
    child.material = Array.isArray(child.material) ? child.material.map(m => m.clone()) : child.material.clone();
  });
  return object;
}
