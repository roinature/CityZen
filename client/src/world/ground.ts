import { getEffectiveSize, type BuildingType, type HeightField, type RoadOrientation } from '@cityzen/shared';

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

/** The y a building of this type and footprint would stand at, with its north-west cell at (x, z). */
export function groundPad(type: BuildingType, orientation: RoadOrientation | undefined, x: number, z: number): number {
  if (!current) return 0;
  const { w, d } = getEffectiveSize(type, orientation);
  return current.padY({ x, z, w, d });
}

/** Ground y at a point. */
export function groundAt(x: number, z: number): number {
  return current ? current.heightAt(x, z) : 0;
}
