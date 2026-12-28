import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { EXPLORE_HUMAN_HEIGHT } from './HumanScale.js';

const WALK_FRAMES = 8;
const GRAZE_FRAME = WALK_FRAMES;
// Normalize standing height because the local Shepherd and public Holstein have different proportions.
export const COW_HEIGHT = 0.9 * EXPLORE_HUMAN_HEIGHT;
export const HORSE_HEIGHT = 1.22 * EXPLORE_HUMAN_HEIGHT;
export const HEN_HEIGHT = 0.26 * EXPLORE_HUMAN_HEIGHT;
/** The retriever's; the guardian dog stands taller. */
export const DOG_HEIGHT = 0.42 * EXPLORE_HUMAN_HEIGHT;
export type AnimalModelKind = 'cattle' | 'brown-cow' | 'sheep' | 'pig' | 'horse' | 'donkey' | 'camel' | 'hen' | 'rooster' | 'chick' | 'retriever' | 'guardian';

interface ModelSpec {
  name: string;
  height: number;
  /** A file under public/models, and the mesh to take from it when it holds several. */
  file?: string;
  mesh?: string;
  /** A development-only override under assets-src. */
  local?: string;
  /** Body lengths covered by one walk cycle. */
  stride: number;
  /** Tints given to individuals in turn. */
  coats?: readonly string[];
}

const MODELS: Record<AnimalModelKind, ModelSpec> = {
  cattle: { name: 'farm-cows', file: 'dairy-cow/dairy-cow.glb', local: 'shepherd-cow.glb', height: COW_HEIGHT, stride: 0.58 },
  'brown-cow': {
    name: 'farm-brown-cows', file: 'livestock/brown-cow.glb', height: COW_HEIGHT, stride: 0.5,
    coats: ['#ffffff', '#d9c7b4', '#ffe9cf'],
  },
  sheep: {
    name: 'farm-sheep', file: 'livestock/sheep.glb', height: 0.56 * EXPLORE_HUMAN_HEIGHT, stride: 0.4,
    coats: ['#ffffff', '#fff6e6', '#ffffff', '#8d7a69'],
  },
  pig: {
    name: 'farm-pigs', file: 'livestock/pig.glb', height: 0.5 * EXPLORE_HUMAN_HEIGHT, stride: 0.3,
    coats: ['#ffffff', '#ffeee4', '#b58f7c'],
  },
  // Painted pale, for the coats to tint: bay, chestnut, dark bay, grey, buckskin and black.
  horse: {
    name: 'farm-horses', file: 'livestock/horse.glb', height: HORSE_HEIGHT, stride: 0.58,
    coats: ['#a5673a', '#b5764a', '#74503a', '#dcd6cc', '#c9a271', '#50433d'],
  },
  donkey: {
    name: 'farm-donkeys', file: 'livestock/donkey.glb', height: 0.84 * EXPLORE_HUMAN_HEIGHT, stride: 0.5,
    coats: ['#ffffff', '#ffe8d2'],
  },
  camel: {
    name: 'farm-camels', file: 'livestock/camel.glb', height: 1.28 * EXPLORE_HUMAN_HEIGHT, stride: 0.55,
    coats: ['#ffffff', '#ffeeda', '#dcc6ac'],
  },
  hen: {
    name: 'farm-hens', file: 'chickens/chickens.glb', mesh: 'hen', height: HEN_HEIGHT, stride: 0.36,
    coats: ['#ffffff', '#b9774a', '#f3e3c4', '#ffffff', '#8c5a3c'],
  },
  rooster: { name: 'farm-roosters', file: 'chickens/chickens.glb', mesh: 'rooster', height: 1.35 * HEN_HEIGHT, stride: 0.36 },
  chick: { name: 'farm-chicks', file: 'chickens/chickens.glb', mesh: 'chick', height: 0.4 * HEN_HEIGHT, stride: 0.36 },
  retriever: { name: 'farm-retrievers', file: 'dogs/retriever.glb', height: DOG_HEIGHT, stride: 0.62 },
  guardian: { name: 'farm-guardian-dogs', file: 'dogs/guardian.glb', height: 1.3 * DOG_HEIGHT, stride: 0.72 },
};
export const ANIMAL_MESH_NAMES = Object.values(MODELS).map(model => model.name);

export type AnimalModel = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial };

function readAnimalModel(scene: THREE.Group, name?: string): AnimalModel {
  const mesh = name ? scene.getObjectByName(name) : scene.children[0];
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)
    || mesh.geometry.morphAttributes.position?.length !== WALK_FRAMES + 1) {
    throw new Error('Farm animal model is missing its baked poses');
  }
  return { geometry: mesh.geometry, material: mesh.material };
}

const models = new Map<AnimalModelKind, Promise<AnimalModel | null>>();
const scenes = new Map<string, Promise<THREE.Group>>();

export function loadAnimalModel(kind: AnimalModelKind): Promise<AnimalModel | null> {
  const { file, mesh, local } = MODELS[kind];
  if (!file && !import.meta.env.DEV) return Promise.resolve(null);
  const existing = models.get(kind);
  if (existing) return existing;
  const pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const loader = new GLTFLoader();
    const base = import.meta.env.BASE_URL;
    if (import.meta.env.DEV && local) {
      // Local overrides live outside public/ and are ignored by Git.
      const response = await fetch(`${base}assets-src/${local}`).catch(() => null);
      if (response?.ok && !response.headers.get('content-type')?.includes('text/html')) {
        try {
          const { scene } = await loader.parseAsync(await response.arrayBuffer(), base);
          return readAnimalModel(scene);
        } catch (error) {
          console.warn(`Could not load the local ${kind} model.`, error);
        }
      }
    }
    if (!file) return null;
    // The chickens share one file.
    let scene = scenes.get(file);
    if (!scene) scenes.set(file, scene = loader.loadAsync(`${base}models/${file}`).then(gltf => gltf.scene));
    return readAnimalModel(await scene, mesh);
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

  constructor(kind: AnimalModelKind, model: AnimalModel, count: number, opacity: number) {
    const position = model.geometry.getAttribute('position');
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      bounds.expandByPoint(point.set(position.getX(i), position.getY(i), position.getZ(i)));
    }
    this.scale = MODELS[kind].height / (bounds.max.y - bounds.min.y);
    this.groundOffset = -bounds.min.y * this.scale;
    this.walkCycleDistance = MODELS[kind].stride * (bounds.max.x - bounds.min.x) * this.scale / CELL_SIZE;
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
    const coats = MODELS[kind].coats ?? ['#ffffff'];
    for (let i = 0; i < count; i++) {
      const shade = 0.86 + 0.14 * ((i * 7) % 11) / 10;
      const { r, g, b } = coat.set(coats[i % coats.length]);
      this.mesh.setColorAt(i, coat.setRGB(r * shade, g * shade * 0.99, b * shade * 0.96));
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
