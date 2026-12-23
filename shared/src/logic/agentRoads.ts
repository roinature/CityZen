import { BUILDING_DEFS } from '../constants/buildings.js';
import { BuildingType, isRoadDrivable, isZone, upgradesRoad, type PlacedBuilding, type RoadOrientation } from '../types/building.js';
import type { CityState } from '../types/city.js';
import type { Position } from '../types/grid.js';
import { canPlaceBuilding, getPlacementCost } from './placement.js';
import { planZoneStreets } from './zoneStreets.js';

/*
 * Roads for an AI mayor: a road routed from the road network (or a given point) to where it
 * was asked for, and a new block of streets laid out on open land. Both come back as straight
 * runs of road pieces, the way the game's own road tool sends them.
 */

/** One straight run of road pieces, in building order. Without `type`, a street. */
export interface StreetRun {
  type?: RoadKindType;
  orientation: RoadOrientation;
  positions: Position[];
}

/** The roads an AI mayor may lay: a street is one cell wide, an avenue two, a highway three. */
export type RoadKind = 'street' | 'avenue' | 'highway';
export const ROAD_KINDS: readonly RoadKind[] = ['street', 'avenue', 'highway'];
type RoadKindType = BuildingType.ROAD_STREET | BuildingType.ROAD_AVENUE | BuildingType.ROAD_HIGHWAY;
export const ROAD_KIND_TYPE: Record<RoadKind, RoadKindType> = {
  street: BuildingType.ROAD_STREET, avenue: BuildingType.ROAD_AVENUE, highway: BuildingType.ROAD_HIGHWAY,
};
/** How many cells across a road is. */
function roadWidth(type: BuildingType): number {
  const { w, d } = BUILDING_DEFS[type].size;
  return Math.max(w, d);
}

/** Most new road pieces one `road` step may lay. */
export const MAX_AGENT_ROAD_CELLS = 80;

export type StreetBlockSize = 'small' | 'medium' | 'large';
export const STREET_BLOCK_SIZES: readonly StreetBlockSize[] = ['small', 'medium', 'large'];
/** Half the side of the square of land a block of streets is laid out on. */
const BLOCK_RADIUS: Record<StreetBlockSize, number> = { small: 4, medium: 6, large: 8 };

/** Cost of each turn, in cells: keeps routes straight rather than staircased. */
const TURN_COST = 3;
/** Extra cost of a steep cell, which has to be graded. */
const STEEP_COST = 3;
/** Cost of crossing an empty zoned lot, which the street replaces. */
const LOT_COST = 4;
/** Cost of running along a road that is there already. */
const REUSE_COST = 0.2;
/** How far the target may move to reach land a street can take. */
const TARGET_SLACK = 3;

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Roads that count as the network: drivable and paved. */
export function isPavedRoad(type: BuildingType): boolean {
  return isRoadDrivable(type) && type !== BuildingType.ROAD_DIRT && type !== BuildingType.ROAD_ROUNDABOUT_DIRT;
}

function lookup(city: CityState) {
  const size = city.grid.length;
  const byId = new Map(city.buildings.map(b => [b.id, b]));
  const occupant = (x: number, z: number): PlacedBuilding | undefined => {
    const id = city.grid[x]?.[z]?.buildingId;
    return id ? byId.get(id) : undefined;
  };
  const paved = (x: number, z: number) => {
    const b = occupant(x, z);
    return b !== undefined && isPavedRoad(b.type);
  };
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < size && z < size;
  /** Flat or steep land nothing stands on, away from the map edge (a road there opens a way out of town). */
  const open = (x: number, z: number) => {
    if (x <= 0 || z <= 0 || x >= size - 1 || z >= size - 1) return false;
    const cell = city.grid[x][z];
    return !cell.buildingId && !cell.railId && cell.terrain !== 'water';
  };
  return { size, occupant, paved, inside, open };
}

/** What entering a cell costs a new street: Infinity where it cannot go. */
function stepCost(city: CityState, look: ReturnType<typeof lookup>, x: number, z: number): number {
  if (!look.inside(x, z)) return Infinity;
  if (look.paved(x, z)) return REUSE_COST;
  if (look.open(x, z)) return 1 + (city.grid[x][z].terrain === 'steep' ? STEEP_COST : 0);
  const b = look.occupant(x, z);
  const cell = city.grid[x][z];
  if (b && isZone(b.type) && !b.developmentLevel && !b.farm && !cell.railId && x > 0 && z > 0 && x < look.size - 1 && z < look.size - 1) return LOT_COST;
  return Infinity;
}

/**
 * The cells of a new street from `from` (or the nearest paved road) to `to`: fewest turns and
 * cells, around buildings, water and rail, reusing roads on the way. Null when no way is found.
 * Existing roads on the route are left out of the runs.
 */
export function planRoadRoute(city: CityState, to: Position, from?: Position, kind: RoadKind = 'street'): StreetRun[] | null {
  if (kind !== 'street') return planWideRoute(city, to, from, ROAD_KIND_TYPE[kind]);
  const look = lookup(city);
  const { size } = look;
  const cellCost = (x: number, z: number) => stepCost(city, look, x, z);
  const settle = (p: Position): Position | null => {
    let best: Position | null = null;
    let bestDist = Infinity;
    for (let dx = -TARGET_SLACK; dx <= TARGET_SLACK; dx++) {
      for (let dz = -TARGET_SLACK; dz <= TARGET_SLACK; dz++) {
        const x = p.x + dx, z = p.z + dz;
        if (!Number.isFinite(cellCost(x, z))) continue;
        const dist = Math.hypot(dx, dz);
        if (dist < bestDist) { best = { x, z }; bestDist = dist; }
      }
    }
    return best;
  };
  const goal = settle(to);
  if (!goal) return null;
  const start = from ? settle(from) : null;
  if (from && !start) return null;

  // Dijkstra over (cell, heading), so turns can cost extra.
  const states = size * size * 4;
  const dist = new Float64Array(states).fill(Infinity);
  const prev = new Int32Array(states).fill(-1);
  const heap = new MinHeap();
  const seed = (x: number, z: number) => {
    for (let h = 0; h < 4; h++) {
      const s = (x * size + z) * 4 + h;
      dist[s] = 0;
      heap.push(0, s);
    }
  };
  if (start) seed(start.x, start.z);
  else for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) if (look.paved(x, z)) seed(x, z);
  if (!heap.size) return null;

  const goalCell = goal.x * size + goal.z;
  let reached = -1;
  while (heap.size) {
    const [d, s] = heap.pop();
    if (d > dist[s]) continue;
    const cell = s >> 2, heading = s & 3;
    if (cell === goalCell) { reached = s; break; }
    const x = Math.floor(cell / size), z = cell % size;
    for (let h = 0; h < 4; h++) {
      const [dx, dz] = STEPS[h];
      const nx = x + dx, nz = z + dz;
      const enter = cellCost(nx, nz);
      if (!Number.isFinite(enter)) continue;
      const next = (nx * size + nz) * 4 + h;
      const nd = d + enter + (h === heading ? 0 : TURN_COST);
      if (nd < dist[next]) {
        dist[next] = nd;
        prev[next] = s;
        heap.push(nd, next);
      }
    }
  }
  if (reached < 0) return null;

  const path: Position[] = [];
  for (let s = reached; s >= 0; s = prev[s]) {
    const cell = s >> 2;
    path.push({ x: Math.floor(cell / size), z: cell % size });
  }
  path.reverse();
  return splitRuns(path.filter(({ x, z }) => !look.paved(x, z)));
}

/**
 * A route for a road `width` cells across, as pieces. Searches over each piece's anchor (its
 * north-west cell) with the whole width-by-width square around it clear, so the road fits through
 * turns. It may cross one-cell roads, which the wider road is built over; it never cuts into
 * other wide roads, rail, water or buildings.
 */
function planWideRoute(city: CityState, to: Position, from: Position | undefined, type: RoadKindType): StreetRun[] | null {
  const look = lookup(city);
  const { size } = look;
  const width = roadWidth(type);
  const inland = (x: number, z: number) => x > 0 && z > 0 && x < size - 1 && z < size - 1;
  /** What one cell of the square costs; Infinity where the road cannot go. */
  const cellCost = (x: number, z: number): number => {
    if (!inland(x, z)) return Infinity;
    const cell = city.grid[x][z];
    if (cell.railId || cell.terrain === 'water') return Infinity;
    const b = look.occupant(x, z);
    if (!b) return 1 + (cell.terrain === 'steep' ? STEEP_COST : 0);
    if (isZone(b.type) && !b.developmentLevel && !b.farm) return LOT_COST;
    // A one-cell road under the new one is built over (the game credits what it cost).
    const { w, d } = BUILDING_DEFS[b.type].size;
    if (w === 1 && d === 1 && upgradesRoad(type, b.type)) return REUSE_COST;
    return Infinity;
  };
  const squareCost = new Float64Array(size * size).fill(Infinity);
  for (let x = 0; x + width <= size; x++) {
    for (let z = 0; z + width <= size; z++) {
      let sum = 0;
      for (let dx = 0; dx < width && Number.isFinite(sum); dx++) for (let dz = 0; dz < width; dz++) sum += cellCost(x + dx, z + dz);
      squareCost[x * size + z] = sum / width;
    }
  }
  const fits = (x: number, z: number) => look.inside(x, z) && Number.isFinite(squareCost[x * size + z]);
  /** Whether the square at an anchor is on, or beside, the paved network. */
  const joinsNetwork = (x: number, z: number) => {
    for (let dx = -1; dx <= width; dx++) {
      for (let dz = -1; dz <= width; dz++) {
        const corner = (dx === -1 || dx === width) && (dz === -1 || dz === width);
        if (!corner && look.paved(x + dx, z + dz)) return true;
      }
    }
    return false;
  };
  /** The anchor nearest `p` whose square covers it or comes close. */
  const settle = (p: Position): Position | null => {
    let best: Position | null = null;
    let bestDist = Infinity;
    const reach = TARGET_SLACK + width;
    for (let x = p.x - reach; x <= p.x + reach; x++) {
      for (let z = p.z - reach; z <= p.z + reach; z++) {
        if (!fits(x, z)) continue;
        const dist = Math.hypot(x + (width - 1) / 2 - p.x, z + (width - 1) / 2 - p.z);
        if (dist < bestDist) { best = { x, z }; bestDist = dist; }
      }
    }
    return best;
  };
  const goal = settle(to);
  if (!goal) return null;
  const start = from ? settle(from) : null;
  if (from && !start) return null;

  const dist = new Float64Array(size * size * 4).fill(Infinity);
  const prev = new Int32Array(size * size * 4).fill(-1);
  const heap = new MinHeap();
  const seed = (x: number, z: number) => {
    for (let h = 0; h < 4; h++) {
      const st = (x * size + z) * 4 + h;
      dist[st] = 0;
      heap.push(0, st);
    }
  };
  if (start) seed(start.x, start.z);
  else for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) if (fits(x, z) && joinsNetwork(x, z)) seed(x, z);
  if (!heap.size) return null;

  const goalCell = goal.x * size + goal.z;
  let reached = -1;
  while (heap.size) {
    const [d, st] = heap.pop();
    if (d > dist[st]) continue;
    const cell = st >> 2, heading = st & 3;
    if (cell === goalCell) { reached = st; break; }
    const x = Math.floor(cell / size), z = cell % size;
    for (let h = 0; h < 4; h++) {
      const nx = x + STEPS[h][0], nz = z + STEPS[h][1];
      if (!fits(nx, nz)) continue;
      const next = (nx * size + nz) * 4 + h;
      // Turning a wide road takes room, so turns cost more the wider it is.
      const nd = d + squareCost[nx * size + nz] + (h === heading ? 0 : TURN_COST * width);
      if (nd < dist[next]) {
        dist[next] = nd;
        prev[next] = st;
        heap.push(nd, next);
      }
    }
  }
  if (reached < 0) return null;
  const anchors: Position[] = [];
  for (let st = reached; st >= 0; st = prev[st]) anchors.push({ x: Math.floor((st >> 2) / size), z: (st >> 2) % size });
  anchors.reverse();
  return wideRuns(anchors, width, type, city);
}

/**
 * Pieces for a wide road along a path of anchors. A straight run has one piece per anchor; at a
 * turn the corner square is filled by the new run and the old one stops short of it.
 */
function wideRuns(anchors: readonly Position[], width: number, type: RoadKindType, city: CityState): StreetRun[] {
  const legs = splitRuns(anchors);
  if (legs.length === 1 && legs[0].positions.length === 1) {
    // A single square: lay it along whichever way it joins up, east-west by default.
    const { x, z } = legs[0].positions[0];
    return [{ type, orientation: 'EW', positions: Array.from({ length: width }, (_, i) => ({ x: x + i, z })) }];
  }
  const runs: StreetRun[] = legs.map(l => ({ type, orientation: l.orientation, positions: [...l.positions] }));
  // A leg of one anchor takes the heading of the leg it leads into.
  for (let i = 0; i < runs.length; i++) if (legs[i].positions.length === 1 && runs[i + 1]) runs[i].orientation = runs[i + 1].orientation;
  for (let i = 1; i < runs.length; i++) {
    const before = runs[i - 1], run = runs[i];
    if (before.orientation === run.orientation) continue;
    const corner = before.positions.at(-1)!;
    const inCorner = (p: Position) => p.x >= corner.x && p.x < corner.x + width && p.z >= corner.z && p.z < corner.z + width;
    before.positions = before.positions.filter(p => !inCorner(p));
    const fill = Array.from({ length: width }, (_, k) => run.orientation === 'NS' ? { x: corner.x, z: corner.z + k } : { x: corner.x + k, z: corner.z });
    const has = new Set(run.positions.map(p => `${p.x},${p.z}`));
    run.positions = [...fill.filter(p => !has.has(`${p.x},${p.z}`)), ...run.positions];
  }
  // The first square joins the network on any side: fill it, so the road reaches across.
  const first = runs[0], origin = anchors[0];
  const startFill = Array.from({ length: width }, (_, k) => first.orientation === 'NS' ? { x: origin.x, z: origin.z + k } : { x: origin.x + k, z: origin.z });
  const known = new Set(first.positions.map(p => `${p.x},${p.z}`));
  first.positions = [...startFill.filter(p => !known.has(`${p.x},${p.z}`)), ...first.positions];
  // Drop pieces that would overlap one laid earlier (tight turns), and those already this road.
  const taken = new Set<string>();
  const out: StreetRun[] = [];
  for (const run of runs) {
    const positions = run.positions.filter(p => {
      const cells = pieceCells(p, run.orientation, width);
      if (cells.some(c => taken.has(c))) return false;
      const ids = new Set(cells.map(c => { const [x, z] = c.split(',').map(Number); return city.grid[x]?.[z]?.buildingId; }));
      const same = ids.size === 1 && city.buildings.some(b => ids.has(b.id) && b.type === type && b.orientation === run.orientation);
      for (const c of cells) taken.add(c);
      return !same;
    });
    if (positions.length) out.push({ ...run, positions });
  }
  return out;
}

/** The cells one road piece covers: across its run, from its anchor. */
function pieceCells({ x, z }: Position, orientation: RoadOrientation, width: number): string[] {
  return Array.from({ length: width }, (_, k) => orientation === 'EW' ? `${x},${z + k}` : `${x + k},${z}`);
}

/** Cuts a path into straight runs; a corner goes with the run it ends. */
function splitRuns(cells: readonly Position[]): StreetRun[] {
  const runs: StreetRun[] = [];
  for (const cell of cells) {
    const run = runs.at(-1);
    const last = run?.positions.at(-1);
    const adjacent = last && Math.abs(last.x - cell.x) + Math.abs(last.z - cell.z) === 1;
    const orientation: RoadOrientation | undefined = adjacent ? (last.x !== cell.x ? 'EW' : 'NS') : undefined;
    if (run && adjacent && (run.positions.length === 1 || run.orientation === orientation)) {
      run.orientation = orientation!;
      run.positions.push(cell);
    } else {
      runs.push({ orientation: orientation ?? 'EW', positions: [cell] });
    }
  }
  return runs;
}

/**
 * A block of streets laid out on the open land nearest `near`, by the same planner that streets a
 * painted zone. Null when there is no open land there, or none of it within reach of a paved road.
 */
export function planStreetBlock(city: CityState, near: Position, blockSize: StreetBlockSize = 'medium'): StreetRun[] | null {
  const look = lookup(city);
  const flat = (x: number, z: number) => look.inside(x, z) && look.open(x, z) && city.grid[x][z].terrain !== 'steep';
  let centre: Position | null = null;
  let best = Infinity;
  for (let x = 0; x < look.size; x++) {
    for (let z = 0; z < look.size; z++) {
      if (!flat(x, z)) continue;
      const d = Math.hypot(x - near.x, z - near.z);
      if (d < best) { best = d; centre = { x, z }; }
    }
  }
  if (!centre) return null;
  const r = BLOCK_RADIUS[blockSize];
  const block: Position[] = [];
  for (let x = centre.x - r; x <= centre.x + r; x++) for (let z = centre.z - r; z <= centre.z + r; z++) if (flat(x, z)) block.push({ x, z });
  const streets = planZoneStreets(city.grid, block, city.buildings, isPavedRoad);
  const runs = streets
    .map(s => ({ orientation: s.orientation, positions: s.positions.filter(p => !look.paved(p.x, p.z)) }))
    .filter(s => s.positions.length);
  if (!runs.length) return null;
  // Only if some of it joins the network, or nobody could drive there.
  const joins = runs.some(s => s.positions.some(({ x, z }) => STEPS.some(([dx, dz]) => look.paved(x + dx, z + dz))));
  return joins ? runs : null;
}

/** What laying `runs` would cost, or why one of its cells cannot take a street. */
export function quoteStreetRuns(city: CityState, runs: readonly StreetRun[]): { cost: number; cells: number; problem?: string } {
  const leveled = new Set<string>();
  let cost = 0, cells = 0;
  for (const { type = BuildingType.ROAD_STREET, orientation, positions } of runs) {
    for (const pos of positions) {
      const check = canPlaceBuilding(city.grid, pos, type, city.resources, true, city.buildings, undefined, orientation);
      if (!check.valid) return { cost, cells, problem: `(${pos.x},${pos.z}): ${check.reason ?? 'cannot take a road'}` };
      const quote = getPlacementCost(city.grid, pos, type, undefined, orientation, leveled);
      for (const c of quote.gradedCells) leveled.add(`${c.x},${c.z}`);
      cost += quote.totalCost;
      cells++;
    }
  }
  return { cost, cells };
}

/**
 * Open land at the edge of town in each direction, where a new block of streets would fit, as
 * hints for the model. A spot counts when a paved road is a few cells away.
 */
export function openLandForStreets(city: CityState, middle: Position): Array<{ side: string; at: Position }> {
  const look = lookup(city);
  const { size } = look;
  const reach = new Int16Array(size * size).fill(-1);
  const queue: number[] = [];
  for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) if (look.paved(x, z)) { reach[x * size + z] = 0; queue.push(x * size + z); }
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    if (reach[c] >= 6) continue;
    const x = Math.floor(c / size), z = c % size;
    for (const [dx, dz] of STEPS) {
      const nx = x + dx, nz = z + dz;
      if (!look.inside(nx, nz) || reach[nx * size + nz] >= 0 || !look.open(nx, nz) || city.grid[nx][nz].terrain) continue;
      reach[nx * size + nz] = reach[c] + 1;
      queue.push(nx * size + nz);
    }
  }
  const sides: Array<[string, (dx: number, dz: number) => boolean]> = [
    ['north', (dx, dz) => -dz >= Math.abs(dx)], ['south', (dx, dz) => dz >= Math.abs(dx)],
    ['west', (dx, dz) => -dx > Math.abs(dz)], ['east', (dx, dz) => dx > Math.abs(dz)],
  ];
  const found: Array<{ side: string; at: Position }> = [];
  for (const [side, within] of sides) {
    let best: Position | null = null;
    let bestScore = Infinity;
    for (let c = 0; c < reach.length; c++) {
      if (reach[c] < 4) continue;
      const x = Math.floor(c / size), z = c % size;
      if (!within(x - middle.x, z - middle.z)) continue;
      const score = Math.hypot(x - middle.x, z - middle.z);
      if (score < bestScore) { bestScore = score; best = { x, z }; }
    }
    if (best) found.push({ side, at: best });
  }
  return found;
}

class MinHeap {
  private items: Array<[number, number]> = [];
  get size(): number { return this.items.length; }
  push(d: number, v: number): void {
    const a = this.items;
    a.push([d, v]);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.items;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let n = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c][0] < a[n][0]) n = c;
        if (n === i) break;
        [a[n], a[i]] = [a[i], a[n]];
        i = n;
      }
    }
    return top;
  }
}
