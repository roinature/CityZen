import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, terrainCell, type SiteId, type TilePosition } from '@cityzen/shared';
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
  scale: number;
  color: number;
}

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

/** Cells between the lattice points of the woods' noise: about the size of a wood. */
const WOOD_SCALE = 9;
/** Cells between candidate trees, before jitter. */
const TREE_SPACING = 1.6;

/** A stable hash of integers to [0, 1). */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1) over region cells, the same on every tile. */
function woodNoise(seed: number, x: number, z: number): number {
  const gx = x / WOOD_SCALE;
  const gz = z / WOOD_SCALE;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const at = (dx: number, dz: number) => hash(ix + dx, iz + dz, seed);
  const top = at(0, 0) * (1 - sx) + at(1, 0) * sx;
  const bottom = at(0, 1) * (1 - sx) + at(1, 1) * sx;
  return top * (1 - sz) + bottom * sz;
}

function siteSeed(siteId: string): number {
  let seed = 7;
  for (let i = 0; i < siteId.length; i++) seed = Math.imul(seed, 31) + siteId.charCodeAt(i);
  return seed;
}

/**
 * Woods across the given tiles of a site, standing on their ground: in clumps
 * that run on from tile to tile, thicker on steep hillsides than on open
 * flats, never in water. Each tile grows the same trees whichever town is on
 * screen. `clear` keeps a point (in the town on screen's cells) free of trees.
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
  for (const tile of tiles) {
    const tx = home.tx + tile.dx;
    const tz = home.tz + tile.dz;
    const random = seededRandom(hash(tx, tz, seed) * 2147483646);
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < steps; j++) {
        // Always draw the same numbers per candidate, so one skipped tree never moves the rest.
        const jx = random();
        const jz = random();
        const chance = random();
        const lx = (i + 0.15 + jx * 0.7) * TREE_SPACING;
        const lz = (j + 0.15 + jz * 0.7) * TREE_SPACING;
        const ax = tx * n + lx;
        const az = tz * n + lz;
        const cell = terrainCell(siteId, Math.floor(ax), Math.floor(az));
        if (cell.water) continue;
        const wood = woodNoise(seed, ax, az);
        const density = Math.min(1, Math.max(0, (wood - (cell.steep ? 0.38 : 0.52)) * 3)) * (cell.steep ? 0.85 : 0.6);
        if (chance >= density) {
          random(); random(); random(); random();
          continue;
        }
        const x = tile.dx * n + lx;
        const z = tile.dz * n + lz;
        if (clear(x * CELL_SIZE, z * CELL_SIZE)) {
          random(); random(); random(); random();
          continue;
        }
        const y = tile.field.heightAt(lx, lz) + tile.lift;
        trees.push(randomTree(random, x * CELL_SIZE, y, z * CELL_SIZE));
      }
    }
  }
  return trees;
}
