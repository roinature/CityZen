import * as THREE from 'three';
import { simplifySolid, thinLeaves } from './SimpleMesh.js';

/**
 * How detailed a copy of a model to draw: 0 is the model itself, then one for
 * the middle distance and one for far off, where it covers a few pixels.
 */
export type DetailLevel = 0 | 1 | 2;

/** Share of the view's height a model spans when it changes to level 1, and to level 2. */
const CHANGE_AT = [0.05, 0.02];
/** How much larger it must get to change back, so it never flickers between two. */
const SLACK = 1.15;

/**
 * As CHANGE_AT, with a level 3 for things a few pixels across, as small
 * building parts are in an overview of the town.
 */
export const FAR_CHANGE_AT: readonly number[] = [...CHANGE_AT, 0.006];

/** The level for something spanning this share of the view's height, drawn at `now` until then. */
export function detailFor(span: number, now: DetailLevel): DetailLevel {
  return levelFor(span, now, CHANGE_AT) as DetailLevel;
}

/** The same for models with a level more than there are places in `changeAt`. */
function levelFor(span: number, now: number, changeAt: readonly number[]): number {
  let level = 0;
  while (level < changeAt.length && span < changeAt[level] * (now > level ? SLACK : 1)) level++;
  return level;
}

/** Works out how large things look to a camera. */
export class ViewScale {
  private eye = new THREE.Vector3();
  private inverse = new THREE.Matrix4();
  private scale = 1;
  private perspective = true;

  /** Look from `camera` at things placed in the space of `space`. */
  set(camera: THREE.Camera, space: THREE.Object3D): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse.copy(space.matrixWorld).invert());
    this.scale = camera.projectionMatrix.elements[5] / 2;
    this.perspective = !(camera as THREE.OrthographicCamera).isOrthographicCamera;
  }

  /** Share of the view's height that something of this size spans at the point of `box` nearest the camera. */
  spanNear(size: number, box: THREE.Box3): number {
    const near = box.clampPoint(this.eye, new THREE.Vector3());
    return this.span(size, near.x, near.y, near.z);
  }

  /** Share of the view's height that something of this size spans at a point. */
  span(size: number, x: number, y: number, z: number): number {
    if (!this.perspective) return size * this.scale;
    return size * this.scale / Math.max(1e-3, Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z));
  }
}

/** As CHANGE_AT, with one more for plants: at level 3 they are a few pixels tall, as flower beds are in most views. */
const PLANT_CHANGE_AT = [0.08, CHANGE_AT[1], 0.008];
/** Grid steps across a plant's wood or solid foliage, for levels 1 to 3. */
const PLANT_STEPS = [24, 10, 5];
/** Most triangles a plant's leaves take, for levels 1 to 3. However many it has, they cover the same few pixels. */
const LEAF_TRIANGLES = [1200, 300, 60];
const plantCopies = new WeakMap<THREE.BufferGeometry, Array<THREE.BufferGeometry | null>>();

/** A plant part as drawn at a level; null where nothing of it would show. `leaves` is the triangles of all the plant's foliage. */
export function plantGeometry(source: THREE.BufferGeometry, foliage: boolean, leaves: number, size: number, level: number): THREE.BufferGeometry | null {
  if (level === 0) return source;
  let copies = plantCopies.get(source);
  if (!copies) plantCopies.set(source, copies = []);
  if (copies[level] === undefined) {
    const every = leaves / LEAF_TRIANGLES[level - 1];
    copies[level] = foliage && every <= 1 ? source
      : (foliage ? thinLeaves(source, every) : null) ?? simplifySolid(source, size / PLANT_STEPS[level - 1]);
  }
  return copies[level];
}

const triangleCount = (geometry: THREE.BufferGeometry) => (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;

/** One part of a species: its plants' places and colours, and a mesh for each different copy of it. */
interface PlantPart {
  matrices: Float32Array;
  colors: Float32Array | null;
  /** By level; levels that look the same share one, and null draws nothing. */
  meshes: Array<THREE.InstancedMesh | null>;
}

interface Species {
  parts: PlantPart[];
  /** Height or width of each plant, whichever is more. */
  sizes: Float32Array;
  levels: Uint8Array;
}

/** Seconds between changes of level while the camera moves: each one redraws the shadows. */
const CHANGE_SECONDS = 0.2;

/** Plants of many species, each drawn only as detailed as it looks from the camera. */
export class PlantDetail {
  readonly group = new THREE.Group();
  private species: Species[] = [];
  private view = new ViewScale();
  private seen = new THREE.Matrix4();
  private changedAt = -Infinity;
  private added = false;

  constructor(name: string) { this.group.name = name; }

  /**
   * Draw the plants of one species. `meshes` are its parts as they look close
   * up, each with the same plants in the same order.
   */
  add(meshes: ReadonlyArray<{ mesh: THREE.InstancedMesh; foliage: boolean }>): void {
    if (!meshes.length) return;
    const box = new THREE.Box3();
    for (const { mesh } of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!);
    }
    const extent = box.getSize(new THREE.Vector3());
    const size = Math.max(extent.x, extent.y, extent.z);
    const count = meshes[0].mesh.count;
    const sizes = new Float32Array(count);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      meshes[0].mesh.getMatrixAt(i, matrix);
      sizes[i] = size * matrix.getMaxScaleOnAxis();
    }
    const leaves = meshes.reduce((sum, { mesh, foliage }) => sum + (foliage ? triangleCount(mesh.geometry) : 0), 0);
    const parts = meshes.map(({ mesh, foliage }): PlantPart => {
      // Worked out over every plant, and kept while some are drawn by another mesh.
      mesh.computeBoundingSphere();
      mesh.userData.lodStableShadow = true;
      const byGeometry = new Map<THREE.BufferGeometry, THREE.InstancedMesh>([[mesh.geometry, mesh]]);
      const byLevel = [0, 1, 2, 3].map(level => {
        const geometry = plantGeometry(mesh.geometry, foliage, leaves, size, level);
        if (!geometry) return null;
        let copy = byGeometry.get(geometry);
        if (!copy) byGeometry.set(geometry, copy = like(mesh, geometry));
        return copy;
      });
      this.group.add(...byGeometry.values());
      return {
        matrices: (mesh.instanceMatrix.array as Float32Array).slice(),
        colors: mesh.instanceColor ? (mesh.instanceColor.array as Float32Array).slice() : null,
        meshes: byLevel,
      };
    });
    this.species.push({ parts, sizes, levels: new Uint8Array(count) });
    this.added = true;
  }

  /** Call before drawing each frame. `now` is in seconds. */
  update(camera: THREE.Camera, now = performance.now() / 1000): void {
    if (!this.species.length) return;
    if (!this.added && now - this.changedAt < CHANGE_SECONDS) return;
    camera.updateMatrixWorld();
    this.group.updateWorldMatrix(true, false);
    const seen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.group.matrixWorld);
    if (!this.added && seen.equals(this.seen)) return;
    this.seen.copy(seen);
    this.view.set(camera, this.group);
    for (const species of this.species) {
      const { matrices } = species.parts[0];
      let changed = false;
      for (let i = 0; i < species.levels.length; i++) {
        const at = i * 16 + 12;
        const span = this.view.span(species.sizes[i], matrices[at], matrices[at + 1], matrices[at + 2]);
        const level = levelFor(span, species.levels[i], PLANT_CHANGE_AT);
        if (level === species.levels[i]) continue;
        species.levels[i] = level;
        changed = true;
      }
      if (!changed) continue;
      for (const { matrices, colors, meshes } of species.parts) shareOut(matrices, colors, species.levels, meshes);
    }
    this.added = false;
    this.changedAt = now;
  }

  /** Take every plant out. The caller disposes of geometry and materials it owns. */
  clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      (child as THREE.InstancedMesh).dispose();
    }
    this.species = [];
  }
}

interface Instances {
  /** Holds every instance where its owner put it, and is not drawn itself. */
  source: THREE.InstancedMesh;
  /** By level; levels that look the same share one, and null draws nothing. */
  meshes: Array<THREE.InstancedMesh | null>;
  levels: Uint8Array;
  /** The source's matrices when last shared out. */
  version: number;
  /** How large each instance counts as, in world units, when choosing its level. */
  size: number;
  /** Share of the view's height an instance spans when it changes to each level after 0. */
  changeAt: readonly number[];
}

/**
 * Draws instanced meshes at the level each instance's distance calls for,
 * from models made for each level. The owner goes on moving the instances of
 * its own mesh, which is only hidden; until the first update it shows as usual.
 */
export class InstanceDetail {
  private entries: Instances[] = [];
  private view = new ViewScale();
  private seen = new THREE.Matrix4();
  private changedAt = -Infinity;

  /** `size`: how large an instance counts as, in world units, when choosing its level, unless `add` says otherwise. */
  constructor(private size: number) {}

  /**
   * `simpler` is the model at levels 1, 2 and on, one for each place in
   * `changeAt` (CHANGE_AT: levels 1 and 2): null draws nothing there, and the
   * same geometry as a nearer level is drawn by that level's mesh. The new meshes
   * join the source's parent, for it to dispose of.
   */
  add(
    source: THREE.InstancedMesh, simpler: ReadonlyArray<THREE.BufferGeometry | null>,
    size = this.size, changeAt: readonly number[] = CHANGE_AT,
  ): void {
    if (!source.boundingSphere) source.computeBoundingSphere();
    const byGeometry = new Map<THREE.BufferGeometry, THREE.InstancedMesh>();
    const meshes = [source.geometry, ...simpler].map(geometry => {
      if (!geometry) return null;
      let mesh = byGeometry.get(geometry);
      if (!mesh) byGeometry.set(geometry, mesh = like(source, geometry));
      return mesh;
    });
    source.parent!.add(...byGeometry.values());
    this.entries.push({ source, meshes, levels: new Uint8Array(source.count), version: -1, size, changeAt });
  }

  /** Draw `by` instead of `source`, at the same levels. It must share the source's geometry. */
  replace(source: THREE.InstancedMesh, by: THREE.InstancedMesh): void {
    const entry = this.take(source);
    if (entry) this.add(by, entry.meshes.slice(1).map(mesh => mesh?.geometry ?? null), entry.size, entry.changeAt);
  }

  /** Stop drawing `source`, keeping its simpler models for whoever made them. */
  forget(source: THREE.InstancedMesh): void {
    this.take(source);
  }

  /** Stop drawing `source`, and dispose of its simpler models. */
  remove(source: THREE.InstancedMesh): void {
    for (const mesh of new Set(this.take(source)?.meshes.slice(1))) {
      if (mesh && mesh.geometry !== source.geometry) mesh.geometry.dispose();
    }
  }

  private take(source: THREE.InstancedMesh): Instances | undefined {
    const at = this.entries.findIndex(entry => entry.source === source);
    if (at < 0) return undefined;
    const [entry] = this.entries.splice(at, 1);
    for (const mesh of new Set(entry.meshes)) {
      mesh?.removeFromParent();
      mesh?.dispose();
    }
    return entry;
  }

  /** Call before drawing each frame. `now` is in seconds. */
  update(camera: THREE.Camera, now = performance.now() / 1000): void {
    const space = this.entries[0]?.source.parent;
    if (!space) return;
    let moved = false;
    if (now - this.changedAt >= CHANGE_SECONDS) {
      camera.updateMatrixWorld();
      space.updateWorldMatrix(true, false);
      const seen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(space.matrixWorld);
      moved = !seen.equals(this.seen);
      if (moved) {
        this.seen.copy(seen);
        this.view.set(camera, space);
        this.changedAt = now;
      }
    }
    for (const entry of this.entries) {
      const { source, levels, size, changeAt } = entry;
      const placed = source.instanceMatrix.version !== entry.version;
      if (!moved && !placed) continue;
      const matrices = source.instanceMatrix.array;
      let changed = placed;
      for (let i = 0; i < levels.length; i++) {
        const at = i * 16 + 12;
        const level = levelFor(this.view.span(size, matrices[at], matrices[at + 1], matrices[at + 2]), levels[i], changeAt);
        if (level === levels[i]) continue;
        levels[i] = level;
        changed = true;
      }
      if (!changed) continue;
      entry.version = source.instanceMatrix.version;
      source.visible = false;
      shareOut(source.instanceMatrix.array as Float32Array, source.instanceColor?.array as Float32Array ?? null, levels, entry.meshes);
    }
  }
}

/** Hand each instance to the mesh of its level; a null mesh draws nothing, and levels may share one. */
function shareOut(
  matrices: Float32Array, colors: Float32Array | null, levels: Uint8Array, meshes: ReadonlyArray<THREE.InstancedMesh | null>,
): void {
  for (const mesh of meshes) if (mesh) mesh.count = 0;
  for (let i = 0; i < levels.length; i++) {
    const mesh = meshes[levels[i]];
    if (!mesh) continue;
    const to = mesh.count++;
    (mesh.instanceMatrix.array as Float32Array).set(matrices.subarray(i * 16, i * 16 + 16), to * 16);
    if (colors) (mesh.instanceColor!.array as Float32Array).set(colors.subarray(i * 3, i * 3 + 3), to * 3);
  }
  for (const mesh of new Set(meshes)) {
    if (!mesh) continue;
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

/** An empty mesh for the same instances with other geometry. */
function like(mesh: THREE.InstancedMesh, geometry: THREE.BufferGeometry): THREE.InstancedMesh {
  const copy = new THREE.InstancedMesh(geometry, mesh.material, mesh.count);
  if (mesh.instanceColor) copy.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count * 3), 3);
  copy.name = mesh.name;
  copy.castShadow = mesh.castShadow;
  copy.receiveShadow = mesh.receiveShadow;
  copy.frustumCulled = mesh.frustumCulled;
  copy.userData.lodStableShadow = true;
  copy.boundingSphere = mesh.boundingSphere!.clone();
  copy.count = 0;
  copy.visible = false;
  return copy;
}
