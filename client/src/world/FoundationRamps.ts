import * as THREE from 'three';
import { CELL_SIZE, type HeightField } from '@cityzen/shared';
import type { GridRect } from './CityBuildings.js';
import { isPaved, type RoadMap } from './RoadSurface.js';
import type { Obstacle } from './explore/ObstacleMap.js';

/** Width of a ramp along a side, in cells: it sits in the curb strip of the street, clear of the lanes. */
export const RAMP_WIDTH = 0.14;
/** Width of a driveway ramp, in cells: about a vehicle and its clearance. */
export const DRIVEWAY_WIDTH = 0.5;
/** Furthest a driveway ramp reaches into the street, in cells: up to the near lane. */
export const DRIVEWAY_RUN = 0.3;
/** Rise per cell run a ramp aims for; a short street side gets a steeper one. */
const RAMP_GRADE = 0.35;
/** A plinth this low is stepped onto without a ramp (WalkTraveller's STEP_UP). */
const NEEDS_RAMP = 0.06;
/** Rise of each collision tread, under the walker's step so the ramp climbs smoothly. */
const TREAD_RISE = 0.04;
/** Gap between the plinth's lot edge and the ramp: the plinth is drawn this much wider. */
const GAP = 0.01;
const SINK = 0.04;

export interface Foundation extends GridRect {
  /** Top of the plinth (the building's pad), world units. */
  top: number;
  /** Outward direction of the building's front (driveway or door), when it has one. */
  front?: readonly [number, number];
  /** Where a depot's driveway meets the lot edge, in cells: its ramp runs straight out from here. */
  driveway?: { x: number; z: number };
}

/** A ramp from the street up a plinth's side, running along that side. */
export interface FoundationRamp {
  /** Ground-level end of the ramp's centreline, in cells. */
  startX: number;
  startZ: number;
  /** Unit direction the ramp rises along. */
  dirX: number;
  dirZ: number;
  /** Unit direction across the ramp: away from the plinth for one along a side. */
  outX: number;
  outZ: number;
  length: number;
  width: number;
  /** Surface height at the start and at the top, world units. */
  low: number;
  top: number;
  bottom: number;
}

/**
 * The ramp up to a raised lot: on its front (driveway or door) when that
 * faces a street, otherwise on the street side needing the least climb;
 * starting at that side's low end. Null on flat ground, away from streets,
 * or where the plinth is low enough to step onto there.
 */
export function planFoundationRamp(site: Foundation, roads: RoadMap, ground: HeightField | null | undefined): FoundationRamp | null {
  if (!ground) return null;
  const { x, z, w, d, top } = site;
  const sides = [
    // Edge from (ax, az) to (bx, bz), outward normal (nx, nz), cells across it.
    { ax: x + w, az: z, bx: x + w, bz: z + d, nx: 1, nz: 0, cells: range(d).map(k => [x + w, z + k]) },
    { ax: x, az: z, bx: x, bz: z + d, nx: -1, nz: 0, cells: range(d).map(k => [x - 1, z + k]) },
    { ax: x, az: z + d, bx: x + w, bz: z + d, nx: 0, nz: 1, cells: range(w).map(k => [x + k, z + d]) },
    { ax: x, az: z, bx: x + w, bz: z, nx: 0, nz: -1, cells: range(w).map(k => [x + k, z - 1]) },
  ];
  const paved = sides.filter(side => side.cells.some(([cx, cz]) => isPaved(roads.get(`${cx},${cz}`)?.type)));
  const front = site.front && paved.find(side => side.nx === site.front![0] && side.nz === site.front![1]);
  if (front && site.driveway) return drivewayRamp(site.driveway, front.nx, front.nz, top, ground);
  let best: FoundationRamp | null = null;
  for (const side of front ? [front] : paved) {
    const off = GAP + RAMP_WIDTH / 2;
    const ax = side.ax + side.nx * off, az = side.az + side.nz * off;
    const bx = side.bx + side.nx * off, bz = side.bz + side.nz * off;
    const ha = ground.heightAt(ax, az), hb = ground.heightAt(bx, bz);
    // Start at the low end and climb towards the high one.
    const [sx, sz, ex, ez, low] = ha <= hb ? [ax, az, bx, bz, ha] : [bx, bz, ax, az, hb];
    const rise = top - low;
    if (rise <= NEEDS_RAMP) return null;
    if (best && rise >= best.top - best.low) continue;
    const span = Math.hypot(ex - sx, ez - sz);
    const length = Math.min(span, rise / CELL_SIZE / RAMP_GRADE);
    best = {
      startX: sx, startZ: sz,
      dirX: (ex - sx) / span, dirZ: (ez - sz) / span,
      outX: side.nx, outZ: side.nz,
      length, width: RAMP_WIDTH, low, top,
      bottom: Math.min(low, ground.heightAt(sx + (ex - sx) / span * length, sz + (ez - sz) / span * length)) - SINK,
    };
  }
  return best;
}

/**
 * A driveway's ramp: straight out from the plinth at the mouth, down to the
 * street, no further than the near lane (steeper on steep ground).
 */
function drivewayRamp(mouth: { x: number; z: number }, nx: number, nz: number, top: number, ground: HeightField): FoundationRamp | null {
  const at = (run: number) => ground.heightAt(mouth.x + nx * run, mouth.z + nz * run);
  const foot = at(GAP);
  if (top - foot <= NEEDS_RAMP) return null;
  const run = Math.min(DRIVEWAY_RUN, (top - foot) / CELL_SIZE / RAMP_GRADE);
  const low = Math.min(foot, at(GAP + run));
  return {
    startX: mouth.x + nx * (GAP + run), startZ: mouth.z + nz * (GAP + run),
    dirX: -nx + 0, dirZ: -nz + 0,
    // Adding zero turns -0 into 0.
    outX: -nz + 0, outZ: nx + 0,
    length: run, width: DRIVEWAY_WIDTH, low, top,
    bottom: low - SINK,
  };
}

function range(n: number): number[] {
  return Array.from({ length: Math.max(0, Math.round(n)) }, (_, i) => i);
}

/** Treads a walker climbs one by one, each a little higher, standing on the ground. */
export function rampObstacles(ramp: FoundationRamp): Obstacle[] {
  const treads = Math.max(1, Math.ceil((ramp.top - ramp.low) / CELL_SIZE / TREAD_RISE));
  const half = ramp.width / 2;
  return range(treads).map(i => {
    const s0 = ramp.length * i / treads, s1 = ramp.length * (i + 1) / treads;
    const xs = [s0, s1].flatMap(s => [-half, half].map(t => ramp.startX + ramp.dirX * s + ramp.outX * t));
    const zs = [s0, s1].flatMap(s => [-half, half].map(t => ramp.startZ + ramp.dirZ * s + ramp.outZ * t));
    return {
      x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs),
      top: (ramp.low + (ramp.top - ramp.low) * (i + 1) / treads) / CELL_SIZE,
      walkable: true,
    };
  });
}

/** One mesh of wedges, a sloping top from the street up to the plinth. */
export function rampGeometry(ramps: readonly FoundationRamp[]): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const ramp of ramps) {
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, -0.5).toNonIndexed();
    const p = box.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      // u runs up the ramp, v from its bottom to its top, t across it.
      const u = p.getX(i), v = p.getY(i), t = p.getZ(i) + 0.5;
      const s = u * ramp.length, across = t * ramp.width;
      const y = v > 0.5 ? ramp.low + (ramp.top - ramp.low) * u : ramp.bottom;
      positions.push(
        (ramp.startX + ramp.dirX * s + ramp.outX * across) * CELL_SIZE,
        y,
        (ramp.startZ + ramp.dirZ * s + ramp.outZ * across) * CELL_SIZE,
      );
    }
    box.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
