import {
  getEffectiveSize,
  isRailTrack,
  isRoadDrivable,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';

/**
 * Road and railway bridges stand high over the water (or over deep land valleys
 * as viaducts), while roads and railways cutting through tall ridges pass through
 * hill tunnels. Everything drawn on a road (the surface, cars, people, lamps)
 * reads its height from the ground (see ground.ts), so the town's roads are drawn
 * on a ground with bridge decks, viaducts, and tunnel floors applied: a DeckGround.
 */

/** Height of a water bridge deck over the water, in world units: clear of the tallest ship. */
export const DECK_HEIGHT = 1.1;
/** Cells of road on land that climb up to a water bridge deck. */
const RAMP_CELLS = 4;
/** Cells along a bridge from one pier to the next. Ships sail between them. */
export const PIER_SPACING = 4;
/** Where the water is. */
const WATER_Y = 0;

/**
 * Valley drop below a smooth road/rail span (in world units) that triggers a
 * land viaduct instead of simple terrain grading (~4.5 m).
 */
export const VIADUCT_DROP_THRESHOLD = 0.38;
/**
 * Hill rise above a smooth road/rail grade (in world units) that triggers a
 * hill tunnel instead of simple terrain grading (~6.0 m).
 */
export const TUNNEL_RISE_THRESHOLD = 0.50;
/** Interior tunnel vault crown clearance above the road/rail floor (~5.0 m). */
export const TUNNEL_CLEARANCE = 0.42;
/** Maximum longitudinal slope across an auto-detected viaduct or tunnel span. */
const MAX_SPAN_GRADE = 0.22;
/** Maximum length (in cells) of an auto-detected viaduct or tunnel span. */
const MAX_SPAN_LENGTH = 24;

/**
 * Whether a bridge stands on a pier at this cell, which ships must steer round.
 * The piers fall every PIER_SPACING cells along the way the bridge runs: the
 * way its neighbours on the same road or track lie, or failing that, the
 * piece's orientation (a wide road has neighbours both ways).
 */
export function hasBridgePier(
  building: Pick<PlacedBuilding, 'orientation'>,
  x: number,
  z: number,
  same: (x: number, z: number) => boolean,
): boolean {
  const ew = same(x - 1, z) || same(x + 1, z);
  const ns = same(x, z - 1) || same(x, z + 1);
  const alongX = ew !== ns ? ew : (building.orientation ?? 'EW') === 'EW';
  return (alongX ? x : z) % PIER_SPACING === 0;
}

/** A straight contiguous tunnel bore through a hillside. */
export interface TunnelRun {
  /** Runs along x (EW) rather than z (NS). */
  alongX: boolean;
  /** First cell along the tunnel axis. */
  start: number;
  /** Number of cells along the tunnel axis. */
  length: number;
  /** First cell across the tunnel axis. */
  across: number;
  /** Width in cells across the tunnel axis (1 for street, 2 for avenue/highway). */
  width: number;
  /** Tunnel floor elevation at the start portal (along = start). */
  startY: number;
  /** Tunnel floor elevation at the end portal (along = start + length). */
  endY: number;
  /** Whether this tunnel carries rail track rather than road. */
  isRail: boolean;
}

/** Result of scanning raw terrain for elevation-triggered viaducts and tunnels. */
export interface RoadElevationPlan {
  viaductCells: ReadonlySet<string>;
  tunnelCells: ReadonlySet<string>;
  preserveTerrain: (x: number, z: number) => boolean;
}

export interface DeckGround extends HeightField {
  /** How far a point is raised above (positive) or recessed below (negative) the ground beneath it. */
  liftAt(x: number, z: number): number;
  /** The ground beneath the decks, ramps, and tunnel hillsides. */
  readonly base: HeightField | null;
  /** Whether cell (x, z) is a land viaduct spanning a dip. */
  isViaductCell?(x: number, z: number): boolean;
  /** Whether world point (x, z) in cells lies inside a hill tunnel. */
  isTunnel?(x: number, z: number): boolean;
  /** Ceiling y of the tunnel above (x, z) in world units, or null outside tunnels. */
  tunnelCeilingAt?(x: number, z: number): number | null;
  /** Contiguous tunnel runs for rendering portals, vaulted liners, and lights. */
  readonly tunnelRuns?: readonly TunnelRun[];
  /** Terrain cells ("x,z") whose surface triangles should be cut open at tunnel portal mouths. */
  readonly tunnelCutouts?: ReadonlySet<string>;
}

export function isDeckGround(field: HeightField | null | undefined): field is DeckGround {
  return !!field && 'liftAt' in field;
}

interface SpanCandidate {
  alongX: boolean;
  fixed: number;
  start: number;
  end: number; // inclusive
  startY: number;
  endY: number;
  isRail: boolean;
}

interface ElevationAnalysis {
  way: Uint8Array;
  railWay: Uint8Array;
  roadWay: Uint8Array;
  viaductDeck: Float32Array;
  tunnelFloor: Float32Array;
  tunnelRuns: TunnelRun[];
  viaductCells: Set<string>;
  tunnelCells: Set<string>;
}

function runElevationAnalysis(
  base: HeightField | null,
  buildings: readonly PlacedBuilding[],
  gridSize: number,
  isWater: (x: number, z: number) => boolean,
): ElevationAnalysis {
  const n = gridSize;
  const index = (x: number, z: number) => x * n + z;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n;
  const baseAt = (x: number, z: number) => (base ? base.heightAt(x, z) : 0);

  const way = new Uint8Array(n * n);
  const railWay = new Uint8Array(n * n);
  const roadWay = new Uint8Array(n * n);

  for (const b of buildings) {
    const rail = isRailTrack(b.type);
    const road = isRoadDrivable(b.type);
    if (!rail && !road) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (!inside(x, z)) continue;
        const i = index(x, z);
        way[i] = 1;
        if (rail) railWay[i] = 1;
        if (road) roadWay[i] = 1;
      }
    }
  }

  const viaductDeck = new Float32Array(n * n).fill(NaN);
  const tunnelFloor = new Float32Array(n * n).fill(NaN);
  const viaductCells = new Set<string>();
  const tunnelCells = new Set<string>();
  const tunnelRuns: TunnelRun[] = [];

  if (!base || base.scale === 0) {
    return { way, railWay, roadWay, viaductDeck, tunnelFloor, tunnelRuns, viaductCells, tunnelCells };
  }

  const tunnelSpans: SpanCandidate[] = [];

  // Scan straight contiguous land runs along X (EW) and Z (NS).
  const scanLine = (alongX: boolean, fixed: number) => {
    let p = 0;
    while (p < n) {
      const cx = alongX ? p : fixed;
      const cz = alongX ? fixed : p;
      if (!way[index(cx, cz)] || isWater(cx, cz)) {
        p++;
        continue;
      }
      const runStart = p;
      while (p < n) {
        const rx = alongX ? p : fixed;
        const rz = alongX ? fixed : p;
        if (!way[index(rx, rz)] || isWater(rx, rz)) break;
        p++;
      }
      const runEnd = p - 1;
      const len = runEnd - runStart + 1;
      if (len < 3) continue;

      const h = new Float32Array(len);
      for (let k = 0; k < len; k++) {
        const ax = alongX ? runStart + k : fixed;
        const az = alongX ? fixed : runStart + k;
        h[k] = baseAt(ax + 0.5, az + 0.5);
      }

      // 1. Detect land viaducts over valleys/dips.
      let a = 0;
      while (a <= len - 3) {
        let bestB = -1;
        let bestDrop = 0;
        const maxB = Math.min(len - 1, a + MAX_SPAN_LENGTH + 1);
        for (let b = a + 2; b <= maxB; b++) {
          const span = b - a;
          if (Math.abs(h[b] - h[a]) / span > MAX_SPAN_GRADE) continue;
          let valid = true;
          let maxDrop = 0;
          let minInterior = Infinity;
          for (let k = a + 1; k < b; k++) {
            const chord = h[a] + ((h[b] - h[a]) * (k - a)) / span;
            const drop = chord - h[k];
            if (drop < 0.04) {
              valid = false;
              break;
            }
            if (drop > maxDrop) maxDrop = drop;
            if (h[k] < minInterior) minInterior = h[k];
          }
          const lowerBankDrop = Math.min(h[a], h[b]) - minInterior;
          if (
            valid
            && maxDrop >= VIADUCT_DROP_THRESHOLD
            && lowerBankDrop >= VIADUCT_DROP_THRESHOLD * 0.75
            && maxDrop >= bestDrop
          ) {
            bestDrop = maxDrop;
            bestB = b;
          }
        }
        if (bestB !== -1) {
          const span = bestB - a;
          for (let k = a + 1; k < bestB; k++) {
            const ax = alongX ? runStart + k : fixed;
            const az = alongX ? fixed : runStart + k;
            const idx = index(ax, az);
            const y = h[a] + ((h[bestB] - h[a]) * (k - a)) / span;
            viaductDeck[idx] = Number.isNaN(viaductDeck[idx]) ? y : Math.max(viaductDeck[idx], y);
            viaductCells.add(`${ax},${az}`);
          }
          a = bestB;
        } else {
          a++;
        }
      }

      // 2. Detect hill tunnels through ridges.
      a = 0;
      while (a <= len - 3) {
        let bestB = -1;
        let bestRise = 0;
        const maxB = Math.min(len - 1, a + MAX_SPAN_LENGTH + 1);
        for (let b = a + 2; b <= maxB; b++) {
          const span = b - a;
          if (Math.abs(h[b] - h[a]) / span > MAX_SPAN_GRADE) continue;
          let valid = true;
          let maxRise = 0;
          let maxInterior = -Infinity;
          for (let k = a + 1; k < b; k++) {
            const ax = alongX ? runStart + k : fixed;
            const az = alongX ? fixed : runStart + k;
            if (!Number.isNaN(viaductDeck[index(ax, az)])) {
              valid = false;
              break;
            }
            const chord = h[a] + ((h[b] - h[a]) * (k - a)) / span;
            const rise = h[k] - chord;
            if (rise < 0.08) {
              valid = false;
              break;
            }
            if (rise > maxRise) maxRise = rise;
            if (h[k] > maxInterior) maxInterior = h[k];
          }
          const upperApproachRise = maxInterior - Math.max(h[a], h[b]);
          if (
            valid
            && maxRise >= TUNNEL_RISE_THRESHOLD
            && upperApproachRise >= TUNNEL_RISE_THRESHOLD * 0.75
            && maxRise >= bestRise
          ) {
            bestRise = maxRise;
            bestB = b;
          }
        }
        if (bestB !== -1) {
          const span = bestB - a;
          let hasRail = false;
          let hasRoad = false;
          for (let k = a + 1; k < bestB; k++) {
            const ax = alongX ? runStart + k : fixed;
            const az = alongX ? fixed : runStart + k;
            const idx = index(ax, az);
            if (railWay[idx]) hasRail = true;
            if (roadWay[idx]) hasRoad = true;
          }
          const startCell = runStart + a + 1;
          const endCell = runStart + bestB - 1;
          const startY = h[a] + ((h[bestB] - h[a]) * 0.5) / span;
          const endY = h[a] + ((h[bestB] - h[a]) * (span - 0.5)) / span;
          tunnelSpans.push({
            alongX,
            fixed,
            start: startCell,
            end: endCell,
            startY,
            endY,
            isRail: hasRail && !hasRoad,
          });
          for (let k = a + 1; k < bestB; k++) {
            const ax = alongX ? runStart + k : fixed;
            const az = alongX ? fixed : runStart + k;
            const idx = index(ax, az);
            const y = h[a] + ((h[bestB] - h[a]) * (k - a)) / span;
            tunnelFloor[idx] = Number.isNaN(tunnelFloor[idx]) ? y : Math.min(tunnelFloor[idx], y);
            tunnelCells.add(`${ax},${az}`);
          }
          a = bestB;
        } else {
          a++;
        }
      }
    }
  };

  for (let z = 0; z < n; z++) scanLine(true, z);
  for (let x = 0; x < n; x++) scanLine(false, x);

  // Merge adjacent parallel tunnel spans (e.g., 2-cell wide avenues/highways) into unified TunnelRuns.
  tunnelSpans.sort((u, v) =>
    Number(u.alongX) - Number(v.alongX)
    || u.start - v.start
    || u.end - v.end
    || u.fixed - v.fixed,
  );
  const used = new Uint8Array(tunnelSpans.length);
  for (let i = 0; i < tunnelSpans.length; i++) {
    if (used[i]) continue;
    const first = tunnelSpans[i];
    used[i] = 1;
    let width = 1;
    let startYSum = first.startY;
    let endYSum = first.endY;
    let isRail = first.isRail;
    for (let j = i + 1; j < tunnelSpans.length; j++) {
      if (used[j]) continue;
      const next = tunnelSpans[j];
      if (
        next.alongX === first.alongX
        && next.start === first.start
        && next.end === first.end
        && next.fixed === first.fixed + width
        && next.isRail === first.isRail
      ) {
        used[j] = 1;
        width++;
        startYSum += next.startY;
        endYSum += next.endY;
        isRail = isRail && next.isRail;
      }
    }
    tunnelRuns.push({
      alongX: first.alongX,
      start: first.start,
      length: first.end - first.start + 1,
      across: first.fixed,
      width,
      startY: startYSum / width,
      endY: endYSum / width,
      isRail,
    });
  }

  return { way, railWay, roadWay, viaductDeck, tunnelFloor, tunnelRuns, viaductCells, tunnelCells };
}

/**
 * Pre-scans raw terrain along roads and rail to find deep valleys (viaducts) and
 * tall ridges (tunnels) so terrain grading can preserve their natural relief.
 */
export function analyzeRoadElevation(
  base: HeightField | null,
  buildings: readonly PlacedBuilding[],
  gridSize: number,
  isWater: (x: number, z: number) => boolean,
): RoadElevationPlan {
  const { viaductCells, tunnelCells } = runElevationAnalysis(base, buildings, gridSize, isWater);
  return {
    viaductCells,
    tunnelCells,
    preserveTerrain: (x: number, z: number) => {
      const key = `${x},${z}`;
      return viaductCells.has(key) || tunnelCells.has(key);
    },
  };
}

/**
 * The ground of a town with its water bridge decks, land viaducts, ramps, and
 * hill tunnel floors applied, or the ground itself when none are needed.
 * Buildings keep to the ground: padY and footprintRange are the ground's own.
 */
export function raiseBridgeDecks(
  base: HeightField | null,
  buildings: readonly PlacedBuilding[],
  gridSize: number,
  isWater: (x: number, z: number) => boolean,
): HeightField | null {
  const n = gridSize;
  const index = (x: number, z: number) => x * n + z;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n;
  const baseAt = (x: number, z: number) => (base ? base.heightAt(x, z) : 0);

  const {
    way,
    viaductDeck,
    tunnelFloor,
    tunnelRuns,
    viaductCells,
    tunnelCells,
  } = runElevationAnalysis(base, buildings, n, isWater);

  // Water bridge decks: road or track over water, in connected pieces that each stand at one height.
  const waterDeck = new Float32Array(n * n).fill(NaN);
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  let anyWaterBridge = false;
  for (let sx = 0; sx < n; sx++) {
    for (let sz = 0; sz < n; sz++) {
      const start = index(sx, sz);
      if (!way[start] || !Number.isNaN(waterDeck[start]) || !isWater(sx, sz)) continue;
      anyWaterBridge = true;
      const cells = [[sx, sz]];
      waterDeck[start] = 0;
      // As high as the banks it leaves from, and never lower than ships need.
      let top = WATER_Y + DECK_HEIGHT;
      for (let i = 0; i < cells.length; i++) {
        const [x, z] = cells[i];
        for (const [dx, dz] of sides) {
          const nx = x + dx, nz = z + dz;
          if (!inside(nx, nz) || !way[index(nx, nz)]) continue;
          if (!isWater(nx, nz)) {
            top = Math.max(top, baseAt(nx + 0.5, nz + 0.5));
            continue;
          }
          if (!Number.isNaN(waterDeck[index(nx, nz)])) continue;
          waterDeck[index(nx, nz)] = 0;
          cells.push([nx, nz]);
        }
      }
      for (const [x, z] of cells) waterDeck[index(x, z)] = top;
    }
  }

  const anyViaduct = viaductCells.size > 0;
  const anyTunnel = tunnelCells.size > 0;
  if (!anyWaterBridge && !anyViaduct && !anyTunnel) return base;

  // Ramps: the roads and track on land nearest a water bridge deck climb to it.
  const ramp = new Float32Array(n * n);
  const reach = new Float32Array(n * n).fill(NaN);
  const queue: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (!Number.isNaN(waterDeck[i])) {
      reach[i] = waterDeck[i];
      queue.push(i);
    }
  }
  const distance = new Int16Array(n * n).fill(-1);
  for (const i of queue) distance[i] = 0;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const x = Math.floor(i / n), z = i % n;
    if (distance[i] >= RAMP_CELLS) continue;
    for (const [dx, dz] of sides) {
      const nx = x + dx, nz = z + dz;
      if (!inside(nx, nz)) continue;
      const j = index(nx, nz);
      if (!way[j] || distance[j] >= 0) continue;
      distance[j] = distance[i] + 1;
      reach[j] = reach[i];
      ramp[j] = Math.max(0, reach[j] - baseAt(nx + 0.5, nz + 0.5)) * (1 - distance[j] / (RAMP_CELLS + 1));
      queue.push(j);
    }
  }

  // Compute portal cutout cells for terrain mesh (cells where hillside would clip tunnel ceiling).
  const tunnelCutouts = new Set<string>();
  for (const run of tunnelRuns) {
    for (let k = 0; k < run.length; k++) {
      const along = run.start + k;
      const t = (k + 0.5) / run.length;
      const floorY = run.startY + (run.endY - run.startY) * t;
      const neededRoof = floorY + TUNNEL_CLEARANCE + 0.10;
      for (let w = 0; w < run.width; w++) {
        const x = run.alongX ? along : run.across + w;
        const z = run.alongX ? run.across + w : along;
        const minCornerY = Math.min(
          baseAt(x, z),
          baseAt(x + 1, z),
          baseAt(x, z + 1),
          baseAt(x + 1, z + 1),
        );
        // Always cut out portal end cells where terrain meets the mouth, plus any shallow cover cell.
        if (k === 0 || k === run.length - 1 || minCornerY < neededRoof) {
          tunnelCutouts.add(`${x},${z}`);
        }
      }
    }
  }

  // Lift at each cell corner: positive for bridges/viaducts/ramps, negative for tunnels.
  const corners = n + 1;
  const lift = new Float32Array(corners * corners);
  let maxY = -Infinity;
  let minY = Infinity;
  for (let cx = 0; cx <= n; cx++) {
    for (let cz = 0; cz <= n; cz++) {
      const ground = baseAt(cx, cz);
      let up = 0;
      let hasPositive = false;
      let tunnelSum = 0;
      let tunnelCount = 0;
      for (let x = cx - 1; x <= cx; x++) {
        for (let z = cz - 1; z <= cz; z++) {
          if (!inside(x, z)) continue;
          const i = index(x, z);
          if (!Number.isNaN(waterDeck[i])) {
            up = Math.max(up, waterDeck[i] - ground);
            hasPositive = true;
          } else if (!Number.isNaN(viaductDeck[i])) {
            up = Math.max(up, viaductDeck[i] - ground);
            hasPositive = true;
          } else if (distance[i] > 0) {
            up = Math.max(up, ramp[i]);
            hasPositive = true;
          } else if (!Number.isNaN(tunnelFloor[i])) {
            tunnelSum += tunnelFloor[i] - ground;
            tunnelCount++;
          }
        }
      }
      const delta = hasPositive ? up : (tunnelCount > 0 ? Math.min(0, tunnelSum / tunnelCount) : 0);
      lift[cz * corners + cx] = delta;
      maxY = Math.max(maxY, ground + delta);
      minY = Math.min(minY, ground + delta);
    }
  }

  // Only roads and track are raised/recessed: the lots beside a ramp or tunnel keep to the ground.
  // A point on the line between a road and a lot belongs to the road, so its edge stays flush.
  const onRoad = (x: number, z: number) => {
    const fx = Math.floor(x), fz = Math.floor(z);
    for (const cx of x === fx ? [fx - 1, fx] : [fx]) {
      for (const cz of z === fz ? [fz - 1, fz] : [fz]) {
        if (inside(cx, cz) && way[index(cx, cz)]) return true;
      }
    }
    return false;
  };

  // The same two triangles per cell as the ground (see buildHeightField).
  function liftAt(x: number, z: number): number {
    if (!(x >= 0 && z >= 0 && x <= n && z <= n) || !onRoad(x, z)) return 0;
    const x0 = Math.min(n - 1, Math.floor(x));
    const z0 = Math.min(n - 1, Math.floor(z));
    const fx = x - x0;
    const fz = z - z0;
    const at = (cx: number, cz: number) => lift[cz * corners + cx];
    const nw = at(x0, z0);
    const ne = at(x0 + 1, z0);
    const sw = at(x0, z0 + 1);
    if (fx + fz <= 1) return nw + (ne - nw) * fx + (sw - nw) * fz;
    const se = at(x0 + 1, z0 + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  }

  function isTunnel(x: number, z: number): boolean {
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    return inside(cx, cz) && !Number.isNaN(tunnelFloor[index(cx, cz)]);
  }

  function tunnelCeilingAt(x: number, z: number): number | null {
    if (!isTunnel(x, z)) return null;
    return baseAt(x, z) + liftAt(x, z) + TUNNEL_CLEARANCE;
  }

  let range = base?.range;
  if (base && !range) {
    let min = Infinity, max = -Infinity;
    for (const y of base.cornerY) { min = Math.min(min, y); max = Math.max(max, y); }
    range = { min, max };
  }
  const flat = { min: 0, max: 0 };
  const raised: DeckGround = {
    // A flat town still needs its roads draped over the decks: any scale above 0 does that.
    scale: base?.scale || 1e-6,
    cornerY: base?.cornerY ?? new Float32Array(corners * corners),
    range: {
      min: Math.min((range ?? flat).min, minY),
      max: Math.max((range ?? flat).max, maxY),
    },
    base,
    liftAt,
    isViaductCell: (x, z) => viaductCells.has(`${x},${z}`),
    isTunnel,
    tunnelCeilingAt,
    tunnelRuns,
    tunnelCutouts,
    heightAt: (x, z) => baseAt(x, z) + liftAt(x, z),
    footprintRange: footprint => base?.footprintRange(footprint) ?? flat,
    padY: footprint => base?.padY(footprint) ?? 0,
  };
  return raised;
}
