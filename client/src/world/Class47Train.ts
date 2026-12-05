import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

type Variant = 'locomotive' | 'coach';
interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
const variants: Variant[] = ['locomotive', 'coach'];
let models: Map<Variant, Part[]> | undefined;
let pending: Promise<void> | undefined;

/** Two shared exterior templates; loaded only when a Class 47 service is needed. */
export function loadClass47(): Promise<void> {
  if (models) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const loader = new GLTFLoader();
    const results = await Promise.allSettled(variants.map(variant =>
      loader.loadAsync(`${import.meta.env.BASE_URL}models/class47/${variant}.glb`)));
    const failure = results.find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') {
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
    results.forEach((result, i) => {
      if (result.status !== 'fulfilled') return;
      const parts: Part[] = [];
      result.value.scene.updateMatrixWorld(true);
      result.value.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).translate(0, 0.045, 0);
        child.geometry.dispose();
        parts.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
      });
      if (!parts.length) throw new Error(`Class 47 ${variants[i]} contains no geometry`);
      loaded.set(variants[i], parts);
    });
    models = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createClass47Car(index: number, total: number, night: boolean) {
  if (!models) return null;
  const locomotive = index === 0 || index === total - 1;
  const mesh = new THREE.Group(); mesh.name = locomotive ? 'class47-locomotive' : 'class47-coach';
  const body = new THREE.Group(); mesh.add(body);
  const owned: THREE.Material[] = [];
  const windowMats: THREE.MeshStandardMaterial[] = [];
  let lampMat: THREE.MeshStandardMaterial | null = null;
  for (const part of models.get(locomotive ? 'locomotive' : 'coach')!) {
    let material = part.material;
    if (material.name === 'class47-coach-windows') {
      material = material.clone(); owned.push(material);
      material.emissive.setHex(0xffdda0); material.emissiveIntensity = night ? 0.25 : 0.03;
      windowMats.push(material);
    } else if (material.name === 'class47-front-lamps' || material.name === 'class47-rear-lamps') {
      material = material.clone(); owned.push(material);
      if (material.name === 'class47-front-lamps') lampMat = material;
      else { material.emissiveIntensity = 0; material.color.setHex(0x252525); }
    }
    const partMesh = new THREE.Mesh(part.geometry, material);
    partMesh.name = material.name; partMesh.receiveShadow = true;
    body.add(partMesh);
  }
  body.rotation.y = index === total - 1 ? Math.PI : 0;
  mesh.scale.setScalar(CELL_SIZE);
  return { mesh, windowMats, lampMat, nightWindowIntensity: 0.25,
    setCabFacing: (forward: boolean) => { if (locomotive) body.rotation.y = forward ? 0 : Math.PI; },
    dispose: () => { for (const material of owned) material.dispose(); },
  };
}
