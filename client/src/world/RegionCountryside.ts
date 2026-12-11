import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, REGION_RADIUS, type SiteId, type TilePosition } from '@cityzen/shared';
import { regionApron, type Apron, type GroundTile } from './regionGround.js';
import { drawSiteMap } from './SiteMap.js';

/** Open land is drawn a little paler than a town (as RegionView does), and so is the land beyond it. */
const OPEN_LAND_TINT = new THREE.Color(0xdfe6d6);

/**
 * The land beyond the town's region once the region has loaded (RegionView
 * draws the region's own tiles): ground that runs out from the region's edge,
 * eases to one level and fades into the haze.
 */
export class RegionCountryside {
  readonly group = new THREE.Group();
  private maps = new Map<string, ImageData | null>();
  private apron: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private siteId: SiteId | null = null;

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
   * Draw the land beyond a site's region around the town at `home`, from
   * `tiles`: every raised tile of the region, offset from `home`.
   */
  show(siteId: SiteId, home: TilePosition, tiles: readonly GroundTile[]): Apron {
    if (siteId !== this.siteId) this.maps.clear();
    this.siteId = siteId;
    const apron = regionApron(tiles);
    this.apron.geometry.dispose();
    this.apron.geometry = apron.geometry((x, z) => this.landColour(siteId, home, x, z));
    this.group.visible = true;
    return apron;
  }

  hide(): void {
    this.group.visible = false;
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
