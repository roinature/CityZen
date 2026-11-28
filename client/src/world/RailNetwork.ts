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
  tile: RailTile;
  /** Direction of travel leaving/traversing this tile (0..3). */
  dir: number;
}

export interface RailPath {
  xs: number[];
  zs: number[];
  ss: number[];
  speeds: number[];
  /** Grid key `"x,z"` for each polyline vertex (for crossing & headway checks). */
  cellKeys: string[];
  length: number;
  electrifiedShare: number;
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

  constructor(buildings: readonly PlacedBuilding[], size: number) {
    this.size = size;
    const roadCells = new Set<string>();
    for (const b of buildings) {
      if (!isRoad(b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation);
      for (let dx = 0; dx < w; dx++) {
        for (let dz = 0; dz < d; dz++) {
          roadCells.add(`${b.position.x + dx},${b.position.z + dz}`);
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
          buildingId: b.id,
          isStation: false,
          isElectrified: b.type === BuildingType.RAIL_ELECTRIFIED,
          isCrossing: b.type === BuildingType.RAIL_CROSSING || roadCells.has(key),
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

    // 2. Compute directional connectivity
    for (const tile of this.tiles.values()) {
      for (let dir = 0; dir < 4; dir++) {
        if (tile.stationAxis === 'EW' && (dir === 1 || dir === 3)) continue;
        if (tile.stationAxis === 'NS' && (dir === 0 || dir === 2)) continue;
        const nx = tile.x + RAIL_DX[dir];
        const nz = tile.z + RAIL_DZ[dir];
        const next = this.tiles.get(`${nx},${nz}`);
        if (!next) continue;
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
  findRoute(startTile: RailTile, startDirs: readonly number[], goalTile: RailTile): RailStep[] | null {
    if (startTile === goalTile) return null;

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
      if (!nextTile) continue;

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
    return steps;
  }

  /**
   * Builds a smooth arc-length-parameterized polyline along `steps`, tracing
   * quarter-circle arcs through 90-degree bends so multi-car trains articulate cleanly.
   */
  buildPath(steps: readonly RailStep[], enterFromEdge = false, exitToEdge = false): RailPath {
    const xs: number[] = [];
    const zs: number[] = [];
    const speeds: number[] = [];
    const cellKeys: string[] = [];

    const pushPt = (x: number, z: number, speed: number, key: string) => {
      const n = xs.length;
      if (n > 0 && Math.hypot(x - xs[n - 1], z - zs[n - 1]) < 1e-4) return;
      xs.push(x);
      zs.push(z);
      speeds.push(speed);
      cellKeys.push(key);
    };

    let electrifiedCount = 0;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const { tile, dir } = step;
      if (tile.isElectrified) electrifiedCount++;
      const cx = tile.x + 0.5;
      const cz = tile.z + 0.5;
      const baseSpeed = tile.isCrossing
        ? SPEED_CROSSING
        : tile.isElectrified
          ? SPEED_ELECTRIFIED
          : SPEED_STANDARD;

      const prevDir = i > 0 ? steps[i - 1].dir : dir;
      const nextDir = i + 1 < steps.length ? steps[i + 1].dir : dir;

      if (i === 0) {
        if (enterFromEdge) {
          // Start 1.5 tiles outside the map border so the full train glides in smoothly
          pushPt(cx - RAIL_DX[dir] * 2.0, cz - RAIL_DZ[dir] * 2.0, baseSpeed, tile.key);
          pushPt(cx - RAIL_DX[dir] * 0.5, cz - RAIL_DZ[dir] * 0.5, baseSpeed, tile.key);
        }
        pushPt(cx, cz, baseSpeed, tile.key);
        if (steps.length > 1) {
          pushPt(cx + RAIL_DX[dir] * 0.5, cz + RAIL_DZ[dir] * 0.5, baseSpeed, tile.key);
        }
        continue;
      }

      if (i === steps.length - 1) {
        pushPt(cx - RAIL_DX[prevDir] * 0.5, cz - RAIL_DZ[prevDir] * 0.5, baseSpeed, tile.key);
        pushPt(cx, cz, baseSpeed, tile.key);
        if (exitToEdge) {
          pushPt(cx + RAIL_DX[prevDir] * 0.5, cz + RAIL_DZ[prevDir] * 0.5, baseSpeed, tile.key);
          pushPt(cx + RAIL_DX[prevDir] * 2.6, cz + RAIL_DZ[prevDir] * 2.6, baseSpeed, tile.key);
        }
        continue;
      }

      // Intermediate tile: straight or 90-degree curve
      if (prevDir === dir) {
        pushPt(cx - RAIL_DX[dir] * 0.5, cz - RAIL_DZ[dir] * 0.5, baseSpeed, tile.key);
        pushPt(cx, cz, baseSpeed, tile.key);
        pushPt(cx + RAIL_DX[dir] * 0.5, cz + RAIL_DZ[dir] * 0.5, baseSpeed, tile.key);
      } else {
        // 90-degree bend: entry midpoint to exit midpoint along circular arc of radius 0.5
        const inX = cx - RAIL_DX[prevDir] * 0.5;
        const inZ = cz - RAIL_DZ[prevDir] * 0.5;
        const outX = cx + RAIL_DX[dir] * 0.5;
        const outZ = cz + RAIL_DZ[dir] * 0.5;
        // Inner corner pivot
        const pivotX = inX + RAIL_DX[dir] * 0.5;
        const pivotZ = inZ + RAIL_DZ[dir] * 0.5;
        const a0 = Math.atan2(inZ - pivotZ, inX - pivotX);
        let a1 = Math.atan2(outZ - pivotZ, outX - pivotX);
        let da = a1 - a0;
        if (da > Math.PI) da -= Math.PI * 2;
        if (da < -Math.PI) da += Math.PI * 2;
        const segs = 8;
        for (let k = 0; k <= segs; k++) {
          const a = a0 + (da * k) / segs;
          pushPt(pivotX + Math.cos(a) * 0.5, pivotZ + Math.sin(a) * 0.5, SPEED_CURVE, tile.key);
        }
      }
      void nextDir;
    }

    const ss: number[] = [0];
    let total = 0;
    for (let i = 1; i < xs.length; i++) {
      total += Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
      ss.push(total);
    }

    return {
      xs,
      zs,
      ss,
      speeds,
      cellKeys,
      length: total,
      electrifiedShare: steps.length > 0 ? electrifiedCount / steps.length : 0,
    };
  }
}

export function sampleRailPath(
  path: RailPath,
  s: number,
): { x: number; z: number; yaw: number; speed: number; cellKey: string } {
  const n = path.ss.length;
  if (n < 2) {
    return { x: path.xs[0] ?? 0, z: path.zs[0] ?? 0, yaw: 0, speed: SPEED_STANDARD, cellKey: path.cellKeys[0] ?? '' };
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
  const x = path.xs[lo] + (path.xs[lo + 1] - path.xs[lo]) * t;
  const z = path.zs[lo] + (path.zs[lo + 1] - path.zs[lo]) * t;
  const dx = path.xs[lo + 1] - path.xs[lo];
  const dz = path.zs[lo + 1] - path.zs[lo];
  const yaw = Math.atan2(-dz, dx);
  return { x, z, yaw, speed: path.speeds[lo], cellKey: path.cellKeys[lo] };
}
