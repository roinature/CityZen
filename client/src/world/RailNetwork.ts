import { FreeformNetwork, freeformTouches, curveHeading, type CurveSlice } from './FreeformNetwork.js';
import { transportTopology, freeformTransportKey, type FreeformSegment } from '@cityzen/shared';
import {
  BuildingType,
  getEffectiveSize,
  getRailStationTrackCells,
  isRailStation,
  isRailTrack,
  isRoad,
  type PlacedBuilding,
  type RoadOrientation,
} from '@cityzen/shared';

/** Cardinal directions: 0=E(+x), 1=S(+z), 2=W(-x), 3=N(-z). */
export const RAIL_DX = [1, 0, -1, 0] as const;
export const RAIL_DZ = [0, 1, 0, -1] as const;

export interface RailTile {
  geometryKey?: string;
  freeformSegments?: FreeformSegment[];
  key: string;
  x: number;
  z: number;
  type: BuildingType;
  buildingId: string;
  isStation: boolean;
  stationAxis?: RoadOrientation;
  isElectrified: boolean;
  isCrossing: boolean;
  /** Bitmask of connected cardinal directions (1 << dir). */
  links: number;
}

export interface RailStop {
  buildingId: string;
  type: BuildingType;
  axis: RoadOrientation;
  /** Center cell of the station's track row (where trains dwell). */
  centerTile: RailTile;
  cells: RailTile[];
}

export interface RailEdgePortal {
  tile: RailTile;
  /** Heading direction when entering the city from off-map. */
  inDir: number;
  /** Heading direction when exiting the city off-map. */
  outDir: number;
}

export interface RailStep {
  curve?: CurveSlice;
  tile: RailTile;
  /** Direction of travel leaving/traversing this tile (0..3). */
  dir: number;
}

/**
 * Every rail tile carries two parallel tracks. Trains keep to the right-hand track for
 * their direction of travel, so opposing trains never share a track.
 */
export const LANE_OFFSET = 0.2;
/** Half the distance between the two rails of one track. */
export const TRACK_GAUGE = 0.075;

export interface RailPath {
  xs: number[];
  zs: number[];
  ss: number[];
  speeds: number[];
  /** Grid key `"x,z"` for each polyline vertex (for crossing & headway checks). */
  cellKeys: string[];
  /** Heading (0..3) the train had when it entered the vertex's tile. */
  entryDirs: number[];
  /** Which track each vertex is on: +1 the right-hand one for the direction of travel, -1 the other. */
  lanes: number[];
  /** Arc length at the centre of each route step's tile, aligned with the steps it was built from. */
  stepS: number[];
  /**
   * For a train that will reverse at the end: where it starts crossing to the opposite
   * track, and from where it is clear of its own track (so the rest must be reserved).
   */
  endCrossoverS: number | null;
  endReserveS: number | null;
  length: number;
  electrifiedShare: number;
}

export interface BuildPathOptions {
  enterFromEdge?: boolean;
  exitToEdge?: boolean;
  /** Start on the opposite track and cross over to the right-hand one (when a train reverses). */
  crossover?: boolean;
  /**
   * Cross to the opposite track before the end, so the train is wholly on it this far
   * (in cells) before the end. A train reversing at a platform then leaves on its own
   * track without cutting across anyone.
   */
  endCrossover?: number;
  /** Top-speed multiplier on straight track. */
  speedMul?: number;
  /** Top-speed multiplier through curves, crossings and crossovers. */
  curveMul?: number;
}

/** Bare polyline points, used to stitch a train's current position onto a new route. */
export interface RailPoints {
  xs: number[];
  zs: number[];
  speeds: number[];
  cellKeys: string[];
  entryDirs: number[];
  lanes: number[];
}

const SPEED_STANDARD = 1.6;
const SPEED_ELECTRIFIED = 2.45;
const SPEED_CURVE = 1.05;
const SPEED_CROSSING = 1.15;

export class RailNetwork {
  readonly size: number;
  readonly tiles = new Map<string, RailTile>();
  readonly stops: RailStop[] = [];
  readonly stopByBuildingId = new Map<string, RailStop>();
  readonly edgePortals: RailEdgePortal[] = [];
  readonly crossings = new Map<string, RailTile>();
  readonly crossingClusters = new Map<string, string[]>();

  private freeform: FreeformNetwork;
  private electricFreeform: FreeformNetwork;
  constructor(buildings: readonly PlacedBuilding[], size: number) {
    this.freeform = new FreeformNetwork(buildings.filter(b => isRailTrack(b.type)));
    this.electricFreeform = new FreeformNetwork(buildings.filter(b => b.type === BuildingType.RAIL_ELECTRIFIED));
    this.size = size;
    const topology=transportTopology(buildings);
    const nativeCrossings=new Set(topology.crossings.filter(c=>c.native).flatMap(c=>c.cells));
    const nativeRoadCells=new Set<string>();
    const roadCells = new Set<string>();
    for (const b of buildings) {
      if (!isRoad(b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          roadCells.add(`${b.position.x + dx},${b.position.z + dz}`);
          if(b.freeformSegments)nativeRoadCells.add(`${b.position.x + dx},${b.position.z + dz}`);
        }
      }
    }

    // 1. Index all rail track tiles & station track rows
    for (const b of buildings) {
      if (isRailTrack(b.type)) {
        const key = `${b.position.x},${b.position.z}`;
        const tile: RailTile = {
          key,
          x: b.position.x,
          z: b.position.z,
          type: b.type,
          geometryKey: freeformTransportKey(b), buildingId: b.id, freeformSegments: b.freeformSegments,
          isStation: false,
          isElectrified: b.type === BuildingType.RAIL_ELECTRIFIED,
          isCrossing: b.type === BuildingType.RAIL_CROSSING || nativeCrossings.has(key) || (!b.freeformSegments && !nativeRoadCells.has(key) && roadCells.has(key)),
          links: 0,
        };
        this.tiles.set(key, tile);
        if (tile.isCrossing) this.crossings.set(key, tile);
      } else if (isRailStation(b.type)) {
        const trackCells = getRailStationTrackCells(b);
        const stationTiles: RailTile[] = [];
        for (const tc of trackCells) {
          const key = `${tc.x},${tc.z}`;
          const tile: RailTile = {
            key,
            x: tc.x,
            z: tc.z,
            type: b.type,
            buildingId: b.id,
            isStation: true,
            stationAxis: tc.axis,
            isElectrified: false,
            isCrossing: false,
            links: 0,
          };
          this.tiles.set(key, tile);
          stationTiles.push(tile);
        }
        if (stationTiles.length > 0) {
          const centerTile = stationTiles[Math.floor(stationTiles.length / 2)];
          const stop: RailStop = {
            buildingId: b.id,
            type: b.type,
            axis: trackCells[0].axis,
            centerTile,
            cells: stationTiles,
          };
          this.stops.push(stop);
          this.stopByBuildingId.set(b.id, stop);
        }
      }
    }

    // A station's platform track is electrified when the line it was built over is.
    for (const stop of this.stops) {
      const [dx, dz] = stop.axis === 'EW' ? [1, 0] : [0, 1];
      const ends = [stop.cells[0], stop.cells[stop.cells.length - 1]];
      const live = ends.some((c, i) => {
        const side = i === 0 ? -1 : 1;
        const n = this.tiles.get(`${c.x + dx * side},${c.z + dz * side}`);
        return Boolean(n && !n.isStation && n.isElectrified);
      });
      if (live) for (const c of stop.cells) c.isElectrified = true;
    }

    // 2. Compute directional connectivity
    for (const tile of this.tiles.values()) {
      for (let dir = 0; dir < 4; dir++) {
        if (tile.stationAxis === 'EW' && (dir === 1 || dir === 3)) continue;
        if (tile.stationAxis === 'NS' && (dir === 0 || dir === 2)) continue;
        const nx = tile.x + RAIL_DX[dir];
        const nz = tile.z + RAIL_DZ[dir];
        const next = this.tiles.get(`${nx},${nz}`);
        if (!next) continue;
        if (tile.freeformSegments && !next.freeformSegments && !freeformTouches(tile.freeformSegments, .3, next.x, next.z)) continue;
        if (next.freeformSegments && !tile.freeformSegments && !freeformTouches(next.freeformSegments, .3, tile.x, tile.z)) continue;
        if (next.stationAxis === 'EW' && (dir === 1 || dir === 3)) continue;
        if (next.stationAxis === 'NS' && (dir === 0 || dir === 2)) continue;
        tile.links |= 1 << dir;
      }
    }

    // 3. Group contiguous crossing tiles (multi-lane roads & parallel tracks) so gates close together
    const visitedCrossings = new Set<string>();
    for (const [key, seed] of this.crossings) {
      if (visitedCrossings.has(key)) continue;
      visitedCrossings.add(key);
      const queue = [seed];
      const clusterKeys = [key];
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        for (let dir = 0; dir < 4; dir++) {
          const nk = `${cur.x + RAIL_DX[dir]},${cur.z + RAIL_DZ[dir]}`;
          if (visitedCrossings.has(nk)) continue;
          const next = this.crossings.get(nk);
          if (!next) continue;
          visitedCrossings.add(nk);
          queue.push(next);
          clusterKeys.push(nk);
        }
      }
      for (const ck of clusterKeys) {
        this.crossingClusters.set(ck, clusterKeys);
      }
    }

    // 4. Identify map-edge rail portals where inter-city trains enter & exit
    for (const tile of this.tiles.values()) {
      if (tile.isStation) continue;
      for (let outDir = 0; outDir < 4; outDir++) {
        const nx = tile.x + RAIL_DX[outDir];
        const nz = tile.z + RAIL_DZ[outDir];
        if (nx >= 0 && nz >= 0 && nx < size && nz < size) continue;
        const inDir = outDir ^ 2;
        if (tile.links & (1 << inDir)) {
          this.edgePortals.push({ tile, inDir, outDir });
        }
      }
    }
  }

  tileAt(x: number, z: number): RailTile | undefined {
    return this.tiles.get(`${x},${z}`);
  }

  /**
   * Finds a rail route from `startTile` (with allowed initial headings `startDirs`)
   * to `goalTile`, disallowing mid-track 180-degree U-turns.
   */
  findRoute(startTile: RailTile, startDirs: readonly number[], goalTile: RailTile, options: { electrifiedOnly?: boolean } = {}): RailStep[] | null {
    if (startTile === goalTile) return null;
    if (options.electrifiedOnly && (!startTile.isElectrified || !goalTile.isElectrified)) return null;

    interface Node {
      tile: RailTile;
      dir: number;
      g: number;
      f: number;
      parent: Node | null;
    }

    const open: Node[] = [];
    const bestG = new Map<string, number>();

    const h = (t: RailTile) => Math.abs(t.x - goalTile.x) + Math.abs(t.z - goalTile.z);

    for (const dir of startDirs) {
      if (!(startTile.links & (1 << dir))) continue;
      const key = `${startTile.key}:${dir}`;
      bestG.set(key, 0);
      open.push({ tile: startTile, dir, g: 0, f: h(startTile), parent: null });
    }

    let goalNode: Node | null = null;
    let expansions = 0;

    while (open.length > 0 && expansions < 4000) {
      expansions++;
      // Pop lowest-f node
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const cur = open[bestIdx];
      open[bestIdx] = open[open.length - 1];
      open.pop();

      const nx = cur.tile.x + RAIL_DX[cur.dir];
      const nz = cur.tile.z + RAIL_DZ[cur.dir];
      const nextTile = this.tiles.get(`${nx},${nz}`);
      if (!nextTile || (options.electrifiedOnly && !nextTile.isElectrified)) continue;

      if (nextTile === goalTile) {
        goalNode = { tile: nextTile, dir: cur.dir, g: cur.g + 1, f: cur.g + 1, parent: cur };
        break;
      }

      const reverseDir = cur.dir ^ 2;
      for (let nextDir = 0; nextDir < 4; nextDir++) {
        if (nextDir === reverseDir) continue;
        if (!(nextTile.links & (1 << nextDir))) continue;
        const turnPenalty = nextDir === cur.dir ? 0 : 0.35;
        const ng = cur.g + 1 + turnPenalty;
        const stateKey = `${nextTile.key}:${nextDir}`;
        if ((bestG.get(stateKey) ?? Infinity) <= ng) continue;
        bestG.set(stateKey, ng);
        open.push({
          tile: nextTile,
          dir: nextDir,
          g: ng,
          f: ng + h(nextTile),
          parent: cur,
        });
      }
    }

    if (!goalNode) return null;
    const steps: RailStep[] = [];
    let node: Node | null = goalNode;
    while (node) {
      steps.push({ tile: node.tile, dir: node.dir });
      node = node.parent;
    }
    steps.reverse();
    const network = options.electrifiedOnly ? this.electricFreeform : this.freeform;
    const initial = steps[0];
    const pose = initial?.tile.freeformSegments ? { x: initial.tile.x + .5, z: initial.tile.z + .5,
      yaw: Math.atan2(-RAIL_DZ[initial.dir], RAIL_DX[initial.dir]) } : undefined;
    return network.active ? network.refine(steps, t => t.buildingId, t => t.freeformSegments, (x, z) => this.tileAt(x, z), pose) : steps;
  }

  /**
   * Builds a smooth arc-length-parameterized polyline along `steps`, tracing
   * quarter-circle arcs through 90-degree bends, then shifts it onto the right-hand
   * track for the direction of travel.
   */
  buildPath(steps: readonly RailStep[], opts: BuildPathOptions = {}): RailPath {
    if (steps.some(s => s.tile.freeformSegments && !s.curve)) {
      steps = this.freeform.refine(steps, t => t.buildingId, t => t.freeformSegments, (x, z) => this.tileAt(x, z)) ?? [];
    }
    const { enterFromEdge = false, exitToEdge = false, crossover = false } = opts;
    const speedMul = opts.speedMul ?? 1;
    const curveMul = opts.curveMul ?? 1;
    const xs: number[] = [];
    const zs: number[] = [];
    const speeds: number[] = [];
    const cellKeys: string[] = [];
    const entryDirs: number[] = [];
    const stepVertex: number[] = [];

    const pushPt = (x: number, z: number, speed: number, key: string, entryDir: number) => {
      const n = xs.length;
      if (n > 0 && Math.hypot(x - xs[n - 1], z - zs[n - 1]) < 1e-4) return;
      xs.push(x);
      zs.push(z);
      speeds.push(speed);
      cellKeys.push(key);
      entryDirs.push(entryDir);
    };
    const markCentre = () => stepVertex.push(xs.length - 1);

    let electrifiedCount = 0;
    for (let i = 0; i < steps.length; i++) {
      const { tile, dir } = steps[i];
      if (tile.isElectrified) electrifiedCount++;
      const cx = tile.x + 0.5;
      const cz = tile.z + 0.5;
      const baseSpeed = tile.isCrossing
        ? SPEED_CROSSING * curveMul
        : (tile.isElectrified ? SPEED_ELECTRIFIED : SPEED_STANDARD) * speedMul;
      const curveSpeed = SPEED_CURVE * curveMul;
      const prevDir = i > 0 ? steps[i - 1].dir : dir;

      const curve = steps[i].curve;
      if (curve) {
        let j = i;
        while (j + 1 < steps.length && steps[j + 1].curve?.points === curve.points) j++;
        const start = curve.start, end = steps[j].curve!.end;
        const first = curve.points[start], last = curve.points[end];
        if (i === 0 && enterFromEdge) {
          const next = curve.points[Math.min(end, start + 1)], length = Math.hypot(next.x - first.x, next.z - first.z) || 1;
          pushPt(first.x - (next.x - first.x) / length * 2, first.z - (next.z - first.z) / length * 2, baseSpeed, tile.key, dir);
        }
        const starts = new Map<number, number[]>();
        for (let k = i; k <= j; k++) {
          const slice = steps[k].curve!, centre = Math.round((slice.start + slice.end) / 2);
          const list = starts.get(centre) ?? []; list.push(k); starts.set(centre, list);
        }
        for (let k = start; k <= end; k++) {
          const p = curve.points[k];
          const live = this.tileAt(Math.floor(p.x), Math.floor(p.z)) ?? tile;
          const speed = live.isCrossing ? SPEED_CROSSING * curveMul : live.isElectrified ? SPEED_ELECTRIFIED * speedMul : SPEED_STANDARD * speedMul;
          const before = curve.points[Math.max(start, k - 1)], after = curve.points[Math.min(end, k + 1)];
          const ax = p.x - before.x, az = p.z - before.z, bx = after.x - p.x, bz = after.z - p.z;
          const turn = Math.abs(ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
          pushPt(p.x, p.z, turn > .01 ? Math.min(speed, SPEED_CURVE * curveMul) : speed, live.key, curveHeading(before, after));
          for (const step of starts.get(k) ?? []) stepVertex[step] = xs.length - 1;
        }
        for (let k = i + 1; k <= j; k++) if (steps[k].tile.isElectrified) electrifiedCount++;
        if (j === steps.length - 1 && exitToEdge) {
          const previous = curve.points[Math.max(start, end - 1)], length = Math.hypot(last.x - previous.x, last.z - previous.z) || 1;
          pushPt(last.x + (last.x - previous.x) / length * 2.6, last.z + (last.z - previous.z) / length * 2.6, baseSpeed, steps[j].tile.key, steps[j].dir);
        }
        i = j;
        continue;
      }
      if (i === 0) {
        if (enterFromEdge) {
          // Start two tiles outside the map border so the full train glides in smoothly
          pushPt(cx - RAIL_DX[dir] * 2.0, cz - RAIL_DZ[dir] * 2.0, baseSpeed, tile.key, dir);
          pushPt(cx - RAIL_DX[dir] * 0.5, cz - RAIL_DZ[dir] * 0.5, baseSpeed, tile.key, dir);
        }
        pushPt(cx, cz, baseSpeed, tile.key, dir);
        markCentre();
        if (steps.length > 1) {
          pushPt(cx + RAIL_DX[dir] * 0.5, cz + RAIL_DZ[dir] * 0.5, baseSpeed, tile.key, dir);
        }
        continue;
      }

      if (i === steps.length - 1) {
        pushPt(cx - RAIL_DX[prevDir] * 0.5, cz - RAIL_DZ[prevDir] * 0.5, baseSpeed, tile.key, prevDir);
        pushPt(cx, cz, baseSpeed, tile.key, prevDir);
        markCentre();
        if (exitToEdge) {
          pushPt(cx + RAIL_DX[prevDir] * 0.5, cz + RAIL_DZ[prevDir] * 0.5, baseSpeed, tile.key, prevDir);
          pushPt(cx + RAIL_DX[prevDir] * 2.6, cz + RAIL_DZ[prevDir] * 2.6, baseSpeed, tile.key, prevDir);
        }
        continue;
      }

      if (prevDir === dir) {
        pushPt(cx - RAIL_DX[dir] * 0.5, cz - RAIL_DZ[dir] * 0.5, baseSpeed, tile.key, dir);
        pushPt(cx, cz, baseSpeed, tile.key, dir);
        markCentre();
        pushPt(cx + RAIL_DX[dir] * 0.5, cz + RAIL_DZ[dir] * 0.5, baseSpeed, tile.key, dir);
      } else {
        // 90-degree bend: entry midpoint to exit midpoint along a circular arc of radius 0.5
        const inX = cx - RAIL_DX[prevDir] * 0.5;
        const inZ = cz - RAIL_DZ[prevDir] * 0.5;
        const outX = cx + RAIL_DX[dir] * 0.5;
        const outZ = cz + RAIL_DZ[dir] * 0.5;
        const pivotX = inX + RAIL_DX[dir] * 0.5;
        const pivotZ = inZ + RAIL_DZ[dir] * 0.5;
        const a0 = Math.atan2(inZ - pivotZ, inX - pivotX);
        const a1 = Math.atan2(outZ - pivotZ, outX - pivotX);
        let da = a1 - a0;
        if (da > Math.PI) da -= Math.PI * 2;
        if (da < -Math.PI) da += Math.PI * 2;
        const segs = 8;
        for (let k = 0; k <= segs; k++) {
          const a = a0 + (da * k) / segs;
          pushPt(pivotX + Math.cos(a) * 0.5, pivotZ + Math.sin(a) * 0.5, curveSpeed, tile.key, prevDir);
          if (k === segs / 2) markCentre();
        }
      }
    }

    // Shift the centreline onto the right-hand track. A crossover eases across from the
    // other track over the first couple of tiles.
    const n = xs.length;
    const centre: number[] = [0];
    for (let i = 1; i < n; i++) centre.push(centre[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
    const crossLen = CROSSOVER_END - CROSSOVER_START;
    const endTo = opts.endCrossover !== undefined && !crossover ? centre[n - 1] - opts.endCrossover : null;
    const endFrom = endTo !== null ? endTo - crossLen : null;
    let endCrossoverVertex = -1;
    let endReserveVertex = -1;
    const ox: number[] = new Array(n);
    const oz: number[] = new Array(n);
    const lanes: number[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const centreS = centre[i];
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      let tx = xs[b] - xs[a];
      let tz = zs[b] - zs[a];
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      let lane = 1;
      if (crossover && centreS < CROSSOVER_END) {
        const t = Math.max(0, (centreS - CROSSOVER_START) / (CROSSOVER_END - CROSSOVER_START));
        lane = -1 + 2 * t * t * (3 - 2 * t);
        speeds[i] = Math.min(speeds[i], SPEED_CURVE * curveMul);
      } else if (endFrom !== null && endTo !== null && centreS > endFrom) {
        const t = Math.min(1, (centreS - endFrom) / crossLen);
        lane = 1 - 2 * t * t * (3 - 2 * t);
        speeds[i] = Math.min(speeds[i], SPEED_CURVE * curveMul);
        if (endCrossoverVertex < 0) endCrossoverVertex = Math.max(0, i - 1);
        if (endReserveVertex < 0 && lane <= -0.4) endReserveVertex = i;
      }
      lanes[i] = lane;
      ox[i] = xs[i] - tz * LANE_OFFSET * lane;
      oz[i] = zs[i] + tx * LANE_OFFSET * lane;
    }

    const ss: number[] = [0];
    let total = 0;
    for (let i = 1; i < n; i++) {
      total += Math.hypot(ox[i] - ox[i - 1], oz[i] - oz[i - 1]);
      ss.push(total);
    }

    return {
      xs: ox,
      zs: oz,
      ss,
      speeds,
      cellKeys,
      entryDirs,
      lanes,
      stepS: stepVertex.map(v => ss[Math.max(0, v)]),
      endCrossoverS: endCrossoverVertex >= 0 ? ss[endCrossoverVertex] : null,
      endReserveS: endReserveVertex >= 0 ? ss[endReserveVertex] : null,
      length: total,
      electrifiedShare: steps.length > 0 ? electrifiedCount / steps.length : 0,
    };
  }
}

/** Where a crossover starts and finishes easing across, in cells along the new route. */
const CROSSOVER_START = 0.2;
const CROSSOVER_END = 2.1;

export interface RailSample {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  cellKey: string;
  entryDir: number;
  /** Track at this point: +1 right-hand for the direction of travel, -1 the other. */
  lane: number;
}

/** Position at arc length `s`, continuing in a straight line past either end of the path. */
export function sampleRailPath(path: RailPath, s: number): RailSample {
  const n = path.ss.length;
  if (n < 2) {
    return {
      x: path.xs[0] ?? 0,
      z: path.zs[0] ?? 0,
      yaw: 0,
      speed: SPEED_STANDARD,
      cellKey: path.cellKeys[0] ?? '',
      entryDir: path.entryDirs[0] ?? 0,
      lane: path.lanes[0] ?? 1,
    };
  }
  const clamped = Math.max(0, Math.min(path.length, s));
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (path.ss[mid] <= clamped) lo = mid;
    else hi = mid - 1;
  }
  const segLen = path.ss[lo + 1] - path.ss[lo];
  const t = segLen > 1e-6 ? (clamped - path.ss[lo]) / segLen : 0;
  const dx = path.xs[lo + 1] - path.xs[lo];
  const dz = path.zs[lo + 1] - path.zs[lo];
  const over = s - clamped;
  const len = Math.hypot(dx, dz) || 1;
  const x = path.xs[lo] + dx * t + (dx / len) * over;
  const z = path.zs[lo] + dz * t + (dz / len) * over;
  const idx = t < 0.5 ? lo : lo + 1;
  return {
    x,
    z,
    yaw: Math.atan2(-dz, dx),
    speed: path.speeds[lo],
    cellKey: path.cellKeys[idx],
    entryDir: path.entryDirs[idx],
    lane: path.lanes[lo] + (path.lanes[lo + 1] - path.lanes[lo]) * t,
  };
}

/**
 * The stretch of `path` between arc lengths `a < b`, as polyline points. Reversed, it runs
 * from `b` back to `a` (for a train about to back out the way it came).
 */
export function sliceRailPath(path: RailPath, a: number, b: number, reverse: boolean): RailPoints {
  const out: RailPoints = { xs: [], zs: [], speeds: [], cellKeys: [], entryDirs: [], lanes: [] };
  const push = (smp: RailSample) => {
    out.xs.push(smp.x);
    out.zs.push(smp.z);
    out.speeds.push(smp.speed);
    out.cellKeys.push(smp.cellKey);
    out.entryDirs.push(reverse ? smp.entryDir ^ 2 : smp.entryDir);
    // The right-hand track one way is the other track the other way
    out.lanes.push(reverse ? -smp.lane : smp.lane);
  };
  const pts: RailSample[] = [sampleRailPath(path, a)];
  for (let i = 0; i < path.ss.length; i++) {
    if (path.ss[i] > a + 1e-4 && path.ss[i] < b - 1e-4) pts.push(sampleRailPath(path, path.ss[i]));
  }
  pts.push(sampleRailPath(path, b));
  if (reverse) pts.reverse();
  for (const p of pts) push(p);
  return out;
}

/**
 * Stitches `prefix` (where the train is standing now) onto the start of `route`,
 * dropping any of the route's first points that lie behind the end of the prefix.
 * Returns the joined path and the arc length where the prefix ends.
 */
export function joinRailPaths(prefix: RailPoints, route: RailPath): { path: RailPath; joinS: number } {
  const xs = [...prefix.xs];
  const zs = [...prefix.zs];
  const speeds = [...prefix.speeds];
  const cellKeys = [...prefix.cellKeys];
  const entryDirs = [...prefix.entryDirs];
  const lanes = [...prefix.lanes];
  const ss: number[] = [0];
  for (let i = 1; i < xs.length; i++) ss.push(ss[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  const joinS = ss[ss.length - 1] ?? 0;
  const px = xs[xs.length - 1];
  const pz = zs[zs.length - 1];
  const d0 = route.entryDirs[0] ?? 0;
  const fx = RAIL_DX[d0];
  const fz = RAIL_DZ[d0];

  let first = 0;
  while (first < route.xs.length - 1 && (route.xs[first] - px) * fx + (route.zs[first] - pz) * fz <= 0.02) first++;
  const shift = joinS + Math.hypot(route.xs[first] - px, route.zs[first] - pz) - route.ss[first];

  for (let i = first; i < route.xs.length; i++) {
    const n = xs.length;
    const step = Math.hypot(route.xs[i] - xs[n - 1], route.zs[i] - zs[n - 1]);
    if (step < 1e-4) continue;
    xs.push(route.xs[i]);
    zs.push(route.zs[i]);
    speeds.push(route.speeds[i]);
    cellKeys.push(route.cellKeys[i]);
    entryDirs.push(route.entryDirs[i]);
    lanes.push(route.lanes[i]);
    ss.push(ss[n - 1] + step);
  }

  return {
    path: {
      xs,
      zs,
      ss,
      speeds,
      cellKeys,
      entryDirs,
      lanes,
      stepS: route.stepS.map(v => v + shift),
      endCrossoverS: route.endCrossoverS !== null ? route.endCrossoverS + shift : null,
      endReserveS: route.endReserveS !== null ? route.endReserveS + shift : null,
      length: ss[ss.length - 1],
      electrifiedShare: route.electrifiedShare,
    },
    joinS,
  };
}
