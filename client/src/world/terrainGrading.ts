import {
  getEffectiveSize,
  isRailTrack,
  isCityWall,
  isRoad,
  isRoadDrivable,
  type Footprint,
  type HeightField,
  type PlacedBuilding,
} from '@cityzen/shared';

/** Maximum vertical earthwork adjustment (in world units) for city auto-leveling. */
export const MAX_GRADING_DELTA = 0.52;
/** Number of transition skirt cells around graded footprints. */
export const DEFAULT_SKIRT_CELLS = 2;

export interface GradingOptions {
  /** Max vertical earthwork adjustment for small terrain leveling (default MAX_GRADING_DELTA). */
  maxGradeDelta?: number;
  /** Blending skirt width in cells around graded footprints (default DEFAULT_SKIRT_CELLS). */
  skirtCells?: number;
  /**
   * Cells whose underlying natural terrain must be preserved (e.g., deep valley floors
   * under viaducts and hillsides above tunnels).
   */
  preserveTerrain?: (x: number, z: number) => boolean;
}

/**
 * Levels small terrain undulations under placed roads, rail, and building footprints
 * while blending smoothly back into the surrounding hillside over a 1–2 cell skirt.
 *
 * Water cells, tile boundary corners (so neighbouring region tiles still meet cleanly),
 * far-away undeveloped terrain, and cells marked by `preserveTerrain` (viaduct valleys
 * and tunnel hillsides) are left untouched.
 */
export function gradeCityTerrain(
  base: HeightField | null,
  buildings: readonly PlacedBuilding[],
  gridSize: number,
  isWater: (x: number, z: number) => boolean,
  options: GradingOptions = {},
): HeightField | null {
  if (!base || base.scale === 0 || buildings.length === 0) return base;

  const n = gridSize;
  const corners = n + 1;
  const maxDelta = options.maxGradeDelta ?? MAX_GRADING_DELTA;
  const skirtCells = Math.max(0, Math.floor(options.skirtCells ?? DEFAULT_SKIRT_CELLS));
  const preserve = options.preserveTerrain ?? (() => false);

  const cIdx = (cx: number, cz: number) => cz * corners + cx;
  const cellIdx = (x: number, z: number) => x * n + z;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < n && z < n;

  // Sample natural corner heights from base.
  const baseCorner = new Float32Array(corners * corners);
  for (let cz = 0; cz <= n; cz++) {
    for (let cx = 0; cx <= n; cx++) {
      baseCorner[cIdx(cx, cz)] = base.heightAt(cx, cz);
    }
  }

  // Locked corners: tile border, touching water, or touching preserved terrain (viaduct/tunnel).
  const locked = new Uint8Array(corners * corners);
  for (let cz = 0; cz <= n; cz++) {
    for (let cx = 0; cx <= n; cx++) {
      if (cx === 0 || cz === 0 || cx === n || cz === n) {
        locked[cIdx(cx, cz)] = 1;
        continue;
      }
      for (let x = cx - 1; x <= cx; x++) {
        for (let z = cz - 1; z <= cz; z++) {
          if (inside(x, z) && (isWater(x, z) || preserve(x, z))) {
            locked[cIdx(cx, cz)] = 1;
          }
        }
      }
    }
  }

  // 1. Identify gradeable road / rail cells and compute smoothed longitudinal road elevation.
  const roadCell = new Uint8Array(n * n);
  const roadY = new Float32Array(n * n);
  const roadBaseY = new Float32Array(n * n);

  for (const b of buildings) {
    if (!isRoad(b.type) && !isRoadDrivable(b.type) && !isRailTrack(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation);
    for (let x = b.position.x; x < b.position.x + w; x++) {
      for (let z = b.position.z; z < b.position.z + d; z++) {
        if (!inside(x, z) || isWater(x, z) || preserve(x, z)) continue;
        const idx = cellIdx(x, z);
        if (roadCell[idx]) continue;
        roadCell[idx] = 1;
        const mean = 0.25 * (
          baseCorner[cIdx(x, z)]
          + baseCorner[cIdx(x + 1, z)]
          + baseCorner[cIdx(x, z + 1)]
          + baseCorner[cIdx(x + 1, z + 1)]
        );
        roadY[idx] = mean;
        roadBaseY[idx] = mean;
      }
    }
  }

  // Smooth gentle longitudinal ripples along connected road/rail runs so roads follow
  // hills with realistic, gradual angles instead of choppy undulations.
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  const nextRoadY = new Float32Array(roadY);
  for (let pass = 0; pass < 6; pass++) {
    for (let x = 0; x < n; x++) {
      for (let z = 0; z < n; z++) {
        const idx = cellIdx(x, z);
        if (!roadCell[idx]) continue;
        let sum = roadY[idx] * 2;
        let weight = 2;
        for (const [dx, dz] of sides) {
          const nx = x + dx, nz = z + dz;
          if (!inside(nx, nz)) continue;
          const nIdx = cellIdx(nx, nz);
          if (!roadCell[nIdx]) continue;
          // Only smooth across gentle-to-moderate steps; don't drag across steep terrain cliffs.
          if (Math.abs(roadY[nIdx] - roadY[idx]) <= maxDelta * 1.6) {
            sum += roadY[nIdx];
            weight += 1;
          }
        }
        const smoothed = sum / weight;
        nextRoadY[idx] = Math.max(
          roadBaseY[idx] - maxDelta,
          Math.min(roadBaseY[idx] + maxDelta, smoothed),
        );
      }
    }
    roadY.set(nextRoadY);
  }

  // Accumulate target corner elevations from roads and building footprints.
  const targetSum = new Float64Array(corners * corners);
  const targetWeight = new Float64Array(corners * corners);

  // Roads: level transverse cross-slope by pulling all 4 corners of each road cell
  // toward the smoothed road elevation.
  for (let x = 0; x < n; x++) {
    for (let z = 0; z < n; z++) {
      const idx = cellIdx(x, z);
      if (!roadCell[idx]) continue;
      const y = roadY[idx];
      for (let cx = x; cx <= x + 1; cx++) {
        for (let cz = z; cz <= z + 1; cz++) {
          const ci = cIdx(cx, cz);
          if (locked[ci]) continue;
          targetSum[ci] += y * 2;
          targetWeight[ci] += 2;
        }
      }
    }
  }

  // 2. Building footprints: level small terrain relief into clean flat pads that meet adjacent roads.
  // Town walls climb the hills as they are.
  for (const b of buildings) {
    if (isRoad(b.type) || isRoadDrivable(b.type) || isRailTrack(b.type) || isCityWall(b.type)) continue;
    const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
    const x0 = Math.max(0, b.position.x);
    const z0 = Math.max(0, b.position.z);
    const x1 = Math.min(n, b.position.x + w);
    const z1 = Math.min(n, b.position.z + d);
    if (x0 >= x1 || z0 >= z1) continue;

    let touchesWaterOrPreserved = false;
    for (let x = x0; x < x1 && !touchesWaterOrPreserved; x++) {
      for (let z = z0; z < z1; z++) {
        if (isWater(x, z) || preserve(x, z)) {
          touchesWaterOrPreserved = true;
          break;
        }
      }
    }
    if (touchesWaterOrPreserved) continue;

    let minY = Infinity;
    let maxY = -Infinity;
    let sumY = 0;
    let count = 0;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const y = baseCorner[cIdx(cx, cz)];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumY += y;
        count++;
      }
    }
    if (count === 0) continue;
    // Only auto-level small-to-moderate terrain relief; steep hillsides keep natural pads.
    if (maxY - minY > maxDelta * 2.2) continue;

    const naturalMean = sumY / count;
    // Check adjacent road cells so the pad meets street driveways smoothly.
    let adjRoadSum = 0;
    let adjRoadCount = 0;
    for (let x = x0 - 1; x <= x1; x++) {
      for (let z = z0 - 1; z <= z1; z++) {
        if (x >= x0 && x < x1 && z >= z0 && z < z1) continue;
        if (!inside(x, z)) continue;
        const rIdx = cellIdx(x, z);
        if (roadCell[rIdx]) {
          adjRoadSum += roadY[rIdx];
          adjRoadCount++;
        }
      }
    }

    let padTarget = naturalMean;
    if (adjRoadCount > 0) {
      const roadMean = adjRoadSum / adjRoadCount;
      const blended = naturalMean * 0.25 + roadMean * 0.75;
      padTarget = Math.max(
        naturalMean - maxDelta * 0.85,
        Math.min(naturalMean + maxDelta * 0.85, blended),
      );
    }

    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const ci = cIdx(cx, cz);
        if (locked[ci]) continue;
        targetSum[ci] += padTarget * 2;
        targetWeight[ci] += 2;
      }
    }
  }

  // Apply direct graded targets (clamped within ±maxDelta of natural ground).
  const cornerY = new Float32Array(baseCorner);
  const graded = new Uint8Array(corners * corners);
  let anyChanged = false;
  for (let i = 0; i < corners * corners; i++) {
    if (locked[i] || targetWeight[i] === 0) continue;
    const raw = baseCorner[i];
    const desired = targetSum[i] / targetWeight[i];
    const clamped = Math.max(raw - maxDelta, Math.min(raw + maxDelta, desired));
    cornerY[i] = clamped;
    graded[i] = 1;
    if (Math.abs(clamped - raw) > 1e-6) anyChanged = true;
  }

  if (!anyChanged) return base;

  // 3. Smooth skirt blending around graded footprints back into surrounding terrain.
  if (skirtCells > 0) {
    const dist = new Int16Array(corners * corners).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < corners * corners; i++) {
      if (graded[i]) {
        dist[i] = 0;
        queue.push(i);
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const ci = queue[q];
      if (dist[ci] >= skirtCells) continue;
      const cz = Math.floor(ci / corners);
      const cx = ci - cz * corners;
      for (const [dx, dz] of sides) {
        const nx = cx + dx, nz = cz + dz;
        if (nx < 0 || nz < 0 || nx > n || nz > n) continue;
        const ni = cIdx(nx, nz);
        if (locked[ni] || dist[ni] >= 0) continue;
        dist[ni] = dist[ci] + 1;
        queue.push(ni);
      }
    }

    const tmp = new Float32Array(cornerY);
    for (let pass = 0; pass < 4; pass++) {
      for (let cz = 1; cz < n; cz++) {
        for (let cx = 1; cx < n; cx++) {
          const ci = cIdx(cx, cz);
          const d = dist[ci];
          if (d <= 0 || d > skirtCells || locked[ci]) continue;
          let sum = 0;
          let cnt = 0;
          for (const [dx, dz] of sides) {
            const ni = cIdx(cx + dx, cz + dz);
            sum += cornerY[ni];
            cnt++;
          }
          const avg = sum / cnt;
          const t = 1 - d / (skirtCells + 1);
          const blended = baseCorner[ci] * (1 - t) + avg * t;
          tmp[ci] = Math.max(
            baseCorner[ci] - maxDelta,
            Math.min(baseCorner[ci] + maxDelta, blended),
          );
        }
      }
      cornerY.set(tmp);
    }
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < cornerY.length; i++) {
    if (cornerY[i] < minY) minY = cornerY[i];
    if (cornerY[i] > maxY) maxY = cornerY[i];
  }
  const range = base.range
    ? { min: Math.min(base.range.min, minY), max: Math.max(base.range.max, maxY) }
    : { min: minY, max: maxY };

  const corner = (x: number, z: number) => cornerY[z * corners + x];
  const deltaCorner = new Float32Array(corners * corners);
  for (let i = 0; i < deltaCorner.length; i++) deltaCorner[i] = cornerY[i] - baseCorner[i];
  const deltaAt = (x: number, z: number) => deltaCorner[z * corners + x];

  function heightAt(x: number, z: number): number {
    if (x < 0 || z < 0 || x > n || z > n) return base!.heightAt(x, z);
    const x0 = Math.min(n - 1, Math.floor(x));
    const z0 = Math.min(n - 1, Math.floor(z));
    const fx = x - x0;
    const fz = z - z0;
    const nw = deltaAt(x0, z0);
    const ne = deltaAt(x0 + 1, z0);
    const sw = deltaAt(x0, z0 + 1);
    const d = fx + fz <= 1
      ? nw + (ne - nw) * fx + (sw - nw) * fz
      : (() => {
          const se = deltaAt(x0 + 1, z0 + 1);
          return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
        })();
    return base!.heightAt(x, z) + d;
  }

  function footprintRange({ x, z, w, d }: Footprint): { min: number; max: number } {
    const x0 = Math.max(0, Math.min(n, Math.floor(x)));
    const z0 = Math.max(0, Math.min(n, Math.floor(z)));
    const x1 = Math.max(x0, Math.min(n, Math.ceil(x + w)));
    const z1 = Math.max(z0, Math.min(n, Math.ceil(z + d)));
    let min = Infinity;
    let max = -Infinity;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const y = corner(cx, cz);
        if (y < min) min = y;
        if (y > max) max = y;
      }
    }
    return { min, max };
  }

  return {
    scale: base.scale,
    cornerY,
    range,
    heightAt,
    footprintRange,
    padY: footprint => footprintRange(footprint).max,
  };
}
