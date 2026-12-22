import * as THREE from 'three';
import { BuildingType, CELL_SIZE, type HeightField } from '@cityzen/shared';
import type { GridRect } from './CityBuildings.js';
import { SIDEWALK, isPaved, type RoadMap } from './RoadSurface.js';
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
  /**
   * How far each side (+x, -x, +z, -z) of the plinth stands back from the lot
   * edge, in cells: by the sidewalk's width where the lot has one, so the
   * sidewalk stays at street level with the plinth's wall behind it.
   */
  inset?: readonly [number, number, number, number];
}

/** Outward normals of a lot's sides, in the order of `Foundation.inset`. */
const NORMALS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Least set-back worth making: thinner than this, the plinth keeps to its lot edge. */
const MIN_INSET = 0.03;
/** Room left between a building's wall and the plinth's edge when the building cuts a set-back short. */
const WALL_MARGIN = 0.01;

/** The plinth's own footprint, in cells: its lot, less any set-back from the sidewalks. */
export function plinthRect(site: Foundation): { x0: number; x1: number; z0: number; z1: number } {
  const [px, nx, pz, nz] = site.inset ?? [0, 0, 0, 0];
  return { x0: site.x + nx, x1: site.x + site.w - px, z0: site.z + nz, z1: site.z + site.d - pz };
}

/**
 * How far a plinth stands back from each side of its lot (see `Foundation.inset`):
 * the sidewalk's width on every side a sidewalk runs along, as RoadSurface lays
 * them (beside paved streets, not round bends), but never under anything in
 * `standing`, the boxes on the lot that must keep their footing on the plinth.
 */
export function sidewalkInsets(site: GridRect, roads: RoadMap, standing: readonly Obstacle[]): [number, number, number, number] {
  const { x, z, w, d } = site;
  const road = (cx: number, cz: number) => roads.get(`${cx},${cz}`);
  const isBend = (cx: number, cz: number) => {
    if (road(cx, cz)?.type !== BuildingType.ROAD_STREET) return false;
    const links = NORMALS.map(([dx, dz]) => Boolean(road(cx + dx, cz + dz)));
    return links.filter(Boolean).length === 2 && links[0] !== links[1] && links[2] !== links[3];
  };
  const edge = [x + w, x, z + d, z];
  return NORMALS.map(([dx, dz], side) => {
    const along = dx ? range(d).map(k => [dx > 0 ? x + w : x - 1, z + k]) : range(w).map(k => [x + k, dz > 0 ? z + d : z - 1]);
    if (!along.some(([cx, cz]) => isPaved(road(cx, cz)?.type) && !isBend(cx, cz))) return 0;
    let inset = SIDEWALK;
    for (const o of standing) {
      if (o.x1 <= x || o.x0 >= x + w || o.z1 <= z || o.z0 >= z + d) continue;
      const room = dx > 0 ? edge[side] - o.x1 : dx < 0 ? o.x0 - edge[side] : dz > 0 ? edge[side] - o.z1 : o.z0 - edge[side];
      if (room < inset + WALL_MARGIN) inset = room - WALL_MARGIN;
    }
    return inset >= MIN_INSET ? inset : 0;
  }) as [number, number, number, number];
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
  /**
   * Flat run at the top past the slope, in cells: on a ramp along a side it
   * reaches the side's far end, so the ramp never stops in a sheer drop to the
   * sidewalk partway along the plinth.
   */
  landing: number;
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
  const { x0, x1, z0, z1 } = plinthRect(site);
  const sides = [
    // The plinth's edge from (ax, az) to (bx, bz), outward normal (nx, nz), the lot's cells across it.
    { ax: x1, az: z0, bx: x1, bz: z1, nx: 1, nz: 0, cells: range(d).map(k => [x + w, z + k]) },
    { ax: x0, az: z0, bx: x0, bz: z1, nx: -1, nz: 0, cells: range(d).map(k => [x - 1, z + k]) },
    { ax: x0, az: z1, bx: x1, bz: z1, nx: 0, nz: 1, cells: range(w).map(k => [x + k, z + d]) },
    { ax: x0, az: z0, bx: x1, bz: z0, nx: 0, nz: -1, cells: range(w).map(k => [x + k, z - 1]) },
  ];
  const paved = sides.filter(side => side.cells.some(([cx, cz]) => isPaved(roads.get(`${cx},${cz}`)?.type)));
  const front = site.front && paved.find(side => side.nx === site.front![0] && side.nz === site.front![1]);
  if (front && site.driveway) {
    // The driveway leaves from the plinth's wall, back behind the sidewalk's curb cut.
    const back = site.inset?.[sides.indexOf(front)] ?? 0;
    const mouth = { x: site.driveway.x - front.nx * back, z: site.driveway.z - front.nz * back };
    return drivewayRamp(mouth, front.nx, front.nz, top, ground);
  }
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
    const dirX = (ex - sx) / span, dirZ = (ez - sz) / span;
    best = {
      startX: sx, startZ: sz, dirX, dirZ,
      outX: side.nx, outZ: side.nz,
      length, landing: span - length, width: RAMP_WIDTH, low, top,
      bottom: Math.min(low, ground.heightAt(sx + dirX * length, sz + dirZ * length), ground.heightAt(ex, ez)) - SINK,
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
    length: run, landing: 0, width: DRIVEWAY_WIDTH, low, top,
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
  const tread = (s0: number, s1: number, top: number): Obstacle => {
    const xs = [s0, s1].flatMap(s => [-half, half].map(t => ramp.startX + ramp.dirX * s + ramp.outX * t));
    const zs = [s0, s1].flatMap(s => [-half, half].map(t => ramp.startZ + ramp.dirZ * s + ramp.outZ * t));
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), top: top / CELL_SIZE, walkable: true };
  };
  const steps = range(treads).map(i =>
    tread(ramp.length * i / treads, ramp.length * (i + 1) / treads, ramp.low + (ramp.top - ramp.low) * (i + 1) / treads));
  return ramp.landing > 1e-6 ? [...steps, tread(ramp.length, ramp.length + ramp.landing, ramp.top)] : steps;
}

/**
 * One mesh of wedges, a sloping top from the street up to the plinth, then any
 * flat landing. With `colors`, each vertex takes the sidewalk's colour on top
 * and the kerb's on the sides, so the street surface's material finishes them
 * as it does the sidewalk and its kerb.
 */
export function rampGeometry(ramps: readonly FoundationRamp[], colors?: { top: number; side: number }): THREE.BufferGeometry {
  const positions: number[] = [];
  const vertexColors: number[] = [];
  const top = colors && new THREE.Color(colors.top);
  const side = colors && new THREE.Color(colors.side);
  const pieces = ramps.flatMap(ramp => [
    { ramp, s0: 0, s1: ramp.length, y0: ramp.low, y1: ramp.top },
    ...(ramp.landing > 1e-6 ? [{ ramp, s0: ramp.length, s1: ramp.length + ramp.landing, y0: ramp.top, y1: ramp.top }] : []),
  ]);
  for (const { ramp, s0, s1, y0, y1 } of pieces) {
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, -0.5).toNonIndexed();
    const p = box.getAttribute('position');
    const n = box.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      if (top && side) {
        const c = n.getY(i) > 0.5 ? top : side;
        vertexColors.push(c.r, c.g, c.b);
      }
      // u runs up the piece, v from its bottom to its top, t across it.
      const u = p.getX(i), v = p.getY(i), t = p.getZ(i) + 0.5;
      const s = s0 + u * (s1 - s0), across = t * ramp.width;
      const y = v > 0.5 ? y0 + (y1 - y0) * u : ramp.bottom;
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
  if (vertexColors.length) geometry.setAttribute('color', new THREE.Float32BufferAttribute(vertexColors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
