import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { EXPLORE_HUMAN_HEIGHT } from './HumanScale.js';

const WALK_FRAMES = 8;
const GRAZE_FRAME = WALK_FRAMES;
// Normalize standing height because the local Shepherd and public Holstein have different proportions.
export const COW_HEIGHT = 0.9 * EXPLORE_HUMAN_HEIGHT;
export const HORSE_HEIGHT = 1.22 * EXPLORE_HUMAN_HEIGHT;
export type LargeAnimalKind = 'cattle' | 'horse';

const MODELS = {
  cattle: { name: 'farm-cows', local: 'shepherd-cow.glb', height: COW_HEIGHT },
  horse: { name: 'farm-horses', local: 'horse.glb', height: HORSE_HEIGHT },
} as const;
const WALK_CYCLE_LENGTHS = 0.58;

export type LargeAnimalModel = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial };

function readAnimalModel(scene: THREE.Group): LargeAnimalModel {
  const mesh = scene.children[0];
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)
    || mesh.geometry.morphAttributes.position?.length !== WALK_FRAMES + 1) {
    throw new Error('Farm animal model is missing its baked poses');
  }
  return { geometry: mesh.geometry, material: mesh.material };
}

const models = new Map<LargeAnimalKind, Promise<LargeAnimalModel | null>>();

export function loadLargeAnimal(kind: LargeAnimalKind): Promise<LargeAnimalModel | null> {
  if (kind === 'horse' && !import.meta.env.DEV) return Promise.resolve(null);
  const existing = models.get(kind);
  if (existing) return existing;
  const pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const loader = new GLTFLoader();
    const base = import.meta.env.BASE_URL;
    if (import.meta.env.DEV) {
      // Local overrides live outside public/ and are ignored by Git.
      const response = await fetch(`${base}assets-src/${MODELS[kind].local}`).catch(() => null);
      if (response?.ok && !response.headers.get('content-type')?.includes('text/html')) {
        try {
          const { scene } = await loader.parseAsync(await response.arrayBuffer(), base);
          return readAnimalModel(scene);
        } catch (error) {
          console.warn(`Could not load the local ${kind} model.`, error);
        }
      }
    }
    if (kind === 'horse') return null;
    const { scene } = await loader.loadAsync(`${base}models/dairy-cow/dairy-cow.glb`);
    return readAnimalModel(scene);
  }).catch(error => {
    console.warn(`Could not load the ${kind} model.`, error);
    return null;
  });
  models.set(kind, pending);
  return pending;
}

export class GrazingAnimals {
  readonly mesh: THREE.InstancedMesh;
  private readonly pose: THREE.Mesh;
  private readonly scale: number;
  private readonly groundOffset: number;
  private readonly walkCycleDistance: number;
  private readonly transform = new THREE.Object3D();

  constructor(kind: LargeAnimalKind, model: LargeAnimalModel, count: number, opacity: number) {
    const position = model.geometry.getAttribute('position');
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      bounds.expandByPoint(point.set(position.getX(i), position.getY(i), position.getZ(i)));
    }
    this.scale = MODELS[kind].height / (bounds.max.y - bounds.min.y);
    this.groundOffset = -bounds.min.y * this.scale;
    this.walkCycleDistance = WALK_CYCLE_LENGTHS * (bounds.max.x - bounds.min.x) * this.scale / CELL_SIZE;
    const material = model.material.clone();
    material.opacity = opacity;
    material.transparent = opacity < 0.99;
    material.depthWrite = !material.transparent;
    this.pose = new THREE.Mesh(model.geometry, material);
    this.mesh = new THREE.InstancedMesh(model.geometry, material, count);
    this.mesh.name = MODELS[kind].name;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    const coat = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const shade = 0.86 + 0.14 * ((i * 7) % 11) / 10;
      this.mesh.setColorAt(i, coat.setRGB(shade, shade * 0.99, shade * 0.96));
    }
  }

  setPose(index: number, x: number, y: number, z: number, yaw: number, travelled: number, walk: number, graze: number): void {
    this.transform.position.set(x * CELL_SIZE, y * CELL_SIZE + this.groundOffset, z * CELL_SIZE);
    this.transform.rotation.y = yaw;
    this.transform.scale.setScalar(this.scale);
    this.transform.updateMatrix();
    this.mesh.setMatrixAt(index, this.transform.matrix);

    const weights = this.pose.morphTargetInfluences!;
    weights.fill(0);
    const phase = (travelled / this.walkCycleDistance % 1) * WALK_FRAMES;
    const frame = Math.floor(phase);
    const blend = phase - frame;
    weights[frame] = walk * (1 - blend);
    weights[(frame + 1) % WALK_FRAMES] = walk * blend;
    weights[GRAZE_FRAME] = graze * (1 - walk);
    this.mesh.setMorphAt(index, this.pose);
  }

  finishUpdate(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.morphTexture) this.mesh.morphTexture.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
