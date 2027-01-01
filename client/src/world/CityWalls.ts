import * as THREE from 'three';
import {
  CELL_SIZE, layoutCityWalls,
  type CityWallCell, type CityWallGate, type CityWallStyle, type Heading, type PlacedBuilding,
} from '@cityzen/shared';
import { groundAt } from './ground.js';
import type { Obstacle } from './explore/ObstacleMap.js';
import type { WallKit, WallPiece } from './WallKit.js';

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

/** Collects an era's modelled pieces as one mesh for each of their materials. */
class KitMesh {
  private readonly parts = new Map<THREE.Material, { positions: number[]; normals: number[]; uvs: number[]; index: number[] }>();

  /** Sets a piece down at (x, z), in cells, its +x turned to +z for a wall along z; or the other way round, if `back`. */
  add({ geometry, material }: WallPiece, axis: 'x' | 'z', x: number, z: number, back = false): void {
    let part = this.parts.get(material);
    if (!part) this.parts.set(material, part = { positions: [], normals: [], uvs: [], index: [] });
    const { position, normal, uv } = geometry.attributes, first = part.positions.length / 3;
    const turned = axis === 'z', way = back ? -1 : 1;
    for (let i = 0; i < position.count; i++) {
      const px = way * position.getX(i), pz = way * position.getZ(i), nx = way * normal.getX(i), nz = way * normal.getZ(i);
      const wx = x + (turned ? -pz : px), wz = z + (turned ? px : pz);
      part.positions.push(wx * CELL_SIZE, groundAt(wx, wz) + position.getY(i) * CELL_SIZE, wz * CELL_SIZE);
      part.normals.push(turned ? -nz : nx, normal.getY(i), turned ? nx : nz);
      part.uvs.push(uv.getX(i), uv.getY(i));
    }
    const index = geometry.index!;
    for (let i = 0; i < index.count; i++) part.index.push(first + index.getX(i));
  }

  /** The half cell of wall, or of its top alone, that start at (x, z). */
  half(row: readonly WallPiece[], axis: 'x' | 'z', x: number, z: number): void {
    const n = row.length, at = Math.round((axis === 'x' ? x : z) * 2);
    this.add(row[(at % n + n) % n], axis, x, z);
  }

  /** Each mesh has a material of its own, which shares the kit's pictures. */
  meshes(): THREE.Mesh[] {
    return [...this.parts].map(([material, { positions, normals, uvs, index }]) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setIndex(index);
      return new THREE.Mesh(geometry, material.clone());
    });
  }
}

/** The era's own gate, where it goes: it is made for one cell of road, and some eras have none. */
const modelledGate = (kit: WallKit, gate: CityWallGate): WallPiece | null => gate.span === 1 ? kit.gate : null;

/** The cells beside modelled gates, when those reach over their middles; the value is the axis the gate lies along. */
function gateSides(kit: WallKit, gates: readonly CityWallGate[]): Map<string, 'x' | 'z'> {
  const sides = new Map<string, 'x' | 'z'>();
  if (!kit.gate || kit.gate.box.max.x < 1) return sides;
  for (const { x, z, axis } of gates.filter(gate => modelledGate(kit, gate))) {
    const [dx, dz] = axis === 'x' ? [1, 0] : [0, 1];
    sides.set(`${x - dx},${z - dz}`, axis).set(`${x + dx},${z + dz}`, axis);
  }
  return sides;
}

/** Whether the gate's own end stands in for the tower here, as it does unless the wall turns. */
function gateIsTower(cell: CityWallCell, sides: ReadonlyMap<string, 'x' | 'z'>): boolean {
  const axis = sides.get(`${cell.x},${cell.z}`);
  return axis !== undefined && cell.arms.every(arm => (ARMS[arm][0] ? 'x' : 'z') === axis);
}

function addKitCell(mesh: KitMesh, kit: WallKit, cell: CityWallCell, tower: boolean): void {
  const x = cell.x + 0.5, z = cell.z + 0.5;
  for (const arm of cell.arms) {
    const [dx, dz] = ARMS[arm];
    mesh.half(kit.wall, dx ? 'x' : 'z', x + Math.min(0, dx / 2), z + Math.min(0, dz / 2));
  }
  if (tower) mesh.add(kit.tower, 'x', x, z);
}

/** Whether a gate has to be turned round to face out of town, which is away from the middle of the walls. */
function gateFacesBack({ x, z, axis }: CityWallGate, cells: readonly CityWallCell[]): boolean {
  const across = axis === 'x' ? 'z' : 'x', sum = cells.reduce((n, cell) => n + cell[across], 0);
  // A gate along x faces +z as it is made, and one along z then faces -x.
  const beyond = (axis === 'x' ? z : x) - sum / cells.length;
  return axis === 'x' ? beyond < 0 : beyond > 0;
}

function addKitGate(mesh: KitMesh, kit: WallKit, gate: CityWallGate, back: boolean): void {
  const [x, z] = gateCenter(gate);
  const model = modelledGate(kit, gate);
  if (model) return mesh.add(model, gate.axis, x, z, back);
  for (let i = 0; i < gate.span * 2; i++) {
    const a = (i - gate.span) / 2;
    mesh.half(kit.deck, gate.axis, x + (gate.axis === 'x' ? a : 0), z + (gate.axis === 'z' ? a : 0));
  }
}

function wallMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
}

/** One cell of wall about the origin, for the ghost under the pointer and the gallery. */
export function createCityWallTile(style: CityWallStyle, arms: readonly Heading[] = ['E', 'W'], tower = false,
  kit: WallKit | null = null): THREE.Group {
  const cell: CityWallCell = { x: 0, z: 0, arms: [...arms], tower };
  if (kit) {
    const mesh = new KitMesh(), group = new THREE.Group();
    addKitCell(mesh, kit, cell, tower);
    for (const part of mesh.meshes()) {
      part.geometry.translate(-0.5 * CELL_SIZE, -groundAt(0.5, 0.5), -0.5 * CELL_SIZE);
      group.add(part);
    }
    return group;
  }
  const mesh = new WallMesh();
  addCell(mesh, cell, style);
  const geometry = mesh.geometry();
  geometry.translate(-0.5 * CELL_SIZE, -groundAt(0.5, 0.5), -0.5 * CELL_SIZE);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, wallMaterial()));
  return group;
}

/** A town's walls, towers and gates, drawn as one mesh for each material that follows the ground. */
export class CityWalls {
  readonly group = new THREE.Group();
  /** The era's models that the walls are drawn with, if any. */
  kit: WallKit | null = null;
  private opacity = 1;
  private obstacles: Obstacle[] = [];

  constructor() {
    this.group.name = 'city-walls';
  }

  rebuild(buildings: readonly PlacedBuilding[], style: CityWallStyle = 'stone', kit: WallKit | null = null): void {
    this.clear();
    this.kit = kit;
    const { cells, gates } = layoutCityWalls(buildings);
    if (!cells.length) return;
    if (kit) {
      const mesh = new KitMesh(), sides = gateSides(kit, gates);
      const towers = cells.map(cell => cell.tower && !gateIsTower(cell, sides));
      cells.forEach((cell, i) => addKitCell(mesh, kit, cell, towers[i]));
      for (const gate of gates) addKitGate(mesh, kit, gate, gateFacesBack(gate, cells));
      this.show(mesh.meshes());
      this.obstacles = [...cells.flatMap((cell, i) => kitCellObstacles(kit, cell, towers[i])), ...gates.flatMap(gate => kitGateObstacles(kit, gate, gateFacesBack(gate, cells)))];
      return;
    }
    const mesh = new WallMesh();
    for (const cell of cells) addCell(mesh, cell, style);
    for (const gate of gates) addGate(mesh, gate, style);
    this.show([new THREE.Mesh(mesh.geometry(), wallMaterial())]);
    this.obstacles = [...cells.flatMap(cell => cellObstacles(cell, style)), ...gates.map(gate => gateObstacle(gate, style))];
  }

  private show(meshes: THREE.Mesh[]): void {
    for (const mesh of meshes) {
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.setOpacity(this.opacity);
  }

  /** What stops people and vehicles. The way through a gate is open. */
  getObstacles(): readonly Obstacle[] {
    return this.obstacles;
  }

  /** Fades the walls while an underground layer is open. */
  setOpacity(opacity: number): void {
    this.opacity = opacity;
    const translucent = opacity < 0.99;
    for (const { material } of this.group.children as Array<THREE.Mesh<THREE.BufferGeometry, THREE.Material>>) {
      if (material.transparent !== translucent) material.needsUpdate = true;
      material.transparent = translucent;
      material.opacity = opacity;
      material.depthWrite = !translucent;
    }
  }

  clear(): void {
    for (const mesh of [...this.group.children] as Array<THREE.Mesh<THREE.BufferGeometry, THREE.Material>>) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.removeFromParent();
    }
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

/** How far a piece reaches from the middle of the wall. */
const halfDepth = ({ box }: WallPiece) => Math.max(box.max.z, -box.min.z);

function kitCellObstacles(kit: WallKit, cell: CityWallCell, tower: boolean): Obstacle[] {
  const x = cell.x + 0.5, z = cell.z + 0.5, base = groundAt(x, z) / CELL_SIZE;
  const [wall] = kit.wall, half = halfDepth(wall);
  const boxes: Obstacle[] = cell.arms.map(arm => {
    const [dx, dz] = ARMS[arm];
    return {
      x0: x + (dx ? Math.min(0, dx / 2) : -half), x1: x + (dx ? Math.max(0, dx / 2) : half),
      z0: z + (dz ? Math.min(0, dz / 2) : -half), z1: z + (dz ? Math.max(0, dz / 2) : half),
      top: wall.box.max.y, base,
    };
  });
  if (tower) {
    const { box } = kit.tower;
    boxes.push({ x0: x + box.min.x, x1: x + box.max.x, z0: z + box.min.z, z1: z + box.max.z, top: box.max.y, base });
  }
  return boxes;
}

/** Half the width of a modelled gate's way through, which takes in the pavements. */
const GATE_OPENING = 0.42;

function kitGateObstacles(kit: WallKit, gate: CityWallGate, back: boolean): Obstacle[] {
  const [x, z] = gateCenter(gate), base = groundAt(x, z) / CELL_SIZE;
  const model = modelledGate(kit, gate), piece = model ?? kit.deck[0], top = piece.box.max.y;
  // Across the wall, from behind the piece to before it; before is +z, or -x when it lies along z.
  const front = (gate.axis === 'x') !== back, { min, max } = piece.box;
  const [c0, c1] = front ? [min.z, max.z] : [-max.z, -min.z];
  const box = (a0: number, a1: number, more: Pick<Obstacle, 'bottom'> = {}): Obstacle => ({
    ...(gate.axis === 'x' ? { x0: x + a0, x1: x + a1, z0: z + c0, z1: z + c1 } : { x0: x + c0, x1: x + c1, z0: z + a0, z1: z + a1 }),
    top, base, ...more,
  });
  const over = { bottom: base + GATE_CLEARANCE };
  if (!model) return [box(-gate.span / 2, gate.span / 2, over)];
  return [box(min.x, -GATE_OPENING), box(-GATE_OPENING, GATE_OPENING, over), box(GATE_OPENING, max.x)];
}
