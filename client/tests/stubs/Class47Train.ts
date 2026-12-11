import * as THREE from 'three';

/** Stands in for the imported Class 47, which can't load under node: an empty carriage, ready at once. */
export function loadClass47(): Promise<void> {
  return Promise.resolve();
}

export function createClass47Car(index: number, total: number) {
  const mesh = new THREE.Group();
  mesh.name = index === 0 || index === total - 1 ? 'class47-locomotive' : 'class47-coach';
  return { mesh, windowMats: [], lampMat: null, dispose: () => {} };
}
