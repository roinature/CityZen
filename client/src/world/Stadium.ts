import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL_METRES, UNITS_PER_METRE } from '@cityzen/shared';
import type { CityStyle } from './CityStyle.js';

/** Footprint in cells (12 × 10 = 144 m × 120 m at 12 m/cell). */
export const STADIUM_CELLS_W = 12;
export const STADIUM_CELLS_D = 10;
export const STADIUM_METRES_W = STADIUM_CELLS_W * CELL_METRES; // 144 m
export const STADIUM_METRES_D = STADIUM_CELLS_D * CELL_METRES; // 120 m

/** Key vertical levels in metres above the lot pad. */
export const STADIUM_FLOOR_Y = 0.30;
export const STADIUM_TUNNEL_CLEAR_Y = 4.20;
export const STADIUM_CONCOURSE_Y = 7.20;
export const STADIUM_UPPER_BASE_Y = 10.40;
export const STADIUM_UPPER_TOP_Y = 16.80;
export const STADIUM_ROOF_Y = 21.50;

/** Key horizontal bounds in metres (centered at 0, 0). */
const HALF_W = STADIUM_METRES_W / 2; // 72
const HALF_D = STADIUM_METRES_D / 2; // 60
const PITCH_HALF_X = 48; // 96 m regulation FIFA length
const PITCH_HALF_Z = 31; // 62 m regulation FIFA width
const FIELD_HALF_X = 52; // 104 m including run-off
const FIELD_HALF_Z = 36; // 72 m including run-off
const BOWL_OUTER_X = 64; // East/West stand outer wall
const BOWL_OUTER_Z = 52; // North/South stand outer wall
const CONCOURSE_W = 3.5; // Walkable ring width behind lower bowl
const TUNNEL_HALF = 4.5; // 9 m wide cardinal entry tunnels

/** Axis-aligned collision box in local metres (Y up, centered at 0,0). */
export interface StadiumCollisionPart {
  name: string;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  walkable?: boolean;
  /** Optional ramp slope: rises from `low` (metres) up to `max[1]` along `(dirX, dirZ)` in local space. */
  slope?: { low: number; dirX: number; dirZ: number };
}

/** Collects vertex-colored geometries into a single batched mesh per material. */
class Batch {
  private readonly geos: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void {
    const geo = geometry.index ? geometry.toNonIndexed() : geometry;
    if (geo !== geometry) geometry.dispose();
    // Custom ramp geometries have no UVs; drop UVs everywhere so mergeGeometries attributes match.
    if (geo.hasAttribute('uv')) geo.deleteAttribute('uv');
    const { r, g, b } = new THREE.Color(color);
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.translate(x, y, z);
    this.geos.push(geo);
  }

  box(w: number, h: number, d: number, color: number, x: number, y: number, z: number): void {
    this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
  }

  slab(x0: number, z0: number, x1: number, z1: number, y: number, h: number, color: number): void {
    this.box(x1 - x0, h, z1 - z0, color, (x0 + x1) / 2, y, (z0 + z1) / 2);
  }

  cylinder(rt: number, rb: number, h: number, segs: number, color: number, x: number, y: number, z: number): void {
    this.add(new THREE.CylinderGeometry(rt, rb, h, segs), color, x, y + h / 2, z);
  }

  /** A solid wedge/ramp rising along `dir` ('+x' | '-x' | '+z' | '-z') from `yLow` to `yHigh`. */
  ramp(
    x0: number, z0: number, x1: number, z1: number,
    yBase: number, yLow: number, yHigh: number,
    dir: '+x' | '-x' | '+z' | '-z',
    color: number,
  ): void {
    const h00 = dir === '+x' ? yLow : dir === '-x' ? yHigh : dir === '+z' ? yLow : yHigh;
    const h10 = dir === '+x' ? yHigh : dir === '-x' ? yLow : dir === '+z' ? yLow : yHigh;
    const h01 = dir === '+x' ? yLow : dir === '-x' ? yHigh : dir === '+z' ? yHigh : yLow;
    const h11 = dir === '+x' ? yHigh : dir === '-x' ? yLow : dir === '+z' ? yHigh : yLow;

    const verts: number[] = [];
    const pushQuad = (a: number[], b: number[], c: number[], d: number[]) => {
      verts.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
    const b00 = [x0, yBase, z0], b10 = [x1, yBase, z0], b11 = [x1, yBase, z1], b01 = [x0, yBase, z1];
    const t00 = [x0, h00, z0], t10 = [x1, h10, z0], t11 = [x1, h11, z1], t01 = [x0, h01, z1];
    // Top sloped face
    pushQuad(t00, t01, t11, t10);
    // Four vertical side faces
    pushQuad(b00, t00, t10, b10);
    pushQuad(b10, t10, t11, b11);
    pushQuad(b11, t11, t01, b01);
    pushQuad(b01, t01, t00, b00);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();
    this.add(geo, color, 0, 0, 0);
  }

  mesh(material: THREE.Material, castShadow = true, receiveShadow = true): THREE.Mesh | undefined {
    if (!this.geos.length) return undefined;
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    if (!merged) return undefined;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }
}

let jumbotronTex: THREE.CanvasTexture | undefined;
let gateSignTex: THREE.CanvasTexture | undefined;

function getJumbotronTexture(): THREE.CanvasTexture | undefined {
  if (jumbotronTex || typeof document === 'undefined') return jumbotronTex;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#0d1b2a';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#4db6ac';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 148);
    ctx.fillStyle = '#1b3a4b';
    ctx.fillRect(14, 14, 484, 34);
    ctx.fillStyle = '#e0f7fa';
    ctx.font = '700 22px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CITYZEN ARENA  •  MATCH DAY', 256, 32);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 54px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('HOME  2  -  1  AWAY', 256, 98);
    ctx.fillStyle = '#ffd54f';
    ctx.font = '700 20px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('78:42   •   ATTENDANCE  42,850', 256, 138);
    jumbotronTex = new THREE.CanvasTexture(canvas);
    jumbotronTex.colorSpace = THREE.SRGBColorSpace;
  } catch {
    // Headless test environments without canvas 2D context fall back to solid color.
  }
  return jumbotronTex;
}

function getGateSignTexture(): THREE.CanvasTexture | undefined {
  if (gateSignTex || typeof document === 'undefined') return gateSignTex;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#1d2d3a';
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = '#4db6ac';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 88);
    ctx.fillStyle = '#f5f8fa';
    ctx.font = '700 44px "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CITYZEN STADIUM', 256, 50);
    gateSignTex = new THREE.CanvasTexture(canvas);
    gateSignTex.colorSpace = THREE.SRGBColorSpace;
  } catch {
    // Fallback to plain board.
  }
  return gateSignTex;
}

/**
 * Exact collision & walkability layout for the stadium in local metres.
 * Players can walk onto the plaza, through all 4 cardinal tunnels onto the pitch,
 * up the 4 corner access ramps onto the 360° concourse, up/down the stepped seating bowls,
 * and (at Tier 1+) up the upper-deck ramps onto the cantilevered upper grandstands.
 */
export function stadiumCollisionParts(level = 0): StadiumCollisionPart[] {
  const parts: StadiumCollisionPart[] = [];

  // 1. Walkable ground plaza & full playing pitch
  parts.push({
    name: 'plaza_and_pitch',
    min: [-HALF_W, 0, -HALF_D],
    max: [HALF_W, STADIUM_FLOOR_Y, HALF_D],
    walkable: true,
  });

  // 2. Lower-deck seating bowls (walkable slopes on all 4 sides, split around the 4 open tunnels)
  const nsBowlInner = FIELD_HALF_Z; // 36
  const nsBowlOuter = BOWL_OUTER_Z - CONCOURSE_W; // 48.5
  const ewBowlInner = FIELD_HALF_X; // 52
  const ewBowlOuter = BOWL_OUTER_X - CONCOURSE_W; // 60.5

  // North lower bowl (rises toward -Z)
  parts.push(
    {
      name: 'north_bowl_west',
      min: [-FIELD_HALF_X, STADIUM_FLOOR_Y, -nsBowlOuter],
      max: [-TUNNEL_HALF, STADIUM_CONCOURSE_Y, -nsBowlInner],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: 0, dirZ: -1 },
    },
    {
      name: 'north_bowl_east',
      min: [TUNNEL_HALF, STADIUM_FLOOR_Y, -nsBowlOuter],
      max: [FIELD_HALF_X, STADIUM_CONCOURSE_Y, -nsBowlInner],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: 0, dirZ: -1 },
    },
    {
      name: 'north_tunnel_bridge',
      min: [-TUNNEL_HALF, STADIUM_TUNNEL_CLEAR_Y, -BOWL_OUTER_Z],
      max: [TUNNEL_HALF, STADIUM_CONCOURSE_Y, -nsBowlInner - 4],
      walkable: true,
      slope: { low: STADIUM_TUNNEL_CLEAR_Y, dirX: 0, dirZ: -1 },
    },
  );

  // South lower bowl (rises toward +Z)
  parts.push(
    {
      name: 'south_bowl_west',
      min: [-FIELD_HALF_X, STADIUM_FLOOR_Y, nsBowlInner],
      max: [-TUNNEL_HALF, STADIUM_CONCOURSE_Y, nsBowlOuter],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: 0, dirZ: 1 },
    },
    {
      name: 'south_bowl_east',
      min: [TUNNEL_HALF, STADIUM_FLOOR_Y, nsBowlInner],
      max: [FIELD_HALF_X, STADIUM_CONCOURSE_Y, nsBowlOuter],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: 0, dirZ: 1 },
    },
    {
      name: 'south_tunnel_bridge',
      min: [-TUNNEL_HALF, STADIUM_TUNNEL_CLEAR_Y, nsBowlInner + 4],
      max: [TUNNEL_HALF, STADIUM_CONCOURSE_Y, BOWL_OUTER_Z],
      walkable: true,
      slope: { low: STADIUM_TUNNEL_CLEAR_Y, dirX: 0, dirZ: 1 },
    },
  );

  // West lower bowl (rises toward -X)
  parts.push(
    {
      name: 'west_bowl_north',
      min: [-ewBowlOuter, STADIUM_FLOOR_Y, -FIELD_HALF_Z],
      max: [-ewBowlInner, STADIUM_CONCOURSE_Y, -TUNNEL_HALF],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: -1, dirZ: 0 },
    },
    {
      name: 'west_bowl_south',
      min: [-ewBowlOuter, STADIUM_FLOOR_Y, TUNNEL_HALF],
      max: [-ewBowlInner, STADIUM_CONCOURSE_Y, FIELD_HALF_Z],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: -1, dirZ: 0 },
    },
    {
      name: 'west_tunnel_bridge',
      min: [-BOWL_OUTER_X, STADIUM_TUNNEL_CLEAR_Y, -TUNNEL_HALF],
      max: [-ewBowlInner - 3.5, STADIUM_CONCOURSE_Y, TUNNEL_HALF],
      walkable: true,
      slope: { low: STADIUM_TUNNEL_CLEAR_Y, dirX: -1, dirZ: 0 },
    },
  );

  // East lower bowl (rises toward +X)
  parts.push(
    {
      name: 'east_bowl_north',
      min: [ewBowlInner, STADIUM_FLOOR_Y, -FIELD_HALF_Z],
      max: [ewBowlOuter, STADIUM_CONCOURSE_Y, -TUNNEL_HALF],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: 1, dirZ: 0 },
    },
    {
      name: 'east_bowl_south',
      min: [ewBowlInner, STADIUM_FLOOR_Y, TUNNEL_HALF],
      max: [ewBowlOuter, STADIUM_CONCOURSE_Y, FIELD_HALF_Z],
      walkable: true,
      slope: { low: STADIUM_FLOOR_Y, dirX: 1, dirZ: 0 },
    },
    {
      name: 'east_tunnel_bridge',
      min: [ewBowlInner + 3.5, STADIUM_TUNNEL_CLEAR_Y, -TUNNEL_HALF],
      max: [BOWL_OUTER_X, STADIUM_CONCOURSE_Y, TUNNEL_HALF],
      walkable: true,
      slope: { low: STADIUM_TUNNEL_CLEAR_Y, dirX: 1, dirZ: 0 },
    },
  );

  // 3. 360° Mid-Level Concourse Walkway (at y = 7.20 m, passable underneath where elevated)
  parts.push(
    { name: 'concourse_north', min: [-BOWL_OUTER_X, STADIUM_TUNNEL_CLEAR_Y, -BOWL_OUTER_Z], max: [BOWL_OUTER_X, STADIUM_CONCOURSE_Y, -nsBowlOuter], walkable: true },
    { name: 'concourse_south', min: [-BOWL_OUTER_X, STADIUM_TUNNEL_CLEAR_Y, nsBowlOuter], max: [BOWL_OUTER_X, STADIUM_CONCOURSE_Y, BOWL_OUTER_Z], walkable: true },
    { name: 'concourse_west', min: [-BOWL_OUTER_X, STADIUM_TUNNEL_CLEAR_Y, -nsBowlOuter], max: [-ewBowlOuter, STADIUM_CONCOURSE_Y, nsBowlOuter], walkable: true },
    { name: 'concourse_east', min: [ewBowlOuter, STADIUM_TUNNEL_CLEAR_Y, -nsBowlOuter], max: [BOWL_OUTER_X, STADIUM_CONCOURSE_Y, nsBowlOuter], walkable: true },
  );

  // 4. Corner terrace decks connecting the stands at y = 7.20 m
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const x0 = sx < 0 ? -ewBowlOuter : ewBowlInner;
      const x1 = sx < 0 ? -ewBowlInner : ewBowlOuter;
      const z0 = sz < 0 ? -nsBowlOuter : nsBowlInner;
      const z1 = sz < 0 ? -nsBowlInner : nsBowlOuter;
      parts.push({
        name: `corner_deck_${sx < 0 ? 'w' : 'e'}_${sz < 0 ? 'n' : 's'}`,
        min: [x0, STADIUM_TUNNEL_CLEAR_Y, z0],
        max: [x1, STADIUM_CONCOURSE_Y, z1],
        walkable: true,
      });
    }
  }

  // 5. Four exterior access ramps from ground plaza (0.30 m) up to mid-concourse (7.20 m)
  // Located along the outer North/South facades near each corner: 4.5 m wide × 18 m long.
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const x0 = sx < 0 ? -52 : 34;
      const x1 = sx < 0 ? -34 : 52;
      const z0 = sz < 0 ? -BOWL_OUTER_Z - 4.5 : BOWL_OUTER_Z;
      const z1 = sz < 0 ? -BOWL_OUTER_Z : BOWL_OUTER_Z + 4.5;
      parts.push({
        name: `concourse_ramp_${sx < 0 ? 'w' : 'e'}_${sz < 0 ? 'n' : 's'}`,
        min: [x0, STADIUM_FLOOR_Y, z0],
        max: [x1, STADIUM_CONCOURSE_Y, z1],
        walkable: true,
        slope: { low: STADIUM_FLOOR_Y, dirX: sx, dirZ: 0 },
      });
      // Landing platform connecting ramp top to corner concourse
      const lx0 = sx < 0 ? -BOWL_OUTER_X : 52;
      const lx1 = sx < 0 ? -52 : BOWL_OUTER_X;
      parts.push({
        name: `concourse_landing_${sx < 0 ? 'w' : 'e'}_${sz < 0 ? 'n' : 's'}`,
        min: [lx0, STADIUM_TUNNEL_CLEAR_Y, z0],
        max: [lx1, STADIUM_CONCOURSE_Y, z1],
        walkable: true,
      });
    }
  }

  // 6. Solid corner floodlight tower pedestals (small 3 × 3 m bases outside the walkways)
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const cx = sx * (BOWL_OUTER_X + 2.2);
      const cz = sz * (BOWL_OUTER_Z + 2.2);
      parts.push({
        name: `floodlight_tower_${sx < 0 ? 'w' : 'e'}_${sz < 0 ? 'n' : 's'}`,
        min: [cx - 1.5, STADIUM_FLOOR_Y, cz - 1.5],
        max: [cx + 1.5, 32, cz + 1.5],
      });
    }
  }

  // 7. Tier 1+: Cantilevered Upper-Deck Seating Bowls & Upper Access Ramps
  if (level >= 1) {
    // North & South upper decks (rise from 10.4 m to 16.8 m, clear above the 7.2 m mid-concourse)
    parts.push(
      {
        name: 'upper_deck_north',
        min: [-FIELD_HALF_X, STADIUM_UPPER_BASE_Y, -BOWL_OUTER_Z - 3],
        max: [FIELD_HALF_X, STADIUM_UPPER_TOP_Y, -BOWL_OUTER_Z + 8],
        walkable: true,
        slope: { low: STADIUM_UPPER_BASE_Y, dirX: 0, dirZ: -1 },
      },
      {
        name: 'upper_deck_south',
        min: [-FIELD_HALF_X, STADIUM_UPPER_BASE_Y, BOWL_OUTER_Z - 8],
        max: [FIELD_HALF_X, STADIUM_UPPER_TOP_Y, BOWL_OUTER_Z + 3],
        walkable: true,
        slope: { low: STADIUM_UPPER_BASE_Y, dirX: 0, dirZ: 1 },
      },
      // West & East upper decks
      {
        name: 'upper_deck_west',
        min: [-BOWL_OUTER_X - 2.5, STADIUM_UPPER_BASE_Y, -FIELD_HALF_Z],
        max: [-BOWL_OUTER_X + 6.5, STADIUM_UPPER_TOP_Y - 1.4, FIELD_HALF_Z],
        walkable: true,
        slope: { low: STADIUM_UPPER_BASE_Y, dirX: -1, dirZ: 0 },
      },
      {
        name: 'upper_deck_east',
        min: [BOWL_OUTER_X - 6.5, STADIUM_UPPER_BASE_Y, -FIELD_HALF_Z],
        max: [BOWL_OUTER_X + 2.5, STADIUM_UPPER_TOP_Y - 1.4, FIELD_HALF_Z],
        walkable: true,
        slope: { low: STADIUM_UPPER_BASE_Y, dirX: 1, dirZ: 0 },
      },
    );

    // 4 upper-deck ramps connecting the 7.2 m corner concourse up to 10.4 m upper-deck entry
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        const x0 = sx < 0 ? -BOWL_OUTER_X + 0.5 : FIELD_HALF_X;
        const x1 = sx < 0 ? -FIELD_HALF_X : BOWL_OUTER_X - 0.5;
        const z0 = sz < 0 ? -BOWL_OUTER_Z + 3.5 : BOWL_OUTER_Z - 8;
        const z1 = sz < 0 ? -BOWL_OUTER_Z + 8 : BOWL_OUTER_Z - 3.5;
        parts.push({
          name: `upper_ramp_${sx < 0 ? 'w' : 'e'}_${sz < 0 ? 'n' : 's'}`,
          min: [x0, STADIUM_CONCOURSE_Y, z0],
          max: [x1, STADIUM_UPPER_BASE_Y, z1],
          walkable: true,
          slope: { low: STADIUM_CONCOURSE_Y, dirX: -sx, dirZ: 0 },
        });
      }
    }
  }

  return parts;
}

/** Builds a detailed, realistic-scale, explorable stadium centered at (0, 0, 0) in cell units. */
export function createStadium(style: CityStyle, accent: number, level = 0): THREE.Group {
  const root = new THREE.Group();
  root.name = 'stadium';
  root.userData.collisionParts = stadiumCollisionParts(level);

  const solid = new Batch();
  const metal = new Batch();
  const glass = new Batch();
  const glow = new Batch();
  const net = new Batch();

  const concrete = 0xd6d9dc;
  const darkConcrete = 0x8f969d;
  const plazaLight = 0xc9cdd0;
  const plazaDark = 0xa9afb5;
  const steel = 0x626d77;
  const darkSteel = 0x363e45;
  const turfA = 0x4c9442;
  const turfB = 0x56a34b;
  const surroundTurf = 0x3b7834;
  const lineWhite = 0xf4f6f7;
  const stairYellow = 0xebbd34;
  const seatAlt = new THREE.Color(accent).lerp(new THREE.Color(0x1f364d), 0.45).getHex();

  // === 1. EXTERIOR PLAZA & PITCH FLOOR ===
  solid.slab(-HALF_W, -HALF_D, HALF_W, HALF_D, 0, STADIUM_FLOOR_Y, plazaLight);
  // Subtle perimeter border paving & approach walkways
  solid.slab(-HALF_W + 1.5, -HALF_D + 1.5, HALF_W - 1.5, HALF_D - 1.5, STADIUM_FLOOR_Y, 0.02, plazaDark);
  // Wide paved entrance promenades leading into the 4 cardinal gates
  solid.slab(-7.5, -HALF_D, 7.5, -BOWL_OUTER_Z, STADIUM_FLOOR_Y, 0.03, plazaLight);
  solid.slab(-7.5, BOWL_OUTER_Z, 7.5, HALF_D, STADIUM_FLOOR_Y, 0.03, plazaLight);
  solid.slab(-HALF_W, -7.5, -BOWL_OUTER_X, 7.5, STADIUM_FLOOR_Y, 0.03, plazaLight);
  solid.slab(BOWL_OUTER_X, -7.5, HALF_W, 7.5, STADIUM_FLOOR_Y, 0.03, plazaLight);

  // === 2. REGULATION FOOTBALL PITCH ===
  const turfY = STADIUM_FLOOR_Y + 0.02;
  solid.slab(-FIELD_HALF_X, -FIELD_HALF_Z, FIELD_HALF_X, FIELD_HALF_Z, turfY, 0.02, surroundTurf);
  // 12 mowed turf stripes along X
  const stripes = 12;
  const stripeW = (PITCH_HALF_X * 2) / stripes;
  for (let i = 0; i < stripes; i++) {
    const x0 = -PITCH_HALF_X + i * stripeW;
    solid.slab(x0, -PITCH_HALF_Z, x0 + stripeW, PITCH_HALF_Z, turfY + 0.02, 0.02, i % 2 === 0 ? turfA : turfB);
  }

  // Crisp white pitch markings
  const markY = turfY + 0.045;
  const lw = 0.22;
  const line = (x0: number, z0: number, x1: number, z1: number) => solid.slab(x0, z0, x1, z1, markY, 0.015, lineWhite);
  // Outer touchlines & goal lines
  line(-PITCH_HALF_X, -PITCH_HALF_Z, PITCH_HALF_X, -PITCH_HALF_Z + lw);
  line(-PITCH_HALF_X, PITCH_HALF_Z - lw, PITCH_HALF_X, PITCH_HALF_Z);
  line(-PITCH_HALF_X, -PITCH_HALF_Z, -PITCH_HALF_X + lw, PITCH_HALF_Z);
  line(PITCH_HALF_X - lw, -PITCH_HALF_Z, PITCH_HALF_X, PITCH_HALF_Z);
  // Halfway line & center spot
  line(-lw / 2, -PITCH_HALF_Z, lw / 2, PITCH_HALF_Z);
  solid.cylinder(0.35, 0.35, 0.02, 12, lineWhite, 0, markY, 0);
  // Center circle (ring built from 24 segments)
  const circleR = 9.15;
  const circleSegs = 28;
  for (let i = 0; i < circleSegs; i++) {
    const a0 = (i / circleSegs) * Math.PI * 2;
    const a1 = ((i + 1) / circleSegs) * Math.PI * 2;
    const mx = Math.cos((a0 + a1) / 2) * circleR;
    const mz = Math.sin((a0 + a1) / 2) * circleR;
    const segLen = 2 * circleR * Math.sin(Math.PI / circleSegs) + 0.08;
    const g = new THREE.BoxGeometry(segLen, 0.015, lw);
    g.rotateY(-((a0 + a1) / 2) + Math.PI / 2);
    solid.add(g, lineWhite, mx, markY + 0.008, mz);
  }
  // Penalty boxes (16.5 m × 40.3 m), goal boxes (5.5 m × 18.3 m), and penalty spots (11 m)
  for (const sx of [-1, 1] as const) {
    const gx = sx * PITCH_HALF_X;
    const penX = gx - sx * 16.5;
    const goalX = gx - sx * 5.5;
    const penHalfZ = 20.15;
    const goalHalfZ = 9.15;
    line(Math.min(gx, penX), -penHalfZ, Math.max(gx, penX), -penHalfZ + lw);
    line(Math.min(gx, penX), penHalfZ - lw, Math.max(gx, penX), penHalfZ);
    line(penX - lw / 2, -penHalfZ, penX + lw / 2, penHalfZ);
    line(Math.min(gx, goalX), -goalHalfZ, Math.max(gx, goalX), -goalHalfZ + lw);
    line(Math.min(gx, goalX), goalHalfZ - lw, Math.max(gx, goalX), goalHalfZ);
    line(goalX - lw / 2, -goalHalfZ, goalX + lw / 2, goalHalfZ);
    solid.cylinder(0.28, 0.28, 0.02, 10, lineWhite, gx - sx * 11, markY, 0);
  }

  // 3D Football Goals (7.32 m wide × 2.44 m tall × 2.2 m deep)
  for (const sx of [-1, 1] as const) {
    const gx = sx * PITCH_HALF_X;
    const bx = gx + sx * 2.2;
    const gw = 3.66;
    const gh = 2.44;
    // Posts & crossbar
    metal.cylinder(0.08, 0.08, gh, 8, lineWhite, gx, turfY, -gw);
    metal.cylinder(0.08, 0.08, gh, 8, lineWhite, gx, turfY, gw);
    metal.box(0.16, 0.16, gw * 2 + 0.16, lineWhite, gx, turfY + gh - 0.08, 0);
    // Back stanchions
    metal.cylinder(0.05, 0.05, gh * 0.9, 6, steel, bx, turfY, -gw);
    metal.cylinder(0.05, 0.05, gh * 0.9, 6, steel, bx, turfY, gw);
    metal.box(2.2, 0.08, 0.08, steel, (gx + bx) / 2, turfY + gh - 0.1, -gw);
    metal.box(2.2, 0.08, 0.08, steel, (gx + bx) / 2, turfY + gh - 0.1, gw);
    metal.box(0.08, 0.08, gw * 2, steel, bx, turfY + gh - 0.1, 0);
    // Semi-transparent net (back, top, sides)
    net.box(0.04, gh, gw * 2, lineWhite, bx, turfY, 0);
    net.box(2.2, 0.04, gw * 2, lineWhite, (gx + bx) / 2, turfY + gh, 0);
    net.box(2.2, gh, 0.04, lineWhite, (gx + bx) / 2, turfY, -gw);
    net.box(2.2, gh, 0.04, lineWhite, (gx + bx) / 2, turfY, gw);
  }

  // 4 Corner Flags
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const fx = sx * PITCH_HALF_X;
      const fz = sz * PITCH_HALF_Z;
      metal.cylinder(0.03, 0.03, 1.55, 6, lineWhite, fx, turfY, fz);
      solid.box(0.45, 0.32, 0.04, 0xe53935, fx - sx * 0.22, turfY + 1.22, fz);
    }
  }

  // Team Dugouts on North Sideline
  for (const dx of [-13, 13]) {
    const dz = -PITCH_HALF_Z - 2.6;
    metal.box(8.5, 0.2, 1.6, darkSteel, dx, turfY, dz);
    solid.box(7.8, 0.48, 0.55, accent, dx, turfY + 0.2, dz - 0.2);
    glass.box(8.5, 2.1, 0.12, 0x8fb8cc, dx, turfY + 0.2, dz - 0.8);
    glass.box(8.5, 0.12, 1.7, 0x8fb8cc, dx, turfY + 2.25, dz);
    for (const px of [-4.15, 0, 4.15]) {
      metal.box(0.12, 2.15, 0.12, darkSteel, dx + px, turfY + 0.2, dz - 0.75);
    }
  }

  // Pitchside LED Perimeter Advertising Boards (with open gaps at the 4 cardinal tunnels)
  const boardH = 0.95;
  const boardColor = 0x1d2d3a;
  for (const sz of [-1, 1] as const) {
    const bz = sz * (FIELD_HALF_Z - 0.6);
    for (const [x0, x1] of [[-FIELD_HALF_X + 1, -TUNNEL_HALF - 0.5], [TUNNEL_HALF + 0.5, FIELD_HALF_X - 1]]) {
      solid.slab(x0, bz - 0.18, x1, bz + 0.18, turfY, boardH, boardColor);
      glow.slab(x0 + 0.4, bz - (sz > 0 ? 0.20 : -0.18), x1 - 0.4, bz + (sz > 0 ? -0.18 : 0.20), turfY + 0.18, 0.55, accent);
    }
  }
  for (const sx of [-1, 1] as const) {
    const bx = sx * (FIELD_HALF_X - 0.6);
    for (const [z0, z1] of [[-FIELD_HALF_Z + 1, -TUNNEL_HALF - 0.5], [TUNNEL_HALF + 0.5, FIELD_HALF_Z - 1]]) {
      solid.slab(bx - 0.18, z0, bx + 0.18, z1, turfY, boardH, boardColor);
      glow.slab(bx - (sx > 0 ? 0.20 : -0.18), z0 + 0.4, bx + (sx > 0 ? -0.18 : 0.20), z1 - 0.4, turfY + 0.18, 0.55, accent);
    }
  }

  // === 3. LOWER-DECK SEATING BOWL (4 SIDES WITH STEPPED TIERS & AISLES) ===
  const nsBowlInner = FIELD_HALF_Z; // 36
  const nsBowlOuter = BOWL_OUTER_Z - CONCOURSE_W; // 48.5
  const ewBowlInner = FIELD_HALF_X; // 52
  const ewBowlOuter = BOWL_OUTER_X - CONCOURSE_W; // 60.5
  const lowerTiers = 12;

  // North & South Lower Bowls
  for (const sz of [-1, 1] as const) {
    const depth = nsBowlOuter - nsBowlInner;
    const stepD = depth / lowerTiers;
    const stepH = (STADIUM_CONCOURSE_Y - STADIUM_FLOOR_Y) / lowerTiers;
    for (let t = 0; t < lowerTiers; t++) {
      const yBottom = STADIUM_FLOOR_Y + t * stepH;
      const yTop = yBottom + stepH;
      const zNear = sz * (nsBowlInner + t * stepD);
      const zFar = sz * (nsBowlInner + (t + 1) * stepD);
      const z0 = Math.min(zNear, zFar);
      const z1 = Math.max(zNear, zFar);
      const seatColor = t % 3 === 0 ? seatAlt : accent;
      // Left & right halves always present; center bridges over the tunnel once above tunnel clearance
      const spans: Array<[number, number]> = yBottom >= STADIUM_TUNNEL_CLEAR_Y
        ? [[-FIELD_HALF_X, FIELD_HALF_X]]
        : [[-FIELD_HALF_X, -TUNNEL_HALF], [TUNNEL_HALF, FIELD_HALF_X]];
      for (const [x0, x1] of spans) {
        const baseY = yBottom >= STADIUM_TUNNEL_CLEAR_Y ? STADIUM_TUNNEL_CLEAR_Y : STADIUM_FLOOR_Y;
        solid.slab(x0, z0, x1, z1, baseY, yTop - baseY, concrete);
        // Seat row band on top of each concrete terrace
        solid.slab(x0 + 0.3, z0 + 0.12, x1 - 0.3, z1 - 0.12, yTop, 0.34, seatColor);
      }
    }
    // Bright yellow stair aisles cutting vertically up the bowl
    for (const ax of [-36, -18, 18, 36]) {
      solid.ramp(
        ax - 1.1, sz < 0 ? -nsBowlOuter : nsBowlInner,
        ax + 1.1, sz < 0 ? -nsBowlInner : nsBowlOuter,
        STADIUM_FLOOR_Y, STADIUM_FLOOR_Y + 0.36, STADIUM_CONCOURSE_Y + 0.36,
        sz < 0 ? '-z' : '+z', stairYellow,
      );
    }
  }

  // West & East Lower Bowls
  for (const sx of [-1, 1] as const) {
    const depth = ewBowlOuter - ewBowlInner;
    const stepD = depth / lowerTiers;
    const stepH = (STADIUM_CONCOURSE_Y - STADIUM_FLOOR_Y) / lowerTiers;
    for (let t = 0; t < lowerTiers; t++) {
      const yBottom = STADIUM_FLOOR_Y + t * stepH;
      const yTop = yBottom + stepH;
      const xNear = sx * (ewBowlInner + t * stepD);
      const xFar = sx * (ewBowlInner + (t + 1) * stepD);
      const x0 = Math.min(xNear, xFar);
      const x1 = Math.max(xNear, xFar);
      const seatColor = t % 3 === 0 ? seatAlt : accent;
      const spans: Array<[number, number]> = yBottom >= STADIUM_TUNNEL_CLEAR_Y
        ? [[-FIELD_HALF_Z, FIELD_HALF_Z]]
        : [[-FIELD_HALF_Z, -TUNNEL_HALF], [TUNNEL_HALF, FIELD_HALF_Z]];
      for (const [z0, z1] of spans) {
        const baseY = yBottom >= STADIUM_TUNNEL_CLEAR_Y ? STADIUM_TUNNEL_CLEAR_Y : STADIUM_FLOOR_Y;
        solid.slab(x0, z0, x1, z1, baseY, yTop - baseY, concrete);
        solid.slab(x0 + 0.12, z0 + 0.3, x1 - 0.12, z1 - 0.3, yTop, 0.34, seatColor);
      }
    }
    for (const az of [-20, 20]) {
      solid.ramp(
        sx < 0 ? -ewBowlOuter : ewBowlInner, az - 1.1,
        sx < 0 ? -ewBowlInner : ewBowlOuter, az + 1.1,
        STADIUM_FLOOR_Y, STADIUM_FLOOR_Y + 0.36, STADIUM_CONCOURSE_Y + 0.36,
        sx < 0 ? '-x' : '+x', stairYellow,
      );
    }
  }

  // === 4. 360° MID-LEVEL CONCOURSE DECK, CORNER DECKS & EXTERIOR RAMPS ===
  const deckThick = 0.55;
  const deckY = STADIUM_CONCOURSE_Y - deckThick;
  solid.slab(-BOWL_OUTER_X, -BOWL_OUTER_Z, BOWL_OUTER_X, -nsBowlOuter, deckY, deckThick, darkConcrete);
  solid.slab(-BOWL_OUTER_X, nsBowlOuter, BOWL_OUTER_X, BOWL_OUTER_Z, deckY, deckThick, darkConcrete);
  solid.slab(-BOWL_OUTER_X, -nsBowlOuter, -ewBowlOuter, nsBowlOuter, deckY, deckThick, darkConcrete);
  solid.slab(ewBowlOuter, -nsBowlOuter, BOWL_OUTER_X, nsBowlOuter, deckY, deckThick, darkConcrete);

  // Corner terrace decks
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const x0 = sx < 0 ? -ewBowlOuter : ewBowlInner;
      const x1 = sx < 0 ? -ewBowlInner : ewBowlOuter;
      const z0 = sz < 0 ? -nsBowlOuter : nsBowlInner;
      const z1 = sz < 0 ? -nsBowlInner : nsBowlOuter;
      solid.slab(x0, z0, x1, z1, deckY, deckThick, concrete);
      // Corner support piers under the elevated corner deck
      solid.box(1.4, deckY - STADIUM_FLOOR_Y, 1.4, darkConcrete, sx * (ewBowlInner + 2), STADIUM_FLOOR_Y, sz * (nsBowlInner + 2));
      solid.box(1.4, deckY - STADIUM_FLOOR_Y, 1.4, darkConcrete, sx * (BOWL_OUTER_X - 1.2), STADIUM_FLOOR_Y, sz * (BOWL_OUTER_Z - 1.2));
    }
  }

  // Exterior structural architectural ribs, fascia & 4 grand entry portals
  for (const sz of [-1, 1] as const) {
    const wallZ = sz * BOWL_OUTER_Z;
    // Architectural accent fascia along the concourse rim
    solid.slab(-BOWL_OUTER_X, wallZ - 0.35, BOWL_OUTER_X, wallZ + 0.35, STADIUM_CONCOURSE_Y - 0.9, 1.35, accent);
    // Safety handrail along concourse outer rim
    metal.slab(-BOWL_OUTER_X, wallZ - 0.12, BOWL_OUTER_X, wallZ + 0.12, STADIUM_CONCOURSE_Y + 0.95, 0.14, steel);
    // Vertical architectural buttress ribs
    for (let x = -58; x <= 58; x += 8) {
      if (Math.abs(x) < TUNNEL_HALF + 1.5) continue;
      solid.box(0.85, STADIUM_CONCOURSE_Y + 0.6, 1.2, concrete, x, STADIUM_FLOOR_Y, wallZ);
    }
    // Grand cardinal entry gate portal framing the tunnel opening
    for (const gx of [-TUNNEL_HALF - 0.8, TUNNEL_HALF + 0.8]) {
      solid.box(1.4, STADIUM_CONCOURSE_Y + 1.2, 2.2, darkSteel, gx, STADIUM_FLOOR_Y, wallZ);
    }
    solid.box(TUNNEL_HALF * 2 + 3.2, 1.2, 2.4, darkSteel, 0, STADIUM_TUNNEL_CLEAR_Y, wallZ + sz * 0.5);
    // Illuminated tunnel ceiling strip
    glow.slab(-TUNNEL_HALF + 0.8, sz < 0 ? -BOWL_OUTER_Z + 1 : nsBowlInner + 5, TUNNEL_HALF - 0.8, sz < 0 ? -nsBowlInner - 5 : BOWL_OUTER_Z - 1, STADIUM_TUNNEL_CLEAR_Y - 0.12, 0.1, 0xfff5d6);
  }

  for (const sx of [-1, 1] as const) {
    const wallX = sx * BOWL_OUTER_X;
    solid.slab(wallX - 0.35, -BOWL_OUTER_Z, wallX + 0.35, BOWL_OUTER_Z, STADIUM_CONCOURSE_Y - 0.9, 1.35, accent);
    metal.slab(wallX - 0.12, -BOWL_OUTER_Z, wallX + 0.12, BOWL_OUTER_Z, STADIUM_CONCOURSE_Y + 0.95, 0.14, steel);
    for (let z = -44; z <= 44; z += 8) {
      if (Math.abs(z) < TUNNEL_HALF + 1.5) continue;
      solid.box(1.2, STADIUM_CONCOURSE_Y + 0.6, 0.85, concrete, wallX, STADIUM_FLOOR_Y, z);
    }
    for (const gz of [-TUNNEL_HALF - 0.8, TUNNEL_HALF + 0.8]) {
      solid.box(2.2, STADIUM_CONCOURSE_Y + 1.2, 1.4, darkSteel, wallX, STADIUM_FLOOR_Y, gz);
    }
    solid.box(2.4, 1.2, TUNNEL_HALF * 2 + 3.2, darkSteel, wallX + sx * 0.5, STADIUM_TUNNEL_CLEAR_Y, 0);
    glow.slab(sx < 0 ? -BOWL_OUTER_X + 1 : ewBowlInner + 4.5, -TUNNEL_HALF + 0.8, sx < 0 ? -ewBowlInner - 4.5 : BOWL_OUTER_X - 1, TUNNEL_HALF - 0.8, STADIUM_TUNNEL_CLEAR_Y - 0.12, 0.1, 0xfff5d6);
  }

  // 4 Exterior Concourse Access Ramps (walkable from plaza 0.30 m up to concourse 7.20 m)
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const x0 = sx < 0 ? -52 : 34;
      const x1 = sx < 0 ? -34 : 52;
      const z0 = sz < 0 ? -BOWL_OUTER_Z - 4.5 : BOWL_OUTER_Z;
      const z1 = sz < 0 ? -BOWL_OUTER_Z : BOWL_OUTER_Z + 4.5;
      solid.ramp(x0, z0, x1, z1, STADIUM_FLOOR_Y, STADIUM_FLOOR_Y, STADIUM_CONCOURSE_Y, sx < 0 ? '-x' : '+x', darkConcrete);
      // Outer handrail along the ramp
      const railZ = sz < 0 ? z0 + 0.15 : z1 - 0.15;
      metal.ramp(x0, railZ - 0.08, x1, railZ + 0.08, STADIUM_FLOOR_Y + 0.9, STADIUM_FLOOR_Y + 1.0, STADIUM_CONCOURSE_Y + 1.0, sx < 0 ? '-x' : '+x', steel);
      // Upper landing connecting ramp top to corner concourse
      const lx0 = sx < 0 ? -BOWL_OUTER_X : 52;
      const lx1 = sx < 0 ? -52 : BOWL_OUTER_X;
      solid.slab(lx0, z0, lx1, z1, deckY, deckThick, darkConcrete);
      // Support column under landing
      solid.box(1.1, deckY - STADIUM_FLOOR_Y, 1.1, concrete, sx * (BOWL_OUTER_X - 1.5), STADIUM_FLOOR_Y, (z0 + z1) / 2);
    }
  }

  // === 5. FOUR CORNER FLOODLIGHT TOWERS (32 m tall) ===
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      const cx = sx * (BOWL_OUTER_X + 2.2);
      const cz = sz * (BOWL_OUTER_Z + 2.2);
      // Concrete pedestal
      solid.box(2.6, 3.2, 2.6, darkConcrete, cx, STADIUM_FLOOR_Y, cz);
      // Twin tapered steel mast columns + cross-bracing
      metal.cylinder(0.32, 0.55, 29, 8, steel, cx, STADIUM_FLOOR_Y + 3.0, cz);
      // Floodlight head frame angled toward the pitch center
      const head = new THREE.Group();
      head.position.set(cx, 31.2, cz);
      head.lookAt(0, 4, 0);
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(5.8, 3.2, 0.45),
        new THREE.MeshStandardMaterial({ color: darkSteel, roughness: 0.6, metalness: 0.5 }),
      );
      frame.castShadow = true;
      head.add(frame);
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, 2.5, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xfff8e1, emissive: 0xffe8a3, emissiveIntensity: 0.75, roughness: 0.25 }),
      );
      lamp.position.z = 0.25;
      head.add(lamp);
      root.add(head);
    }
  }

  // Gate signage over North & South main entrances
  const gateTex = getGateSignTexture();
  for (const sz of [-1, 1] as const) {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 1.6, 0.25),
      gateTex
        ? new THREE.MeshStandardMaterial({ map: gateTex, roughness: 0.45 })
        : new THREE.MeshStandardMaterial({ color: 0x1d2d3a, roughness: 0.5 }),
    );
    sign.position.set(0, STADIUM_TUNNEL_CLEAR_Y + 1.4, sz * (BOWL_OUTER_Z + 1.4));
    if (sz < 0) sign.rotation.y = Math.PI;
    root.add(sign);
  }

  // === 6. TIER 1: UPPER-DECK SEATING BOWL ===
  if (level >= 1) {
    const upperTiers = 10;
    // North & South cantilevered upper grandstands (y = 10.4 m to 16.8 m)
    for (const sz of [-1, 1] as const) {
      const zIn = BOWL_OUTER_Z - 8; // 44
      const zOut = BOWL_OUTER_Z + 3; // 55
      const stepD = (zOut - zIn) / upperTiers;
      const stepH = (STADIUM_UPPER_TOP_Y - STADIUM_UPPER_BASE_Y) / upperTiers;
      for (let t = 0; t < upperTiers; t++) {
        const yTop = STADIUM_UPPER_BASE_Y + (t + 1) * stepH;
        const zNear = sz * (zIn + t * stepD);
        const zFar = sz * (zIn + (t + 1) * stepD);
        const z0 = Math.min(zNear, zFar);
        const z1 = Math.max(zNear, zFar);
        solid.slab(-FIELD_HALF_X, z0, FIELD_HALF_X, z1, yTop - 0.85, 0.85, concrete);
        solid.slab(-FIELD_HALF_X + 0.4, z0 + 0.1, FIELD_HALF_X - 0.4, z1 - 0.1, yTop, 0.34, t % 2 === 0 ? accent : seatAlt);
      }
      // Upper-deck back wall & fascia
      solid.slab(-FIELD_HALF_X, sz * zOut - 0.35, FIELD_HALF_X, sz * zOut + 0.35, STADIUM_CONCOURSE_Y, STADIUM_UPPER_TOP_Y - STADIUM_CONCOURSE_Y + 1.4, concrete);
      solid.slab(-FIELD_HALF_X, sz * zOut - 0.42, FIELD_HALF_X, sz * zOut + 0.42, STADIUM_UPPER_TOP_Y + 0.4, 1.0, accent);
      // Structural steel raker columns supporting upper deck
      for (let x = -48; x <= 48; x += 12) {
        metal.box(0.8, STADIUM_UPPER_TOP_Y - STADIUM_CONCOURSE_Y, 1.0, darkSteel, x, STADIUM_CONCOURSE_Y, sz * (BOWL_OUTER_Z + 0.4));
      }
      // Yellow upper stair aisles
      for (const ax of [-36, -18, 0, 18, 36]) {
        solid.ramp(
          ax - 1.0, sz < 0 ? -zOut : zIn,
          ax + 1.0, sz < 0 ? -zIn : zOut,
          STADIUM_UPPER_BASE_Y, STADIUM_UPPER_BASE_Y + 0.35, STADIUM_UPPER_TOP_Y + 0.35,
          sz < 0 ? '-z' : '+z', stairYellow,
        );
      }
    }

    // West & East upper grandstands (y = 10.4 m to 15.4 m)
    for (const sx of [-1, 1] as const) {
      const xIn = BOWL_OUTER_X - 6.5;
      const xOut = BOWL_OUTER_X + 2.5;
      const upperEndTop = STADIUM_UPPER_TOP_Y - 1.4;
      const stepD = (xOut - xIn) / 8;
      const stepH = (upperEndTop - STADIUM_UPPER_BASE_Y) / 8;
      for (let t = 0; t < 8; t++) {
        const yTop = STADIUM_UPPER_BASE_Y + (t + 1) * stepH;
        const xNear = sx * (xIn + t * stepD);
        const xFar = sx * (xIn + (t + 1) * stepD);
        const x0 = Math.min(xNear, xFar);
        const x1 = Math.max(xNear, xFar);
        solid.slab(x0, -FIELD_HALF_Z, x1, FIELD_HALF_Z, yTop - 0.85, 0.85, concrete);
        solid.slab(x0 + 0.1, -FIELD_HALF_Z + 0.4, x1 - 0.1, FIELD_HALF_Z - 0.4, yTop, 0.34, t % 2 === 0 ? accent : seatAlt);
      }
      solid.slab(sx * xOut - 0.35, -FIELD_HALF_Z, sx * xOut + 0.35, FIELD_HALF_Z, STADIUM_CONCOURSE_Y, upperEndTop - STADIUM_CONCOURSE_Y + 1.4, concrete);
      solid.slab(sx * xOut - 0.42, -FIELD_HALF_Z, sx * xOut + 0.42, FIELD_HALF_Z, upperEndTop + 0.4, 1.0, accent);
    }

    // 4 Upper-Deck Access Ramps from 7.2 m concourse up to 10.4 m upper deck
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        const x0 = sx < 0 ? -BOWL_OUTER_X + 0.5 : FIELD_HALF_X;
        const x1 = sx < 0 ? -FIELD_HALF_X : BOWL_OUTER_X - 0.5;
        const z0 = sz < 0 ? -BOWL_OUTER_Z + 3.5 : BOWL_OUTER_Z - 8;
        const z1 = sz < 0 ? -BOWL_OUTER_Z + 8 : BOWL_OUTER_Z - 3.5;
        solid.ramp(x0, z0, x1, z1, STADIUM_CONCOURSE_Y, STADIUM_CONCOURSE_Y, STADIUM_UPPER_BASE_Y, sx < 0 ? '+x' : '-x', darkConcrete);
      }
    }

    // Press & Broadcast Box atop North Upper Deck
    solid.box(34, 3.2, 4.2, darkSteel, 0, STADIUM_UPPER_TOP_Y + 0.5, -BOWL_OUTER_Z - 1.6);
    glass.box(32, 2.1, 0.25, 0x3b657e, 0, STADIUM_UPPER_TOP_Y + 1.1, -BOWL_OUTER_Z + 0.55);
  }

  // === 7. TIER 2: RETRACTABLE ROOF & JUMBOTRON ===
  if (level >= 2) {
    const roofOuterX = BOWL_OUTER_X + 4;
    const roofOuterZ = BOWL_OUTER_Z + 4.5;
    const roofInnerX = FIELD_HALF_X - 3;
    const roofInnerZ = FIELD_HALF_Z - 2;
    const roofColor = 0xe8ecef;

    // Sweeping cantilevered roof canopy framing the pitch (open sky center with retractable truss rails)
    metal.slab(-roofOuterX, -roofOuterZ, roofOuterX, -roofInnerZ, STADIUM_ROOF_Y, 0.65, roofColor);
    metal.slab(-roofOuterX, roofInnerZ, roofOuterX, roofOuterZ, STADIUM_ROOF_Y, 0.65, roofColor);
    metal.slab(-roofOuterX, -roofInnerZ, -roofInnerX, roofInnerZ, STADIUM_ROOF_Y, 0.65, roofColor);
    metal.slab(roofInnerX, -roofInnerZ, roofOuterX, roofInnerZ, STADIUM_ROOF_Y, 0.65, roofColor);

    // Translucent inner roof lip letting natural daylight onto the front rows
    glass.slab(-roofInnerX, -roofInnerZ, roofInnerX, -roofInnerZ + 3.5, STADIUM_ROOF_Y - 0.1, 0.18, 0xb8dce8);
    glass.slab(-roofInnerX, roofInnerZ - 3.5, roofInnerX, roofInnerZ, STADIUM_ROOF_Y - 0.1, 0.18, 0xb8dce8);

    // Twin iconic lengthwise retractable roof truss arches spanning the full 136 m stadium
    for (const sz of [-1, 1] as const) {
      const az = sz * (roofInnerZ + 1.5);
      const segs = 16;
      const span = roofOuterX * 2;
      for (let i = 0; i < segs; i++) {
        const t0 = (i / segs) * 2 - 1;
        const t1 = ((i + 1) / segs) * 2 - 1;
        const x0 = t0 * roofOuterX;
        const x1 = t1 * roofOuterX;
        const y0 = STADIUM_ROOF_Y + 0.5 + (1 - t0 * t0) * 6.5;
        const y1 = STADIUM_ROOF_Y + 0.5 + (1 - t1 * t1) * 6.5;
        const len = Math.hypot(x1 - x0, y1 - y0);
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const g = new THREE.BoxGeometry(len + 0.2, 0.9, 0.9);
        g.rotateZ(angle);
        metal.add(g, steel, (x0 + x1) / 2, (y0 + y1) / 2, az);
        // Vertical suspender struts down to the roof deck
        if (i > 0 && i < segs) {
          metal.box(0.35, y0 - STADIUM_ROOF_Y, 0.35, darkSteel, x0, STADIUM_ROOF_Y, az);
        }
      }
    }

    // Perimeter roof support columns
    for (const sz of [-1, 1] as const) {
      for (let x = -54; x <= 54; x += 18) {
        metal.box(0.85, STADIUM_ROOF_Y - STADIUM_UPPER_TOP_Y, 0.85, darkSteel, x, STADIUM_UPPER_TOP_Y, sz * (BOWL_OUTER_Z + 3));
      }
    }
    // Retractable roof rail cross-beams (partially open)
    for (const rx of [-36, -18, 18, 36]) {
      metal.box(0.55, 0.45, roofInnerZ * 2, steel, rx, STADIUM_ROOF_Y + 0.35, 0);
    }

    // Twin Giant Jumbotron Video Scoreboards at West & East ends
    const screenTex = getJumbotronTexture();
    for (const sx of [-1, 1] as const) {
      const jx = sx * (BOWL_OUTER_X - 1.5);
      const jy = STADIUM_UPPER_TOP_Y + 2.2;
      metal.box(1.1, 6.2, 22, darkSteel, jx, jy - 3.1, 0);
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.25, 5.4, 20.5),
        screenTex
          ? new THREE.MeshStandardMaterial({ map: screenTex, emissiveMap: screenTex, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.2 })
          : new THREE.MeshStandardMaterial({ color: 0x102a43, emissive: 0x26a69a, emissiveIntensity: 0.4 }),
      );
      screen.position.set(jx - sx * 0.65, jy, 0);
      root.add(screen);
    }
  }

  // === 8. TIER 3: CHAMPIONSHIP FAN CONCOURSE & HOSPITALITY ===
  if (level >= 3) {
    // Glazed VIP Hospitality Skyboxes along the North & South outer mid-tier facades
    for (const sz of [-1, 1] as const) {
      glass.slab(-42, sz * (BOWL_OUTER_Z + 0.6) - 0.5, 42, sz * (BOWL_OUTER_Z + 0.6) + 0.5, STADIUM_CONCOURSE_Y + 0.4, 2.8, 0x2f5369);
      glow.slab(-42, sz * (BOWL_OUTER_Z + 1.15) - 0.08, 42, sz * (BOWL_OUTER_Z + 1.15) + 0.08, STADIUM_CONCOURSE_Y + 3.2, 0.25, accent);
    }

    // Grand Fan Plaza Canopy Pavilions at North & South approaches (walkable underneath at y = 4.2 m)
    for (const sz of [-1, 1] as const) {
      const pz = sz * (HALF_D - 3.2);
      metal.slab(-20, pz - 2.2, 20, pz + 2.2, 4.2, 0.28, 0xf2f4f6);
      glow.slab(-19, pz - 2.25, 19, pz + 2.25, 4.1, 0.12, accent);
      for (const px of [-18, -9, 9, 18]) {
        metal.cylinder(0.22, 0.26, 3.9, 8, steel, px, STADIUM_FLOOR_Y, pz);
      }
    }

    // Championship Flagpoles & Vibrant Accent Banners lining the plazas
    for (const sz of [-1, 1] as const) {
      for (const fx of [-28, -22, 22, 28]) {
        const fz = sz * (HALF_D - 2.2);
        metal.cylinder(0.08, 0.12, 8.5, 8, steel, fx, STADIUM_FLOOR_Y, fz);
        solid.box(0.08, 2.2, 1.3, accent, fx, STADIUM_FLOOR_Y + 6.0, fz);
      }
    }

    // Landscaped Plaza Planters & Trees at the 4 outer corners
    const leafColor = style.leaves[0] ?? 0x4b7f42;
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        for (const [ox, oz] of [[4, 1.5], [1.5, 4]] as const) {
          const tx = sx * (HALF_W - ox);
          const tz = sz * (HALF_D - oz);
          solid.box(2.4, 0.55, 2.4, concrete, tx, STADIUM_FLOOR_Y, tz);
          solid.cylinder(0.22, 0.30, 2.4, 6, 0x6b4f35, tx, STADIUM_FLOOR_Y + 0.55, tz);
          solid.add(new THREE.IcosahedronGeometry(1.85, 1), leafColor, tx, STADIUM_FLOOR_Y + 3.8, tz);
        }
      }
    }
  }

  // Build final batched meshes (all marked passable so modelObstacles uses our exact collisionParts)
  const addBatch = (batch: Batch, mat: THREE.Material, castShadow = true, receiveShadow = true) => {
    const m = batch.mesh(mat, castShadow, receiveShadow);
    if (!m) return;
    m.userData.passable = true;
    root.add(m);
  };

  addBatch(solid, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, flatShading: true }), true, true);
  addBatch(metal, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55, flatShading: true }), true, true);
  addBatch(glass, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.25, transparent: true, opacity: 0.72 }), false, false);
  addBatch(glow, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.3 }), false, false);
  addBatch(net, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.35, side: THREE.DoubleSide, roughness: 0.9 }), false, false);

  // Mark direct child meshes (floodlight heads, signs, jumbotrons) passable as well
  root.traverse(child => {
    if (child instanceof THREE.Mesh) child.userData.passable = true;
  });

  root.scale.setScalar(UNITS_PER_METRE);
  return root;
}
