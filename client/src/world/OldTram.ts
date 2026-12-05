import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }
let parts: Part[] | undefined;
let pending: Promise<void> | undefined;

export function loadOldTram(): Promise<void> {
  if (parts) return Promise.resolve();
  return pending ??= import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/old-tram/old-tram.glb`);
    const loaded: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).translate(0, 0.045, 0);
      child.geometry.dispose();
      loaded.push({ geometry, material: child.material as THREE.MeshStandardMaterial });
    });
    if (!loaded.length) throw new Error('Old tram contains no geometry');
    parts = loaded;
  }).catch(error => { pending = undefined; throw error; });
}

interface OldTramCar {
  mesh: THREE.Group;
  windowMats: THREE.MeshStandardMaterial[];
  lampMat: THREE.MeshStandardMaterial | null;
  nightWindowIntensity: number;
  reverse(): void;
  dispose(): void;
}

export function createOldTram(night: boolean): OldTramCar | null {
  if (!parts) return null;
  const mesh = new THREE.Group(); mesh.name = 'old-electric-tram';
  const body = new THREE.Group(); mesh.add(body);
  const owned: THREE.Material[] = [];
  const windowMats: THREE.MeshStandardMaterial[] = [];
  let lampMat: THREE.MeshStandardMaterial | null = null;
  let rearLamp: THREE.MeshStandardMaterial | null = null;
  for (const part of parts) {
    let material = part.material;
    if (material.name === 'old-tram-Window') {
      material = material.clone(); owned.push(material);
      material.emissive.setHex(0xffdda0); material.emissiveIntensity = night ? 0.24 : 0.03;
      windowMats.push(material);
    } else if (material.name === 'old-tram-front-lamps' || material.name === 'old-tram-rear-lamps') {
      material = material.clone(); owned.push(material);
      if (material.name === 'old-tram-front-lamps') lampMat = material;
      else rearLamp = material;
    }
    const partMesh = new THREE.Mesh(part.geometry, material); partMesh.receiveShadow = true;
    body.add(partMesh);
  }
  mesh.scale.setScalar(CELL_SIZE);
  let forward = true;
  const car: OldTramCar = { mesh, windowMats, lampMat, nightWindowIntensity: 0.24,
    reverse: () => {
      forward = !forward; body.rotation.y = forward ? 0 : Math.PI;
      car.lampMat = forward ? lampMat : rearLamp;
      const trailing = forward ? rearLamp : lampMat;
      if (trailing) {
        trailing.color.setHex(0xb71c1c); trailing.emissive.setHex(0xff1744); trailing.emissiveIntensity = 0.5;
      }
    },
    dispose: () => { for (const material of owned) material.dispose(); },
  };
  return car;
}
