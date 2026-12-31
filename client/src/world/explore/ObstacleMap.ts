import type { StreetCurve } from '../StreetFrontage.js';
import type { Position } from '@cityzen/shared';
import type { PascalBuilding } from './PascalInterior.js';
import type { InteriorPlanId } from './InteriorPlans.js';
import type { FloorPlan } from '../floorplans/FloorPlan.js';
import type { ShopKind } from './PlayerWallet.js';
import type { StuntTrackMap } from '../StuntTrack.js';

/** A generated street door, in city cell coordinates. */
export interface BuildingEntrance {
  key: string;
  x: number;
  z: number;
  /** Outward normal of the front facade. */
  fx: number;
  fz: number;
  label: string;
  name?: string;
  interiorPlanId?: InteriorPlanId;
  liveBuilding?: PascalBuilding;
  /** Service buildings walk the floors of their plan instead of a home layout. */
  floorPlan?: FloorPlan;
  /** A shop: its door opens on what it sells instead of on rooms. */
  shop?: ShopKind;
}

/** A box standing on the ground, in cells. */
export interface Obstacle {
  polygon?: Position[];
  streetCurve?: StreetCurve;
  /** Exact rotated footprint; the outer AABB remains the spatial-bucket bound. */
  oriented?: { cx: number; cz: number; hx: number; hz: number; yaw: number };
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Height of the top above the box's base, in cells. */
  top: number;
  /** Height the box stands on, in cells: its building's pad on raised ground; 0 when absent. */
  base?: number;
  /** Bottom of a suspended part, above y = 0. */
  bottom?: number;
  /** When true, this obstacle is temporarily inactive (e.g. a knocked-down street prop). */
  disabled?: () => boolean;
  /** A tread or deck whose top can support a walker. */
  walkable?: boolean;
  /**
   * A ramp: its top slopes from `low` above the base, at the edge it rises
   * from, up to `top` at the opposite edge, along a grid axis.
   */
  slope?: { low: number; dirX: number; dirZ: number };
  entrance?: BuildingEntrance;
}

/** What stands where, as the travellers ask it: one town's map, or the region's (see RegionObstacles). */
export interface Obstacles {
  /** The door with this key, as it stands now (its building may have been redesigned). */
  entrance(key: string): BuildingEntrance | null;
  entranceNear(x: number, z: number): BuildingEntrance | null;
  heightAt(x: number, z: number): number;
  heightNear(x: number, z: number, radius: number): number;
  /** Highest tread or deck at a point at most `maxY` up; `grounded` leaves out ones held up off the ground, like catwalks. */
  walkableTopAt(x: number, z: number, maxY: number, grounded?: boolean): number;
  hits(x: number, z: number, radius: number, y?: number, head?: number): boolean;
  /** The stunt track a car can ride, if the town has one. */
  readonly stunts?: StuntTrackMap | null;
}

/** Height of a box's top above y = 0 at a point, or at the nearest point of the box: its one top, or where on its slope that is. */
function topAt(o: Obstacle, x: number, z: number): number {
  const base = o.base ?? 0;
  if (!o.slope) return base + o.top;
  const { low, dirX, dirZ } = o.slope;
  const along = dirX ? (dirX > 0 ? x - o.x0 : o.x1 - x) / (o.x1 - o.x0) : (dirZ > 0 ? z - o.z0 : o.z1 - z) / (o.z1 - o.z0);
  return base + low + (o.top - low) * Math.max(0, Math.min(1, along));
}

/** Circle-to-footprint distance, including arbitrary road-facing building rotations. */
export function obstacleDistanceSquared(o: Obstacle, x: number, z: number): number {
  if (o.polygon?.length) {
    let inside = false, nearest = Infinity;
    for (let i = 0, j = o.polygon.length - 1; i < o.polygon.length; j = i++) {
      const a = o.polygon[j], b = o.polygon[i];
      if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
      const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      nearest = Math.min(nearest, (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2);
    }
    return inside ? 0 : nearest;
  }
  if (o.oriented) {
    const f = o.oriented, c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const dx = x - f.cx, dz = z - f.cz;
    const localX = dx * c - dz * s, localZ = dx * s + dz * c;
    return Math.max(Math.abs(localX) - f.hx, 0) ** 2 + Math.max(Math.abs(localZ) - f.hz, 0) ** 2;
  }
  return Math.max(o.x0 - x, 0, x - o.x1) ** 2 + Math.max(o.z0 - z, 0, z - o.z1) ** 2;
}

/** Below this, a box is something you step over rather than walk into. */
export const STEP_HEIGHT = 0.08;

/**
 * Building footprints bucketed by cell, so explore modes can ask "what is
 * standing here, and how tall" without touching the meshes.
 */
export class ObstacleMap implements Obstacles {
  private buckets: Obstacle[][];
  readonly entrances: readonly BuildingEntrance[];
  /** The town's stunt track, set by whoever lays it out. */
  stunts: StuntTrackMap | null = null;

  constructor(private size: number, obstacles: readonly Obstacle[]) {
    this.entrances = obstacles.flatMap(o => o.entrance ? [o.entrance] : []);
    this.buckets = Array.from({ length: size * size }, () => []);
    for (const o of obstacles) {
      if (o.top < STEP_HEIGHT && !o.walkable) continue;
      const cx0 = Math.max(0, Math.floor(o.x0)), cx1 = Math.min(size - 1, Math.floor(o.x1 - 1e-6));
      const cz0 = Math.max(0, Math.floor(o.z0)), cz1 = Math.min(size - 1, Math.floor(o.z1 - 1e-6));
      for (let x = cx0; x <= cx1; x++) for (let z = cz0; z <= cz1; z++) this.buckets[x * size + z].push(o);
    }
  }

  entrance(key: string): BuildingEntrance | null {
    return this.entrances.find(e => e.key === key) ?? null;
  }

  /** Only the front of a door can be used, never the wall behind it. */
  entranceNear(x: number, z: number): BuildingEntrance | null {
    let best: BuildingEntrance | null = null;
    let distance = 0.32;
    for (const e of this.entrances) {
      const dx = x - e.x, dz = z - e.z;
      const d = Math.hypot(dx, dz);
      if (dx * e.fx + dz * e.fz < 0 || d >= distance) continue;
      best = e;
      distance = d;
    }
    return best;
  }

  private bucket(x: number, z: number): readonly Obstacle[] {
    const cx = Math.floor(x), cz = Math.floor(z);
    if (cx < 0 || cz < 0 || cx >= this.size || cz >= this.size) return [];
    return this.buckets[cx * this.size + cz];
  }

  /** Height of the top of whatever stands at this point, above y = 0; 0 for open ground. */
  heightAt(x: number, z: number): number {
    let top = 0;
    for (const o of this.bucket(x, z)) {
      if (o.disabled?.() || obstacleDistanceSquared(o, x, z) > 1e-12) continue;
      const y = topAt(o, x, z);
      if (y > top) top = y;
    }
    return top;
  }

  /** Highest top, above y = 0, of anything within `radius` of a point. */
  heightNear(x: number, z: number, radius: number): number {
    let top = 0;
    for (let cx = Math.floor(x - radius); cx <= Math.floor(x + radius); cx++) {
      for (let cz = Math.floor(z - radius); cz <= Math.floor(z + radius); cz++) {
        for (const o of this.bucket(cx + 0.5, cz + 0.5)) {
          if (o.disabled?.()) continue;
          const y = (o.base ?? 0) + o.top;
          if (y <= top) continue;
          if (obstacleDistanceSquared(o, x, z) <= radius * radius) top = y;
        }
      }
    }
    return top;
  }

  /** Highest tread or deck reachable from the walker's current foot height. */
  walkableTopAt(x: number, z: number, maxY: number, grounded = false): number {
    let top = -Infinity;
    for (const o of this.bucket(x, z)) {
      if (o.disabled?.() || (grounded && o.bottom !== undefined)) continue;
      if (!o.walkable || obstacleDistanceSquared(o, x, z) > 1e-12) continue;
      const y = topAt(o, x, z);
      if (y <= maxY && y > top) top = y;
    }
    return top;
  }

  /** Whether a circle of `radius` at height `y` runs into anything taller than y. */
  hits(x: number, z: number, radius: number, y = 0, head = Infinity): boolean {
    for (let cx = Math.floor(x - radius); cx <= Math.floor(x + radius); cx++) {
      for (let cz = Math.floor(z - radius); cz <= Math.floor(z + radius); cz++) {
        for (const o of this.bucket(cx + 0.5, cz + 0.5)) {
          if (o.disabled?.() || (o.base ?? 0) + o.top <= y || (o.bottom ?? -Infinity) >= head) continue;
          if (obstacleDistanceSquared(o, x, z) > radius * radius) continue;
          // A ramp is only in the way where it stands taller than y: its low end is stepped onto.
          if (o.slope && topAt(o, Math.max(o.x0, Math.min(o.x1, x)), Math.max(o.z0, Math.min(o.z1, z))) <= y) continue;
          return true;
        }
      }
    }
    return false;
  }
}
