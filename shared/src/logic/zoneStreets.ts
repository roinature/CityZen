import { isRoadDrivable, isZone, type BuildingType, type PlacedBuilding, type RoadOrientation } from '../types/building.js';
import type { Grid, Position } from '../types/grid.js';

/** Lots are served by a street at most this many cells away, so blocks are twice as deep. */
const LOT_REACH = 2;
/** From one parallel street to the next: a block and the street itself. */
const STREET_SPACING = LOT_REACH * 2 + 1;
/** Roughly how often a side street cuts through long blocks. */
const CROSS_SPACING = 12;
const MIN_STREET = 3;
/** How far outside the painted area a street may run to join the road network. */
const CONNECT_REACH = 4;

const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/** One straight run of street cells, in building order. */
export interface ZoneStreet {
  orientation: RoadOrientation;
  positions: Position[];
}

/**
 * Streets that come with a painted zone: parallel streets along its longer side, side streets
 * between them, and a link to a road nearby. Land that existing roads already serve gets none, and
 * neither do strokes too shallow to hold a street. Streets take flat, vacant cells; only the link
 * may also cross zoned lots that nothing has been built on. None reach the map edge, where a road
 * would open a way out of town. `servesZone` selects which existing roads count as
 * frontage and as places for the new streets to connect.
 */
export function planZoneStreets(
  grid: Grid, positions: readonly Position[], buildings: readonly PlacedBuilding[],
  servesZone: (type: BuildingType) => boolean = isRoadDrivable,
): ZoneStreet[] {
  if (positions.length < MIN_STREET * MIN_STREET) return [];
  const size = grid.length;
  const key = (x: number, z: number) => x * size + z;
  const cellOf = (k: number): Position => ({ x: Math.floor(k / size), z: k % size });
  const byId = new Map(buildings.map(b => [b.id, b]));
  const occupant = (x: number, z: number) => {
    const id = grid[x]?.[z]?.buildingId;
    return id ? byId.get(id) : undefined;
  };
  const isFlat = (x: number, z: number) => {
    const cell = grid[x]?.[z];
    return !!cell && !cell.railId && cell.terrain !== 'water' && cell.terrain !== 'steep';
  };
  const isVacant = (x: number, z: number) => isFlat(x, z) && !grid[x][z].buildingId;
  const isInland = (x: number, z: number) => x > 0 && z > 0 && x < size - 1 && z < size - 1;
  const hasRoad = (x: number, z: number) => {
    const b = occupant(x, z);
    return !!b && servesZone(b.type);
  };

  const streets: ZoneStreet[] = [];
  const planned = new Set<number>();
  const isStreet = (x: number, z: number) => hasRoad(x, z) || planned.has(key(x, z));
  const lay = (cells: Position[], orientation: RoadOrientation) => {
    streets.push({ orientation, positions: cells });
    for (const { x, z } of cells) planned.add(key(x, z));
  };
  /** Whether a street here would run side by side with another one. */
  const doublesUp = (x: number, z: number) => [-1, 1].some(dx => [-1, 1].some(dz =>
    isStreet(x + dx, z) && isStreet(x, z + dz) && isStreet(x + dx, z + dz)));
  const isServed = (x: number, z: number) => SIDES.some(([dx, dz]) => {
    for (let i = 1; i <= LOT_REACH; i++) if (hasRoad(x + dx * i, z + dz * i)) return true;
    return false;
  });

  // Each pocket of vacant land between existing roads and buildings is laid out on its own.
  const unvisited = new Set<number>();
  for (const { x, z } of positions) if (isVacant(x, z)) unvisited.add(key(x, z));
  for (const start of unvisited) {
    unvisited.delete(start);
    const pocket = new Set([start]);
    for (const k of pocket) {
      const { x, z } = cellOf(k);
      for (const [dx, dz] of SIDES) {
        if (!grid[x + dx]?.[z + dz]) continue;
        const next = key(x + dx, z + dz);
        if (unvisited.delete(next)) pocket.add(next);
      }
    }
    layOutPocket(pocket);
  }

  function layOutPocket(pocket: ReadonlySet<number>): void {
    const cells = [...pocket].map(cellOf);
    const x0 = Math.min(...cells.map(c => c.x));
    const z0 = Math.min(...cells.map(c => c.z));
    const w = Math.max(...cells.map(c => c.x)) - x0 + 1;
    const d = Math.max(...cells.map(c => c.z)) - z0 + 1;
    const ew = w >= d;
    const [length, depth] = ew ? [w, d] : [d, w];
    if (depth < MIN_STREET) return;
    const [along, across]: [RoadOrientation, RoadOrientation] = ew ? ['EW', 'NS'] : ['NS', 'EW'];
    /** Cell `u` along the streets and `v` across them. */
    const at = (u: number, v: number): Position => (ew ? { x: x0 + u, z: z0 + v } : { x: x0 + v, z: z0 + u });
    const canLay = ({ x, z }: Position) => pocket.has(key(x, z)) && isInland(x, z) && !doublesUp(x, z);

    /** Rows at one side of the pocket that a road running along it already serves. */
    const servedRows = (outside: (distance: number) => number) => {
      for (let distance = 1; distance <= LOT_REACH; distance++) {
        let count = 0;
        for (let u = 0; u < length; u++) {
          const { x, z } = at(u, outside(distance));
          if (hasRoad(x, z)) count++;
        }
        if (count * 2 >= length) return LOT_REACH - distance + 1;
      }
      return 0;
    };
    const near = servedRows(distance => -distance);
    const far = servedRows(distance => depth - 1 + distance);
    const span = depth - near - far;
    if (span < 2) return;

    const rows = Math.ceil(span / STREET_SPACING);
    const laidRows: number[] = [];
    for (let i = 0; i < rows; i++) {
      const v = near + Math.floor((i + 0.5) * span / rows);
      let run: Position[] = [];
      for (let u = 0; u <= length; u++) {
        const cell = at(u, v);
        if (u < length && canLay(cell)) {
          run.push(cell);
          continue;
        }
        const needed = run.some(({ x, z }) => {
          for (let i = -LOT_REACH; i <= LOT_REACH; i++) {
            const [lx, lz] = ew ? [x, z + i] : [x + i, z];
            if (i && pocket.has(key(lx, lz)) && !isServed(lx, lz)) return true;
          }
          return false;
        });
        if (run.length >= MIN_STREET && needed) {
          lay(run, along);
          if (laidRows.at(-1) !== v) laidRows.push(v);
        }
        run = [];
      }
    }
    if (!laidRows.length) return;

    const crossings = Math.max(laidRows.length > 1 ? 1 : 0, Math.floor(length / CROSS_SPACING));
    const from = near === LOT_REACH ? 0 : laidRows[0];
    const to = far === LOT_REACH ? depth - 1 : laidRows.at(-1)!;
    for (let i = 0; i < crossings; i++) {
      const u = Math.floor((i + 0.5) * length / crossings);
      let run: Position[] = [];
      for (let v = from; v <= to + 1; v++) {
        const cell = at(u, v);
        if (v <= to && !isStreet(cell.x, cell.z) && canLay(cell)) {
          run.push(cell);
          continue;
        }
        // Only where it joins a street at both ends.
        const before = at(u, v - run.length - 1);
        if (run.length && isStreet(before.x, before.z) && isStreet(cell.x, cell.z)) lay(run, across);
        run = [];
      }
    }
  }

  if (planned.size) connect();
  return streets;

  /** Joins separate groups of new streets to each other and to the nearest road. */
  function connect(): void {
    const xs = positions.map(p => p.x);
    const zs = positions.map(p => p.z);
    const minX = Math.min(...xs) - CONNECT_REACH, maxX = Math.max(...xs) + CONNECT_REACH;
    const minZ = Math.min(...zs) - CONNECT_REACH, maxZ = Math.max(...zs) + CONNECT_REACH;
    const canCross = (x: number, z: number) => {
      if (x < minX || x > maxX || z < minZ || z > maxZ || !isInland(x, z) || !isFlat(x, z)) return false;
      const b = occupant(x, z);
      return b ? isZone(b.type) && !b.farm && !b.developmentLevel : !grid[x][z].buildingId;
    };

    const finished = new Set<number>();
    for (;;) {
      const start = [...planned].find(k => !finished.has(k));
      if (start === undefined) return;
      const group = new Set([start]);
      for (const k of group) {
        const { x, z } = cellOf(k);
        for (const [dx, dz] of SIDES) if (planned.has(key(x + dx, z + dz))) group.add(key(x + dx, z + dz));
      }
      const link = linkFrom(group);
      if (link.length) layLink(link);
      else for (const k of group) finished.add(k);
    }

    /** Shortest way from a group to a road or another group; empty when joined already or out of reach. */
    function linkFrom(group: ReadonlySet<number>): Position[] {
      const reaches = (k: number) => {
        const { x, z } = cellOf(k);
        return SIDES.some(([dx, dz]) => hasRoad(x + dx, z + dz)
          || (planned.has(key(x + dx, z + dz)) && !group.has(key(x + dx, z + dz))));
      };
      if ([...group].some(reaches)) return [];
      // Equally short links start nearest the middle of the group.
      const cells = [...group].map(cellOf);
      const cx = cells.reduce((sum, c) => sum + c.x, 0) / cells.length;
      const cz = cells.reduce((sum, c) => sum + c.z, 0) / cells.length;
      const queue = cells
        .sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz))
        .map(c => key(c.x, c.z));
      const cameFrom = new Map<number, number | null>(queue.map(k => [k, null]));
      for (const k of queue) {
        if (!group.has(k) && reaches(k)) {
          const path: Position[] = [];
          for (let step = k; !group.has(step); step = cameFrom.get(step)!) path.unshift(cellOf(step));
          return path;
        }
        const { x, z } = cellOf(k);
        for (const [dx, dz] of SIDES) {
          const next = key(x + dx, z + dz);
          if (!canCross(x + dx, z + dz) || cameFrom.has(next)) continue;
          cameFrom.set(next, k);
          queue.push(next);
        }
      }
      return [];
    }
  }

  function layLink(path: Position[]): void {
    const [first] = path;
    let previous = SIDES.map(([dx, dz]) => ({ x: first.x + dx, z: first.z + dz }))
      .find(({ x, z }) => planned.has(key(x, z)))!;
    let run: Position[] = [];
    let orientation: RoadOrientation | undefined;
    for (const cell of path) {
      const heading: RoadOrientation = cell.x === previous.x ? 'NS' : 'EW';
      if (orientation && heading !== orientation) {
        lay(run, orientation);
        run = [];
      }
      orientation = heading;
      run.push(cell);
      previous = cell;
    }
    lay(run, orientation!);
  }
}
