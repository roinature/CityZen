import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, type HeightField } from '@cityzen/shared';

const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;

/**
 * How far a neighbouring tile's ground sits from its field: just below the
 * town on screen, so the two never fight where they meet.
 */
export const REGION_GROUND_LIFT = -0.02;

/**
 * One raised tile of the ground on screen, `dx`/`dz` tiles from the town on
 * screen (0, 0), its surface `lift` above its field.
 */
export interface GroundTile {
  dx: number;
  dz: number;
  field: HeightField;
  lift: number;
}

/** Height of a tile's surface at a point on it, in its own coordinates. */
const surface = (tile: GroundTile, x: number, z: number) => tile.field.heightAt(x / CELL_SIZE, z / CELL_SIZE) + tile.lift;

/**
 * The four edges of a tile, each walked so that the wall below it faces away
 * from the tile: north east-wards, east south-wards, south west-wards, west north-wards.
 */
const SIDES = [
  { dx: 0, dz: -1, at: (t: number) => [t, 0] },
  { dx: 1, dz: 0, at: (t: number) => [SIZE, t] },
  { dx: 0, dz: 1, at: (t: number) => [SIZE - t, SIZE] },
  { dx: -1, dz: 0, at: (t: number) => [0, SIZE - t] },
] as const;

/** The lowest point of the raised ground, sampled at every cell corner. */
export function lowestPoint(tiles: readonly GroundTile[]): number {
  let lowest = Infinity;
  for (const tile of tiles) {
    for (let z = 0; z <= DEFAULT_GRID_SIZE; z++) {
      for (let x = 0; x <= DEFAULT_GRID_SIZE; x++) lowest = Math.min(lowest, surface(tile, x * CELL_SIZE, z * CELL_SIZE));
    }
  }
  return lowest;
}

/**
 * The wall of earth around the raised ground, from its outer edge down to
 * `bottom`: every tile edge with no raised tile beyond it, so the tiles read as
 * one diorama and none stands on a wall of its own.
 */
export function outerWallGeometry(tiles: readonly GroundTile[], bottom: number): THREE.BufferGeometry {
  const has = new Set(tiles.map(tile => `${tile.dx},${tile.dz}`));
  const positions: number[] = [];
  const indices: number[] = [];
  for (const tile of tiles) {
    for (const side of SIDES) {
      if (has.has(`${tile.dx + side.dx},${tile.dz + side.dz}`)) continue;
      const first = positions.length / 3;
      for (let i = 0; i <= DEFAULT_GRID_SIZE; i++) {
        const [x, z] = side.at(i * CELL_SIZE);
        const wx = x + tile.dx * SIZE;
        const wz = z + tile.dz * SIZE;
        positions.push(wx, surface(tile, x, z), wz, wx, bottom, wz);
        if (i === 0) continue;
        const a = first + (i - 1) * 2;
        const b = a + 2;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Steepest slope of the entrance road where it ramps off the raised ground. */
const RAMP_GRADE = 0.12;

/**
 * Height of the entrance road, which runs south from the town's southern edge
 * (z = SIZE): over the raised tiles south of the town, on their ground, then
 * down a ramp from the last one's edge to the countryside at `base`.
 * The ramp ends by `endZ`, where the road does. With `beyond`, the height of
 * the ground past the tiles, the road follows that instead of the ramp.
 */
export function entranceProfile(
  tiles: readonly GroundTile[],
  entranceX: number,
  base: number,
  endZ: number,
  beyond?: (x: number, z: number) => number,
): (x: number, z: number) => number {
  const south = new Map<number, GroundTile>();
  for (const tile of tiles) if (tile.dx === 0) south.set(tile.dz, tile);
  let last = 0;
  while (south.has(last + 1)) last++;
  const edge = south.get(last);
  const edgeZ = (last + 1) * SIZE;
  // The town's own field without a home tile among `tiles` is flat at 0.
  const edgeAt = (x: number) => (edge ? edge.field.heightAt(x / CELL_SIZE, DEFAULT_GRID_SIZE) : 0);
  const ramp = Math.min(endZ - edgeZ, Math.max(3 * CELL_SIZE, Math.abs(edgeAt(entranceX) - base) / RAMP_GRADE));
  return (x, z) => {
    if (z < edgeZ) {
      const dz = Math.max(1, Math.floor(z / SIZE));
      const tile = south.get(dz);
      return tile ? tile.field.heightAt(x / CELL_SIZE, (z - dz * SIZE) / CELL_SIZE) : 0;
    }
    if (beyond) return beyond(x, z);
    const t = Math.min(1, (z - edgeZ) / ramp);
    const s = t * t * (3 - 2 * t);
    return edgeAt(x) * (1 - s) + base * s;
  };
}

/** Distances from the region's edge, in cells, of the rings of the ground beyond it. */
const APRON_RINGS = [0, 1, 3, 6, 10, 16, 25, 40, 60, 90, 130, 180, 240, 320, 700, 2000];
/** How far the ground beyond the region runs before it is level with the horizon; it runs on level, out past the fog. */
const APRON_REACH = 320;
/** Directions in the fan around each corner of the region. */
const CORNER_STEPS = 8;

/**
 * The ground beyond the raised tiles, which must cover a rectangle (the
 * region): from the tiles' edge it eases out to `horizon`, one level all round.
 */
export interface Apron {
  /** The level the ground settles to: the mean height of the tiles' outer edge. */
  horizon: number;
  /** Height of the ground at a point outside the tiles, as the mesh draws it along a straight edge. */
  heightAt(x: number, z: number): number;
  /**
   * The mesh, coloured from `edgeColour` (the land at a point on the tiles'
   * edge) out to `farColour`. With `snow`, the land is white only near
   * the tiles and where it is still that high, so snow on the edge doesn't run on down to the plain.
   */
  geometry(edgeColour?: (x: number, z: number) => THREE.Color | undefined, farColour?: THREE.Color, snow?: ApronSnow): THREE.BufferGeometry;
}

export interface ApronSnow {
  /** World y of the snow line. */
  from: number;
  colour: THREE.Color;
}

/** World units over which snow gives way to bare land, about its line. */
const SNOW_EDGE = 2;
/** Cells from the tiles' edge over which the land goes from the edge's own snow to snow by height. */
const SNOW_BLEND = 10;
/** Cells out from the tiles by which no snow is left: that land is too smooth to look like peaks. */
const SNOW_REACH = 45;

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** How far along the edge the land is blurred, per cell out from it, so its hills soften into the distance. */
const APRON_BLUR = 0.5;

/** A circular moving average of `values` (`width` numbers per point), `radius` points each way. */
function blurLoop(values: Float64Array, width: number, radius: number): Float64Array {
  const count = values.length / width;
  if (radius < 1) return values;
  const r = Math.min(radius, Math.floor((count - 1) / 2));
  const prefix = new Float64Array((count * 3 + 1) * width);
  for (let i = 0; i < count * 3; i++) {
    for (let c = 0; c < width; c++) prefix[(i + 1) * width + c] = prefix[i * width + c] + values[(i % count) * width + c];
  }
  const out = new Float64Array(values.length);
  for (let i = 0; i < count; i++) {
    const from = i + count - r;
    const to = i + count + r + 1;
    for (let c = 0; c < width; c++) out[i * width + c] = (prefix[to * width + c] - prefix[from * width + c]) / (2 * r + 1);
  }
  return out;
}

export function regionApron(tiles: readonly GroundTile[]): Apron {
  const byKey = new Map(tiles.map(tile => [`${tile.dx},${tile.dz}`, tile]));
  const dxs = tiles.map(tile => tile.dx);
  const dzs = tiles.map(tile => tile.dz);
  const [minDx, maxDx, minDz, maxDz] = [Math.min(...dxs), Math.max(...dxs), Math.min(...dzs), Math.max(...dzs)];
  const x0 = minDx * SIZE;
  const x1 = (maxDx + 1) * SIZE;
  const z0 = minDz * SIZE;
  const z1 = (maxDz + 1) * SIZE;

  /** The tiles' surface at a point on their outer edge. */
  const edgeAt = (x: number, z: number) => {
    const dx = Math.min(maxDx, Math.max(minDx, Math.floor(x / SIZE)));
    const dz = Math.min(maxDz, Math.max(minDz, Math.floor(z / SIZE)));
    const tile = byKey.get(`${dx},${dz}`);
    return tile ? surface(tile, x - dx * SIZE, z - dz * SIZE) : 0;
  };

  // The outline, walked as SIDES do, each point with the direction the ground
  // runs out in: a fan at each corner, turning from the previous side's
  // outward direction to this one's, then one point per cell along the side.
  const sources: { x: number; z: number; nx: number; nz: number }[] = [];
  const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  /** Index of each side's first point, at its starting corner, facing straight out. */
  const sideStart: number[] = [];
  for (let side = 0; side < 4; side++) {
    const [cx, cz] = corners[side];
    const [ex, ez] = corners[(side + 1) % 4];
    for (let j = 0; j <= CORNER_STEPS; j++) {
      const angle = Math.PI + (side + j / CORNER_STEPS) * Math.PI / 2;
      sources.push({ x: cx, z: cz, nx: Math.cos(angle), nz: Math.sin(angle) });
    }
    sideStart.push(sources.length - 1);
    const length = Math.hypot(ex - cx, ez - cz);
    const angle = Math.PI + (side + 1) * Math.PI / 2;
    for (let t = CELL_SIZE; t < length; t += CELL_SIZE) {
      sources.push({ x: cx + ((ex - cx) * t) / length, z: cz + ((ez - cz) * t) / length, nx: Math.cos(angle), nz: Math.sin(angle) });
    }
  }
  const edgeY = Float64Array.from(sources, source => edgeAt(source.x, source.z));
  const horizon = edgeY.reduce((sum, y) => sum + y, 0) / edgeY.length;
  /** Each ring's heights: the edge blurred along itself, then eased towards the horizon. */
  const ringHeights = APRON_RINGS.map(d => {
    const blurred = blurLoop(edgeY, 1, Math.round((d * APRON_BLUR) / CELL_SIZE));
    const s = smoothstep(d / APRON_REACH);
    return blurred.map(y => y + (horizon - y) * s);
  });

  /** Height of ring `ring` at a fractional index along the outline. */
  const along = (ring: number, index: number) => {
    const heights = ringHeights[ring];
    const i = Math.floor(index);
    const t = index - i;
    return heights[i % sources.length] * (1 - t) + heights[(i + 1) % sources.length] * t;
  };

  /** Where a point beyond the tiles maps onto the outline: its index there, and how far out it is. */
  const project = (x: number, z: number) => {
    const cx = Math.min(x1, Math.max(x0, x));
    const cz = Math.min(z1, Math.max(z0, z));
    const distance = Math.hypot(x - cx, z - cz);
    const outX = x < x0 ? -1 : x > x1 ? 1 : 0;
    const outZ = z < z0 ? -1 : z > z1 ? 1 : 0;
    if (outX && outZ) {
      // Beyond a corner: the fan direction nearest the point's.
      const corner = outZ < 0 ? (outX < 0 ? 0 : 1) : (outX > 0 ? 2 : 3);
      let turn = Math.atan2(z - cz, x - cx) - (Math.PI + corner * Math.PI / 2);
      turn = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      return { index: sideStart[corner] - CORNER_STEPS + Math.round((turn / (Math.PI / 2)) * CORNER_STEPS), distance };
    }
    // Along a side: north runs east, east south, south west, west north. A point
    // on the edge (or inside) belongs to the side nearest it.
    const near = [cz - z0, x1 - cx, z1 - cz, cx - x0];
    const side = outZ < 0 ? 0 : outX > 0 ? 1 : outZ > 0 ? 2 : outX < 0 ? 3 : near.indexOf(Math.min(...near));
    const t = [cx - x0, cz - z0, x1 - cx, z1 - cz][side];
    const length = side % 2 === 0 ? x1 - x0 : z1 - z0;
    if (t >= length) return { index: sideStart[(side + 1) % 4] - CORNER_STEPS, distance };
    return { index: sideStart[side] + t / CELL_SIZE, distance };
  };

  return {
    horizon,
    heightAt(x, z) {
      const { index, distance } = project(x, z);
      if (distance >= APRON_RINGS[APRON_RINGS.length - 1]) return horizon;
      let ring = 0;
      while (APRON_RINGS[ring + 1] <= distance) ring++;
      const t = (distance - APRON_RINGS[ring]) / (APRON_RINGS[ring + 1] - APRON_RINGS[ring]);
      return along(ring, index) * (1 - t) + along(ring + 1, index) * t;
    },
    geometry(edgeColour, farColour, snow) {
      const rings = APRON_RINGS.length;
      const edgeColours = new Float64Array(sources.length * 3);
      const fallback = farColour ?? new THREE.Color(0x8fa46f);
      sources.forEach((source, i) => {
        const near = edgeColour?.(source.x, source.z) ?? fallback;
        edgeColours.set([near.r, near.g, near.b], i * 3);
      });
      // Far off, the land fades to its own mean colour unless told otherwise: that of its bare land, if any is.
      const isBare = (i: number) => !snow || edgeY[i] < snow.from - SNOW_EDGE;
      const bareCount = sources.filter((_, i) => isBare(i)).length;
      const mean = new THREE.Color(...[0, 1, 2].map(c => {
        let sum = 0;
        sources.forEach((_, i) => { if (!bareCount || isBare(i)) sum += edgeColours[i * 3 + c]; });
        return sum / (bareCount || sources.length);
      }));
      const far = farColour ?? mean;
      const bareColours = snow ? edgeColours.slice() : null;
      if (bareColours) sources.forEach((_, i) => { if (!isBare(i)) bareColours.set([mean.r, mean.g, mean.b], i * 3); });
      const positions = new Float32Array(sources.length * rings * 3);
      const colours = new Float32Array(sources.length * rings * 3);
      APRON_RINGS.forEach((d, ring) => {
        const blurred = blurLoop(edgeColours, 3, Math.round((d * APRON_BLUR) / CELL_SIZE));
        const bare = bareColours && blurLoop(bareColours, 3, Math.round((d * APRON_BLUR) / CELL_SIZE));
        const s = smoothstep(d / APRON_REACH);
        sources.forEach((source, i) => {
          const at = (i * rings + ring) * 3;
          positions.set([source.x + source.nx * d, ringHeights[ring][i], source.z + source.nz * d], at);
          colours.set([
            blurred[i * 3] + (far.r - blurred[i * 3]) * s,
            blurred[i * 3 + 1] + (far.g - blurred[i * 3 + 1]) * s,
            blurred[i * 3 + 2] + (far.b - blurred[i * 3 + 2]) * s,
          ], at);
          if (!snow || !bare) return;
          const white = smoothstep((ringHeights[ring][i] - snow.from) / (2 * SNOW_EDGE) + 0.5)
            * (1 - smoothstep(d / (SNOW_REACH * CELL_SIZE)));
          const byHeight = smoothstep(d / (SNOW_BLEND * CELL_SIZE));
          [far.r, far.g, far.b].forEach((end, c) => {
            const land = bare[i * 3 + c] + (end - bare[i * 3 + c]) * s;
            const lying = land + ([snow.colour.r, snow.colour.g, snow.colour.b][c] - land) * white;
            colours[at + c] += (lying - colours[at + c]) * byHeight;
          });
        });
      });
      const indices: number[] = [];
      for (let i = 0; i < sources.length; i++) {
        const a = i * rings;
        const b = ((i + 1) % sources.length) * rings;
        for (let ring = 0; ring < rings - 1; ring++) {
          indices.push(a + ring, b + ring, a + ring + 1, b + ring, b + ring + 1, a + ring + 1);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      return geometry;
    },
  };
}

/**
 * The town's ground reaching past its plot: its own field on the plot, each
 * neighbouring tile's on that tile, and the ground beyond the region past it,
 * in the town's cells. So things off the plot (the camera, explorers, rings
 * and picks on the land next door) stand on the land drawn there rather than
 * on the plot's edge carried outward.
 */
export function extendField(home: HeightField, tiles: readonly GroundTile[], apron: Apron): HeightField {
  const n = DEFAULT_GRID_SIZE;
  const byKey = new Map(tiles.filter(tile => tile.dx || tile.dz).map(tile => [`${tile.dx},${tile.dz}`, tile]));
  let min = apron.horizon;
  let max = apron.horizon;
  for (const field of [home, ...[...byKey.values()].map(tile => tile.field)]) {
    for (const y of field.cornerY) {
      if (y < min) min = y;
      if (y > max) max = y;
    }
  }
  return {
    scale: home.scale,
    cornerY: home.cornerY,
    range: { min, max },
    footprintRange: footprint => home.footprintRange(footprint),
    padY: footprint => home.padY(footprint),
    heightAt(x, z) {
      if (x >= 0 && x <= n && z >= 0 && z <= n) return home.heightAt(x, z);
      const dx = Math.floor(x / n);
      const dz = Math.floor(z / n);
      const tile = byKey.get(`${dx},${dz}`);
      if (tile) return tile.field.heightAt(x - dx * n, z - dz * n);
      // The apron is drawn level with the neighbouring tiles' ground, just below their fields.
      return apron.heightAt(x * CELL_SIZE, z * CELL_SIZE) - REGION_GROUND_LIFT;
    },
  };
}
