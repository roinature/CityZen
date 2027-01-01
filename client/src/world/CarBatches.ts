import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { detailFor, ViewScale, type DetailLevel } from './DetailLevels.js';
import { simplifySolid } from './SimpleMesh.js';

/** Generous reach of any ambient vehicle from its middle, lorry and contact shadow included. */
const CAR_RADIUS = 0.7 * CELL_SIZE;
const FIRST_CAPACITY = 8;
/** Length of an ordinary car, for judging how large it looks. */
const CAR_LENGTH = 0.34 * CELL_SIZE;
/** Finest detail kept at levels 1 and 2, in the models' own units: a car is about 0.52 long. */
const CAR_STEPS = [0.0175, 0.037];

/** One part of a model, drawn once for every car that shares it. */
interface Batch {
  mesh: THREE.InstancedMesh;
  /** Whether the material was made for this batch, rather than shared with the models. */
  ownsMaterial: boolean;
  used: number;
  changed: boolean;
}

interface CarPart {
  object: THREE.Mesh;
  batch: Batch;
  /** This car's paint, where the model's parts are otherwise the same. */
  paint: THREE.Color | null;
}

interface CarEntry {
  level: DetailLevel;
  /** By level, once the car has been drawn at it. */
  parts: CarPart[][];
  /** The pose the parts' matrices were last worked out for. */
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  steer: number;
  poseVersion: number;
}

/**
 * Draws ambient cars together: one draw call for each part of each model, in
 * place of one for each part of each car.
 *
 * A car's own group stays the truth about where it is, how its wheels are
 * turned and what it looks like. While its car is batched the group is only
 * taken out of the scene, so anything that needs the car itself (driving it
 * away, denting it) uses the group as usual and adds it back.
 */
export class CarBatches {
  /** By geometry, which all cars of a model drawn at one level share; contact shadows all share one. */
  private batches = new Map<THREE.BufferGeometry | 'contact-shadow', Batch>();
  private entries = new WeakMap<THREE.Object3D, CarEntry>();
  private view = new ViewScale();
  private frustum = new THREE.Frustum();
  private projection = new THREE.Matrix4();
  private sphere = new THREE.Sphere(new THREE.Vector3(), CAR_RADIUS);

  constructor(private scene: THREE.Object3D) {}

  /** Start a frame, as seen by `camera`. Then add() each car and end(). */
  begin(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.scene.updateWorldMatrix(true, false);
    // Cars are placed in the scene's own space, which for a neighbouring town is its tile's.
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.scene.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.projection);
    this.view.set(camera, this.scene);
    for (const batch of this.batches.values()) {
      batch.used = 0;
      batch.changed = false;
    }
  }

  /** Draw this car with the rest of its model, for this frame. */
  add(car: THREE.Group): void {
    if (car.parent === this.scene) this.scene.remove(car);
    if (!car.visible) return;
    this.sphere.center.copy(car.position);
    if (!this.frustum.intersectsSphere(this.sphere)) return;

    let entry = this.entries.get(car);
    if (!entry) {
      // NaN matches no pose, so the matrices are worked out below.
      entry = { level: 0, parts: [], position: new THREE.Vector3(NaN), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3(), steer: 0, poseVersion: -1 };
      this.entries.set(car, entry);
    }
    entry.level = detailFor(this.view.span(CAR_LENGTH, car.position.x, car.position.y, car.position.z), entry.level);
    const steer = steerOf(car);
    const poseVersion = car.userData.vehiclePoseVersion ?? 0;
    if (poseVersion !== entry.poseVersion || steer !== entry.steer || !car.position.equals(entry.position)
      || !car.quaternion.equals(entry.quaternion) || !car.scale.equals(entry.scale)) {
      entry.position.copy(car.position);
      entry.quaternion.copy(car.quaternion);
      entry.scale.copy(car.scale);
      entry.steer = steer;
      entry.poseVersion = poseVersion;
      // Out of the scene, a part's world matrix is its place in the scene's own space.
      car.updateMatrixWorld(true);
    }
    for (const { object, batch, paint } of entry.parts[entry.level] ??= this.partsOf(car, entry.level)) {
      const index = batch.used++;
      if (index >= batch.mesh.instanceMatrix.count) this.grow(batch);
      const { instanceMatrix, instanceColor } = batch.mesh;
      if (write(instanceMatrix.array, index * 16, object.matrixWorld.elements)) batch.changed = true;
      if (paint && write(instanceColor!.array, index * 3, [paint.r, paint.g, paint.b])) batch.changed = true;
    }
  }

  /** Draw this car on its own, as it is being driven, damaged or otherwise unlike the rest. */
  release(car: THREE.Group): void {
    this.entries.delete(car);
  }

  end(): void {
    for (const { mesh, used, changed } of this.batches.values()) {
      mesh.count = used;
      mesh.visible = used > 0;
      if (!changed) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  clear(): void {
    for (const { mesh, ownsMaterial } of this.batches.values()) {
      this.scene.remove(mesh);
      mesh.dispose();
      if (mesh.name === 'contact-shadow') mesh.geometry.dispose();
      if (ownsMaterial) (mesh.material as THREE.Material).dispose();
    }
    this.batches.clear();
    this.entries = new WeakMap();
  }

  private partsOf(car: THREE.Group, level: DetailLevel): CarPart[] {
    const parts: CarPart[] = [];
    car.traverse(object => {
      if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
      const material = object.material as THREE.MeshStandardMaterial;
      const painted = material.userData.paint === true;
      const geometry = carGeometry(object.geometry, level);
      if (geometry) parts.push({ object, batch: this.batchFor(object, geometry, material, painted), paint: painted ? material.color : null });
    });
    return parts;
  }

  private batchFor(part: THREE.Mesh, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, painted: boolean): Batch {
    const shadow = part.name === 'contact-shadow';
    const key = shadow ? 'contact-shadow' : geometry;
    let batch = this.batches.get(key);
    if (batch) return batch;
    // Each car disposes of its own shadow and paint, so a batch takes copies of those.
    const ownsMaterial = shadow || painted;
    const shared = ownsMaterial ? material.clone() : material;
    if (painted) shared.color.set(0xffffff);
    const mesh = this.createMesh(shadow ? geometry.clone() : geometry, shared, FIRST_CAPACITY, painted);
    mesh.name = part.name || 'car-batch';
    mesh.receiveShadow = part.receiveShadow;
    mesh.renderOrder = part.renderOrder;
    batch = { mesh, ownsMaterial, used: 0, changed: false };
    this.batches.set(key, batch);
    return batch;
  }

  private createMesh(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, painted: boolean): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (painted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    // Cars out of view are left out one by one, in add().
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private grow(batch: Batch): void {
    const old = batch.mesh;
    const mesh = this.createMesh(old.geometry, old.material as THREE.Material, old.instanceMatrix.count * 2, !!old.instanceColor);
    mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    if (old.instanceColor) mesh.instanceColor!.array.set(old.instanceColor.array);
    mesh.name = old.name;
    mesh.receiveShadow = old.receiveShadow;
    mesh.renderOrder = old.renderOrder;
    this.scene.remove(old);
    old.dispose();
    batch.mesh = mesh;
    batch.changed = true;
  }
}

const carCopies = new WeakMap<THREE.BufferGeometry, Array<THREE.BufferGeometry | null>>();

/** A car part as drawn at a level, shared like the part itself; null where nothing of it would show. */
function carGeometry(source: THREE.BufferGeometry, level: DetailLevel): THREE.BufferGeometry | null {
  if (level === 0) return source;
  let copies = carCopies.get(source);
  if (!copies) carCopies.set(source, copies = []);
  if (copies[level] === undefined) copies[level] = simplifySolid(source, CAR_STEPS[level - 1]);
  return copies[level];
}

/** Angle of the front wheels, which can straighten up while the car stands still. */
function steerOf(car: THREE.Object3D): number {
  const wheels = car.userData.vehicleWheels as Array<{ steering: THREE.Object3D; front: boolean }> | undefined;
  return wheels?.find(wheel => wheel.front)?.steering.rotation.y ?? 0;
}

/** Copy numbers into a buffer; true if that changed it. Most cars are parked, so most do not. */
function write(to: THREE.TypedArray, offset: number, from: ArrayLike<number>): boolean {
  let changed = false;
  for (let i = 0; i < from.length; i++) {
    const value = Math.fround(from[i]);
    if (to[offset + i] === value) continue;
    to[offset + i] = value;
    changed = true;
  }
  return changed;
}
