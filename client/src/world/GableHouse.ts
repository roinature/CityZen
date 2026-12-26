import * as THREE from 'three';
import { GABLE_HOUSE_MODULES, PACKED_UNIT } from './GableHouseModules.js';

export type GableHouseModule = keyof typeof GABLE_HOUSE_MODULES;

/** One rectangle of the house, with the street toward +z. */
export interface GableHouseBlock {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** The ridge runs across the frontage rather than towards it. */
  alongX: boolean;
  /** Where the front door sits across this block, for the block that has it. */
  door?: number;
}

export interface GableHousePart {
  module: GableHouseModule;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  color: number;
}

const TRIM = 0xfbf7ec, PANEL = 0xe4dccb, BRICK = 0x9c6b57, WHITE = 0xffffff;
const ACCENTS = [0x3f6b66, 0x8e4a3f, 0x47607a, 0x5e6e4a];
/** How far the chimney and roof trim rise above the ridge height given to the collision box. */
export const GABLE_CREST = 0.045;
/** How far the porch stands out, to stay clear of the sidewalk. */
const PORCH = 0.075;

/**
 * The modules that dress a gable house's walls, which the facade shader draws.
 * Windows follow that shader's grid for houses: panes 0.22 apart on floors 0.34 high.
 */
export function layoutGableHouse(
  blocks: readonly GableHouseBlock[], foot: number, wall: number, roofColor: number, seed: number,
): GableHousePart[] {
  const parts: GableHousePart[] = [];
  const accent = ACCENTS[Math.floor(seed * ACCENTS.length) % ACCENTS.length];
  const add = (module: GableHouseModule, x: number, y: number, z: number, sx: number, sy: number, sz: number, color = TRIM, yaw = 0) =>
    parts.push({ module, x, y, z, sx, sy, sz, yaw, color });
  const inside = (self: GableHouseBlock, x: number, z: number) => blocks.some(o => o !== self
    && Math.abs(x - o.x) < o.w / 2 + 0.004 && Math.abs(z - o.z) < o.d / 2 + 0.004);
  const roofs = blocks.map(b => ({ b, rise: Math.min(b.w, b.d) * 0.46 }));

  for (const roof of roofs) {
    const { b } = roof;
    const { alongX } = b;
    const length = alongX ? b.w : b.d;
    // A wing that runs into another block carries its roof back to that block's ridge, no higher than it.
    let from = -length * 0.55;
    const to = -from;
    let buried = false;
    for (const other of roofs) {
      if (other === roof || other.b.alongX === alongX) continue;
      const centre = alongX ? b.x : b.z, theirs = alongX ? other.b.x : other.b.z;
      const end = -length / 2 - 0.01;
      if (theirs < centre && inside(b, b.x + (alongX ? end : 0), b.z + (alongX ? 0 : end))) {
        from = theirs - centre;
        buried = true;
        roof.rise = Math.min(roof.rise, other.rise);
      }
    }
    const rise = roof.rise, top = foot + b.h, yaw = alongX ? Math.PI / 2 : 0;
    const across = (alongX ? b.d : b.w);
    const along = (o: number) => [b.x + (alongX ? o : 0), b.z + (alongX ? 0 : o)] as const;
    const [rx, rz] = along((from + to) / 2);
    // The eaves and ends stay inside the house's collision box, 0.07 past each wall.
    add('roof', rx, top, rz, across * 1.1, rise, to - from, roofColor, yaw);
    add('fascia', rx, top, rz, across * 1.1, rise, to - from, TRIM, yaw);
    for (const sign of [-1, 1]) {
      if (sign < 0 && buried) continue;
      const [vx, vz] = along(sign < 0 ? from : to);
      add('verge', vx, top, vz, across * 1.1, rise, 0.3, TRIM, yaw);
      const [gx, gz] = along(sign * (length / 2 - 0.006));
      add('gable-end', gx, top, gz, across, rise, 0.012, wall, yaw);
      const [ax, az] = along(sign * length / 2);
      add('vent', ax, top + rise * 0.2, az, 0.046, 0.05, 1, TRIM, alongX ? sign * Math.PI / 2 : sign > 0 ? 0 : Math.PI);
    }
  }

  for (const { b, rise } of roofs) {
    add('stone', b.x, foot - 0.002, b.z, b.w + 0.012, 0.026, b.d + 0.012, WHITE);
    const floors = Math.max(1, Math.floor(b.h / 0.34 + 0.2)), floor = b.h / floors;
    // Front, right, back and left: each face's outward normal.
    for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const span = nx ? b.d : b.w, reach = (nx ? b.w : b.d) / 2, yaw = Math.atan2(nx, nz);
      const spot = (along: number, off = 0) => [b.x + nx * (reach + off) + nz * along, b.z + nz * (reach + off) - nx * along] as const;
      const columns = Math.max(1, Math.floor(span / 0.22 + 0.25)), cell = span / columns;
      const door = nz === 1 ? b.door : undefined;
      const doorW = Math.min(0.105, span * 0.32), doorH = Math.min(0.23, b.h * 0.72);
      // The entrance bay takes in the door and every window it would otherwise stand in front of.
      let bay: [number, number] | undefined = door === undefined ? undefined : [door - doorW / 2 - 0.014, door + doorW / 2 + 0.014];
      for (let i = 0; i < columns; i++) {
        const a = (i + 0.5) * cell - span / 2;
        const covered = door !== undefined && Math.abs(a - door) < cell * 0.335 + doorW / 2;
        if (covered) bay = [Math.min(bay![0], a - cell * 0.35), Math.max(bay![1], a + cell * 0.35)];
        for (let j = 0; j < floors; j++) {
          if (covered && j === 0) continue;
          if ([a - cell * 0.34, a, a + cell * 0.34].some(s => inside(b, ...spot(s, 0.006)))) continue;
          const y = foot + (j + 0.28) * floor, paneW = cell * 0.56, paneH = floor * 0.52;
          const [x, z] = spot(a);
          add('window', x, y, z, paneW, paneH, 1, TRIM, yaw);
          for (const side of [-1, 1]) {
            const s = a + side * cell * 0.415;
            if ([s - cell * 0.065, s + cell * 0.065].some(v => inside(b, ...spot(v, 0.012)))) continue;
            const [sx, sz] = spot(s);
            add('shutter', sx, y, sz, cell * 0.12, paneH, 1, accent, yaw);
          }
          if (nz === 1 && j === 0) add('planter', x, y - 0.052, z, paneW * 1.3, 0.055, 1, WHITE, yaw);
        }
      }
      if (!bay || door === undefined) continue;
      const [left, right] = bay, wide = right - left, middle = (left + right) / 2;
      const bayTop = Math.min(b.h - 0.035, Math.max(doorH + 0.07, floor * 0.87));
      const flat = (module: GableHouseModule, along: number, y: number, off: number, w: number, h: number, d: number, color = TRIM) => {
        const [x, z] = spot(along, off);
        add(module, x, y, z, w, h, d, color, yaw);
      };
      // The door stands just behind the point an explorer enters at.
      flat('panel', middle, foot, 0.0095, wide, bayTop, 0.019, PANEL);
      for (const edge of [left + 0.007, right - 0.007]) flat('panel', edge, foot, 0.012, 0.014, bayTop, 0.024);
      flat('panel', middle, foot + bayTop - 0.012, 0.013, wide + 0.012, 0.018, 0.026);
      flat('door', door, foot + 0.008, 0.019, doorW, doorH - 0.008, 1, accent);
      flat('fitting', door, foot + 0.008, 0.019, doorW, doorH - 0.008, 1, WHITE);
      flat('glass', door, foot + doorH + 0.016, 0.02, doorW, Math.max(0.02, bayTop - doorH - 0.038), 0.003, WHITE);
      // Sidelights where the bay is wider than the door.
      for (const [start, end] of [[left + 0.022, door - doorW / 2 - 0.012], [door + doorW / 2 + 0.012, right - 0.022]]) {
        if (end - start < 0.025) continue;
        flat('glass', (start + end) / 2, foot + 0.09, 0.02, end - start, doorH - 0.09, 0.003, WHITE);
        flat('panel', (start + end) / 2, foot + 0.09, 0.0225, 0.006, doorH - 0.09, 0.003);
        flat('panel', (start + end) / 2, foot + 0.078, 0.023, end - start + 0.012, 0.012, 0.012);
        flat('panel', (start + end) / 2, foot + 0.02, 0.0205, end - start - 0.008, 0.043, 0.004);
      }
      // Porch: a gabled hood on two posts over the whole bay.
      const hoodY = foot + bayTop + 0.008, hoodRise = 0.058;
      flat('roof', middle, hoodY, PORCH / 2, wide * 1.08, hoodRise, PORCH + 0.008, roofColor);
      flat('fascia', middle, hoodY, PORCH / 2, wide * 1.08, hoodRise, PORCH + 0.008);
      flat('verge', middle, hoodY, PORCH + 0.004, wide * 1.08, hoodRise, 0.3);
      flat('gable-end', middle, hoodY, PORCH - 0.012, wide * 0.93, hoodRise, 0.008);
      flat('panel', middle, hoodY - 0.02, PORCH - 0.012, wide, 0.02, 0.014);
      for (const edge of [left + 0.007, right - 0.007]) {
        flat('panel', edge, foot, PORCH - 0.012, 0.014, hoodY - foot - 0.004, 0.014);
        flat('stone', edge, foot - 0.002, PORCH - 0.012, 0.024, 0.024, 0.024, WHITE);
      }
      flat('stone', middle, foot - 0.026, PORCH / 2 + 0.003, wide + 0.02, 0.036, PORCH + 0.01, WHITE);
      flat('stone', door, foot - 0.028, PORCH + 0.016, doorW + 0.03, 0.022, 0.024, WHITE);
    }
    if (b.door !== undefined) add('chimney', b.x + b.w * 0.24, foot + b.h, b.z + b.d * 0.16, 0.052, rise + 0.038, 0.052, BRICK);
    else add('downpipe', b.x + b.w / 2 - 0.016, foot, b.z + b.d / 2, 1, b.h, 1, WHITE);
  }
  return parts;
}

const cache = new Map<GableHouseModule, THREE.BufferGeometry>();

function shared(module: GableHouseModule) {
  let geometry = cache.get(module);
  if (!geometry) {
    cache.set(module, geometry = buildModule(module));
    geometry.computeBoundingBox();
  }
  return geometry;
}

export function gableHouseGeometry(module: GableHouseModule) {
  return shared(module).clone();
}

/** The module's own bounds, before a part's matrix. */
export function gableHouseBounds(module: GableHouseModule) {
  return shared(module).boundingBox!.clone();
}

/** Unpacks a module modelled in gable-house.pipe: flat-shaded, coloured by vertex. */
function buildModule(module: GableHouseModule) {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [color, packed] of GABLE_HOUSE_MODULES[module]) {
    const bytes = Uint8Array.from(atob(packed as string), c => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < bytes.length; i += 2) positions.push(view.getInt16(i, true) / PACKED_UNIT);
    for (let i = 0; i < bytes.length; i += 6) colors.push(...color as number[]);
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Unshared corners, so every face gets its own normal.
  geometry.computeVertexNormals();
  return geometry;
}
