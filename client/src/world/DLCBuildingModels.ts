import * as THREE from 'three';
import type { BuildingType } from '@cityzen/shared';
import { simplifyGlass } from './Glass.js';

interface DLCBuildingModelSpec {
  id: string;
  buildingType: BuildingType;
  url: string;
  /** When set, this model only applies when the matching culture is active. */
  cultureId?: string;
}

const specs = new Map<string, DLCBuildingModelSpec>();
const loadedScenes = new Map<string, THREE.Group>();
const pendingLoads = new Map<string, Promise<boolean>>();
const changeListeners = new Set<() => void>();
let activeCultureId: string | undefined;

function notifyChanged(): void {
  for (const fn of changeListeners) fn();
}

export function registerDLCBuildingModel(
  id: string,
  buildingType: BuildingType,
  url: string,
  cultureId?: string,
): void {
  specs.set(id, { id, buildingType, url, cultureId });
  notifyChanged();
}

function disposeSceneResources(root: THREE.Object3D): void {
  root.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) m?.dispose();
    }
  });
}

export function unregisterDLCBuildingModel(id: string): void {
  const removed = specs.get(id);
  if (!removed) return;
  specs.delete(id);
  const stillReferenced = [...specs.values()].some(s => s.url === removed.url);
  if (!stillReferenced) {
    pendingLoads.delete(removed.url);
    const scene = loadedScenes.get(removed.url);
    if (scene) {
      disposeSceneResources(scene);
      loadedScenes.delete(removed.url);
    }
  }
  notifyChanged();
}

export function setActiveCultureBuildingFilter(cultureId: string | undefined): void {
  if (activeCultureId === cultureId) return;
  activeCultureId = cultureId;
  notifyChanged();
}

export function onDLCBuildingModelsChanged(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

/**
 * Returns the active DLC override spec for a BuildingType, preferring a culture-scoped
 * override matching the active culture over a global DLC override.
 */
export function getActiveDLCBuildingModel(
  buildingType: BuildingType,
  cultureId: string | undefined = activeCultureId,
): DLCBuildingModelSpec | undefined {
  let globalMatch: DLCBuildingModelSpec | undefined;
  for (const spec of specs.values()) {
    if (spec.buildingType !== buildingType) continue;
    if (cultureId && spec.cultureId === cultureId) return spec;
    if (!spec.cultureId) globalMatch = spec;
  }
  return globalMatch;
}

export function hasLoadedDLCBuildingModel(
  buildingType: BuildingType,
  cultureId: string | undefined = activeCultureId,
): boolean {
  const spec = getActiveDLCBuildingModel(buildingType, cultureId);
  if (!spec) return true;
  return loadedScenes.has(spec.url);
}

export async function loadDLCBuildingModel(
  buildingType: BuildingType,
  cultureId: string | undefined = activeCultureId,
): Promise<boolean> {
  const spec = getActiveDLCBuildingModel(buildingType, cultureId);
  if (!spec) return true;
  if (loadedScenes.has(spec.url)) return true;
  if (typeof window === 'undefined') return false;

  const existing = pendingLoads.get(spec.url);
  if (existing) return existing;

  const job = (async () => {
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
      ]);
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(spec.url);
      const root = gltf.scene;
      root.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (Array.isArray(child.material)) child.material.forEach(simplifyGlass);
          else if (child.material) simplifyGlass(child.material);
        }
      });
      loadedScenes.set(spec.url, root);
      return true;
    } catch (err) {
      console.warn(`Failed to load DLC building model "${spec.id}" (${spec.url}):`, err);
      return false;
    } finally {
      pendingLoads.delete(spec.url);
    }
  })();

  pendingLoads.set(spec.url, job);
  return job;
}

/**
 * Instantiates a loaded DLC building model centered on (0, 0, 0) in cell units
 * (where 1 unit = 1 CityZen grid cell) and fitted cleanly within the (w, d) lot.
 */
export function createDLCBuildingModel(
  buildingType: BuildingType,
  w: number,
  d: number,
  cultureId: string | undefined = activeCultureId,
): THREE.Group | null {
  const spec = getActiveDLCBuildingModel(buildingType, cultureId);
  if (!spec) return null;
  const proto = loadedScenes.get(spec.url);
  if (!proto) return null;

  const clone = proto.clone(true);
  clone.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.userData.sharedGeometry = true;
      child.userData.sharedMaterial = true;
    }
  });
  clone.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) return null;

  // A model that says its scale is drawn to it about its own origin, and may reach past the lot, as steps into water do.
  let unitsPerCell = 0;
  clone.traverse(child => { unitsPerCell ||= Number(child.userData.unitsPerCell) || 0; });
  if (unitsPerCell > 0) {
    clone.scale.setScalar(1 / unitsPerCell);
    clone.position.set(0, 0.03, 0);
    const wrapper = new THREE.Group();
    wrapper.name = `dlc-building-${spec.id}`;
    wrapper.add(clone);
    return wrapper;
  }

  // Fit model cleanly inside (w * 0.92, d * 0.92) cell footprint while keeping uniform proportions
  const scale = Math.min((w * 0.92) / size.x, (d * 0.92) / size.z);
  const wrapper = new THREE.Group();
  wrapper.name = `dlc-building-${spec.id}`;
  clone.position.set(-center.x * scale, -box.min.y * scale + 0.03, -center.z * scale);
  clone.scale.setScalar(scale);
  wrapper.add(clone);
  return wrapper;
}
