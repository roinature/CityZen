import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, getSite, terrainCell, type Grid, type SiteId, type TilePosition } from '@cityzen/shared';
import { landClimate, snowElevation } from './landClimate.js';
import type { GroundTile } from './regionGround.js';

export const LEAF_COLORS = [0x689351, 0x4f824b, 0x86a95b, 0x728f53];
export const PINE_COLORS = [0x3c714e, 0x538459, 0x5d8c5a];

/** One tree of the countryside, standing on the ground at height `y`. */
export interface CountryTree {
  x: number;
  y: number;
  z: number;
  pine: boolean;
  angle: number;
  /** Size of the simple model; the tree stands SIMPLE_TREE_HEIGHT times this tall. */
  scale: number;
  color: number;
  /** 0–1: picks its species among those of its kind, where it is drawn as a real model (see Woods). */
  roll?: number;
  /** 0–1: its own light or dark green, likewise. */
  shade?: number;
}

/** Height of a simple tree of scale 1. */
export const SIMPLE_TREE_HEIGHT = 2.7;

/** A seeded random number generator, so the same land always grows the same trees. */
export function seededRandom(seed: number): () => number {
  let state = Math.abs(Math.floor(seed)) % 2147483646 + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** A tree of random kind, size and colour at a point. */
export function randomTree(random: () => number, x: number, y: number, z: number): CountryTree {
  const pine = random() < 0.37;
  const palette = pine ? PINE_COLORS : LEAF_COLORS;
  return {
    x,
    y,
    z,
    pine,
    angle: random() * Math.PI * 2,
    scale: (0.34 + random() * 0.3) * CELL_SIZE,
    color: palette[Math.floor(random() * palette.length)],
  };
}

/**
 * Trees drawn as three instanced meshes: trunks, broadleaf crowns and
 * two-tier pines. `shadows` makes them cast shadows; far-off woods need not.
 */
export function treeMeshes(trees: readonly CountryTree[], name: string, shadows = true): THREE.Group {
  const pineCount = trees.filter(tree => tree.pine).length;
  const canopyMaterial = new THREE.MeshLambertMaterial({ flatShading: true });
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.085, 0.135, 1.15, 6),
    new THREE.MeshLambertMaterial({ color: 0x795a40 }),
    trees.length,
  );
  const broadleaves = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), canopyMaterial, trees.length - pineCount);
  const pines = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), canopyMaterial, pineCount * 2);
  let leafIndex = 0;
  let pineIndex = 0;
  const transform = new THREE.Object3D();
  const color = new THREE.Color();

  trees.forEach((tree, index) => {
    const { x, y, z, scale } = tree;
    transform.position.set(x, y + scale * 0.54, z);
    transform.rotation.y = tree.angle;
    transform.scale.setScalar(scale);
    transform.updateMatrix();
    trunks.setMatrixAt(index, transform.matrix);

    color.setHex(tree.color);
    if (tree.pine) {
      for (const [height, width, depth] of [[1.48, 0.77, 1.62], [2.17, 0.58, 1.48]]) {
        transform.position.y = y + height * scale;
        transform.scale.set(width * scale, depth * scale, width * scale);
        transform.updateMatrix();
        pines.setMatrixAt(pineIndex, transform.matrix);
        pines.setColorAt(pineIndex, color);
        pineIndex++;
      }
    } else {
      transform.position.y = y + 1.58 * scale;
      transform.scale.set(0.91 * scale, 0.94 * scale, 0.82 * scale);
      transform.updateMatrix();
      broadleaves.setMatrixAt(leafIndex, transform.matrix);
      broadleaves.setColorAt(leafIndex, color);
      leafIndex++;
    }
  });

  const group = new THREE.Group();
  group.name = name;
  for (const mesh of [trunks, broadleaves, pines]) {
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/** Free a group made by treeMeshes. */
export function disposeTreeMeshes(group: THREE.Group): void {
  const materials = new Set<THREE.Material>();
  group.traverse(object => {
    if (!(object instanceof THREE.InstancedMesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
    object.dispose();
  });
  materials.forEach(material => material.dispose());
}

/** Cells between the lattice points of the woods' noise: about the size of a wood, and of the bays and clearings in its edge. */
const WOOD_SCALE = 15;
const CLEARING_SCALE = 5.5;
/** Cells between candidate trees, before jitter: crowns meet, so a wood closes over. */
const TREE_SPACING = 0.64;
/** In the tropics palms line the shore: metres above the sea over which they give way to jungle, and how many stand alone there. */
const PALM_SHORE = { height: 14, lone: 0.09 };
/** Metres below the snow line over which trees thin out to none. */
export const TREELINE = 200;
/** Share of the candidates that grow alone out in the meadows. */
const LONE_TREES = 0.005;
/** A trunk keeps this far, in cells, from water and from anything built. */
const CLEARANCE = 0.45;
/** Height of the countryside's trees in cells. Lower than street trees, so that hills still read as hills. */
const TREE_HEIGHT = { least: 0.55, spread: 0.45 };
/** Dry country, where woods are scarce. */
const ARID: ReadonlySet<string> = new Set([
  'negev', 'dubai-coast', 'nile-valley', 'la-paz-bay', 'marrakesh-plain', 'cappadocia', 'dakar-coast',
]);

/** A stable hash of integers to [0, 1). */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1) over region cells, the same on every tile. */
export function landNoise(seed: number, x: number, z: number, size: number): number {
  const gx = x / size;
  const gz = z / size;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const top = hash(ix, iz, seed) * (1 - sx) + hash(ix + 1, iz, seed) * sx;
  const bottom = hash(ix, iz + 1, seed) * (1 - sx) + hash(ix + 1, iz + 1, seed) * sx;
  return top * (1 - sz) + bottom * sz;
}

/** Cells across a floe of sea ice. */
const FLOE_CELLS = 2.6;

/** How much a point of the sea is under ice, 0–1: broken floes with leads of open water between, `cover` of them there. */
export function iceFloe(seed: number, x: number, z: number, cover: number): number {
  const gx = x / FLOE_CELLS, gz = z / FLOE_CELLS;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  let first = Infinity, second = Infinity, there = false;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx, cz = iz + dz;
    const away = Math.hypot(cx + hash(cx, cz, seed) - gx, cz + hash(cx, cz, seed + 1) - gz);
    if (away < first) {
      second = first;
      first = away;
      there = hash(cx, cz, seed + 2) < cover;
    } else if (away < second) second = away;
  }
  return there ? Math.min(1, Math.max(0, (second - first - 0.07) / 0.1)) : 0;
}

export function siteSeed(siteId: string): number {
  let seed = 7;
  for (let i = 0; i < siteId.length; i++) seed = Math.imul(seed, 31) + siteId.charCodeAt(i);
  return seed;
}

/**
 * How thickly wooded the land is at a point in region cells: 0 is meadow and 1
 * closed forest. The trees grow by it and the ground beneath them is painted
 * by it, so the two agree.
 */
export function woodCover(siteId: string, x: number, z: number, steep: boolean): number {
  const seed = siteSeed(siteId);
  const wood = landNoise(seed, x, z, WOOD_SCALE) * 0.68 + landNoise(seed + 1, x, z, CLEARING_SCALE) * 0.32;
  const { woodland } = landClimate();
  if (!woodland) return 0;
  // A dry site in a dry climate is only as dry as the drier of the two.
  const from = (steep ? 0.38 : 0.46) + (ARID.has(siteId) ? Math.max(0.22, (1 - woodland) * 0.3) : (1 - woodland) * 0.3);
  return Math.min(1, Math.max(0, (wood - from) * 7));
}

/**
 * Trees across the given tiles of a site, standing on their ground: closed
 * woods that run on from tile to tile with meadows between, thicker on steep
 * hillsides, never in water. Each tile grows the same trees whichever town is
 * on screen. `clear` keeps a point (in the town on screen's cells) free of trees.
 */
export function scatterTrees(
  siteId: SiteId,
  home: TilePosition,
  tiles: readonly GroundTile[],
  clear: (x: number, z: number) => boolean = () => false,
): CountryTree[] {
  const n = DEFAULT_GRID_SIZE;
  const seed = siteSeed(siteId);
  const trees: CountryTree[] = [];
  const steps = Math.floor(n / TREE_SPACING);
  const treesEnd = snowElevation(siteId);
  const lone = LONE_TREES * landClimate().woodland;
  const palms = landClimate().preset === 'tropical' && !!getSite(siteId)?.coast;
  for (const tile of tiles) {
    const tx = home.tx + tile.dx;
    const tz = home.tz + tile.dz;
    const random = seededRandom(hash(tx, tz, seed) * 2147483646);
    const land = new Map<number, { water: boolean; steep: boolean; elevation: number }>();
    const landAt = (x: number, z: number) => {
      const cx = Math.min(n - 1, Math.max(0, Math.floor(x)));
      const cz = Math.min(n - 1, Math.max(0, Math.floor(z)));
      let cell = land.get(cz * n + cx);
      if (!cell) land.set(cz * n + cx, cell = terrainCell(siteId, tx * n + cx, tz * n + cz));
      return cell;
    };
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < steps; j++) {
        // Always draw the same numbers per candidate, so one skipped tree never moves the rest.
        const jx = random();
        const jz = random();
        const chance = random();
        const kind = random();
        const angle = random() * Math.PI * 2;
        const size = random();
        const shade = random();
        const lx = (i + 0.1 + jx * 0.8) * TREE_SPACING;
        const lz = (j + 0.1 + jz * 0.8) * TREE_SPACING;
        const cell = landAt(lx, lz);
        if (cell.water) continue;
        const room = Math.min(1, Math.max(0, (treesEnd - cell.elevation) / TREELINE));
        const cover = woodCover(siteId, tx * n + lx, tz * n + lz, cell.steep) * room;
        const shore = palms ? Math.max(0, 1 - cell.elevation / PALM_SHORE.height) : 0;
        if (chance >= Math.max(lone * room, shore * PALM_SHORE.lone, cover * 0.94)) continue;
        if (landAt(lx - CLEARANCE, lz).water || landAt(lx + CLEARANCE, lz).water
          || landAt(lx, lz - CLEARANCE).water || landAt(lx, lz + CLEARANCE).water) continue;
        const x = (tile.dx * n + lx) * CELL_SIZE;
        const z = (tile.dz * n + lz) * CELL_SIZE;
        if (clear(x, z)) continue;
        // Pines keep together, on the higher noise; a few stand among the broadleaves.
        const pine = kind < Math.max(shore * 0.9, landNoise(seed + 2, tx * n + lx, tz * n + lz, 11) > 0.56 ? 0.75 : 0.12);
        // Trees at the edge of a wood are younger than those deep in it.
        const height = (TREE_HEIGHT.least + size * TREE_HEIGHT.spread) * (0.72 + 0.28 * cover) * CELL_SIZE;
        const palette = pine ? PINE_COLORS : LEAF_COLORS;
        trees.push({
          x, y: tile.field.heightAt(lx, lz) + tile.lift, z, pine, angle,
          scale: height / SIMPLE_TREE_HEIGHT,
          color: palette[Math.floor(shade * palette.length)],
          roll: (kind * 7919) % 1,
          shade,
        });
      }
    }
  }
  return trees;
}

/** Whether a point in a town's own cells is clear of everything built above ground, by enough for a crown. */
export function unbuilt(grid: Grid, x: number, z: number): boolean {
  for (const dx of [-CLEARANCE, CLEARANCE]) {
    for (const dz of [-CLEARANCE, CLEARANCE]) {
      const cell = grid[Math.floor(x + dx)]?.[Math.floor(z + dz)];
      if (cell && (cell.buildingId || cell.railId || cell.powerLineId)) return false;
    }
  }
  return true;
}
