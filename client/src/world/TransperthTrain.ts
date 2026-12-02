import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

type Variant = 'motor-cab' | 'trailer-cab';
interface Part { name: string; geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
const VARIANTS: Variant[] = ['motor-cab', 'trailer-cab'];
let models: Map<Variant, Part[]> | undefined;
let pending: Promise<void> | undefined;

export interface TransperthCar {
  mesh: THREE.Group;
  windowMats: THREE.MeshStandardMaterial[];
  lampMat: THREE.MeshStandardMaterial;
  nightWindowIntensity: number;
  setCabFacing(forward: boolean): void;
  dispose(): void;
}

/** Lazy, shared immutable geometry and exterior atlas; no runtime mesh decoder. */
export function loadTransperthModels(): Promise<void> {
  if (models) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const loader = new GLTFLoader();
    const results = await Promise.allSettled(VARIANTS.map(variant =>
      loader.loadAsync(`${import.meta.env.BASE_URL}models/transperth/${variant}.glb`)));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') {
      // A partly successful download must not leak resources before a retry.
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        result.value.scene.traverse(child => {
          if (!(child instanceof THREE.Mesh)) return;
          child.geometry.dispose();
          const material = child.material as THREE.MeshStandardMaterial;
          material.map?.dispose(); material.dispose();
        });
      }
      throw failure.reason;
    }
    const loaded = new Map<Variant, Part[]>();
    let sharedAtlas: THREE.Texture | null = null;
    results.forEach((result, i) => {
      if (result.status !== 'fulfilled') return;
      const parts: Part[] = [];
      result.value.scene.updateMatrixWorld(true);
      result.value.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
        child.geometry.dispose();
        // Fit CityZen's miniature car length, rail gauge, and roof height.
        geometry.scale(0.66, 1.38, 1.8).translate(0, 0.045, 0);
        const material = child.material as THREE.MeshStandardMaterial;
        if (material.map) {
          if (!sharedAtlas) sharedAtlas = material.map;
          else if (material.map !== sharedAtlas) {
            material.map.dispose(); material.map = sharedAtlas;
          }
        }
        material.roughness = Math.max(0.5, material.roughness);
        parts.push({ name: child.name, geometry, material });
      });
      loaded.set(VARIANTS[i], parts);
    });
    models = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createTransperthCar(motor: boolean, tail: boolean, night: boolean): TransperthCar | null {
  if (!models) return null;
  const mesh = new THREE.Group(); mesh.name = 'transperth-commuter-car';
  const body = new THREE.Group(); mesh.add(body);
  const owned: THREE.Material[] = [];
  const windowMats: THREE.MeshStandardMaterial[] = [];
  let lampMat!: THREE.MeshStandardMaterial;
  for (const part of models.get(motor ? 'motor-cab' : 'trailer-cab')!) {
    let material = part.material;
    if (part.name === 'transperth-windows') {
      material = material.clone(); owned.push(material);
      material.emissive.setHex(0xffe082);
      material.emissiveIntensity = night ? 0.35 : 0.05;
      windowMats.push(material);
    } else if (part.name === 'transperth-cab-lamps') {
      lampMat = material.clone(); material = lampMat; owned.push(material);
    }
    const partMesh = new THREE.Mesh(part.geometry, material);
    partMesh.name = part.name;
    // Moving vehicles avoid invalidating the city's static shadow maps every frame.
    partMesh.receiveShadow = true;
    body.add(partMesh);
  }
  body.rotation.y = tail ? Math.PI : 0;
  mesh.scale.setScalar(CELL_SIZE);
  return { mesh, windowMats, lampMat, nightWindowIntensity: 0.35,
    setCabFacing: forward => { body.rotation.y = forward ? 0 : Math.PI; },
    dispose: () => { for (const material of owned) material.dispose(); },
  };
}
