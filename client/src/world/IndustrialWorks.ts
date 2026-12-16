import * as THREE from 'three';

/**
 * Kinds of industrial building. Each lot takes one from its position and keeps
 * it as it develops. 'classic' is the plain works with ridged roof lights that
 * CityBuildings draws itself; the others are laid out here.
 */
export const WORKS_FAMILIES = ['warehouse', 'sawtooth', 'silos', 'classic', 'vaults', 'foundry', 'logistics'] as const;
export type WorksFamily = typeof WORKS_FAMILIES[number];

/**
 * `wall` has strip windows and `office` a glazed ground floor below rows of windows; `box` is blank.
 * `gable`, `saw` and `vault` are roofs: `w` across their profile, `d` along the ridge, turned by `yaw`.
 */
export type WorksShape = 'wall' | 'office' | 'box' | 'drum' | 'cone' | 'gable' | 'saw' | 'vault';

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
const CONCRETE = 0xb4b2ab, TRIM = 0xd9d8d1, GLASS = 0x86a9ba, DARK = 0x3b4146;

/** Neighbouring lots differ: along a row or column the family only repeats after several cells. */
export function worksFamily(x: number, z: number, hash: (x: number, z: number, salt: number) => number): WorksFamily {
  const n = WORKS_FAMILIES.length;
  // Shifted from one patch of town to the next, so that the sequence does not show.
  const shift = Math.floor(hash(Math.floor(x / 4), Math.floor(z / 4), 201) * n);
  return WORKS_FAMILIES[(((x + 3 * z + shift) % n) + n) % n];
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
    drum(a, o, top - 0.05, across * 1.12, 0.05, band);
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
  }
  return { blocks, parts };
}

/** Unit prism with its ridge along Z: a saw-tooth, upright on its -X side, or a half-round vault. */
export function worksRoofGeometry(shape: 'saw' | 'vault'): THREE.BufferGeometry {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, 0);
  outline.lineTo(0.5, 0);
  if (shape === 'saw') outline.lineTo(-0.5, 1);
  else for (let i = 1; i < 12; i++) outline.lineTo(Math.cos(i / 12 * Math.PI) / 2, Math.sin(i / 12 * Math.PI));
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false, steps: 1 }).translate(0, 0, -0.5);
}
