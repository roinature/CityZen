import * as THREE from 'three';
import { PASCAL_MATERIAL_COLORS } from './PascalMaterialColors.js';
import type { InteriorBox } from './InteriorPlans.js';

type Point = readonly [number, number];

interface SceneNode {
  id: string;
  type: string;
  parentId?: string | null;
  visible?: boolean;
  level?: number;
  name?: string;
  children?: string[];
  baseElevation?: number;
  start?: readonly number[];
  end?: readonly number[];
  height?: number;
  thickness?: number;
  curveOffset?: number;
  wallType?: string;
  position?: readonly number[];
  width?: number;
  depth?: number;
  rotation?: number | readonly number[];
  pitch?: number;
  overhang?: number;
  roofType?: string;
  roofSystem?: string;
  slots?: Record<string, string>;
  frontSide?: string;
  backSide?: string;
  topMaterialPreset?: string;
  exteriorMaterialPreset?: string;
  interiorMaterialPreset?: string;
  materialPreset?: string;
  material?: PascalMaterial;
  asset?: {
    id?: string;
    name?: string;
    src?: string;
    dimensions?: readonly number[];
    attachTo?: string;
    offset?: readonly number[];
    rotation?: readonly number[];
    scale?: readonly number[];
  };
  scale?: readonly number[];
  side?: string;
  justification?: string;
}

interface PascalMaterial {
  properties?: { color?: string };
}

export interface PascalScene {
  nodes: Record<string, SceneNode>;
  rootNodeIds: readonly string[];
  materials?: Record<string, { material?: PascalMaterial }>;
}

export interface InteriorWall extends InteriorBox {
  h?: number;
  y?: number;
  color?: number;
}

export interface InteriorOpening {
  x: number;
  y: number;
  w: number;
  h: number;
  color?: number;
}

export interface PascalInterior {
  id: string;
  name: string;
  elevation: number;
  centerX: number;
  frontZ: number;
  halfWidth: number;
  back: number;
  height: number;
  walls: InteriorWall[];
  door?: InteriorOpening;
  frontWindows: InteriorOpening[];
  backWindows: InteriorOpening[];
  facades: PascalFacade[];
  /** The floor inside the exterior walls: one rectangle, or several for L, U and other shapes. */
  outline: Array<{ x0: number; x1: number; z0: number; z1: number }>;
  items: PascalItem[];
}

export type Vec3 = [number, number, number];

/** A piece Pascal placed on a floor, wall, ceiling or another piece, in the floor's cells. */
export interface PascalItem {
  assetId?: string;
  name: string;
  /** Pascal's model path, such as `/items/kettle/model.glb`. */
  src?: string;
  /** What holds it up: only floor pieces stand in the player's way. */
  mount: 'floor' | 'wall' | 'ceiling' | 'surface';
  /** The item's origin: the middle of its base. */
  x: number;
  y: number;
  z: number;
  /** Its scaled bounding box, for the placeholder and collision. */
  w: number;
  h: number;
  d: number;
  /** Turn about the vertical axis, for its footprint. */
  yaw: number;
  /** The full turn, in the floor's axes, as a quaternion (x, y, z, w). */
  quaternion: [number, number, number, number];
  /** Pascal's own scale for the item, then the model's offset, turn and scale within it, in metres. */
  scale: Vec3;
  model: { offset: Vec3; rotation: Vec3; scale: Vec3 };
}

export interface BuildingTarget {
  id: string;
  key: string;
  cottage: boolean;
  initialFloors?: number;
  template?: 'juniper-court';
  name?: string;
  office?: boolean;
}

export interface PascalBuilding {
  ground: PascalInterior & { door: InteriorOpening };
  floors: PascalInterior[];
  roofs: PascalRoof[];
}

interface PascalFacade {
  side: 'front' | 'back' | 'left' | 'right';
  /** Offset from the floor's centre along the side's axis: z for front and back, x for the others. */
  at: number;
  /** Middle of the wall along its length, from the floor's centre, and that length. */
  center: number;
  length: number;
  h: number;
  color?: number;
  interiorColor?: number;
  openings: Array<InteriorOpening & { type: 'window' | 'door' }>;
}

interface PascalRoof {
  kind: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  angle: number;
  pitch: number;
  overhang: number;
  color?: number;
}

export const METRES_PER_CELL = 8;
export const INTERIOR_FRONT = 0.7;
const EPSILON = 0.001;
const colourValue = (value?: string): number | undefined => value && /^#[0-9a-f]{6}$/i.test(value)
  ? Number.parseInt(value.slice(1), 16) : undefined;
const near = (a: number, b: number) => Math.abs(a - b) < EPSILON;
const point = (value: readonly number[] | undefined): Point => {
  if (value?.length !== 2 || !value.every(Number.isFinite)) throw new Error('Expected a Pascal wall endpoint');
  return [value[0], value[1]];
};

function opening(node: SceneNode, length: number) {
  const [offset, centerY] = node.position ?? [];
  const w = node.width ?? 0;
  const h = node.height ?? 0;
  if (![offset, centerY, w, h].every(Number.isFinite) || w <= 0 || h <= 0
    || offset - w / 2 < -EPSILON || offset + w / 2 > length + EPSILON) {
    throw new Error('Invalid Pascal wall opening');
  }
  return { offset, w, h, y: centerY - h / 2 };
}

/** Converts each enclosed storey in Pascal's building-local coordinates. */
export function readPascalBuilding(scene: PascalScene): PascalBuilding {
  const nodes = Object.values(scene.nodes).filter(node => node.visible !== false);
  const levels = nodes.filter(node => node.type === 'level')
    .sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
  const groundLevel = levels.find(level => level.level === 0);
  if (!groundLevel || levels.filter(level => level.level === 0).length !== 1
    || levels.some(level => level.parentId !== groundLevel.parentId)) {
    throw new Error('Use one building with one ground floor');
  }
  const bases = new Map<string, number>();
  let stack = 0;
  for (const level of levels) {
    const offset = level.baseElevation ?? 0;
    const height = level.height ?? 3;
    if (!Number.isFinite(offset) || !Number.isFinite(height) || height <= 0) throw new Error('Invalid storey height');
    stack += offset;
    bases.set(level.id, stack);
    stack += height;
  }
  const groundBase = bases.get(groundLevel.id)!;
  const occupied = levels.filter(level => nodes.some(node => node.type === 'wall' && node.parentId === level.id));
  if (occupied.length > 24 || occupied.some(level => (level.level ?? 0) < 0)) {
    throw new Error('Use up to 24 above-ground storeys');
  }
  const floors = occupied.map(level =>
    readFloor(scene, nodes, level, (bases.get(level.id)! - groundBase) / METRES_PER_CELL));
  const entry = floors.find(floor => floor.id === groundLevel.id);
  if (!entry?.door || !near(entry.door.y, 0) || entry.door.w < 0.08) {
    throw new Error('Keep a ground-level entrance on the +Z wall');
  }
  for (let i = 1; i < floors.length; i++) {
    if (floors[i].elevation <= floors[i - 1].elevation) throw new Error('Storeys must rise above the floor below');
  }
  const ground = { ...entry, door: entry.door };
  const roofs = readRoofs(scene, nodes, bases, groundBase, floors);
  return { ground, floors, roofs };
}

/** The built-in interiors use only the ground floor of their templates. */
export function readPascalInterior(scene: PascalScene): PascalInterior {
  return readPascalBuilding(scene).ground;
}

function readColor(scene: PascalScene, node: SceneNode, slot?: string, preset?: string) {
  const ref = (slot && node.slots?.[slot]) || preset || node.materialPreset;
  const material = ref?.startsWith('scene:') ? scene.materials?.[ref.slice(6)]?.material : node.material;
  const libraryId = ref?.replace(/^library:/, '');
  return colourValue(material?.properties?.color) ?? colourValue(ref)
    ?? (libraryId ? colourValue(PASCAL_MATERIAL_COLORS[libraryId]) : undefined);
}

interface Run {
  start: Point;
  end: Point;
  across: boolean;
}

type Side = PascalFacade['side'];

/**
 * Finds the inside of a floor drawn with axis-aligned walls, by flooding in from
 * beyond them. Returns the inside as rectangles, and which walls face outward.
 */
function readOutline<W extends Run>(walls: readonly W[]) {
  const unique = (values: number[]) => values.sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > EPSILON);
  const xs = unique(walls.flatMap(w => [w.start[0], w.end[0]]));
  const zs = unique(walls.flatMap(w => [w.start[1], w.end[1]]));
  const columns = xs.length - 1, rows = zs.length - 1;
  /** The wall along a grid edge: `line` is its fixed coordinate, `step` the gap it spans. */
  const wallAt = (across: boolean, line: number, step: number) => {
    const fixed = across ? zs[line] : xs[line];
    const span = across ? xs : zs;
    const middle = (span[step] + span[step + 1]) / 2;
    const along = across ? 0 : 1;
    return walls.find(w => w.across === across && near(w.start[across ? 1 : 0], fixed)
      && middle > Math.min(w.start[along], w.end[along]) && middle < Math.max(w.start[along], w.end[along]));
  };
  // Cells are numbered from -1 so that a ring of them surrounds the walls.
  const key = (i: number, k: number) => (i + 1) * (rows + 2) + k + 1;
  const outside = new Set([key(-1, -1)]);
  const queue: Array<[number, number]> = [[-1, -1]];
  for (const [i, k] of queue) {
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nk = k + dk;
      if (ni < -1 || nk < -1 || ni > columns || nk > rows || outside.has(key(ni, nk))) continue;
      const crossesZ = di === 0;
      const line = crossesZ ? Math.max(k, nk) : Math.max(i, ni);
      const step = crossesZ ? i : k;
      if (step >= 0 && step < (crossesZ ? columns : rows) && wallAt(crossesZ, line, step)) continue;
      outside.add(key(ni, nk));
      queue.push([ni, nk]);
    }
  }
  const inside = (i: number, k: number) => i >= 0 && k >= 0 && i < columns && k < rows && !outside.has(key(i, k));
  const all: Array<[number, number]> = [];
  for (let k = 0; k < rows; k++) for (let i = 0; i < columns; i++) if (inside(i, k)) all.push([i, k]);
  const open = () => new Error('Expected a closed Pascal exterior');
  if (!all.length) throw open();
  const joined = new Set([key(...all[0])]);
  const reach: Array<[number, number]> = [all[0]];
  for (const [i, k] of reach) {
    for (const [ni, nk] of [[i + 1, k], [i - 1, k], [i, k + 1], [i, k - 1]]) {
      if (!inside(ni, nk) || joined.has(key(ni, nk))) continue;
      joined.add(key(ni, nk));
      reach.push([ni, nk]);
    }
  }
  if (joined.size !== all.length) throw new Error('Use one connected floor outline');

  const shell = new Map<W, Side>();
  const partitions = new Set<W>();
  for (const across of [true, false]) {
    for (let line = 0; line < (across ? zs : xs).length; line++) {
      for (let step = 0; step < (across ? columns : rows); step++) {
        const wall = wallAt(across, line, step);
        if (!wall) continue;
        const before = across ? inside(step, line - 1) : inside(line - 1, step);
        const after = across ? inside(step, line) : inside(line, step);
        if (!before && !after) throw open();
        if (before && after) partitions.add(wall);
        else shell.set(wall, across ? before ? 'front' : 'back' : before ? 'right' : 'left');
      }
    }
  }
  if ([...shell.keys()].some(wall => partitions.has(wall))) {
    throw new Error('Split walls where they leave the exterior outline');
  }

  // Merge cells along x, then stack rows that span the same width.
  const cells: Array<{ x0: number; x1: number; z0: number; z1: number }> = [];
  for (let k = 0; k < rows; k++) {
    for (let i = 0; i < columns; i++) {
      if (!inside(i, k) || inside(i - 1, k)) continue;
      let end = i;
      while (inside(end + 1, k)) end++;
      const below = cells.find(r => r.x0 === xs[i] && r.x1 === xs[end + 1] && r.z1 === zs[k]);
      if (below) below.z1 = zs[k + 1];
      else cells.push({ x0: xs[i], x1: xs[end + 1], z0: zs[k], z1: zs[k + 1] });
    }
  }
  return { cells, shell };
}

function readFloor(scene: PascalScene, nodes: SceneNode[], level: SceneNode, elevation: number): PascalInterior {
  const color = (node: SceneNode, slot?: string, preset?: string) => readColor(scene, node, slot, preset);
  const walls = nodes.filter(node => node.type === 'wall' && node.parentId === level.id).map(node => {
    const start = point(node.start);
    const end = point(node.end);
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const height = node.height ?? 2.72;
    const thickness = node.thickness ?? 0.2;
    const across = near(start[1], end[1]);
    if (length < EPSILON || (!across && !near(start[0], end[0])) || node.curveOffset
      || (node.wallType && node.wallType !== 'standard')
      || !Number.isFinite(height) || height <= 0 || !Number.isFinite(thickness) || thickness <= 0) {
      throw new Error('Expected straight, axis-aligned Pascal walls');
    }
    return { node, start, end, length, height, thickness, across };
  });
  const corners = walls.flatMap(wall => [wall.start, wall.end]);
  const minX = Math.min(...corners.map(([x]) => x));
  const maxX = Math.max(...corners.map(([x]) => x));
  const minZ = Math.min(...corners.map(([, z]) => z));
  const maxZ = Math.max(...corners.map(([, z]) => z));
  const dimensions = [maxX - minX, maxZ - minZ];
  if (dimensions.some(size => size < 6 || size > 128)) {
    throw new Error('Use a floor footprint between 6 and 128 metres on each side');
  }
  const { cells, shell } = readOutline(walls);
  const centerX = (minX + maxX) / 2;
  const xCell = (x: number) => (x - centerX) / METRES_PER_CELL;
  const zCell = (z: number) => (z - maxZ) / METRES_PER_CELL + INTERIOR_FRONT;
  const hosted = (wallId: string, type: string) => nodes.filter(node => node.type === type && node.parentId === wallId);
  const facadeOpenings = (wall: (typeof walls)[number], type: string): InteriorOpening[] => hosted(wall.node.id, type).map(node => {
    const { offset, w, h, y } = opening(node, wall.length);
    const axis = wall.across ? 0 : 1;
    const sign = Math.sign(wall.end[axis] - wall.start[axis]);
    const measure = wall.start[axis] + sign * offset;
    const x = wall.across ? xCell(measure) : zCell(measure) - (zCell(minZ) + INTERIOR_FRONT) / 2;
    return { x, y: y / METRES_PER_CELL, w: w / METRES_PER_CELL, h: h / METRES_PER_CELL,
      color: (type === 'door' ? color(node, 'panel') ?? color(node, 'leaf') : color(node, 'frame')) };
  });
  const middleZ = (zCell(minZ) + INTERIOR_FRONT) / 2;
  const order = ['front', 'back', 'left', 'right'] as const;
  const faces = [...shell].map(([wall, side]) => {
    const along = wall.across ? 0 : 1;
    const middle = (wall.start[along] + wall.end[along]) / 2;
    return {
      wall, side,
      at: wall.across ? zCell(wall.start[1]) - middleZ : xCell(wall.start[0]),
      center: wall.across ? xCell(middle) : zCell(middle) - middleZ,
    };
  }).sort((a, b) => order.indexOf(a.side) - order.indexOf(b.side)
    // The outermost wall of each side comes first, and speaks for that side.
    || (a.side === 'front' || a.side === 'right' ? b.at - a.at : a.at - b.at));
  const frontage = faces.filter(face => face.side === 'front' && near(face.wall.start[1], maxZ));
  // Prefer the front door closest to the center when a lobby has several entrances.
  const door = frontage.flatMap(face => facadeOpenings(face.wall, 'door'))
    .filter(door => near(door.y, 0) && door.w >= 0.08).sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0];
  const partitions: InteriorWall[] = [];
  for (const wall of walls) {
    if (shell.has(wall)) continue;
    const axis = wall.across ? 0 : 1;
    const sign = Math.sign(wall.end[axis] - wall.start[axis]);
    const add = (start: number, end: number, bottom: number) => {
      const length = (end - start) / METRES_PER_CELL;
      if (length < EPSILON || wall.height - bottom < EPSILON) return;
      const offset = sign * (start + end) / 2;
      const thickness = wall.thickness / METRES_PER_CELL;
      partitions.push({
        x: xCell(wall.start[0] + (wall.across ? offset : 0)),
        z: zCell(wall.start[1] + (wall.across ? 0 : offset)),
        w: wall.across ? length : thickness,
        d: wall.across ? thickness : length,
        y: bottom / METRES_PER_CELL,
        h: (wall.height - bottom) / METRES_PER_CELL,
        color: color(wall.node, 'a') ?? color(wall.node, 'b'),
      });
    };
    const passages = hosted(wall.node.id, 'door').map(node => opening(node, wall.length))
      .sort((a, b) => a.offset - b.offset);
    let end = 0;
    for (const passage of passages) {
      const start = passage.offset - passage.w / 2;
      if (start < end - EPSILON || !near(passage.y, 0) || passage.h > wall.height + EPSILON) {
        throw new Error('Invalid Pascal interior passage');
      }
      add(end, start, 0);
      end = passage.offset + passage.w / 2;
      add(start, end, passage.h);
    }
    add(end, wall.length, 0);
  }
  const facades = faces.map(({ wall, side, at, center }): PascalFacade => {
    const exteriorFace = wall.node.frontSide === 'exterior' ? 'a' : 'b';
    return {
      side, at, center,
      length: wall.length / METRES_PER_CELL,
      h: wall.height / METRES_PER_CELL,
      color: color(wall.node, exteriorFace, wall.node.exteriorMaterialPreset),
      interiorColor: color(wall.node, exteriorFace === 'a' ? 'b' : 'a', wall.node.interiorMaterialPreset),
      openings: [
        ...facadeOpenings(wall, 'window').map(value => ({ ...value, type: 'window' as const })),
        ...facadeOpenings(wall, 'door').map(value => ({ ...value, type: 'door' as const })),
      ],
    };
  });
  const outline = cells.map(r => ({ x0: xCell(r.x0), x1: xCell(r.x1), z0: zCell(r.z0), z1: zCell(r.z1) }));
  const storeyHeight = level.height ?? frontage[0]?.wall.height ?? 2.72;
  const items = nodes.flatMap((node): PascalItem[] => {
    if (node.type !== 'item' || !node.asset?.name) return [];
    const placed = itemFrame(scene, node, level, storeyHeight);
    const scale = vec3(node.scale, [1, 1, 1]);
    const dimensions = vec3(node.asset.dimensions);
    const offset = vec3(node.asset.offset, [0, 0, 0]);
    const rotation = vec3(node.asset.rotation, [0, 0, 0]);
    const modelScale = vec3(node.asset.scale, [1, 1, 1]);
    if (!placed || !scale || !dimensions || !offset || !rotation || !modelScale
      || Math.min(...dimensions, ...scale, ...modelScale) <= 0) return [];
    const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
    placed.matrix.decompose(position, quaternion, new THREE.Vector3());
    const [w, h, d] = dimensions.map((size, axis) => size * scale[axis] / METRES_PER_CELL);
    return [{
      assetId: node.asset.id, name: node.asset.name, src: node.asset.src, mount: placed.mount,
      x: xCell(position.x), y: position.y / METRES_PER_CELL, z: zCell(position.z), w, h, d,
      yaw: new THREE.Euler().setFromQuaternion(quaternion, 'YXZ').y,
      quaternion: [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
      scale, model: { offset, rotation, scale: modelScale },
    }];
  });
  const windows = (side: PascalFacade['side']) => {
    const outermost = facades.find(facade => facade.side === side)!;
    return facades.filter(facade => facade.side === side && near(facade.at, outermost.at))
      .flatMap(facade => facade.openings.filter(value => value.type === 'window'));
  };
  const backWindows = windows('back'), frontWindows = windows('front');
  return {
    id: level.id, name: level.name ?? (level.level === 0 ? 'Ground floor' : `Floor ${level.level}`),
    elevation, centerX: centerX / METRES_PER_CELL, frontZ: maxZ / METRES_PER_CELL,
    halfWidth: xCell(maxX), back: zCell(minZ), height: (frontage[0]?.wall.height ?? 2.72) / METRES_PER_CELL,
    walls: partitions, door, frontWindows, backWindows, facades, outline, items,
  };
}

const vec3 = (value: readonly number[] | undefined, fallback?: Vec3): Vec3 | undefined => value === undefined
  ? fallback : value.length === 3 && value.every(Number.isFinite) ? [value[0], value[1], value[2]] : undefined;

/** Where a wall's face or middle lies across it, as Pascal's wall frame measures it. */
function wallFaceOffsets(wall: SceneNode): { a: number; b: number } {
  const thickness = wall.thickness ?? 0.1;
  if (wall.justification === 'a') return { a: thickness, b: 0 };
  if (wall.justification === 'b') return { a: 0, b: -thickness };
  return { a: thickness / 2, b: -thickness / 2 };
}

/** A node's own frame within its host's, as Pascal's viewer draws it; undefined when it cannot be read. */
function localFrame(node: SceneNode, host: SceneNode, storeyHeight: number): THREE.Matrix4 | undefined {
  const matrix = new THREE.Matrix4();
  if (node.type === 'wall') {
    // Wall children are drawn along the wall: x from its start, z across it.
    const [sx, sz] = node.start ?? [], [ex, ez] = node.end ?? [];
    if (![sx, sz, ex, ez].every(Number.isFinite)) return undefined;
    return matrix.makeRotationY(-Math.atan2(ez - sz, ex - sx)).setPosition(sx, 0, sz);
  }
  if (node.type === 'ceiling') {
    // Pascal draws a ceiling 1 cm below its height, which defaults to the top of the storey.
    const height = node.height ?? storeyHeight;
    return Number.isFinite(height) ? matrix.makeTranslation(0, height - 0.01, 0) : undefined;
  }
  const position = vec3(node.position, [0, 0, 0]);
  const rotation = typeof node.rotation === 'number' ? [0, node.rotation, 0] as Vec3 : vec3(node.rotation, [0, 0, 0]);
  if (!position || !rotation) return undefined;
  if (node.type === 'item' && host.type === 'wall') {
    // Pascal's item system moves wall-mounted pieces onto the wall's middle or onto one face.
    const faces = wallFaceOffsets(host);
    if (node.asset?.attachTo === 'wall') position[2] += (faces.a + faces.b) / 2;
    if (node.asset?.attachTo === 'wall-side') position[2] = node.side === 'front' ? faces.a : faces.b;
  }
  return matrix.compose(new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(1, 1, 1));
}

/** An item's frame within its storey, found by walking up through whatever holds it. */
function itemFrame(scene: PascalScene, item: SceneNode, level: SceneNode, storeyHeight: number):
  { matrix: THREE.Matrix4; mount: PascalItem['mount'] } | undefined {
  const parent = item.parentId ? scene.nodes[item.parentId] : undefined;
  const mount = parent?.type === 'wall' ? 'wall' : parent?.type === 'ceiling' ? 'ceiling'
    : parent?.type === 'level' || parent?.type === 'slab' ? 'floor' : 'surface';
  const matrix = new THREE.Matrix4();
  let node = item;
  // Pascal nests only a few deep; the limit guards against a cycle in a damaged file.
  for (let depth = 0; depth < 16; depth++) {
    const host = node.parentId ? scene.nodes[node.parentId] : undefined;
    if (!host || host.visible === false) return undefined;
    const local = localFrame(node, host, storeyHeight);
    if (!local) return undefined;
    matrix.premultiply(local);
    if (host.id === level.id) return { matrix, mount };
    if (host.type === 'level') return undefined;
    node = host;
  }
  return undefined;
}

function readRoofs(
  scene: PascalScene,
  nodes: SceneNode[],
  bases: ReadonlyMap<string, number>,
  groundBase: number,
  floors: PascalInterior[],
): PascalRoof[] {
  return nodes.flatMap((node): PascalRoof[] => {
    if (node.type !== 'roof-segment' || !node.parentId) return [];
    const roof = scene.nodes[node.parentId];
    if (roof?.type !== 'roof' || roof.visible === false) return [];
    const [rx = 0, ry = 0, rz = 0] = roof.position ?? [];
    const [sx = 0, sy = 0, sz = 0] = node.position ?? [];
    const rotation = typeof roof.rotation === 'number' ? roof.rotation : 0;
    const segmentAngle = typeof node.rotation === 'number' ? node.rotation : 0;
    const { width = 0, depth = 0, overhang = 0, pitch = 25, roofType = 'gable' } = node;
    if (!['gable', 'hip', 'shed', 'flat'].includes(roofType) || (node.roofSystem && node.roofSystem !== 'standard')) {
      throw new Error('CityZen recognizes standard gable, hip, shed, and flat roofs');
    }
    if (![rx, ry, rz, sx, sy, sz, rotation, segmentAngle, width, depth, overhang, pitch].every(Number.isFinite)
      || width <= 0 || depth <= 0 || pitch < 0 || pitch > 75) return [];
    const owner = roof.parentId && bases.get(roof.parentId);
    const top = floors.at(-1)!;
    const roofBase = typeof owner === 'number' ? owner : groundBase + (top.elevation + top.height) * METRES_PER_CELL;
    return [{
      kind: roofType,
      x: (rx + Math.cos(rotation) * sx + Math.sin(rotation) * sz) / METRES_PER_CELL,
      y: (roofBase - groundBase + ry + sy) / METRES_PER_CELL,
      z: (rz - Math.sin(rotation) * sx + Math.cos(rotation) * sz) / METRES_PER_CELL,
      w: width / METRES_PER_CELL,
      d: depth / METRES_PER_CELL,
      pitch: pitch * Math.PI / 180,
      overhang: Math.max(0, overhang / METRES_PER_CELL),
      angle: rotation + segmentAngle,
      color: readColor(scene, node, 'top', node.topMaterialPreset) ?? readColor(scene, roof, 'top', roof.topMaterialPreset),
    }];
  });
}
