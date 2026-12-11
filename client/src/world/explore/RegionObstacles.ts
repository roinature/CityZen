import type { BuildingEntrance, ObstacleMap, Obstacles } from './ObstacleMap.js';

/**
 * The obstacles of the town on screen and of the region's other towns, in the
 * on-screen town's cells: a point beyond its edge is looked up in the map of
 * the tile it falls on, at that tile's own cells.
 */
export class RegionObstacles implements Obstacles {
  constructor(
    private home: ObstacleMap,
    private size: number,
    /** The map of the tile at this offset from the town on screen; null for open land. */
    private tileAt: (dx: number, dz: number) => ObstacleMap | null,
  ) {}

  /** Doors are only used in the town on screen. */
  get entrances(): readonly BuildingEntrance[] {
    return this.home.entrances;
  }

  entranceNear(x: number, z: number): BuildingEntrance | null {
    return this.home.entranceNear(x, z);
  }

  private map(dx: number, dz: number): ObstacleMap | null {
    return dx || dz ? this.tileAt(dx, dz) : this.home;
  }

  heightAt(x: number, z: number): number {
    const dx = Math.floor(x / this.size), dz = Math.floor(z / this.size);
    return this.map(dx, dz)?.heightAt(x - dx * this.size, z - dz * this.size) ?? 0;
  }

  /** A circle across a border asks each tile it touches, which only counts what stands on its own cells. */
  heightNear(x: number, z: number, radius: number): number {
    let top = 0;
    for (let dx = Math.floor((x - radius) / this.size); dx <= Math.floor((x + radius) / this.size); dx++) {
      for (let dz = Math.floor((z - radius) / this.size); dz <= Math.floor((z + radius) / this.size); dz++) {
        const map = this.map(dx, dz);
        if (map) top = Math.max(top, map.heightNear(x - dx * this.size, z - dz * this.size, radius));
      }
    }
    return top;
  }

  hits(x: number, z: number, radius: number, y = 0): boolean {
    return this.heightNear(x, z, radius) > y;
  }
}
