import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, REGION_RADIUS, type SiteId, type TilePosition } from '@cityzen/shared';
import { regionApron, type Apron, type GroundTile } from './regionGround.js';
import { drawSiteMap } from './SiteMap.js';
import { disposeTreeMeshes, scatterTrees, treeMeshes } from './countryTrees.js';

const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;
/** Open land is drawn a little paler than a town (as RegionView does), and so is the countryside. */
const OPEN_LAND_TINT = new THREE.Color(0xdfe6d6);

interface OuterTile {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
}

/**
 * The real land around the town once its region has loaded: the region's
 * tiles beyond the eight RegionView draws, and beyond the region, ground that
 * eases out to one level and fades into the haze.
 */
export class RegionCountryside {
  readonly group = new THREE.Group();
  private outer = new Map<string, OuterTile>();
  private maps = new Map<string, ImageData | null>();
  private apron: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private siteId: SiteId | null = null;
  private trees: THREE.Group | null = null;

  constructor(parent: THREE.Object3D) {
    this.group.name = 'region-countryside';
    this.group.visible = false;
    this.apron = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.02 }),
    );
    this.apron.name = 'region-apron';
    this.apron.receiveShadow = true;
    this.group.add(this.apron);
    parent.add(this.group);
  }

  /**
   * Draw the land of a site's region around the town at `home`. `tiles` are
   * every raised tile of the region, offset from `home`; those more than one
   * tile away are drawn here, wooded except where `clear` (a point in world
   * units) says to keep the land open.
   */
  show(siteId: SiteId, home: TilePosition, tiles: readonly GroundTile[], clear?: (x: number, z: number) => boolean): Apron {
    if (siteId !== this.siteId) this.clear();
    this.siteId = siteId;
    const wanted = new Set<string>();
    const outerTiles = tiles.filter(tile => Math.max(Math.abs(tile.dx), Math.abs(tile.dz)) >= 2);
    for (const tile of outerTiles) {
      const at = { tx: home.tx + tile.dx, tz: home.tz + tile.dz };
      const key = `${at.tx},${at.tz}`;
      wanted.add(key);
      const outer = this.outer.get(key) ?? this.createTile(siteId, at, key);
      outer.mesh.position.set(tile.dx * SIZE + SIZE / 2, tile.lift, tile.dz * SIZE + SIZE / 2);
      const position = outer.mesh.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) {
        position.setY(i, tile.field.heightAt((position.getX(i) + SIZE / 2) / CELL_SIZE, (position.getZ(i) + SIZE / 2) / CELL_SIZE));
      }
      position.needsUpdate = true;
      outer.mesh.geometry.computeVertexNormals();
      outer.mesh.geometry.computeBoundingSphere();
    }
    for (const [key, outer] of this.outer) if (!wanted.has(key)) this.removeTile(key, outer);

    this.plantTrees(scatterTrees(siteId, home, outerTiles, clear));

    const apron = regionApron(tiles);
    this.apron.geometry.dispose();
    this.apron.geometry = apron.geometry((x, z) => this.landColour(siteId, home, x, z));
    this.group.visible = true;
    return apron;
  }

  hide(): void {
    this.group.visible = false;
  }

  clear(): void {
    for (const [key, outer] of this.outer) this.removeTile(key, outer);
    this.plantTrees([]);
    this.maps.clear();
    this.siteId = null;
    this.group.visible = false;
  }

  /** Replace the woods; the next-door tiles stay open for building. */
  private plantTrees(trees: ReturnType<typeof scatterTrees>): void {
    if (this.trees) {
      this.group.remove(this.trees);
      disposeTreeMeshes(this.trees);
      this.trees = null;
    }
    if (!trees.length) return;
    // Far enough out that their shadows would mostly fall outside the shadow map; they only receive.
    this.trees = treeMeshes(trees, 'region-countryside-trees', false);
    this.group.add(this.trees);
  }

  private createTile(siteId: SiteId, tile: TilePosition, key: string): OuterTile {
    // One segment per cell, triangulated like every other tile, so their edges meet exactly.
    const geometry = new THREE.PlaneGeometry(SIZE, SIZE, DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE).rotateX(-Math.PI / 2);
    const texture = new THREE.CanvasTexture(drawSiteMap(siteId, undefined, tile).canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshStandardMaterial({ map: texture, color: OPEN_LAND_TINT, roughness: 0.9, metalness: 0.02 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `region-countryside-${key}`;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    const outer = { mesh };
    this.outer.set(key, outer);
    return outer;
  }

  private removeTile(key: string, outer: OuterTile): void {
    this.group.remove(outer.mesh);
    outer.mesh.geometry.dispose();
    outer.mesh.material.map?.dispose();
    outer.mesh.material.dispose();
    this.outer.delete(key);
  }

  /** The colour of the land at a point on the region's edge, as its tile's map shows it. */
  private landColour(siteId: SiteId, home: TilePosition, x: number, z: number): THREE.Color | undefined {
    // The region cell at or just inside the point.
    const cell = (tile: number, at: number) => THREE.MathUtils.clamp(
      tile * DEFAULT_GRID_SIZE + Math.floor(at / CELL_SIZE),
      -REGION_RADIUS * DEFAULT_GRID_SIZE,
      (REGION_RADIUS + 1) * DEFAULT_GRID_SIZE - 1,
    );
    const cx = cell(home.tx, x);
    const cz = cell(home.tz, z);
    const tile = { tx: Math.floor(cx / DEFAULT_GRID_SIZE), tz: Math.floor(cz / DEFAULT_GRID_SIZE) };
    const key = `${tile.tx},${tile.tz}`;
    let pixels = this.maps.get(key);
    if (pixels === undefined) {
      const context = drawSiteMap(siteId, undefined, tile).canvas.getContext('2d');
      pixels = typeof context?.getImageData === 'function' ? context.getImageData(0, 0, DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE) : null;
      this.maps.set(key, pixels);
    }
    if (!pixels) return undefined;
    const i = ((cz - tile.tz * DEFAULT_GRID_SIZE) * DEFAULT_GRID_SIZE + (cx - tile.tx * DEFAULT_GRID_SIZE)) * 4;
    return new THREE.Color()
      .setRGB(pixels.data[i] / 255, pixels.data[i + 1] / 255, pixels.data[i + 2] / 255, THREE.SRGBColorSpace)
      .multiply(OPEN_LAND_TINT);
  }
}
