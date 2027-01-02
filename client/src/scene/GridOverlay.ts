import * as THREE from 'three';
import { DEFAULT_GRID_SIZE, CELL_SIZE, type HeightField } from '@cityzen/shared';

const IDLE_OPACITY = 0.06;
const EDIT_OPACITY = 0.24;
/** Just above the ground, to avoid z-fighting. */
const LIFT = 0.01;

export type GridOverlay = THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;

function buildOverlayAttribute(cells: number): THREE.BufferAttribute {
  // Lines along x and along z, at every cell boundary, split at each corner.
  const segmentCount = 2 * (cells + 1) * cells;
  return new THREE.BufferAttribute(new Float32Array(segmentCount * 2 * 3), 3);
}

/**
 * Cell lines over the plot, one segment per cell edge so they can lie on
 * raised ground (see drapeGridOverlay).
 */
export function createGridOverlay(scene: THREE.Scene): GridOverlay {
  const cells = DEFAULT_GRID_SIZE;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', buildOverlayAttribute(cells));
  const material = new THREE.LineBasicMaterial({
    color: 0xe3ebd4,
    opacity: IDLE_OPACITY,
    transparent: true,
    depthWrite: false,
  });
  const grid = new THREE.LineSegments(geometry, material);
  grid.name = 'grid-overlay';
  grid.userData.gridSize = cells;
  drapeGridOverlay(grid);
  scene.add(grid);
  return grid;
}

/** Lay the cell lines on a town's ground; flat without a field. */
export function drapeGridOverlay(grid: GridOverlay, field?: HeightField, gridSizeOverride?: number): void {
  const cells = gridSizeOverride ?? field?.gridSize ?? (grid.userData.gridSize as number | undefined) ?? DEFAULT_GRID_SIZE;
  // For very large maps (>128), draw every 2nd line so the overlay stays crisp and fast.
  const stepCells = cells > 128 ? 2 : 1;
  const lines = Math.floor(cells / stepCells);
  const segCount = 2 * (lines + 1) * lines;
  let position = grid.geometry.attributes.position as THREE.BufferAttribute;
  if (position.count !== segCount * 2) {
    position = new THREE.BufferAttribute(new Float32Array(segCount * 2 * 3), 3);
    grid.geometry.setAttribute('position', position);
  }
  grid.userData.gridSize = cells;

  const y = (x: number, z: number) => (field ? field.heightAt(x, z) : 0) + LIFT;
  let i = 0;
  const segment = (x0: number, z0: number, x1: number, z1: number) => {
    position.setXYZ(i++, x0, y(x0, z0), z0);
    position.setXYZ(i++, x1, y(x1, z1), z1);
  };
  for (let l = 0; l <= lines; l++) {
    const c = l * stepCells * CELL_SIZE;
    for (let s = 0; s < lines; s++) {
      const a = s * stepCells * CELL_SIZE;
      const b = a + stepCells * CELL_SIZE;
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
