import * as THREE from 'three';
import {
  BuildingType, CELL_SIZE, HEADING_STEP, MAX_STUNT_LEVEL, STUNT_PIECES, isStuntPiece, layoutStuntTrack,
  type HeightField, type Heading, type PlacedBuilding, type StuntTrackSlot, type StuntType,
} from '@cityzen/shared';
import type { Obstacle } from './explore/ObstacleMap.js';

// All lengths in cells; CELL_SIZE converts to world units (they are the same today).
/** Height of one track level, in cells: a climb piece rises this much. */
export const STUNT_LEVEL_HEIGHT = 0.25;
/** Width of the deck: a car and a half, so it can be steered across. */
export const STUNT_TRACK_WIDTH = 0.4;
/** Height of a ground-level deck, level with a lot's slab. */
const DECK_Y = 0.03;
/** Thickness of the deck plate, and the lip along each edge. */
const DECK_THICKNESS = 0.03;
const RAIL = 0.035;
/** Loop radius, and how far its exit runs beside its entry so the two pass. */
const LOOP_RADIUS = 0.38;
const LOOP_SHIFT = 0.22;
/** Radius of the tube a corkscrew rolls the car round. */
const CORKSCREW_RADIUS = 0.24;
/** Radius of the wall ride's curve, and how far over it leans at the top, in radians. */
const WALL_RADIUS = 0.32;
const WALL_TILT = 1.4;
/** A banked turn leans in this far at its apex, in radians. */
const BANK = 0.6;
/** A chained kicker: its run and the height of its lip. */
const KICK_RUN = 0.98;
const KICK_RISE = 0.22;
/** Car clearance under a raised deck before it counts as something to drive under. */
const HEADROOM = 0.3;
/** Tallest step a wheel rolls up from the ground (see CarTraveller's CLIMB). */
const CLIMB = 0.08;

const DECK = 0x5d6269;
const EDGE = 0xf2c230;
const RED = 0xd8362b;
const WHITE = 0xf2f0ea;
const BACK = 0x3a3d42;
const STEEL = 0x8a9098;
const ACCENT: Partial<Record<StuntType, number>> = {
  [BuildingType.STUNT_LOOP]: 0x2f7de1,
  [BuildingType.STUNT_CORKSCREW]: 0x9b4fd6,
  [BuildingType.STUNT_WALL_RIDE]: 0x2fb36b,
};

/** A point on a piece's centreline in its own frame: `u` along the way in, `w` to the right, `y` up. */
interface LocalPoint { u: number; w: number; y: number; upU: number; upW: number; upY: number }

const smooth = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * The centreline of each kind of piece, for σ from 0 at its entry to 1 at its
 * exit, rising `rise` cells, with the way the deck faces (an up the path's
 * frame is squared to). Entry is the middle of the near edge; the cell runs
 * u 0..1 and w -0.5..0.5.
 */
function centreline(type: StuntType, rise: number): { at(σ: number): LocalPoint; samples: number; turn: number } {
  const flat = (u: number, w: number, y: number): LocalPoint => ({ u, w, y, upU: 0, upW: 0, upY: 1 });
  switch (type) {
    case BuildingType.STUNT_TURN_LEFT:
    case BuildingType.STUNT_TURN_RIGHT: {
      // A quarter circle about the inside corner; it leans in towards it.
      const side = type === BuildingType.STUNT_TURN_LEFT ? -1 : 1;
      return {
        samples: 48, turn: -side,
        at: σ => {
          const a = σ * Math.PI / 2, bank = BANK * Math.sin(Math.PI * σ);
          // Towards the corner, horizontally.
          const inU = -Math.sin(a), inW = side * Math.cos(a);
          return { u: 0.5 * Math.sin(a), w: side * 0.5 * (1 - Math.cos(a)), y: 0,
            upU: inU * Math.sin(bank), upW: inW * Math.sin(bank), upY: Math.cos(bank) };
        },
      };
    }
    case BuildingType.STUNT_LOOP: {
      // In along the floor, drifting left; once round; out drifting back, beside the way in.
      const lead = 0.16, R = LOOP_RADIUS;
      return {
        samples: 160, turn: 0,
        at: σ => {
          if (σ < lead) return flat(0.5 * σ / lead, -LOOP_SHIFT * smooth(σ / lead), 0);
          if (σ > 1 - lead) { const k = (σ - (1 - lead)) / lead; return flat(0.5 + 0.5 * k, LOOP_SHIFT * (1 - smooth(k)), 0); }
          const θ = 2 * Math.PI * (σ - lead) / (1 - 2 * lead);
          return { u: 0.5 + R * Math.sin(θ), w: -LOOP_SHIFT * Math.cos(θ / 2), y: R * (1 - Math.cos(θ)),
            upU: -Math.sin(θ), upW: 0, upY: Math.cos(θ) };
        },
      };
    }
    case BuildingType.STUNT_CORKSCREW: {
      // Once round the inside of a tube lying along the way in: up the left wall, over the top, down the right.
      const R = CORKSCREW_RADIUS;
      return {
        samples: 128, turn: 0,
        at: σ => {
          const φ = 2 * Math.PI * smooth(σ);
          return { u: σ, w: -R * Math.sin(φ), y: R * (1 - Math.cos(φ)), upU: 0, upW: Math.sin(φ), upY: Math.cos(φ) };
        },
      };
    }
    case BuildingType.STUNT_WALL_RIDE: {
      // Up a curved wall on the right until nearly sideways, and back down.
      const R = WALL_RADIUS;
      return {
        samples: 96, turn: 0,
        at: σ => {
          const φ = WALL_TILT * (1 - Math.cos(2 * Math.PI * σ)) / 2;
          return { u: σ, w: R * Math.sin(φ), y: R * (1 - Math.cos(φ)), upU: 0, upW: -Math.sin(φ), upY: Math.cos(φ) };
        },
      };
    }
    case BuildingType.STUNT_RAMP:
      // Curved up from level, steepest at the lip.
      return { samples: 24, turn: 0, at: σ => flat(KICK_RUN * σ, 0, KICK_RISE * σ * σ) };
    default:
      // Straight, climb and landing: an S-curve between the two levels, level at both ends.
      return { samples: rise ? 48 : 8, turn: 0, at: σ => flat(σ, 0, rise * (1 - Math.cos(Math.PI * σ)) / 2) };
  }
}

/** One frame along a piece, in world units, with its distance from the entry. */
export interface TrackFrame {
  /** Distance along the centreline from the piece's entry, in cells. */
  s: number;
  x: number; y: number; z: number;
  /** Unit tangent (the way along), deck normal and the deck's right, in world axes. */
  t: THREE.Vector3;
  n: THREE.Vector3;
  b: THREE.Vector3;
  /** Curvature of the path towards the deck, 1/cells: a loop's 1/R, a crest's negative. */
  bend: number;
  /** Way the chase camera should look, as a car yaw. */
  aim: number;
}

/** A piece of track laid out in the city, ready to drive. */
export interface TrackPiece {
  id: string;
  type: StuntType;
  cellX: number;
  cellZ: number;
  slot: StuntTrackSlot;
  frames: TrackFrame[];
  /** Total length of its centreline, in cells. */
  length: number;
  next: TrackPiece | null;
  prev: TrackPiece | null;
  /** Ground under its entry (the track's start), world units. */
  base: number;
}

const yawOf = (h: Heading) => { const [dx, dz] = HEADING_STEP[h]; return Math.atan2(-dz, dx); };

/** Lays out one piece's frames in the world. */
function framePiece(type: StuntType, cellX: number, cellZ: number, slot: StuntTrackSlot, base: number): { frames: TrackFrame[]; length: number } {
  const [fx, fz] = HEADING_STEP[slot.heading];
  // Right of the way in: north's right is east.
  const rx = -fz, rz = fx;
  const ex = cellX + 0.5 - fx * 0.5, ez = cellZ + 0.5 - fz * 0.5;
  const y0 = base + (DECK_Y + slot.level * STUNT_LEVEL_HEIGHT) * CELL_SIZE;
  const rise = (slot.exitLevel - slot.level) * STUNT_LEVEL_HEIGHT;
  const line = centreline(type, rise);
  const world = (p: LocalPoint) => new THREE.Vector3(
    (ex + fx * p.u + rx * p.w) * CELL_SIZE, y0 + p.y * CELL_SIZE, (ez + fz * p.u + rz * p.w) * CELL_SIZE,
  );
  const n = line.samples;
  const points: THREE.Vector3[] = [];
  const ups: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const p = line.at(i / n);
    points.push(world(p));
    ups.push(new THREE.Vector3(fx * p.upU + rx * p.upW, p.upY, fz * p.upU + rz * p.upW));
  }
  const frames: TrackFrame[] = [];
  let s = 0;
  const yaw0 = yawOf(slot.heading);
  for (let i = 0; i <= n; i++) {
    if (i > 0) s += points[i].distanceTo(points[i - 1]) / CELL_SIZE;
    const ahead = points[Math.min(n, i + 1)], behind = points[Math.max(0, i - 1)];
    const t = ahead.clone().sub(behind).normalize();
    const up = ups[i].clone().addScaledVector(t, -ups[i].dot(t)).normalize();
    const b = new THREE.Vector3().crossVectors(t, up).normalize();
    const p = points[i];
    frames.push({ s, x: p.x / CELL_SIZE, y: p.y, z: p.z / CELL_SIZE, t, n: up, b, bend: 0, aim: yaw0 + line.turn * (Math.PI / 2) * (i / n) });
  }
  // How sharply the tangent turns towards the deck between neighbouring frames.
  for (let i = 0; i <= n; i++) {
    const a = frames[Math.max(0, i - 1)], c = frames[Math.min(n, i + 1)];
    const ds = c.s - a.s;
    frames[i].bend = ds > 0 ? c.t.clone().sub(a.t).divideScalar(ds).dot(frames[i].n) : 0;
  }
  return { frames, length: s };
}

/** The frame `s` cells along a piece, blended between its samples. */
export function trackFrameAt(piece: TrackPiece, s: number, out?: TrackFrame): TrackFrame {
  const f = piece.frames;
  // Before the entry: on the entry's line, out over its lead-in (see stuntEntryApron).
  const before = Math.min(0, s);
  s = Math.max(0, Math.min(piece.length, s));
  let lo = 0, hi = f.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (f[mid].s <= s) lo = mid; else hi = mid;
  }
  const a = f[lo], b = f[hi];
  const k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  const r = out ?? { s: 0, x: 0, y: 0, z: 0, t: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3(), bend: 0, aim: 0 };
  r.s = s;
  r.x = a.x + (b.x - a.x) * k; r.y = a.y + (b.y - a.y) * k; r.z = a.z + (b.z - a.z) * k;
  r.t.copy(a.t).lerp(b.t, k).normalize();
  r.n.copy(a.n).lerp(b.n, k);
  r.n.addScaledVector(r.t, -r.n.dot(r.t)).normalize();
  r.b.crossVectors(r.t, r.n).normalize();
  r.bend = a.bend + (b.bend - a.bend) * k;
  r.aim = a.aim + (b.aim - a.aim) * k;
  if (before < 0) {
    r.s = before;
    r.x += r.t.x * before; r.y += r.t.y * before * CELL_SIZE; r.z += r.t.z * before;
  }
  return r;
}

/**
 * How far back from its entry a track starting on the ground can be got onto,
 * in cells: half a car and a little, so a car is on the track by the time its
 * nose reaches the first rise. A track starting off the ground has none.
 */
export const ENTRY_APRON = 0.3;
export function stuntEntryApron(piece: TrackPiece): number {
  return !piece.prev && piece.slot.level === 0 ? ENTRY_APRON : 0;
}

/**
 * The spot behind the entry of a track starting on the ground where (x, z)
 * stands, on its lead-in, if it is there; s is negative.
 */
export function entryApronSpot(piece: TrackPiece, x: number, z: number): DeckSpot | null {
  const apron = stuntEntryApron(piece);
  if (!apron) return null;
  const f = piece.frames[0];
  const th = Math.hypot(f.t.x, f.t.z), bh = Math.hypot(f.b.x, f.b.z);
  if (th < 0.5 || bh < 0.5) return null;
  const s = ((x - f.x) * f.t.x + (z - f.z) * f.t.z) / th;
  const offset = ((x - f.x) * f.b.x + (z - f.z) * f.b.z) / bh;
  if (s < -apron || s > 0 || Math.abs(offset) > STUNT_TRACK_WIDTH / 2) return null;
  return { s, offset, y: f.y + f.b.y * offset * CELL_SIZE, frame: trackFrameAt(piece, s) };
}

/** Where a point lies on a piece's deck: how far along, how far across, and the deck's height there. */
export interface DeckSpot { s: number; offset: number; y: number; frame: TrackFrame }

/**
 * The spot on a piece's upward-facing deck under or over (x, z), if any:
 * the one nearest height `y` (world units) among those within `reach`.
 */
export function deckSpotAt(piece: TrackPiece, x: number, z: number, y: number, reach = Infinity): DeckSpot | null {
  const half = STUNT_TRACK_WIDTH / 2;
  let best: DeckSpot | null = null;
  const f = piece.frames;
  for (let i = 0; i < f.length - 1; i++) {
    const a = f[i], c = f[i + 1];
    if (a.n.y < 0.5) continue;
    // Along this sample's span, over the ground.
    const sx = c.x - a.x, sz = c.z - a.z, span = sx * sx + sz * sz;
    if (span < 1e-9) continue;
    const k = ((x - a.x) * sx + (z - a.z) * sz) / span;
    if (k < -1e-6 || k > 1 + 1e-6) continue;
    const s = a.s + (c.s - a.s) * clamp01(k);
    const frame = trackFrameAt(piece, s);
    // Across the deck: the right vector's run over the ground.
    const bh = Math.hypot(frame.b.x, frame.b.z);
    if (bh < 0.3) continue;
    const offset = ((x - frame.x) * frame.b.x + (z - frame.z) * frame.b.z) / (bh * bh);
    if (Math.abs(offset) > half) continue;
    const deckY = frame.y + frame.b.y * offset * CELL_SIZE;
    if (Math.abs(deckY - y) > reach) continue;
    if (!best || Math.abs(deckY - y) < Math.abs(best.y - y)) best = { s, offset, y: deckY, frame };
  }
  return best;
}

/** The track pieces of a town, linked into their runs, for driving and drawing. */
export class StuntTrackMap {
  readonly pieces: TrackPiece[] = [];
  private byCell = new Map<string, TrackPiece>();

  add(piece: TrackPiece): void {
    this.pieces.push(piece);
    this.byCell.set(`${piece.cellX},${piece.cellZ}`, piece);
  }

  /** The piece on the cell under (x, z), if any. */
  at(x: number, z: number): TrackPiece | null {
    return this.byCell.get(`${Math.floor(x)},${Math.floor(z)}`) ?? null;
  }
}

/** Which way each stunt lot is entered: as turned, or for an unturned kicker away from its road. */
export type StuntHeadingOf = (b: PlacedBuilding) => Heading;

/**
 * Lays out the town's track: every stunt piece except a kicker on its own,
 * which keeps its plain ramp (see StuntRamps). Each run stands on the ground
 * under its first piece.
 */
export function planStuntTrack(buildings: readonly PlacedBuilding[], headingOf: StuntHeadingOf, ground?: HeightField | null): StuntTrackMap {
  const slots = layoutStuntTrack(buildings, headingOf);
  const map = new StuntTrackMap();
  const byId = new Map<string, PlacedBuilding>();
  for (const b of buildings) if (isStuntPiece(b.type)) byId.set(b.id, b);
  // The ground under the entry of the first piece of each run.
  const baseOf = (id: string): number => {
    const seen = new Set<string>();
    let at = id;
    while (slots.get(at)?.prev && !seen.has(at)) { seen.add(at); at = slots.get(at)!.prev!; }
    const b = byId.get(at)!, slot = slots.get(at)!;
    const [fx, fz] = HEADING_STEP[slot.heading];
    return ground?.heightAt(b.position.x + 0.5 - fx * 0.45, b.position.z + 0.5 - fz * 0.45) ?? 0;
  };
  const made = new Map<string, TrackPiece>();
  for (const [id, slot] of slots) {
    const b = byId.get(id)!;
    if (b.type === BuildingType.STUNT_RAMP && !slot.prev) continue;
    const base = baseOf(id);
    const type = b.type as StuntType;
    const { frames, length } = framePiece(type, b.position.x, b.position.z, slot, base);
    const piece: TrackPiece = { id, type, cellX: b.position.x, cellZ: b.position.z, slot, frames, length, next: null, prev: null, base };
    made.set(id, piece);
    map.add(piece);
  }
  for (const piece of map.pieces) {
    piece.next = piece.slot.next ? made.get(piece.slot.next) ?? null : null;
    piece.prev = piece.slot.prev ? made.get(piece.slot.prev) ?? null : null;
  }
  return map;
}

/**
 * What a piece is to things not riding it: its raised deck as boxes a car
 * runs into from the side and can pass under when it is high enough, and the
 * legs holding it up. A deck still within a kerb's step of the ground is left
 * out, so a car can roll onto it from the road.
 */
export function stuntTrackObstacles(piece: TrackPiece, ground?: HeightField | null): Obstacle[] {
  const out: Obstacle[] = [];
  const half = STUNT_TRACK_WIDTH / 2;
  const SEGMENTS = Math.max(4, Math.round(piece.frames.length / 8));
  const per = (piece.frames.length - 1) / SEGMENTS;
  for (let k = 0; k < SEGMENTS; k++) {
    const span = piece.frames.slice(Math.floor(k * per), Math.ceil((k + 1) * per) + 1);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, lo = Infinity, hi = -Infinity, centreHi = -Infinity;
    for (const f of span) {
      for (const side of [-half, half]) {
        const px = f.x + f.b.x * side, pz = f.z + f.b.z * side, py = f.y + f.b.y * side * CELL_SIZE;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
        lo = Math.min(lo, py); hi = Math.max(hi, py);
      }
      centreHi = Math.max(centreHi, f.y);
    }
    const floor = ground?.heightAt((x0 + x1) / 2, (z0 + z1) / 2) ?? 0;
    // Low enough to drive onto: nothing to bump into.
    if ((centreHi - floor) / CELL_SIZE <= CLIMB) continue;
    const bottom = (lo - floor) / CELL_SIZE - DECK_THICKNESS;
    out.push({
      x0, x1, z0, z1, base: floor / CELL_SIZE, top: (hi - floor) / CELL_SIZE + RAIL,
      ...(bottom > HEADROOM ? { bottom: floor / CELL_SIZE + bottom } : {}),
    });
  }
  for (const leg of legsOf(piece, ground)) {
    out.push({ x0: leg.x - 0.03, x1: leg.x + 0.03, z0: leg.z - 0.03, z1: leg.z + 0.03, base: leg.ground / CELL_SIZE, top: (leg.top - leg.ground) / CELL_SIZE });
  }
  return out;
}

/** Trestle legs under a raised deck: at the middle of plain pieces, at the ends of the floor of a loop or corkscrew. */
function legsOf(piece: TrackPiece, ground?: HeightField | null): Array<{ x: number; z: number; top: number; ground: number }> {
  const at = piece.type === BuildingType.STUNT_LOOP ? [0.06, 0.94]
    : piece.type === BuildingType.STUNT_CORKSCREW || piece.type === BuildingType.STUNT_WALL_RIDE ? [0.04, 0.96] : [0.5];
  const legs: Array<{ x: number; z: number; top: number; ground: number }> = [];
  for (const share of at) {
    const f = trackFrameAt(piece, share * piece.length);
    const floor = ground?.heightAt(f.x, f.z) ?? 0;
    const top = f.y - DECK_THICKNESS * CELL_SIZE;
    if (top - floor > 0.06 * CELL_SIZE && f.n.y > 0.8) legs.push({ x: f.x, z: f.z, top, ground: floor });
  }
  return legs;
}

/** All pieces as one mesh of vertex-coloured strips: a steel deck, yellow edges, red and white sides, an accent per stunt. */
export function stuntTrackGeometry(pieces: readonly TrackPiece[], ground?: HeightField | null): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, hex: number) => {
    color.setHex(hex);
    for (const p of [a, b, c, a, c, d]) {
      positions.push(p.x, p.y, p.z);
      colors.push(color.r, color.g, color.b);
    }
  };
  const half = STUNT_TRACK_WIDTH / 2;
  const at = (f: TrackFrame, across: number, up: number) => new THREE.Vector3(
    (f.x + f.b.x * across + f.n.x * up) * CELL_SIZE,
    f.y + (f.b.y * across + f.n.y * up) * CELL_SIZE,
    (f.z + f.b.z * across + f.n.z * up) * CELL_SIZE,
  );
  for (const piece of pieces) {
    const accent = ACCENT[piece.type] ?? RED;
    const strips: Array<[number, number, number]> = [[-half, -half + 0.04, EDGE], [-half + 0.04, half - 0.04, DECK], [half - 0.04, half, EDGE]];
    const f = piece.frames;
    // Chevrons along the sides every so many cells, whatever the sampling.
    const band = (s: number) => Math.floor(s / 0.12) % 2 ? WHITE : accent;
    for (let i = 0; i < f.length - 1; i++) {
      const a = f[i], c = f[i + 1];
      for (const [t0, t1, hex] of strips) quad(at(a, t0, 0), at(c, t0, 0), at(c, t1, 0), at(a, t1, 0), hex);
      quad(at(a, -half, -DECK_THICKNESS), at(a, half, -DECK_THICKNESS), at(c, half, -DECK_THICKNESS), at(c, -half, -DECK_THICKNESS), BACK);
      for (const side of [-half, half]) {
        quad(at(a, side, -DECK_THICKNESS), at(c, side, -DECK_THICKNESS), at(c, side, RAIL), at(a, side, RAIL), band((a.s + c.s) / 2));
      }
    }
    // Close off an end nothing joins.
    for (const [frame, open] of [[f[0], !piece.prev], [f[f.length - 1], !piece.next]] as const) {
      if (open) quad(at(frame, -half, -DECK_THICKNESS), at(frame, half, -DECK_THICKNESS), at(frame, half, 0), at(frame, -half, 0), BACK);
    }
    // Legs: a square steel post from the ground to the underside.
    for (const leg of legsOf(piece, ground)) {
      const r = 0.025 * CELL_SIZE, x = leg.x * CELL_SIZE, z = leg.z * CELL_SIZE;
      const corner = (dx: number, dz: number, y: number) => new THREE.Vector3(x + dx * r, y, z + dz * r);
      for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
        quad(corner(ax, az, leg.ground), corner(bx, bz, leg.ground), corner(bx, bz, leg.top), corner(ax, az, leg.top), STEEL);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The track as one mesh. */
export function stuntTrackMesh(pieces: readonly TrackPiece[], ground?: HeightField | null): THREE.Mesh {
  const mesh = new THREE.Mesh(
    stuntTrackGeometry(pieces, ground),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.1, side: THREE.DoubleSide }),
  );
  mesh.name = 'stunt-track';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * One piece on its own lot, for the placement preview and the gallery:
 * centred on the origin, starting at `level` (by default where a piece on its
 * own would), on legs down to y = 0.
 */
export function stuntPiecePreview(type: StuntType, heading: Heading, level?: number): THREE.Mesh {
  const shape = STUNT_PIECES[type];
  level ??= Math.max(0, -shape.rise);
  const exitLevel = Math.max(0, Math.min(MAX_STUNT_LEVEL, level + shape.rise));
  const slot: StuntTrackSlot = { level, exitLevel, heading, exit: heading };
  const { frames, length } = framePiece(type, -0.5, -0.5, slot, 0);
  return stuntTrackMesh([{ id: 'preview', type, cellX: -1, cellZ: -1, slot, frames, length, next: null, prev: null, base: 0 }]);
}
