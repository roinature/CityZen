import * as THREE from 'three';
import type { BoatKind } from './BoatManager.js';

interface VesselModel {
  id: string;
  name: string;
  kind: BoatKind;
  description: string;
}

export const VESSEL_MODELS: readonly VesselModel[] = [
  { id: 'sailing-yacht', name: 'Sailing yacht', kind: 'sailboat', description: 'A cruising sailboat that visits the marina and fishing docks.' },
  { id: 'vedette-runabout', name: 'Vedette runabout', kind: 'yacht', description: 'A compact motorboat that uses the marina slips.' },
  { id: 'salpa-soleil-20', name: 'Salpa Soleil 20', kind: 'yacht', description: 'A rigid inflatable motorboat that uses the marina slips.' },
  { id: 'cabin-fishing-boat', name: 'Cabin fishing boat', kind: 'fishing', description: 'A working fishing boat with a forward wheelhouse.' },
  { id: 'utility-skiff', name: 'Utility skiff', kind: 'fishing', description: 'An open workboat in the fishing fleet.' },
  { id: 'superyacht', name: 'Superyacht', kind: 'superyacht', description: 'A larger pleasure vessel that cruises open water and visits the outer marina berth.' },
];

interface VesselTemplate {
  scene: THREE.Group;
  beam: number;
}

const loaded = new Map<string, VesselTemplate>();
const loading = new Map<string, Promise<void>>();

export function loadVesselModel(id: string): Promise<void> {
  if (loaded.has(id)) return Promise.resolve();
  const pending = loading.get(id);
  if (pending) return pending;
  const request = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/boats/${id}.glb`);
    const beam = new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3()).z;
    if (!(beam > 0)) throw new Error(`Vessel model has no hull geometry: ${id}`);
    loaded.set(id, { scene, beam });
  }).catch(error => {
    console.warn(`Vessel model unavailable: ${id}`, error);
    throw error;
  });
  loading.set(id, request);
  return request;
}

/** The baked models have a unit-length hull, bow along +X and waterline at Y = 0. */
export function createVesselModel(id: string, length: number, beam: number): THREE.Group | null {
  const template = loaded.get(id);
  if (!template) return null;
  const group = new THREE.Group();
  group.name = id;
  const scale = new THREE.Matrix4().makeScale(length, length, beam / template.beam);
  template.scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).applyMatrix4(scale);
    const material = Array.isArray(child.material)
      ? child.material.map(source => source.clone()) : child.material.clone();
    group.add(new THREE.Mesh(geometry, material));
  });
  return group;
}
