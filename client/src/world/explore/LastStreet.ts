import type { ExploreKind } from './types.js';
import type { HelicopterId } from './Helicopters.js';

/** Where a trip left off, in cells of the town that was on screen when it ended. */
export interface LastStreetLocation {
  /** The town on screen when the trip ended; the spot is in its cells. */
  cityId: string;
  kind: ExploreKind;
  x: number;
  z: number;
  yaw: number;
  /** Camera view (V) in use when the trip ended. */
  view: number;
  helicopter: HelicopterId;
  /** Height above the ground, for a flight. */
  y?: number;
}

/** Trips whose traveller can be put back exactly where it was (others come back on foot). */
const RESUMABLE: ReadonlySet<ExploreKind> = new Set<ExploreKind>(['walk', 'drive', 'fly', 'plane', 'boat', 'swim', 'horse']);

/**
 * Remembers where the player last left street (explore) view, so City view can offer
 * a one-click "Back to street" that skips picking a mode and a spot.
 */
export class LastStreetMemory {
  private last: LastStreetLocation | null = null;

  remember(location: LastStreetLocation): void {
    if (![location.x, location.z, location.yaw].every(Number.isFinite)) return;
    this.last = { ...location };
  }

  has(): boolean {
    return this.last !== null;
  }

  get(): LastStreetLocation | null {
    return this.last ? { ...this.last } : null;
  }

  clear(): void {
    this.last = null;
  }

  /** The town on screen moved by (dx, dz) cells, e.g. the trip ended in a neighbouring town that then opened. */
  shift(dx: number, dz: number, cityId: string): void {
    if (!this.last) return;
    this.last = { ...this.last, x: this.last.x - dx, z: this.last.z - dz, cityId };
  }

  /** The kind of trip to come back as: the one left, or on foot when that one cannot be put back in place. */
  static returnKind(kind: ExploreKind): ExploreKind {
    return RESUMABLE.has(kind) ? kind : 'walk';
  }

  /**
   * Keeps a saved spot inside the region around a town of `size` cells (tiles within
   * `radius` of it), so a stale or broken spot still lands somewhere reachable.
   */
  static clampToRegion(x: number, z: number, size: number, radius: number): { x: number; z: number } {
    const lo = -radius * size + 0.5, hi = (radius + 1) * size - 0.5;
    const clamp = (v: number) => Math.min(hi, Math.max(lo, v));
    return { x: clamp(x), z: clamp(z) };
  }
}
