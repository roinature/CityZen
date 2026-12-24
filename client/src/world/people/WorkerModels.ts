import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { HUMAN_HEIGHT } from '../HumanScale.js';
import type { WorkerRole } from './WorkerAssignments.js';

export interface WorkerModel { scene: THREE.Group; clips: Record<'idle' | 'walk' | 'work', THREE.AnimationClip>; height: number; stride: number }

const models = new Map<WorkerRole, Promise<WorkerModel>>();

/** A worker's rigged figure and clips, loaded once per role and shared by every crew and every cab. */
export function loadWorkerModel(role: WorkerRole): Promise<WorkerModel> {
  let pending = models.get(role);
  if (!pending) {
    pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const { scene, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/workers/${role}.glb`);
      const clips = Object.fromEntries(['idle', 'walk', 'work'].map(name => [name, THREE.AnimationClip.findByName(animations, name)])) as WorkerModel['clips'];
      const height = Number(scene.userData.height);
      const stride = Number(scene.userData.stride_walk) * HUMAN_HEIGHT / height / CELL_SIZE;
      if (Object.values(clips).some(clip => !clip) || !Number.isFinite(height) || height <= 0
        || !Number.isFinite(stride) || stride <= 0) throw new Error(`Invalid ${role} worker asset`);
      return { scene, clips, height, stride };
    }).catch(error => { models.delete(role); throw error; });
    models.set(role, pending);
  }
  return pending;
}
