import {
  BuildingType,
  ROAD_ELEVATION_STEP,
  canDockBoats,
  getEffectiveSize,
  isRailTrack,
  isRoadDrivable,
  normalizeRoadElevation,
  SCULPT_SUBDIVISIONS,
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
/** Height of a deck over a pond or creek no vessel sails on (~2.4 m). */
export const LOW_DECK_HEIGHT = 0.2;
/** Cells of road on land that climb up to a water bridge deck. */
const RAMP_CELLS = 4;
/** The same for a low deck, which needs a much shorter climb. */
const LOW_RAMP_CELLS = 2;
/** Shortest trip a passing boat makes, in cells (see BoatManager.spawnBoat). */
export const MIN_BOAT_TRIP = 12;
/** How far from a dock's footprint its boats may moor, in cells. */
const DOCK_REACH = 3;
/** Cells along a bridge from one pier to the next. Ships sail between them. */
export const PIER_SPACING = 4;
/** Where the water is. */
const WATER_Y = 0;

/**
 * Valley drop below a smooth road/rail span (in world units) that triggers a
 * land viaduct instead of simple terrain grading (~8.2 m). Gentle dips stay on
 * graded, sloped ground.
 */
export const VIADUCT_DROP_THRESHOLD = 0.68;
/**
 * Minimum natural terrain slope (world units per cell) inside a valley before an
 * auto-viaduct is created (~16% grade). Gentler slopes are driven directly.
 */
export const MAX_GROUND_ROAD_GRADE = 0.16;
/** Maximum ramp grade (world units per cell) for approach ramps up to viaducts (~15%). */
export const MAX_RAMP_GRADE = 0.15;
/**
 * Hill rise above a smooth road/rail grade (in world units) that triggers a
 * hill tunnel instead of simple terrain grading (~6.0 m).
 */
export const TUNNEL_RISE_THRESHOLD = 0.50;
/** Interior tunnel vault crown clearance above the road/rail floor (~5.0 m). */
export const TUNNEL_CLEARANCE = 0.42;
export const TUNNEL_SPRING_HEIGHT = 0.24;
export const TUNNEL_WALL_INSET = 0.10;
export const TUNNEL_SHELL_THICKNESS = 0.12;

export function tunnelFloorAt(run: TunnelRun, along: number): number {
  return run.startY + (run.endY - run.startY) * (along - run.start) / run.length;
}
/** Height of the arch at a point in the bore. */
export function tunnelVaultAt(run: TunnelRun, along: number, across: number): number {
  const middle = run.across + run.width / 2;
  const radius = run.width / 2 - TUNNEL_WALL_INSET;
  const u = (across - middle) / radius;
  return tunnelFloorAt(run, along) + TUNNEL_SPRING_HEIGHT
    + (TUNNEL_CLEARANCE - TUNNEL_SPRING_HEIGHT) * Math.sqrt(Math.max(0, 1 - u * u));
}

/** Maximum longitudinal slope across an auto-detected viaduct or tunnel span. */
const MAX_SPAN_GRADE = 0.22;
/** Maximum length (in cells) of an auto-detected land viaduct span. */
const MAX_VIADUCT_SPAN_LENGTH = 14;
/** Maximum length (in cells) of an auto-detected tunnel span. */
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

/**
 * Finds which water vessels can sail on, so that only its bridges stand ship-high.
 * Boats either cross between open cells (water on all four sides) at least
 * MIN_BOAT_TRIP apart, or call at a dock. Bridges are ignored here, which can only
 * make a stretch of water look more navigable than it is, never less.
 */
function findSailableWater(
  buildings: readonly PlacedBuilding[],
  n: number,
  isWater: (x: number, z: number) => boolean,
): (x: number, z: number) => boolean {
  const nearDock = new Set<number>();
  for (const b of buildings) {
    if (!canDockBoats(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = Math.max(0, b.position.x - DOCK_REACH); x < Math.min(n, b.position.x + w + DOCK_REACH); x++) {
      for (let z = Math.max(0, b.position.z - DOCK_REACH); z < Math.min(n, b.position.z + d + DOCK_REACH); z++) {
        nearDock.add(x * n + z);
      }
    }
  }
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n;
  // Past the map's edge is open water.
  const open = (x: number, z: number) => !inside(x, z) || isWater(x, z);
  /** 0 = not visited, 1 = too small to sail, 2 = sailable. */
  const known = new Uint8Array(n * n);
  return (sx, sz) => {
    const start = sx * n + sz;
    if (known[start]) return known[start] === 2;
    const body = [start];
    known[start] = 1;
    let docked = false;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < body.length; i++) {
      const x = Math.floor(body[i] / n), z = body[i] % n;
      docked ||= nearDock.has(body[i]);
      if (open(x - 1, z) && open(x + 1, z) && open(x, z - 1) && open(x, z + 1)) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      for (const [nx, nz] of [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]) {
        if (!inside(nx, nz) || known[nx * n + nz] || !isWater(nx, nz)) continue;
        known[nx * n + nz] = 1;
        body.push(nx * n + nz);
      }
    }
    const sailable = docked || (maxX >= minX && Math.hypot(maxX - minX, maxZ - minZ) >= MIN_BOAT_TRIP);
    if (sailable) for (const i of body) known[i] = 2;
    return sailable;
  };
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
  tunnelRunAt?(x: number, z: number): TunnelRun | undefined;
  /** Ceiling y of the tunnel above (x, z) in world units, or null outside tunnels. */
  tunnelCeilingAt?(x: number, z: number): number | null;
  /** Contiguous tunnel runs for rendering portals, vaulted liners, and lights. */
  readonly tunnelRuns?: readonly TunnelRun[];
  /** Terrain cells ("x,z") whose surface triangles should be cut open at tunnel portal mouths. */
  readonly tunnelCutouts?: ReadonlySet<string>;
  /** Vertical terrain adjustment on the roads leading into tunnel mouths. */
  tunnelApproachLiftAt?(x: number, z: number): number;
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
  const dirtOnlyWay = new Uint8Array(n * n);
  const explicitElevation = new Uint8Array(n * n);
  // A wide road has a single grade across its built cross section.
  const wideRoads = new Map<number, PlacedBuilding>();

  for (const b of buildings) {
    const rail = isRailTrack(b.type);
    const road = isRoadDrivable(b.type);
    if (!rail && !road) continue;
    const elev = normalizeRoadElevation(b.elevation);
    const isDirt = b.type === BuildingType.ROAD_DIRT;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (!inside(x, z)) continue;
        const i = index(x, z);
        if (!way[i] && isDirt) dirtOnlyWay[i] = 1;
        else if (!isDirt) dirtOnlyWay[i] = 0;
        way[i] = 1;
        if (rail) railWay[i] = 1;
        if (road) {
          roadWay[i] = 1;
          if ((w === 1) !== (d === 1)) wideRoads.set(i, b);
        }
        if (elev > explicitElevation[i]) explicitElevation[i] = elev;
      }
    }
  }

  const viaductDeck = new Float32Array(n * n).fill(NaN);
  const viaductCells = new Set<string>();
  const tunnelCells = new Set<string>();
  const tunnelRuns: TunnelRun[] = [];

  // Apply explicit player-chosen road/rail elevations first (works on flat maps too).
  let hasExplicitElevation = false;
  const elevTarget = new Float32Array(n * n).fill(NaN);
  for (let x = 0; x < n; x++) {
    for (let z = 0; z < n; z++) {
      const i = index(x, z);
      const elev = explicitElevation[i];
      if (!elev || isWater(x, z)) continue;
      hasExplicitElevation = true;
      elevTarget[i] = baseAt(x + 0.5, z + 0.5) + elev * ROAD_ELEVATION_STEP;
    }
  }
  if (hasExplicitElevation) {
    // Gently smooth adjacent player-elevated cells of the same tier so overpasses
    // stay level over minor ground bumps beneath them.
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    const nextElev = new Float32Array(elevTarget);
    for (let pass = 0; pass < 4; pass++) {
      for (let x = 0; x < n; x++) {
        for (let z = 0; z < n; z++) {
          const i = index(x, z);
          if (Number.isNaN(elevTarget[i])) continue;
          let sum = elevTarget[i] * 2;
          let weight = 2;
          for (const [dx, dz] of sides) {
            const nx = x + dx, nz = z + dz;
            if (!inside(nx, nz)) continue;
            const ni = index(nx, nz);
            if (explicitElevation[ni] === explicitElevation[i] && !Number.isNaN(elevTarget[ni])) {
              sum += elevTarget[ni];
              weight += 1;
            }
          }
          const minDeck = baseAt(x + 0.5, z + 0.5) + 0.18;
          nextElev[i] = Math.max(minDeck, sum / weight);
        }
      }
      elevTarget.set(nextElev);
    }
    for (let x = 0; x < n; x++) {
      for (let z = 0; z < n; z++) {
        const i = index(x, z);
        if (Number.isNaN(elevTarget[i])) continue;
        viaductDeck[i] = elevTarget[i];
        viaductCells.add(`${x},${z}`);
      }
    }
  }

  if (!base || base.scale === 0) {
    return { way, railWay, roadWay, viaductDeck, tunnelRuns, viaductCells, tunnelCells };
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

      // 1. Detect land viaducts only over deep, steep ravines (gentle dips stay on graded sloped roads).
      let a = 0;
      while (a <= len - 3) {
        if (a > 0 && h[a - 1] - h[a] > MAX_SPAN_GRADE) {
          a++;
          continue;
        }
        let bestB = -1;
        let bestDrop = 0;
        const maxB = Math.min(len - 1, a + MAX_VIADUCT_SPAN_LENGTH + 1);
        for (let b = a + 2; b <= maxB; b++) {
          if (b < len - 1 && h[b + 1] - h[b] > MAX_SPAN_GRADE) continue;
          // Once we've found a valid span reaching the far rim, stop extending past it onto flat/falling ground.
          if (bestB !== -1 && h[b] <= h[b - 1]) break;
          const span = b - a;
          if (Math.abs(h[b] - h[a]) / span > MAX_SPAN_GRADE) continue;
          let valid = true;
          let maxDrop = 0;
          let minInterior = Infinity;
          let maxNaturalStep = 0;
          for (let k = a + 1; k < b; k++) {
            const ax = alongX ? runStart + k : fixed;
            const az = alongX ? fixed : runStart + k;
            const idx = index(ax, az);
            if (dirtOnlyWay[idx] || explicitElevation[idx] > 0) {
              valid = false;
              break;
            }
            const chord = h[a] + ((h[b] - h[a]) * (k - a)) / span;
            const drop = chord - h[k];
            if (drop < 0.04) {
              valid = false;
              break;
            }
            if (drop > maxDrop) maxDrop = drop;
            if (h[k] < minInterior) minInterior = h[k];
          }
          if (valid) {
            for (let k = a + 1; k <= b; k++) {
              const step = Math.abs(h[k] - h[k - 1]);
              if (step > maxNaturalStep) maxNaturalStep = step;
            }
          }
          const lowerBankDrop = Math.min(h[a], h[b]) - minInterior;
          if (
            valid
            && maxDrop >= VIADUCT_DROP_THRESHOLD
            && lowerBankDrop >= VIADUCT_DROP_THRESHOLD * 0.5
            && maxNaturalStep >= MAX_GROUND_ROAD_GRADE
            && maxDrop > bestDrop + 0.08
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

      // 2. Detect hill tunnels through ridges. Give all lanes of a wide road
      // the same longitudinal samples, and exclude scans across its lanes.
      const transverse = new Uint8Array(len);
      for (let k = 0; k < len; k++) {
        const along = runStart + k;
        const wide = wideRoads.get(index(alongX ? along : fixed, alongX ? fixed : along));
        if (!wide) continue;
        const { w, d } = getEffectiveSize(wide.type, wide.orientation);
        const width = alongX ? d : w;
        if (width === 1) {
          transverse[k] = 1;
          continue;
        }
        const across = alongX ? wide.position.z : wide.position.x;
        let sum = 0;
        for (let lane = across; lane < across + width; lane++) {
          sum += alongX ? baseAt(along + 0.5, lane + 0.5) : baseAt(lane + 0.5, along + 0.5);
        }
        h[k] = sum / width;
      }
      a = 0;
      while (a <= len - 3) {
        let bestB = -1;
        let bestRise = 0;
        const maxB = Math.min(len - 1, a + MAX_SPAN_LENGTH + 1);
        for (let b = a + 2; b <= maxB; b++) {
          if (transverse[a] || transverse[b]) continue;
          const axA = alongX ? runStart + a : fixed;
          const azA = alongX ? fixed : runStart + a;
          const axB = alongX ? runStart + b : fixed;
          const azB = alongX ? fixed : runStart + b;
          if (!Number.isNaN(viaductDeck[index(axA, azA)]) || !Number.isNaN(viaductDeck[index(axB, azB)])) continue;
          const span = b - a;
          if (Math.abs(h[b] - h[a]) / span > MAX_SPAN_GRADE) continue;
          let valid = true;
          let maxRise = 0;
          let maxInterior = -Infinity;
          for (let k = a + 1; k < b; k++) {
            const ax = alongX ? runStart + k : fixed;
            const az = alongX ? fixed : runStart + k;
            if (transverse[k] || !Number.isNaN(viaductDeck[index(ax, az)])) {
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

  for (const run of tunnelRuns) {
    for (let along = run.start; along < run.start + run.length; along++) {
      for (let across = run.across; across < run.across + run.width; across++) {
        tunnelCells.add(run.alongX ? `${along},${across}` : `${across},${along}`);
      }
    }
  }
  return { way, railWay, roadWay, viaductDeck, tunnelRuns, viaductCells, tunnelCells };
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
    tunnelRuns,
    viaductCells,
    tunnelCells,
  } = runElevationAnalysis(base, buildings, n, isWater);

  // Water bridge decks: road or track over water, in connected pieces that each stand at one height.
  const waterDeck = new Float32Array(n * n).fill(NaN);
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  let anyWaterBridge = false;
  const isSailable = findSailableWater(buildings, n, isWater);
  /** Cells the ramps to each deck cell are given to climb. */
  const rampCells = new Uint8Array(n * n);
  for (let sx = 0; sx < n; sx++) {
    for (let sz = 0; sz < n; sz++) {
      const start = index(sx, sz);
      if (!way[start] || !Number.isNaN(waterDeck[start]) || !isWater(sx, sz)) continue;
      anyWaterBridge = true;
      const cells = [[sx, sz]];
      waterDeck[start] = 0;
      // As high as the banks it leaves from, and never lower than any ships there need.
      const sailable = isSailable(sx, sz);
      let top = WATER_Y + (sailable ? DECK_HEIGHT : LOW_DECK_HEIGHT);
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
      for (const [x, z] of cells) {
        waterDeck[index(x, z)] = top;
        rampCells[index(x, z)] = sailable ? RAMP_CELLS : LOW_RAMP_CELLS;
      }
    }
  }

  const anyViaduct = viaductCells.size > 0;
  const anyTunnel = tunnelCells.size > 0;
  if (!anyWaterBridge && !anyViaduct && !anyTunnel) return base;

  // Ramps: the roads and track on land nearest a water bridge deck climb to it.
  // High and low decks are walked separately, so where their ramps meet the higher one wins.
  const ramp = new Float32Array(n * n);
  const onRamp = new Uint8Array(n * n);
  for (const cellsUp of [RAMP_CELLS, LOW_RAMP_CELLS]) {
    const reach = new Float32Array(n * n);
    const distance = new Int16Array(n * n).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < n * n; i++) {
      if (Number.isNaN(waterDeck[i])) continue;
      distance[i] = 0;
      reach[i] = waterDeck[i];
      if (rampCells[i] === cellsUp) queue.push(i);
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      const x = Math.floor(i / n), z = i % n;
      if (distance[i] >= cellsUp) continue;
      for (const [dx, dz] of sides) {
        const nx = x + dx, nz = z + dz;
        if (!inside(nx, nz)) continue;
        const j = index(nx, nz);
        if (!way[j] || distance[j] >= 0) continue;
        distance[j] = distance[i] + 1;
        reach[j] = reach[i];
        const up = Math.max(0, reach[j] - baseAt(nx + 0.5, nz + 0.5)) * (1 - distance[j] / (cellsUp + 1));
        ramp[j] = Math.max(ramp[j], up);
        onRamp[j] = 1;
        queue.push(j);
      }
    }
  }

  // Ramps from land viaducts & player-elevated roads: smoothly taper down to connected
  // ground roads at <= MAX_RAMP_GRADE instead of dropping off a steep 1-cell cliff.
  if (anyViaduct) {
    const viaductRampCells = new Uint8Array(n * n);
    const activeBuckets = new Set<number>();
    for (let x = 0; x < n; x++) {
      for (let z = 0; z < n; z++) {
        const i = index(x, z);
        if (Number.isNaN(viaductDeck[i]) || !Number.isNaN(waterDeck[i])) continue;
        const liftHere = viaductDeck[i] - baseAt(x + 0.5, z + 0.5);
        if (liftHere <= 0.14) continue;
        const cellsUp = Math.max(2, Math.min(8, Math.ceil(liftHere / MAX_RAMP_GRADE)));
        viaductRampCells[i] = cellsUp;
        activeBuckets.add(cellsUp);
      }
    }
    for (const cellsUp of activeBuckets) {
      const reach = new Float32Array(n * n);
      const distance = new Int16Array(n * n).fill(-1);
      const queue: number[] = [];
      for (let i = 0; i < n * n; i++) {
        if (viaductRampCells[i] !== cellsUp) continue;
        distance[i] = 0;
        reach[i] = viaductDeck[i];
        queue.push(i);
      }
      for (let q = 0; q < queue.length; q++) {
        const i = queue[q];
        const x = Math.floor(i / n), z = i % n;
        if (distance[i] >= cellsUp) continue;
        for (const [dx, dz] of sides) {
          const nx = x + dx, nz = z + dz;
          if (!inside(nx, nz)) continue;
          const j = index(nx, nz);
          if (!way[j] || distance[j] >= 0 || !Number.isNaN(waterDeck[j]) || !Number.isNaN(viaductDeck[j])) continue;
          if (tunnelCells.has(`${nx},${nz}`)) continue;
          distance[j] = distance[i] + 1;
          reach[j] = reach[i];
          const up = Math.max(0, reach[j] - baseAt(nx + 0.5, nz + 0.5)) * (1 - distance[j] / (cellsUp + 1));
          if (up > 0.005) {
            ramp[j] = Math.max(ramp[j], up);
            onRamp[j] = 1;
            queue.push(j);
          }
        }
      }
    }
  }

  const tunnelCutouts = new Set<string>();
  const tunnelByCell = new Map<number, TunnelRun>();
  const corners = n + 1;
  const subdivisions = SCULPT_SUBDIVISIONS;
  const portalCorners = n * subdivisions + 1;
  const portalLift = anyTunnel ? new Float32Array(portalCorners * portalCorners) : null;
  const lift = new Float32Array(corners * corners);
  let maxY = -Infinity;
  let minY = Infinity;
  for (const run of tunnelRuns) {
    const end = run.start + run.length;
    minY = Math.min(minY, run.startY, run.endY);
    maxY = Math.max(maxY, run.startY, run.endY);
    for (const along of [run.start, end]) {
      for (let across = run.across * subdivisions; across <= (run.across + run.width) * subdivisions; across++) {
        const sx = run.alongX ? along * subdivisions : across;
        const sz = run.alongX ? across : along * subdivisions;
        // Fade the portal edge into the next approach cell on the sculpt lattice.
        const delta = tunnelFloorAt(run, along) - baseAt(sx / subdivisions, sz / subdivisions);
        const step = run.alongX ? 1 : portalCorners;
        const outward = along === run.start ? -1 : 1;
        for (let k = 0; k < subdivisions; k++) {
          portalLift![sz * portalCorners + sx + outward * k * step] = delta * (1 - k / subdivisions);
        }
      }
    }
    for (let along = run.start; along < end; along++) {
      for (let across = run.across; across < run.across + run.width; across++) {
        const x = run.alongX ? along : across;
        const z = run.alongX ? across : along;
        tunnelByCell.set(index(x, z), run);
        // Check the actual rendered terrain lattice, including sub-cell sculpting.
        let cut = along === run.start || along === end - 1;
        for (let dz = 0; !cut && dz <= SCULPT_SUBDIVISIONS; dz++) {
          for (let dx = 0; dx <= SCULPT_SUBDIVISIONS; dx++) {
            const px = x + dx / SCULPT_SUBDIVISIONS;
            const pz = z + dz / SCULPT_SUBDIVISIONS;
            const roof = tunnelFloorAt(run, run.alongX ? px : pz) + TUNNEL_CLEARANCE + TUNNEL_SHELL_THICKNESS;
            if (baseAt(px, pz) < roof) {
              cut = true;
              break;
            }
          }
        }
        if (cut) tunnelCutouts.add(`${x},${z}`);
      }
    }
  }

  // Water bridge, viaduct and ramp lifts are interpolated at road corners.
  for (let cx = 0; cx <= n; cx++) {
    for (let cz = 0; cz <= n; cz++) {
      const ground = baseAt(cx, cz);
      let up = 0;
      let hasPositive = false;
      let viaductSum = 0;
      let viaductCount = 0;
      for (let x = cx - 1; x <= cx; x++) {
        for (let z = cz - 1; z <= cz; z++) {
          if (!inside(x, z)) continue;
          const i = index(x, z);
          if (!Number.isNaN(waterDeck[i])) {
            up = Math.max(up, waterDeck[i] - ground);
            hasPositive = true;
          } else if (!Number.isNaN(viaductDeck[i])) {
            viaductSum += viaductDeck[i];
            viaductCount++;
          } else if (onRamp[i]) {
            up = Math.max(up, ramp[i]);
            hasPositive = true;
          }
        }
      }
      if (viaductCount > 0) {
        up = Math.max(up, viaductSum / viaductCount - ground);
        hasPositive = true;
      }
      const delta = hasPositive ? up : 0;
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
  function interpolate(values: Float32Array, x: number, z: number, divisions = 1): number {
    if (!(x >= 0 && z >= 0 && x <= n && z <= n)) return 0;
    const edge = n * divisions;
    const x0 = Math.min(edge - 1, Math.floor(x * divisions));
    const z0 = Math.min(edge - 1, Math.floor(z * divisions));
    const fx = x * divisions - x0;
    const fz = z * divisions - z0;
    const at = (cx: number, cz: number) => values[cz * (edge + 1) + cx];
    const nw = at(x0, z0);
    const ne = at(x0 + 1, z0);
    const sw = at(x0, z0 + 1);
    if (fx + fz <= 1) return nw + (ne - nw) * fx + (sw - nw) * fz;
    const se = at(x0 + 1, z0 + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  }

  function tunnelRunAt(x: number, z: number): TunnelRun | undefined {
    const cx = Math.floor(x), cz = Math.floor(z);
    return inside(cx, cz) ? tunnelByCell.get(index(cx, cz)) : undefined;
  }

  function tunnelApproachLiftAt(x: number, z: number): number {
    return portalLift ? interpolate(portalLift, x, z, subdivisions) : 0;
  }

  function liftAt(x: number, z: number): number {
    // Road geometry also samples the far edge of a cell, so include both
    // sides of a grid line when looking up a bore.
    const run = tunnelRunAt(x, z)
      ?? (x === Math.floor(x) ? tunnelRunAt(x - 0.5, z) : undefined)
      ?? (z === Math.floor(z) ? tunnelRunAt(x, z - 0.5) : undefined)
      ?? (x === Math.floor(x) && z === Math.floor(z) ? tunnelRunAt(x - 0.5, z - 0.5) : undefined);
    if (run) return tunnelFloorAt(run, run.alongX ? x : z) - baseAt(x, z);
    return (onRoad(x, z) ? interpolate(lift, x, z) : 0) + tunnelApproachLiftAt(x, z);
  }

  function tunnelCeilingAt(x: number, z: number): number | null {
    const run = tunnelRunAt(x, z);
    if (!run) return null;
    return tunnelVaultAt(run, run.alongX ? x : z, run.alongX ? z : x);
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
    isTunnel: (x, z) => !!tunnelRunAt(x, z),
    tunnelRunAt,
    tunnelCeilingAt,
    tunnelRuns,
    tunnelCutouts,
    tunnelApproachLiftAt: anyTunnel ? tunnelApproachLiftAt : undefined,
    heightAt: (x, z) => baseAt(x, z) + liftAt(x, z),
    footprintRange: footprint => base?.footprintRange(footprint) ?? flat,
    padY: footprint => base?.padY(footprint) ?? 0,
  };
  return raised;
}
