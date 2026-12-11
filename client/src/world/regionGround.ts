import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, type HeightField } from '@cityzen/shared';

const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;

/**
 * How far a neighbouring tile's ground sits from its field: just below the
 * town on screen, so the two never fight where they meet.
 */
export const REGION_GROUND_LIFT = -0.02;

/**
 * One raised tile of the ground on screen, `dx`/`dz` tiles from the town on
 * screen (0, 0), its surface `lift` above its field.
 */
export interface GroundTile {
  dx: number;
  dz: number;
  field: HeightField;
  lift: number;
}

/** Height of a tile's surface at a point on it, in its own coordinates. */
const surface = (tile: GroundTile, x: number, z: number) => tile.field.heightAt(x / CELL_SIZE, z / CELL_SIZE) + tile.lift;

/**
 * The four edges of a tile, each walked so that the wall below it faces away
 * from the tile: north east-wards, east south-wards, south west-wards, west north-wards.
 */
const SIDES = [
  { dx: 0, dz: -1, at: (t: number) => [t, 0] },
  { dx: 1, dz: 0, at: (t: number) => [SIZE, t] },
  { dx: 0, dz: 1, at: (t: number) => [SIZE - t, SIZE] },
  { dx: -1, dz: 0, at: (t: number) => [0, SIZE - t] },
] as const;

/** The lowest point of the raised ground, sampled at every cell corner. */
export function lowestPoint(tiles: readonly GroundTile[]): number {
  let lowest = Infinity;
  for (const tile of tiles) {
    for (let z = 0; z <= DEFAULT_GRID_SIZE; z++) {
      for (let x = 0; x <= DEFAULT_GRID_SIZE; x++) lowest = Math.min(lowest, surface(tile, x * CELL_SIZE, z * CELL_SIZE));
    }
  }
  return lowest;
}

/**
 * The wall of earth around the raised ground, from its outer edge down to
 * `bottom`: every tile edge with no raised tile beyond it, so the tiles read as
 * one diorama and none stands on a wall of its own.
 */
export function outerWallGeometry(tiles: readonly GroundTile[], bottom: number): THREE.BufferGeometry {
  const has = new Set(tiles.map(tile => `${tile.dx},${tile.dz}`));
  const positions: number[] = [];
  const indices: number[] = [];
  for (const tile of tiles) {
    for (const side of SIDES) {
      if (has.has(`${tile.dx + side.dx},${tile.dz + side.dz}`)) continue;
      const first = positions.length / 3;
      for (let i = 0; i <= DEFAULT_GRID_SIZE; i++) {
        const [x, z] = side.at(i * CELL_SIZE);
        const wx = x + tile.dx * SIZE;
        const wz = z + tile.dz * SIZE;
        positions.push(wx, surface(tile, x, z), wz, wx, bottom, wz);
        if (i === 0) continue;
        const a = first + (i - 1) * 2;
        const b = a + 2;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Steepest slope of the entrance road where it ramps off the raised ground. */
const RAMP_GRADE = 0.12;

/**
 * Height of the entrance road, which runs south from the town's southern edge
 * (z = SIZE): over the raised tiles south of the town, on their ground, then
 * down a ramp from the last one's edge to the countryside at `base`.
 * The ramp ends by `endZ`, where the road does.
 */
export function entranceProfile(
  tiles: readonly GroundTile[],
  entranceX: number,
  base: number,
  endZ: number,
): (x: number, z: number) => number {
  const south = new Map<number, GroundTile>();
  for (const tile of tiles) if (tile.dx === 0) south.set(tile.dz, tile);
  let last = 0;
  while (south.has(last + 1)) last++;
  const edge = south.get(last);
  const edgeZ = (last + 1) * SIZE;
  // The town's own field without a home tile among `tiles` is flat at 0.
  const edgeAt = (x: number) => (edge ? edge.field.heightAt(x / CELL_SIZE, DEFAULT_GRID_SIZE) : 0);
  const ramp = Math.min(endZ - edgeZ, Math.max(3 * CELL_SIZE, Math.abs(edgeAt(entranceX) - base) / RAMP_GRADE));
  return (x, z) => {
    if (z < edgeZ) {
      const dz = Math.max(1, Math.floor(z / SIZE));
      const tile = south.get(dz);
      return tile ? tile.field.heightAt(x / CELL_SIZE, (z - dz * SIZE) / CELL_SIZE) : 0;
    }
    const t = Math.min(1, (z - edgeZ) / ramp);
    const s = t * t * (3 - 2 * t);
    return edgeAt(x) * (1 - s) + base * s;
  };
}
