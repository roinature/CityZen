import * as THREE from 'three';
import { CELL_SIZE } from '@cityzen/shared';
import { CAR_SCALE } from './CarScale.js';

/** Body half extents assumed until a model is measured: a passenger car. */
export const BODY_HALF_LEN = 0.26 * CAR_SCALE;
export const BODY_HALF_WIDTH = 0.1 * CAR_SCALE;

export interface Extents {
  halfLength: number;
  halfWidth: number;
  /** Weight for its size, a car's being 1; from the model's `userData.density`. */
  density?: number;
}
const extentsCache = new WeakMap<THREE.Object3D, Extents>();
const heightCache = new WeakMap<THREE.Object3D, number>();
const walkingBoundsCache = new WeakMap<THREE.Object3D, THREE.Box3>();
/** Roof height assumed until a model is measured, in world units (approx. a passenger car). */
export const BODY_HEIGHT = 0.16;

/** Measures a vehicle again after its body was swapped for another. */
export function forgetExtents(mesh: THREE.Object3D): void {
  extentsCache.delete(mesh);
  heightCache.delete(mesh);
  walkingBoundsCache.delete(mesh);
}

/** Half length and width of a vehicle's body in cells, ignoring its contact shadow. */
export function bodyExtents(mesh: THREE.Object3D): Extents {
  const cached = extentsCache.get(mesh);
  if (cached) return cached;
  const rig = mesh.userData.articulated as { tractorExtents: Extents; trailerExtents: Extents } | undefined;
  if (rig) {
    // Overall combination half-length for traffic spacing (tractor + semi-trailer),
    // independent of tractor-centred local origin or current articulation bend.
    const extents: Extents = {
      halfLength: rig.tractorExtents.halfLength + rig.trailerExtents.halfLength * 0.8,
      halfWidth: Math.max(rig.tractorExtents.halfWidth, rig.trailerExtents.halfWidth),
    };
    extentsCache.set(mesh, extents);
    return extents;
  }
  mesh.updateMatrixWorld(true);
  const inverse = mesh.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const relative = new THREE.Matrix4();
  mesh.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow') return;
    // A rider walking away must not enlarge the motorcycle's collision body.
    for (let parent = o.parent; parent && parent !== mesh; parent = parent.parent) {
      if (parent.name === 'player-figure') return;
    }
    o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
    box.union(part.copy(o.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, o.matrixWorld)));
  });
  const extents: Extents = box.isEmpty()
    ? { halfLength: BODY_HALF_LEN, halfWidth: BODY_HALF_WIDTH }
    : {
      halfLength: Math.max(-box.min.x, box.max.x) * mesh.scale.x / CELL_SIZE,
      halfWidth: Math.max(-box.min.z, box.max.z) * mesh.scale.z / CELL_SIZE,
    };
  if (mesh.userData.density) extents.density = mesh.userData.density;
  extentsCache.set(mesh, extents);
  return extents;
}

/** Roof height of a vehicle's body above its local origin, in world units. */
export function bodyHeight(mesh: THREE.Object3D): number {
  const cached = heightCache.get(mesh);
  if (cached !== undefined) return cached;
  mesh.updateMatrixWorld(true);
  const inverse = mesh.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const part = new THREE.Box3();
  const relative = new THREE.Matrix4();
  mesh.traverse(o => {
    if (!(o instanceof THREE.Mesh) || o.name === 'contact-shadow') return;
    for (let parent = o.parent; parent && parent !== mesh; parent = parent.parent) {
      if (parent.name === 'player-figure') return;
    }
    o.geometry.boundingBox ?? o.geometry.computeBoundingBox();
    box.union(part.copy(o.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, o.matrixWorld)));
  });
  const h = box.isEmpty() ? BODY_HEIGHT : Math.max(0.10, box.max.y * mesh.scale.y);
  heightCache.set(mesh, h);
  return h;
}


/** Ground-level tank body for pedestrians. Turrets and barrels must not turn into solid yard-wide boxes. */
export function walkingTankBody(mesh: THREE.Object3D): Extents & { offsetX: number; offsetZ: number } {
  let bounds = walkingBoundsCache.get(mesh);
  if (!bounds) {
    mesh.updateWorldMatrix(true, true);
    const inverse = mesh.matrixWorld.clone().invert(), relative = new THREE.Matrix4(), part = new THREE.Box3();
    bounds = new THREE.Box3();
    mesh.traverse(node => {
      if (!(node instanceof THREE.Mesh) || node.name === 'contact-shadow' || node.userData.occupant || node.userData.damageSmoke) return;
      for (let parent: THREE.Object3D | null = node; parent && parent !== mesh; parent = parent.parent) {
        if (parent.name === 'weapon-turret' || parent.name === 'weapon-barrel' || parent.name === 'vehicle-mounted-gun'
          || parent.name === 'player-figure' || parent.userData.occupant || parent.userData.damageSmoke) return;
      }
      node.geometry.boundingBox ?? node.geometry.computeBoundingBox();
      if (node.geometry.boundingBox) bounds!.union(part.copy(node.geometry.boundingBox).applyMatrix4(relative.multiplyMatrices(inverse, node.matrixWorld)));
    });
    walkingBoundsCache.set(mesh, bounds);
  }
  if (bounds.isEmpty()) return { ...bodyExtents(mesh), offsetX: 0, offsetZ: 0 };
  const sx = Math.abs(mesh.scale.x) / CELL_SIZE, sz = Math.abs(mesh.scale.z) / CELL_SIZE;
  return { halfLength: (bounds.max.x - bounds.min.x) * sx / 2, halfWidth: (bounds.max.z - bounds.min.z) * sz / 2,
    offsetX: (bounds.min.x + bounds.max.x) * mesh.scale.x / CELL_SIZE / 2,
    offsetZ: (bounds.min.z + bounds.max.z) * mesh.scale.z / CELL_SIZE / 2 };
}
