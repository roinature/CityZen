import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The Forma source spans 120 × 84 metres, mapped to the airport's 10 × 7 tiles.
const METRES_TO_TILES = 1 / 12;
let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;

export const hasAirport = (): boolean => Boolean(template);

export function loadAirport(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/airport/airport.glb`);
    const batches = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Expected one material per airport part');
      const key = child.material.uuid;
      const batch = batches.get(key) ?? { material: child.material, geometries: [] as THREE.BufferGeometry[] };
      batch.geometries.push(child.geometry.clone().applyMatrix4(child.matrixWorld));
      batches.set(key, batch);
      child.geometry.dispose();
    });
    const result = new THREE.Group();
    for (const { material, geometries } of batches.values()) {
      const geometry = mergeGeometries(geometries);
      geometries.forEach(g => g.dispose());
      if (!geometry) throw new Error('Could not batch airport geometry');
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      result.add(mesh);
    }
    if (!result.children.length) throw new Error('Airport contains no meshes');
    template = result;
  }).catch(error => { pending = undefined; throw error; });
}

export function createAirport(): THREE.Group {
  if (!template) throw new Error('Airport has not loaded');
  const group = new THREE.Group();
  group.name = 'forma-airport';
  for (const child of template.children as THREE.Mesh[]) {
    const mesh = child.clone();
    mesh.geometry = child.geometry.clone();
    mesh.material = (child.material as THREE.Material).clone();
    group.add(mesh);
  }
  group.scale.setScalar(METRES_TO_TILES);
  return group;
}
