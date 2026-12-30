import * as THREE from 'three';
import {
  CELL_SIZE, layoutCityWalls,
  type CityWallCell, type CityWallGate, type CityWallStyle, type Heading, type PlacedBuilding,
} from '@cityzen/shared';
import { groundAt } from './ground.js';
import type { Obstacle } from './explore/ObstacleMap.js';

/** Sizes are in cells. */
interface WallLook {
  wall: number;
  trim: number;
  /** Half the thickness of the wall at its top, and how much further out it stands at its foot. */
  half: number;
  batter: number;
  height: number;
  towerHalf: number;
  towerHeight: number;
}

const LOOKS: Record<CityWallStyle, WallLook> = {
  stone: { wall: 0xa59c8a, trim: 0x8b8272, half: 0.13, batter: 0.02, height: 0.62, towerHalf: 0.25, towerHeight: 0.86 },
  mudbrick: { wall: 0xc2a074, trim: 0xa98659, half: 0.14, batter: 0.06, height: 0.56, towerHalf: 0.24, towerHeight: 0.74 },
  timber: { wall: 0x7a5a3a, trim: 0x5d4329, half: 0.05, batter: 0, height: 0.46, towerHalf: 0.2, towerHeight: 0.78 },
};

/** Clear height under a gate: over 5 m, for the tallest cart or bus. */
export const GATE_CLEARANCE = 0.46;
const PARAPET = 0.09;
/** How far walls go down into the ground, so none shows daylight under it on a slope. */
const FOOTING = 0.25;
const ARMS: Record<Heading, readonly [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

/** Collects boxes and stakes as one mesh; heights are above the ground at each corner. */
class WallMesh {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];
  private readonly color = new THREE.Color();

  private quad(...corners: Array<readonly [number, number, number]>): void {
    const [a, b, c, d] = corners;
    for (const [x, y, z] of d ? [a, b, c, a, c, d] : [a, b, c]) {
      this.positions.push(x * CELL_SIZE, groundAt(x, z) + y * CELL_SIZE, z * CELL_SIZE);
      this.colors.push(this.color.r, this.color.g, this.color.b);
    }
  }

  /** A box, `batter` wider all round at its foot. */
  box(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, color: number, batter = 0): void {
    this.color.setHex(color);
    const [X0, X1, Z0, Z1] = [x0 - batter, x1 + batter, z0 - batter, z1 + batter];
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    this.quad([X0, y0, Z0], [X1, y0, Z0], [X1, y0, Z1], [X0, y0, Z1]);
    this.quad([X0, y0, Z1], [X1, y0, Z1], [x1, y1, z1], [x0, y1, z1]);
    this.quad([X1, y0, Z0], [X0, y0, Z0], [x0, y1, z0], [x1, y1, z0]);
    this.quad([X1, y0, Z1], [X1, y0, Z0], [x1, y1, z0], [x1, y1, z1]);
    this.quad([X0, y0, Z0], [X0, y0, Z1], [x0, y1, z1], [x0, y1, z0]);
  }

  /** A sharpened post. */
  stake(x: number, z: number, r: number, height: number, color: number): void {
    this.color.setHex(color);
    const ring = Array.from({ length: 6 }, (_, i) => [x + r * Math.cos(i * Math.PI / 3), z - r * Math.sin(i * Math.PI / 3)] as const);
    const shoulder = height - r * 1.8;
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % 6];
      this.quad([ax, -FOOTING, az], [bx, -FOOTING, bz], [bx, shoulder, bz], [ax, shoulder, az]);
      this.quad([ax, shoulder, az], [bx, shoulder, bz], [x, height, z]);
    });
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** A box laid along a wall: from `a0` to `a1` along it and `c0` to `c1` across, about the point (x, z). */
function along(mesh: WallMesh, axis: 'x' | 'z', x: number, z: number, a0: number, a1: number, c0: number, c1: number,
  y0: number, y1: number, color: number): void {
  if (axis === 'x') mesh.box(x + a0, x + a1, z + c0, z + c1, y0, y1, color);
  else mesh.box(x + c0, x + c1, z + a0, z + a1, y0, y1, color);
}

function addMerlons(mesh: WallMesh, axis: 'x' | 'z', x: number, z: number, a0: number, a1: number, half: number, y: number, color: number): void {
  const count = Math.max(2, Math.round((a1 - a0) / 0.17));
  const pitch = (a1 - a0) / count;
  for (const side of [-1, 1]) {
    const c0 = side < 0 ? -half : half - 0.04;
    for (let i = 0; i < count; i++) {
      const a = a0 + (i + 0.22) * pitch;
      along(mesh, axis, x, z, a, a + pitch * 0.56, c0, c0 + 0.04, y, y + PARAPET, color);
    }
  }
}

function addCell(mesh: WallMesh, cell: CityWallCell, style: CityWallStyle): void {
  const look = LOOKS[style];
  const x = cell.x + 0.5, z = cell.z + 0.5;
  for (const arm of cell.arms) {
    const [dx, dz] = ARMS[arm];
    const axis = dx ? 'x' : 'z';
    const [a0, a1] = dx + dz > 0 ? [0, 0.5] : [-0.5, 0];
    if (style === 'timber') {
      for (let i = 0; i < 5; i++) {
        const a = a0 + (i + 0.5) * 0.1;
        mesh.stake(x + (dx ? a : 0), z + (dz ? a : 0), 0.05, look.height + ((i * 7 + cell.x * 3 + cell.z * 5) % 4) * 0.012, look.wall);
      }
      // The rail that ties the stakes, and the walkway behind the points.
      along(mesh, axis, x, z, a0, a1, -0.075, 0.075, look.height * 0.62, look.height * 0.7, look.trim);
      continue;
    }
    // The foot leans out across the wall only, so cells meet flush.
    const { half, batter, height } = look;
    const [bx, bz] = dx ? [0, 1] : [1, 0];
    along(mesh, axis, x, z, a0, a1, -half, half, -FOOTING, height, look.wall);
    if (batter) {
      mesh.box(...(dx ? [x + a0, x + a1] as const : [x - half - batter * bx, x + half + batter * bx] as const),
        ...(dx ? [z - half - batter * bz, z + half + batter * bz] as const : [z + a0, z + a1] as const),
        -FOOTING, height * 0.3, look.trim);
    }
    addMerlons(mesh, axis, x, z, a0, a1, half, height, look.wall);
  }
  if (!cell.tower) return;
  const { towerHalf: t, towerHeight: h } = look;
  if (style === 'timber') {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh.stake(x + sx * t, z + sz * t, 0.035, h + 0.12, look.trim);
    mesh.box(x - t - 0.03, x + t + 0.03, z - t - 0.03, z + t + 0.03, h - 0.14, h - 0.1, look.trim);
    for (const axis of ['x', 'z'] as const) for (const c of [-t, t]) {
      along(mesh, axis, x, z, -t, t, c - 0.015, c + 0.015, h - 0.1, h, look.wall);
    }
    return;
  }
  mesh.box(x - t, x + t, z - t, z + t, -FOOTING, h, look.wall, look.batter);
  mesh.box(x - t - 0.015, x + t + 0.015, z - t - 0.015, z + t + 0.015, h, h + 0.035, look.trim);
  addMerlons(mesh, 'x', x, z, -t, t, t, h + 0.035, look.wall);
  addMerlons(mesh, 'z', x, z, -t, t, t, h + 0.035, look.wall);
}

/** The middle of a gate, in cells. */
function gateCenter({ x, z, axis, span }: CityWallGate): [number, number] {
  return axis === 'x' ? [x + span / 2, z + 0.5] : [x + 0.5, z + span / 2];
}

function addGate(mesh: WallMesh, gate: CityWallGate, style: CityWallStyle): void {
  const look = LOOKS[style];
  const [x, z] = gateCenter(gate);
  const half = Math.max(look.half, 0.09);
  const top = Math.max(look.height, GATE_CLEARANCE + 0.14);
  // A palisade is too low and thin to carry the walkway over the road: it stands on posts of its own.
  if (style === 'timber') {
    for (const end of [-1, 1]) for (const side of [-1, 1]) {
      const a = end * (gate.span / 2 + 0.03), c = side * half;
      mesh.stake(x + (gate.axis === 'x' ? a : c), z + (gate.axis === 'x' ? c : a), 0.045, top + 0.2, look.trim);
    }
  }
  // Cut at every cell, so the deck follows the ground as the wall does.
  for (let i = 0; i < gate.span; i++) {
    const a = i - gate.span / 2;
    along(mesh, gate.axis, x, z, a, a + 1, -half, half, GATE_CLEARANCE, top, look.wall);
    along(mesh, gate.axis, x, z, a, a + 1, -half - 0.015, half + 0.015, GATE_CLEARANCE, GATE_CLEARANCE + 0.035, look.trim);
    addMerlons(mesh, gate.axis, x, z, a, a + 1, half, top, look.wall);
  }
}

function wallMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
}

/** One cell of wall about the origin, for the ghost under the pointer and the gallery. */
export function createCityWallTile(style: CityWallStyle, arms: readonly Heading[] = ['E', 'W'], tower = false): THREE.Group {
  const mesh = new WallMesh();
  addCell(mesh, { x: 0, z: 0, arms: [...arms], tower }, style);
  const geometry = mesh.geometry();
  geometry.translate(-0.5 * CELL_SIZE, -groundAt(0.5, 0.5), -0.5 * CELL_SIZE);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, wallMaterial()));
  return group;
}

/** A town's walls, towers and gates, drawn as one mesh that follows the ground. */
export class CityWalls {
  readonly group = new THREE.Group();
  private readonly material = wallMaterial();
  private mesh: THREE.Mesh | null = null;
  private obstacles: Obstacle[] = [];

  constructor() {
    this.group.name = 'city-walls';
  }

  rebuild(buildings: readonly PlacedBuilding[], style: CityWallStyle = 'stone'): void {
    this.clear();
    const { cells, gates } = layoutCityWalls(buildings);
    if (!cells.length) return;
    const mesh = new WallMesh();
    for (const cell of cells) addCell(mesh, cell, style);
    for (const gate of gates) addGate(mesh, gate, style);
    this.mesh = new THREE.Mesh(mesh.geometry(), this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.obstacles = [...cells.flatMap(cell => cellObstacles(cell, style)), ...gates.map(gate => gateObstacle(gate, style))];
  }

  /** What stops people and vehicles. The way through a gate is open. */
  getObstacles(): readonly Obstacle[] {
    return this.obstacles;
  }

  /** Fades the walls while an underground layer is open. */
  setOpacity(opacity: number): void {
    const translucent = opacity < 0.99;
    if (this.material.transparent !== translucent) this.material.needsUpdate = true;
    this.material.transparent = translucent;
    this.material.opacity = opacity;
    this.material.depthWrite = !translucent;
  }

  clear(): void {
    this.mesh?.geometry.dispose();
    this.mesh?.removeFromParent();
    this.mesh = null;
    this.obstacles = [];
  }
}

function cellObstacles(cell: CityWallCell, style: CityWallStyle): Obstacle[] {
  const look = LOOKS[style];
  const x = cell.x + 0.5, z = cell.z + 0.5;
  const base = groundAt(x, z) / CELL_SIZE;
  const half = look.half + look.batter;
  const boxes: Obstacle[] = cell.arms.map(arm => {
    const [dx, dz] = ARMS[arm];
    return {
      x0: x + (dx ? Math.min(0, dx / 2) : -half), x1: x + (dx ? Math.max(0, dx / 2) : half),
      z0: z + (dz ? Math.min(0, dz / 2) : -half), z1: z + (dz ? Math.max(0, dz / 2) : half),
      top: look.height + PARAPET, base,
    };
  });
  if (cell.tower) {
    const t = look.towerHalf + look.batter;
    boxes.push({ x0: x - t, x1: x + t, z0: z - t, z1: z + t, top: look.towerHeight + PARAPET, base });
  }
  return boxes;
}

function gateObstacle(gate: CityWallGate, style: CityWallStyle): Obstacle {
  const look = LOOKS[style];
  const [x, z] = gateCenter(gate);
  const half = Math.max(look.half, 0.09);
  const [w, d] = gate.axis === 'x' ? [gate.span / 2, half] : [half, gate.span / 2];
  const base = groundAt(x, z) / CELL_SIZE;
  return {
    x0: x - w, x1: x + w, z0: z - d, z1: z + d, base, bottom: base + GATE_CLEARANCE,
    top: Math.max(look.height, GATE_CLEARANCE + 0.14) + PARAPET,
  };
}
