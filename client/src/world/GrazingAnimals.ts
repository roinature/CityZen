import { packPartUrl, type PackPart } from './ExtraModels.js';
import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { EXPLORE_HUMAN_HEIGHT, HUMAN_HEIGHT } from './HumanScale.js';

const WALK_FRAMES = 8;
const GRAZE_FRAME = WALK_FRAMES;
// Normalize standing height because the local Shepherd and public Holstein have different proportions.
export const COW_HEIGHT = 0.9 * EXPLORE_HUMAN_HEIGHT;
export const HORSE_HEIGHT = 1.22 * EXPLORE_HUMAN_HEIGHT;
export const CAMEL_HEIGHT = 1.28 * EXPLORE_HUMAN_HEIGHT;
/** To the top of its brow: 2.95 m beside an adult of 1.7 m. */
export const ELEPHANT_HEIGHT = 1.735 * HUMAN_HEIGHT;
export const HEN_HEIGHT = 0.26 * EXPLORE_HUMAN_HEIGHT;
/** The retriever's; the guardian dog stands taller. */
export const DOG_HEIGHT = 0.42 * EXPLORE_HUMAN_HEIGHT;
export type AnimalModelKind = 'cattle' | 'brown-cow' | 'sheep' | 'pig' | 'horse' | 'donkey' | 'camel' | 'hen' | 'rooster' | 'chick' | 'retriever' | 'guardian' | 'elephant';

interface ModelSpec {
  name: string;
  /** Its name and description in the model gallery. */
  title: string;
  about: string;
  height: number;
  /** A file under public/models, and the mesh to take from it when it holds several. */
  file?: string;
  /** In place of `file`: a part of a culture pack. */
  part?: PackPart;
  mesh?: string;
  /** A development-only override under assets-src. */
  local?: string;
  /** Body lengths covered by one walk cycle. */
  stride: number;
  /** Tints given to individuals in turn. */
  coats?: readonly string[];
}

const MODELS: Record<AnimalModelKind, ModelSpec> = {
  cattle: {
    title: 'Dairy cow',
    about: 'A black and white Holstein that grazes the pastures of cattle farms.',
    name: 'farm-cows', file: 'dairy-cow/dairy-cow.glb', local: 'shepherd-cow.glb', height: COW_HEIGHT, stride: 0.58,
  },
  'brown-cow': {
    title: 'Brown cow',
    about: 'A brown cow that grazes the cattle farms of historical culture packs.',
    name: 'farm-brown-cows', file: 'livestock/brown-cow.glb', height: COW_HEIGHT, stride: 0.5,
    coats: ['#ffffff', '#d9c7b4', '#ffe9cf'],
  },
  sheep: {
    title: 'Sheep',
    about: 'A woolly sheep that grazes the pastures of culture packs.',
    name: 'farm-sheep', file: 'livestock/sheep.glb', height: 0.56 * EXPLORE_HUMAN_HEIGHT, stride: 0.4,
    coats: ['#ffffff', '#fff6e6', '#ffffff', '#8d7a69'],
  },
  pig: {
    title: 'Pig',
    about: 'A domestic pig kept on the farms of culture packs.',
    name: 'farm-pigs', file: 'livestock/pig.glb', height: 0.5 * EXPLORE_HUMAN_HEIGHT, stride: 0.3,
    coats: ['#ffffff', '#ffeee4', '#b58f7c'],
  },
  // Painted pale, for the coats to tint: bay, chestnut, dark bay, grey, buckskin and black.
  horse: {
    title: 'Horse',
    about: 'Grazes on horse farms, where an explorer can ride it. Shown in bay; the herd also comes in chestnut, dark bay, grey, buckskin and black.',
    name: 'farm-horses', file: 'livestock/horse.glb', height: HORSE_HEIGHT, stride: 0.58,
    coats: ['#a5673a', '#b5764a', '#74503a', '#dcd6cc', '#c9a271', '#50433d'],
  },
  donkey: {
    title: 'Donkey',
    about: 'A donkey kept on the horse farms of culture packs.',
    name: 'farm-donkeys', file: 'livestock/donkey.glb', height: 0.84 * EXPLORE_HUMAN_HEIGHT, stride: 0.5,
    coats: ['#ffffff', '#ffe8d2'],
  },
  camel: {
    title: 'Camel',
    about: 'A camel that an explorer can ride. It shares the horse farms of the Egyptian, Israelite and Islamic packs with horses and donkeys. An explorer can ride it, and it draws the caravan wagon.',
    name: 'farm-camels', file: 'livestock/camel.glb', height: CAMEL_HEIGHT, stride: 0.55,
    coats: ['#ffffff', '#ffeeda', '#dcc6ac'],
  },
  hen: {
    title: 'Hen',
    about: 'A white hen that pecks around the yards of chicken farms, among flockmates in brown and cream.',
    name: 'farm-hens', file: 'chickens/chickens.glb', mesh: 'hen', height: HEN_HEIGHT, stride: 0.36,
    coats: ['#ffffff', '#b9774a', '#f3e3c4', '#ffffff', '#8c5a3c'],
  },
  rooster: {
    title: 'Rooster',
    about: 'The rooster that struts among the hens of chicken farms.',
    name: 'farm-roosters', file: 'chickens/chickens.glb', mesh: 'rooster', height: 1.35 * HEN_HEIGHT, stride: 0.36,
  },
  chick: {
    title: 'Chick',
    about: 'A chick that follows the hens around the yards of chicken farms.',
    name: 'farm-chicks', file: 'chickens/chickens.glb', mesh: 'chick', height: 0.4 * HEN_HEIGHT, stride: 0.36,
  },
  retriever: {
    title: 'Golden retriever',
    about: 'A golden retriever that lives on working farms.',
    name: 'farm-retrievers', file: 'dogs/retriever.glb', height: DOG_HEIGHT, stride: 0.62,
  },
  guardian: {
    title: 'Guardian dog',
    about: 'A tall black guardian dog that lives on working farms.',
    name: 'farm-guardian-dogs', file: 'dogs/guardian.glb', height: 1.3 * DOG_HEIGHT, stride: 0.72,
  },
  elephant: {
    title: 'Elephant',
    about: 'An Asian elephant that walks in the procession of the Festival Arena in the Ancient India pack, and raises its trunk when the line halts.',
    name: 'festival-elephants', part: 'festival-elephant', mesh: 'elephant', height: ELEPHANT_HEIGHT, stride: 0.44,
    coats: ['#ffffff', '#ece5de', '#dcd6d2', '#f4ebe2'],
  },
};
export const ANIMAL_MESH_NAMES = Object.values(MODELS).map(model => model.name);

export type AnimalModel = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial };

function findAnimalMesh(scene: THREE.Object3D, name?: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const mesh = name ? scene.getObjectByName(name) : scene.children[0];
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)
    || mesh.geometry.morphAttributes.position?.length !== WALK_FRAMES + 1) {
    throw new Error('Farm animal model is missing its baked poses');
  }
  return mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

function readAnimalModel(scene: THREE.Group, name?: string): AnimalModel {
  const { geometry, material } = findAnimalMesh(scene, name);
  return { geometry, material };
}

/** Every animal, for the model gallery. */
export const ANIMAL_CATALOG = (Object.keys(MODELS) as AnimalModelKind[]).flatMap(kind => {
  const { file, title, about } = MODELS[kind];
  return file ? [{ kind, file: `models/${file}`, title, about }] : [];
});

/** One animal from its freshly loaded file, in its first coat, with its walk as a looping clip. */
export function createAnimalPreview(kind: AnimalModelKind, scene: THREE.Object3D): { object: THREE.Mesh; animations: THREE.AnimationClip[] } {
  const { mesh: name, coats, height } = MODELS[kind];
  const object = findAnimalMesh(scene, name);
  object.removeFromParent();
  if (coats) object.material.color.multiply(new THREE.Color(coats[0]));
  // The loader's bounds allow for every pose, which would lift the standing animal off the ground.
  const position = object.geometry.getAttribute('position') as THREE.BufferAttribute;
  object.geometry.boundingBox = new THREE.Box3().setFromBufferAttribute(position);
  // Smaller animals step quicker.
  const duration = 1.2 * Math.sqrt(height / COW_HEIGHT);
  const times: number[] = [];
  const weights: number[] = [];
  for (let key = 0; key <= WALK_FRAMES; key++) {
    times.push(duration * key / WALK_FRAMES);
    for (let pose = 0; pose <= GRAZE_FRAME; pose++) weights.push(pose === key % WALK_FRAMES ? 1 : 0);
  }
  const walk = new THREE.NumberKeyframeTrack('.morphTargetInfluences', times, weights);
  return { object, animations: [new THREE.AnimationClip('walk', duration, [walk])] };
}

const models = new Map<AnimalModelKind, Promise<AnimalModel | null>>();
const scenes = new Map<string, Promise<THREE.Group>>();

export function loadAnimalModel(kind: AnimalModelKind): Promise<AnimalModel | null> {
  const { file, part, mesh, local } = MODELS[kind];
  const partUrl = part && packPartUrl(part);
  // Not remembered: the pack may be mounted later.
  if (part && !partUrl) return Promise.resolve(null);
  if (!part && !file && !import.meta.env.DEV) return Promise.resolve(null);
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
    if (!part && !file) return null;
    // The chickens share one file.
    let scene = scenes.get(part ?? file!);
    if (!scene) scenes.set(part ?? file!, scene = loader.loadAsync(partUrl ?? `${base}models/${file}`).then(gltf => gltf.scene));
    return readAnimalModel(await scene, mesh);
  }).catch(error => {
    console.warn(`Could not load the ${kind} model.`, error);
    return null;
  });
  models.set(kind, pending);
  return pending;
}

/** What an animal wears: a second mesh of its file, in the animal's own space. */
export async function loadAnimalTack(kind: AnimalModelKind, name: string): Promise<AnimalModel | null> {
  if (!await loadAnimalModel(kind)) return null;
  const mesh = (await scenes.get(MODELS[kind].part ?? MODELS[kind].file ?? ''))?.getObjectByName(name);
  return mesh instanceof THREE.Mesh ? { geometry: mesh.geometry, material: mesh.material } : null;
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
