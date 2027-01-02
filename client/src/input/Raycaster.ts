import { parcelAt, pointInPolygon } from '@cityzen/shared';
import * as THREE from 'three';
import {
  BUILDING_DEFS,
  BuildingType,
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  ZoneDensity,
  clamp,
  getEffectiveSize,
  getZoneLevelDef,
  isRailTrack,
  isRoad,
  isUtilityConduit,
  isZone,
  buildingFootprint,
  type CityState,
  type HeightField,
  type PlacedBuilding,
  type Position,
  type ZoneType,
} from '@cityzen/shared';
import { getGround, setGround } from '../world/ground.js';

function estimateBuildingTopWorldY(b: PlacedBuilding): number {
  if (b.farm) return (b.developmentLevel ? 0.46 : 0.05) * CELL_SIZE;
  if (isZone(b.type)) {
    const level = b.developmentLevel ?? 0;
    if (level <= 0) return 0.08 * CELL_SIZE;
    const density = b.density ?? ZoneDensity.MEDIUM;
    const base = getZoneLevelDef(b.type as ZoneType, density, level).height;
    if (b.type === BuildingType.ZONE_RESIDENTIAL && density === ZoneDensity.LOW) {
      return (0.55 + level * 0.08) * CELL_SIZE;
    }
    if (b.type === BuildingType.ZONE_INDUSTRIAL) {
      return (0.6 + base * 0.1) * CELL_SIZE;
    }
    return Math.max(0.55, base * 0.38) * CELL_SIZE;
  }
  const def = BUILDING_DEFS[b.type];
  if (b.type === BuildingType.PARK || b.type === BuildingType.PARKING) {
    return 0.45 * CELL_SIZE;
  }
  return Math.max(0.45, 0.55 + def.height * 0.28) * CELL_SIZE;
}

/** Horizontal distance between ground samples along a ray, in world units. */
const MARCH_STEP = 0.25 * CELL_SIZE;
const MAX_MARCH_STEPS = 4096;
const BISECTIONS = 16;
const flatGround = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Where a ray first meets the ground. Flat ground is the plane y = 0. Raised
 * ground is marched between its highest and lowest points, one sample every
 * quarter cell, then refined by bisection, so a ray grazing a ridge stops on
 * the ridge rather than the valley behind it. Beyond the plot the ground is
 * the field's: the nearest edge's height, or the land around the town once
 * the field reaches over it (see extendField).
 */
export function intersectGround(ray: THREE.Ray, field: HeightField | null, target: THREE.Vector3): THREE.Vector3 | null {
  if (!field || (field.scale === 0 && !field.range)) return ray.intersectPlane(flatGround, target);

  let minY = field.range?.min ?? Infinity;
  let maxY = field.range?.max ?? -Infinity;
  if (!field.range) {
    for (const y of field.cornerY) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const { origin, direction } = ray;
  const above = (t: number) => origin.y + direction.y * t - field.heightAt(origin.x + direction.x * t, origin.z + direction.z * t);

  if (direction.y >= 0) {
    // Looking level or up: only ground already above the eye can be hit, and
    // the city camera never does that. Treat it as a miss.
    return null;
  }
  // The stretch of the ray between the highest and lowest ground.
  const tTop = Math.max(0, (maxY - origin.y) / direction.y);
  const tBottom = (minY - origin.y) / direction.y;
  if (tBottom < 0) return null;

  const horizontal = Math.hypot(direction.x, direction.z);
  const span = tBottom - tTop;
  const steps = Math.min(MAX_MARCH_STEPS, Math.max(1, Math.ceil((span * horizontal) / MARCH_STEP)));
  let t0 = tTop;
  if (above(t0) <= 0) return ray.at(t0, target);
  for (let i = 1; i <= steps; i++) {
    const t1 = tTop + (span * i) / steps;
    if (above(t1) <= 0) {
      let lo = t0;
      let hi = t1;
      for (let j = 0; j < BISECTIONS; j++) {
        const mid = (lo + hi) / 2;
        if (above(mid) > 0) lo = mid;
        else hi = mid;
      }
      return ray.at(hi, target);
    }
    t0 = t1;
  }
  return ray.at(tBottom, target);
}

export class GridRaycaster {
  private static gridSize = DEFAULT_GRID_SIZE;
  static setGridSize(size: number): void { GridRaycaster.gridSize = Math.max(1, Math.round(size)); }
  /** Set the ground of the town on screen, shared by every raycaster (see world/ground.ts). */
  static setGround(field: HeightField | null): void {
    setGround(field);
  }

  private raycaster = new THREE.Raycaster();
  private tmpBox = new THREE.Box3();
  private tmpHit = new THREE.Vector3();

  constructor(private canvas: HTMLCanvasElement) {}

  private setRayFromScreen(screenX: number, screenY: number, camera: THREE.Camera): void {
    const bounds = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((screenX - bounds.left) / bounds.width) * 2 - 1,
      -((screenY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, camera);
  }

  /**
   * Picks the closest non-road, non-conduit building under `(screenX, screenY)`
   * using 3D bounding-box raycasting (so clicking upper floors of tall buildings works)
   * with a ground-cell fallback. `pickable` leaves out types that are not drawn.
   */
  pickBuilding(screenX: number, screenY: number, camera: THREE.Camera, state: CityState, pickable?: (type: BuildingType) => boolean): PlacedBuilding | null {
    this.setRayFromScreen(screenX, screenY, camera);
    const ray = this.raycaster.ray;

    let bestBuilding: PlacedBuilding | null = null;
    let bestDistSq = Infinity;

    for (const b of state.buildings) {
      if (isRoad(b.type) || isRailTrack(b.type) || isUtilityConduit(b.type)) continue;
      if (pickable && !pickable(b.type)) continue;
      const {x, z, w, d} = buildingFootprint(b);
      const x0 = x * CELL_SIZE;
      const z0 = z * CELL_SIZE;
      const x1 = (x + w) * CELL_SIZE;
      const z1 = (z + d) * CELL_SIZE;
      // A building stands on its pad, with its foundation down to the lowest ground under it.
      const ground = getGround();
      const range = ground ? ground.footprintRange(buildingFootprint(b)) : { min: 0, max: 0 };
      const topY = range.max + estimateBuildingTopWorldY(b);
      this.tmpBox.min.set(x0, range.min, z0);
      this.tmpBox.max.set(x1, topY, z1);

      if (ray.intersectBox(this.tmpBox, this.tmpHit)) {
        if (b.parcel && !pointInPolygon({x: this.tmpHit.x / CELL_SIZE, z: this.tmpHit.z / CELL_SIZE}, b.parcel.boundary)) continue;
        const distSq = ray.origin.distanceToSquared(this.tmpHit);
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestBuilding = b;
        }
      }
    }

    if (bestBuilding) return bestBuilding;

    const world = this.getWorldPosition(screenX, screenY, camera);
    const lot = world ? parcelAt(state.buildings, {x: world.x / CELL_SIZE, z: world.z / CELL_SIZE}) : undefined;
    if (lot && (!pickable || pickable(lot.type))) return lot;
    const pos = this.getGridPosition(screenX, screenY, camera);
    if (!pos) return null;
    const cell = state.grid[pos.x]?.[pos.z];
    const bid = cell?.buildingId;
    if (!bid) return null;
    const b = state.buildings.find(item => item.id === bid);
    // Of the roads, only bridges have anything to inspect.
    if (b && isRoad(b.type) && cell.terrain === 'water') return b;
    if (!b || isRoad(b.type) || isRailTrack(b.type) || isUtilityConduit(b.type)) return null;
    if (pickable && !pickable(b.type)) return null;
    return b;
  }

  getWorldPosition(screenX: number, screenY: number, camera: THREE.Camera): { x: number; z: number } | null {
    this.setRayFromScreen(screenX, screenY, camera);
    const intersection = new THREE.Vector3();
    const hit = intersectGround(this.raycaster.ray, getGround(), intersection);
    if (!hit) return null;
    return { x: intersection.x, z: intersection.z };
  }

  getGridPosition(screenX: number, screenY: number, camera: THREE.Camera, clampToGrid = false): Position | null {
    this.setRayFromScreen(screenX, screenY, camera);
    const intersection = new THREE.Vector3();
    const hit = intersectGround(this.raycaster.ray, getGround(), intersection);

    if (!hit) return null;

    const gridSize = getGround()?.gridSize ?? GridRaycaster.gridSize;
    const x = Math.floor(intersection.x / CELL_SIZE);
    const z = Math.floor(intersection.z / CELL_SIZE);

    if (clampToGrid) {
      return {
        x: clamp(x, 0, gridSize - 1),
        z: clamp(z, 0, gridSize - 1),
      };
    }

    if (x < 0 || x >= gridSize || z < 0 || z >= gridSize) {
      return null;
    }

    return { x, z };
  }
}
