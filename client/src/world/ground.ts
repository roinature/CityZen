import type * as THREE from 'three';
import { CELL_SIZE, getEffectiveSize, type BuildingType, type HeightField, type RoadOrientation } from '@cityzen/shared';
import { isDeckGround } from './bridgeDeck.js';

/**
 * The ground of the town on screen, for code that places things on it outside
 * the main render pass (build previews, the raycaster). Null is flat ground.
 * Terrain.ts sets it through main.ts whenever the town changes.
 */
let current: HeightField | null = null;

export function setGround(field: HeightField | null): void {
  current = field && field.scale > 0 ? field : null;
}

export function getGround(): HeightField | null {
  return current;
}

/**
 * Run `fn` with another ground in place of the town on screen's, then put it
 * back: for drawing a different town, such as a neighbour in the region view.
 */
export function withGround<T>(field: HeightField | null, fn: () => T): T {
  const previous = current;
  setGround(field);
  try {
    return fn();
  } finally {
    current = previous;
  }
}

/** The y a building of this type and footprint would stand at, with its north-west cell at (x, z). */
export function groundPad(type: BuildingType, orientation: RoadOrientation | undefined, x: number, z: number): number {
  if (!current) return 0;
  const { w, d } = getEffectiveSize(type, orientation);
  return current.padY({ x, z, w, d });
}

/** How far bridge decks and their ramps raise a point above the ground (see bridgeDeck.ts). */
export function deckLiftAt(x: number, z: number): number {
  return isDeckGround(current) ? current.liftAt(x, z) : 0;
}

/** Ground y at a point. */
export function groundAt(x: number, z: number): number {
  return current ? current.heightAt(x, z) : 0;
}

/**
 * Tilt of the ground along a heading, in radians, nose up positive. `yaw`
 * follows the vehicle convention (0 faces +x, turning towards -z), and the
 * slope is measured `reach` cells ahead of and behind (x, z).
 */
export function groundPitch(x: number, z: number, yaw: number, reach: number): number {
  if (!current) return 0;
  const fx = Math.cos(yaw);
  const fz = -Math.sin(yaw);
  const ahead = current.heightAt(x + fx * reach, z + fz * reach);
  const behind = current.heightAt(x - fx * reach, z - fz * reach);
  return Math.atan2(ahead - behind, 2 * reach * CELL_SIZE);
}

/**
 * Stand a vehicle facing +x in its own frame on the ground at (x, z) cells:
 * `lift` above it, turned to `yaw` and tilted with the slope. Three's default
 * rotation order applies the tilt (about the vehicle's own z) before the turn.
 */
export function placeOnGround(object: THREE.Object3D, x: number, z: number, yaw: number, lift: number, reach: number): void {
  object.position.set(x * CELL_SIZE, groundAt(x, z) + lift, z * CELL_SIZE);
  object.rotation.set(0, yaw, groundPitch(x, z, yaw, reach));
}
