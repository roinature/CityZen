import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, REGION_RADIUS, type SiteId, type TilePosition } from '@cityzen/shared';
import { regionApron, type Apron, type GroundTile } from './regionGround.js';
import { landClimate, landClimateKey, landGround } from './landClimate.js';
import { LAND_MAP_SIZE, landPixels } from './LandMap.js';
import { applyGroundShader } from './GroundShader.js';
import { cutOutTiles, distantTownCutouts } from './distantTownGround.js';

/** Pixels of the land map across a cell. */
const PER_CELL = LAND_MAP_SIZE / DEFAULT_GRID_SIZE;

/**
 * The land beyond the town's region once the region has loaded (RegionView
 * draws the region's own tiles): ground that runs out from the region's edge,
 * eases to one level and fades into the haze.
 */
export class RegionCountryside {
  readonly group = new THREE.Group();
  private maps = new Map<string, Uint8Array>();
  private apron: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private siteId: SiteId | null = null;
  private climate = '';
  /** The countryside as built, before the distant towns' tiles are cut out of it, and how it was built. */
  private whole: THREE.BufferGeometry | null = null;
  private built: { siteId: SiteId; home: TilePosition; tiles: readonly GroundTile[] } | null = null;

  constructor(parent: THREE.Object3D) {
    this.group.name = 'region-countryside';
    this.group.visible = false;
    this.apron = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }),
    );
    applyGroundShader(this.apron.material);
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
    if (siteId !== this.siteId || this.climate !== landClimateKey()) this.maps.clear();
    this.siteId = siteId;
    this.climate = landClimateKey();
    const apron = regionApron(tiles);
    this.apron.geometry.dispose();
    this.whole?.dispose();
    const { snowLine } = landClimate();
    const [r, g, b] = landGround().snow;
    this.whole = apron.geometry((x, z) => this.landColour(siteId, home, x, z), undefined, snowLine === null ? undefined : {
      // A site's lowest ground, which the line is measured from, stands at y = 0.
      from: snowLine * tiles[0].field.scale,
      colour: new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace),
    });
    this.built = { siteId, home, tiles };
    this.apron.geometry = cutOutTiles(this.whole.clone(), distantTownCutouts(), DEFAULT_GRID_SIZE * CELL_SIZE);
    this.group.visible = true;
    return apron;
  }

  /** Draw the countryside again from the same tiles, with the distant towns' tiles as they are now. */
  refresh(): void {
    if (!this.built || !this.group.visible) return;
    this.show(this.built.siteId, this.built.home, this.built.tiles);
  }

  hide(): void {
    this.group.visible = false;
  }

  /** The colour of the land at a point on the region's edge, as its tile's map shows it. */
  private landColour(siteId: SiteId, home: TilePosition, x: number, z: number): THREE.Color {
    // The region cell at or just inside the drawn window around `home`.
    const cell = (tile: number, at: number) => THREE.MathUtils.clamp(
      tile * DEFAULT_GRID_SIZE + Math.floor(at / CELL_SIZE),
      (tile - REGION_RADIUS) * DEFAULT_GRID_SIZE,
      (tile + REGION_RADIUS + 1) * DEFAULT_GRID_SIZE - 1,
    );
    const cx = cell(home.tx, x);
    const cz = cell(home.tz, z);
    const tile = { tx: Math.floor(cx / DEFAULT_GRID_SIZE), tz: Math.floor(cz / DEFAULT_GRID_SIZE) };
    const key = `${tile.tx},${tile.tz}`;
    let pixels = this.maps.get(key);
    if (pixels === undefined) {
      pixels = landPixels(siteId, undefined, tile);
      this.maps.set(key, pixels);
    }
    const middle = PER_CELL / 2;
    const i = (((cz - tile.tz * DEFAULT_GRID_SIZE) * PER_CELL + middle) * LAND_MAP_SIZE + (cx - tile.tx * DEFAULT_GRID_SIZE) * PER_CELL + middle) * 4;
    return new THREE.Color()
      .setRGB(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255, THREE.SRGBColorSpace);
  }
}
