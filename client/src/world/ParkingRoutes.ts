/** How cars drive inside a parking lot: from an entrance along its lanes and aisles to a bay, and out again. */
import type { DepotDriveway } from './DepotDriveway.js';
import type { Box, DriveStrip, ParkingBay, ParkingLot } from './ParkingLayout.js';
import { SIDES } from './RoadSurface.js';

type Point = [x: number, z: number];

/** A drive through a lot. Up to `reverse` points from the start are driven backwards. */
export interface LotRoute {
  points: Point[];
  /** Index of the point where the car stops backing out and pulls away; 0 when it leaves forwards. */
  reverse: number;
}

/** Cars keep this far right of the middle of an aisle, so two can pass. */
const KEEP_RIGHT = 0.12;
const TURN_RADIUS = 0.28;
/** How far along the aisle a car backs before it pulls away, and the room its tail needs beyond that. */
const BACK_UP = 0.34;
const TAIL = 0.2;
/** Narrower aisles, of lots one tile deep, have no room to turn in. */
const MIN_AISLE = 0.44;
/** How far inside the lot's edge a route starts or ends. */
export const GATE_DEPTH = 0.14;

const middle = (b: Box): Point => [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
const holds = (b: Box, [x, z]: Point, slack = 0.06) => x > b.x0 - slack && x < b.x1 + slack && z > b.z0 - slack && z < b.z1 + slack;
const meet = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > -0.06 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > -0.06;
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const toward = (a: Point, b: Point): Point => {
  const length = distance(a, b) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

/** Middle line from a bay's aisle to an entrance: the point beside the bay, each turn, and the lot's edge. */
function middleLine(lot: ParkingLot, gate: DepotDriveway, bay: ParkingBay): { aisle: Box; points: Point[] } | null {
  const rowsAlongX = bay.out[1] !== 0;
  const [cx, cz] = middle(bay);
  const reach = (rowsAlongX ? bay.z1 - bay.z0 : bay.x1 - bay.x0) / 2 + 0.08;
  const front: Point = [cx + bay.out[0] * reach, cz + bay.out[1] * reach];
  const aisle = lot.aisles.find(a => holds(a, front, 0));
  if (!aisle || (rowsAlongX ? aisle.z1 - aisle.z0 : aisle.x1 - aisle.x0) < MIN_AISLE) return null;
  const mouth: Point = [gate.mouthX, gate.mouthZ], [dx] = SIDES[gate.side];
  const strips = [...lot.aisles, ...lot.lanes];
  const goal = lot.lanes.find(s => s.alongX === (dx !== 0) && holds(s, mouth, 0.02)
    && Math.abs(dx ? middle(s)[1] - mouth[1] : middle(s)[0] - mouth[0]) < 0.02);
  if (!goal) return null;
  const from = new Map<DriveStrip, DriveStrip | null>([[aisle, null]]);
  for (const strip of from.keys()) {
    if (strip === goal) break;
    for (const next of strips) if (!from.has(next) && meet(strip, next)) from.set(next, strip);
  }
  if (!from.has(goal)) return null;
  const route: DriveStrip[] = [];
  for (let strip: DriveStrip | null = goal; strip; strip = from.get(strip) ?? null) route.unshift(strip);

  const [ax, az] = middle(aisle);
  const points: Point[] = [rowsAlongX ? [cx, az] : [ax, cz]];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], ca = middle(a), cb = middle(b);
    if (a.alongX !== b.alongX) points.push(a.alongX ? [cb[0], ca[1]] : [ca[0], cb[1]]);
    else if (Math.abs(a.alongX ? ca[1] - cb[1] : ca[0] - cb[0]) > 0.02) {
      // One strip carries on as the next, a little to the side.
      const [lo, hi] = a.alongX ? [Math.max(a.x0, b.x0), Math.min(a.x1, b.x1)] : [Math.max(a.z0, b.z0), Math.min(a.z1, b.z1)];
      const at = (lo + hi) / 2, sign = Math.sign((a.alongX ? cb[0] - ca[0] : cb[1] - ca[1])) || 1;
      points.push(a.alongX ? [at - sign * 0.15, ca[1]] : [ca[0], at - sign * 0.15], a.alongX ? [at + sign * 0.15, cb[1]] : [cb[0], at + sign * 0.15]);
    }
  }
  points.push(mouth);
  return { aisle, points };
}

/** Drops points that repeat or lie on the straight between their neighbours. */
function tidy(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    if (out.length && distance(out[out.length - 1], p) < 0.02) continue;
    while (out.length > 1) {
      const [a, b] = [toward(out[out.length - 2], out[out.length - 1]), toward(out[out.length - 1], p)];
      if (a[0] * b[0] + a[1] * b[1] < 0.9999) break;
      out.pop();
    }
    out.push(p);
  }
  return out;
}

/** The same line, driven on the right. */
function keepRight(points: readonly Point[]): Point[] {
  return points.map((p, i) => {
    const before = i > 0 ? toward(points[i - 1], p) : toward(p, points[i + 1]);
    const after = i < points.length - 1 ? toward(p, points[i + 1]) : before;
    const nx = -before[1] - after[1], nz = before[0] + after[0], scale = 1 + before[0] * after[0] + before[1] * after[1];
    if (scale < 0.1) return p;
    return [p[0] + nx / scale * KEEP_RIGHT, p[1] + nz / scale * KEEP_RIGHT];
  });
}

/** Rounds every corner as tightly as a car turns, or as much as there is room for. */
export function roundCorners(points: readonly Point[], radius = TURN_RADIUS): Point[] {
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], a = points[i - 1], b = points[i + 1];
    const r = Math.min(radius, distance(a, p) * (i === 1 ? 0.95 : 0.5), distance(p, b) * (i === points.length - 2 ? 0.95 : 0.5));
    const [ix, iz] = toward(p, a), [ox, oz] = toward(p, b);
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, u = (1 - t) ** 2 * r, v = t * t * r;
      out.push([p[0] + ix * u + ox * v, p[1] + iz * u + oz * v]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Where the lot's edge is crossed at an entrance, on the right-hand side for the way a car is heading. */
export function gatePoint(gate: DepotDriveway, inbound: boolean, depth: number): Point {
  const [dx, dz] = SIDES[gate.side], side = inbound ? KEEP_RIGHT : -KEEP_RIGHT;
  return [gate.mouthX + dx * depth - dz * side, gate.mouthZ + dz * depth + dx * side];
}

/** From just inside an entrance into a bay, nose first; null when the bay cannot be driven to. */
export function routeIn(lot: ParkingLot, gate: DepotDriveway, bay: ParkingBay): LotRoute | null {
  const line = middleLine(lot, gate, bay);
  if (!line) return null;
  const centre = middle(bay), start = gatePoint(gate, true, GATE_DEPTH);
  const raw = [...line.points].reverse(), last = raw[raw.length - 1], turn = raw[raw.length - 2];
  if (raw.length > 2 && distance(last, turn) < 0.35) {
    // The bay faces the lane: straight across the aisle.
    const leg = toward(raw[raw.length - 3], turn);
    if (leg[0] * bay.out[0] + leg[1] * bay.out[1] > -0.9) return null;
    const lane = keepRight(tidy(raw.slice(0, -1)));
    lane[0] = start;
    const end = lane[lane.length - 1], room = Math.min(0.3, distance(lane[lane.length - 2], end) * 0.8);
    lane[lane.length - 1] = [end[0] - leg[0] * room, end[1] - leg[1] * room];
    return { points: roundCorners([...lane, [centre[0] + bay.out[0] * 0.3, centre[1] + bay.out[1] * 0.3], centre]), reverse: 0 };
  }
  const lane = keepRight(tidy(raw));
  lane[0] = start;
  return { points: roundCorners([...lane, centre]), reverse: 0 };
}

/** From a bay to an entrance's edge; `noseOut` cars pull straight out, others back into the aisle first. */
export function routeOut(lot: ParkingLot, gate: DepotDriveway, bay: ParkingBay, noseOut: boolean): LotRoute | null {
  const line = middleLine(lot, gate, bay);
  if (!line) return null;
  const centre = middle(bay), end = gatePoint(gate, false, 0);
  const { points: raw, aisle } = line;
  const near = raw.length > 2 && distance(raw[0], raw[1]) < 0.35;
  if (noseOut) {
    if (near) {
      const leg = toward(raw[1], raw[2]);
      if (leg[0] * bay.out[0] + leg[1] * bay.out[1] < 0.9) return null;
      const lane = keepRight(tidy(raw.slice(1)));
      const room = Math.min(0.3, distance(lane[0], lane[1]) * 0.8);
      lane[0] = [lane[0][0] + leg[0] * room, lane[0][1] + leg[1] * room];
      lane[lane.length - 1] = end;
      return { points: roundCorners([centre, [centre[0] + bay.out[0] * 0.3, centre[1] + bay.out[1] * 0.3], ...lane]), reverse: 0 };
    }
    const lane = keepRight(tidy(raw));
    lane[lane.length - 1] = end;
    return { points: roundCorners([centre, ...lane]), reverse: 0 };
  }
  // Back away from the way out, so that the nose points to it.
  const rowsAlongX = bay.out[1] !== 0;
  let way: Point = toward(raw[0], raw[1]);
  const cuspAt = (w: Point): Point => [raw[0][0] - w[0] * BACK_UP, raw[0][1] - w[1] * BACK_UP];
  const fits = (w: Point) => {
    const at = rowsAlongX ? raw[0][0] - w[0] * (BACK_UP + TAIL) : raw[0][1] - w[1] * (BACK_UP + TAIL);
    return rowsAlongX ? at > aisle.x0 - 0.04 && at < aisle.x1 + 0.04 : at > aisle.z0 - 0.04 && at < aisle.z1 + 0.04;
  };
  if (distance(raw[0], raw[1]) < 0.02) way = rowsAlongX ? [1, 0] : [0, 1];
  if (!fits(way)) return null;
  const lane = keepRight(tidy([cuspAt(way), ...raw.slice(1)]));
  lane[lane.length - 1] = end;
  const beside: Point = [raw[0][0] - way[1] * KEEP_RIGHT, raw[0][1] + way[0] * KEEP_RIGHT];
  const back = roundCorners([centre, beside, lane[0]]);
  return { points: [...back, ...roundCorners(lane).slice(1)], reverse: back.length - 1 };
}
