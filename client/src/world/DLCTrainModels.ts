import * as THREE from 'three';
import { CELL_SIZE, normalizeCultureId, type CultureTrainCar } from '@cityzen/shared';
import { simplifyGlass } from './Glass.js';

export type DLCTrainKind = 'commuter' | 'express' | 'freight';

export interface DLCTrainSpec {
  id: string;
  /** The culture whose towns run this train. */
  cultureId: string;
  /** Services it runs, in place of the built-in trains. */
  kinds: readonly DLCTrainKind[];
  /** How many cars at the front are the engine; at a terminus they run round to the other end. */
  engineCars: number;
  /** From the engine back, with the URL of each model as its file. */
  cars: readonly CultureTrainCar[];
}

interface Part { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial }

/** The top of the rail (RAIL_Y in RailSurface). */
const RAIL_TOP = 0.045;
const NIGHT_WINDOWS = 0.9;

const specs = new Map<string, DLCTrainSpec>();
const loaded = new Map<string, Part[]>();
const pending = new Map<string, Promise<void>>();

export function registerDLCTrain(spec: DLCTrainSpec): void {
  specs.set(spec.id, spec);
}

export function unregisterDLCTrain(id: string): void {
  specs.delete(id);
}

export function getDLCTrain(id: string): DLCTrainSpec | undefined {
  return specs.get(id);
}

export function getDLCTrains(cultureId: string | undefined): DLCTrainSpec[] {
  const id = cultureId && normalizeCultureId(cultureId);
  return id ? [...specs.values()].filter(spec => spec.cultureId === id) : [];
}

/** The pack train that runs a service in a culture's towns, if it has any; `turn` takes them in turn. */
export function dlcTrainFor(cultureId: string | undefined, kind: DLCTrainKind, turn = 0): DLCTrainSpec | undefined {
  const pool = getDLCTrains(cultureId).filter(spec => spec.kinds.includes(kind));
  return pool[turn % pool.length];
}

/** How far each car's middle is behind the first one's, with the cars coupled end to end. */
export function coupledOffsets(lengths: readonly number[]): number[] {
  let at = 0;
  return lengths.map((length, i) => i ? at += (lengths[i - 1] + length) / 2 : 0);
}

async function loadCar({ file, length }: CultureTrainCar): Promise<void> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { scene } = await new GLTFLoader().loadAsync(file);
  scene.updateMatrixWorld(true);
  const parts: Part[] = [], bounds = new THREE.Box3();
  scene.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld) as THREE.BufferGeometry;
    child.geometry.dispose();
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
    const material = (Array.isArray(child.material) ? child.material[0] : child.material) as THREE.MeshStandardMaterial;
    simplifyGlass(material);
    parts.push({ geometry, material });
  });
  if (!parts.length) throw new Error(`${file} contains no geometry`);
  const scale = length / (bounds.max.x - bounds.min.x);
  for (const { geometry } of parts) geometry.scale(scale, scale, scale).translate(0, RAIL_TOP, 0);
  loaded.set(file, parts);
}

/** Loads the models of a train's cars, each once. */
export async function loadDLCTrain(spec: DLCTrainSpec): Promise<void> {
  await Promise.all(spec.cars.map(car => {
    if (loaded.has(car.file)) return undefined;
    let job = pending.get(car.file);
    if (!job) {
      job = loadCar(car).finally(() => pending.delete(car.file));
      pending.set(car.file, job);
    }
    return job;
  }));
}

/** Steam from an engine's stack: puffs that rise and are left behind as it runs. */
class Steam {
  private static readonly COUNT = 9;
  private static readonly LIFE = 1.8;
  private static geometry: THREE.BufferGeometry | undefined;
  private static material: THREE.Material | undefined;
  readonly mesh: THREE.InstancedMesh;
  private readonly puffs = Array.from({ length: Steam.COUNT }, (_, i) => ({ age: (i / Steam.COUNT) * Steam.LIFE, x: 0 }));
  private readonly matrix = new THREE.Matrix4();

  constructor(private readonly x: number, private readonly y: number) {
    Steam.geometry ??= new THREE.IcosahedronGeometry(1, 1);
    Steam.material ??= new THREE.MeshLambertMaterial({ color: 0xe9e6e0, transparent: true, opacity: 0.3, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(Steam.geometry, Steam.material, Steam.COUNT);
    this.mesh.name = 'dlc-train-steam';
    // The puffs leave the bounds worked out for the first frame.
    this.mesh.frustumCulled = false;
    this.step(0, 0);
  }

  step(dt: number, speed: number): void {
    this.puffs.forEach((puff, i) => {
      puff.age += dt;
      puff.x -= speed * dt * 0.75; // the wind of the train carries it along a little
      if (puff.age >= Steam.LIFE) { puff.age %= Steam.LIFE; puff.x = 0; }
      const t = puff.age / Steam.LIFE;
      const size = 0.085 * Math.sqrt(t) * Math.min(1, (1 - t) * 3) + 0.001;
      this.matrix.makeScale(size, size, size).setPosition(this.x + puff.x, this.y + t * 0.34, Math.sin(i * 2.4) * 0.03 * t);
      this.mesh.setMatrixAt(i, this.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void { this.mesh.dispose(); }
}

/** One car of a pack train, nose towards +X; null until its model has loaded. */
export function createDLCTrainCar(spec: DLCTrainSpec, index: number, night: boolean) {
  const car = spec.cars[index], parts = loaded.get(car.file);
  if (!parts) return null;
  const mesh = new THREE.Group(); mesh.name = `dlc-train-${spec.id}-${index}`;
  const body = new THREE.Group(); mesh.add(body);
  const owned: THREE.Material[] = [], windowMats: THREE.MeshStandardMaterial[] = [];
  let lampMat: THREE.MeshStandardMaterial | null = null;
  for (const part of parts) {
    let { material } = part;
    if (material.name === 'lit' || material.name === 'lamp') {
      material = material.clone(); owned.push(material);
      if (material.name === 'lamp') lampMat = material;
      else { material.emissiveIntensity = night ? NIGHT_WINDOWS : 0.05; windowMats.push(material); }
    }
    const partMesh = new THREE.Mesh(part.geometry, material);
    partMesh.name = material.name;
    // Moving vehicles avoid invalidating the city's static shadow maps every frame.
    partMesh.receiveShadow = true;
    body.add(partMesh);
  }
  const steam = car.stack && new Steam(car.stack[0], car.stack[1] + RAIL_TOP);
  if (steam) body.add(steam.mesh);
  mesh.scale.setScalar(CELL_SIZE);
  let ahead = true;
  return {
    mesh, windowMats, lampMat, nightWindowIntensity: NIGHT_WINDOWS,
    length: car.length, engine: index < spec.engineCars,
    /** Turns the car within its train, which now runs the other way. */
    reverse: () => { ahead = !ahead; body.rotation.y = ahead ? 0 : Math.PI; },
    animate: steam && ((dt: number, speed: number) => steam.step(dt, ahead ? speed : -speed)),
    dispose: () => { for (const material of owned) material.dispose(); steam?.dispose(); },
  };
}
