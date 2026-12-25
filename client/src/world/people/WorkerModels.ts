import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import type { WorkerRole } from './WorkerAssignments.js';

export interface WorkerModel { scene: THREE.Group; clips: Record<'idle' | 'walk' | 'work', THREE.AnimationClip>; height: number; stride: number }
/** A civilian at the wheel: a cab, bus or delivery driver, seen only seated, so with no work to do. */
export type DriverRole = 'taxi' | 'bus' | 'delivery';
export type DriverModel = Omit<WorkerModel, 'clips'> & { clips: Record<'idle' | 'walk', THREE.AnimationClip> };
/** What a seated figure needs of either. */
export type SeatedModel = Pick<WorkerModel, 'scene' | 'height'> & { clips: { idle: THREE.AnimationClip } };

const models = new Map<string, Promise<WorkerModel | DriverModel>>();

function loadCharacter(path: string, clipNames: readonly string[]): Promise<WorkerModel | DriverModel> {
  let pending = models.get(path);
  if (!pending) {
    pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${path}.glb`);
      const clips = Object.fromEntries(clipNames.map(name => [name, THREE.AnimationClip.findByName(animations, name)]));
      const height = Number(scene.userData.height);
      const stride = Number(scene.userData.stride_walk) * HUMAN_HEIGHT / height / CELL_SIZE;
      if (Object.values(clips).some(clip => !clip) || !Number.isFinite(height) || height <= 0
        || !Number.isFinite(stride) || stride <= 0) throw new Error(`Invalid ${path} asset`);
      return { scene, clips, height, stride } as WorkerModel | DriverModel;
    }).catch(error => { models.delete(path); throw error; });
    models.set(path, pending);
  }
  return pending;
}

/** A worker's rigged figure and clips, loaded once per role and shared by every crew and every cab. */
export function loadWorkerModel(role: WorkerRole): Promise<WorkerModel> {
  return loadCharacter(`workers/${role}`, ['idle', 'walk', 'work']) as Promise<WorkerModel>;
}

/** A driver's rigged figure, loaded once and shared by every vehicle they drive. */
export function loadDriverModel(role: DriverRole): Promise<DriverModel> {
  return loadCharacter(`drivers/${role}`, ['idle', 'walk']) as Promise<DriverModel>;
}
