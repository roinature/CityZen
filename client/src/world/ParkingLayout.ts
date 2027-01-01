/**
 * Layout of surface parking lots, shared by the painted bays, the cars standing in
 * them, the curb cuts of their entrances and the build preview.
 *
 * A lot is every parking cell that touches another, as a street is made of its road
 * cells. It is split into rectangles, and each gets rows of bays along driving aisles,
 * lanes joining the aisles, and entrances from the streets beside it. Everything keeps
 * clear of the sidewalks, which are taken from the cells along a street.
 * All values are in cells.
 */
import { BuildingType, isRoundabout, type PlacedBuilding, type Position } from '@cityzen/shared';
import type { CityStyle } from './CityStyle.js';
import { getActiveDLCBuildingModel } from './DLCBuildingModels.js';
import { DRIVEWAY_CUT_HALF, type DepotDriveway, sideToFacing } from './DepotDriveway.js';
import type { MeshBuilder } from './MeshBuilder.js';
import { SIDEWALK, SIDES, isPaved, type RoadMap } from './RoadSurface.js';

export interface Box { x0: number; z0: number; x1: number; z1: number }
/** A strip cars drive along. */
export interface DriveStrip extends Box { alongX: boolean }
export interface ParkingBay extends Box {
  /** The parking building whose cell holds the bay's centre. */
  lotId: string;
  /** Unit vector from the bay out to its aisle. */
  out: readonly [number, number];
}
export interface ParkingLot {
  cells: PlacedBuilding[];
  bays: ParkingBay[];
  /** Driving aisles between the rows of bays. */
  aisles: DriveStrip[];
  /** Lanes across the rows: in from the street, and from aisle to aisle. */
  lanes: DriveStrip[];
  /** Ground left over beside the bays, planted. */
  borders: Box[];
  entrances: DepotDriveway[];
}

/** Smallest lot the player draws, in cells each way: room for an aisle with a row on both sides. */
export const MIN_PARKING_SIDE = 2;
/** Narrowest bay: room for a car door to swing open beside the next car. */
const BAY_WIDTH = 0.28;
const MAX_BAY_WIDTH = 0.33;
/** Bay depth and aisle width: 5.5 m and 6 m. */
const BAY_DEPTH = 0.46;
const AISLE = 0.5;
/** An aisle takes up to this much spare depth before the rest is planted. */
const AISLE_SPARE = 0.12;
const LANE = 0.52;
/** Clear strip along the lot's edges. */
const EDGE = 0.04;
/** Cells from which a lot gets a second way in, where another side has a street. */
const TWO_ENTRANCES = 9;

/** Whether the active era parks cars inside a building, one to a tile, instead of on open ground. */
export function hasParkingStructure(cultureId?: string): boolean {
  const model = getActiveDLCBuildingModel(BuildingType.PARKING, cultureId);
  // The motor pool is an open yard: its model only paints bays, which the lot does itself.
  return !!model && !model.id.endsWith('motor-pool');
}

/** The rectangle drawn from one cell to another, grown to the smallest lot and kept on the map. */
export function parkingRect(start: Position, end: Position, gridSize: number): { x: number; z: number; w: number; d: number } {
  const span = (a: number, b: number): [number, number] => {
    const size = Math.max(Math.abs(b - a) + 1, MIN_PARKING_SIDE);
    const from = b < a ? a - size + 1 : a;
    return [Math.max(0, Math.min(from, gridSize - size)), size];
  };
  const [x, w] = span(start.x, end.x), [z, d] = span(start.z, end.z);
  return { x, z, w, d };
}

interface Rect { x: number; z: number; w: number; d: number }
/** A way into a rectangle: which side of it (an index of SIDES) and where along that side. */
interface Mouth { side: number; at: number }

interface Plan {
  rect: Rect;
  /** Whether the rows and aisles run along x. */
  alongX: boolean;
  /** What is left inside the sidewalks and the edge strip. */
  inner: Box;
  rows: Array<{ box: Box; out: readonly [number, number] }>;
  aisles: DriveStrip[];
  lanes: DriveStrip[];
  borders: Box[];
  mouths: Mouth[];
}

const contains = (b: Box, x: number, z: number) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 - 1e-6 && a.x1 > b.x0 + 1e-6 && a.z0 < b.z1 - 1e-6 && a.z1 > b.z0 + 1e-6;
const key = (x: number, z: number) => `${x},${z}`;

/** Splits cells into rectangles, the largest first. */
function splitRects(cells: ReadonlySet<string>): Rect[] {
  const left = new Set(cells);
  const rects: Rect[] = [];
  while (left.size) {
    let best: Rect | undefined;
    for (const cell of left) {
      const [x, z] = cell.split(',').map(Number);
      // Only cells with nothing before them on a side can be the corner of a largest rectangle.
      if (left.has(key(x - 1, z)) && left.has(key(x, z - 1)) && left.has(key(x - 1, z - 1))) continue;
      for (let w = 1, depth = Infinity; left.has(key(x + w - 1, z)); w++) {
        let d = 0;
        while (d < depth && left.has(key(x + w - 1, z + d))) d++;
        depth = d;
        const area = w * d, bestArea = best ? best.w * best.d : 0;
        if (!best || area > bestArea
          // Of equal ones the squarer, then the first on the map, whatever order the cells were built in.
          || (area === bestArea && (Math.min(w, d) > Math.min(best.w, best.d)
            || (Math.min(w, d) === Math.min(best.w, best.d) && (x < best.x || (x === best.x && z < best.z)))))) best = { x, z, w, d };
      }
    }
    for (let x = best!.x; x < best!.x + best!.w; x++) for (let z = best!.z; z < best!.z + best!.d; z++) left.delete(key(x, z));
    rects.push(best!);
  }
  return rects;
}

/** The cells just outside one side of a rectangle, with where each starts along it. */
function beside(rect: Rect, side: number): Array<{ x: number; z: number; from: number }> {
  const [dx] = SIDES[side];
  const out = [];
  if (dx) for (let z = rect.z; z < rect.z + rect.d; z++) out.push({ x: dx > 0 ? rect.x + rect.w : rect.x - 1, z, from: z });
  else for (let x = rect.x; x < rect.x + rect.w; x++) out.push({ x, z: SIDES[side][1] > 0 ? rect.z + rect.d : rect.z - 1, from: x });
  return out;
}

/** Where a mouth meets the edge of its rectangle. */
function mouthPoint(rect: Rect, { side, at }: Mouth): [number, number] {
  const [dx, dz] = SIDES[side];
  if (dx) return [dx > 0 ? rect.x + rect.w : rect.x, at];
  return [at, dz > 0 ? rect.z + rect.d : rect.z];
}

/** How far in from a mouth the nearest aisle or lane is; Infinity when straight in never meets one. */
function reach(plan: Plan, mouth: Mouth): number {
  const [mx, mz] = mouthPoint(plan.rect, mouth), [dx, dz] = SIDES[mouth.side];
  const depth = dx ? plan.rect.w : plan.rect.d;
  for (let s = 0.02; s < depth; s += 0.04) {
    const x = mx - dx * s, z = mz - dz * s;
    if (plan.aisles.some(b => contains(b, x, z)) || plan.lanes.some(b => contains(b, x, z))) return s;
  }
  return Infinity;
}

/** Opens a lane from a mouth in to the nearest aisle. */
function openMouth(plan: Plan, mouth: Mouth): void {
  const length = reach(plan, mouth);
  if (!Number.isFinite(length)) return;
  const [mx, mz] = mouthPoint(plan.rect, mouth), [dx, dz] = SIDES[mouth.side];
  const ex = mx - dx * length, ez = mz - dz * length;
  plan.lanes.push({
    alongX: dx !== 0,
    x0: Math.min(mx, ex) - (dz ? LANE / 2 : 0), x1: Math.max(mx, ex) + (dz ? LANE / 2 : 0),
    z0: Math.min(mz, ez) - (dx ? LANE / 2 : 0), z1: Math.max(mz, ez) + (dx ? LANE / 2 : 0),
  });
  plan.mouths.push(mouth);
}

/** Rows and aisles of a rectangle, running one way or the other. */
function planRows(rect: Rect, alongX: boolean, paved: readonly boolean[]): Plan {
  const inset = paved.map(p => EDGE + (p ? SIDEWALK : 0));
  const inner: Box = {
    x0: rect.x + inset[2], x1: rect.x + rect.w - inset[0],
    z0: rect.z + inset[3], z1: rect.z + rect.d - inset[1],
  };
  // u runs along the rows, v across them.
  const [u0, u1, v0, v1] = alongX ? [inner.x0, inner.x1, inner.z0, inner.z1] : [inner.z0, inner.z1, inner.x0, inner.x1];
  const box = (a: number, b: number): Box => alongX ? { x0: u0, x1: u1, z0: a, z1: b } : { x0: a, x1: b, z0: u0, z1: u1 };
  const depth = v1 - v0;
  let rowCount = 1;
  while ((rowCount + 1) * BAY_DEPTH + Math.ceil((rowCount + 1) / 2) * AISLE <= depth + 1e-6) rowCount++;
  const aisleCount = Math.ceil(rowCount / 2);
  // A strip one tile deep beside a street is shallower than a full row and aisle: both give a little.
  const bay = Math.min(BAY_DEPTH, depth * 0.58);
  const aisle = Math.min(AISLE + AISLE_SPARE, (depth - rowCount * bay) / aisleCount);
  const spare = Math.max(0, depth - rowCount * bay - aisleCount * aisle);
  const [lowStreet, highStreet] = alongX ? [paved[3], paved[1]] : [paved[2], paved[0]];
  // Spare ground goes away from the street, and an aisle with a single row lies on the street's side of it.
  const low = lowStreet === highStreet ? spare / 2 : lowStreet ? 0 : spare;
  const flip = lowStreet && !highStreet;
  const plan: Plan = { rect, alongX, inner, rows: [], aisles: [], lanes: [], borders: [], mouths: [] };
  const at = (a: number, b: number) => flip ? box(v1 - (spare - low) - b, v1 - (spare - low) - a) : box(v0 + low + a, v0 + low + b);
  const facing = (sign: number): readonly [number, number] => {
    const s = flip ? -sign : sign;
    return alongX ? [0, s] : [s, 0];
  };
  let v = 0;
  for (let i = 0; i < aisleCount; i++) {
    plan.rows.push({ box: at(v, v + bay), out: facing(1) });
    plan.aisles.push({ ...at(v + bay, v + bay + aisle), alongX });
    v += bay + aisle;
    if (i * 2 + 1 < rowCount) {
      plan.rows.push({ box: at(v, v + bay), out: facing(-1) });
      v += bay;
    }
  }
  if (low > 0.06) plan.borders.push(box(v0, v0 + low - 0.02));
  if (spare - low > 0.06) plan.borders.push(box(v1 - (spare - low) + 0.02, v1));
  return plan;
}

/** Bays of a planned rectangle: its rows, less where the lanes cross them. */
function fillBays(plan: Plan, lotIdAt: (x: number, z: number) => string, blocked: readonly Box[]): ParkingBay[] {
  const bays: ParkingBay[] = [];
  for (const { box, out } of plan.rows) {
    const [u0, u1] = plan.alongX ? [box.x0, box.x1] : [box.z0, box.z1];
    const cuts = plan.lanes.filter(lane => overlaps(lane, box))
      .map(lane => plan.alongX ? [lane.x0 - 0.02, lane.x1 + 0.02] : [lane.z0 - 0.02, lane.z1 + 0.02])
      .sort((a, b) => a[0] - b[0]);
    let from = u0;
    for (const [c0, c1] of [...cuts, [u1, u1]]) {
      const to = Math.min(c0, u1), length = to - from;
      const count = Math.floor((length + 1e-6) / BAY_WIDTH);
      if (count > 0) {
        const width = Math.min(MAX_BAY_WIDTH, length / count), slack = length - width * count;
        // Spare length goes to the outer end of the row, or is shared when no lane cuts it.
        const start = from + (from > u0 ? 0 : to < u1 ? slack : slack / 2);
        for (let i = 0; i < count; i++) {
          const a = start + i * width, b = a + width;
          const spot: Box = plan.alongX ? { x0: a, x1: b, z0: box.z0, z1: box.z1 } : { x0: box.x0, x1: box.x1, z0: a, z1: b };
          if (blocked.some(corner => overlaps(corner, spot))) continue;
          bays.push({ ...spot, out, lotId: lotIdAt((spot.x0 + spot.x1) / 2, (spot.z0 + spot.z1) / 2) });
        }
      }
      from = Math.max(from, c1);
    }
  }
  return bays;
}

/** Lays out every open parking lot of a town. */
export function layoutParkingLots(buildings: readonly PlacedBuilding[], roads: RoadMap): ParkingLot[] {
  const byCell = new Map<string, PlacedBuilding>();
  for (const b of buildings) if (b.type === BuildingType.PARKING) byCell.set(key(b.position.x, b.position.z), b);
  const lots: ParkingLot[] = [];
  const seen = new Set<string>();
  for (const first of byCell.keys()) {
    if (seen.has(first)) continue;
    const cells = new Set([first]);
    seen.add(first);
    for (const cell of cells) {
      const [x, z] = cell.split(',').map(Number);
      for (const [dx, dz] of SIDES) {
        const next = key(x + dx, z + dz);
        if (!byCell.has(next) || seen.has(next)) continue;
        seen.add(next);
        cells.add(next);
      }
    }
    lots.push(layoutLot(cells, byCell, roads));
  }
  return lots;
}

function layoutLot(cells: ReadonlySet<string>, byCell: ReadonlyMap<string, PlacedBuilding>, roads: RoadMap): ParkingLot {
  const roadAt = (x: number, z: number) => roads.get(key(x, z));
  /** 0 for a road cars cannot turn in from, 2 for a plain stretch of street, 1 for a junction. */
  const access = (x: number, z: number): number => {
    const road = roadAt(x, z);
    if (!road || isRoundabout(road.type) || road.type === BuildingType.RAIL_CROSSING
      || road.type === BuildingType.ROAD_HIGHWAY || road.building.elevation) return 0;
    return SIDES.filter(([dx, dz]) => roadAt(x + dx, z + dz)).length <= 2 ? 2 : 1;
  };

  /** Ways in from the streets, best first: a short lane, near the middle, clear of junctions and corners. */
  const streetMouths = (plan: Plan, paved: readonly boolean[]): Array<Mouth & { score: number }> => {
    const found: Array<Mouth & { score: number }> = [];
    for (let side = 0; side < 4; side++) {
      const along = beside(plan.rect, side).map(c => ({ from: c.from, access: access(c.x, c.z) }));
      if (!along.some(c => c.access)) continue;
      const start = along[0].from, end = start + along.length;
      const at = (p: number) => along[Math.max(0, Math.min(along.length - 1, Math.floor(p - start)))].access;
      const spots = new Set<number>();
      for (let p = start + 0.5; p < end; p += 0.5) spots.add(p);
      // Straight into the end of an aisle needs no lane.
      for (const aisle of plan.aisles) spots.add(SIDES[side][0] ? (aisle.z0 + aisle.z1) / 2 : (aisle.x0 + aisle.x1) / 2);
      const lowCorner = paved[SIDES[side][0] ? 3 : 2], highCorner = paved[SIDES[side][0] ? 1 : 0];
      for (const p of spots) {
        const open = Math.min(at(p - 0.2), at(p + 0.2));
        const length = open ? reach(plan, { side, at: p }) : Infinity;
        if (!Number.isFinite(length)) continue;
        const corner = (lowCorner && p - DRIVEWAY_CUT_HALF < start + SIDEWALK) || (highCorner && p + DRIVEWAY_CUT_HALF > end - SIDEWALK);
        found.push({ side, at: p, score: length + Math.abs(p - (start + end) / 2) * 0.15 + (open === 2 ? 0 : 0.5) + (corner ? 1 : 0) });
      }
    }
    return found.sort((a, b) => a.score - b.score);
  };

  const plans = splitRects(cells).map(rect => {
    const paved = SIDES.map((_, side) => beside(rect, side).some(c => isPaved(roadAt(c.x, c.z)?.type)));
    const options = (rect.w >= rect.d ? [true, false] : [false, true]).map(alongX => {
      const plan = planRows(rect, alongX, paved);
      const mid: Mouth[] = [];
      if (plan.aisles.length > 1) {
        // The central lane joins every aisle, in line with the way in when that crosses the rows.
        const rowSides = alongX ? [1, 3] : [0, 2];
        const way = streetMouths(plan, paved).find(m => rowSides.includes(m.side));
        const u = way?.at ?? (alongX ? rect.x + rect.w / 2 : rect.z + rect.d / 2);
        const { inner } = plan;
        // It ends at the outer aisles: the rows beyond them are only crossed by an entrance.
        const lows = plan.aisles.map(a => alongX ? a.z0 : a.x0), highs = plan.aisles.map(a => alongX ? a.z1 : a.x1);
        const lane = [Math.max(alongX ? inner.x0 : inner.z0, u - LANE / 2), Math.min(alongX ? inner.x1 : inner.z1, u + LANE / 2)];
        const across = [Math.min(...lows), Math.max(...highs)];
        plan.lanes.push(alongX ? { x0: lane[0], x1: lane[1], z0: across[0], z1: across[1], alongX: false } : { x0: across[0], x1: across[1], z0: lane[0], z1: lane[1], alongX: true });
      }
      const ways = streetMouths(plan, paved);
      if (ways[0]) mid.push(ways[0]);
      if (ways[0] && rect.w * rect.d >= TWO_ENTRANCES) {
        const second = ways.find(m => m.side === ((ways[0].side + 2) & 3)) ?? ways.find(m => m.side !== ways[0].side);
        if (second) mid.push(second);
      }
      for (const mouth of mid) openMouth(plan, mouth);
      return { plan, bays: fillBays(plan, () => '', []).length };
    });
    // Long aisles drive better than many short dead ends: the short way has to hold a good deal more.
    return options[1].bays > options[0].bays * 1.3 ? options[1].plan : options[0].plan;
  });

  // Rectangles without a street of their own are reached through a neighbour that has one.
  const entrances = plans.map(plan => plan.mouths.slice());
  const joined = new Set(plans.filter(plan => plan.mouths.length));
  if (!joined.size) joined.add(plans[0]);
  for (let grew = true; grew && joined.size < plans.length;) {
    grew = false;
    for (const plan of plans) {
      if (joined.has(plan)) continue;
      let best: { from: Plan; mouth: Mouth; into: Mouth; score: number } | undefined;
      for (let side = 0; side < 4; side++) {
        const edge = beside(plan.rect, side);
        for (const from of joined) {
          const shared = edge.filter(c => c.x >= from.rect.x && c.x < from.rect.x + from.rect.w && c.z >= from.rect.z && c.z < from.rect.z + from.rect.d);
          if (!shared.length) continue;
          const a = shared[0].from, b = shared[shared.length - 1].from + 1;
          for (let p = a + LANE / 2; p <= b - LANE / 2 + 1e-6; p += 0.08) {
            const into: Mouth = { side, at: p }, mouth: Mouth = { side: (side + 2) & 3, at: p };
            const score = reach(plan, into) + reach(from, mouth);
            if (Number.isFinite(score) && (!best || score < best.score - 1e-6)) best = { from, mouth, into, score };
          }
        }
      }
      if (!best) continue;
      openMouth(plan, best.into);
      openMouth(best.from, best.mouth);
      joined.add(plan);
      grew = true;
    }
  }

  const lotIdAt = (x: number, z: number) => byCell.get(key(Math.floor(x), Math.floor(z)))!.id;
  const lot: ParkingLot = { cells: [...cells].map(cell => byCell.get(cell)!), bays: [], aisles: [], lanes: [], borders: [], entrances: [] };
  plans.forEach((plan, i) => {
    const { rect } = plan;
    // A wide road that only meets the lot at a corner still takes that corner for its sidewalk.
    const corners: Box[] = [];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      if (!isPaved(roadAt(sx < 0 ? rect.x - 1 : rect.x + rect.w, sz < 0 ? rect.z - 1 : rect.z + rect.d)?.type)) continue;
      const x = sx < 0 ? rect.x : rect.x + rect.w - SIDEWALK, z = sz < 0 ? rect.z : rect.z + rect.d - SIDEWALK;
      corners.push({ x0: x, z0: z, x1: x + SIDEWALK, z1: z + SIDEWALK });
    }
    lot.bays.push(...fillBays(plan, lotIdAt, corners));
    lot.aisles.push(...plan.aisles);
    lot.lanes.push(...plan.lanes);
    // Lanes cut the planted strips they cross.
    for (const border of plan.borders) lot.borders.push(...cutBorder(border, plan.lanes, plan.alongX));
    for (const mouth of entrances[i]) lot.entrances.push(entranceAt(rect, mouth, lotIdAt));
  });
  return lot;
}

function cutBorder(border: Box, lanes: readonly Box[], alongX: boolean): Box[] {
  const [lo, hi] = alongX ? ['x0', 'x1'] as const : ['z0', 'z1'] as const;
  let parts = [border];
  for (const lane of lanes) {
    parts = parts.flatMap(part => overlaps(part, lane)
      ? [{ ...part, [hi]: Math.min(part[hi], lane[lo] - 0.02) }, { ...part, [lo]: Math.max(part[lo], lane[hi] + 0.02) }].filter(p => p[hi] - p[lo] > 0.05)
      : [part]);
  }
  return parts;
}

/** An entrance as a driveway, so streets cut their kerb for it and keep their furniture clear of it. */
function entranceAt(rect: Rect, mouth: Mouth, lotIdAt: (x: number, z: number) => string): DepotDriveway {
  const [x, z] = mouthPoint(rect, mouth), [dx, dz] = SIDES[mouth.side];
  const side = (mouth.side + 2) & 3, apronDepth = SIDEWALK + EDGE;
  const inside = (depth: number) => [x - dx * depth, z - dz * depth] as const;
  const [portalX, portalZ] = inside(apronDepth), [bayX, bayZ] = inside(apronDepth + AISLE);
  return {
    buildingId: lotIdAt(x - dx * 0.01, z - dz * 0.01), type: BuildingType.PARKING, facing: sideToFacing(side), side,
    mouthX: x, mouthZ: z, portalX, portalZ, bayX, bayZ, apronDepth, bayDepth: apronDepth + AISLE,
    roadX: Math.floor(x + dx * 0.5), roadZ: Math.floor(z + dz * 0.5), hasRoad: true,
  };
}

/** Curb cuts of every open lot in town. */
export function parkingEntrances(buildings: readonly PlacedBuilding[], roads: RoadMap): DepotDriveway[] {
  if (hasParkingStructure()) return [];
  return layoutParkingLots(buildings, roads).flatMap(lot => lot.entrances);
}

const LINE = 0.009;
const PAINT_Y = 0.034;

/** Paints a lot's bays, entrance marks and planted strips on asphalt that is already laid. */
export function paintParkingLot(mesh: MeshBuilder, lot: Pick<ParkingLot, 'bays' | 'borders' | 'entrances'>, style: CityStyle, lift = 0): void {
  const paintY = PAINT_Y + lift;
  for (const b of lot.borders) {
    mesh.rect(b.x0, b.z0, b.x1, b.z1, paintY, style.kerb);
    if (b.x1 - b.x0 > 0.06 && b.z1 - b.z0 > 0.06) mesh.rect(b.x0 + 0.02, b.z0 + 0.02, b.x1 - 0.02, b.z1 - 0.02, paintY + 0.003, style.lawn);
  }
  const drawn = new Set<string>();
  const line = (x0: number, z0: number, x1: number, z1: number) => {
    // Bays share their lines with the bays beside and behind them.
    const id = [x0, z0, x1, z1].map(v => v.toFixed(3)).join();
    if (drawn.has(id)) return;
    drawn.add(id);
    mesh.rect(x0 - LINE, z0 - LINE, x1 + LINE, z1 + LINE, paintY, style.paint);
  };
  for (const { x0, z0, x1, z1, out: [ox, oz] } of lot.bays) {
    if (oz) {
      line(x0, z0, x0, z1);
      line(x1, z0, x1, z1);
      line(x0, oz > 0 ? z0 : z1, x1, oz > 0 ? z0 : z1);
    } else {
      line(x0, z0, x1, z0);
      line(x0, z1, x1, z1);
      line(ox > 0 ? x0 : x1, z0, ox > 0 ? x0 : x1, z1);
    }
  }
  for (const { portalX: x, portalZ: z, side } of lot.entrances) {
    // In on the right, out on the left behind a stop line.
    const [dx, dz] = SIDES[side], [rx, rz] = [-dz, dx];
    const point = (along: number, across: number) => [x + dx * along + rx * across, z + dz * along + rz * across] as const;
    const mark = (a0: number, c0: number, a1: number, c1: number) => mesh.polygon([point(a0, c0), point(a1, c0), point(a1, c1), point(a0, c1)], paintY, style.paint);
    mark(0.01, -0.23, 0.045, -0.02);
    mark(0.01, 0.11, 0.1, 0.13);
    mesh.polygon([point(0.1, 0.08), point(0.1, 0.16), point(0.17, 0.12)], paintY, style.paint);
  }
}
