import * as THREE from 'three';
import {
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  REGION_RADIUS,
  applySiteTerrain,
  createEmptyGrid,
  getSite,
  hasSiteRegion,
  loadSiteRegion,
  tileKey,
  tileOf,
  TERRAIN_WATER_LEVEL,
  isNativeTreeCleared,
  isTreeBlockedAt,
  type CityState,
  type TerrainEdits,
  type Grid,
  type HeightField,
  type SiteId,
  type TilePosition,
  type WorldCityEntry,
  type WorldState,
  type BuildingType,
} from '@cityzen/shared';
import type { ExploreTile } from './explore/ExploreWorld.js';
import type { ObstacleMap } from './explore/ObstacleMap.js';
import type { TownFleet } from './explore/RegionFleet.js';
import { CityRenderer, type CityLook } from './CityRenderer.js';
import { CarManager, type TrafficBorder } from './CarManager.js';
import { TrainManager, type TrainBorder } from './TrainManager.js';
import { DX, DZ, type EdgeGate } from './traffic/RoadNetwork.js';
import { AirRoutes } from './AirRoutes.js';
import { getGround, withGround } from './ground.js';
import { lotSlabY } from './RoadSurface.js';
import { REGION_GROUND_LIFT, regionApron, type GroundTile } from './regionGround.js';
import { setDistantTownCutouts } from './distantTownGround.js';
import { scatterTrees, unbuilt, type CountryTree } from './countryTrees.js';
import { applyGroundShader } from './GroundShader.js';
import { landClimateKey } from './landClimate.js';
import { landTexture } from './LandMap.js';
import { terrainScale } from './terrainScale.js';
import { tileField } from './tileFields.js';
import { Woods } from './Woods.js';

const SIZE = DEFAULT_GRID_SIZE * CELL_SIZE;
/**
 * A town starts its traffic when the focus (the camera, or the player exploring)
 * comes this close to its edge, in cells, and stops it past TRAFFIC_OFF: so
 * the towns around the focus have traffic, and the rest stand still.
 */
const TRAFFIC_ON = 32;
const TRAFFIC_OFF = 48;
/**
 * Exploring, a town is drawn as its impostor once the focus is two tiles or
 * more away, in cells from its edge, and in full again inside DETAIL_NEAR.
 */
const DETAIL_FAR = DEFAULT_GRID_SIZE + 8;
const DETAIL_NEAR = DEFAULT_GRID_SIZE - 8;
/**
 * From the overview camera, the towns around the one on screen are drawn as
 * impostors unless the camera looks at them: in full once its target comes
 * within OVERVIEW_NEAR cells of a town's edge, and as an impostor again past
 * OVERVIEW_FAR.
 */
const OVERVIEW_FAR = 12;
const OVERVIEW_NEAR = 4;
/**
 * Cells past the draw distance before a town is hidden: covers the camera
 * standing a little behind the focus it follows.
 */
const DRAW_MARGIN = 16;
/** Towns other than the one on screen run this share of its cars. */
const TRAFFIC_SHARE = 0.5;
/** How often neighbouring towns are redrawn as they grow. */
const REFRESH_SECONDS = 4;
/** How often the woods are checked against what has been built among them. */
const CLEAR_SECONDS = 2.0;

/** Whether a tile at this offset is beyond the eight next door to the town on screen. */
function isOuter(dx: number, dz: number): boolean {
  return Math.max(Math.abs(dx), Math.abs(dz)) >= 2;
}

/** A number that changes whenever something is built on or cleared from the ground. */
function builtHash(grid: Grid): number {
  let hash = 0;
  for (const column of grid) {
    for (const cell of column) hash = (Math.imul(hash, 31) + (cell.buildingId || cell.railId || cell.powerLineId ? 1 : 2)) | 0;
  }
  return hash;
}

interface NeighbourTile {
  key: string;
  dx: number;
  dz: number;
  tile: TilePosition;
  group: THREE.Group;
  ground: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /** The tile's own ground; null (flat) until the region's terrain has loaded, or with terrain off. */
  field: HeightField | null;
  /**
   * More than one tile from the town on screen: drawn only on real ground,
   * since before that the decorative countryside stands there (see Terrain).
   */
  outer: boolean;
  /** A distant town's preview beyond the 5×5 window: always drawn as its impostor. */
  preview?: boolean;
  /** The earth wall from a preview's ground down (or up) to the countryside around it. */
  skirt?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** Set when one of the player's towns stands on this tile. */
  town?: {
    entry: WorldCityEntry;
    renderer: CityRenderer;
    /** Everything the renderer draws, so the whole town can be hidden at once. */
    group: THREE.Group;
    signature: string;
    buildings: number;
    /** The town as explore mode sees it; dropped whenever the town is redrawn. */
    explore?: ExploreTile;
    /** Its cars, while the focus is near; drawn in the tile's group, on its ground. */
    traffic?: CarManager;
    /** Its trains, alongside its cars. */
    trains?: TrainManager;
    /** Drawn in less detail, being far from the focus. */
    distant?: boolean;
  };
  /** Open land's water and steep cells; worked out again once the region's terrain has loaded. */
  open?: ExploreTile;
}

/**
 * The other tiles of the town on screen's region, drawn in place: the
 * player's other towns as they stand, and open land between. Woods grow over
 * all of it, the town on screen's own land too, wherever nothing is built. Read-only; clicking a town
 * is how the player moves across.
 */
export class RegionView {
  readonly group = new THREE.Group();
  private tiles: NeighbourTile[] = [];
  private byOffset = new Map<string, NeighbourTile>();
  /**
   * The player's towns beyond the 5×5 window, each drawn as a lightweight
   * preview: its own grounded terrain and the town kept as its impostor.
   * Never explored, driven or wooded; keyed by tile.
   */
  private distantTiles: NeighbourTile[] = [];
  /** The countryside beyond the region, as Terrain draws it, to stand the distant towns' skirts on. */
  private apron: ReturnType<typeof regionApron> | null = null;
  private apronKey = '';
  private activeKey = '';
  /** Towns still to be brought up to date since the last time they all were due. */
  private toRefresh: NeighbourTile[] = [];
  private refreshTimer = 0;
  private look: CityLook | null = null;
  private getTown: (cityId: string) => CityState | null = () => null;
  private siteId: SiteId | null = null;
  private home: TilePosition | null = null;
  private woods = new Woods();
  /** The climate the tiles and woods were drawn in. */
  private climate = landClimateKey();
  /** Each tile's trees before any were felled, and what the ones drawn were last cleared for. */
  private groves = new Map<string, { trees: CountryTree[]; scale: number; cleared: string }>();
  private clearTimer = 0;
  private homeGrid: () => Grid | null = () => null;
  private homeWooded = true;
  private homeTerrainEdits: TerrainEdits | undefined;
  private homeTreeRevision = 0;
  /** The terrain scale the tiles were raised with, to notice the Terrain Height option changing. */
  private scale = terrainScale();
  private transportView = false;
  private trafficEnabled = true;
  private maxCars = 20;
  /** The traffic and trains of the town on screen, which main runs; they cross to the towns around. */
  private homeTraffic: CarManager | null = null;
  private homeTrains: TrainManager | null = null;
  /** The town on screen itself, for planes to fly to and from. */
  private homeTown: CityRenderer | null = null;
  private airRoutes = new AirRoutes((x, z) => this.topAt(x, z));
  /** The ground of the town on screen, kept while the other towns' cars move on theirs. */
  private homeGround: HeightField | null = null;
  /** Towns whose nearest edge is further than this from the focus are not drawn at all. */
  private drawDistance = Infinity;
  /** Seen from the overview camera rather than exploring: see OVERVIEW_FAR. */
  private overview = true;

  onVehicleExplosion?: (model: THREE.Object3D) => void;
  onEmergencyArrived?: (cityId: string, emergencyId: string) => void;
  onEmergencyResolved?: (cityId: string, emergencyId: string) => void;

  constructor(parent: THREE.Object3D) {
    this.group.name = 'region-view';
    this.group.add(this.woods.group);
    parent.add(this.group, this.airRoutes.group);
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
    if (this.climate !== landClimateKey()) {
      this.climate = landClimateKey();
      for (const grown of this.groves.keys()) this.woods.removePlot(grown);
      this.groves.clear();
      if (this.siteId === site.id) this.repaintGrounds(site.id);
    }
    if (key !== this.activeKey) {
      if (this.siteId !== site.id) {
        this.clear();
        this.siteId = site.id;
        this.scale = terrainScale();
      }
      this.activeKey = key;
      this.centreOn(site.id, home);
      if (!hasSiteRegion(site.id)) {
        void loadSiteRegion(site.id).then(() => {
          if (this.siteId !== site.id) return;
          for (const tile of this.tiles) tile.open = undefined;
          this.repaintGrounds(site.id);
          this.raiseTiles();
          this.publishCutouts();
          this.updateSkirts();
          this.plantTrees();
        }).catch(error => console.warn('Terrain around this town could not load; showing it flat.', error));
      }
    }
    this.syncTowns(site.id, world);
    this.syncDistantTowns(site.id, world);
    this.plantTrees();
  }

  /**
   * Lay the region's tiles out around the one at `home`. Going from town to
   * town in a region, the tiles already drawn are only moved: just the tile
   * entered is taken away, and the one left is added.
   */
  private centreOn(siteId: SiteId, home: TilePosition): void {
    this.airRoutes.reset();
    this.home = home;
    const drawn = new Map([...this.tiles, ...this.distantTiles].map(tile => [tile.key, tile]));
    this.tiles = [];
    this.distantTiles = [];
    this.byOffset.clear();
    for (let dz = -REGION_RADIUS; dz <= REGION_RADIUS; dz++) {
      for (let dx = -REGION_RADIUS; dx <= REGION_RADIUS; dx++) {
        if (!dx && !dz) continue;
        const tx = home.tx + dx;
        const tz = home.tz + dz;
        const key = tileKey(siteId, { tx, tz });
        let tile = drawn.get(key);
        if (tile) {
          drawn.delete(key);
          this.moveTile(tile, dx, dz);
        } else {
          tile = this.createTile(siteId, { tx, tz }, dx, dz);
        }
        this.tiles.push(tile);
        this.byOffset.set(`${dx},${dz}`, tile);
      }
    }
    // Towns that left the window stay on as distant previews (see syncDistantTowns); the rest go.
    for (const tile of drawn.values()) {
      if (tile.town) this.distantTiles.push(tile);
      else this.removeTile(tile);
    }
  }

  /** Move a tile, and everything drawn on it, to another offset from the town on screen. */
  private moveTile(tile: NeighbourTile, dx: number, dz: number): void {
    if (tile.dx === dx && tile.dz === dz) return;
    tile.dx = dx;
    tile.dz = dz;
    tile.outer = isOuter(dx, dz);
    tile.group.position.set(dx * SIZE, 0, dz * SIZE);
    tile.group.visible = !tile.outer || tile.field !== null;
    if (tile.preview) this.markPreview(tile, false);
    const town = tile.town;
    if (!town) return;
    town.renderer.moved();
    if (town.traffic) town.traffic.border = this.border(dx, dz);
    if (town.trains) town.trains.border = this.railBorder(dx, dz);
  }

  /** Resolves once the woods around the towns have their tree models (or failed to get them). */
  whenTreesReady(): Promise<void> {
    return this.woods.whenReady();
  }

  /** Spatial map of countryside tree trunks standing on the tile at offset (dx, dz). */
  woodsObstaclesAt(dx: number, dz: number): ObstacleMap | null {
    if (!dx && !dz) {
      const homeKey = this.siteId && this.home ? tileKey(this.siteId, this.home) : null;
      return (homeKey ? this.woods.getPlotObstacleMap(homeKey, DEFAULT_GRID_SIZE) : null)
        ?? this.woods.getPlotObstacleMap('home-editor', DEFAULT_GRID_SIZE);
    }
    const tile = this.byOffset.get(`${dx},${dz}`);
    return tile ? this.woods.getPlotObstacleMap(tile.key, DEFAULT_GRID_SIZE) : null;
  }

  setLook(look: CityLook): void {
    this.look = look;
    this.woods.group.visible = look.trees;
    for (const tile of this.allTiles()) tile.town?.renderer.setLook(look);
  }

  /** Draw the towns around without their buildings too: see CityRenderer.setTransportView. */
  setTransportView(active: boolean): void {
    this.transportView = active;
    this.airRoutes.group.visible = !active;
    for (const tile of this.allTiles()) {
      tile.town?.renderer.setTransportView(active);
      tile.town?.traffic?.setHidden(active);
    }
  }

  /** Where to read what stands in the town on screen, so the woods there make way for it. */
  setHomeGrid(grid: () => Grid | null): void {
    this.homeGrid = grid;
  }

  /** Hide the woods of the town on screen, as while looking at its pipes, wires or roads alone. */
  setHomeWooded(wooded: boolean): void {
    this.homeWooded = wooded;
    const key = this.siteId && this.home ? tileKey(this.siteId, this.home) : 'home-editor';
    this.woods.showPlot(key, wooded);
  }

  /** Update editor-managed trees and re-ground home-tile trees on the live sculpted terrain. */
  setHomeTerrainEdits(edits: TerrainEdits | undefined, ground?: HeightField | null): void {
    this.homeTerrainEdits = edits;
    if (ground !== undefined) this.homeGround = ground;
    this.homeTreeRevision++;
    this.plantTrees();
  }

  /** Native procedural trees currently standing on the home tile (for spacing checks when planting). */
  getHomeNativeTrees(): readonly { x: number; z: number }[] {
    if (!this.siteId || !this.home) return [];
    const grove = this.groves.get(tileKey(this.siteId, this.home));
    if (!grove) return [];
    const zones = this.homeTerrainEdits?.clearedTreeZones;
    return zones?.length
      ? grove.trees.filter(t => !isNativeTreeCleared(zones, t.x, t.z))
      : grove.trees;
  }

  /** The region's tiles and the distant town previews beyond them. */
  private allTiles(): NeighbourTile[] {
    return this.distantTiles.length ? [...this.tiles, ...this.distantTiles] : this.tiles;
  }

  /** Whether one of the player's towns is drawn on the tile at this offset. */
  hasTown(dx: number, dz: number): boolean {
    return this.tiles.some(tile => tile.dx === dx && tile.dz === dz && tile.town);
  }

  /** Ground height, in world units, at the middle of the tile at this offset; 0 where none is drawn. */
  groundHeight(dx: number, dz: number): number {
    const middle = DEFAULT_GRID_SIZE / 2;
    return this.byOffset.get(`${dx},${dz}`)?.field?.heightAt(middle, middle) ?? 0;
  }

  /** Ground height at any world grid cell (x, z) outside the home tile; null when on the home tile (0,0). */
  groundAtCell(cellX: number, cellZ: number): number | null {
    const dx = Math.floor(cellX / DEFAULT_GRID_SIZE);
    const dz = Math.floor(cellZ / DEFAULT_GRID_SIZE);
    if (dx === 0 && dz === 0) return null;
    const tile = this.byOffset.get(`${dx},${dz}`);
    if (!tile?.field) return 0;
    const lx = cellX - dx * DEFAULT_GRID_SIZE;
    const lz = cellZ - dz * DEFAULT_GRID_SIZE;
    return tile.field.heightAt(lx, lz);
  }

  /** The player's town standing at a world point outside the active plot, if any. */
  townAt(x: number, z: number): WorldCityEntry | null {
    const dx = Math.floor(x / SIZE);
    const dz = Math.floor(z / SIZE);
    return this.allTiles().find(tile => tile.dx === dx && tile.dz === dz)?.town?.entry ?? null;
  }

  /** The drawn region tile (and any town on it) at a world point outside the active plot, if any. */
  tileAt(x: number, z: number): { tile: TilePosition; town: WorldCityEntry | null } | null {
    const dx = Math.floor(x / SIZE);
    const dz = Math.floor(z / SIZE);
    const found = this.tiles.find(tile => tile.dx === dx && tile.dz === dz)
      ?? this.distantTiles.find(tile => tile.dx === dx && tile.dz === dz);
    return found ? { tile: found.tile, town: found.town?.entry ?? null } : null;
  }

  /**
   * The tile at this offset as explore mode sees it, so a trip can carry on
   * across the town's edge. Null beyond the region and where no ground is
   * drawn to stand on: an outer tile before real ground is up, or a tile next
   * door still flat while the town on screen stands on raised ground.
   */
  exploreTile(dx: number, dz: number): ExploreTile | null {
    const tile = this.byOffset.get(`${dx},${dz}`);
    if (!tile || !this.siteId) return null;
    if (!tile.field && (tile.outer || terrainScale() > 0)) return null;
    if (tile.town) {
      if (tile.town.explore) return tile.town.explore;
      const state = tile.town.renderer.getOperatingCity();
      if (!state) return null;
      const types = new Map<string, BuildingType>(state.buildings.map(b => [b.id, b.type]));
      const slabs = new Map(state.buildings.map(b => [b.id, lotSlabY(b)]));
      const town = { cityId: tile.town.entry.cityId, name: tile.town.entry.name };
      tile.town.explore = { town, grid: state.grid, buildings: state.buildings, typeOf: id => types.get(id), slabOf: id => slabs.get(id), obstacles: tile.town.renderer.getObstacles() };
      return tile.town.explore;
    }
    if (!tile.open) {
      const grid = createEmptyGrid(DEFAULT_GRID_SIZE);
      applySiteTerrain(grid, this.siteId, tile.tile);
      tile.open = { grid, typeOf: () => undefined, slabOf: () => undefined, obstacles: null };
    }
    return tile.open;
  }

  /** The towns around running their own cars and trains now, for explore mode to meet, take and ride. */
  fleets(): TownFleet[] {
    const fleets: TownFleet[] = [];
    for (const { town, dx, dz, field } of this.tiles) {
      if (!town?.traffic || !town.trains) continue;
      fleets.push({ traffic: town.traffic, trains: town.trains, ox: dx * DEFAULT_GRID_SIZE, oz: dz * DEFAULT_GRID_SIZE, field });
    }
    return fleets;
  }

  /** Joins the town on screen's cars and trains to its neighbours', so they drive across their borders. */
  setHomeTraffic(traffic: CarManager | null, trains: TrainManager | null = null): void {
    if (this.homeTraffic) this.homeTraffic.border = null;
    if (this.homeTrains) this.homeTrains.border = null;
    this.homeTraffic = traffic;
    this.homeTrains = trains;
    if (traffic) traffic.border = this.border(0, 0);
    if (trains) trains.border = this.railBorder(0, 0);
  }

  /** Joins the airports of the town on screen to its neighbours', so planes fly between them. */
  setHomeTown(town: CityRenderer): void {
    this.homeTown = town;
  }

  /** The highest thing near a point in the on-screen town's cells, in whichever town or open land it lies. */
  private topAt(x: number, z: number): number {
    const dx = Math.floor(x / DEFAULT_GRID_SIZE), dz = Math.floor(z / DEFAULT_GRID_SIZE);
    const tile = this.byOffset.get(`${dx},${dz}`);
    const town = dx || dz ? tile?.town?.renderer : this.homeTown;
    const [tx, tz] = [x - dx * DEFAULT_GRID_SIZE, z - dz * DEFAULT_GRID_SIZE];
    return town ? town.topNear(tx, tz, 1) : tile?.field?.heightAt(tx, tz) ?? 0;
  }

  private flyPlanes(deltaTime: number): void {
    // The Transport layer (roads and rail) holds the planes still, out of sight.
    if (this.transportView) return;
    const towns = this.tiles.flatMap(({ town }) => town?.group.visible ? [town.renderer.airTraffic] : []);
    if (this.homeTown) towns.unshift(this.homeTown.airTraffic);
    this.airRoutes.update(deltaTime, towns);
  }

  /**
   * How far from the focus, in cells, anything can still be seen: the fog's
   * end at street level. Towns wholly past it are hidden rather than drawn
   * into the fog. Infinity draws every town.
   */
  setDrawDistance(cells: number): void {
    this.drawDistance = cells;
  }

  /** Whether the camera is the overview one, which shows the towns around in less detail; see OVERVIEW_FAR. */
  setOverview(overview: boolean): void {
    this.overview = overview;
  }

  /** The Show Cars and Max Cars options; each town nearby runs a share of the cars. */
  setTraffic(enabled: boolean, maxCars: number): void {
    this.trafficEnabled = enabled;
    this.maxCars = maxCars;
    for (const tile of this.tiles) {
      tile.town?.traffic?.setMaxCars(this.townCars());
      tile.town?.traffic?.setEnabled(enabled);
    }
  }

  private townCars(): number {
    return Math.max(1, Math.round(this.maxCars * TRAFFIC_SHARE));
  }

  /**
   * Call once per frame. `focus` is the point the player is looking at or
   * travelling through, in the on-screen town's cells; `paused` holds the cars.
   */
  update(deltaTime: number, isNight: boolean, focus: { x: number; z: number } | null = null, paused = false): void {
    if (!this.tiles.length) {
      this.flyPlanes(paused ? 0 : deltaTime);
      return;
    }
    if (terrainScale() !== this.scale) {
      this.scale = terrainScale();
      this.raiseTiles();
      this.publishCutouts();
      this.updateSkirts();
      this.plantTrees();
    }
    this.clearTimer += deltaTime;
    if (this.clearTimer >= CLEAR_SECONDS) {
      this.clearTimer = 0;
      this.plantTrees();
    }
    this.refreshTimer += deltaTime;
    const refresh = this.refreshTimer >= REFRESH_SECONDS;
    if (refresh) this.refreshTimer = 0;
    if (refresh) this.toRefresh = this.allTiles().filter(tile => tile.town);
    // One a frame: a town that has grown is built again, which takes a while.
    const next = this.toRefresh.shift();
    if (next?.town) this.refreshTown(next);
    this.chooseDetail(focus);
    this.showDistantTowns(focus);
    // A hidden town waits: it catches up on its changes when it comes into view.
    for (const tile of this.allTiles()) if (tile.town?.group.visible) tile.town.renderer.update(deltaTime, isNight);
    for (const tile of this.tiles) tile.town?.traffic?.setNight(isNight);
    this.flyPlanes(paused ? 0 : deltaTime);
    this.runTraffic(deltaTime, focus, paused);
  }

  /** Call last before drawing each frame: see CarManager.prepareDraw and CityRenderer.prepareDraw. */
  prepareDraw(camera: THREE.Camera, renderer?: THREE.WebGLRenderer): void {
    if (renderer) this.woods.prepareDraw(camera, renderer, this.overview);
    for (const { town } of this.allTiles()) {
      if (!town?.group.visible) continue;
      town.renderer.prepareDraw(camera);
      town.traffic?.prepareDraw(camera);
    }
  }

  /** Hide the towns past the draw distance, and draw those the camera is not looking at as impostors. */
  private chooseDetail(focus: { x: number; z: number } | null): void {
    const [near, far] = this.overview ? [OVERVIEW_NEAR, OVERVIEW_FAR] : [DETAIL_NEAR, DETAIL_FAR];
    for (const tile of this.tiles) {
      const town = tile.town;
      if (!town) continue;
      const away = focus ? this.distanceTo(tile, focus) : Infinity;
      town.group.visible = away <= this.drawDistance + DRAW_MARGIN;
      const distant = town.distant ? away > near : away > far;
      if (distant !== !!town.distant) {
        town.distant = distant;
        town.renderer.setDistant(distant);
      }
    }
  }

  /** Starts traffic in the towns the focus is near, stops it in the rest, and moves the cars. */
  private runTraffic(deltaTime: number, focus: { x: number; z: number } | null, paused: boolean): void {
    this.homeGround = getGround();
    for (const tile of this.tiles) {
      const town = tile.town;
      if (!town) continue;
      const away = focus ? this.distanceTo(tile, focus) : Infinity;
      const combatFires = (this.getTown(town.entry.cityId)?.emergencies ?? []).some(e => e.source === 'blast');
      if (!town.traffic && (this.trafficEnabled || combatFires) && away < TRAFFIC_ON) {
        town.traffic = new CarManager(tile.group);
        town.traffic.onVehicleExplosion = model => this.onVehicleExplosion?.(model);
        town.traffic.onEmergencyArrived = id => this.onEmergencyArrived?.(town.entry.cityId, id);
        town.traffic.onEmergencyResolved = id => this.onEmergencyResolved?.(town.entry.cityId, id);
        town.traffic.emergencyCrews = town.renderer.emergencyCrewControl();
        town.traffic.setEnabled(this.trafficEnabled);
        town.traffic.setMaxCars(this.townCars());
        town.traffic.setHidden(this.transportView);
        town.traffic.border = this.border(tile.dx, tile.dz);
        town.trains = new TrainManager(tile.group);
        town.trains.border = this.railBorder(tile.dx, tile.dz);
        const trains = town.trains;
        town.traffic.setCrossingClosedChecker((x, z) => trains.isCrossingClosed(x, z));
        town.traffic.setTrainHulls(() => trains.getCarHulls());
      } else if (town.traffic && ((!this.trafficEnabled && !combatFires) || away > TRAFFIC_OFF)) {
        this.stopTraffic(tile);
      }
      if (!town.traffic || paused) continue;
      const drawn = town.renderer.getOperatingCity();
      if (!drawn) continue;
      // The drawn town is only renewed when its buildings change; its commuters change every tick.
      const state = { ...drawn, resources: this.getTown(town.entry.cityId)?.resources ?? drawn.resources };
      // Combat fires also dispatch local crews in nearby owned towns.
      const traffic = town.traffic, trains = town.trains!, renderer = town.renderer;
      // Cars and trains stand on the roads and track as drawn: up on the bridge decks too.
      withGround(renderer.getDeckGround(), () => {
        traffic.update(deltaTime, { ...state, emergencies: (this.getTown(town.entry.cityId)?.emergencies ?? []).filter(e => e.source === 'blast') });
        trains.update(deltaTime, state);
        renderer.updateRailCrossings(trains.getClosedCrossings(), deltaTime);
      });
    }
  }

  /** The running traffic of the tile at this offset from the town on screen, and its ground. */
  private trafficAt(dx: number, dz: number): { traffic: CarManager; field: HeightField | null } | null {
    if (!dx && !dz) return this.homeTraffic && { traffic: this.homeTraffic, field: this.homeGround };
    const tile = this.byOffset.get(`${dx},${dz}`);
    return tile?.town?.traffic ? { traffic: tile.town.traffic, field: tile.town.renderer.getDeckGround() } : null;
  }

  /** The running trains of the tile at this offset from the town on screen, and its ground. */
  private trainsAt(dx: number, dz: number): { trains: TrainManager; field: HeightField | null } | null {
    if (!dx && !dz) return this.homeTrains && { trains: this.homeTrains, field: this.homeGround };
    const tile = this.byOffset.get(`${dx},${dz}`);
    return tile?.town?.trains ? { trains: tile.town.trains, field: tile.town.renderer.getDeckGround() } : null;
  }

  /**
   * The rail borders of the town at offset (dx, dz). A train leaving heading
   * `dir` goes into the town that way, through the portal on the same line of
   * track on its edge; one arriving heading `dir` comes from the town behind.
   */
  private railBorder(dx: number, dz: number): TrainBorder {
    const last = DEFAULT_GRID_SIZE - 1;
    const across = (tile: { x: number; z: number }, dir: number, leaving: boolean) => {
      const sign = leaving ? 1 : -1;
      return {
        ox: sign * DX[dir], oz: sign * DZ[dir],
        x: tile.x - sign * DX[dir] * last, z: tile.z - sign * DZ[dir] * last,
      };
    };
    return {
      joined: (tile, dir, leaving) => {
        const a = across(tile, dir, leaving);
        const other = this.trainsAt(dx + a.ox, dz + a.oz);
        return !!other && other.trains.hasPortal(a.x, a.z, dir, leaving ? 'in' : 'out');
      },
      handOff: (tile, dir, train) => {
        const a = across(tile, dir, true);
        const other = this.trainsAt(dx + a.ox, dz + a.oz);
        return other ? withGround(other.field, () => other.trains.receive(a.x, a.z, dir, train)) : null;
      },
    };
  }


  /**
   * The borders of the town at offset (dx, dz) with the towns around it. A gate
   * is joined when the town across runs its traffic and has the matching gate on
   * its own edge: cars leaving one way, or arriving the other.
   */
  private border(dx: number, dz: number): TrafficBorder {
    const last = DEFAULT_GRID_SIZE - 1;
    // A gate heading off the map is an exit, into the town across; one heading in is an entry, from it.
    const across = (gate: EdgeGate) => {
      const exit = gate.tile.x + DX[gate.dir] < 0 || gate.tile.x + DX[gate.dir] > last
        || gate.tile.z + DZ[gate.dir] < 0 || gate.tile.z + DZ[gate.dir] > last;
      const sign = exit ? 1 : -1;
      return {
        exit,
        ox: sign * DX[gate.dir], oz: sign * DZ[gate.dir],
        // The same road's edge cell on the other side of the border.
        x: gate.tile.x - sign * DX[gate.dir] * last, z: gate.tile.z - sign * DZ[gate.dir] * last,
      };
    };
    return {
      joined: gate => {
        const a = across(gate);
        const other = this.trafficAt(dx + a.ox, dz + a.oz);
        return !!other && other.traffic.hasGate(a.x, a.z, gate.dir, a.exit ? 'entry' : 'exit');
      },
      handOff: (gate, car) => {
        const a = across(gate);
        const other = this.trafficAt(dx + a.ox, dz + a.oz);
        if (!other) return false;
        const at = { ...car, x: car.x - a.ox * DEFAULT_GRID_SIZE, z: car.z - a.oz * DEFAULT_GRID_SIZE };
        return withGround(other.field, () => other.traffic.receive(a.x, a.z, gate.dir, at));
      },
    };
  }

  /** Cells from a point to the nearest edge of a tile; 0 inside it. */
  private distanceTo(tile: NeighbourTile, at: { x: number; z: number }): number {
    const x0 = tile.dx * DEFAULT_GRID_SIZE, z0 = tile.dz * DEFAULT_GRID_SIZE;
    const dx = Math.max(x0 - at.x, 0, at.x - x0 - DEFAULT_GRID_SIZE);
    const dz = Math.max(z0 - at.z, 0, at.z - z0 - DEFAULT_GRID_SIZE);
    return Math.hypot(dx, dz);
  }

  private stopTraffic(tile: NeighbourTile): void {
    tile.town?.traffic?.clear();
    tile.town?.trains?.clear();
    if (tile.town) tile.town.traffic = tile.town.trains = undefined;
  }

  clear(): void {
    this.airRoutes.reset();
    for (const tile of this.allTiles()) this.removeTile(tile);
    this.tiles = [];
    this.distantTiles = [];
    this.byOffset.clear();
    setDistantTownCutouts([]);
    this.activeKey = '';
    this.siteId = null;
    this.home = null;
    this.plantTrees();
  }

  private removeTile(tile: NeighbourTile): void {
    this.removeTown(tile);
    this.removeSkirt(tile);
    this.group.remove(tile.group);
    tile.ground.geometry.dispose();
    tile.ground.material.map?.dispose();
    tile.ground.material.dispose();
  }

  private createTile(siteId: SiteId, tile: TilePosition, dx: number, dz: number): NeighbourTile {
    const group = new THREE.Group();
    group.name = `region-tile-${tile.tx},${tile.tz}`;
    group.position.set(dx * SIZE, 0, dz * SIZE);
    // One segment per cell, triangulated like the active plot, so the ground matches HeightField.heightAt.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE, SIZE, DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 }),
    );
    applyGroundShader(ground.material);
    ground.position.set(SIZE / 2, REGION_GROUND_LIFT, SIZE / 2);
    ground.receiveShadow = true;
    group.add(ground);
    this.group.add(group);
    const neighbour: NeighbourTile = {
      key: tileKey(siteId, tile), dx, dz, tile, group, ground, field: null, outer: isOuter(dx, dz),
    };
    this.paintGround(siteId, neighbour);
    this.raiseTile(siteId, neighbour);
    return neighbour;
  }

  private raiseTiles(): void {
    if (!this.siteId) return;
    for (const tile of this.allTiles()) this.raiseTile(this.siteId, tile);
  }

  /**
   * Lay a tile's ground on its real terrain, and stand its town on it. Its
   * edges meet the active plot's and the other tiles' (see tileCornerElevations).
   */
  private raiseTile(siteId: SiteId, tile: NeighbourTile): void {
    const scale = terrainScale();
    const field = scale > 0 && hasSiteRegion(siteId) ? tileField(siteId, tile.tile, scale) : null;
    tile.field = field;
    const position = tile.ground.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      position.setY(i, field ? field.heightAt((position.getX(i) + SIZE / 2) / CELL_SIZE, (position.getZ(i) + SIZE / 2) / CELL_SIZE) : 0);
    }
    position.needsUpdate = true;
    tile.ground.geometry.computeVertexNormals();
    tile.ground.geometry.computeBoundingBox();
    tile.ground.geometry.computeBoundingSphere();
    tile.town?.renderer.setGround(field);
    if (tile.outer) tile.group.visible = field !== null;
  }

  /**
   * Grow the woods of every tile that has its real ground, the town on
   * screen's too, and fell those where something has been built since. The
   * road out of the town on screen runs through a gap in them.
   */
  private buildEditorTrees(grid: Grid | null): CountryTree[] {
    const raw = this.homeTerrainEdits?.trees;
    if (!raw || raw.length === 0) return [];
    const heightAt = this.homeGround ? (x: number, z: number) => this.homeGround!.heightAt(x, z) : undefined;
    const out: CountryTree[] = [];
    for (const t of raw) {
      if (grid && isTreeBlockedAt(grid, t.x, t.z, heightAt)) continue;
      const y = heightAt ? heightAt(t.x, t.z) : 0;
      if (y < TERRAIN_WATER_LEVEL) continue;
      out.push({
        x: t.x * CELL_SIZE,
        y,
        z: t.z * CELL_SIZE,
        pine: t.pine,
        angle: t.angle,
        scale: t.scale,
        color: t.color,
        roll: t.roll,
        shade: t.shade,
      });
    }
    return out;
  }

  private plantTrees(): void {
    const wanted = new Set<string>();
    const hasRegionWoods = Boolean(this.siteId && this.home && this.scale > 0 && hasSiteRegion(this.siteId));
    if (hasRegionWoods && this.siteId && this.home) {
      const siteId = this.siteId;
      this.woods.setSite(siteId);
      const plots = [
        { key: tileKey(siteId, this.home), dx: 0, dz: 0, tile: this.home, grid: this.homeGrid() },
        ...this.tiles.map(tile => ({
          key: tile.key, dx: tile.dx, dz: tile.dz, tile: tile.tile,
          grid: tile.town ? this.getTown(tile.town.entry.cityId)?.grid ?? null : null,
        })),
      ];
      for (const { key, dx, dz, tile, grid } of plots) {
        wanted.add(key);
        const isHome = dx === 0 && dz === 0;
        let grove = this.groves.get(key);
        if (grove?.scale !== this.scale) {
          // In the tile's own cells, so going to another town only moves them.
          const ground = { dx: 0, dz: 0, field: tileField(siteId, tile, this.scale), lift: REGION_GROUND_LIFT };
          grove = { trees: scatterTrees(siteId, tile, [ground]), scale: this.scale, cleared: '' };
          this.groves.set(key, grove);
        }
        const cleared = isHome
          ? `${grid ? builtHash(grid) : ''}:rev${this.homeTreeRevision}`
          : `${grid ? builtHash(grid) : ''}`;
        if (cleared !== grove.cleared) {
          grove.cleared = cleared;
          if (isHome) {
            const zones = this.homeTerrainEdits?.clearedTreeZones;
            const homeField = this.homeGround;
            const nativeTrees: CountryTree[] = [];
            for (const tree of grove.trees) {
              const cx = tree.x / CELL_SIZE;
              const cz = tree.z / CELL_SIZE;
              if (grid && !unbuilt(grid, cx, cz)) continue;
              if (grid && grid[Math.floor(cx)]?.[Math.floor(cz)]?.terrain === 'water') continue;
              if (isNativeTreeCleared(zones, cx, cz)) continue;
              const y = homeField ? homeField.heightAt(cx, cz) : tree.y;
              if (y < TERRAIN_WATER_LEVEL) continue;
              nativeTrees.push(homeField ? { ...tree, y } : tree);
            }
            const editorTrees = this.buildEditorTrees(grid);
            this.woods.setPlot(key, editorTrees.length ? [...nativeTrees, ...editorTrees] : nativeTrees);
          } else {
            this.woods.setPlot(key, grove.trees.filter(tree =>
              !grid || unbuilt(grid, tree.x / CELL_SIZE, tree.z / CELL_SIZE)));
          }
        }
        this.woods.movePlot(key, dx * SIZE, dz * SIZE);
        this.woods.showPlot(key, !!dx || !!dz || this.homeWooded);
      }
    } else {
      // Flat city or unloaded region: still render editor-planted trees via Woods!
      const grid = this.homeGrid();
      const editorTrees = this.buildEditorTrees(grid);
      if (editorTrees.length > 0) {
        const key = 'home-editor';
        wanted.add(key);
        this.woods.setSite(this.siteId ?? undefined);
        const cleared = `editor:${grid ? builtHash(grid) : ''}:rev${this.homeTreeRevision}`;
        let grove = this.groves.get(key);
        if (!grove || grove.cleared !== cleared) {
          grove = { trees: editorTrees, scale: this.scale, cleared };
          this.groves.set(key, grove);
          this.woods.setPlot(key, editorTrees);
        }
        this.woods.movePlot(key, 0, 0);
        this.woods.showPlot(key, this.homeWooded);
      }
    }
    for (const key of [...this.groves.keys()]) {
      if (wanted.has(key)) continue;
      this.groves.delete(key);
      this.woods.removePlot(key);
    }
  }


  /**
   * Draw every founded town of this site beyond the 5×5 window as a preview:
   * its tile's own ground with the town on it, kept as its impostor. Tiles
   * already drawn, in the window or as previews, are reused and only moved.
   */
  private syncDistantTowns(siteId: SiteId, world: WorldState | null): void {
    const home = this.home;
    if (!home) return;
    const wanted = new Map<string, { entry: WorldCityEntry; dx: number; dz: number }>();
    for (const entry of world?.cities ?? []) {
      if (entry.siteId !== siteId) continue;
      const tile = tileOf(entry);
      const dx = tile.tx - home.tx, dz = tile.tz - home.tz;
      if (Math.max(Math.abs(dx), Math.abs(dz)) <= REGION_RADIUS) continue;
      if (!this.getTown(entry.cityId)) continue;
      wanted.set(tileKey(siteId, tile), { entry, dx, dz });
    }
    const kept: NeighbourTile[] = [];
    for (const tile of this.distantTiles) {
      const want = wanted.get(tile.key);
      if (!want || (tile.town && tile.town.entry.cityId !== want.entry.cityId)) {
        this.removeTile(tile);
        continue;
      }
      wanted.delete(tile.key);
      this.placePreview(tile, want.dx, want.dz);
      kept.push(tile);
    }
    for (const [key, want] of wanted) {
      const tile = this.createTile(siteId, tileOf(want.entry), want.dx, want.dz);
      this.placePreview(tile, want.dx, want.dz);
      kept.push(tile);
    }
    this.distantTiles = kept;
    // Towns that came into the window from the previews are drawn as the region's towns again.
    for (const tile of this.tiles) if (tile.preview) this.markPreview(tile, false);
    for (const tile of this.distantTiles) {
      const want = (world?.cities ?? []).find(c => c.siteId === siteId && tileKey(siteId, tileOf(c)) === tile.key);
      if (want) this.syncPreviewTown(siteId, tile, want);
    }
    this.publishCutouts();
    this.updateSkirts();
  }

  /** Open the countryside under every preview drawn on its real ground. */
  private publishCutouts(): void {
    setDistantTownCutouts(this.distantTiles.filter(tile => tile.field).map(tile => ({ dx: tile.dx, dz: tile.dz })));
  }

  private placePreview(tile: NeighbourTile, dx: number, dz: number): void {
    this.stopTraffic(tile);
    if (tile.dx !== dx || tile.dz !== dz) {
      tile.dx = dx;
      tile.dz = dz;
      tile.group.position.set(dx * SIZE, 0, dz * SIZE);
      tile.town?.renderer.moved();
    }
    tile.outer = true;
    this.markPreview(tile, true);
  }

  /** Turn a tile into a distant preview, or back into one of the region's tiles. */
  private markPreview(tile: NeighbourTile, preview: boolean): void {
    tile.preview = preview;
    if (!preview) this.removeSkirt(tile);
    const town = tile.town;
    if (!town) return;
    if (preview) {
      town.distant = true;
      town.renderer.setDistant(true);
    } else if (town.distant) {
      // Let chooseDetail decide again from where the focus is.
      town.distant = false;
      town.renderer.setDistant(false);
    }
  }

  private syncPreviewTown(siteId: SiteId, tile: NeighbourTile, entry: WorldCityEntry): void {
    if (tile.town) {
      tile.town.entry = entry;
      return;
    }
    const state = this.getTown(entry.cityId);
    if (!state) return;
    const group = new THREE.Group();
    group.name = `town-${tile.key}`;
    tile.group.add(group);
    const renderer = new CityRenderer(group);
    renderer.setGround(tile.field);
    if (this.look) renderer.setLook(this.look);
    renderer.setTransportView(this.transportView);
    tile.town = { entry, renderer, group, signature: '', buildings: state.buildings.length, distant: true };
    renderer.setDistant(true);
    this.paintGround(siteId, tile, state.grid);
    this.refreshTown(tile);
  }

  /** Distant previews past the draw distance are hidden, like the region's towns; they always stay impostors. */
  private showDistantTowns(focus: { x: number; z: number } | null): void {
    for (const tile of this.distantTiles) {
      const town = tile.town;
      if (!town) continue;
      const away = focus ? this.distanceTo(tile, focus) : Infinity;
      town.group.visible = away <= this.drawDistance + DRAW_MARGIN;
      if (!town.distant) {
        town.distant = true;
        town.renderer.setDistant(true);
      }
    }
  }

  private skirtMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });

  private removeSkirt(tile: NeighbourTile): void {
    if (!tile.skirt) return;
    tile.skirt.removeFromParent();
    tile.skirt.geometry.dispose();
    tile.skirt = undefined;
  }

  /**
   * Close the gap between each preview's own ground and the countryside around
   * it, which is smoothed towards one level and so rarely meets it: a wall of
   * earth along every edge of the preview that no other drawn tile meets.
   */
  private updateSkirts(): void {
    const siteId = this.siteId, home = this.home;
    if (!siteId || !home) return;
    const scale = terrainScale();
    const apronKey = `${siteId}:${home.tx},${home.tz}:${scale}:${hasSiteRegion(siteId)}`;
    if (apronKey !== this.apronKey) {
      this.apronKey = apronKey;
      this.apron = null;
      if (scale > 0 && hasSiteRegion(siteId)) {
        const tiles: GroundTile[] = [{ dx: 0, dz: 0, field: tileField(siteId, home, scale), lift: 0 }];
        for (const tile of this.tiles) if (tile.field) tiles.push({ dx: tile.dx, dz: tile.dz, field: tile.field, lift: REGION_GROUND_LIFT });
        this.apron = regionApron(tiles);
      }
    }
    const drawn = new Set(['0,0', ...this.tiles.filter(t => t.field || scale === 0).map(t => `${t.dx},${t.dz}`), ...this.distantTiles.map(t => `${t.dx},${t.dz}`)]);
    for (const tile of this.distantTiles) {
      this.removeSkirt(tile);
      tile.group.visible = tile.field !== null || scale === 0;
      if (!tile.group.visible) continue;
      const positions: number[] = [];
      const colours: number[] = [];
      const colour = new THREE.Color();
      const field = tile.field;
      const top = (x: number, z: number) => (field ? field.heightAt(x / CELL_SIZE, z / CELL_SIZE) : 0) + REGION_GROUND_LIFT;
      const sides = [
        { dx: 0, dz: -1, at: (t: number) => [t, 0] },
        { dx: 1, dz: 0, at: (t: number) => [SIZE, t] },
        { dx: 0, dz: 1, at: (t: number) => [SIZE - t, SIZE] },
        { dx: -1, dz: 0, at: (t: number) => [0, SIZE - t] },
      ] as const;
      for (const side of sides) {
        if (drawn.has(`${tile.dx + side.dx},${tile.dz + side.dz}`)) continue;
        for (let i = 0; i < DEFAULT_GRID_SIZE; i++) {
          const [ax, az] = side.at(i * CELL_SIZE);
          const [bx, bz] = side.at((i + 1) * CELL_SIZE);
          const ay = top(ax, az), by = top(bx, bz);
          const ac = this.countrysideHeight(tile, ax, az, scale);
          const bc = this.countrysideHeight(tile, bx, bz, scale);
          // Tuck a little past the countryside so no crack opens between them.
          const ab = ac + (ac > ay ? 0.05 : -0.05), bb = bc + (bc > by ? 0.05 : -0.05);
          const quad = [[ax, ay, az], [bx, by, bz], [bx, bb, bz], [ax, ay, az], [bx, bb, bz], [ax, ab, az]];
          for (const [x, y, z] of quad) {
            positions.push(x, y, z);
            colour.setHex(y < TERRAIN_WATER_LEVEL ? 0x8f8466 : 0x7d6a4f);
            colours.push(colour.r, colour.g, colour.b);
          }
        }
      }
      if (!positions.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      geometry.computeVertexNormals();
      const skirt = new THREE.Mesh(geometry, this.skirtMaterial);
      skirt.name = 'distant-town-skirt';
      skirt.receiveShadow = true;
      tile.group.add(skirt);
      tile.skirt = skirt;
    }
  }

  /** The countryside's surface beside a preview, in world units: the apron once the region is drawn, else the flat decorative ground. */
  private countrysideHeight(tile: NeighbourTile, x: number, z: number, scale: number): number {
    if (this.apron && scale > 0) return this.apron.heightAt(tile.dx * SIZE + x, tile.dz * SIZE + z);
    return -0.3;
  }

  private paintGround(siteId: string, tile: NeighbourTile, grid?: CityState['grid']): void {
    const site = getSite(siteId);
    if (!site) return;
    tile.ground.material.map?.dispose();
    tile.ground.material.map = landTexture(site.id, grid, tile.tile);
    tile.ground.material.needsUpdate = true;
  }

  private repaintGrounds(siteId: string): void {
    for (const tile of this.allTiles()) {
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
      if (tile.town) {
        this.removeTown(tile);
        this.paintGround(siteId, tile);
      }
      const state = entry ? this.getTown(entry.cityId) : null;
      if (!entry || !state) continue;
      // Each town renderer owns its ground: this tile's.
      const group = new THREE.Group();
      group.name = `town-${tile.key}`;
      tile.group.add(group);
      const renderer = new CityRenderer(group);
      renderer.setGround(tile.field);
      if (this.look) renderer.setLook(this.look);
      renderer.setTransportView(this.transportView);
      tile.town = { entry, renderer, group, signature: '', buildings: state.buildings.length };
      this.paintGround(siteId, tile, state.grid);
      this.refreshTown(tile);
    }
  }

  /** Redraw a town only when its buildings have changed. */
  private refreshTown(tile: NeighbourTile): void {
    const town = tile.town!;
    const state = this.getTown(town.entry.cityId);
    if (!state) return;
    // A town that changes era is redrawn in its new era's buildings and distant colours.
    let signature = `${state.buildings.length}:${state.cultureId ?? ''}:`;
    for (const b of state.buildings) {
      const work = b.construction;
      signature += `${b.developmentLevel ?? 0},${b.density ?? ''},${b.upgradeLevel ?? 0},${b.farm?.use ?? ''}`;
      signature += `:${b.blastDamage ?? 0},${Boolean(b.blastFire)},${Boolean(b.blastFire?.collapsing)}`;
      if (work) signature += `:${work.start},${work.end},${work.crewPending ?? false},${work.queued ?? false}`;
      signature += ';';
    }
    signature += (state.emergencies ?? []).filter(e => e.source === 'blast').map(e => `${e.id}:${e.respondingAtTick ?? ''}`).join(',');
    if (signature === town.signature) {
      const previous = town.renderer.getOperatingCity()?.buildings;
      town.renderer.updateConstructionClock(state);
      if (previous !== town.renderer.getOperatingCity()?.buildings) town.explore = undefined;
      return;
    }
    town.signature = signature;
    town.renderer.syncState(state);
    town.explore = undefined;
    // New roads level the ground under them, so the map beneath changes with the layout.
    if (state.buildings.length !== town.buildings) {
      town.buildings = state.buildings.length;
      this.paintGround(state.siteId!, tile, state.grid);
    }
  }

  private removeTown(tile: NeighbourTile): void {
    if (!tile.town) return;
    this.stopTraffic(tile);
    tile.town.renderer.clear();
    tile.town.group.removeFromParent();
    tile.town = undefined;
  }
}
