import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

/** Source section centres, scaled to the miniature railway; spacing is deliberately nonuniform. */
export const GLINK_SECTION_OFFSETS = [0, 0.285723, 0.519551, 0.754328, 0.989019, 1.222931, 1.508656] as const;
interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
let sections: Part[][] | undefined;
let pending: Promise<void> | undefined;

export interface GlinkSection {
  mesh: THREE.Group;
  windowMats: THREE.MeshStandardMaterial[];
  lampMat: THREE.MeshStandardMaterial | null;
  nightWindowIntensity: number;
  setCabFacing?: (forward: boolean) => void;
  reverse(): void;
  dispose(): void;
}

export function loadGlinkTram(): Promise<void> {
  if (sections) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/glink/glink-tram.glb`);
    gltf.scene.updateMatrixWorld(true);
    const loaded: Part[][] = [];
    for (let i = 0; i < GLINK_SECTION_OFFSETS.length; i++) {
      const root = gltf.scene.getObjectByName(`glink-section-${i}`);
      if (!root) throw new Error(`Tram is missing articulated section ${i}`);
      const parts: Part[] = [];
      root.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).translate(0, 0.045, 0);
        child.geometry.dispose();
        parts.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
      });
      loaded.push(parts);
    }
    sections = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

export function createGlinkSection(index: number, night: boolean): GlinkSection | null {
  if (!sections) return null;
  const mesh = new THREE.Group(); mesh.name = 'glink-articulated-section';
  const body = new THREE.Group(); mesh.add(body);
  const owned: THREE.Material[] = [];
  const windowMats: THREE.MeshStandardMaterial[] = [];
  let lampMat: THREE.MeshStandardMaterial | null = null;
  for (const part of sections[index]) {
    let material = part.material;
    if (material.name === 'glink-windows') {
      material = material.clone(); owned.push(material);
      material.emissive.setHex(0xffe6a0); material.emissiveIntensity = night ? 0.28 : 0.03;
      windowMats.push(material);
    } else if (material.name === 'glink-lamps') {
      material = material.clone(); owned.push(material); lampMat = material;
    }
    const partMesh = new THREE.Mesh(part.geometry, material);
    partMesh.receiveShadow = true; // Moving stock does not invalidate the static shadow cache.
    body.add(partMesh);
  }
  const cab = index === 0 || index === sections.length - 1;
  body.rotation.y = index === sections.length - 1 ? Math.PI : 0;
  mesh.scale.setScalar(CELL_SIZE);
  return { mesh, windowMats, lampMat, nightWindowIntensity: 0.28,
    setCabFacing: cab ? forward => { body.rotation.y = forward ? 0 : Math.PI; } : undefined,
    reverse: () => { body.rotation.y = (body.rotation.y + Math.PI) % (2 * Math.PI); },
    dispose: () => { for (const material of owned) material.dispose(); },
  };
}
