import * as THREE from 'three';
import { DEFAULT_GRID_SIZE, CELL_SIZE, type HeightField } from '@cityzen/shared';

const IDLE_OPACITY = 0.06;
const EDIT_OPACITY = 0.24;
/** Just above the ground, to avoid z-fighting. */
const LIFT = 0.01;

export type GridOverlay = THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;

/**
 * Cell lines over the plot, one segment per cell edge so they can lie on
 * raised ground (see drapeGridOverlay).
 */
export function createGridOverlay(scene: THREE.Scene): GridOverlay {
  const cells = DEFAULT_GRID_SIZE;
  // Lines along x and along z, at every cell boundary, split at each corner.
  const segmentCount = 2 * (cells + 1) * cells;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segmentCount * 2 * 3), 3));
  const material = new THREE.LineBasicMaterial({
    color: 0xe3ebd4,
    opacity: IDLE_OPACITY,
    transparent: true,
    depthWrite: false,
  });
  const grid = new THREE.LineSegments(geometry, material);
  grid.name = 'grid-overlay';
  drapeGridOverlay(grid);
  scene.add(grid);
  return grid;
}

/** Lay the cell lines on a town's ground; flat without a field. */
export function drapeGridOverlay(grid: GridOverlay, field?: HeightField): void {
  const cells = DEFAULT_GRID_SIZE;
  const position = grid.geometry.attributes.position as THREE.BufferAttribute;
  const y = (x: number, z: number) => (field ? field.heightAt(x, z) : 0) + LIFT;
  let i = 0;
  const segment = (x0: number, z0: number, x1: number, z1: number) => {
    position.setXYZ(i++, x0, y(x0, z0), z0);
    position.setXYZ(i++, x1, y(x1, z1), z1);
  };
  for (let line = 0; line <= cells; line++) {
    const c = line * CELL_SIZE;
    for (let step = 0; step < cells; step++) {
      const a = step * CELL_SIZE;
      const b = a + CELL_SIZE;
      segment(a, c, b, c);
      segment(c, a, c, b);
    }
  }
  position.needsUpdate = true;
  grid.geometry.computeBoundingSphere();
}

export function setGridEditing(grid: GridOverlay, editing: boolean): void {
  grid.material.opacity = editing ? EDIT_OPACITY : IDLE_OPACITY;
}
