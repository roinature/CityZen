import { readPascalInterior, type InteriorWall, type PascalInterior, type PascalScene } from './PascalInterior.js';
import cottage from './plans/cottage.json' with { type: 'json' };
import apartment from './plans/one-bedroom-apartment.json' with { type: 'json' };
import studioScene from './plans/studio.json' with { type: 'json' };
import houseScene from './plans/two-bedroom-house.json' with { type: 'json' };

const scenes = {
  cottage,
  'one-bedroom-apartment': apartment,
  studio: studioScene,
  'two-bedroom-house': houseScene,
};

export type InteriorPlanId = keyof typeof scenes;
export const getPascalTemplate = (id: InteriorPlanId): PascalScene => scenes[id];
/** Start an apartment or office project with native, independently editable Pascal levels. */
export function getStackedPascalTemplate(count: number, office: boolean): PascalScene {
  const scene = structuredClone(getPascalTemplate('one-bedroom-apartment'));
  const ground = Object.values(scene.nodes).find(node => node.type === 'level' && node.level === 0)!;
  const building = scene.nodes[ground.parentId!];
  if (office) {
    const floorNodes = Object.values(scene.nodes).filter(node => node.parentId === ground.id);
    const walls = floorNodes.filter(node => node.type === 'wall');
    const points = walls.flatMap(wall => [wall.start!, wall.end!]);
    const x = points.map(point => point[0]), z = points.map(point => point[1]);
    const shell = walls.filter(({ start, end }) =>
      (start![0] === end![0] && [Math.min(...x), Math.max(...x)].includes(start![0]))
      || (start![1] === end![1] && [Math.min(...z), Math.max(...z)].includes(start![1])));
    const keep = new Set(shell.flatMap(wall => [wall.id, ...wall.children ?? []]));
    for (const node of floorNodes) {
      if (keep.has(node.id)) continue;
      delete scene.nodes[node.id];
      for (const child of node.children ?? []) delete scene.nodes[child];
    }
    ground.children = shell.map(wall => wall.id);
  }
  ground.height = 3;
  for (const node of Object.values(scene.nodes)) {
    if (node.type === 'wall' && node.parentId === ground.id) node.height = ground.height;
  }
  const nodes = Object.values(scene.nodes);
  const floorNodes = nodes.filter(node => node.id === ground.id || node.parentId === ground.id
    || nodes.some(parent => parent.id === node.parentId && parent.parentId === ground.id));
  const streetWall = floorNodes.find(node => node.type === 'wall' && node.start?.[1] === 0 && node.end?.[1] === 0);
  const streetDoors = new Set(floorNodes.filter(node => node.type === 'door' && node.parentId === streetWall?.id).map(node => node.id));
  for (let floor = 1; floor < count; floor++) {
    const ids = new Map(floorNodes.map(node => {
      const prefix = node.id.slice(0, node.id.lastIndexOf('_') + 1);
      return [node.id, prefix + crypto.randomUUID().replaceAll('-', '').slice(0, 16)];
    }));
    for (const node of floorNodes) {
      if (streetDoors.has(node.id)) continue;
      const clone = JSON.parse(JSON.stringify(node, (_, value: unknown) =>
        typeof value === 'string' ? ids.get(value) ?? value : value)) as typeof node;
      if (node.id === ground.id) {
        clone.level = floor;
        clone.name = `Floor ${floor}`;
        (building.children ??= [ground.id]).push(clone.id);
      }
      if (node.id === streetWall?.id) {
        clone.children = node.children?.filter(id => !streetDoors.has(id)).map(id => ids.get(id)!);
      }
      scene.nodes[clone.id] = clone;
    }
  }
  return scene;
}

const layouts = new Map<InteriorPlanId, PascalInterior>();

for (const id of Object.keys(scenes) as InteriorPlanId[]) {
  try {
    layouts.set(id, readPascalInterior(scenes[id]));
  } catch (error) {
    console.warn(`Pascal plan ${id} unavailable; using the procedural layout.`, error);
  }
}

export interface InteriorBox { x: number; z: number; w: number; d: number }
export interface InteriorProp extends InteriorBox {
  model: string;
  h: number;
  y?: number;
  yaw?: number;
  solid?: boolean;
}
export interface InteriorPlan {
  id: InteriorPlanId;
  halfWidth: number;
  back: number;
  walls: InteriorWall[];
  pascal?: PascalInterior;
  props: InteriorProp[];
  accent: number;
}

/** Stable across visits and independent of the order buildings are entered. */
export function interiorSeed(key: string): number {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

export function makeInteriorPlan(key: string, label: string, assignedPlan?: InteriorPlanId, liveInterior?: PascalInterior, authoredFurniture = false): InteriorPlan {
  const seed = interiorSeed(key);
  const variant = seed & 1;
  const choices: readonly InteriorPlanId[] = label === 'house'
    ? ['cottage', 'two-bedroom-house'] : ['studio', 'one-bedroom-apartment'];
  const id = assignedPlan ?? choices[variant];
  const pascal = liveInterior ?? layouts.get(id);
  const house = id === 'cottage' || id === 'two-bedroom-house';
  const largeHouse = id === 'two-bedroom-house';
  const halfWidth = pascal?.halfWidth ?? (house ? 1.05 : 0.86);
  const back = pascal?.back ?? (largeHouse ? -1.8 : -1.15);
  const walls: InteriorBox[] = [];
  const props: InteriorProp[] = [];
  const add = (model: string, x: number, z: number, w: number, d: number, h: number, yaw = 0, solid = true) =>
    props.push({ model, x, z, w, d, h, yaw, solid });
  // The central passage connects the entrance to every room. Side openings
  // have a 0.27-cell clear width, comfortably wider than the walking capsule.
  const partition = (x: number, start: number, end: number, door: number) => {
    for (const [a, b] of [[start, door - 0.135], [door + 0.135, end]])
      if (b > a) walls.push({ x, z: (a + b) / 2, w: 0.025, d: b - a });
  };
  partition(0.2, back, -0.25, -0.53);
  walls.push({ x: (halfWidth + 0.2) / 2, z: -0.25, w: halfWidth - 0.2, d: 0.025 });
  // Bathroom at the rear right, kitchen on the front right.
  add('shower', halfWidth - 0.08, back + 0.08, 0.095, 0.095, 0.179);
  add('toilet', 0.34, back + 0.06, 0.071, 0.056, 0.068);
  add('bathroomSink', halfWidth - 0.05, -0.49, 0.038, 0.045, 0.072, -Math.PI / 2);
  add('kitchenFridge', halfWidth - 0.06, -0.07, 0.056, 0.075, 0.158, -Math.PI / 2);
  add('kitchenSink', halfWidth - 0.06, 0.08, 0.076, 0.068, 0.077, -Math.PI / 2);
  add('kitchenStove', halfWidth - 0.06, 0.23, 0.08, 0.072, 0.075, -Math.PI / 2);
  add((seed & 2) ? 'loungeDesignSofa' : 'loungeSofa', -halfWidth + 0.06, 0.05, 0.074, 0.2, 0.071, Math.PI / 2);
  add('tableCoffee', -halfWidth + 0.18, 0.05, 0.064, 0.105, 0.037, Math.PI / 2);
  add('rugRectangle', -halfWidth + 0.17, 0.05, 0.24, 0.3, 0.003, 0, false);
  add('pottedPlant', -halfWidth + 0.06, 0.56, 0.055, 0.058, 0.104);
  add('cabinetTelevision', -0.44, 0.62, 0.125, 0.04, 0.048);
  props.push({ model: 'televisionModern', x: -0.44, z: 0.62, w: 0.107, d: 0.022, h: 0.071, y: 0.048, yaw: Math.PI, solid: false });
  add('bookcaseOpenLow', halfWidth - 0.06, 0.62, 0.09, 0.056, 0.088);
  if (id !== 'studio') {
    partition(-0.2, back, -0.25, -0.53);
    walls.push({ x: (-halfWidth - 0.2) / 2, z: -0.25, w: halfWidth - 0.2, d: 0.025 });
  }
  add('bedDouble', -halfWidth + 0.14, -0.95, 0.16, 0.19, 0.052);
  add('cabinetBed', -halfWidth + 0.28, -1.03, 0.055, 0.046, 0.048);
  if (largeHouse) {
    walls.push({ x: (-halfWidth - 0.2) / 2, z: -1.15, w: halfWidth - 0.2, d: 0.025 });
    // Second bedroom is reached from its own hallway door.
    // Replace the rear portion of the left partition to make that doorway.
    for (let i = walls.length - 1; i >= 0; i--)
      if (walls[i].x === -0.2) walls.splice(i, 1);
    partition(-0.2, back, -1.15, -1.4);
    partition(-0.2, -1.15, -0.25, -0.53);
    add('bedSingle', -halfWidth + 0.13, -1.64, 0.145, 0.17, 0.048);
    add('desk', -0.48, -1.7, 0.125, 0.095, 0.065);
    add('chairDesk', -0.48, -1.58, 0.085, 0.08, 0.078);
  }
  if (house) {
    add('tableRound', 0.43, 0.16, 0.114, 0.114, 0.063);
    add('chair', 0.43, 0.05, 0.036, 0.036, 0.075);
    add('chair', 0.43, 0.27, 0.036, 0.036, 0.075, Math.PI);
  }
  return {
    id, pascal, halfWidth, back, walls: pascal?.walls ?? walls, props: authoredFurniture ? [] : props,
    accent: [0x527a70, 0xa16e55, 0x657d99, 0x927795][(seed >>> 4) % 4],
  };
}
