import type { BuildingEntrance, ObstacleMap, Obstacles } from './ObstacleMap.js';

/** How far a door can be used from, in cells (see ObstacleMap.entranceNear). */
const DOOR_REACH = 0.32;

/** Doors of other towns, moved into the on-screen town's cells, by the door they copy. */
const shifted = new WeakMap<BuildingEntrance, { dx: number; dz: number; door: BuildingEntrance }>();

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
    private afloat?: () => ObstacleMap | null,
    private extraAt?: (dx: number, dz: number) => ObstacleMap | null,
  ) {}

  /** A door in another town carries its tile in its key: "dx,dz:key". */
  entrance(key: string): BuildingEntrance | null {
    const match = /^(-?\d+),(-?\d+):(.*)$/.exec(key);
    if (!match) return this.home.entrance(key);
    const dx = Number(match[1]), dz = Number(match[2]);
    const door = this.map(dx, dz)?.entrance(match[3]);
    return door ? this.shift(door, dx, dz) : null;
  }

  /** The nearest door in reach, on whichever tile it stands. */
  entranceNear(x: number, z: number): BuildingEntrance | null {
    let best: BuildingEntrance | null = null;
    let distance = Infinity;
    for (let dx = Math.floor((x - DOOR_REACH) / this.size); dx <= Math.floor((x + DOOR_REACH) / this.size); dx++) {
      for (let dz = Math.floor((z - DOOR_REACH) / this.size); dz <= Math.floor((z + DOOR_REACH) / this.size); dz++) {
        const door = this.map(dx, dz)?.entranceNear(x - dx * this.size, z - dz * this.size);
        if (!door) continue;
        const shifted = this.shift(door, dx, dz);
        const d = Math.hypot(x - shifted.x, z - shifted.z);
        if (d < distance) {
          best = shifted;
          distance = d;
        }
      }
    }
    return best;
  }

  /**
   * A door of another town placed in the on-screen town's cells; interiors are
   * laid out from the door, so they follow. The same copy is handed out each time.
   */
  private shift(door: BuildingEntrance, dx: number, dz: number): BuildingEntrance {
    if (!dx && !dz) return door;
    const cached = shifted.get(door);
    if (cached && cached.dx === dx && cached.dz === dz) return cached.door;
    const copy = { ...door, key: `${dx},${dz}:${door.key}`, x: door.x + dx * this.size, z: door.z + dz * this.size };
    shifted.set(door, { dx, dz, door: copy });
    return copy;
  }

  /** Only the on-screen town's track is ridden. */
  get stunts() {
    return this.home.stunts;
  }

  private map(dx: number, dz: number): ObstacleMap | null {
    return dx || dz ? this.tileAt(dx, dz) : this.home;
  }

  heightAt(x: number, z: number): number {
    const dx = Math.floor(x / this.size), dz = Math.floor(z / this.size);
    const lx = x - dx * this.size, lz = z - dz * this.size;
    return Math.max(this.map(dx, dz)?.heightAt(lx, lz) ?? 0,
      this.extraAt?.(dx, dz)?.heightAt(lx, lz) ?? 0,
      this.afloat?.()?.heightAt(x, z) ?? 0);
  }

  /** A circle across a border asks each tile it touches, which only counts what stands on its own cells. */
  heightNear(x: number, z: number, radius: number): number {
    let top = this.afloat?.()?.heightNear(x, z, radius) ?? 0;
    for (let dx = Math.floor((x - radius) / this.size); dx <= Math.floor((x + radius) / this.size); dx++) {
      for (let dz = Math.floor((z - radius) / this.size); dz <= Math.floor((z + radius) / this.size); dz++) {
        const lx = x - dx * this.size, lz = z - dz * this.size;
        const map = this.map(dx, dz);
        if (map) top = Math.max(top, map.heightNear(lx, lz, radius));
        const extra = this.extraAt?.(dx, dz);
        if (extra) top = Math.max(top, extra.heightNear(lx, lz, radius));
      }
    }
    return top;
  }

  walkableTopAt(x: number, z: number, maxY: number, grounded = false): number {
    const dx = Math.floor(x / this.size), dz = Math.floor(z / this.size);
    const lx = x - dx * this.size, lz = z - dz * this.size;
    return Math.max(this.map(dx, dz)?.walkableTopAt(lx, lz, maxY, grounded) ?? -Infinity,
      this.extraAt?.(dx, dz)?.walkableTopAt(lx, lz, maxY, grounded) ?? -Infinity,
      this.afloat?.()?.walkableTopAt(x, z, maxY, grounded) ?? -Infinity);
  }

  hits(x: number, z: number, radius: number, y = 0, head = Infinity): boolean {
    if (this.afloat?.()?.hits(x, z, radius, y, head)) return true;
    for (let dx = Math.floor((x - radius) / this.size); dx <= Math.floor((x + radius) / this.size); dx++) {
      for (let dz = Math.floor((z - radius) / this.size); dz <= Math.floor((z + radius) / this.size); dz++) {
        const lx = x - dx * this.size, lz = z - dz * this.size;
        if (this.map(dx, dz)?.hits(lx, lz, radius, y, head)) return true;
        if (this.extraAt?.(dx, dz)?.hits(lx, lz, radius, y, head)) return true;
      }
    }
    return false;
  }
}
