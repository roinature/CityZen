import * as THREE from 'three';
import { BuildingType, CELL_SIZE, type HeightField, type Heading, type PlacedBuilding } from '@cityzen/shared';
import { findDepotDriveway, type DrivewayFacing } from './DepotDriveway.js';
import type { RoadMap } from './RoadSurface.js';
import type { Obstacle } from './explore/ObstacleMap.js';

/** Gap between the lot's edge on the road side and the ramp's foot, in cells: the sidewalk. */
const FOOT_INSET = 0.1;
/** Gap between the lip and the far edge of the lot, in cells. */
const LIP_INSET = 0.02;
/** Width of the deck, in cells: two cars' worth, so it need not be hit dead centre. */
export const STUNT_RAMP_WIDTH = 0.6;
/**
 * Height of the lip above the foot, in cells. With the run this gives a slope
 * of about 14°: steep enough to fly, shallow enough that a long vehicle's nose
 * clears the deck on the way up.
 */
export const STUNT_RAMP_RISE = 0.22;
/** Height of the foot above the ground, in cells: level with the lot's slab. */
const FOOT_Y = 0.03;
/** How far the sides reach into the ground, world units. */
const SINK = 0.04;
/** Painted bands along each side. */
const BANDS = 8;
const DECK = 0x5d6269;
const EDGE = 0xf2c230;
const RED = 0xd8362b;
const WHITE = 0xf2f0ea;
const BACK = 0x3a3d42;

/** A kicker ramp on a one-cell lot: up from the road side to a lip with a drop behind it. */
export interface StuntRamp {
  /** Middle of the foot, in cells. */
  footX: number;
  footZ: number;
  /** Unit direction it rises along, on a grid axis. */
  dirX: number;
  dirZ: number;
  /** Length over the ground from foot to lip, in cells. */
  run: number;
  /** Ground height under the foot, world units. */
  base: number;
  /** Bottom of its sides, world units. */
  bottom: number;
}

/** The lot edge a ramp launching towards each heading has its foot at: the opposite one. */
const FOOT_EDGE = { N: 'S', S: 'N', E: 'W', W: 'E' } as const;

/**
 * Which edge of its lot a stunt ramp's foot is at: opposite the way the
 * player pointed it, or else the edge facing the road beside it.
 */
export function stuntRampFacing(b: PlacedBuilding, roads: RoadMap): DrivewayFacing {
  return b.heading ? FOOT_EDGE[b.heading] : findDepotDriveway(b, roads).facing;
}

/** The way a car drives onto a stunt lot: as the player turned it, or onto an unturned kicker from its road. */
export function stuntRampHeading(b: PlacedBuilding, roads: RoadMap): Heading {
  if (b.heading) return b.heading;
  if (b.type !== BuildingType.STUNT_RAMP) return 'N';
  return ({ S: 'N', N: 'S', W: 'E', E: 'W' } as const)[findDepotDriveway(b, roads).facing];
}

/**
 * The ramp of a stunt-ramp lot: its foot at the edge facing the road
 * (`facing`, the lot's south edge when no road touches it), rising straight
 * away from it, so a car coming off the end of that road takes it head on.
 */
export function planStuntRamp(b: Pick<PlacedBuilding, 'position'>, facing: DrivewayFacing, ground?: HeightField | null): StuntRamp {
  const [dirX, dirZ] = facing === 'S' ? [0, -1] : facing === 'N' ? [0, 1] : facing === 'E' ? [-1, 0] : [1, 0];
  const cx = b.position.x + 0.5, cz = b.position.z + 0.5;
  const footX = cx - dirX * (0.5 - FOOT_INSET), footZ = cz - dirZ * (0.5 - FOOT_INSET);
  const run = 1 - FOOT_INSET - LIP_INSET;
  const base = ground?.heightAt(footX, footZ) ?? 0;
  const lip = ground?.heightAt(footX + dirX * run, footZ + dirZ * run) ?? 0;
  return { footX, footZ, dirX, dirZ, run, base, bottom: Math.min(base, lip) - SINK };
}

/** Its deck as a sloping surface to drive, walk or land on; the sides and the back under the lip are walls. */
export function stuntRampObstacle(ramp: StuntRamp): Obstacle {
  const half = STUNT_RAMP_WIDTH / 2;
  const lipX = ramp.footX + ramp.dirX * ramp.run, lipZ = ramp.footZ + ramp.dirZ * ramp.run;
  // Across the ramp: dirZ along x, dirX along z.
  const ax = Math.abs(ramp.dirZ) * half, az = Math.abs(ramp.dirX) * half;
  return {
    x0: Math.min(ramp.footX, lipX) - ax, x1: Math.max(ramp.footX, lipX) + ax,
    z0: Math.min(ramp.footZ, lipZ) - az, z1: Math.max(ramp.footZ, lipZ) + az,
    base: ramp.base / CELL_SIZE,
    top: FOOT_Y + STUNT_RAMP_RISE,
    walkable: true,
    slope: { low: FOOT_Y, dirX: ramp.dirX, dirZ: ramp.dirZ },
  };
}

/** One mesh of wedges with vertex colours: a steel deck with yellow edges, red and white sides. */
export function stuntRampGeometry(ramps: readonly StuntRamp[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const half = STUNT_RAMP_WIDTH / 2;
  for (const ramp of ramps) {
    // A point `s` cells up the ramp and `t` across it, at world height `y`.
    const at = (s: number, t: number, y: number): [number, number, number] => [
      (ramp.footX + ramp.dirX * s - ramp.dirZ * t) * CELL_SIZE, y, (ramp.footZ + ramp.dirZ * s + ramp.dirX * t) * CELL_SIZE,
    ];
    const deckY = (s: number) => ramp.base + (FOOT_Y + STUNT_RAMP_RISE * s / ramp.run) * CELL_SIZE;
    const quad = (a: number[], b: number[], c: number[], d: number[], hex: number) => {
      color.setHex(hex);
      for (const p of [a, b, c, a, c, d]) {
        positions.push(...p);
        colors.push(color.r, color.g, color.b);
      }
    };
    const strips: Array<[number, number, number]> = [[-half, -half + 0.05, EDGE], [-half + 0.05, half - 0.05, DECK], [half - 0.05, half, EDGE]];
    for (let i = 0; i < BANDS; i++) {
      const s0 = ramp.run * i / BANDS, s1 = ramp.run * (i + 1) / BANDS;
      for (const [t0, t1, hex] of strips) quad(at(s0, t0, deckY(s0)), at(s1, t0, deckY(s1)), at(s1, t1, deckY(s1)), at(s0, t1, deckY(s0)), hex);
      for (const t of [-half, half]) {
        quad(at(s0, t, ramp.bottom), at(s1, t, ramp.bottom), at(s1, t, deckY(s1)), at(s0, t, deckY(s0)), i % 2 ? WHITE : RED);
      }
    }
    quad(at(ramp.run, -half, ramp.bottom), at(ramp.run, half, ramp.bottom), at(ramp.run, half, deckY(ramp.run)), at(ramp.run, -half, deckY(ramp.run)), BACK);
    quad(at(0, -half, ramp.bottom), at(0, half, ramp.bottom), at(0, half, deckY(0)), at(0, -half, deckY(0)), BACK);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The ramps as one mesh. */
export function stuntRampMesh(ramps: readonly StuntRamp[]): THREE.Mesh {
  const mesh = new THREE.Mesh(
    stuntRampGeometry(ramps),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
  );
  mesh.name = 'stunt-ramps';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
