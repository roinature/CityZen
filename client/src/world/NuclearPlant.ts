import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HUMAN_HEIGHT } from './HumanScale.js';

/** Source dimensions are metres; a 1.75 m adult matches the sidewalk population. */
export const NUCLEAR_METRES_TO_WORLD = HUMAN_HEIGHT / 1.75;
let template: THREE.Group | undefined;
let pending: Promise<void> | undefined;
export const hasNuclearPlant = (): boolean => Boolean(template);

/** Cache one template; failed requests can be retried on a later city rebuild. */
export function loadNuclearPlant(): Promise<void> {
  if (template) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/nuclear-plant/nuclear-plant.glb`);
    const batches = new Map<string, { tier: number; material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
    scene.updateMatrixWorld(true);
    scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      if (Array.isArray(child.material)) throw new Error('Expected one material per nuclear plant part');
      const tier = Number(/^tier([123])_/.exec(child.name)?.[1] ?? 0);
      const key = `${tier}:${child.material.uuid}`;
      const batch = batches.get(key) ?? { tier, material: child.material, geometries: [] as THREE.BufferGeometry[] };
      batch.geometries.push(child.geometry.clone().applyMatrix4(child.matrixWorld));
      batches.set(key, batch);
      child.geometry.dispose();
    });
    const result = new THREE.Group();
    for (const { tier, material, geometries } of batches.values()) {
      const geometry = mergeGeometries(geometries);
      geometries.forEach(g => g.dispose());
      if (!geometry) throw new Error('Could not batch nuclear plant geometry');
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `nuclear-tier${tier}-${material.name}`;
      mesh.userData.tier = tier;
      mesh.castShadow = mesh.receiveShadow = true;
      result.add(mesh);
    }
    if (!result.children.length) throw new Error('Nuclear plant contains no meshes');
    template = result;
  }).catch(error => { pending = undefined; throw error; });
}

/** Independent resources follow the city building disposal contract. */
export function createNuclearPlant(level = 0): THREE.Group {
  if (!template) throw new Error('Nuclear plant has not loaded');
  const group = new THREE.Group();
  group.name = 'forma-nuclear-plant';
  for (const child of template.children as THREE.Mesh[]) {
    if (child.userData.tier > level) continue;
    const mesh = child.clone();
    mesh.geometry = child.geometry.clone();
    mesh.material = (child.material as THREE.Material).clone();
    group.add(mesh);
  }
  group.scale.setScalar(NUCLEAR_METRES_TO_WORLD);
  return group;
}
