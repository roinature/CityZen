import * as THREE from 'three';
import { FREIGHT_CONTAINER_20 } from './FreightContainers.js';

/**
 * Kinds of industrial building. Each lot takes one from its position and keeps
 * it as it develops. 'classic' is the plain works with ridged roof lights that
 * CityBuildings draws itself; the others are laid out here.
 */
export const WORKS_FAMILIES = [
  'warehouse', 'refinery', 'sawtooth', 'containers', 'silos', 'datacentre', 'classic', 'brewery', 'vaults', 'concrete', 'foundry', 'timber', 'logistics',
] as const;
export type WorksFamily = typeof WORKS_FAMILIES[number];

/**
 * `wall` has strip windows and `office` a glazed ground floor below rows of windows; `box` is blank.
 * `gable`, `saw` and `vault` are roofs: `w` across their profile, `d` along the ridge, turned by `yaw`.
 * `belt` is a conveyor climbing along its `w`, and `sphere` a round tank.
 */
export type WorksShape = 'wall' | 'office' | 'box' | 'drum' | 'cone' | 'gable' | 'saw' | 'vault' | 'belt' | 'sphere';

/** One piece of a building, in cells: x and z in the world, y above the foot of the walls. */
export interface WorksPart {
  shape: WorksShape;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: number;
  yaw?: number;
  /** Stands in the yard, so nobody can walk through it. */
  solid?: boolean;
}

/** A part of the building nobody can walk through, which also stands for it from afar. */
export interface WorksBlock {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  roof: number;
  color: number;
  roofColor: number;
}

export interface WorksLot {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Height of the walls the lot's density and level call for. */
  h: number;
  level: number;
  /** Outward direction of the street it loads from. */
  front: readonly [number, number];
}

const BRICK = [0x9c5f4a, 0x86503f, 0xb27d5f, 0x8d6a58];
const CLADDING = [0x6688a0, 0x8f9d8b, 0xcbc5b4, 0x747c84, 0xa65a45, 0xc2924c, 0x55786f];
const PALE = [0xdcdfde, 0xd2d5d0, 0xe2ddd0, 0xc6cdd2];
const ACCENT = [0x2f6fa3, 0xc9682c, 0x3d8a63, 0xb8423a, 0xd3a233];
const METAL_ROOF = [0x5d646b, 0x7d8388, 0x855045, 0x56645c];
const STEEL = [0xc5cacd, 0xb4babd, 0xd6d7d1];
const COPPER = [0xb87345, 0xc08552, 0x7fa893];
const CRATES = [0x2f6fa3, 0xb8423a, 0xc9682c, 0x3d8a63, 0xd3a233, 0x8a9299, 0x7a4a3c];
const LUMBER = [0xd9b47c, 0xcaa067, 0xe2c592];
const pick = (colors: readonly number[], roll: number) => colors[Math.floor(roll * colors.length)];
const CONCRETE = 0xb4b2ab, TRIM = 0xd9d8d1, GLASS = 0x86a9ba, DARK = 0x3b4146;

/** Spreads the families evenly: the same one only comes back more than three cells away, in any direction. */
export function worksFamily(x: number, z: number): WorksFamily {
  const n = WORKS_FAMILIES.length;
  return WORKS_FAMILIES[(((x + 5 * z) % n) + n) % n];
}

/** The colours of a timber works, and the side of its lot (seen from the middle, facing the street) the mill is on. */
export function timberLook(draw: (channel: number) => number) {
  return {
    side: draw(0) < 0.5 ? -1 : 1,
    wood: pick([0x9a7048, 0x7c5a3d, 0xae8658, 0x84705a], draw(1)), metal: pick(METAL_ROOF, draw(2)), accent: pick(ACCENT, draw(4)),
  };
}

/** `draw` gives the lot's own repeatable 0..1 number for each channel. */
export function layoutWorks(
  family: Exclude<WorksFamily, 'classic'>, lot: WorksLot, draw: (channel: number) => number,
): { blocks: WorksBlock[]; parts: WorksPart[] } {
  const [fx, fz] = lot.front;
  const span = fx ? lot.d : lot.w, depth = fx ? lot.w : lot.d;
  const { h, level } = lot;
  const choose = <T>(channel: number, values: readonly T[]) => values[Math.floor(draw(channel) * values.length)];
  const side = draw(0) < 0.5 ? -1 : 1;
  const blocks: WorksBlock[] = [];
  const parts: WorksPart[] = [];

  // Laid out across the frontage, then outward towards the street, from the middle of the lot.
  const at = (across: number, outward: number) => ({
    x: lot.x + fx * outward - fz * across, z: lot.z + fz * outward + fx * across,
  });
  const size = (w: number, d: number) => ({ w: fx ? d : w, d: fx ? w : d });
  const put = (shape: WorksShape, a: number, o: number, y: number, w: number, high: number, d: number, color: number, solid?: boolean) =>
    parts.push({ shape, ...at(a, o), y, ...size(w, d), h: high, color, ...(solid ? { solid } : {}) });
  const box = (a: number, o: number, y: number, w: number, high: number, d: number, color: number) => put('box', a, o, y, w, high, d, color);
  const drum = (a: number, o: number, y: number, across: number, high: number, color: number, solid?: boolean) =>
    put('drum', a, o, y, across, high, across, color, solid);
  /** `w` across the frontage and `d` outward, whichever way the ridge runs. */
  const roof = (shape: 'gable' | 'saw' | 'vault', ridge: 'across' | 'outward', a: number, o: number, y: number, w: number, high: number, d: number, color: number) =>
    parts.push({
      shape, ...at(a, o), y, h: high, color,
      w: ridge === 'outward' ? w : d, d: ridge === 'outward' ? d : w,
      yaw: ridge === 'outward' ? Math.atan2(-fx, -fz) : Math.atan2(-fz, fx),
    });
  /** A conveyor `thick` across, from its low end at (a0, o) to its high end at a1, as far along the frontage. */
  const belt = (a0: number, a1: number, o: number, y: number, rise: number, thick: number, color: number) =>
    parts.push({
      shape: 'belt', ...at((a0 + a1) / 2, o), y, w: Math.abs(a1 - a0), h: rise, d: thick, color,
      yaw: Math.atan2(-fx, -fz) + (a1 < a0 ? Math.PI : 0),
    });
  const block = (a: number, o: number, w: number, d: number, high: number, rise: number, color: number, roofColor: number) =>
    blocks.push({ ...at(a, o), ...size(w, d), h: high, roof: rise, color, roofColor });

  const flatRoof = (a: number, o: number, y: number, w: number, d: number, color: number) => {
    box(a, o, y, w + 0.025, 0.045, d + 0.025, TRIM);
    box(a, o, y + 0.045, w - 0.04, 0.01, d - 0.04, color);
  };
  /** Ribs standing proud of front and back, each one box right through the building; clear of the side walls, whose windows they would hide. */
  const ribs = (a: number, o: number, w: number, high: number, d: number, pitch: number, color: number) => {
    const n = Math.max(1, Math.round(w / pitch));
    for (let i = 0; i <= n; i++) box(a + (i / n - 0.5) * (w - 0.04), o, 0, 0.022, high, d + 0.02, color);
  };
  /** Roller shutters along the frontage from a0 to a1 of a wall whose face is at `face`. */
  const shutters = (a0: number, a1: number, face: number, color: number, high: number, pitch = 0.36) => {
    const n = Math.max(1, Math.floor((a1 - a0) / pitch));
    const w = Math.min(0.26, (a1 - a0) * 0.72 / n);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i + 0.5) * (a1 - a0) / n;
      box(a, face + 0.008, 0, w + 0.035, high + 0.02, 0.03, TRIM);
      box(a, face + 0.016, 0, w, high, 0.03, color);
      for (let slat = 1; slat < 4; slat++) box(a, face + 0.018, high * slat / 4, w, 0.008, 0.03, DARK);
    }
    box((a0 + a1) / 2, face + 0.05, high + 0.05, a1 - a0, 0.018, 0.1, DARK);
  };
  const vents = (count: number, a: number, o: number, y: number, w: number, d: number) => {
    for (let i = 0; i < count; i++) {
      const va = a + ((i + 0.5) / count - 0.5) * w, vo = o + (draw(30 + i) - 0.5) * d;
      drum(va, vo, y, 0.07, 0.11, choose(40 + i, STEEL));
      drum(va, vo, y + 0.11, 0.095, 0.02, 0x6d7276);
    }
  };
  const chimney = (a: number, o: number, top: number, across: number, color: number, band: number) => {
    drum(a, o, 0, across * 1.3, top * 0.3, color);
    drum(a, o, 0, across, top, color);
    drum(a, o, top - 0.2, across * 1.05, 0.07, band);
    drum(a, o, top - 0.05, across * 1.12, 0.056, band);
  };

  switch (family) {
    case 'warehouse': {
      // A clad shed with a pitched roof, loading from the street, and an office at one corner.
      const clad = choose(1, CLADDING), metal = choose(2, METAL_ROOF);
      const hall = depth * 0.86, o = -(depth - hall) / 2, face = o + hall / 2;
      const eaves = h * 0.82, rise = Math.min(span, hall) * 0.2;
      const ridge = draw(3) < 0.35 || span < hall ? 'outward' : 'across';
      block(0, o, span, hall, eaves, rise, clad, metal);
      put('box', 0, o, 0, span, eaves, hall, clad);
      box(0, o, 0, span + 0.016, 0.09, hall + 0.016, CONCRETE);
      box(0, o, eaves * 0.76, span + 0.01, 0.07, hall + 0.01, GLASS);
      ribs(0, o, span, eaves, hall, 0.3, new THREE.Color(clad).multiplyScalar(0.86).getHex());
      roof('gable', ridge, 0, o, eaves, span + 0.04, rise, hall + 0.04, metal);
      if (level > 1) {
        const [w, d] = ridge === 'across' ? [span * 0.7, 0.07] : [0.07, hall * 0.7];
        box(0, o, eaves + rise - 0.03, w, 0.07, d, TRIM);
      }
      const office = Math.min(0.4, span * 0.36), high = Math.min(0.34, eaves * 0.6);
      const oa = side * ((span - office) / 2 - 0.02), od = depth - hall + 0.1, oo = (depth - od) / 2;
      block(oa, oo, office, od, high, 0.06, 0xd9d4c6, metal);
      put('office', oa, oo, 0, office, high, od, 0xd9d4c6);
      flatRoof(oa, oo, high, office, od, metal);
      const free = span - office - 0.06;
      shutters(-side * span / 2 - (side > 0 ? 0 : free), -side * span / 2 + (side > 0 ? free : 0), face, choose(4, ACCENT), Math.min(0.28, eaves * 0.55));
      break;
    }

    case 'sawtooth': {
      // A brick mill under north lights, with its boiler chimney.
      const brick = choose(1, BRICK), metal = choose(2, METAL_ROOF);
      const eaves = h * 0.84, teeth = Math.max(2, Math.round(span / 0.36)), tooth = span / teeth, rise = 0.21;
      block(0, 0, span, depth, eaves, rise * 0.6, brick, metal);
      put('wall', 0, 0, 0, span, eaves, depth, brick);
      ribs(0, 0, span, eaves, depth, tooth, new THREE.Color(brick).multiplyScalar(0.82).getHex());
      box(0, 0, eaves, span + 0.03, 0.03, depth + 0.03, TRIM);
      for (let i = 0; i < teeth; i++) {
        const a = (i + 0.5) * tooth - span / 2;
        roof('saw', 'outward', a, 0, eaves + 0.03, tooth, rise, depth, metal);
        box(a - tooth / 2, 0, eaves + 0.05, 0.016, rise * 0.72, depth * 0.94, GLASS);
        // A pale ridge tells the teeth apart from their sloping side too.
        box(a - tooth / 2 + 0.006, 0, eaves + 0.03 + rise - 0.012, 0.028, 0.024, depth + 0.012, TRIM);
      }
      shutters(side > 0 ? -span / 2 + 0.04 : 0, side > 0 ? 0 : span / 2 - 0.04, depth / 2, choose(4, ACCENT), 0.24);
      chimney(side * (span / 2 - 0.12), -depth / 2 + 0.12, h + 0.55 + level * 0.12, 0.11, brick, 0x5c443b);
      break;
    }

    case 'vaults': {
      // Arched halls side by side, each with a tall sliding door.
      const clad = choose(1, draw(5) < 0.5 ? PALE : CLADDING), metal = choose(2, STEEL);
      const bays = Math.min(3, Math.max(1, Math.round(span / 0.58))), bay = span / bays;
      const eaves = Math.min(h * 0.62, 0.85), rise = Math.min(0.34, bay * 0.42);
      block(0, 0, span, depth, eaves, rise * 0.75, clad, metal);
      put('wall', 0, 0, 0, span, eaves, depth, clad);
      const accent = choose(4, ACCENT);
      for (let i = 0; i < bays; i++) {
        const a = (i + 0.5) * bay - span / 2;
        roof('vault', 'outward', a, 0, eaves, bay * 0.99, rise, depth + 0.03, metal);
        // Roof hoops, and a fanlight in the arch.
        for (const o of [-0.3, 0, 0.3]) roof('vault', 'outward', a, o * depth, eaves, bay, rise + 0.012, 0.025, 0x8b9297);
        roof('vault', 'outward', a, depth / 2 + 0.012, eaves + 0.02, bay * 0.62, rise * 0.62, 0.02, GLASS);
        const w = bay * 0.56, high = eaves * 0.8;
        box(a, depth / 2 + 0.008, 0, w + 0.035, high + 0.02, 0.03, TRIM);
        box(a, depth / 2 + 0.016, 0, w, high, 0.03, accent);
        box(a, depth / 2 + 0.018, 0, 0.012, high, 0.03, DARK);
      }
      break;
    }

    case 'silos': {
      // A process house beside a yard of silos or squat tanks, which fills up with its level.
      const wall = choose(1, [...PALE, ...CLADDING]), steel = choose(2, STEEL), tanks = draw(3) < 0.4;
      const house = span * (span > 1.2 ? 0.46 : 0.5), ha = side * (span - house) / 2;
      block(ha, 0, house, depth, h, 0.06, wall, 0x646a70);
      put('wall', ha, 0, 0, house, h, depth, wall);
      flatRoof(ha, 0, h, house, depth, 0x646a70);
      put('wall', ha - side * house * 0.14, -depth * 0.2, h + 0.05, house * 0.55, 0.3, depth * 0.4, wall);
      box(ha - side * house * 0.14, -depth * 0.2, h + 0.35, house * 0.58, 0.025, depth * 0.43, TRIM);
      vents(2, ha, depth * 0.24, h + 0.05, house * 0.7, depth * 0.2);
      shutters(ha - house / 2 + 0.03, ha + house / 2 - 0.03, depth / 2, choose(4, ACCENT), 0.26);
      const yard = span - house - 0.04, ya = -side * (span - yard) / 2;
      const pitch = tanks ? 0.42 : 0.3;
      const cols = Math.max(1, Math.floor(yard / pitch)), rows = Math.max(1, Math.floor(depth / pitch));
      const across = Math.min(yard / cols, depth / rows) * 0.88;
      const high = tanks ? Math.min(0.5, 0.26 + h * 0.12) : h * (0.8 + draw(6) * 0.2) + 0.1;
      const count = Math.ceil(cols * rows * (0.4 + level * 0.2));
      const band = choose(5, ACCENT);
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / cols), col = i % cols;
        // Nearest the house first.
        const a = ya + side * (0.5 - (col + 0.5) / cols) * yard, o = ((row + 0.5) / rows - 0.5) * depth;
        drum(a, o, 0, across * 1.06, 0.03, CONCRETE);
        drum(a, o, 0, across, high, steel, true);
        drum(a, o, high * 0.72, across * 1.015, tanks ? 0.05 : 0.08, band);
        put('cone', a, o, high, across * 1.03, across * (tanks ? 0.14 : 0.34), across * 1.03, choose(7, [0x9aa1a5, 0x7d858a]));
      }
      // The pipe that feeds each row from the house.
      for (let row = 0; row < Math.ceil(count / cols); row++) {
        const reach = (Math.min(cols, count - row * cols) - 0.5) / cols * yard + 0.06;
        box(ya + side * (yard / 2 + 0.06 - reach / 2), ((row + 0.5) / rows - 0.5) * depth, high * 0.9, reach, 0.028, 0.028, band);
      }
      break;
    }

    case 'foundry': {
      // A tall furnace hall under a raised clerestory, low casting shops in front, and banded stacks between.
      const wall = choose(1, [0x6b7278, 0x7f7468, 0x59666b, 0x8a8f90]), brick = choose(2, BRICK);
      const hall = depth * 0.58, ho = -(depth - hall) / 2, tall = h * 1.12;
      const shop = depth - hall, so = (depth - shop) / 2, low = Math.max(0.34, h * 0.48);
      block(0, ho, span, hall, tall, 0.14, wall, METAL_ROOF[0]);
      block(0, so, span, shop, low, 0.06, brick, METAL_ROOF[0]);
      put('wall', 0, ho, 0, span, tall, hall, wall);
      ribs(0, ho, span, tall, hall, 0.34, new THREE.Color(wall).multiplyScalar(0.78).getHex());
      flatRoof(0, ho, tall, span, hall, METAL_ROOF[0]);
      box(0, ho, tall + 0.05, span * 0.78, 0.1, hall * 0.36, GLASS);
      roof('gable', 'across', 0, ho, tall + 0.15, span * 0.82, 0.07, hall * 0.44, METAL_ROOF[0]);
      put('wall', 0, so, 0, span, low, shop, brick);
      flatRoof(0, so, low, span, shop, METAL_ROOF[1]);
      shutters(-span / 2 + 0.04, span / 2 - 0.04, depth / 2, 0x4c555b, Math.min(0.25, low * 0.7), 0.42);
      const stacks = Math.min(3, Math.max(1, Math.floor(span / 0.6))) + (level > 2 ? 1 : 0);
      const top = tall + 0.45 + draw(6) * 0.25, band = choose(4, [0xb8423a, 0xc9682c, 0x6d4a40]);
      for (let i = 0; i < stacks; i++) {
        const a = side * (span / 2 - 0.13 - i * 0.2);
        if (Math.abs(a) > span / 2 - 0.08) break;
        chimney(a, ho + hall / 2 + 0.08, top - i * 0.1, 0.1, TRIM, band);
      }
      // A flue from the shops up into the furnace hall.
      const flue = -side * span * 0.26;
      box(flue, ho + hall / 2 + 0.06, low + 0.05, 0.1, tall * 0.72 - low, 0.09, STEEL[1]);
      break;
    }

    case 'logistics': {
      // A pale modern hub: painted parapet, glazed office corner, docks, and panels on the roof.
      const pale = choose(1, PALE), accent = choose(4, ACCENT);
      const body = h * 0.74, hall = depth * 0.9, o = -(depth - hall) / 2;
      block(0, o, span, hall, body, 0.06, pale, 0x8b9196);
      box(0, o, 0, span, body, hall, pale);
      box(0, o, 0, span + 0.012, 0.07, hall + 0.012, DARK);
      box(0, o, body - 0.1, span + 0.014, 0.1, hall + 0.014, accent);
      flatRoof(0, o, body, span, hall, 0x8b9196);
      const office = Math.min(0.56, span * 0.4), od = Math.min(0.5, depth * 0.5), high = Math.max(0.5, h * 0.95);
      const oa = side * (span - office) / 2, oo = (depth - od) / 2;
      block(oa, oo, office, od, high, 0.06, 0xbfc9cf, 0x646a70);
      put('office', oa, oo, 0, office, high, od, 0xbfc9cf);
      flatRoof(oa, oo, high, office, od, 0x646a70);
      box(oa, oo + od / 2 + 0.05, 0.25, office * 0.5, 0.02, 0.1, accent);
      const free = span - office - 0.05;
      shutters(-side * span / 2 - (side > 0 ? 0 : free), -side * span / 2 + (side > 0 ? free : 0), o + hall / 2, 0xe9eae6, 0.24, 0.3);
      // Panels cover the roof behind the office, more rows as it grows.
      const back = -depth / 2 + 0.06, room = depth - od - 0.12;
      const rows = Math.max(1, Math.min(level + 1, Math.floor(room / 0.14)));
      for (let i = 0; i < rows; i++) {
        box(-side * span * 0.08, back + (i + 0.5) * room / rows, body + 0.06, span * 0.72, 0.022, 0.08, 0x243c5c);
      }
      box(side * span * 0.4, back + room / 2, body + 0.05, 0.13, 0.1, Math.min(0.18, room * 0.8), STEEL[0]);
      break;
    }

    case 'refinery': {
      // A control room, then distillation columns, round gas tanks and a flare among pipe racks.
      const office = Math.max(0.2, span * 0.3), oa = side * (span - office) / 2, high = Math.min(0.62, h * 0.6);
      const wall = choose(1, PALE), steel = choose(2, STEEL), band = choose(4, ACCENT);
      block(oa, 0, office, depth, high, 0.06, wall, 0x646a70);
      put('wall', oa, 0, 0, office, high, depth, wall);
      flatRoof(oa, 0, high, office, depth, 0x646a70);
      vents(2, oa, 0, high + 0.05, office * 0.6, depth * 0.5);
      shutters(oa - office / 2 + 0.02, oa + office / 2 - 0.02, depth / 2, band, 0.24);
      const yard = span - office - 0.04, ya = -side * (span - yard) / 2;
      box(ya, 0, 0, yard, 0.012, depth, 0x8e8d88);
      // Columns along the back, each with its platforms.
      const columns = Math.max(1, Math.min(2 + level, Math.floor(yard / 0.2)));
      const across = Math.min(0.13, yard / columns * 0.62);
      for (let i = 0; i < columns; i++) {
        const a = ya + ((i + 0.5) / columns - 0.5) * yard, o = -depth / 2 + 0.1;
        const top = h * (0.95 + draw(50 + i) * 0.55) + 0.15;
        drum(a, o, 0, across * 1.35, 0.06, CONCRETE);
        drum(a, o, 0, across, top, steel, true);
        put('cone', a, o, top, across, 0.06, across, steel);
        for (const t of [0.45, 0.75]) drum(a, o, top * t, across * 1.45, 0.018, band);
      }
      // Pipe rack in front of them, on legs.
      const rack = -depth / 2 + 0.235;
      for (const t of [-0.46, 0, 0.46]) box(ya + t * yard, rack, 0, 0.018, 0.3, 0.07, DARK);
      for (let i = 0; i < 3; i++) box(ya + side * 0.03, rack + (i - 1) * 0.026, 0.3, yard, 0.018, 0.016, [steel, band, 0xc0b074][i]);
      // Round tanks towards the street.
      const room = depth - 0.36, tanks = Math.max(1, Math.floor(yard / 0.36));
      const ball = Math.min(0.34, yard / tanks * 0.86, room * 0.9), to = depth / 2 - room / 2;
      for (let i = 0; i < tanks; i++) {
        const a = ya + ((i + 0.5) / tanks - 0.5) * yard;
        drum(a, to, 0, ball * 0.62, ball * 0.4 + 0.07, 0x9aa1a5, true);
        put('sphere', a, to, 0.07, ball, ball, ball, choose(60 + i, [0xe6e6e0, 0xd9dcda, 0xcfd6d8]), true);
        drum(a, to, 0.07 + ball * 0.47, ball * 1.03, 0.022, band);
      }
      if (level > 1) {
        const a = ya - side * (yard / 2 - 0.04), top = h + 0.75;
        drum(a, rack + 0.07, 0, 0.034, top, DARK);
        put('cone', a, rack + 0.07, top, 0.06, 0.13, 0.06, 0xf0913a);
      }
      break;
    }

    case 'containers': {
      // Stacks of boxes under a travelling crane, and a gatehouse.
      const office = Math.max(0.17, Math.min(0.4, span * 0.28)), od = Math.min(0.5, depth * 0.6), high = Math.min(0.64, h * 0.75);
      const oa = side * (span - office) / 2, oo = (depth - od) / 2, wall = choose(1, PALE), accent = choose(4, ACCENT);
      block(oa, oo, office, od, high, 0.06, wall, 0x646a70);
      put('office', oa, oo, 0, office, high, od, wall);
      flatRoof(oa, oo, high, office, od, 0x646a70);
      box(oa, oo, high - 0.05, office + 0.012, 0.05, od + 0.012, accent);
      const yard = span - office - 0.06, ya = -side * (span - yard) / 2;
      box(ya, 0, 0, yard, 0.012, depth, 0x77797a);
      const container = FREIGHT_CONTAINER_20;
      const across = yard >= container.w + .03;
      const boxWidth = across ? container.w : container.d;
      const boxDepth = across ? container.d : container.w;
      const cols = Math.floor(yard / (boxWidth + .03));
      const rows = Math.floor((depth - .06) / (boxDepth + .025));
      const tiers = Math.min(4, level + (h > 1 ? 1 : 0));
      for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
        const i = col * rows + row;
        // Some bays stand empty, but never the first.
        const tall = i ? Math.floor(draw(70 + i) * (tiers + 1)) : tiers;
        const a = ya + ((col + 0.5) / cols - 0.5) * yard, o = ((row + 0.5) / rows - 0.5) * (depth - 0.06);
        for (let tier = 0; tier < tall; tier++) {
          const color = choose(100 + i * 5 + tier, CRATES);
          const y = .012 + tier * container.h;
          put('box', a, o, y, boxWidth, container.h, boxDepth, color, true);
          const fittings = new THREE.Color(color).multiplyScalar(.7).getHex();
          for (const end of [-1, 1]) {
            box(a + (across ? end * (boxWidth / 2 - .008) : 0), o + (across ? 0 : end * (boxDepth / 2 - .008)),
              y + .008, across ? .014 : boxWidth * .96, container.h - .016, across ? boxDepth * .96 : .014, fittings);
          }
        }
      }
      const clear = 0.17 + tiers * container.h, ca = ya + (draw(6) - 0.5) * yard * 0.5;
      for (const o of [-1, 1]) {
        for (const a of [-1, 1]) box(ca + a * 0.07, o * (depth / 2 - 0.012), 0, 0.024, clear, 0.024, accent);
        box(ca, o * (depth / 2 - 0.012), 0.03, 0.2, 0.03, 0.03, DARK);
      }
      for (const a of [-1, 1]) box(ca + a * 0.07, 0, clear, 0.028, 0.05, depth + 0.06, accent);
      box(ca, (draw(7) - 0.5) * depth * 0.6, clear + 0.03, 0.18, 0.06, 0.1, 0xe8e6dc);
      break;
    }

    case 'datacentre': {
      // Windowless halls striped with louvres, under rows of coolers, with generators beside them.
      const wall = choose(1, [0x4a5158, 0xd5d9da, 0x5d6b78, 0xb9c0c3]), accent = choose(4, ACCENT);
      const lobby = Math.min(0.42, span * 0.38), front = Math.min(0.2, depth * 0.26), hall = depth - front;
      const body = Math.min(h * 0.8, 1.1), o = -front / 2;
      block(0, o, span, hall, body, 0.14, wall, 0x7c8388);
      put('box', 0, o, 0, span, body, hall, wall);
      const louvres = Math.max(2, Math.round(span / 0.2));
      for (let i = 0; i < louvres; i++)
        box(((i + 0.5) / louvres - 0.5) * (span - 0.04), o, 0.12, span / louvres * 0.5, body - 0.24, hall + 0.014, new THREE.Color(wall).multiplyScalar(0.62).getHex());
      box(0, o, body - 0.06, span + 0.016, 0.022, hall + 0.016, accent);
      flatRoof(0, o, body, span, hall, 0x7c8388);
      const cols = Math.max(1, Math.floor(span / 0.24)), rows = Math.max(1, Math.min(1 + level, Math.floor(hall / 0.2)));
      for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
        const a = ((col + 0.5) / cols - 0.5) * (span - 0.06), co = o + ((row + 0.5) / rows - 0.5) * (hall - 0.06);
        box(a, co, body + 0.055, 0.17, 0.085, 0.12, STEEL[0]);
        for (const k of [-1, 1]) drum(a + k * 0.04, co, body + 0.14, 0.066, 0.01, DARK);
      }
      const la = side * (span - lobby) / 2, lo = depth / 2 - front / 2 - 0.01, high = Math.min(0.36, body * 0.8);
      block(la, lo, lobby, front, high, 0.06, 0xc6cdd2, 0x646a70);
      put('office', la, lo, 0, lobby, high, front + 0.01, 0xc6cdd2);
      flatRoof(la, lo, high, lobby - 0.02, front, 0x646a70);
      const free = span - lobby - 0.06, sets = Math.max(1, Math.floor(free / 0.2));
      for (let i = 0; i < sets; i++) {
        const a = -side * (span / 2 - (i + 0.5) * free / sets);
        put('box', a, lo, 0, Math.min(0.15, free / sets * 0.8), 0.13, front * 0.7, 0xd8d6c8, true);
        drum(a, lo, 0.13, 0.028, 0.1, DARK);
      }
      break;
    }

    case 'brewery': {
      // A brick brewhouse with a hipped lantern, copper kettles behind glass, and fermenters outside.
      const brick = choose(1, BRICK), metal = choose(2, METAL_ROOF), copper = choose(3, COPPER);
      const house = span * 0.62, ha = side * (span - house) / 2, eaves = h * 0.86;
      const rise = Math.min(house, depth) * 0.3;
      block(ha, 0, house, depth, eaves, rise * 0.6, brick, metal);
      put('wall', ha, 0, 0, house, eaves, depth, brick);
      for (const y of [0.4, 1]) box(ha, 0, eaves * y - 0.03, house + 0.02, 0.03, depth + 0.02, TRIM);
      roof('gable', 'outward', ha, 0, eaves, house + 0.03, rise, depth + 0.03, metal);
      put('wall', ha, -depth * 0.12, eaves + rise * 0.55, house * 0.34, rise * 0.45 + 0.16, depth * 0.3, brick);
      roof('gable', 'outward', ha, -depth * 0.12, eaves + rise + 0.16, house * 0.4, 0.09, depth * 0.34, copper);
      // The round window and sign in the gable.
      const sign = choose(4, ACCENT);
      box(ha, depth / 2 + 0.01, eaves * 0.74, house * 0.6, 0.075, 0.02, sign);
      box(ha, depth / 2 + 0.013, eaves * 0.74 + 0.028, house * 0.46, 0.018, 0.02, TRIM);
      shutters(ha - house / 2 + 0.03, ha + house / 2 - 0.03, depth / 2, 0x5b4032, Math.min(0.25, eaves * 0.5));
      const yard = span - house - 0.03, ya = -side * (span - yard) / 2;
      const cols = Math.max(1, Math.floor(yard / 0.25)), rows = Math.max(1, Math.floor(depth / 0.27));
      const across = Math.min(yard / cols, depth / rows) * 0.84, count = Math.ceil(cols * rows * (0.4 + level * 0.2));
      for (let i = 0; i < count; i++) {
        const a = ya + side * (0.5 - (i % cols + 0.5) / cols) * yard, o = ((Math.floor(i / cols) + 0.5) / rows - 0.5) * depth;
        const kettle = i % 3 === 0, high = kettle ? Math.min(0.34, h * 0.4) : h * 0.72, color = kettle ? copper : STEEL[0];
        for (const k of [-1, 1]) box(a + k * across * 0.3, o, 0, 0.018, 0.06, across * 0.7, DARK);
        drum(a, o, 0.05, across, high, color, true);
        put('sphere', a, o, 0.05 + high - across * 0.28, across, across * 0.56, across, color);
        drum(a, o, 0.05 + high, 0.03, across * 0.28 + 0.07, color);
      }
      chimney(ha + side * (house / 2 - 0.09), -depth / 2 + 0.1, h + 0.5 + level * 0.06, 0.085, brick, TRIM);
      break;
    }

    case 'concrete': {
      // A batching tower fed by a conveyor from heaps of sand and gravel.
      const wall = choose(1, [0xb9b5a9, 0x8f989c, 0xc2924c, 0x6688a0]), accent = choose(4, ACCENT);
      const tower = Math.max(0.2, Math.min(0.5, span * 0.34)), td = Math.min(0.62, depth * 0.8), tall = h * 1.1 + 0.12;
      const ta = side * (span - tower) / 2, to = -(depth - td) / 2;
      block(ta, to, tower, td, tall, 0.06, wall, 0x7d8388);
      box(ta, to, 0, tower + 0.014, 0.1, td + 0.014, CONCRETE);
      put('wall', ta, to, 0, tower, tall, td, wall);
      flatRoof(ta, to, tall, tower, td, 0x7d8388);
      box(ta, to, tall * 0.62, tower + 0.016, 0.06, td + 0.016, accent);
      shutters(ta - tower / 2 + 0.01, ta + tower / 2 - 0.01, to + td / 2, DARK, 0.25);
      const yard = span - tower - 0.05, ya = -side * (span - yard) / 2;
      box(ya, 0, 0, yard, 0.012, depth, 0x9c988c);
      // Cement silos against the tower.
      const silo = Math.min(0.17, yard * 0.4), sa = ta - side * (tower / 2 + silo / 2 + 0.01);
      for (let i = 0; i < (level > 1 && depth > 0.5 ? 2 : 1); i++) {
        const o = -depth / 2 + silo * (0.6 + i * 1.1);
        drum(sa, o, 0, silo, tall * 0.8, STEEL[i % 3], true);
        put('cone', sa, o, tall * 0.8, silo * 1.04, 0.07, silo * 1.04, accent);
      }
      // Heaps between bay walls, then the conveyor over them.
      const bays = Math.max(1, Math.min(3, Math.floor(depth / 0.32))), bay = depth / bays;
      const heap = Math.min(bay * 0.86, yard * 0.62), pa = ya - side * (yard - heap) / 2;
      for (let i = 0; i < bays; i++) {
        const o = ((i + 0.5) / bays - 0.5) * depth;
        put('cone', pa, o, 0.01, heap, heap * (0.4 + draw(80 + i) * 0.2), heap, [0xcdb27a, 0x8d8f8e, 0xa08a6c][(i + Math.floor(draw(8) * 3)) % 3], true);
        if (i) box(pa, o - bay / 2, 0, heap, 0.13, 0.026, CONCRETE);
      }
      const low = pa, top = ta - side * (tower / 2 - 0.03), bo = to + td * 0.2;
      belt(low, top, bo, 0.1, tall * 0.8, 0.075, accent);
      box(low, bo, 0, 0.11, 0.2, 0.12, DARK);
      for (const t of [0.4, 0.7]) box(low + (top - low) * t, bo, 0, 0.018, 0.1 + tall * 0.8 * t, 0.05, DARK);
      break;
    }

    case 'timber': {
      // An open-fronted sawmill beside stacked boards and logs.
      const { wood, metal, accent } = timberLook(draw);
      const mill = span * 0.56, ma = side * (span - mill) / 2, eaves = Math.min(h * 0.72, 0.95), rise = Math.min(mill, depth) * 0.26;
      block(ma, 0, mill, depth, eaves, rise * 0.6, wood, metal);
      put('wall', ma, 0, 0, mill, eaves, depth, wood);
      ribs(ma, 0, mill, eaves, depth, 0.13, new THREE.Color(wood).multiplyScalar(0.8).getHex());
      roof('gable', 'outward', ma, 0, eaves, mill + 0.04, rise, depth + 0.06, metal);
      box(ma, depth / 2 + 0.006, 0, mill * 0.66, eaves * 0.62, 0.03, 0x33291f);
      box(ma, depth / 2 + 0.012, eaves * 0.62, mill * 0.74, 0.04, 0.04, accent);
      const yard = span - mill - 0.04, ya = -side * (span - yard) / 2;
      box(ya, 0, 0, yard, 0.012, depth, 0xa38b68);
      const bays = Math.max(1, Math.floor(depth / 0.24)), long = yard * 0.9;
      for (let i = 0; i < bays; i++) {
        const o = ((i + 0.5) / bays - 0.5) * depth, deep = depth / bays * 0.7;
        const layers = 1 + Math.floor(draw(90 + i) * (level + 1));
        if (i % 2 === 0) {
          for (let k = 0; k < layers; k++) {
            put('box', ya, o, 0.03 + k * 0.1, long, 0.078, deep, pick(LUMBER, draw(110 + i * 4 + k)), true);
            for (const t of [-0.35, 0.35]) box(ya + t * long, o, 0.008 + k * 0.1, 0.022, 0.024, deep, 0x5c4630);
          }
        } else {
          // Logs pile up in a rounded heap, held by posts.
          roof('vault', 'across', ya, o, 0.01, long, 0.1 + layers * 0.05, deep, 0x6f5138);
          for (let k = 0; k < 3; k++) roof('vault', 'across', ya + (k - 1) * long * 0.34, o, 0.01, 0.02, 0.112 + layers * 0.05, deep + 0.02, 0x4d3a2a);
          put('box', ya, o, 0.01, long * 0.96, 0.07, deep * 0.8, 0x6f5138, true);
        }
      }
      // The sawdust cyclone on the roof.
      const ca = ma - side * mill * 0.22, co = -depth * 0.26;
      drum(ca, co, eaves, 0.13, rise + 0.2, STEEL[1]);
      put('cone', ca, co, eaves + rise + 0.2, 0.14, 0.07, 0.14, STEEL[1]);
      break;
    }
  }
  return { blocks, parts };
}

/** Unit prism along Z: a saw-tooth, upright on its -X side, a half-round vault, or a belt climbing towards +X. */
export function worksRoofGeometry(shape: 'saw' | 'vault' | 'belt'): THREE.BufferGeometry {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, 0);
  if (shape !== 'belt') outline.lineTo(0.5, 0);
  if (shape === 'belt') {
    outline.lineTo(0.5, 0.91);
    outline.lineTo(0.5, 1);
    outline.lineTo(-0.5, 0.09);
  } else if (shape === 'saw') outline.lineTo(-0.5, 1);
  else for (let i = 1; i < 12; i++) outline.lineTo(Math.cos(i / 12 * Math.PI) / 2, Math.sin(i / 12 * Math.PI));
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, steps: 1 }).translate(0, 0, -0.5);
}
