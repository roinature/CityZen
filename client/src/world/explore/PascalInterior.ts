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
  asset?: { id?: string; name?: string; dimensions?: readonly number[] };
  scale?: readonly number[];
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
  items: Array<{ assetId?: string; name: string; x: number; y: number; z: number; w: number; h: number; d: number; yaw: number }>;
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
  const horizontalEdge = (z: number) => walls.find(wall => wall.across && near(wall.start[1], z)
    && near(wall.length, maxX - minX));
  const verticalEdge = (x: number) => walls.find(wall => !wall.across && near(wall.start[0], x)
    && near(wall.length, maxZ - minZ));
  const front = horizontalEdge(maxZ);
  const rear = horizontalEdge(minZ);
  const left = verticalEdge(minX);
  const right = verticalEdge(maxX);
  if (!front || !rear || !left || !right) throw new Error('Expected a rectangular Pascal exterior');
  const shell = [front, rear, left, right];
  const dimensions = [maxX - minX, maxZ - minZ];
  if (dimensions.some(size => size < 6 || size > 128)) {
    throw new Error('Use a floor footprint between 6 and 128 metres on each side');
  }
  const centerX = (minX + maxX) / 2;
  const xCell = (x: number) => (x - centerX) / METRES_PER_CELL;
  const zCell = (z: number) => (z - maxZ) / METRES_PER_CELL + INTERIOR_FRONT;
  const hosted = (wallId: string, type: string) => nodes.filter(node => node.type === type && node.parentId === wallId);
  const facadeOpenings = (wall: typeof front, type: string): InteriorOpening[] => hosted(wall.node.id, type).map(node => {
    const { offset, w, h, y } = opening(node, wall.length);
    const axis = wall.across ? 0 : 1;
    const sign = Math.sign(wall.end[axis] - wall.start[axis]);
    const measure = wall.start[axis] + sign * offset;
    const x = wall.across ? xCell(measure) : zCell(measure) - (zCell(minZ) + INTERIOR_FRONT) / 2;
    return { x, y: y / METRES_PER_CELL, w: w / METRES_PER_CELL, h: h / METRES_PER_CELL,
      color: (type === 'door' ? color(node, 'panel') ?? color(node, 'leaf') : color(node, 'frame')) };
  });
  // Prefer the front door closest to the center when a lobby has several entrances.
  const door = facadeOpenings(front, 'door').filter(door => near(door.y, 0) && door.w >= 0.08)
    .sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0];
  const partitions: InteriorWall[] = [];
  for (const wall of walls) {
    if (shell.includes(wall)) continue;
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
  const sides = ['front', 'back', 'left', 'right'] as const;
  const facades = shell.map((wall, index): PascalFacade => {
    const exteriorFace = wall.node.frontSide === 'exterior' ? 'a' : 'b';
    return {
      side: sides[index],
      h: wall.height / METRES_PER_CELL,
      color: color(wall.node, exteriorFace, wall.node.exteriorMaterialPreset),
      interiorColor: color(wall.node, exteriorFace === 'a' ? 'b' : 'a', wall.node.interiorMaterialPreset),
      openings: [
        ...facadeOpenings(wall, 'window').map(value => ({ ...value, type: 'window' as const })),
        ...facadeOpenings(wall, 'door').map(value => ({ ...value, type: 'door' as const })),
      ],
    };
  });
  const items = nodes.flatMap(node => {
    if (node.type !== 'item' || node.parentId !== level.id || !node.asset?.name) return [];
    const [x, y, z] = node.position ?? [];
    const [scaleX = 1, scaleY = 1, scaleZ = 1] = node.scale ?? [];
    const [w, h, d] = node.asset.dimensions ?? [];
    const rotation = Array.isArray(node.rotation) ? node.rotation[1] : 0;
    if (![x, y, z, w, h, d, scaleX, scaleY, scaleZ, rotation].every(Number.isFinite)
      || Math.min(w, h, d, scaleX, scaleY, scaleZ) <= 0) return [];
    return [{ assetId: node.asset.id, name: node.asset.name, x: xCell(x), y: y / METRES_PER_CELL, z: zCell(z),
      w: w * scaleX / METRES_PER_CELL, h: h * scaleY / METRES_PER_CELL,
      d: d * scaleZ / METRES_PER_CELL, yaw: rotation }];
  });
  const backWindows = facades[1].openings.filter(value => value.type === 'window');
  const frontWindows = facades[0].openings.filter(value => value.type === 'window');
  return {
    id: level.id, name: level.name ?? (level.level === 0 ? 'Ground floor' : `Floor ${level.level}`),
    elevation, centerX: centerX / METRES_PER_CELL, frontZ: maxZ / METRES_PER_CELL,
    halfWidth: xCell(maxX), back: zCell(minZ), height: front.height / METRES_PER_CELL,
    walls: partitions, door, frontWindows, backWindows, facades, items,
  };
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
