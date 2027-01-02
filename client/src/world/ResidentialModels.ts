import * as THREE from 'three';
import type { CultureZoneKind } from '@cityzen/shared';
import { JUNIPER_COURT_BUILDING, JUNIPER_COURT_MODEL } from './JuniperCourt.js';
import { simplifyGlass } from './Glass.js';
import { METRES_PER_CELL } from './explore/PascalInterior.js';
import { extraModelUrl, hasExtraModel, onExtraModelsChanged } from './ExtraModels.js';
import { MODERN_MODELS, MODERN_MODEL_FOLDER, modernModel } from './modernSites.js';

export const RESIDENTIAL_MODELS = ['canal-ward', 'crimson-relay', 'brick-block'] as const;
/** Of those, the ones in the Modern Extras pack. */
export const PACK_RESIDENTIAL_MODELS: readonly string[] = ['canal-ward', 'crimson-relay'];
/** The complexes that can be drawn now. */
export const availableComplexes = (): ResidentialComplexId[] => RESIDENTIAL_MODELS.filter(id => !PACK_RESIDENTIAL_MODELS.includes(id) || hasExtraModel(id));
export const PASCAL_COTTAGE_MODEL = 'pascal-cottage';
export const ALL_RESIDENTIAL_MODELS = [...RESIDENTIAL_MODELS, PASCAL_COTTAGE_MODEL, JUNIPER_COURT_MODEL] as const;
export type BuiltinResidentialModelId = typeof ALL_RESIDENTIAL_MODELS[number];
export type ResidentialModelId = BuiltinResidentialModelId | (string & {});
type ResidentialComplexId = typeof RESIDENTIAL_MODELS[number];
/** Whole complexes need several zoning tiles, rather than a miniature 1×1 lot. */
export const RESIDENTIAL_MODEL_FOOTPRINTS: Record<ResidentialComplexId, { w: number; d: number }> = {
  'canal-ward': { w: 3, d: 3 },
  'crimson-relay': { w: 4, d: 4 },
  'brick-block': { w: 3, d: 3 }, // 24 m square, at the buildings' eight metres to a cell
};

interface DLCResidentialSpec {
  id: string;
  url: string;
  footprint: { w: number; d: number };
  /** When set, this model only spawns when the matching culture is active. */
  cultureId?: string;
  zoneType: CultureZoneKind;
  densities?: readonly ('low' | 'medium' | 'high')[];
}

const dlcResidentialModels = new Map<string, DLCResidentialSpec>();
const residentialChangeListeners = new Set<(event: { type: 'added' | 'removed'; id: string }) => void>();
let activeCultureFilter: string | undefined;
let exclusiveCultureMode = false;

export function registerDLCResidentialModel(
  id: string,
  url: string,
  footprint = { w: 3, d: 3 },
  cultureId?: string,
  zoneType: CultureZoneKind = 'residential',
  densities?: readonly ('low' | 'medium' | 'high')[],
): void {
  pending.delete(id);
  dlcResidentialModels.set(id, { id, url, footprint, cultureId, zoneType, densities });
  for (const fn of residentialChangeListeners) fn({ type: 'added', id });
}

export function unregisterDLCResidentialModel(id: string): void {
  if (!dlcResidentialModels.delete(id)) return;
  pending.delete(id);
  for (const fn of residentialChangeListeners) fn({ type: 'removed', id });
}

export function setActiveCultureResidentialFilter(cultureId: string | undefined, exclusive = false): void {
  activeCultureFilter = cultureId;
  exclusiveCultureMode = Boolean(cultureId && exclusive);
}

export function isExclusiveCultureResidentialMode(): boolean {
  return exclusiveCultureMode;
}

/** In place of a culture id: no DLC models at all, whichever culture is active. */
export const BASE_GAME_ONLY = 'base-game-only';

/**
 * Returns DLC residential model IDs eligible for the active culture.
 * Culture-scoped models only appear when their culture is active, so historical DLCs
 * do not leak into modern cities (and vice versa).
 */
export function getDLCResidentialModelIds(
  cultureId: string | undefined = activeCultureFilter,
  zoneType: CultureZoneKind = 'residential',
  density?: 'low' | 'medium' | 'high',
): string[] {
  if (cultureId === BASE_GAME_ONLY) return [];
  const ids: string[] = [];
  for (const spec of dlcResidentialModels.values()) {
    if (spec.zoneType !== zoneType) continue;
    if (density && spec.densities && spec.densities.length > 0 && !spec.densities.includes(density)) continue;
    if (cultureId) {
      if (spec.cultureId === cultureId || (!exclusiveCultureMode && !spec.cultureId)) {
        ids.push(spec.id);
      }
    } else if (!spec.cultureId) {
      ids.push(spec.id);
    }
  }
  return ids;
}

/** Returns all DLC zone models (residential, commercial, industrial) eligible for a culture. */
export function getAllDLCZoneModelIds(cultureId: string | undefined = activeCultureFilter): string[] {
  if (cultureId === BASE_GAME_ONLY) return [];
  const ids: string[] = [];
  for (const spec of dlcResidentialModels.values()) {
    if (cultureId) {
      if (spec.cultureId === cultureId || (!exclusiveCultureMode && !spec.cultureId)) {
        ids.push(spec.id);
      }
    } else if (!spec.cultureId) {
      ids.push(spec.id);
    }
  }
  return ids;
}

export function getAllResidentialModelIds(): ResidentialModelId[] {
  return [...availableComplexes(), PASCAL_COTTAGE_MODEL, JUNIPER_COURT_MODEL, ...MODERN_MODELS.map(model => model.id).filter(hasExtraModel), ...dlcResidentialModels.keys()];
}

export function getResidentialModelFootprint(id: ResidentialModelId): { w: number; d: number } | undefined {
  if (id in RESIDENTIAL_MODEL_FOOTPRINTS) {
    return RESIDENTIAL_MODEL_FOOTPRINTS[id as ResidentialComplexId];
  }
  const modern = modernModel(id);
  return modern ? { w: modern.w, d: modern.d } : dlcResidentialModels.get(id)?.footprint;
}

/** Whether a model comes with a front door and a yard of its own, as a content pack's and the modern imports do. */
export function bringsOwnFront(id: ResidentialModelId): boolean {
  return dlcResidentialModels.has(id) || modernModel(id) !== undefined;
}

export function onResidentialModelsChanged(fn: (event: { type: 'added' | 'removed'; id: string }) => void): () => void {
  residentialChangeListeners.add(fn);
  return () => residentialChangeListeners.delete(fn);
}
export interface ResidentialModel {
  size: THREE.Vector3;
  entry?: { x: number; z: number };
  parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material }>;
}

/** Bake glTF transforms and street-facing rotation into unit-sized geometry. */
export function prepareResidentialModel(scene: THREE.Object3D, facing: number, entryPoint?: THREE.Vector3): ResidentialModel {
  scene.updateMatrixWorld(true);
  const rotation = new THREE.Matrix4().makeRotationY((1 - facing) * Math.PI / 2);
  const parts: ResidentialModel['parts'] = [];
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld).applyMatrix4(rotation);
    // GLTFLoader splits primitives into individual material meshes.
    if (Array.isArray(child.material)) throw new Error('Expected one material per residential primitive');
    simplifyGlass(child.material);
    parts.push({ geometry, material: child.material });
  });
  const bounds = new THREE.Box3();
  for (const { geometry } of parts) {
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
  }
  const size = bounds.getSize(new THREE.Vector3());
  if (![size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('Residential model has invalid bounds');
  }
  const center = bounds.getCenter(new THREE.Vector3());
  for (const { geometry } of parts) {
    geometry.translate(-center.x, -bounds.min.y, -center.z);
    geometry.scale(1 / size.x, 1 / size.y, 1 / size.z);
  }
  const entry = entryPoint?.clone().applyMatrix4(rotation).sub(center).divide(size);
  return { size, parts, entry };
}

const pending = new Map<ResidentialModelId, Promise<ResidentialModel[]>>();
onExtraModelsChanged(event => {
  if (!modernModel(event.id) && !PACK_RESIDENTIAL_MODELS.includes(event.id)) return;
  pending.delete(event.id);
  for (const fn of residentialChangeListeners) fn(event);
});
export function loadResidentialModel(id: ResidentialModelId): Promise<ResidentialModel[]> {
  let result = pending.get(id);
  if (!result) {
    result = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
    ]).then(async ([{ GLTFLoader }, { MeshoptDecoder }]) => {
      const dlcSpec = dlcResidentialModels.get(id);
      const url = dlcSpec ? dlcSpec.url : modernModel(id) ? extraModelUrl(id, MODERN_MODEL_FOLDER) : extraModelUrl(id, `models/${id}`);
      const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
      let entry: THREE.Vector3 | undefined;
      if (id === JUNIPER_COURT_MODEL) {
        // Native Pascal exports use metres. The live building renderer uses CityZen cells.
        scene.scale.multiplyScalar(1 / METRES_PER_CELL);
        const ground = JUNIPER_COURT_BUILDING.ground;
        entry = new THREE.Vector3(ground.centerX + ground.door.x, 0, ground.frontZ);
      }
      const models = [0, 1, 2, 3].map(facing => prepareResidentialModel(scene, facing, entry));
      scene.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
      return models;
    });
    pending.set(id, result);
  }
  return result;
}
