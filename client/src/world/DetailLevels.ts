import * as THREE from 'three';
import { simplifySolid, thinLeaves } from './SimpleMesh.js';

/**
 * How detailed a copy of a model to draw: 0 is the model itself, then one for
 * the middle distance and one for far off, where it covers a few pixels.
 */
export type DetailLevel = 0 | 1 | 2;
export const DETAIL_LEVELS: readonly DetailLevel[] = [0, 1, 2];

/** Share of the view's height a model spans when it changes to level 1, and to level 2. */
const CHANGE_AT = [0.05, 0.02];
/** How much larger it must get to change back, so it never flickers between two. */
const SLACK = 1.15;

/** The level for something spanning this share of the view's height, drawn at `now` until then. */
export function detailFor(span: number, now: DetailLevel): DetailLevel {
  let level = 0;
  while (level < CHANGE_AT.length && span < CHANGE_AT[level] * (now > level ? SLACK : 1)) level++;
  return level as DetailLevel;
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

  /** Share of the view's height that something of this size spans at a point. */
  span(size: number, x: number, y: number, z: number): number {
    if (!this.perspective) return size * this.scale;
    return size * this.scale / Math.max(1e-3, Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z));
  }
}

/** Grid steps across a plant's wood or solid foliage, for levels 1 and 2. */
const PLANT_STEPS = [24, 10];
/** One leaf in this many is kept, for levels 1 and 2. */
const LEAVES_KEPT = [3, 7];
const plantCopies = new WeakMap<THREE.BufferGeometry, Array<THREE.BufferGeometry | null>>();

/** A plant part as drawn at a level; null where nothing of it would show. */
function plantGeometry(source: THREE.BufferGeometry, foliage: boolean, size: number, level: DetailLevel): THREE.BufferGeometry | null {
  if (level === 0) return source;
  let copies = plantCopies.get(source);
  if (!copies) plantCopies.set(source, copies = []);
  if (copies[level] === undefined) {
    copies[level] = (foliage ? thinLeaves(source, LEAVES_KEPT[level - 1]) : null)
      ?? simplifySolid(source, size / PLANT_STEPS[level - 1]);
  }
  return copies[level];
}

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
    const parts = meshes.map(({ mesh, foliage }): PlantPart => {
      // Worked out over every plant, and kept while some are drawn by another mesh.
      mesh.computeBoundingSphere();
      const byGeometry = new Map<THREE.BufferGeometry, THREE.InstancedMesh>([[mesh.geometry, mesh]]);
      const byLevel = DETAIL_LEVELS.map(level => {
        const geometry = plantGeometry(mesh.geometry, foliage, size, level);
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
        const level = detailFor(span, species.levels[i] as DetailLevel);
        if (level === species.levels[i]) continue;
        species.levels[i] = level;
        changed = true;
      }
      if (changed) this.share(species);
    }
    this.added = false;
    this.changedAt = now;
  }

  /** Hand each plant to the mesh of its level. */
  private share({ parts, levels }: Species): void {
    for (const { matrices, colors, meshes } of parts) {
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

/** An empty mesh for the same plants with other geometry. */
function like(mesh: THREE.InstancedMesh, geometry: THREE.BufferGeometry): THREE.InstancedMesh {
  const copy = new THREE.InstancedMesh(geometry, mesh.material, mesh.count);
  if (mesh.instanceColor) copy.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.count * 3), 3);
  copy.name = mesh.name;
  copy.castShadow = mesh.castShadow;
  copy.receiveShadow = mesh.receiveShadow;
  copy.frustumCulled = mesh.frustumCulled;
  copy.boundingSphere = mesh.boundingSphere!.clone();
  copy.count = 0;
  copy.visible = false;
  return copy;
}
