import * as THREE from 'three';
import {
  DEFAULT_GRID_SIZE, REGION_RADIUS, REGION_SIZE, hasSiteRegion, isHomeTile, terrainCell, type Grid, type SiteId, type TilePosition,
} from '@cityzen/shared';
import { landClimate, landGround, snowElevation } from './landClimate.js';
import { TREELINE, iceFloe, landNoise, siteSeed, woodCover } from './countryTrees.js';

const N = DEFAULT_GRID_SIZE;
/** Pixels across one cell, so a shoreline curves between cells instead of smearing over them. */
const PER_CELL = 4;
export const LAND_MAP_SIZE = N * PER_CELL;
/** Cells read beyond each edge of the tile, so its paint runs on into the next one's. */
const PAD = 2;
const WIDE = N + 2 * PAD;
/** Cells from the shore over which a lagoon deepens into open sea, and its colour over sand and over reef. */
const LAGOON_REACH = { from: 4, to: 17 };
const LAGOON_SAND: readonly [number, number, number] = [104, 205, 196];
const LAGOON_REEF: readonly [number, number, number] = [44, 142, 146];

type RGB = readonly [number, number, number];

const ease = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const shores = new Map<string, Float32Array>();

/** Cells from each cell of a region to its nearest land, row by row; kept for each site. Its region must have loaded. */
function shoreDistances(siteId: SiteId): Float32Array {
  let out = shores.get(siteId);
  if (out) return out;
  out = new Float32Array(REGION_SIZE * REGION_SIZE);
  const from = -REGION_RADIUS * N;
  for (let z = 0; z < REGION_SIZE; z++) for (let x = 0; x < REGION_SIZE; x++) {
    out[z * REGION_SIZE + x] = terrainCell(siteId, from + x, from + z).water ? 1e6 : 0;
  }
  // Two sweeps, each carrying distances on from the cells already passed.
  for (const step of [1, -1]) {
    for (let j = 0; j < REGION_SIZE; j++) for (let i = 0; i < REGION_SIZE; i++) {
      const x = step > 0 ? i : REGION_SIZE - 1 - i, z = step > 0 ? j : REGION_SIZE - 1 - j;
      const at = z * REGION_SIZE + x;
      for (const [dx, dz, length] of [[-1, 0, 1], [0, -1, 1], [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2]]) {
        const nx = x + dx * step, nz = z + dz * step;
        if (nx < 0 || nz < 0 || nx >= REGION_SIZE || nz >= REGION_SIZE) continue;
        out[at] = Math.min(out[at], out[nz * REGION_SIZE + nx] + length);
      }
    }
  }
  shores.set(siteId, out);
  return out;
}

/**
 * One tile's ground seen from above, as sRGB pixels from its north-west corner, in
 * the colours of the land's climate: meadow in several greens, the dark floor of the woods (where Woods grows
 * trees), bare rock on steep slopes, snow above its snow line and a beach along the sea. `grid`'s own
 * terrain, levelled by roads, decides what is water or steep, as in
 * drawSiteMap. A tile whose region hasn't loaded yet is drawn flat.
 */
export function landPixels(siteId: SiteId, grid?: Grid, tile?: TilePosition, waterMaskOverride?: Uint8Array): Uint8Array {
  const x0 = (tile?.tx ?? 0) * N;
  const z0 = (tile?.tz ?? 0) * N;
  const region = hasSiteRegion(siteId);
  const known = isHomeTile(tile) || region;
  const water = new Float32Array(WIDE * WIDE);
  const steep = new Float32Array(WIDE * WIDE);
  const light = new Float32Array(WIDE * WIDE);
  const snowFrom = snowElevation(siteId);
  const shore = landClimate().lagoon && region ? shoreDistances(siteId) : null;
  const offshore = new Float32Array(WIDE * WIDE);
  const height = snowFrom < Infinity && known ? new Float32Array(WIDE * WIDE) : null;
  for (let j = 0; j < WIDE; j++) {
    for (let i = 0; i < WIDE; i++) {
      const at = j * WIDE + i;
      const x = region ? i - PAD : Math.min(N - 1, Math.max(0, i - PAD));
      const z = region ? j - PAD : Math.min(N - 1, Math.max(0, j - PAD));
      const cell = known
        ? terrainCell(siteId, x0 + x, z0 + z)
        : { elevation: 0, east: 0, south: 0, water: false, steep: false };
      if (height) height[at] = cell.elevation;
      if (shore) {
        const edge = REGION_SIZE - 1;
        const rx = Math.min(edge, Math.max(0, x0 + x + REGION_RADIUS * N)), rz = Math.min(edge, Math.max(0, z0 + z + REGION_RADIUS * N));
        offshore[at] = Math.min(LAGOON_REACH.to * 2, shore[rz * REGION_SIZE + rx]);
      }
      const own = grid?.[x]?.[z];
      const inTile = x >= 0 && x < N && z >= 0 && z < N;
      const overrideWater = waterMaskOverride && inTile ? waterMaskOverride[z * N + x] === 1 : undefined;
      water[at] = (overrideWater !== undefined ? overrideWater : own ? own.terrain === 'water' : cell.water) ? 1 : 0;
      steep[at] = (own ? own.terrain === 'steep' : cell.steep) ? 1 : 0;
      // The sun lights the raised ground itself; this only helps the shape of the land read.
      light[at] = Math.max(-0.2, Math.min(0.16, (cell.east + cell.south) * 0.35));
    }
  }
  /** A cell value between cell centres, at a point in the tile's cells. */
  const between = (values: Float32Array, x: number, z: number) => {
    const gx = Math.min(WIDE - 1.001, Math.max(0, x + PAD - 0.5));
    const gz = Math.min(WIDE - 1.001, Math.max(0, z + PAD - 0.5));
    const ix = Math.floor(gx), iz = Math.floor(gz);
    const fx = gx - ix, fz = gz - iz;
    const at = iz * WIDE + ix;
    return (values[at] * (1 - fx) + values[at + 1] * fx) * (1 - fz)
      + (values[at + WIDE] * (1 - fx) + values[at + WIDE + 1] * fx) * fz;
  };

  const seed = siteSeed(siteId);
  const ground = landGround();
  const { seaIce, lagoon } = landClimate();
  const pixels = new Uint8Array(LAND_MAP_SIZE * LAND_MAP_SIZE * 4);
  let r = 0, g = 0, b = 0;
  const blend = (to: RGB, amount: number) => {
    r += (to[0] - r) * amount;
    g += (to[1] - g) * amount;
    b += (to[2] - b) * amount;
  };
  for (let pz = 0; pz < LAND_MAP_SIZE; pz++) {
    for (let px = 0; px < LAND_MAP_SIZE; px++) {
      const x = (px + 0.5) / PER_CELL;
      const z = (pz + 0.5) / PER_CELL;
      const ax = x0 + x, az = z0 + z;
      const broad = landNoise(seed + 3, ax, az, 21);
      const fine = landNoise(seed + 4, ax, az, 2.3);
      [r, g, b] = ground.meadow;
      blend(ground.lush, ease(0.4, 0.8, broad));
      blend(ground.dry, ease(0.55, 0.15, broad) * 0.6);
      const slope = between(steep, x, z);
      const above = height ? between(height, x, z) - snowFrom : -Infinity;
      blend(ground.forestFloor, woodCover(siteId, ax, az, slope > 0.5) * (1 - ease(-TREELINE, 0, above)) * 0.8);
      blend(ground.rock, ease(0.35, 0.95, slope * (0.65 + fine * 0.6)) * 0.6);
      // A ragged edge, and cliffs too steep to hold snow, fewer of them bare the higher they are.
      if (height) {
        const ragged = above + (broad - 0.5) * 160 + (fine - 0.5) * 110;
        const bare = slope * (0.25 + fine * 0.5) * (1 - ease(100, 600, above) * 0.8);
        blend(ground.snow, ease(-40, 90, ragged) * (1 - bare));
      }
      const sea = between(water, x, z);
      blend(ground.sand, ease(0.12, 0.4, sea + (fine - 0.5) * 0.16));
      blend(ground.sea, ease(0.46, 0.6, sea));
      if (lagoon && sea > 0.12) {
        const reef = landNoise(seed + 6, ax, az, 4.5) * 0.7 + fine * 0.3;
        const shallow = lagoon * ease(0.46, 0.6, sea) * ease(LAGOON_REACH.to, LAGOON_REACH.from, between(offshore, x, z) + (broad - 0.5) * 12);
        blend(LAGOON_SAND, shallow * 0.85);
        blend(LAGOON_REEF, shallow * ease(0.55, 0.72, reef) * 0.75);
      }
      if (seaIce && sea > 0.5) blend(ground.snow, iceFloe(seed + 9, ax, az, seaIce) * ease(0.5, 0.62, sea) * 0.92);
      const shade = 1 + (1 - sea) * (between(light, x, z) + (fine - 0.5) * 0.12);
      const at = (pz * LAND_MAP_SIZE + px) * 4;
      pixels[at] = Math.min(255, r * shade);
      pixels[at + 1] = Math.min(255, g * shade);
      pixels[at + 2] = Math.min(255, b * shade);
      pixels[at + 3] = 255;
    }
  }
  return pixels;
}

/** The same as a texture for a ground plane, whose north edge is at v = 1. */
export function landTexture(siteId: SiteId, grid?: Grid, tile?: TilePosition, waterMaskOverride?: Uint8Array): THREE.DataTexture {
  const pixels = landPixels(siteId, grid, tile, waterMaskOverride);
  const row = LAND_MAP_SIZE * 4;
  const flipped = new Uint8Array(pixels.length);
  for (let z = 0; z < LAND_MAP_SIZE; z++) flipped.set(pixels.subarray(z * row, (z + 1) * row), (LAND_MAP_SIZE - 1 - z) * row);
  const texture = new THREE.DataTexture(flipped, LAND_MAP_SIZE, LAND_MAP_SIZE);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
