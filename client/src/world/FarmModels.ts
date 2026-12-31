import * as THREE from 'three';
import { BuildingType, CELL_SIZE, FARM_USES, getFarmEntrance, type CropSeason, type CultureFarmAnimal, type CultureFarmAnimals, type CultureFarmBarn, type Grid, type HeightField, type PlacedBuilding, type Position } from '@cityzen/shared';

import { CAR_SCALE } from './CarScale.js';
import type { Massing } from './CityBuildings.js';
import type { StreetHorse } from './explore/HorseKeeper.js';
import { ANIMAL_MESH_NAMES, COW_HEIGHT, DOG_HEIGHT, HORSE_HEIGHT, GrazingAnimals, loadAnimalModel, type AnimalModel, type AnimalModelKind } from './GrazingAnimals.js';
import { seededRandom } from './countryTrees.js';
import { CROP_ROW_PITCH, CROP_ROW_START, cropYard } from './FarmYard.js';
import { angleDelta } from './explore/types.js';
import type { Obstacle } from './explore/ObstacleMap.js';

interface Box {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  color: string;
  tilt?: number;
  stride?: number;
}

interface Enclosure {
  x: number;
  z: number;
  w: number;
  d: number;
  /** How far its surface is laid above the ground. */
  lift: number;
}

interface Animal extends Position {
  model: AnimalModelKind;
  /** Boxes drawn until the model has loaded. */
  parts: Box[];
  heading: number;
  speed: number;
  wait: number;
  target: Position;
  random: () => number;
  travelled: number;
  stride: number;
  walkBlend: number;
  grazeBlend: number;
  /** Led out of the pasture to be ridden. */
  away?: boolean;
}

interface AnimalGroup {
  enclosure: Enclosure;
  kind: AnimalKind;
  /** The kinds in it, in turn. */
  herd: readonly AnimalModelKind[];
  animals: Animal[];
}

interface AnimalPose extends Position {
  y: number;
  yaw: number;
  cos: number;
  sin: number;
  stride: number;
}

const FIELD_LOOKS: Record<CropSeason, { soil: string; rows: readonly string[]; height: number; width: number }> = {
  spring: { soil: '#70503a', rows: ['#6f8a46', '#82924f', '#648647', '#97a35b'], height: 0.016, width: 0.075 },
  summer: { soil: '#795e40', rows: ['#627f3a', '#789330', '#85a342', '#6f8934'], height: 0.057, width: 0.15 },
  autumn: { soil: '#80613e', rows: ['#b89840', '#c6a54d', '#a78b42', '#d4b05a'], height: 0.050, width: 0.14 },
  winter: { soil: '#675748', rows: ['#776453', '#7b6854', '#706050', '#7f6b58'], height: 0.008, width: 0.105 },
};

// Stand-in boxes: cattle use the traffic scale, and chickens are roughly one fifth as long.
/** Height, in cells, that puts an animal out of sight. */
const AWAY = -1000;
const CHICKEN_SCALE = CAR_SCALE * 0.19;
const FENCE_SCALE = CAR_SCALE * 0.85;
const MOVEMENT = {
  cattle: { scale: CAR_SCALE, clearance: 2.4 * COW_HEIGHT / CELL_SIZE, speed: 0.075, speedRange: 0.075, turn: 1.8, pause: 1, pauseRange: 6, startPause: 4, step: 0.13, stride: 0.021 },
  horse: { scale: CAR_SCALE, clearance: 1.85 * HORSE_HEIGHT / CELL_SIZE, speed: 0.10, speedRange: 0.075, turn: 1.65, pause: 1, pauseRange: 6, startPause: 4, step: 0.16, stride: 0.024 },
  chicken: { scale: CHICKEN_SCALE, clearance: 0.42 * CHICKEN_SCALE, speed: 0.03, speedRange: 0.035, turn: 5, pause: 0.35, pauseRange: 2, startPause: 1.6, step: 0.033, stride: 0.006 },
} as const;
type AnimalKind = keyof typeof MOVEMENT;
/** Who is in a chicken yard, in order: mostly hens. */
const FLOCK: readonly AnimalModelKind[] = ['hen', 'hen', 'rooster', 'hen', 'chick', 'hen', 'hen', 'chick', 'hen'];

/** The model of each animal an era can name. */
const eraAnimal = (animal: CultureFarmAnimal): AnimalModelKind => animal === 'dairy-cow' ? 'cattle' : animal;

const names = ['farm-ground', 'farm-structures', 'farm-silos', 'farm-silo-roofs', 'farm-glass', 'farm-barns', 'farm-animals', ...ANIMAL_MESH_NAMES];

/** The barn of a cattle or horse farm, in the model's metres: its hall, and how far its roofs reach past the hall's middle. */
const BARN = { length: 23.9, depth: 12.52, gableEnd: 13.68, back: 6.56, leanTo: 10.76 };
/** Tiles to a metre of barn: it fills the strip between the farm's front edge and the pasture fence. */
const BARN_SCALE = 1.3 / (BARN.back + BARN.leanTo);

type BarnKind = 'barn' | CultureFarmBarn;
type FarmColors = Record<'cattle' | 'horse', string>;
/** Every barn stands on the same plot. They differ in height, and in the colours of the shed that stands in for them. */
const BARNS: Record<BarnKind, { eave: number; rise: number; walls: FarmColors; roof: FarmColors }> = {
  barn: { eave: 6.3, rise: 6.05, walls: { cattle: '#a04336', horse: '#90674b' }, roof: { cattle: '#623a33', horse: '#564038' } },
  'stone-stable': { eave: 4.4, rise: 0.83, walls: { cattle: '#d3bf98', horse: '#d3bf98' }, roof: { cattle: '#bda47b', horse: '#bda47b' } },
};

type BarnModel = { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial };
const barnModels = new Map<BarnKind, Promise<BarnModel | null>>();

function loadBarn(kind: BarnKind): Promise<BarnModel | null> {
  const existing = barnModels.get(kind);
  if (existing) return existing;
  const pending = import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${kind}/${kind}.glb`);
    const mesh = scene.children[0];
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
      throw new Error(`The ${kind} model holds no mesh`);
    }
    return { geometry: mesh.geometry, material: mesh.material };
  }).catch(error => {
    console.warn(`Could not load the ${kind} model.`, error);
    return null;
  });
  barnModels.set(kind, pending);
  return pending;
}
const transform = new THREE.Object3D();
const tint = new THREE.Color();

function writeBox(mesh: THREE.InstancedMesh, index: number, b: Box, pose?: AnimalPose): void {
  let { x, y, z } = b;
  if (pose) {
    const step = pose.stride * (b.stride ?? 0);
    const forward = x + step;
    x = pose.x + forward * pose.cos + z * pose.sin;
    z = pose.z - forward * pose.sin + z * pose.cos;
    y += pose.y + Math.max(0, step) * 0.45;
  }
  transform.position.set(x * CELL_SIZE, y * CELL_SIZE, z * CELL_SIZE);
  transform.scale.set(b.w * CELL_SIZE, b.h * CELL_SIZE, b.d * CELL_SIZE);
  transform.rotation.set(b.tilt ?? 0, pose?.yaw ?? 0, 0);
  transform.updateMatrix();
  mesh.setMatrixAt(index, transform.matrix);
}

function boxBatch(
  name: string, boxes: readonly Box[], opacity = 1, geometry: THREE.BufferGeometry = new THREE.BoxGeometry(1, 1, 1),
): THREE.InstancedMesh {
  const material = new THREE.MeshStandardMaterial({ roughness: opacity < 1 ? 0.27 : 0.85, opacity, transparent: opacity < 1, depthWrite: opacity === 1 });
  if (opacity < 1) material.userData.glassOpacity = opacity;
  const mesh = new THREE.InstancedMesh(geometry, material, boxes.length);
  mesh.name = name;
  mesh.castShadow = opacity === 1 && name !== 'farm-animals';
  mesh.receiveShadow = true;
  boxes.forEach((box, i) => {
    writeBox(mesh, i, box);
    mesh.setColorAt(i, tint.set(box.color));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

function livestock(kind: AnimalKind, i: number): Box[] {
  const cow = kind === 'cattle';
  const { scale } = MOVEMENT[kind];
  const pale = cow ? '#e6dfc9' : i % 2 ? '#b67a52' : '#eee5cc';
  const dark = cow ? '#39312c' : pale;
  const parts: Box[] = [];
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, stride?: number) =>
    parts.push({ x: x * scale, y: y * scale, z: z * scale, w: w * scale, h: h * scale, d: d * scale, color, stride });
  if (kind === 'horse') {
    const bay = '#a05c38';
    const mane = '#3f2a24';
    add(0, 0.164, 0, 0.285, 0.105, 0.112, bay);
    add(0.107, 0.202, 0, 0.083, 0.14, 0.069, bay);
    add(0.117, 0.234, 0, 0.036, 0.099, 0.029, mane);
    add(0.157, 0.249, 0, 0.115, 0.062, 0.061, bay);
    add(0.212, 0.238, 0, 0.046, 0.041, 0.049, '#634536');
    for (const z of [-0.018, 0.018]) add(0.137, 0.291, z, 0.019, 0.034, 0.014, mane);
    add(-0.151, 0.13, 0, 0.034, 0.145, 0.031, mane);
    for (const x of [-0.09, 0.097]) {
      for (const z of [-0.036, 0.036]) add(x, 0.062, z, 0.035, 0.124, 0.03, mane, Math.sign(x * z));
    }
    return parts;
  }
  add(0, 0.13, 0, 0.26, 0.13, 0.13, pale);
  add(0.15, 0.14, 0, 0.10, 0.10, 0.09, dark);
  if (cow) add(-0.045, 0.18, 0, 0.075, 0.035, 0.134, dark);
  else add(0.185, 0.20, 0, 0.055, 0.06, 0.055, '#bb493a');
  for (const x of cow ? [-0.085, 0.085] : [0]) {
    for (const z of [-0.042, 0.042]) {
      add(x, 0.043, z, 0.027, 0.086, 0.027, dark, Math.sign((cow ? x : 1) * z));
    }
  }
  return parts;
}

function randomEnclosurePoint(enclosure: Enclosure, inset: number, random: () => number): Position {
  return {
    x: enclosure.x + inset + random() * (enclosure.w - 2 * inset),
    z: enclosure.z + inset + random() * (enclosure.d - 2 * inset),
  };
}

function createAnimalGroup(enclosure: Enclosure, kind: AnimalKind, count: number, herd: readonly AnimalModelKind[]): AnimalGroup {
  const movement = MOVEMENT[kind];
  const inset = movement.clearance;
  const random = seededRandom(enclosure.x * 73856093 + enclosure.z * 19349663);
  const animals: Animal[] = [];
  for (let i = 0; i < count; i++) {
    let position = randomEnclosurePoint(enclosure, inset, random);
    let bestSpacing = 0;
    // Sample open spots to scatter animals across the enclosure.
    for (let j = 0; animals.length && j < 12; j++) {
      const candidate = randomEnclosurePoint(enclosure, inset, random);
      const spacing = Math.min(...animals.map(animal => Math.hypot(animal.x - candidate.x, animal.z - candidate.z)));
      if (spacing <= bestSpacing) continue;
      position = candidate;
      bestSpacing = spacing;
    }
    const individual = seededRandom(random() * 2147483646);
    animals.push({
      ...position, model: herd[i % herd.length], parts: livestock(kind, i),
      heading: individual() * 2 * Math.PI, speed: movement.speed + movement.speedRange * individual(),
      wait: movement.startPause * individual(), target: randomEnclosurePoint(enclosure, inset, individual),
      random: individual, travelled: 0, stride: 0, walkBlend: 0, grazeBlend: 0,
    });
  }
  return { enclosure, kind, herd, animals };
}

function walkAnimal(animal: Animal, group: AnimalGroup, dt: number): void {
  animal.stride = 0;
  if (animal.wait > 0) {
    animal.wait -= dt;
    return;
  }
  const movement = MOVEMENT[group.kind];
  const clearance = movement.clearance;
  const dx = animal.target.x - animal.x;
  const dz = animal.target.z - animal.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.2 * movement.step) {
    animal.wait = movement.pause + movement.pauseRange * animal.random();
    animal.target = randomEnclosurePoint(group.enclosure, clearance, animal.random);
    return;
  }
  const wantedHeading = Math.atan2(-dz, dx);
  const turn = movement.turn * dt;
  animal.heading += THREE.MathUtils.clamp(angleDelta(animal.heading, wantedHeading), -turn, turn);
  const step = Math.min(distance, animal.speed * dt) * Math.max(0, Math.cos(angleDelta(animal.heading, wantedHeading)));
  if (step <= 0) return;
  const x = animal.x + dx / distance * step;
  const z = animal.z + dz / distance * step;
  if (group.animals.some(other => other !== animal && !other.away && Math.hypot(other.x - x, other.z - z) < clearance)) {
    animal.target = randomEnclosurePoint(group.enclosure, clearance, animal.random);
    animal.wait = 0.3 + animal.random();
    return;
  }
  animal.x = x;
  animal.z = z;
  animal.travelled += step;
  animal.stride = Math.sin(animal.travelled * 2 * Math.PI / movement.step) * movement.stride;
}

export const DOG_BREEDS = ['retriever', 'guardian'] as const satisfies readonly AnimalModelKind[];
type DogBreed = typeof DOG_BREEDS[number];

/** A farm's dog: it keeps to a spot by the buildings until someone walks up, then goes along with them. */
export interface FarmDog extends Position {
  breed: DogBreed;
  home: Position;
  /** The farm it lives on, in cells. */
  farm: Omit<Enclosure, 'lift'>;
  heading: number;
  /** Which way it is going round an obstacle (its sign), and for how many more seconds it will keep to that side. */
  detour: number;
  following: boolean;
  wait: number;
  target: Position;
  random: () => number;
  travelled: number;
  walkBlend: number;
  sniffBlend: number;
}

/** Distances in cells, speeds in cells a second. A walker strolls at 0.19 and runs at 0.55. */
export const DOG = {
  /** How near the farm a walker comes before the dog runs over, and how far off they get before it turns back. */
  notice: 0.9, leash: 4,
  /** How close it comes to the walker. */
  heel: 1.1 * DOG_HEIGHT / CELL_SIZE,
  run: 0.62, stroll: 0.05, turn: 7,
  /** How far from its spot it wanders when alone. */
  roam: 0.14,
  /** Room one dog leaves another. */
  spacing: 1.6 * DOG_HEIGHT / CELL_SIZE,
} as const;

export function createFarmDog(breed: DogBreed, farm: FarmDog['farm'], home: Position): FarmDog {
  const random = seededRandom(home.x * 83492791 + home.z * 12582917);
  return {
    ...home, breed, home, farm, heading: random() * 2 * Math.PI, detour: 0, following: false, wait: 1 + 3 * random(),
    target: home, random, travelled: 0, walkBlend: 0, sniffBlend: 0,
  };
}

/**
 * Moves a dog for one frame. `visitor` is whoever is on foot in the town; `blocked` says where a building stands.
 * The dog only ever closes to heel and keeps pace: it does not push, bark or bite.
 */
export function stepFarmDog(
  dog: FarmDog, visitor: Position | null, dt: number, blocked?: (x: number, z: number) => boolean,
): void {
  const { farm } = dog;
  const away = visitor ? Math.hypot(
    Math.max(farm.x - visitor.x, 0, visitor.x - farm.x - farm.w), Math.max(farm.z - visitor.z, 0, visitor.z - farm.z - farm.d),
  ) : Infinity;
  const following = away < (dog.following ? DOG.leash : DOG.notice);
  if (dog.following && !following) {
    dog.target = dog.home;
    dog.wait = 0;
  }
  dog.following = following;

  let moved = 0;
  const goal = following ? visitor! : dog.target;
  const dx = goal.x - dog.x;
  const dz = goal.z - dog.z;
  const distance = Math.hypot(dx, dz);
  const reach = following ? DOG.heel : 0.01;
  if (!following && dog.wait > 0) {
    dog.wait -= dt;
  } else if (distance > reach) {
    // It slows as it arrives, so at heel it settles into the walker's own pace.
    const pace = following || Math.hypot(dog.x - dog.home.x, dog.z - dog.home.z) > 2 * DOG.roam ? DOG.run : DOG.stroll;
    const speed = Math.min(pace, (distance - reach) * 5);
    // With something in the way it goes round, keeping to the side it first turned to until the way is clear.
    const straight = Math.atan2(-dz, dx);
    const probe = Math.max(speed * dt, 0.04);
    const open = (angle: number) => !blocked?.(dog.x + Math.cos(angle) * probe, dog.z - Math.sin(angle) * probe);
    let wanted: number | null = straight;
    if (open(straight)) {
      dog.detour = Math.sign(dog.detour) * Math.max(0, Math.abs(dog.detour) - dt);
    } else {
      const side = Math.sign(dog.detour) || 1;
      // All the way round to doubling back, before trying the other side: along a wall the goal may lie behind it.
      const turns = [1, 2, 3, 4, 5, 6].map(i => side * i * Math.PI / 6).concat([1, 2, 3, 4, 5].map(i => -side * i * Math.PI / 6));
      const way = turns.find(angle => open(straight + angle));
      wanted = way === undefined ? null : straight + way;
      if (way !== undefined) dog.detour = Math.sign(way) * 0.6;
    }
    if (wanted !== null) {
      const turn = DOG.turn * dt;
      dog.heading += THREE.MathUtils.clamp(angleDelta(dog.heading, wanted), -turn, turn);
      moved = speed * dt * Math.max(0, Math.cos(angleDelta(dog.heading, wanted)));
      dog.x += Math.cos(wanted) * moved;
      dog.z -= Math.sin(wanted) * moved;
      dog.travelled += moved;
    }
  } else if (!following) {
    dog.wait = 1 + 5 * dog.random();
    const angle = dog.random() * 2 * Math.PI;
    const reachOut = DOG.roam * Math.sqrt(dog.random());
    const target = { x: dog.home.x + Math.cos(angle) * reachOut, z: dog.home.z + Math.sin(angle) * reachOut };
    dog.target = blocked?.(target.x, target.z) ? dog.home : target;
  }
  const walking = moved > 0.02 * dt ? 1 : 0;
  dog.walkBlend = THREE.MathUtils.lerp(dog.walkBlend, walking, 1 - Math.exp(-dt * 12));
  dog.sniffBlend = THREE.MathUtils.lerp(dog.sniffBlend, !following && dog.wait > 1.2 ? 1 : 0, 1 - Math.exp(-dt * 3));
}

export class FarmModels {
  readonly massing: Massing[] = [];
  readonly obstacles: Obstacle[] = [];
  private key = '';
  private ground?: HeightField | null;
  private animalGroups = new Map<string, AnimalGroup>();
  private dogs = new Map<string, FarmDog>();
  private visitor: Position | null = null;
  private blocked?: (x: number, z: number, y: number) => boolean;
  private readonly dogBlocked = (x: number, z: number) =>
    !!this.blocked?.(x, z, (this.ground?.heightAt(x, z) ?? 0) / CELL_SIZE + 0.02);
  private animalMesh?: THREE.InstancedMesh;
  private grazingMeshes = new Map<AnimalModelKind, GrazingAnimals>();
  private grazingModels = new Map<AnimalModelKind, AnimalModel>();
  private requestedModels = new Set<AnimalModelKind>();
  private readonly barns = new Map<BarnKind, BarnModel>();
  private barnMesh?: THREE.InstancedMesh;
  private readonly requestedBarns = new Set<BarnKind>();
  private built?: Parameters<FarmModels['rebuild']>;
  private elapsed = 0;
  private lastAnimalUpdate = 0;

  constructor(private readonly parent: THREE.Group, private readonly onModelReady?: () => void) {}

  clear(): void {
    for (const batch of this.grazingMeshes.values()) batch.dispose();
    this.grazingMeshes.clear();
    if (this.barnMesh) {
      // Its geometry belongs to the loaded model.
      this.barnMesh.removeFromParent();
      this.barnMesh.dispose();
      (this.barnMesh.material as THREE.Material).dispose();
      this.barnMesh = undefined;
    }
    for (const child of this.parent.children.filter(child => names.includes(child.name)) as THREE.Mesh[]) {
      child.removeFromParent();
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      if (child instanceof THREE.InstancedMesh) child.dispose();
    }
    this.animalGroups = new Map();
    this.dogs = new Map();
    this.massing.length = 0;
    this.obstacles.length = 0;
    this.animalMesh = undefined;
    this.key = '';
  }

  /**
   * Tells the farm dogs where the player is walking, in cells, or null when nobody is on foot.
   * `blocked` says whether something stands at a point taller than the height `y`, in cells.
   */
  setVisitor(visitor: Position | null, blocked?: (x: number, z: number, y: number) => boolean): void {
    this.visitor = visitor;
    this.blocked = blocked;
  }

  /** Every horse and camel a rider could take, with its id and its place in the drawn batch of its kind. */
  private *horses(): Generator<{ id: string; animal: Animal; index: number }> {
    const drawn = { horse: 0, camel: 0 };
    for (const [key, group] of this.animalGroups) for (const [i, animal] of group.animals.entries()) {
      const { model } = animal;
      if ((model === 'horse' || model === 'camel') && this.grazingMeshes.has(model)) yield { id: `${key}#${i}`, animal, index: drawn[model]++ };
    }
  }

  private horse(id: string, animal: Animal, index: number): StreetHorse {
    const kind = animal.model === 'camel' ? 'camel' : 'horse';
    this.grazingMeshes.get(kind)!.mesh.getColorAt(index, tint);
    return { id, x: animal.x, z: animal.z, yaw: animal.heading, coat: tint.getHex(), kind };
  }

  /** The horse nearest a point, within `radius` cells of its middle. */
  nearestHorse(x: number, z: number, radius: number): StreetHorse | null {
    let best: { id: string; animal: Animal; index: number } | null = null;
    for (const horse of this.horses()) {
      const distance = Math.hypot(horse.animal.x - x, horse.animal.z - z);
      if (horse.animal.away || distance >= radius) continue;
      best = horse;
      radius = distance;
    }
    return best && this.horse(best.id, best.animal, best.index);
  }

  takeHorse(id: string): StreetHorse | null {
    for (const { id: own, animal, index } of this.horses()) {
      if (own !== id || animal.away) continue;
      animal.away = true;
      this.drawAnimals();
      return this.horse(id, animal, index);
    }
    return null;
  }

  returnHorse(id: string): void {
    for (const { id: own, animal } of this.horses()) if (own === id) animal.away = false;
  }

  /** Whether the straight way from a to b crosses the fence of a pasture. */
  crossesFence(ax: number, az: number, bx: number, bz: number): boolean {
    for (const { kind, enclosure: e } of this.animalGroups.values()) {
      if (kind === 'chicken') continue;
      const inside = (x: number, z: number) => x > e.x && x < e.x + e.w && z > e.z && z < e.z + e.d;
      if (inside(ax, az) !== inside(bx, bz)) return true;
    }
    return false;
  }

  /** The dogs, for tests. */
  farmDogs(): readonly FarmDog[] {
    return [...this.dogs.values()];
  }

  update(dt: number): void {
    // The dogs move every frame: one may be trotting right beside the camera.
    if (this.dogs.size) {
      const dogs = [...this.dogs.values()];
      for (const dog of dogs) {
        // A dog does not step closer to another that is already near: side by side, they share the walker.
        stepFarmDog(dog, this.visitor, Math.min(dt, 0.1), (x, z) => this.dogBlocked(x, z) || dogs.some(other => {
          const gap = Math.hypot(other.x - x, other.z - z);
          return other !== dog && gap < DOG.spacing && gap < Math.hypot(other.x - dog.x, other.z - dog.z);
        }));
      }
      for (const breed of DOG_BREEDS) {
        const batch = this.grazingMeshes.get(breed);
        if (!batch) continue;
        this.drawDogs(breed, batch);
        batch.finishUpdate();
      }
    }
    if (!this.animalMesh && !this.grazingMeshes.size) return;
    this.elapsed += dt;
    const step = this.elapsed - this.lastAnimalUpdate;
    if (step < 1 / 20) return;
    this.lastAnimalUpdate = this.elapsed;
    for (const group of this.animalGroups.values()) {
      for (const animal of group.animals) {
        if (animal.away) continue;
        const previousDistance = animal.travelled;
        walkAnimal(animal, group, Math.min(step, 0.1));
        const chicken = group.kind === 'chicken';
        const walking = animal.travelled > previousDistance ? 1 : 0;
        // Cattle and horses graze through a long pause; chickens peck again and again.
        const grazing = chicken ? animal.wait > 0.25 && animal.wait % 0.7 > 0.35 : animal.wait > 1.1;
        animal.walkBlend = THREE.MathUtils.lerp(animal.walkBlend, walking, 1 - Math.exp(-step * (chicken ? 14 : 9)));
        animal.grazeBlend = THREE.MathUtils.lerp(animal.grazeBlend, grazing ? 1 : 0, 1 - Math.exp(-step * (chicken ? 12 : 2.8)));
      }
    }
    this.drawAnimals();
  }

  private drawDogs(breed: DogBreed, batch: GrazingAnimals): void {
    let index = 0;
    for (const dog of this.dogs.values()) {
      if (dog.breed === breed) batch.setPose(index++, dog.x, (this.ground?.heightAt(dog.x, dog.z) ?? 0) / CELL_SIZE, dog.z, dog.heading,
        dog.travelled, dog.walkBlend, dog.sniffBlend);
    }
  }

  private drawAnimals(): void {
    const mesh = this.animalMesh;
    let index = 0;
    const indices = new Map<AnimalModelKind, number>();
    for (const breed of DOG_BREEDS) {
      const dogs = this.grazingMeshes.get(breed);
      if (dogs) this.drawDogs(breed, dogs);
    }
    const pose: AnimalPose = { x: 0, z: 0, y: 0, yaw: 0, cos: 1, sin: 0, stride: 0 };
    for (const group of this.animalGroups.values()) {
      for (const animal of group.animals) {
        pose.x = animal.x;
        pose.z = animal.z;
        // One that is being ridden keeps its place in the batch, out of sight.
        pose.y = animal.away ? AWAY : (this.ground?.heightAt(animal.x, animal.z) ?? 0) / CELL_SIZE + group.enclosure.lift;
        const batch = this.grazingMeshes.get(animal.model);
        if (batch) {
          const place = indices.get(animal.model) ?? 0;
          indices.set(animal.model, place + 1);
          batch.setPose(place, pose.x, pose.y, pose.z, animal.heading,
            animal.travelled, animal.walkBlend, animal.grazeBlend);
          continue;
        }
        if (!mesh) continue;
        pose.yaw = animal.heading;
        pose.cos = Math.cos(animal.heading);
        pose.sin = Math.sin(animal.heading);
        pose.stride = animal.stride;
        for (const part of animal.parts) writeBox(mesh, index++, part, pose);
      }
    }
    if (mesh) mesh.instanceMatrix.needsUpdate = true;
    for (const batch of this.grazingMeshes.values()) batch.finishUpdate();
  }

  rebuild(
    buildings: readonly PlacedBuilding[], grid: Grid | undefined, ground?: HeightField | null, season: CropSeason = 'spring',
    eraAnimals?: CultureFarmAnimals, barnKind: BarnKind = 'barn',
  ): void {
    const farms = buildings.filter(b => b.type === BuildingType.ZONE_AGRICULTURE && b.farm);
    const byId = new Map(grid && farms.length ? buildings.map(b => [b.id, b]) : []);
    const sites = farms.map(b => ({
      b, farm: b.farm!,
      entrance: grid ? getFarmEntrance(grid, byId, b.position, b.farm!) : undefined,
    }));
    const key = JSON.stringify(sites.map(({ b, farm, entrance }) => [
      b.id, b.position, farm, b.developmentLevel, entrance, farm.use === 'crops' ? season : null,
      farm.use === 'cattle' || farm.use === 'horse' ? eraAnimals?.[farm.use] : null,
    ]).concat([[barnKind]]));
    if (key === this.key && ground === this.ground) return;
    const previousGroups = this.animalGroups;
    const previousDogs = this.dogs;
    this.clear();
    this.key = key;
    this.ground = ground;
    this.built = [buildings, grid, ground, season, eraAnimals, barnKind];
    if (!farms.length) return;

    const vertices: number[] = [];
    const colors: number[] = [];
    const solid: Box[] = [];
    const glass: Box[] = [];
    const silos: Box[] = [];
    const siloRoofs: Box[] = [];
    const barns: Array<{ x: number; y: number; z: number }> = [];
    const barnModel = this.barns.get(barnKind);
    const heightAt = (x: number, z: number) => (ground?.heightAt(x, z) ?? 0) / CELL_SIZE;
    const surface = (x: number, z: number, w: number, d: number, color: string, lift = 0.004) => {
      tint.set(color);
      const nx = Math.ceil(w * 3), nz = Math.ceil(d * 3);
      const vertex = (px: number, pz: number) => {
        vertices.push(px * CELL_SIZE, (heightAt(px, pz) + lift) * CELL_SIZE, pz * CELL_SIZE);
        colors.push(tint.r, tint.g, tint.b);
      };
      for (let iz = 0; iz < nz; iz++) {
        const z0 = z + iz * d / nz, z1 = z + (iz + 1) * d / nz;
        for (let ix = 0; ix < nx; ix++) {
          const x0 = x + ix * w / nx, x1 = x + (ix + 1) * w / nx;
          vertex(x0, z0); vertex(x0, z1); vertex(x1, z0);
          vertex(x1, z0); vertex(x0, z1); vertex(x1, z1);
        }
      }
    };
    /** A gabled shed on its foundation. `drawn` is false where a model stands in for the boxes. */
    const shed = (
      x: number, z: number, w: number, d: number, h: number, walls: string, roof: string, glazed = false,
      rise = d * 0.24, drawn = true,
    ) => {
      const base = (ground?.padY({ x: x - w / 2, z: z - d / 2, w, d }) ?? 0) / CELL_SIZE;
      const foundation = Math.max(0.02, base - heightAt(x, z));
      solid.push({ x, z, y: base - foundation / 2, w, d, h: foundation, color: glazed ? '#6c7453' : '#9b8b78' });
      const bounds = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, base };
      this.obstacles.push({ ...bounds, top: h + rise });
      this.massing.push({
        ...bounds, wall: h, roof: rise, hip: false,
        color: tint.set(walls).getHex(), roofColor: tint.set(roof).getHex(), kind: 3, seed: 0, facade: 0,
      });
      if (!drawn) return base;
      const body = { x, z, y: base + h / 2, w, d, h, color: walls };
      (glazed ? glass : solid).push(body);
      for (const sign of [-1, 1]) {
        const panel = {
          x, z: z + sign * d / 4, y: base + h + rise / 2,
          w: w + 0.06, d: Math.hypot(d / 2, rise) + 0.025, h: 0.026,
          tilt: sign * Math.atan2(rise, d / 2), color: roof,
        };
        (glazed ? glass : solid).push(panel);
      }
      solid.push({ x, z, y: base + h + rise, w: w + 0.065, d: 0.03, h: 0.035, color: glazed ? '#dae5d0' : roof });
      if (glazed) {
        for (let xx = x - w / 2; xx <= x + w / 2 + 0.01; xx += w / Math.ceil(w / 0.35)) {
          for (const dz of [-d / 2, d / 2]) solid.push({
            x: xx, z: z + dz, y: base + h / 2, w: 0.022, h, d: 0.022, color: '#daebdd',
          });
        }
      } else {
        solid.push({ x, z: z + d / 2 + 0.013, y: base + h * 0.35, w: w * 0.32, d: 0.025, h: h * 0.70, color: '#ded1b4' });
        for (const offset of [-0.29, 0.29]) solid.push({
          x: x + w * offset, z: z + d / 2 + 0.015, y: base + h * 0.64, w: w * 0.11, d: 0.024, h: h * 0.20, color: '#333c40',
        });
      }
      return base;
    };
    const fence = (x: number, z: number, w: number, d: number) => {
      const postHeight = 0.21 * FENCE_SCALE;
      const postWidth = 0.04 * FENCE_SCALE;
      const railWidth = 0.022 * FENCE_SCALE;
      const rail = (sx: number, sz: number, length: number, alongX: boolean) => {
        const steps = Math.ceil(length / (0.65 * CAR_SCALE));
        for (let i = 0; i < steps; i++) {
          const offset = i * length / steps;
          const span = length / steps;
          const px = sx + (alongX ? offset : 0), pz = sz + (alongX ? 0 : offset);
          const cx = px + (alongX ? span / 2 : 0), cz = pz + (alongX ? 0 : span / 2);
          solid.push({
            x: px, z: pz, y: heightAt(px, pz) + postHeight / 2,
            w: postWidth, h: postHeight, d: postWidth, color: '#ad9472',
          });
          for (const y of [0.075, 0.145]) solid.push({
            x: cx, z: cz, y: heightAt(cx, cz) + y * FENCE_SCALE, w: alongX ? span : railWidth,
            h: 0.025 * FENCE_SCALE, d: alongX ? railWidth : span, color: '#c5ad80',
          });
        }
      };
      rail(x, z, w, true); rail(x, z + d, w, true);
      rail(x, z, d, false); rail(x + w, z, d, false);
    };
    const populateEnclosure = (id: string, enclosure: Enclosure, kind: AnimalKind, count: number, herd: readonly AnimalModelKind[]) => {
      const previous = previousGroups.get(id);
      const sameEnclosure = previous && previous.kind === kind && previous.animals.length === count
        && previous.herd.join() === herd.join()
        && previous.enclosure.x === enclosure.x && previous.enclosure.z === enclosure.z
        && previous.enclosure.w === enclosure.w && previous.enclosure.d === enclosure.d;
      this.animalGroups.set(id, sameEnclosure ? previous : createAnimalGroup(enclosure, kind, count, herd));
    };
    for (const { b, farm, entrance } of sites) {
      const { x, z } = b.position;
      const { w, d, use } = farm;
      const active = !!b.developmentLevel;
      const look = FIELD_LOOKS[season];
      const soil = use === 'crops' ? look.soil : (use === 'cattle' || use === 'horse') ? '#768c45' : '#796045';
      surface(x + 0.04, z + 0.04, w - 0.08, d - 0.08, active ? soil : '#a09563');
      const fieldColors = use === 'crops' ? look.rows : [FARM_USES[use].color];
      for (const [i, color] of fieldColors.entries()) {
        const depth = d / fieldColors.length;
        const cz = z + (i + 0.5) * depth;
        this.massing.push({
          x0: x + 0.08, x1: x + w - 0.08, z0: cz - depth / 2 + 0.04, z1: cz + depth / 2 - 0.04,
          base: heightAt(x + w / 2, cz), wall: 0.012, roof: 0.012, hip: false,
          color: tint.set(color).getHex(), roofColor: tint.getHex(), kind: 3, seed: 0, facade: 0,
        });
      }
      if (!active) continue;

      // The dogs wait on open ground beside the farm's buildings.
      const kennel = use === 'crops' ? { x: x + 0.95, z: z + 0.42 }
        : use === 'cattle' || use === 'horse' ? { x: x + w * 0.26, z: z + 1.38 }
          : { x: x + 0.2, z: z + 0.3 };
      for (const [i, breed] of DOG_BREEDS.entries()) {
        const home = { x: kennel.x, z: kennel.z + (i - 0.5) * 2 * DOG.spacing };
        const dog = previousDogs.get(`${b.id}/${breed}`);
        this.dogs.set(`${b.id}/${breed}`, dog && dog.home.x === home.x && dog.home.z === home.z && dog.farm.w === w && dog.farm.d === d
          ? dog : createFarmDog(breed, { x, z, w, d }, home));
      }

      if (use === 'crops') {
        const horizontal = w >= d;
        const short = horizontal ? d : w;
        const rows = Math.floor((short - 0.65) / CROP_ROW_PITCH);
        const shades = look.rows;
        // Packed earth round the shed, where the tractor stands (see FarmYard): the rows stop short of it.
        const yard = cropYard(b.position);
        surface(yard.x, yard.z, yard.w, yard.d, '#a38d68', 0.009);
        for (let i = 0; i < rows; i++) {
          const at = CROP_ROW_START + i * CROP_ROW_PITCH;
          const color = shades[(i + Math.floor(i / 5) + x + z) % shades.length];
          let [rx, rz, rw, rd] = horizontal ? [x + 0.35, z + at, w - 0.70, look.width]
            : [x + at, z + 0.35, look.width, d - 0.70];
          if (horizontal && rz < yard.z + yard.d && rz + rd > yard.z) {
            rw -= yard.x + yard.w + 0.04 - rx;
            rx = yard.x + yard.w + 0.04;
          } else if (!horizontal && rx < yard.x + yard.w && rx + rw > yard.x) {
            rd -= yard.z + yard.d + 0.04 - rz;
            rz = yard.z + yard.d + 0.04;
          }
          surface(rx, rz, rw, rd, color, look.height + 0.003 * (i % 3));
        }
        shed(x + 0.40, z + 0.40, 0.60, 0.48, 0.20, '#986a48', '#666762');
      } else if (use === 'greenhouse') {
        const rows = Math.max(2, Math.floor((d - 0.45) / 0.9));
        const rowDepth = (d - 0.65) / rows;
        for (let i = 0; i < rows; i++) {
          const cz = z + 0.325 + (i + 0.5) * rowDepth;
          surface(x + 0.45, cz - rowDepth * 0.24, w - 0.9, rowDepth * 0.48, '#799b46', 0.021);
          shed(x + w / 2, cz, w - 0.70, rowDepth * 0.7, 0.24, '#a1cbc7', '#b1dbd5', true);
        }
      } else if (use === 'cattle' || use === 'horse') {
        const horse = use === 'horse';
        // The barn stands in front of the pasture, its gates near the farm's corner and its lean-to facing the animals.
        const bx = x + 0.3 + BARN.gableEnd * BARN_SCALE;
        const bz = z + 0.2 + BARN.back * BARN_SCALE;
        const look = BARNS[barnKind];
        const by = shed(
          bx, bz, BARN.length * BARN_SCALE, BARN.depth * BARN_SCALE, look.eave * BARN_SCALE,
          look.walls[use], look.roof[use], false, look.rise * BARN_SCALE, !barnModel,
        );
        barns.push({ x: bx, y: by, z: bz });
        surface(x + 0.21, z + 1.55, w - 0.42, d - 1.80, '#829951', 0.013);
        const pasture = { x: x + 0.23, z: z + 1.57, w: w - 0.46, d: d - 1.82, lift: 0.013 };
        fence(pasture.x, pasture.z, pasture.w, pasture.d);
        const count = horse ? Math.min(14, Math.max(3, Math.floor(w * d / 7))) : Math.min(20, Math.max(4, Math.floor(w * d / 4)));
        const herd = eraAnimals?.[use];
        // An empty herd means that the era kept no such animals, so its pastures stay empty.
        populateEnclosure(b.id, pasture, use, herd?.length === 0 ? 0 : count, herd ? herd.map(eraAnimal) : [use]);
      } else {
        const rows = Math.max(1, Math.floor((d - 0.30) / 1.5));
        const rowDepth = (d - 0.45) / rows;
        for (let i = 0; i < rows; i++) {
          const cz = z + 0.35 + i * rowDepth;
          shed(x + w / 2, cz + 0.25, w - 0.8, 0.51, 0.24, '#e6d7b0', '#78635b');
          const sx = x + w - 0.23, sz = cz + 0.26;
          const sy = heightAt(sx, sz);
          silos.push({ x: sx, z: sz, y: sy + 0.16, w: 0.22, d: 0.22, h: 0.32, color: '#acaea7' });
          siloRoofs.push({ x: sx, z: sz, y: sy + 0.37, w: 0.24, d: 0.24, h: 0.10, color: '#848c8a' });
          const yard = Math.min(0.58, rowDepth - 0.66);
          surface(x + 0.46, cz + 0.58, w - 0.92, yard, '#ab956d', 0.012);
          fence(x + 0.46, cz + 0.58, w - 0.92, yard);
          populateEnclosure(`${b.id}/${i}`, { x: x + 0.46, z: cz + 0.58, w: w - 0.92, d: yard, lift: 0.012 },
            'chicken', Math.min(9, w + 2), FLOCK);
        }
      }
      if (entrance) {
        const { x: gx, z: gz, dx, dz } = entrance;
        surface(gx - (dx > 0 ? 0.42 : dx === 0 ? 0.25 : 0), gz - (dz > 0 ? 0.42 : dz === 0 ? 0.25 : 0),
          dx ? 0.42 : 0.50, dz ? 0.42 : 0.50, '#c2a77e', 0.045);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const land = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    land.name = 'farm-ground';
    land.receiveShadow = true;
    this.parent.add(land);
    if (solid.length) this.parent.add(boxBatch('farm-structures', solid));
    if (glass.length) this.parent.add(boxBatch('farm-glass', glass, 0.60));
    if (silos.length) {
      this.parent.add(boxBatch('farm-silos', silos, 1, new THREE.CylinderGeometry(0.5, 0.5, 1, 10)));
      this.parent.add(boxBatch('farm-silo-roofs', siloRoofs, 1, new THREE.ConeGeometry(0.5, 1, 10)));
    }
    if (barns.length && barnModel) {
      const mesh = new THREE.InstancedMesh(barnModel.geometry, barnModel.material.clone(), barns.length);
      mesh.name = 'farm-barns';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      transform.rotation.set(0, 0, 0);
      transform.scale.setScalar(BARN_SCALE * CELL_SIZE);
      barns.forEach((barn, i) => {
        transform.position.set(barn.x * CELL_SIZE, barn.y * CELL_SIZE, barn.z * CELL_SIZE);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
      });
      mesh.computeBoundingSphere();
      this.barnMesh = mesh;
      this.parent.add(mesh);
    }
    this.rebuildAnimalMeshes();
    if (typeof window === 'undefined') return;
    if (barns.length && !this.requestedBarns.has(barnKind)) {
      this.requestedBarns.add(barnKind);
      void loadBarn(barnKind).then(model => {
        if (!model) return;
        this.barns.set(barnKind, model);
        // Draw the farms again, with the model in place of the stand-in sheds.
        this.key = '';
        if (this.built) this.rebuild(...this.built);
        this.onModelReady?.();
      });
    }
    for (const kind of new Set<AnimalModelKind>([...this.animals().map(animal => animal.model), ...(this.dogs.size ? DOG_BREEDS : [])])) {
      if (this.requestedModels.has(kind)) continue;
      this.requestedModels.add(kind);
      void loadAnimalModel(kind).then(model => {
        if (!model) return;
        this.grazingModels.set(kind, model);
        if (!this.countOf(kind)) return;
        this.rebuildAnimalMeshes();
        this.onModelReady?.();
      });
    }
  }

  private countOf(kind: AnimalModelKind): number {
    return kind === 'retriever' || kind === 'guardian' ? [...this.dogs.values()].filter(dog => dog.breed === kind).length
      : this.animals().filter(animal => animal.model === kind).length;
  }

  private animals(): Animal[] {
    return [...this.animalGroups.values()].flatMap(group => group.animals);
  }

  private rebuildAnimalMeshes(): void {
    const old = this.animalMesh;
    const opacity = old ? (old.material as THREE.Material).opacity : 1;
    if (old) {
      old.removeFromParent();
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
      old.dispose();
      this.animalMesh = undefined;
    }
    for (const batch of this.grazingMeshes.values()) batch.dispose();
    this.grazingMeshes.clear();

    const animals = this.animals();
    for (const [kind, model] of this.grazingModels) {
      const count = this.countOf(kind);
      if (!count) continue;
      const batch = new GrazingAnimals(kind, model, count, opacity);
      this.grazingMeshes.set(kind, batch);
      this.parent.add(batch.mesh);
    }
    const boxes = animals.filter(animal => !this.grazingModels.has(animal.model)).flatMap(animal => animal.parts);
    if (boxes.length) {
      this.animalMesh = boxBatch('farm-animals', boxes, opacity);
      this.animalMesh.frustumCulled = false;
      this.parent.add(this.animalMesh);
    }
    this.drawAnimals();
  }
}

export function isFarmModel(name: string): boolean {
  return names.includes(name);
}
