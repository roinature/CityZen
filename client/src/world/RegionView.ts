import * as THREE from 'three';
import {
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  getSite,
  hasSiteRegion,
  isTileInRegion,
  loadSiteRegion,
  tileKey,
  tileOf,
  type CityState,
  type TilePosition,
  type WorldCityEntry,
  type WorldState,
} from '@cityzen/shared';
import { CityRenderer, type CityLook } from './CityRenderer.js';
import { drawSiteMap } from './SiteMap.js';
import { withGround } from './ground.js';

const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;
/** How often neighbouring towns are redrawn as they grow. */
const REFRESH_SECONDS = 4;
/** Just below the active plot (y = 0) and above the levelled countryside (y = -0.06). */
const GROUND_Y = -0.02;

interface NeighbourTile {
  key: string;
  dx: number;
  dz: number;
  tile: TilePosition;
  group: THREE.Group;
  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /** Set when one of the player's towns stands on this tile. */
  town?: { entry: WorldCityEntry; renderer: CityRenderer; signature: string; buildings: number };
}

/**
 * The eight tiles around the town on screen, drawn in place: the player's
 * other towns as they stand, and open land as a map of what could be built.
 * Read-only; clicking one is how the player moves across.
 */
/**
 * Neighbouring tiles are drawn flat for now, so their towns are built on flat
 * ground too, not on the hills of the town on screen.
 */
function onNeighbourGround<T>(fn: () => T): T {
  return withGround(null, fn);
}

export class RegionView {
  readonly group = new THREE.Group();
  private tiles: NeighbourTile[] = [];
  private activeKey = '';
  private refreshTimer = 0;
  private look: CityLook | null = null;
  private getTown: (cityId: string) => CityState | null = () => null;

  constructor(parent: THREE.Object3D) {
    this.group.name = 'region-view';
    parent.add(this.group);
  }

  /**
   * Show the tiles around `city`. `getTown` returns the live state of one of
   * the player's towns, or null when the connection can't provide it.
   */
  setActive(city: CityState | null, world: WorldState | null, getTown: (cityId: string) => CityState | null): void {
    this.getTown = getTown;
    const site = getSite(city?.siteId);
    if (!city || !site) {
      this.clear();
      return;
    }
    const home = tileOf(city);
    const key = `${city.id}:${tileKey(site.id, home)}`;
    if (key !== this.activeKey) {
      this.clear();
      this.activeKey = key;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tile = { tx: home.tx + dx, tz: home.tz + dz };
          if ((dx === 0 && dz === 0) || !isTileInRegion(tile)) continue;
          this.tiles.push(this.createTile(site.id, tile, dx, dz));
        }
      }
      if (!hasSiteRegion(site.id)) {
        void loadSiteRegion(site.id).then(() => {
          if (this.activeKey === key) this.repaintGrounds(site.id);
        }).catch(error => console.warn('Terrain around this town could not load; showing it flat.', error));
      }
    }
    onNeighbourGround(() => this.syncTowns(site.id, world));
  }

  setLook(look: CityLook): void {
    this.look = look;
    onNeighbourGround(() => {
      for (const tile of this.tiles) tile.town?.renderer.setLook(look);
    });
  }

  /** Whether one of the player's towns is drawn on the tile at this offset. */
  hasTown(dx: number, dz: number): boolean {
    return this.tiles.some(tile => tile.dx === dx && tile.dz === dz && tile.town);
  }

  /** The player's town standing at a world point outside the active plot, if any. */
  townAt(x: number, z: number): WorldCityEntry | null {
    const dx = Math.floor(x / SIZE);
    const dz = Math.floor(z / SIZE);
    return this.tiles.find(tile => tile.dx === dx && tile.dz === dz)?.town?.entry ?? null;
  }

  /** Call once per frame. */
  update(deltaTime: number, isNight: boolean): void {
    if (!this.tiles.length) return;
    this.refreshTimer += deltaTime;
    const refresh = this.refreshTimer >= REFRESH_SECONDS;
    if (refresh) this.refreshTimer = 0;
    onNeighbourGround(() => {
      if (refresh) for (const tile of this.tiles) if (tile.town) this.refreshTown(tile);
      for (const tile of this.tiles) tile.town?.renderer.update(deltaTime, isNight);
    });
  }

  clear(): void {
    for (const tile of this.tiles) {
      this.removeTown(tile);
      this.group.remove(tile.group);
      tile.ground.geometry.dispose();
      tile.ground.material.map?.dispose();
      tile.ground.material.dispose();
    }
    this.tiles = [];
    this.activeKey = '';
  }

  private createTile(siteId: string, tile: TilePosition, dx: number, dz: number): NeighbourTile {
    const group = new THREE.Group();
    group.name = `region-tile-${tile.tx},${tile.tz}`;
    group.position.set(dx * SIZE, 0, dz * SIZE);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02 }),
    );
    ground.position.set(SIZE / 2, GROUND_Y, SIZE / 2);
    ground.receiveShadow = true;
    group.add(ground);
    this.group.add(group);
    const neighbour: NeighbourTile = { key: tileKey(siteId, tile), dx, dz, tile, group, ground };
    this.paintGround(siteId, neighbour);
    return neighbour;
  }

  /** Open land is shown a little paler than a town, so the two read differently. */
  private paintGround(siteId: string, tile: NeighbourTile, grid?: CityState['grid']): void {
    const site = getSite(siteId);
    if (!site) return;
    const texture = new THREE.CanvasTexture(drawSiteMap(site.id, grid, tile.tile).canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    tile.ground.material.map?.dispose();
    tile.ground.material.map = texture;
    tile.ground.material.color.set(grid ? 0xffffff : 0xdfe6d6);
    tile.ground.material.needsUpdate = true;
  }

  private repaintGrounds(siteId: string): void {
    for (const tile of this.tiles) {
      this.paintGround(siteId, tile, tile.town ? this.getTown(tile.town.entry.cityId)?.grid : undefined);
    }
  }

  private syncTowns(siteId: string, world: WorldState | null): void {
    const towns = new Map((world?.cities ?? []).flatMap(c => c.siteId ? [[tileKey(c.siteId, c.tile), c] as const] : []));
    for (const tile of this.tiles) {
      const entry = towns.get(tile.key);
      if (tile.town && tile.town.entry.cityId === entry?.cityId) {
        tile.town.entry = entry;
        continue;
      }
      this.removeTown(tile);
      const state = entry ? this.getTown(entry.cityId) : null;
      if (!entry || !state) {
        this.paintGround(siteId, tile);
        continue;
      }
      const renderer = new CityRenderer(tile.group, new THREE.Group());
      if (this.look) renderer.setLook(this.look);
      tile.town = { entry, renderer, signature: '', buildings: state.buildings.length };
      this.paintGround(siteId, tile, state.grid);
      this.refreshTown(tile);
    }
  }

  /** Redraw a town only when its buildings have changed. */
  private refreshTown(tile: NeighbourTile): void {
    const town = tile.town!;
    const state = this.getTown(town.entry.cityId);
    if (!state) return;
    let signature = `${state.buildings.length}:`;
    for (const b of state.buildings) signature += `${b.developmentLevel ?? 0}${b.upgradeLevel ?? 0}`;
    if (signature === town.signature) return;
    town.signature = signature;
    town.renderer.syncState(state);
    // New roads level the ground under them, so the map beneath changes with the layout.
    if (state.buildings.length !== town.buildings) {
      town.buildings = state.buildings.length;
      this.paintGround(state.siteId!, tile, state.grid);
    }
  }

  private removeTown(tile: NeighbourTile): void {
    if (!tile.town) return;
    tile.town.renderer.clear();
    tile.town = undefined;
  }
}
