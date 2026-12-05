import * as THREE from 'three';

let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;

/** Geometry, materials and atlas are cached for the session, not per flight. */
export function loadSeahawk(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/seahawk/seahawk.glb`);
    if (!gltf.scene.getObjectByName('main-rotor') || !gltf.scene.getObjectByName('tail-rotor')) {
      gltf.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.dispose();
        for (const mat of Array.isArray(child.material) ? child.material : [child.material]) {
          (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose();
        }
      });
      throw new Error('Seahawk rotor pivots are missing');
    }
    gltf.scene.traverse(child => {
      if (child instanceof THREE.Mesh) { child.receiveShadow = true; child.castShadow = false; }
    });
    template = gltf.scene;
  }).catch(error => { pending = undefined; throw error; });
}

export function createSeahawk() {
  if (!template) throw new Error('Seahawk is not loaded');
  const object = template.clone(true);
  object.name = 'sh-60b-seahawk';
  object.scale.setScalar(0.95);
  return {
    object,
    rotor: object.getObjectByName('main-rotor')!,
    tailRotor: object.getObjectByName('tail-rotor')!,
    // Instances own transforms only. The shared template owns GPU resources.
    dispose: () => {},
  };
}
