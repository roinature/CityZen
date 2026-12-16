import { operatingCity } from './construction.js';
import { findUnconnectedRoadCells, roadCellKey } from './unconnectedRoads.js';
import { BuildingType, isRoadDrivable, isRoundabout, type PlacedBuilding } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import { getUpgradeOutputMultiplier, getUpgradeQualityMultiplier } from '../constants/upgrades.js';
import { RESIDENTS_PER_BUS } from '../constants/capacity.js';
import { MONEY_ESTIMATES, VEHICLE_COST, perTick } from '../constants/money.js';
import { getEffectiveSize } from './placement.js';

/**
 * Bus lines: a route that leaves a Bus Depot, calls at stops on the road in
 * order, and ends at a depot: the same one (a loop) or another.
 *
 * What a running line does for citizens:
 *  - Homes within walking distance of its stops get Love/Belonging, like a
 *    neighbourhood service with a radius. More buses carry more people.
 *  - Those homes send fewer cars onto the roads (getTransitCoverageShare).
 *
 * A depot with no running line only gives a small citywide base.
 */

export interface BusLine {
  id: string;
  name: string;
  /** One of BUS_LINE_COLORS. */
  color: string;
  startDepotId: string;
  /** Equal to startDepotId for a loop. */
  endDepotId: string;
  /** Road cells, in the order the buses call at them. */
  stops: Position[];
  /** Buses running the line. */
  buses: number;
}

/** A line as the player sends it: without an id when it is new. */
export type BusLineDraft = Omit<BusLine, 'id'> & { id?: string };

export const BUS_LINE_COLORS = ['#e53935', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#fdd835', '#6d4c41'] as const;

export const BUS_LINE_LIMITS = {
  maxLines: 12,
  minStops: 2,
  maxStops: 16,
  minBuses: 1,
  maxBuses: 6,
  maxNameLength: 24,
} as const;

/** One-off cost of each new stop on a line. */
export const BUS_STOP_COST = MONEY_ESTIMATES.busStopBuild.value;
/** Upkeep per tick of each bus on a line. */
export const BUS_UPKEEP_PER_BUS = VEHICLE_COST.bus;
/** Upkeep per tick of each stop. */
export const BUS_STOP_UPKEEP = perTick(MONEY_ESTIMATES.busStop.value);
/** How far (tiles) people walk to a stop. */
export const BUS_STOP_WALK_RADIUS = 6;
/** Residents a single bus serves, before depot upgrades. */
export const BUS_RIDERS_PER_BUS = RESIDENTS_PER_BUS;
/** Love/Belonging quality of a running line, before depot upgrades. */
export const BUS_LINE_QUALITY = 10;
/** Share of a depot's own citywide capacity it keeps when no line runs from it. */
export const BUS_DEPOT_STANDALONE_SHARE = 0.25;
/** Share of car trips from homes near a stop that switch to the bus. */
export const BUS_TRAFFIC_REDUCTION = 0.4;

export interface BusLineRoute {
  ok: boolean;
  /** Road cells the buses drive, depot to depot, when ok. */
  path: Position[];
  /**
   * Where the buses pull up for each stop, in order, when ok: the road cell
   * (the stop's, or the other carriageway of an avenue) and the heading they
   * arrive on (0 east, 1 south, 2 west, 3 north). They stop at the kerb on
   * their right, side (heading + 1) % 4.
   */
  calls?: Array<Position & { heading: number }>;
  /** Why the line does not run, when not ok. */
  error?: string;
}

export interface BusStopProvider {
  lineId: string;
  center: { x: number; z: number };
  radius: number;
  capacity: number;
  value: number;
}

export interface BusNetworkReport {
  routes: Map<string, BusLineRoute>;
  /** One per stop of each running line. */
  providers: BusStopProvider[];
  /** Depots that have at least one running line starting or ending at them. */
  servedDepots: Set<string>;
}

const SIDES: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const key = (x: number, z: number) => x * 4096 + z;

interface RoadIndex {
  size: number;
  typeAt(x: number, z: number): BuildingType | null;
  roadAt(x: number, z: number): PlacedBuilding | null;
  byId: Map<string, PlacedBuilding>;
}

function indexRoads(state: CityState): RoadIndex {
  state = operatingCity(state);
  const byId = new Map(state.buildings.map(b => [b.id, b] as const));
  const size = state.grid.length;
  const roadAt = (x: number, z: number) => {
    if (x < 0 || z < 0 || x >= size || z >= size) return null;
    const id = state.grid[x]?.[z]?.buildingId;
    const b = id ? byId.get(id) : undefined;
    return b && isRoadDrivable(b.type) ? b : null;
  };
  return { size, byId, roadAt, typeAt: (x, z) => roadAt(x, z)?.type ?? null };
}

// ── Wide roads ──────────────────────────────────────────────
// Avenues are two cells across, one carriageway each, driven on the right.
// These rules follow the traffic's (RoadNetwork.rowAllows, aligned and the
// crossing rule in computeLinks), so a drawn route is the one buses drive.

interface WideCell { road: PlacedBuilding; axisX: boolean; row: number; width: number }

function wideCell(roads: RoadIndex, x: number, z: number): WideCell | null {
  const road = roads.roadAt(x, z);
  if (!road || isRoundabout(road.type)) return null;
  const { w, d } = getEffectiveSize(road.type, road.orientation);
  if (w <= 1 && d <= 1) return null;
  const axisX = (road.orientation ?? 'EW') === 'EW';
  return { road, axisX, width: axisX ? d : w, row: axisX ? z - road.position.z : x - road.position.x };
}

const isXAxis = (d: number) => d % 2 === 0;

/** Whether a carriageway row carries traffic on heading d (always true across the road). */
function rowAllows(cell: WideCell | null, d: number): boolean {
  if (!cell || isXAxis(d) !== cell.axisX) return true;
  const right = (d + 1) & 3;
  const sign = isXAxis(d) ? SIDES[right][1] : SIDES[right][0];
  return (cell.row - (cell.width - 1) / 2) * sign >= 0;
}

function aligned(a: WideCell | null, b: WideCell | null): boolean {
  return !!a && !!b && a.road.type === b.road.type && a.axisX === b.axisX
    && (a.axisX ? a.road.position.z === b.road.position.z : a.road.position.x === b.road.position.x);
}

/** Cells of a wide road slice, and whether traffic may cross it there (where something meets it). */
function crossable(roads: RoadIndex, road: PlacedBuilding, memo: Map<string, boolean>): boolean {
  const known = memo.get(road.id);
  if (known !== undefined) return known;
  const { w, d } = getEffectiveSize(road.type, road.orientation);
  const axisX = (road.orientation ?? 'EW') === 'EW';
  const along = axisX ? [0, 2] : [1, 3];
  let ok = false;
  const endsOpen = new Set<number>(along);
  for (let dx = 0; dx < w && !ok; dx++) {
    for (let dz = 0; dz < d && !ok; dz++) {
      const x = road.position.x + dx, z = road.position.z + dz;
      const here = wideCell(roads, x, z);
      for (let dir = 0; dir < 4; dir++) {
        const nx = x + SIDES[dir][0], nz = z + SIDES[dir][1];
        const other = roads.roadAt(nx, nz);
        if (!other || other.id === road.id) continue;
        if (!along.includes(dir)) ok = true;
        else {
          endsOpen.delete(dir);
          if (!aligned(here, wideCell(roads, nx, nz))) ok = true;
        }
      }
    }
  }
  if (endsOpen.size) ok = true;
  memo.set(road.id, ok);
  return ok;
}

/** Whether traffic may drive from (x, z) one cell on in direction d, as RoadNetwork.canMove allows. */
function canMove(roads: RoadIndex, x: number, z: number, d: number, memo: Map<string, boolean>): boolean {
  const nx = x + SIDES[d][0], nz = z + SIDES[d][1];
  const a = roads.roadAt(x, z), b = roads.roadAt(nx, nz);
  if (!a || !b) return false;
  const wa = wideCell(roads, x, z), wb = wideCell(roads, nx, nz);
  if (a.id === b.id) {
    if (wa && isXAxis(d) === wa.axisX) return rowAllows(wa, d) && rowAllows(wb, d);
    // Across the road, between its carriageways.
    if (wa) return crossable(roads, a, memo);
    return true;
  }
  if (aligned(wa, wb) && isXAxis(d) === wa!.axisX) return rowAllows(wa, d) && rowAllows(wb, d);
  return true;
}

/** The cells a bus may call at for a stop: on an avenue, either carriageway at that point. */
function stopCells(roads: RoadIndex, stop: Position): Position[] {
  const cell = wideCell(roads, stop.x, stop.z);
  if (!cell) return [stop];
  const { w, d } = getEffectiveSize(cell.road.type, cell.road.orientation);
  const out: Position[] = [];
  for (let dx = 0; dx < w; dx++) {
    for (let dz = 0; dz < d; dz++) {
      const p = { x: cell.road.position.x + dx, z: cell.road.position.z + dz };
      // Same point along the road, any row across it.
      if (cell.axisX ? p.x === stop.x : p.z === stop.z) out.push(p);
    }
  }
  return out;
}

/** Whether a bus may stop on a road of this type: not on highways, roundabouts or level crossings. */
export function canHaveBusStop(type: BuildingType | null | undefined): boolean {
  return !!type
    && isRoadDrivable(type)
    && !isRoundabout(type)
    && type !== BuildingType.ROAD_HIGHWAY
    && type !== BuildingType.RAIL_CROSSING;
}

/** Road cells right beside a building, where its vehicles pull out. */
export function getBuildingRoadAccess(state: CityState, building: PlacedBuilding, roads = indexRoads(state)): Position[] {
  const { w, d } = getEffectiveSize(building.type, building.orientation);
  const { x: bx, z: bz } = building.position;
  const out: Position[] = [];
  const visit = (x: number, z: number) => { if (roads.typeAt(x, z)) out.push({ x, z }); };
  for (let dx = 0; dx < w; dx++) { visit(bx + dx, bz - 1); visit(bx + dx, bz + d); }
  for (let dz = 0; dz < d; dz++) { visit(bx - 1, bz + dz); visit(bx + w, bz + dz); }
  return out;
}

/** Extra cost of turning at a junction, so that among equal drives the straighter one wins. */
const TURN_COST = 0.35;
/** Turning round, allowed only where a road ends or on a roundabout. */
const TURNAROUND_COST = 1.5;

/** Where a leg may begin: road cells, each with the headings it may leave in (any, when omitted). */
interface LegStart { x: number; z: number; heading?: number }

interface Leg { cells: Position[]; cost: number; heading: number }

/**
 * Cheapest drive from `from` to a cell `to` accepts, the way the traffic
 * drives: a vehicle keeps its heading and only turns round where the road
 * ends or on a roundabout. `arrive`, when set, is the heading it must arrive in.
 */
function drive(
  roads: RoadIndex, from: readonly LegStart[], to: (x: number, z: number) => boolean, arrive?: number,
  /** Whether a start that already satisfies `to` counts as arrived (otherwise the vehicle must move). */
  arrivedAtStart = false,
): Leg | null {
  const size = roads.size;
  const n = size * size * 4;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap: number[] = [];
  const costOf = (state: number) => dist[state];
  const push = (state: number) => {
    heap.push(state);
    for (let i = heap.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (costOf(heap[parent]) <= costOf(heap[i])) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && costOf(heap[l]) < costOf(heap[m])) m = l;
        if (r < heap.length && costOf(heap[r]) < costOf(heap[m])) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const stateOf = (x: number, z: number, h: number) => (x * size + z) * 4 + h;

  // A start without a heading may set off any way (a bus pulling out of its depot).
  const free = new Set<number>();
  for (const p of from) {
    for (let h = 0; h < 4; h++) {
      if (p.heading !== undefined && h !== p.heading) continue;
      const st = stateOf(p.x, p.z, h);
      if (dist[st] === 0) continue;
      dist[st] = 0;
      if (p.heading === undefined) free.add(st);
      push(st);
    }
  }

  let found = -1;
  const seen = new Uint8Array(n);
  const memo = new Map<string, boolean>();
  while (heap.length) {
    const st = pop();
    if (seen[st]) continue;
    seen[st] = 1;
    const cell = st >> 2, h = st & 3;
    const x = Math.floor(cell / size), z = cell % size;
    if ((dist[st] > 0 || arrivedAtStart) && to(x, z) && (arrive === undefined || h === arrive)) { found = st; break; }
    const type = roads.typeAt(x, z)!;
    const legal = [0, 1, 2, 3].filter(d => canMove(roads, x, z, d, memo));
    // Turning round only where there is no other way on (a dead end), or on a roundabout.
    const canTurnRound = isRoundabout(type) || legal.every(d => d === (h + 2) % 4);
    for (const d of legal) {
      const [dx, dz] = SIDES[d];
      const nx = x + dx, nz = z + dz;
      const reverse = d === (h + 2) % 4;
      if (reverse && !canTurnRound && !free.has(st)) continue;
      const step = 1 + (free.has(st) ? 0 : reverse ? TURNAROUND_COST : d !== h ? TURN_COST : 0);
      const next = stateOf(nx, nz, d);
      if (dist[st] + step < dist[next]) {
        dist[next] = dist[st] + step;
        prev[next] = st;
        push(next);
      }
    }
  }
  if (found < 0) return null;
  const cells: Position[] = [];
  for (let st = found; st >= 0; st = prev[st]) {
    const cell = st >> 2;
    const last = cells[cells.length - 1];
    const p = { x: Math.floor(cell / size), z: cell % size };
    if (!last || last.x !== p.x || last.z !== p.z) cells.push(p);
  }
  return { cells: cells.reverse(), cost: dist[found], heading: found & 3 };
}

/** Drives a leg, arriving in whichever heading makes it and the next leg (toward `then`) cheapest. */
function driveLeg(
  roads: RoadIndex,
  from: readonly LegStart[],
  to: (x: number, z: number) => boolean,
  then: ((x: number, z: number) => boolean) | null,
): Leg | null {
  if (!then) return drive(roads, from, to);
  let best: Leg | null = null;
  let bestCost = Infinity;
  for (let h = 0; h < 4; h++) {
    const leg = drive(roads, from, to, h);
    if (!leg) continue;
    const end = leg.cells[leg.cells.length - 1];
    const onward = drive(roads, [{ ...end, heading: h }], then, undefined, true);
    const cost = leg.cost + (onward?.cost ?? 1e6);
    if (cost < bestCost) { bestCost = cost; best = leg; }
  }
  return best;
}

/** Routes, kept per road layout: the simulation asks for them every tick. */
const routeCache = new WeakMap<readonly PlacedBuilding[], { length: number; routes: Map<string, BusLineRoute> }>();

const lineKey = (line: Pick<BusLine, 'startDepotId' | 'endDepotId' | 'stops'>) =>
  `${line.startDepotId}>${line.stops.map(s => `${s.x},${s.z}`).join(';')}>${line.endDepotId}`;

/**
 * Plans the drive of a line: depot, each stop in turn, end depot. It follows
 * the traffic's rules, so the line drawn on the map is the one the buses drive.
 */
export function routeBusLine(state: CityState, line: Pick<BusLine, 'startDepotId' | 'endDepotId' | 'stops'>, roads?: RoadIndex): BusLineRoute {
  state = operatingCity(state);
  let cached = routeCache.get(state.buildings);
  if (!cached || cached.length !== state.buildings.length) {
    cached = { length: state.buildings.length, routes: new Map() };
    routeCache.set(state.buildings, cached);
  }
  const k = lineKey(line);
  const hit = cached.routes.get(k);
  if (hit) return hit;
  const route = planRoute(state, line, roads ?? indexRoads(state));
  cached.routes.set(k, route);
  return route;
}

function planRoute(state: CityState, line: Pick<BusLine, 'startDepotId' | 'endDepotId' | 'stops'>, roads: RoadIndex): BusLineRoute {
  const start = roads.byId.get(line.startDepotId);
  const end = roads.byId.get(line.endDepotId);
  if (start?.type !== BuildingType.TRANS_BUS_DEPOT) return { ok: false, path: [], error: 'Its starting depot is gone' };
  if (end?.type !== BuildingType.TRANS_BUS_DEPOT) return { ok: false, path: [], error: 'Its final depot is gone' };
  const startRoads = getBuildingRoadAccess(state, start, roads);
  if (!startRoads.length) return { ok: false, path: [], error: 'The starting depot has no road beside it' };
  // Every later leg stays on the network it sets off from.
  const unconnected = findUnconnectedRoadCells([...roads.byId.values()], roads.size);
  const startAccess = startRoads.filter(p => !unconnected.has(roadCellKey(p.x, p.z, roads.size)));
  if (!startAccess.length) return { ok: false, path: [], error: 'The starting depot is on an unconnected road' };
  const endAccess = getBuildingRoadAccess(state, end, roads);
  if (!endAccess.length) return { ok: false, path: [], error: 'The final depot has no road beside it' };
  for (let i = 0; i < line.stops.length; i++) {
    const stop = line.stops[i];
    if (!canHaveBusStop(roads.typeAt(stop.x, stop.z))) return { ok: false, path: [], error: `Stop ${i + 1} is no longer on a street` };
  }

  const endKeys = new Set(endAccess.map(p => key(p.x, p.z)));
  const atEnd = (x: number, z: number) => endKeys.has(key(x, z));
  const at = (p: Position) => {
    const keys = new Set(stopCells(roads, p).map(c => key(c.x, c.z)));
    return (x: number, z: number) => keys.has(key(x, z));
  };

  const path: Position[] = [];
  const calls: Array<Position & { heading: number }> = [];
  let from: LegStart[] = startAccess;
  for (let i = 0; i < line.stops.length; i++) {
    const next = i + 1 < line.stops.length ? at(line.stops[i + 1]) : atEnd;
    const leg = driveLeg(roads, from, at(line.stops[i]), next);
    if (!leg) return { ok: false, path: [], error: i === 0 ? 'No road from the depot to stop 1' : `No road from stop ${i} to stop ${i + 1}` };
    path.push(...(path.length ? leg.cells.slice(1) : leg.cells));
    from = [{ ...leg.cells[leg.cells.length - 1], heading: leg.heading }];
    calls.push({ ...leg.cells[leg.cells.length - 1], heading: leg.heading });
  }
  // Already outside the final depot: the bus just pulls in.
  const home = drive(roads, from, atEnd, undefined, true);
  if (!home) return { ok: false, path: [], error: 'No road from the last stop to the final depot' };
  path.push(...home.cells.slice(1));
  return { ok: true, path, calls };
}

/**
 * The stops in the order that makes the line's drive shortest, keeping its
 * depots. Nearest stop first, then improved by reversing stretches (2-opt).
 */
export function shortestStopOrder(state: CityState, line: Pick<BusLine, 'startDepotId' | 'endDepotId' | 'stops'>): Position[] {
  state = operatingCity(state);
  const stops = line.stops;
  if (stops.length < 3) return stops.map(s => ({ ...s }));
  const roads = indexRoads(state);
  const start = roads.byId.get(line.startDepotId);
  const end = roads.byId.get(line.endDepotId);
  if (!start || !end) return stops.map(s => ({ ...s }));
  // Drive distances between every pair (heading aside): index n is the start depot, n + 1 the end depot.
  const n = stops.length;
  const points: LegStart[][] = [...stops.map(s => stopCells(roads, s)), getBuildingRoadAccess(state, start, roads), getBuildingRoadAccess(state, end, roads)];
  const far = 1e6;
  const dist = points.map(from => points.map(to => {
    if (from === to) return 0;
    const keys = new Set(to.map(p => key(p.x, p.z)));
    return drive(roads, from.map(p => ({ x: p.x, z: p.z })), (x, z) => keys.has(key(x, z)))?.cost ?? far;
  }));
  const length = (order: number[]) => {
    let total = dist[n][order[0]] + dist[order[order.length - 1]][n + 1];
    for (let i = 1; i < order.length; i++) total += dist[order[i - 1]][order[i]];
    return total;
  };
  // Nearest neighbour from the depot.
  const left = new Set(stops.map((_, i) => i));
  const order: number[] = [];
  let at = n;
  while (left.size) {
    let best = -1;
    for (const i of left) if (best < 0 || dist[at][i] < dist[at][best]) best = i;
    order.push(best);
    left.delete(best);
    at = best;
  }
  // 2-opt: reverse any stretch that shortens the drive, until none does.
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (length(candidate) < length(order) - 1e-9) { order.splice(0, n, ...candidate); improved = true; }
      }
    }
  }
  // Keep the player's order when it is already as good (the heading-aware route decides ties).
  const chosen = order.map(i => ({ ...stops[i] }));
  const before = routeBusLine(state, line);
  const after = routeBusLine(state, { ...line, stops: chosen });
  return after.ok && (!before.ok || after.path.length < before.path.length) ? chosen : stops.map(s => ({ ...s }));
}

/** Routes every line of the city and the coverage its stops give. */
export function evaluateBusNetwork(state: CityState): BusNetworkReport {
  state = operatingCity(state);
  const routes = new Map<string, BusLineRoute>();
  const providers: BusStopProvider[] = [];
  const servedDepots = new Set<string>();
  const lines = state.busLines ?? [];
  if (!lines.length) return { routes, providers, servedDepots };

  const roads = indexRoads(state);
  for (const line of lines) {
    const route = routeBusLine(state, line, roads);
    routes.set(line.id, route);
    if (!route.ok || !line.stops.length) continue;
    servedDepots.add(line.startDepotId);
    servedDepots.add(line.endDepotId);
    const depot = roads.byId.get(line.startDepotId)!;
    const capacity = line.buses * BUS_RIDERS_PER_BUS * getUpgradeOutputMultiplier(depot);
    const value = BUS_LINE_QUALITY * getUpgradeQualityMultiplier(depot);
    for (const stop of line.stops) {
      providers.push({
        lineId: line.id,
        center: { x: stop.x + 0.5, z: stop.z + 0.5 },
        radius: BUS_STOP_WALK_RADIUS,
        capacity: Math.round(capacity / line.stops.length),
        value,
      });
    }
  }
  return { routes, providers, servedDepots };
}

/** Upkeep per tick of all bus lines: their buses and stops. */
export function getBusLineUpkeep(state: Pick<CityState, 'busLines'>): number {
  let upkeep = 0;
  for (const line of state.busLines ?? []) upkeep += line.buses * BUS_UPKEEP_PER_BUS + line.stops.length * BUS_STOP_UPKEEP;
  return Math.round(upkeep * 100) / 100;
}

/** Whether a cell lies within walking distance of a stop. */
function nearStop(providers: readonly BusStopProvider[], x: number, z: number): boolean {
  for (const p of providers) {
    const dx = x + 0.5 - p.center.x, dz = z + 0.5 - p.center.z;
    if (dx * dx + dz * dz <= p.radius * p.radius) return true;
  }
  return false;
}

/**
 * Share (0-1) of developed homes within walking distance of a stop on a
 * running line. Traffic shrinks by BUS_TRAFFIC_REDUCTION of this.
 */
export function getTransitCoverageShare(state: CityState, report = evaluateBusNetwork(state)): number {
  if (!report.providers.length) return 0;
  let total = 0, covered = 0;
  for (const b of state.buildings) {
    if (b.type !== BuildingType.ZONE_RESIDENTIAL || !b.developmentLevel) continue;
    total += b.developmentLevel;
    if (nearStop(report.providers, b.position.x, b.position.z)) covered += b.developmentLevel;
  }
  return total > 0 ? covered / total : 0;
}

/** How much traffic is left once riders take the bus (1 = no change). */
export function getTransitTrafficFactor(state: CityState, report?: BusNetworkReport): number {
  return 1 - BUS_TRAFFIC_REDUCTION * getTransitCoverageShare(state, report);
}

/** One-off cost of saving `next` over `previous`: each stop not on the line before. */
export function getBusLineCost(next: Pick<BusLine, 'stops'>, previous?: Pick<BusLine, 'stops'>): number {
  const had = new Set((previous?.stops ?? []).map(s => key(s.x, s.z)));
  return next.stops.filter(s => !had.has(key(s.x, s.z))).length * BUS_STOP_COST;
}

/**
 * Checks a line sent by a player and returns it cleaned up, or an error.
 * The id is kept from `existing` when editing, and taken from `newId` otherwise.
 */
export function sanitizeBusLine(
  state: CityState,
  input: unknown,
  newId: string,
): { line?: BusLine; error?: string } {
  const raw = input as Partial<BusLine> | null;
  if (!raw || typeof raw !== 'object') return { error: 'Invalid bus line' };
  const lines = state.busLines ?? [];
  const existing = typeof raw.id === 'string' ? lines.find(l => l.id === raw.id) : undefined;
  if (typeof raw.id === 'string' && raw.id && !existing) return { error: 'That bus line no longer exists' };
  if (!existing && lines.length >= BUS_LINE_LIMITS.maxLines) return { error: `A city can run at most ${BUS_LINE_LIMITS.maxLines} bus lines` };

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > BUS_LINE_LIMITS.maxNameLength || /[\x00-\x1f\x7f]/.test(name)) {
    return { error: `Line names must be 1–${BUS_LINE_LIMITS.maxNameLength} characters` };
  }
  const color = (BUS_LINE_COLORS as readonly string[]).includes(raw.color as string) ? raw.color as string : BUS_LINE_COLORS[0];

  const byId = new Map(state.buildings.map(b => [b.id, b] as const));
  const startDepotId = String(raw.startDepotId ?? '');
  const endDepotId = String(raw.endDepotId ?? '');
  if (byId.get(startDepotId)?.type !== BuildingType.TRANS_BUS_DEPOT) return { error: 'A line must start at a Bus Depot' };
  if (byId.get(endDepotId)?.type !== BuildingType.TRANS_BUS_DEPOT) return { error: 'A line must end at a Bus Depot' };

  if (!Array.isArray(raw.stops)) return { error: 'Invalid stops' };
  if (raw.stops.length < BUS_LINE_LIMITS.minStops || raw.stops.length > BUS_LINE_LIMITS.maxStops) {
    return { error: `A line needs ${BUS_LINE_LIMITS.minStops}–${BUS_LINE_LIMITS.maxStops} stops` };
  }
  const roads = indexRoads(state);
  const seen = new Set<number>();
  const stops: Position[] = [];
  for (const s of raw.stops as unknown[]) {
    const p = s as Position | null;
    if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.z)) return { error: 'Invalid stop' };
    if (!canHaveBusStop(roads.typeAt(p.x, p.z))) return { error: 'Stops go on streets, avenues or dirt roads (not highways, roundabouts or crossings)' };
    const k = key(p.x, p.z);
    if (seen.has(k)) return { error: 'A line calls at each stop once' };
    seen.add(k);
    stops.push({ x: p.x, z: p.z });
  }

  const buses = Math.round(Number(raw.buses));
  if (!Number.isFinite(buses) || buses < BUS_LINE_LIMITS.minBuses || buses > BUS_LINE_LIMITS.maxBuses) {
    return { error: `A line runs ${BUS_LINE_LIMITS.minBuses}–${BUS_LINE_LIMITS.maxBuses} buses` };
  }

  const line: BusLine = { id: existing?.id ?? newId, name, color, startDepotId, endDepotId, stops, buses };
  const route = routeBusLine(state, line, roads);
  if (!route.ok) return { error: route.error };
  return { line };
}
