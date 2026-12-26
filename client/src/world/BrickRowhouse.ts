import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { DetailLevel } from './DetailLevels.js';
import { STREET_FINISH_GLSL, finishDeclarations, finishUniforms, streetDetail, streetFinishes } from './StreetTextures.js';

// Front is local +Z. Facade modules are drawn in a .30-wide bay and fitted to the address.
const BAY = 0.30, FLOOR = 0.35;
// Window openings, in a facade module's own space, where z = 0 is the face of the brick. The glass
// sits near the back of the wall leaf, and the stone surround lines the reveal in front of it.
const GLASS_Z = -0.044, REVEAL_BACK = -0.030, SURROUND_FACE = 0.008;
/** The arched window: where the arch springs from, and its clear radius inside the stone. */
const ARCH_SPRING = 0.216, ARCH_RADIUS = 0.100, ARCH_STONE = 0.014;
/** The same for the fanlight over a door, and the middle of every door leaf's thickness. */
const FANLIGHT_SPRING = 0.238, FANLIGHT_RADIUS = 0.0935, DOOR_Z = -0.038;
const brickColors = [0x924a37, 0xa85c46, 0xb48256, 0x733d37, 0x93694e, 0xc19672];
const trimColors = [0xd2bc99, 0xceaa92, 0xe2d5bc, 0xb6aba0];
const doorColors = [0x294736, 0x304452, 0x793d36, 0x443a3b, 0x76654d];
type Window = 'sash' | 'arch' | 'oriel' | 'shutters' | 'paired';
type Entry = 'fanlight' | 'portico' | 'transom';
type Module = Window | Entry | 'window-wall' | 'arch-wall' | 'entry-wall' | 'fanlight-wall' | 'attic-sash' | 'brick' | 'stone' | 'metal' | 'belt' | 'balcony' | 'cornice' | 'brackets'
  | 'gable' | 'pediment' | 'parapet' | 'quoin' | 'flowers' | 'chimney' | 'mansard' | 'dormer' | 'attic' | 'rail';

function choice(seed: number, channel: number, count: number) {
  let n = seed ^ Math.imul(channel + 1, 0x9e3779b1);
  n = Math.imul(n ^ n >>> 16, 0x21f0aaad);
  n = Math.imul(n ^ n >>> 15, 0x735a2d97);
  return ((n ^ n >>> 15) >>> 0) % count;
}

export function planRowhouse(seed: number, span: number) {
  const count = span < 0.50 ? 2 : 2 + choice(seed, 1, span < 0.78 ? 2 : 3);
  const doorIndex = choice(seed, 2, 2) ? 0 : count - 1;
  const accent = doorIndex === 0 ? count - 1 : 0;
  const accentWidth = 1 + choice(seed, 3, 4) * 0.10;
  const plainWidth = 0.94 / (count - 1 + accentWidth);
  let left = -0.47;
  const bays = Array.from({ length: count }, (_, i) => {
    const width = count === 2 && span > 0.70 ? (i === doorIndex ? 0.34 : 0.60) : plainWidth * (i === accent ? accentWidth : 1);
    const x = left + width / 2;
    left += width;
    const window: Window = width * span > 0.42 ? 'paired' : i === accent ? (['oriel', 'arch', 'shutters'] as const)[choice(seed, 4, 3)]
      : (['arch', 'sash', 'shutters'] as const)[choice(seed, 11 + i, 3)];
    return { x, width, window, flowers: choice(seed, 41 + i, 4) === 0 };
  });
  return {
    seed, bays, doorIndex, doorX: bays[doorIndex].x,
    entry: (['fanlight', 'portico', 'transom'] as const)[choice(seed, 20, 3)],
    brick: brickColors[choice(seed, 21, brickColors.length)], trim: trimColors[choice(seed, 22, trimColors.length)],
    door: doorColors[choice(seed, 23, doorColors.length)], balcony: choice(seed, 24, 3),
    cornice: (['cornice', 'brackets'] as const)[choice(seed, 25, 2)],
    crown: (['gable', 'pediment', 'parapet'] as const)[choice(seed, 26, 3)],
    stoneCorners: choice(seed, 27, 3) > 0, mansard: choice(seed, 28, 2) === 0,
  };
}
export type RowhousePlan = ReturnType<typeof planRowhouse>;
export const rowhouseHeight = (stage: number) => (stage === 1 ? 2 : 3) * FLOOR + (stage === 3 ? 0.493 : 0.193);

interface Placement {
  module: Module;
  x: number; y: number; z: number;
  sx: number; sy: number; sz: number;
  color: number;
  yaw: number;
}

export function layoutRowhouse(plan: RowhousePlan, stage: number) {
  const parts: Placement[] = [];
  const place = (module: Module, x: number, y: number, z: number, sx: number, sy = 1, sz = 1, color = 0xffffff, yaw = 0) =>
    parts.push({ module, x, y, z, sx, sy, sz, color, yaw });
  const floors = stage === 1 ? 2 : 3, top = floors * FLOOR;
  // Recess the core behind both facades; glazing sits back inside the openings.
  place('brick', 0, 0, 0, 1, top, 0.89, plan.brick);
  place('stone', 0, 0, 0, 1.006, 0.033, 0.993, plan.trim);
  for (let floor = 0; floor < floors; floor++) {
    const y = floor * FLOOR;
    for (const [bayIndex, bay] of plan.bays.entries()) {
      const { width, x } = bay;
      const entry = floor === 0 && bayIndex === plan.doorIndex;
      for (const side of [1, -1]) {
        const front = side === 1;
        const z = side * 0.476;
        place(!front ? 'window-wall' : entry ? (plan.entry === 'fanlight' ? 'fanlight-wall' : 'entry-wall') : bay.window === 'arch' ? 'arch-wall' : 'window-wall', x, y, z, width / BAY, 1, 1, plan.brick);
        const module = front ? entry ? plan.entry : bay.window : 'sash';
        place(module, x, y, side * 0.50, width / BAY, 1, 1, front && entry ? plan.door : plan.trim, front ? 0 : Math.PI);
      }
      if (floor === 1 && (plan.balcony === 2 || (plan.balcony === 1 && bayIndex === plan.doorIndex)) && bay.window !== 'oriel')
        place('balcony', x, y + 0.044, 0.50, width / BAY);
      if (floor === 0 && !entry && bay.flowers) place('flowers', x, y + 0.027, bay.window === 'oriel' ? 0.57 : 0.51, width / BAY);
      if (floor > 0) place('belt', x, y, 0.50, width / BAY, 1, 1, plan.trim);
      if (floor === floors - 1) place(plan.cornice, x, top - 0.034, 0.50, width / BAY, 1, 1, plan.trim);
    }
    for (const edge of [-1, 1]) {
      place('brick', edge * 0.485, y, 0, 0.030, FLOOR, 1, plan.brick);
      if (plan.stoneCorners) place('quoin', edge * 0.466, y, 0.50, 1, 1, 1, plan.trim);
    }
  }
  place('metal', 0, top, 0, 1.012, 0.019, 1.017);
  place(plan.crown, 0, top + 0.019, 0.462, 1, 1, 1, plan.trim);
  const roofBase = top + 0.019;
  if (stage === 3) {
    place(plan.mansard ? 'mansard' : 'attic', 0, roofBase, -0.12, 1);
    for (const bay of plan.bays) {
      if (plan.mansard) place('dormer', bay.x * 0.90, roofBase + 0.012, 0.173, bay.width / BAY, 1, 1, plan.trim);
      else place('attic-sash', bay.x * 0.89, roofBase + 0.004, 0.247, bay.width / BAY * 0.88, 0.88, 0.7, plan.trim);
      place('rail', bay.x, roofBase, 0.414, bay.width / BAY);
    }
  }
  place('chimney', plan.doorIndex === 0 ? -0.30 : 0.30, stage === 3 ? roofBase + 0.30 : roofBase, -0.31, 1, 1, 1, plan.brick);
  return parts;
}

// Geometry recipes are shared by all addresses. Instance colours affect only the paintable
// surfaces, so a limestone reveal, brass knob and glazed pane can share one draw call.
const templates = new Map<string, THREE.BufferGeometry>();
export function rowhouseModuleGeometry(module: Module, level: DetailLevel = 0) {
  const key = `${module}:${level}`;
  let template = templates.get(key);
  if (!template) {
    template = buildModule(module, level);
    templates.set(key, template);
  }
  return template.clone();
}

/** Width or height below which a piece is thinner than a pixel from where levels 1 and 2 are drawn. */
const THIN = [0, 0.0095, 0.0135];
/** Modules that are the body of the house: drawn whole at every level, as they cast its shadow. */
const BODY: ReadonlySet<Module> = new Set(['brick', 'stone', 'metal', 'attic', 'mansard', 'chimney']);
/** Walls stand the same way round on both fronts, so they are seen from either side. */
const WALLS: ReadonlySet<Module> = new Set(['window-wall', 'entry-wall']);

/** A box without the faces a distant camera cannot make out: BoxGeometry lists its sides as +x -x +y -y +z -z. */
function openBox(w: number, h: number, d: number, sides: boolean, wall: boolean): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(w, h, d);
  const index = Array.from(box.index!.array);
  box.setIndex([...(sides ? index.slice(0, 12) : []), ...(wall ? [] : index.slice(12, 18)), ...index.slice(24, wall ? 36 : 30)]);
  box.clearGroups();
  return box;
}

/**
 * Levels 1 and 2 are for the middle distance and far off: the same module
 * without its window bars, slats and pickets, or the backs of its pieces.
 */
function buildModule(module: Module, level: DetailLevel) {
  const round = [12, 6, 4][level];
  const pieces: THREE.BufferGeometry[] = [];
  const white = 0xffffff, cream = 0xd2c4ad, iron = 0x343c3c, slate = 0x4c5865, sash = 0x504b45;
  function piece(g: THREE.BufferGeometry, tint: number, paint: number, surface: number) {
    const geom = g.index ? g.toNonIndexed() : g;
    if (geom !== g) g.dispose();
    const count = geom.attributes.position.count, c = new THREE.Color(tint);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('paint', new THREE.Float32BufferAttribute(new Float32Array(count).fill(paint), 1));
    geom.setAttribute('surface', new THREE.Float32BufferAttribute(new Float32Array(count).fill(surface), 1));
    pieces.push(geom);
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, tint: number,
    paint = 0, surface = 0, rz = 0, ry = 0, keep = false) {
    // A thin sheet laid over a roof is as wide as the roof, seen from above.
    const sheet = Math.min(w, d) > 0.2;
    if (!keep && !sheet && Math.min(w, h) < THIN[level] && surface !== 2) return;
    const whole = level === 0 || BODY.has(module);
    // A piece turned sideways shows its side, not its front.
    piece((whole ? new THREE.BoxGeometry(w, h, d) : openBox(w, h, d, level === 1 || ry !== 0, WALLS.has(module))).rotateZ(rz).rotateY(ry).translate(x, y + h / 2, z), tint, paint, surface);
  }
  function profile(points: number[][], z: number, depth: number, tint: number, paint = 0, surface = 0) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, z);
    if (surface === 2) {
      // Extruded shapes have object-space UVs. Map the fanlight across one pane.
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const { position, uv } = g.attributes;
      for (let i = 0; i < position.count; i++)
        uv.setXY(i, (position.getX(i) - min.x) / (max.x - min.x), (position.getY(i) - min.y) / (max.y - min.y));
    }
    piece(g, tint, paint, surface);
  }
  /** A stone sill from the glass out past the wall, its top falling towards the street to shed rain. */
  function sill(y: number, width: number) {
    const back = -0.036, front = 0.022, height = 0.017;
    const g = new THREE.BoxGeometry(width, height, front - back), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getZ(i) > 0) p.setY(i, p.getY(i) - 0.005);
    g.computeVertexNormals();
    piece(g.translate(0, y + height / 2, (front + back) / 2), white, 1, 0);
  }
  /** A stone lining the reveal, from behind the face of the brick to just proud of it. */
  function reveal(x: number, y: number, w: number, h: number, front = SURROUND_FACE) {
    box(x, y, (front + REVEAL_BACK) / 2, w, h, front - REVEAL_BACK, white, 1);
  }
  /** The head of an arched window or door, set in its opening: glass and bars at the back, voussoirs lining the reveal. */
  function archedHead(y: number, radius: number, stone: number, paint: number) {
    const segments = [11, 5, 3][level];
    const arc = (r: number, i: number) => [r * Math.cos(Math.PI * i / segments), y + r * Math.sin(Math.PI * i / segments)];
    const steps = Array.from({ length: segments + 1 }, (_, i) => i);
    profile(steps.map(i => arc(radius, i)), GLASS_Z - 0.004, 0.008, level ? 0x5d717b : 0x607b88, 0, 2);
    if (level === 0) profile([...steps.map(i => arc(radius, i)), ...steps.reverse().map(i => arc(radius - 0.008, i))], GLASS_Z, 0.022, sash);
    for (const a of [-Math.PI / 4, 0, Math.PI / 4])
      box(-Math.sin(a) * radius / 2, y + (Math.cos(a) - 1) * radius / 2, GLASS_Z + 0.009, 0.005, radius, 0.012, sash, 0, 0, a);
    for (let i = 0; i < segments; i++) {
      const key = i === (segments - 1) / 2, a = i + 0.02, b = i + 0.98, outer = radius + ARCH_STONE + (key ? 0.007 : 0);
      profile([arc(radius, a), arc(outer, a), arc(outer, b), arc(radius, b)], REVEAL_BACK, SURROUND_FACE - REVEAL_BACK + (key ? 0.005 : 0), stone, paint);
    }
  }
  function glazing(x: number, y: number, z: number, width: number, height: number) {
    // Without its bars, a pane takes on some of their colour.
    box(x, y, z, width, height, 0.008, level ? 0x5d717b : 0x607b88, 0, 2);
    for (const edge of [-1, 1]) box(x + edge * width * 0.5, y, z + 0.011, 0.009, height, 0.023, sash);
    box(x, y, z + 0.009, 0.005, height, 0.015, cream);
    for (const fraction of [0, 0.49, 0.76, 1]) box(x, y + fraction * height, z + 0.012, width, 0.007, 0.017, sash);
  }
  const leaf = (radius: number) => level ? new THREE.OctahedronGeometry(radius) : new THREE.IcosahedronGeometry(radius);
  function pickets(width: number, z: number) {
    for (let i = 0; i <= 8; i++) {
      const x = width * (i / 8 - 0.5);
      box(x, 0.015, z, 0.004, 0.091, 0.006, iron);
      if (i % 2 === 0) box(x, 0.055, z, 0.011, 0.011, 0.009, iron, 0, 0, Math.PI / 4);
    }
    for (const y of [0.025, 0.10]) box(0, y, z, width + 0.008, 0.007, 0.01, iron, 0, 0, 0, 0, true);
  }
  switch (module) {
    case 'window-wall': case 'entry-wall': {
      // Both leaves have real masonry reveals. The spandrel meets the floor above.
      const opening = BAY * (module === 'entry-wall' ? 0.64 : 0.69);
      const pier = (BAY - opening) / 2;
      for (const edge of [-1, 1]) box(edge * (BAY - pier) / 2, 0, 0, pier, FLOOR, 0.048, white, 1, 1);
      box(0, 0.287, 0, opening, FLOOR - 0.287, 0.048, white, 1, 1);
      if (module === 'window-wall') box(0, 0, 0, opening, 0.066, 0.048, white, 1, 1);
      break;
    }
    case 'arch-wall': case 'fanlight-wall': {
      // A true arched opening. Its edge runs under the middle of the stones that line it.
      const door = module === 'fanlight-wall', segments = [11, 5, 3][level];
      const edge = (door ? FANLIGHT_RADIUS : ARCH_RADIUS) + ARCH_STONE / 2, spring = door ? FANLIGHT_SPRING : ARCH_SPRING;
      const points = (list: number[][]) => list.map(([x, y]) => new THREE.Vector2(x, y));
      const head = Array.from({ length: segments + 1 }, (_, i) => [edge * Math.cos(Math.PI * i / segments), spring + edge * Math.sin(Math.PI * i / segments)]);
      const outline = [[BAY / 2, 0], [BAY / 2, FLOOR], [-BAY / 2, FLOOR], [-BAY / 2, 0]];
      // A doorway is open at the foot of the wall; a window is a hole within it.
      const wall = new THREE.Shape(points(door ? [...outline, [-edge, 0], ...head.reverse(), [edge, 0]] : outline));
      if (!door) wall.holes.push(new THREE.Path(points([[-edge, 0.066], [edge, 0.066], ...head])));
      piece(new THREE.ExtrudeGeometry(wall, { depth: 0.048, bevelEnabled: false }).translate(0, 0, -0.024), white, 1, 1);
      break;
    }
    case 'brick': case 'metal': case 'stone':
      box(0, 0, 0, 1, 1, 1, module === 'metal' ? slate : white, 1, module === 'brick' ? 1 : 0);
      break;
    case 'paired':
      for (const edge of [-1, 1]) glazing(edge * 0.054, 0.069, GLASS_Z, 0.090, 0.207);
      for (const x of [-0.108, 0.108]) reveal(x, 0.067, 0.015, 0.213);
      reveal(0, 0.067, 0.015, 0.213, -0.008);
      sill(0.054, 0.244);
      reveal(0, 0.279, 0.243, 0.021, SURROUND_FACE + 0.004);
      break;
    case 'sash': case 'arch': case 'shutters': {
      const w = 0.192, y = 0.067, h = module === 'arch' ? ARCH_SPRING - y : 0.213;
      glazing(0, y, GLASS_Z, w, h);
      sill(y - 0.012, w + 0.047);
      for (const edge of [-1, 1]) reveal(edge * (w / 2 + 0.011), y, 0.014, module === 'arch' ? h : h + 0.004);
      if (module === 'arch') archedHead(ARCH_SPRING, ARCH_RADIUS, white, 1);
      else reveal(0, y + h + 0.004, w + 0.045, 0.017, SURROUND_FACE + 0.004);
      if (module === 'shutters') for (const edge of [-1, 1]) {
        box(edge * 0.122, y + 0.013, 0.004, 0.035, h - 0.02, 0.018, 0x536456);
        for (let i = 0; i < 10; i++) box(edge * 0.122, y + 0.023 + i * 0.017, 0.015, 0.032, 0.005, 0.008, 0x737f6b);
      }
      break;
    }
    // These stand out from a wall or roof with no opening behind them.
    case 'attic-sash': case 'oriel': case 'dormer': {
      const bay = module === 'oriel', dormer = module === 'dormer';
      const z = bay || dormer ? 0.072 : -0.020;
      const w = bay || dormer ? 0.139 : 0.192;
      const y = dormer ? 0.032 : 0.067, h = dormer ? 0.139 : 0.213;
      if (bay || dormer) {
        // Side lights in the cheeks of the projecting bay.
        for (const edge of [-1, 1]) {
          const angle = edge * 0.51;
          box(edge * 0.090, y, 0.026, 0.016, h, 0.103, sash, 0, 0, 0, angle);
          box(edge * 0.099, y + 0.018, 0.026, 0.008, h - 0.036, 0.075, 0x66828c, 0, 2, 0, angle);
        }
        box(0, y - 0.024, 0.017, 0.237, 0.028, 0.158, white, 1);
        box(0, y + h, 0.018, 0.231, 0.018, 0.152, white, 1);
      }
      glazing(0, y, z, w, h);
      box(0, y - 0.012, z + 0.008, w + 0.047, 0.017, 0.065, white, 1);
      for (const edge of [-1, 1]) box(edge * (w / 2 + 0.011), y, z + 0.008, 0.014, h, 0.05, white, 1);
      box(0, y + h + 0.004, z + 0.009, w + 0.045, 0.017, 0.054, white, 1);
      if (dormer) profile([[-0.128, 0.186], [0, 0.26], [0.128, 0.186]], -0.10, 0.20, slate);
      break;
    }
    case 'fanlight': case 'portico': case 'transom': {
      const arched = module === 'fanlight';
      // The leaf hangs at the back of the opening, with a stone threshold in front of it.
      box(0, 0.037, DOOR_Z, 0.192, 0.199, 0.016, white, 1);
      box(0, 0.026, -0.030, 0.192, 0.014, 0.032, cream);
      box(0, 0.232, DOOR_Z + 0.006, 0.192, 0.011, 0.020, cream);
      for (const x of [-0.042, 0.042]) for (const y of [0.058, 0.145]) {
        box(x, y, DOOR_Z + 0.009, 0.064, 0.067, 0.006, 0xc9c4b7, 1);
        box(x, y + 0.006, DOOR_Z + 0.014, 0.054, 0.055, 0.006, white, 1);
      }
      box(0.053, 0.129, DOOR_Z + 0.019, 0.014, 0.014, 0.022, 0xcda35c);
      for (const edge of [-1, 1]) {
        const x = edge * 0.106;
        box(x, 0.036, -0.0025, 0.025, arched ? FANLIGHT_SPRING - 0.036 : 0.251, 0.055, cream);
        if (module === 'portico') {
          piece(new THREE.CylinderGeometry(0.015, 0.020, 0.223, round).translate(x, 0.155, 0.07), cream, 0, 0);
          box(x, 0.256, 0.07, 0.052, 0.017, 0.052, cream);
        }
      }
      if (arched) archedHead(FANLIGHT_SPRING, FANLIGHT_RADIUS, cream, 0);
      else {
        glazing(0, 0.241, GLASS_Z, 0.18, 0.043);
        box(0, 0.284, -0.011, 0.211, 0.010, 0.038, cream);
        box(0, 0.292, 0.019, 0.25, 0.017, module === 'portico' ? 0.17 : 0.057, cream);
        if (module === 'portico') profile([[-0.137, 0.308], [0, 0.346], [0.137, 0.308]], -0.02, 0.125, cream);
      }
      for (let i = 0; i < 3; i++) box(0, i * 0.013, 0.049 - i * 0.014, 0.249, 0.014, 0.123 - i * 0.025, cream);
      // Door furniture and a bracketed porch lantern belong to the entry bay.
      box(0, 0.043, DOOR_Z + 0.010, 0.169, 0.013, 0.006, 0x9b845e);
      box(0, 0.217, DOOR_Z + 0.011, 0.052, 0.008, 0.008, 0xa89570);
      box(-0.124, 0.215, 0.021, 0.013, 0.046, 0.058, iron);
      box(-0.124, 0.215, 0.058, 0.027, 0.035, 0.024, 0xf2ce8d);
      box(-0.124, 0.251, 0.058, 0.035, 0.008, 0.033, iron);
      break;
    }
    case 'flowers':
      box(0, 0, 0.024, 0.208, 0.036, 0.061, 0x80503d);
      box(0, 0.033, 0.024, 0.217, 0.008, 0.066, 0xb47754);
      for (let i = 0; i < 9; i++) {
        const x = (i - 4) * 0.022, y = 0.047 + 0.008 * Math.cos(i * 7);
        piece(leaf(0.022).scale(1, 0.83, 0.87).translate(x, y, 0.022), i % 2 ? 0x536842 : 0x6d8054, 0, 0);
        if (i % 2) piece(leaf(0.009).translate(x, y + 0.015, 0.034), 0xc46c5e, 0, 0);
      }
      break;
    case 'balcony': case 'rail':
      pickets(module === 'rail' ? BAY : 0.271, module === 'rail' ? 0 : 0.112);
      if (module === 'balcony') {
        box(0, 0, 0.047, 0.287, 0.018, 0.145, cream);
        for (const x of [-0.132, 0.132]) {
          box(x, 0.10, 0.055, 0.008, 0.008, 0.116, iron);
          box(x, 0.022, 0.056, 0.006, 0.079, 0.006, iron);
        }
      }
      break;
    case 'belt': case 'cornice': case 'brackets':
      box(0, 0, 0, BAY, 0.014, 0.041, white, 1);
      if (module !== 'belt') {
        box(0, 0.014, 0.009, BAY, 0.012, 0.058, white, 1);
        box(0, 0.026, 0.012, BAY, 0.014, 0.075, white, 1);
        const count = module === 'brackets' ? 3 : 7;
        for (let i = 0; i < count; i++) box((i + 0.5 - count / 2) * BAY / count, -0.018, 0.016,
          module === 'brackets' ? 0.024 : 0.011, 0.025, 0.039, white, 1);
      }
      break;
    case 'quoin':
      for (let i = 0; i < 6; i++) box(0, i * FLOOR / 6 + 0.003, 0, i % 2 ? 0.041 : 0.065, FLOOR / 6 - 0.006, 0.028, white, 1);
      break;
    case 'pediment': case 'gable': case 'parapet':
      box(0, 0, 0, 0.99, 0.050, 0.056, white, 1);
      box(0, 0.05, 0, 0.996, 0.010, 0.067, cream);
      if (module === 'gable') for (let i = 0; i < 4; i++) {
        box(0, 0.060 + i * 0.024, 0, 0.62 - i * 0.15, 0.024, 0.04, white, 1);
        box(0, 0.079 + i * 0.024, 0, 0.63 - i * 0.15, 0.006, 0.05, cream);
      }
      if (module === 'pediment') {
        profile([[-0.33, 0.059], [0, 0.167], [0.33, 0.059]], -0.025, 0.055, white, 1);
        profile([[-0.234, 0.069], [0, 0.143], [0.234, 0.069]], 0.032, 0.006, 0xb2a594);
      }
      break;
    case 'chimney':
      box(0, 0, 0, 0.13, 0.11, 0.12, white, 1, 1);
      box(0, 0.11, 0, 0.15, 0.021, 0.14, cream);
      for (const x of [-0.039, 0.039]) {
        piece(new THREE.CylinderGeometry(0.021, 0.029, 0.038, round).translate(x, 0.149, 0), 0x92583e, 0, 0);
        piece(new THREE.CylinderGeometry(0.026, 0.026, 0.009, round).translate(x, 0.168, 0), 0x653f32, 0, 0);
      }
      break;
    case 'mansard': {
      const g = new THREE.BoxGeometry(0.95, 0.30, 0.72);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * 0.82, p.getY(i), p.getZ(i) * 0.63);
      g.computeVertexNormals();
      piece(g.translate(0, 0.15, 0), slate, 0, 3);
      box(0, 0.298, 0, 0.79, 0.012, 0.46, 0x69717a);
      break;
    }
    case 'attic':
      box(0, 0, 0, 0.92, 0.30, 0.68, slate, 0, 3);
      box(0, 0.30, 0, 0.94, 0.012, 0.70, cream);
      box(0, 0.312, 0, 0.93, 0.006, 0.69, 0x68727b);
      for (let i = -3; i <= 3; i++) box(i * 0.125, 0.318, 0, 0.006, 0.006, 0.69, 0x818b8c);
      break;
  }
  const merged = mergeGeometries(pieces)!;
  pieces.forEach(piece => piece.dispose());
  return merged;
}

// The city's French kit already ships these stone and zinc surface photographs.
let finishes: { stone: THREE.Texture; zinc: THREE.Texture } | undefined;
function loadFinishes() {
  if (!finishes && typeof document !== 'undefined') {
    const loader = new THREE.TextureLoader();
    const load = (name: string) => {
      const t = loader.load(`${import.meta.env.BASE_URL}models/haussmann/tex/${name}_color.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      return t;
    };
    finishes = { stone: load('stone'), zinc: load('zinc') };
  }
  return finishes;
}

export function rowhouseMaterial(night: { value: number }) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  const finish = loadFinishes();
  const brick = streetFinishes()?.brick;
  mat.customProgramCacheKey = () => 'cityzen-rowhouse-v2';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { streetDetail }, finishUniforms('rowBrick', brick));
    shader.uniforms.rowNight = night;
    shader.uniforms.rowStone = { value: finish?.stone };
    shader.uniforms.rowZinc = { value: finish?.zinc };
    shader.vertexShader = `attribute float paint; attribute float surface;
      varying float vSurface; varying float vRoom; varying vec2 vMasonry; varying vec2 vPane;
      ` + shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      vColor.rgb = color * mix(vec3(1.), instanceColor, paint);
      vec3 p = (instanceMatrix * vec4(position, 1.)).xyz;
      vec3 n = mat3(instanceMatrix) * normal;
      vMasonry = vec2(abs(n.x) > abs(n.z) ? p.z : p.x, p.y);
      if (abs(n.y) > max(abs(n.x),abs(n.z))) vMasonry = p.xz;
      vPane = uv;
      vRoom = fract(sin(dot(instanceMatrix[3].xyz, vec3(62.1, 19.51, 33.17))) * 753.7);
      vSurface = surface;`);
    shader.fragmentShader = `uniform float rowNight; uniform sampler2D rowStone; uniform sampler2D rowZinc; varying float vSurface;
      varying float vRoom; varying vec2 vMasonry; varying vec2 vPane;
      ` + shader.fragmentShader.replace('#include <common>', `#include <common>
      ${finishDeclarations('rowBrick')}
      ${STREET_FINISH_GLSL}
      // The brick photo, at street level: about 1.2 m of wall to a tile, read on
      // brick surfaces only, giving way to the drawn courses as it fades with distance.
      Finish rowBrickFinish;
      FinishPlace rowBrickPlace;
      float rowBrickShare;`).replace('#include <color_fragment>', `#include <color_fragment>
      rowBrickShare = 0.0;
      rowBrickFinish = NO_FINISH;
      if (streetDetail > 0.5) {
        rowBrickPlace = finishPlace(vMasonry * 7.0);
        if (vSurface > 0.5 && vSurface < 1.5) rowBrickFinish = finishAt(rowBrickColor, rowBrickNormal, rowBrickRough, rowBrickPlace, false);
      }
      if (vSurface > 0.5 && vSurface < 1.5) {
        vec3 wall = diffuseColor.rgb;
        rowBrickShare = streetDetail > 0.5 ? finishNear(rowBrickPlace) : 0.0;
        vec2 p = vMasonry * vec2(23., 56.);
        p.x += mod(floor(p.y), 2.) * .5;
        vec2 edge = min(fract(p), 1.-fract(p));
        vec2 aa = clamp(fwidth(vMasonry * vec2(23., 56.)), .001, .4);
        vec2 fill = smoothstep(vec2(.018,.045)-aa, vec2(.035,.080)+aa, edge);
        float grain = fract(sin(dot(floor(p), vec2(17.13,93.71))) * 4375.23);
        diffuseColor.rgb = mix(diffuseColor.rgb * .65 + .058, diffuseColor.rgb * (.76+.39*grain), fill.x*fill.y);
        diffuseColor.rgb *= .65 + .62 * texture2D(rowStone, vMasonry * 2.).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, wall * rowBrickFinish.detail, rowBrickShare);
      } else if (vSurface > 1.5 && vSurface < 2.5) {
        float curtain = 1.-smoothstep(.01,.035,min(vPane.x,1.-vPane.x) - (.04 + .22*vRoom) * (.52 + .48*vPane.y));
        diffuseColor.rgb *= mix(.47,1.35,vPane.y) * (.75+.45*vRoom);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.48,.37,.25)*(.83+.17*cos(vPane.x*100.)),curtain*.81);
      } else if (vSurface > 2.5) {
        vec2 tile = vMasonry * vec2(17.,46.);
        tile.x += mod(floor(tile.y),2.)*.5;
        vec2 joint = smoothstep(vec2(.012),max(fwidth(tile),vec2(.065)),fract(tile));
        diffuseColor.rgb *= (.74+.26*joint.x*joint.y) * (.53+.83*texture2D(rowZinc,vMasonry*1.6).rgb);
      } else {
        diffuseColor.rgb *= .82 + .34 * texture2D(rowStone,vMasonry*2.).rgb;
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (vSurface > 1.5 && vSurface < 2.5) roughnessFactor = 0.18;
        roughnessFactor = mix(roughnessFactor, mix(0.7, 1.0, rowBrickFinish.rough), rowBrickShare);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (streetDetail > 0.5) normal = normalize(mix(normal, finishNormal(normal, rowBrickPlace, rowBrickFinish.normal), rowBrickShare));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vSurface > 1.5 && vSurface < 2.5) {
          float rowCurtain = 1.-smoothstep(.01,.035,min(vPane.x,1.-vPane.x) - (.04 + .22*vRoom) * (.52 + .48*vPane.y));
          float rowInterior = mix(0.55, 1.0, smoothstep(0.05, 0.65, vPane.y)) * mix(1.0, 0.32, rowCurtain);
          totalEmissiveRadiance += rowNight * smoothstep(.24,.66,vRoom) * rowInterior * vec3(.58,.32,.13);
        }`);
  };
  return mat;
}
