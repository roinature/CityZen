import { BuildingCollapse } from './BuildingCollapse.js';
import { BuildingDamageEffects } from './BuildingDamageEffects.js';
import { parcelOverlay } from './ParcelOverlay.js';
import type { PascalBuilding } from './explore/PascalInterior.js';
import type { BusControl, CabControl, CrowdHit, CrowdStriker, Walker } from './people/Crowd.js';
import type { PropHit } from './KnockableProps.js';
import * as THREE from 'three';
import { alignModelToRoad, roadFitObstacle } from './RoadAlignment.js';
import { freeformTransportKey } from '@cityzen/shared';
import { buildFreeformTransport, disposeFreeformTransport } from './FreeformTransportSurface.js';
import { hasAirport } from './Airport.js';
import { isBuildingModelReady, loadBuildingModel } from './ImportedBuildings.js';
import { AirTraffic } from './AirTraffic.js';
import {
  getCropSeason, type CropSeason, operatingCity, isUnderConstruction, GAME_MS_PER_TICK, TICK_INTERVAL_MS, CELL_SIZE, DEFAULT_GRID_SIZE, buildingFootprint, getBuildingUtilityLayer, getEffectiveSize, getServiceSeries, hasMarinaSuperyachtAccess, isRailStation,
  BuildingType, isCityWall, resolveCultureStreetNaming, routeBusLine, type CityState, type Grid, type PlacedBuilding, type UtilityGridReport, type UtilityLayer,
  type HeightField,
} from '@cityzen/shared';
import { connectWaterfrontToShore } from './MaritimeModels.js';
import { CityBuildings, type GridRect } from './CityBuildings.js';
import { CITY_STYLES, type CityStyle, type CityStyleId } from './CityStyle.js';
import { indexRoads, RoadSurface, type RoadMap } from './RoadSurface.js';
import { RailSurface } from './RailSurface.js';
import { BridgeStructures } from './BridgeStructures.js';
import { freightPortOperations } from './FreightPortOperations.js';
import { FestivalArenas, festivalGround } from './FestivalArena.js';
import { RiverLife, ghatSteps } from './RiverGhat.js';
import type { CrewedBoat } from './BoatManager.js';
import { createServiceModel, facesDriveway, hasServiceModel, modelObstacles, serviceFront } from './ServiceModels.js';
import { buildCivicGarageBayMesh, findDepotDriveway, isFleetBuilding } from './DepotDriveway.js';
import { StreetFurniture } from './StreetFurniture.js';
import type { StreetBikes } from './BikeRacks.js';
import type { Pastures } from './explore/HorseKeeper.js';
import { settleSnow, snowCover } from './snowCover.js';
import { landClimateKey } from './landClimate.js';
import { WildGrass } from './WildGrass.js';
import { UtilityOverlay } from './UtilityOverlay.js';
import { ServiceCoverageOverlay, ServiceSeriesFocus, type ServiceFilter } from './ServiceCoverageOverlay.js';
import { EmergencyEffects } from './EmergencyEffects.js';
import { WorkerFigures } from './people/WorkerFigures.js';
import { ServiceReactionEffects } from './ServiceReactionEffects.js';
import { CityWalls } from './CityWalls.js';
import { getWallKit, loadWallKit } from './WallKit.js';
import { GermanyPrologueDressing } from './GermanyPrologueDressing.js';
import type { HistoricalSymbolsSetting } from './historicalSymbols.js';
import { ObstacleMap, type Obstacle } from './explore/ObstacleMap.js';
import type { CrowdReactions } from './explore/ExploreWorld.js';
import { ConstructionSites } from './ConstructionSites.js';
import { groundAt, withGround } from './ground.js';
import { analyzeRoadElevation, isDeckGround, type DeckGround, raiseBridgeDecks } from './bridgeDeck.js';
import { gradeCityTerrain } from './terrainGrading.js';
import { TunnelStructures } from './TunnelStructures.js';
import { isTransportType } from './transportView.js';
import { TownImpostor } from './TownImpostor.js';
import { dlcModelOf, landmarkSilhouette, mergeLandmarks } from './LandmarkSilhouette.js';
import { impostorPaletteKey, resolveImpostorPalette } from './eraWorld.js';
import type { Massing } from './CityBuildings.js';
import { resolveTownCulture } from '../cart/cultureRegistry.js';
import { getActiveDLCBuildingModel } from './DLCBuildingModels.js';
import { hasParkingStructure } from './ParkingLayout.js';

const NIGHT_FADE_SECONDS = 1.2;

function selectionVariantKey(b: PlacedBuilding): string {
  return `${b.id}:${b.position.x},${b.position.z}:${b.orientation ?? ''}${b.heading ?? ''}:${b.upgradeLevel ?? 0}`;
}

export interface CityLook {
  style: CityStyleId;
  /** Multiplier on building heights. */
  skyline: number;
  crossings: boolean;
  trees: boolean;
}

/** Seconds between looks for new models for snow to settle on. */
const SNOW_SECONDS = 0.5;

export class CityRenderer {
  private construction = new ConstructionSites();
  private operating: CityState | null = null;
  private clockSample = -1;
  private constructionElapsed = 0;
  private nextOpening = Infinity;
  private boundBuildings?: number;
  private buildings = new CityBuildings();
  private cropSeason: CropSeason = 'spring';
  private railSurface = new RailSurface();
  private freeformTransport = new THREE.Group();
  private bridges = new BridgeStructures();
  private tunnels = new TunnelStructures();
  private walls = new CityWalls();
  private prologueDressing = new GermanyPrologueDressing();
  private furniture = new StreetFurniture();
  private wildGrass = new WildGrass();
  /** The open land under buildings' yards when the grass was last scattered; undefined when it must be again. */
  private grassSpread?: string;
  private snowWait = 0;
  private utilities = new UtilityOverlay();
  private waterImports = '[]';
  /** Raw ungraded site terrain passed from Terrain.ts / RegionView.ts. */
  private rawGround: HeightField | null = null;
  /** Graded city terrain (small bumps leveled under buildings & roads). */
  private ground: HeightField | null = null;
  /** Optional hook so Terrain.ts updates its mesh vertices and tunnel portal cutouts. */
  onTerrainGraded: ((graded: HeightField | null, deck: DeckGround | undefined) => void) | null = null;
  /** The ground with the town's bridge decks and their ramps raised into it: what roads and traffic stand on. */
  private deck: HeightField | null = null;
  private serviceCoverage = new ServiceCoverageOverlay();
  private seriesFocus = new ServiceSeriesFocus();
  private placementFocus: { type: BuildingType; excludeId: string | null } | null = null;
  private emergencies = new EmergencyEffects();
  private workers = new WorkerFigures(true);
  private serviceReactions = new ServiceReactionEffects();
  private festivals = new FestivalArenas();
  private river = new RiverLife();
  private surface: THREE.Mesh | null = null;
  private roadSurface = new RoadSurface();
  private blastDamage = new BuildingDamageEffects();
  private collapsePoses = new BuildingCollapse();
  /** Building types whose lots are bare while their model is fetched. */
  private modelsLoading = new Set<string>();
  private townCultureId: string | undefined;
  private townEraRules: import('@cityzen/shared').CultureEraRules | undefined;
  readonly airTraffic = new AirTraffic((x, z, radius) => this.topNear(x, z, radius));
  private rotors: THREE.Object3D[] = [];
  private models = new Map<string, { group: THREE.Group; variant: string; type: BuildingType }>();
  private state: CityState | null = null;
  private needsSync = false;
  private surfaceKey = '';
  private layoutKey = '';
  private furnitureKey = '';
  private night = 0;
  private activeLayer: UtilityLayer = 'surface';
  private look: CityLook = { style: 'classic', skyline: 1, crossings: true, trees: true };
  private obstacles: ObstacleMap | null = null;
  private obstacleFootprints: readonly Obstacle[] | null = null;
  private obstacleConstructionRev = -1;
  private selectionGroup: THREE.Group | null = null;
  /** Seen from afar, the town is drawn as its impostor (see TownImpostor). */
  private distant = false;
  /** Active-city overview zoom hid sub-pixel wild grass. */
  private overviewGrassHidden = false;
  private impostor: TownImpostor | null = null;
  /** What the impostor was built from, to build it again when the town changes. */
  private impostorMassing: readonly Massing[] | null = null;
  /** The era palette the impostor was tinted with, to tint it again when the town's era or its pack changes. */
  private impostorEraKey = '';
  /** The Transport layer: only roads, railways and the buildings that serve them are drawn. */
  private transportView = false;
  private selectionId: string | null = null;
  private selectionVariant = '';
  private selectionPulse = 0;

  constructor(private scene: THREE.Object3D) {
    this.furniture.setDecks(() => this.buildings.getFootprints());
    this.furniture.crowd.setObstacles(() => this.obstacles);
    this.furniture.crowd.setWaterChecker((x, z) => this.state?.grid[Math.floor(x)]?.[Math.floor(z)]?.terrain === 'water');
    this.furniture.crowd.setGroundLookup((x, z) => groundAt(x, z) / CELL_SIZE);
    scene.add(
      this.blastDamage.group,
      this.construction.group,
      this.buildings.group,
      this.buildings.transportPlinths,
      this.railSurface.group,
      this.freeformTransport,
      this.bridges.group,
      this.tunnels.group,
      this.walls.group,
      this.prologueDressing.group,
      this.furniture.group,
      this.wildGrass.group,
      this.utilities.powerLinesGroup,
      this.utilities.aqueductsGroup,
      this.utilities.layerGroup,
      this.serviceCoverage.group,
      this.seriesFocus.group,
      this.emergencies.group,
      this.workers.group,
      this.serviceReactions.group,
      this.festivals.group,
      this.river.group,
      this.airTraffic.group,
    );
  }

  setActiveLayer(layer: UtilityLayer): UtilityGridReport | null {
    return this.onGround(() => {
      this.activeLayer = layer;
      const opacity = this.layerOpacity();
      this.buildings.setLayerOpacity(opacity);
      this.applyModelsOpacity(opacity);
      return this.utilities.setActiveLayer(layer, this.operating);
    });
  }

  /** Show/hide the Services map layer: one service's radius of effect, or resident happiness. */
  setServiceView(active: boolean, filter: ServiceFilter = 'happiness'): void {
    return this.onGround(() => {
      const wasActive = this.serviceCoverage.isActive();
      this.serviceCoverage.setView(active, filter, this.operating);
      this.refreshSeriesFocus();
      if (wasActive !== active) {
        const opacity = this.layerOpacity();
        this.buildings.setLayerOpacity(opacity);
        this.applyModelsOpacity(opacity);
      }
    });
  }

  /** Show/hide the Transport map layer: the town's roads and railways without the buildings, trees, street props, people or planes. */
  setTransportView(active: boolean): void {
    if (active === this.transportView) return;
    this.onGround(() => {
      this.transportView = active;
      this.construction.transportOnly = active;
      this.syncImpostor();
    });
  }

  /**
   * The building type being placed (or moved, with its id excluded). For a
   * service building, every placed building in its series shows its radius.
   */
  setPlacementFocus(type: BuildingType | null, excludeId: string | null = null): void {
    return this.onGround(() => {
      this.placementFocus = type ? { type, excludeId } : null;
      this.refreshSeriesFocus();
    });
  }

  /** Series rings follow the placement tool first, then the selected building. */
  private refreshSeriesFocus(): void {
    // The Services layer already draws every radius.
    if (this.serviceCoverage.isActive()) {
      this.seriesFocus.update(null, null);
      return;
    }
    const placementSeries = this.placementFocus ? getServiceSeries(this.placementFocus.type) : null;
    if (placementSeries) {
      this.seriesFocus.update(this.operating, placementSeries, null, this.placementFocus!.excludeId);
      return;
    }
    const selected = this.selectionId ? this.state?.buildings.find(b => b.id === this.selectionId) : undefined;
    this.seriesFocus.update(this.operating, selected ? getServiceSeries(selected.type) : null, selected?.id ?? null);
  }

  isServiceViewActive(): boolean {
    return this.serviceCoverage.isActive();
  }

  getServiceCoverageReport() {
    return this.serviceCoverage.getLastReport();
  }

  private layerOpacity(): number {
    const layer = this.activeLayer;
    if (layer === 'water' || layer === 'sewage') return 0.24;
    if (layer === 'power') return 0.65;
    return this.serviceCoverage.isActive() ? 0.6 : 1.0;
  }

  getActiveLayer(): UtilityLayer {
    return this.activeLayer;
  }

  isTransportView(): boolean {
    return this.transportView;
  }

  getUtilityReport(): UtilityGridReport | null {
    return this.utilities.getLastReport();
  }

  /** Fades models for the active layer view; buildings that belong to the open utility layer stay solid. */
  private applyModelsOpacity(layerOpacity: number): void {
    this.airTraffic.setOpacity(layerOpacity);
    this.walls.setOpacity(layerOpacity);
    for (const { group: model, type } of this.models.values()) {
      const ownLayer = this.activeLayer !== 'surface' && getBuildingUtilityLayer(type) === this.activeLayer;
      const opacity = ownLayer ? 1 : layerOpacity;
      const translucent = opacity < 0.99;
      model.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          mat.transparent = translucent;
          mat.opacity = opacity;
          mat.depthWrite = !translucent;
          mat.needsUpdate = true;
        }
      });
    }
  }

  setHistoricalSymbols(setting: HistoricalSymbolsSetting): void {
    this.prologueDressing.setHistoricalSymbols(setting);
  }

  setLook(look: CityLook): void {
    if (JSON.stringify(look) === JSON.stringify(this.look)) return;
    if (look.style !== this.look.style) this.syncModels([], CITY_STYLES[look.style]);
    this.look = look;
    this.surfaceKey = '';
    this.layoutKey = '';
    this.furnitureKey = '';
    this.needsSync = true;
  }

  /**
   * The ground this town stands on; null draws it flat. The town on screen
   * gets its tile's ground from Terrain.ts, a neighbour its own tile's. Every
   * method that builds geometry runs on it (see onGround), so roads, props
   * and overlays follow this town's hills, whichever town is on screen.
   */
  setGround(field: HeightField | null): void {
    const ground = field && field.scale > 0 ? field : null;
    if (ground === this.rawGround) return;
    this.rawGround = ground;
    this.ground = ground;
    this.deck = ground;
    this.onGround(() => this.refreshGround());
  }

  /** The object this town is drawn in has moved, as when the player goes to the town next door. */
  moved(): void {
    // The impostor is measured in world space, against this (see syncImpostor).
    this.scene.updateWorldMatrix(true, true);
    this.construction.place();
  }

  getGround(): HeightField | null {
    return this.rawGround;
  }

  /** The tile's terrain after auto-leveling small bumps under buildings and roads. */
  getGradedGround(): HeightField | null {
    return this.ground;
  }

  /** The ground the town's roads and traffic stand on: its ground with the bridge decks raised. */
  getDeckGround(): HeightField | null {
    return this.deck;
  }

  /** Run code that reads world/ground.ts against this town's ground. */
  /**
   * Where this town's traffic is (in cells), so people wait for a gap before
   * crossing, and the pedestrian signals at junctions with lights.
   */
  setTraffic(
    cars: () => readonly { readonly x: number; readonly z: number }[],
    signal: (x: number, z: number, walkAlongX: boolean) => 'walk' | 'wait' | null,
  ): void {
    this.furniture.setTraffic(cars, signal);
  }

  emergencyCrewControl() { return this.workers.vehicleControl(); }

  /** The horses in the town's pastures, for someone exploring to ride. */
  pastures(): Pastures { return this.buildings.pastures; }

  /** The bikes standing in the town's streets, for someone exploring on foot to ride. */
  streetBikes(): StreetBikes { return this.furniture.streetBikes; }

  /**
   * The vehicles on the move (cells, cells/s), which knock down the people they
   * hit; `onHit` hears of each hit, with its strength from 0 to 1.
   */
  setStrikers(strikers: () => readonly CrowdStriker[], onHit: ((hit: CrowdHit) => void) | null): void {
    this.furniture.setStrikers(strikers, onHit);
  }

  /** Who to tell when a car knocks over a bin, bench, street sign or lamp post. */
  setPropHitListener(listener: ((hit: PropHit) => void) | null): void {
    this.furniture.setPropHitListener(listener);
  }

  /** How loud broken hydrants gush at the camera, 0 to 1. */
  waterGush(): number {
    return this.furniture.waterGush();
  }

  /** The town's line buses, for people at the stops to board and leave. */
  setBusControl(control: BusControl | null): void {
    this.furniture.crowd.setBusControl(control);
  }

  /** The town's cabs, for people to hail and ride. */
  setCabControl(control: CabControl | null): void {
    this.furniture.crowd.setCabControl(control);
  }

  /** People aboard a line's buses and waiting at its stops right now. */
  lineRidership(lineId: string): { riding: number; waiting: number } {
    return this.furniture.crowd.lineRidership(lineId);
  }

  /** The demonstration going on in this town, if any. */
  protest(): { building: string; protesters: number; rallying: number } | null {
    return this.furniture.crowd.protest();
  }

  /** Starts a demonstration outside a government building now; false if one is already on or nobody can walk there. */
  startProtest(buildingId: string): boolean {
    return this.furniture.crowd.startProtest(buildingId);
  }

  /** Active congregational worship gathering in this town, if any. */
  worship() {
    return this.furniture.crowd.worship();
  }

  /** Believers currently heading to or worshipping at a specific temple or sacred site. */
  worshippersAt(buildingId: string) {
    return this.furniture.crowd.worshippersAt(buildingId);
  }

  /** Starts a congregational worship gathering outside a temple or sacred site. */
  startWorship(buildingId: string): boolean {
    return this.furniture.crowd.startWorship(buildingId);
  }

  /** Everyone out walking in town, for a bullet to find. */
  walkers(): readonly Walker[] {
    return this.furniture.crowd.walkers;
  }

  /** Soft radial separation between the walking player and nearby crowd pedestrians. */
  separateCrowd(x: number, z: number, radius: number): { dx: number; dz: number } {
    const street = this.furniture.crowd.separateFrom(x, z, radius), arena = this.festivals.separateFrom(x, z, radius), ghat = this.river.separateFrom(x, z, radius);
    return { dx: street.dx + arena.dx + ghat.dx, dz: street.dz + arena.dz + ghat.dz };
  }

  /** One of `walkers()` is shot, by a bullet going the way of the unit vector (dx, dz). */
  shootWalker(walker: Walker, dx: number, dz: number, power: number): boolean {
    return this.furniture.crowd.shoot(walker, dx, dz, power);
  }

  /** How the people in the street take the player waving, threatening or shooting; places in cells. */
  readonly crowdReactions: CrowdReactions = {
    greet: (x, z, dx, dz) => this.furniture.crowd.greet(x, z, dx, dz),
    threaten: (x, z, dx, dz) => this.furniture.crowd.threaten(x, z, dx, dz),
    startle: (x, z, radius) => this.furniture.crowd.startle(x, z, radius),
  };

  /** An ambulance is on its way to someone knocked down: they lie there until it takes them. */
  awaitHelp(fallenId: number): void {
    this.furniture.crowd.awaitHelp(fallenId);
  }

  /** The ambulance took away someone knocked down. */
  takeAwayFallen(fallenId: number): void {
    this.furniture.crowd.takeAway(fallenId);
  }

  /** Whether someone is walking over a crossing on this road cell: traffic stops short of it. */
  isPedestrianCrossing(x: number, z: number): boolean {
    return this.furniture.crowd.isCrossing(x, z);
  }

  /**
   * Draws the town as seen from afar: its buildings and models as one
   * impostor, simple trees, and no people, small street props or building
   * sites. Nothing but the windows' night light, planes, and roads and
   * track being laid, changes from frame to frame.
   */
  setDistant(distant: boolean): void {
    if (distant === this.distant) return;
    this.onGround(() => {
      this.distant = distant;
      this.furniture.setDistant(distant);
      this.wildGrass.group.visible = !distant && !this.overviewGrassHidden;
      this.syncImpostor();
    });
  }

  /** Adjusts active-city street props, trees and wild grass for overview zoom distance. */
  setOverviewZoom(frustumSize: number, exploring: boolean): void {
    this.furniture.setOverviewZoom(frustumSize, exploring);
    const hideGrass = !exploring && (this.overviewGrassHidden ? frustumSize >= 40 : frustumSize >= 46);
    if (hideGrass !== this.overviewGrassHidden) {
      this.overviewGrassHidden = hideGrass;
      this.wildGrass.group.visible = !this.distant && !hideGrass;
      this.showFestivals();
    }
  }

  /** Boats whose crews and passengers are drawn with the people of the ghats. */
  setCrewedBoats(boats: () => readonly CrewedBoat[]): void {
    this.river.boats = boats;
  }

  /** The people of the festival arenas and ghats are too small to see where the grass is. */
  private showFestivals(): void {
    this.river.group.visible = this.festivals.group.visible = !this.distant && !this.transportView && !this.overviewGrassHidden;
  }

  /** Call last before drawing each frame, paused or not: draws plants and houses as detailed as they look. */
  prepareDraw(camera: THREE.Camera): void {
    if (!this.distant) this.buildings.prepareDraw(camera);
    this.roadSurface.prepareDraw(camera, this.distant);
    this.furniture.prepareDraw(camera);
    this.festivals.prepareDraw(camera);
    this.river.prepareDraw(camera);
    this.utilities.prepareDraw(camera);
    if (!this.distant && !this.overviewGrassHidden) this.wildGrass.prepareDraw(camera);
  }

  isDistant(): boolean {
    return this.distant;
  }

  /** Show the impostor in place of the full town while distant, built from the town as it stands. */
  private syncImpostor(): void {
    const transport = this.transportView;
    // The Transport layer hides what the impostor stands in for.
    const massing = this.distant && !transport ? this.buildings.getMassing() : null;
    this.buildings.group.visible = !massing && !transport;
    this.buildings.transportPlinths.visible = transport;
    this.construction.group.visible = !this.distant;
    this.furniture.group.visible = !transport;
    this.walls.group.visible = !transport;
    this.utilities.powerLinesGroup.visible = !transport;
    this.utilities.aqueductsGroup.visible = !transport;
    this.emergencies.group.visible = !transport;
    this.blastDamage.group.visible = !massing && !transport;
    this.serviceReactions.group.visible = !transport;
    this.airTraffic.group.visible = !transport;
    this.workers.group.visible = !this.distant;
    this.showFestivals();
    for (const { group, type } of this.models.values()) group.visible = (!massing || keepsModel(type)) && (!transport || isTransportType(type));
    // Each town is drawn from afar in its own era's colours, not the era of the town on screen.
    const era = resolveImpostorPalette(resolveTownCulture(this.state?.cultureId));
    const eraKey = impostorPaletteKey(era);
    if (massing === this.impostorMassing && eraKey === this.impostorEraKey) return;
    this.impostorMassing = massing;
    this.impostorEraKey = eraKey;
    this.disposeImpostor();
    if (!massing) return;
    const solids = this.buildings.getFootprints().filter(o => o.walkable);
    const toLocal = this.scene.matrixWorld.clone().invert();
    const landmarks: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] = [];
    const box = new THREE.Box3();
    const addSolid = (object: THREE.Object3D) => {
      box.setFromObject(object);
      if (box.isEmpty()) return;
      box.applyMatrix4(toLocal);
      solids.push({
        x0: box.min.x / CELL_SIZE, x1: box.max.x / CELL_SIZE, z0: box.min.z / CELL_SIZE, z1: box.max.z / CELL_SIZE,
        base: box.min.y / CELL_SIZE, top: (box.max.y - box.min.y) / CELL_SIZE,
      });
    };
    for (const { group, type } of this.models.values()) {
      if (keepsModel(type)) continue;
      // A pack's landmark keeps its outline; only the pad it stands on is boxed.
      const model = dlcModelOf(group);
      const silhouette = model && landmarkSilhouette(model);
      if (silhouette) {
        landmarks.push({ geometry: silhouette, matrix: toLocal.clone().multiply(model.matrixWorld) });
        for (const part of group.children) if (part !== model.parent) addSolid(part);
        continue;
      }
      // One box would bury the line running through a station, depot or yard: box each of its parts.
      if (isRailStation(type)) group.traverse(part => { if (part instanceof THREE.Mesh) addSolid(part); });
      else addSolid(group);
    }
    this.impostor = new TownImpostor(massing, solids, this.buildings.nightUniform, CITY_STYLES[this.look.style].concrete, era, mergeLandmarks(landmarks));
    this.scene.add(this.impostor.group);
    this.construction.bind(this.impostor.group);
  }

  private disposeImpostor(): void {
    this.impostor?.dispose();
    this.impostor = null;
  }

  private onGround<T>(fn: () => T): T {
    return withGround(this.deck, fn);
  }

  /** The ground changed: stand everything on it again. */
  private refreshGround(): void {
    this.syncModels([], CITY_STYLES[this.look.style]);
    this.surfaceKey = '';
    this.layoutKey = '';
    this.furnitureKey = '';
    this.needsSync = true;
    // Overlays draped over the old ground are drawn again over the new one.
    this.emergencies.clear();
    this.blastDamage.clear();
    this.seriesFocus.clear();
    this.refreshSeriesFocus();
    if (this.serviceCoverage.isActive() && this.state) this.serviceCoverage.rebuild(this.operating ?? this.state);
  }

  syncState(state: CityState): void {
    if (this.state && this.state.id !== state.id) {
      this.clearConstruction(); this.collapsePoses.reset(); this.blastDamage.clear();
    }
    this.construction.reconcile(state.buildings);
    this.state = state;
    this.refreshOperatingCity(state);
    this.needsSync = true;
  }

  getOperatingCity(): CityState | null {
    if (this.state && this.operating && this.state !== this.operating) {
      this.operating.emergencies = this.state.emergencies;
      this.operating.resources = this.state.resources;
    }
    return this.operating;
  }

  private refreshOperatingCity(state: CityState): void {
    const activeRules = this.state?.eraRules ?? resolveTownCulture(this.state?.cultureId).rules;
    const withRules = activeRules && state.eraRules !== activeRules
      ? { ...state, eraRules: activeRules }
      : state;
    this.operating = operatingCity(withRules);
    this.nextOpening = Infinity;
    for (const b of state.buildings) {
      if (b.construction && !b.construction.crewPending && !b.construction.queued && isUnderConstruction(b, state.clock?.gameTimeMs ?? 0)) {
        this.nextOpening = Math.min(this.nextOpening, b.construction.end);
      }
    }
  }

  updateConstructionClock(state: CityState): void {
    if (this.cropSeason !== getCropSeason(state.clock?.gameDay ?? 0)
      && state.buildings.some(b => b.farm?.use === 'crops')) this.needsSync = true;
    // Water starting or ceasing to come in from a neighbour changes which lots have any.
    const imports = JSON.stringify(state.resources.waterImports ?? []);
    const waterChanged = this.state?.id === state.id && imports !== this.waterImports;
    this.waterImports = imports;
    if (this.operating === this.state) this.operating = state;
    this.state = state;
    if (state.clock && state.clock.gameTimeMs >= this.nextOpening) {
      this.refreshOperatingCity(state);
      this.onGround(() => {
        this.syncAirTraffic();
        this.syncFestivals();
        this.refreshSeriesFocus();
        this.utilities.rebuild(this.operating!);
        if (this.serviceCoverage.isActive()) this.serviceCoverage.rebuild(this.operating!);
      });
    } else if (this.operating && this.operating !== state) {
      Object.assign(this.operating, { resources: state.resources, tick: state.tick, clock: state.clock, emergencies: state.emergencies });
    }
    if (waterChanged && this.operating) this.onGround(() => this.utilities.rebuild(this.operating!));
  }

  clearConstruction(): void {
    this.operating = null;
    this.clockSample = -1;
    this.nextOpening = Infinity;
    this.boundBuildings = undefined;
    this.construction.clear();
  }

  private bindConstruction(): void {
    // Beneath the construction shader, so that the snow is still there when the work is done.
    this.settleSnow();
    this.construction.bind(this.buildings.group);
    this.construction.bind(this.buildings.transportPlinths);
    this.boundBuildings = this.buildings.revision;
    if (this.surface) this.construction.bind(this.surface);
    this.construction.bind(this.railSurface.group, 'rail');
    this.construction.bind(this.bridges.group, 'bridge');
    this.construction.bind(this.furniture.group);
    if (this.impostor) this.construction.bind(this.impostor.group);
    for (const model of this.models.values()) this.construction.bind(model.group);
  }

  /** Only confirmed new placements react; loading, moving and upgrading do not. */
  reactToServicePlacements(buildings: readonly PlacedBuilding[]): void {
    return this.onGround(() => {
      if (!this.state) return;
      for (const building of buildings) this.serviceReactions.emit(building, this.state.grid.length);
    });
  }

  highlightZones(highlight: boolean): void {
    this.buildings.highlightZones(highlight);
  }

  setPreviewClearance(rect: GridRect | null): void {
    this.buildings.setPreviewClearance(rect);
  }

  /** Includes every zoning tile belonging to a developed building. */
  getPascalBuilding(building: PlacedBuilding) {
    return this.buildings.getPascalBuilding(building);
  }

  getPascalBuildingByKey(key: string) {
    return this.buildings.getPascalBuildingByKey(key);
  }

  setPascalDesign(lotId: string, interior: PascalBuilding): void {
    this.buildings.setPascalDesign(lotId, interior);
    this.needsSync = true;
  }

  clearPascalDesigns(): void {
    this.buildings.clearPascalDesigns();
    this.needsSync = true;
  }

  getBuildingFootprint(building: PlacedBuilding): GridRect {
    return this.buildings.getDevelopedLot(building)
      ?? buildingFootprint(building);
  }

  private selectedVariant(building: PlacedBuilding): string {
    const { x, z, w, d } = this.getBuildingFootprint(building);
    return `${selectionVariantKey(building)}:${x},${z},${w},${d}`;
  }

  /** Highlights the footprint of the currently inspected building in 3D. */
  setSelectedBuilding(building: PlacedBuilding | null): void {
    return this.onGround(() => {
      this.clearSelectionHighlight();
      if (!building) {
        this.refreshSeriesFocus();
        return;
      }
      this.selectionId = building.id;
      this.selectionVariant = this.selectedVariant(building);
      this.selectionPulse = 0;
      if (building.parcel) {
        const group = parcelOverlay(building.parcel.boundary, 0x69f0ae, .22, this.ground);
        group.name = 'selected-building-highlight'; this.selectionGroup = group; this.scene.add(group); this.refreshSeriesFocus(); return;
      }
      const { x, z, w: effW, d: effD } = this.getBuildingFootprint(building);
      const w = effW * CELL_SIZE;
      const d = effD * CELL_SIZE;
      const group = new THREE.Group();
      group.name = 'selected-building-highlight';

      const padMat = new THREE.MeshBasicMaterial({
        color: 0xa7dfb8,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.02, d * 1.02).rotateX(-Math.PI / 2), padMat);
      pad.position.y = 0.048;
      pad.renderOrder = 14;
      group.add(pad);

      const borderMat = new THREE.MeshBasicMaterial({
        color: 0x69f0ae,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      const t = 0.065 * CELL_SIZE;
      const hw = (w * 1.03) / 2;
      const hd = (d * 1.03) / 2;
      const addBar = (bw: number, bd: number, x: number, z: number) => {
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(bw, bd).rotateX(-Math.PI / 2), borderMat.clone());
        bar.name = 'selection-border';
        bar.position.set(x, 0.054, z);
        bar.renderOrder = 15;
        group.add(bar);
      };
      addBar(w * 1.03, t, 0, -hd + t / 2);
      addBar(w * 1.03, t, 0, hd - t / 2);
      addBar(t, d * 1.03 - t * 2, -hw + t / 2, 0);
      addBar(t, d * 1.03 - t * 2, hw - t / 2, 0);
      borderMat.dispose();

      group.position.set(
        x * CELL_SIZE + w / 2,
        this.ground?.padY({ x, z, w: effW, d: effD }) ?? 0,
        z * CELL_SIZE + d / 2,
      );
      this.selectionGroup = group;
      this.scene.add(group);
      // Neighbourhood services: the selection and the rest of its series show their radius.
      this.refreshSeriesFocus();
    });
  }

  private clearSelectionHighlight(): void {
    this.selectionId = null;
    this.selectionVariant = '';
    if (!this.selectionGroup) return;
    this.scene.remove(this.selectionGroup);
    disposeModel(this.selectionGroup);
    this.selectionGroup = null;
  }

  updateRailCrossings(closedKeys: ReadonlySet<string>, dt: number): void {
    return this.onGround(() => {
      this.railSurface.updateCrossings(closedKeys, dt);
    });
  }

  /** In a snowy climate, whiten buildings and trees as they arrive, a moment after they do. */
  private settleSnow(deltaTime = Infinity): void {
    if (!snowCover.value || (this.snowWait -= deltaTime) > 0) return;
    this.snowWait = SNOW_SECONDS;
    for (const root of [this.buildings.group, this.walls.group, ...this.furniture.snowy]) settleSnow(root);
    for (const { group } of this.models.values()) settleSnow(group);
    if (this.impostor) settleSnow(this.impostor.group);
  }

  /** Apply pending changes and advance animations. Call once per frame. */
  update(deltaTime: number, isNight: boolean): void {
    return this.onGround(() => {
      this.collapsePoses.reset();
      this.settleSnow(deltaTime);
      // Imported models can finish loading between state updates and regroup their lots.
      const selected = this.selectionId && this.state?.buildings.find(b => b.id === this.selectionId);
      if (selected && this.selectedVariant(selected) !== this.selectionVariant) this.setSelectedBuilding(selected);
      if (this.needsSync && this.state) this.rebuild(this.state);
      this.needsSync = false;
      if (this.state) this.blastDamage.sync(this.state.buildings, (x, z) => groundAt(x, z), (x, z) => this.topNear(x, z, .04), b => this.buildingDamageBounds(b));
      this.blastDamage.update(deltaTime);
      const clock = this.state?.clock;
      if (this.state && this.construction.group.children.length && this.boundBuildings !== this.buildings.revision) {
        this.syncConstruction(this.state);
      }
      if (clock) {
        if (this.clockSample !== clock.gameTimeMs) {
          this.clockSample = clock.gameTimeMs;
          this.constructionElapsed = 0;
        }
        const tickLength = clock.speed * GAME_MS_PER_TICK;
        if (this.constructionElapsed < tickLength) {
          this.constructionElapsed = Math.min(tickLength, this.constructionElapsed + deltaTime * 1000 * tickLength / TICK_INTERVAL_MS);
        }
        this.construction.update(clock.gameTimeMs + this.constructionElapsed, clock.gameTimeMs);
      }
      // Vehicle crews keep progressing while hidden so their vehicles can collect them.
      this.workers.update(deltaTime, this.state, this.transportView);
      this.prologueDressing.update(deltaTime);
      if (this.distant) {
        // Seen from afar only planes move, on their way between towns. Besides that, the windows follow the night, and roads and track being laid grow.
        this.syncImpostor();
        if (!this.transportView) this.airTraffic.update(clock?.speed === 0 ? 0 : deltaTime);
        this.fadeNight(deltaTime, isNight);
        return;
      }
      this.buildings.update(deltaTime);
      for (const b of this.state?.buildings ?? []) if (b.blastFire?.collapsing) {
        const y = this.ground?.padY(buildingFootprint(b)) ?? 0;
        this.collapsePoses.apply(b, this.blastDamage.collapseProgress(b.id), y, this.buildings.getBuildingInstances(b), this.models.get(b.id)?.group);
      }
      // The Transport layer shows only the roads and railways: the people, the emergencies, the reactions to services and the planes hold still, out of sight.
      if (!this.transportView) {
        this.furniture.update(deltaTime);
        this.emergencies.update(deltaTime, this.state);
        this.serviceReactions.update(deltaTime);
        this.festivals.update(deltaTime);
        this.river.update(deltaTime);
        this.airTraffic.update(clock?.speed === 0 ? 0 : deltaTime);
      }
      for (const rotor of this.rotors) rotor.rotation.z -= deltaTime * 1.1;
      if (this.selectionGroup) {
        this.selectionPulse += deltaTime * 3.2;
        const pulse = 0.72 + 0.25 * Math.sin(this.selectionPulse);
        for (const child of this.selectionGroup.children) {
          if (child instanceof THREE.Mesh && child.name === 'selection-border') {
            (child.material as THREE.MeshBasicMaterial).opacity = pulse;
          }
        }
      }

      this.fadeNight(deltaTime, isNight);
    });
  }

  private fadeNight(deltaTime: number, isNight: boolean): void {
    const target = isNight ? 1 : 0;
    if (this.night === target) return;
    const step = deltaTime / NIGHT_FADE_SECONDS;
    this.night = target > this.night ? Math.min(1, this.night + step) : Math.max(0, this.night - step);
    this.buildings.setNight(this.night);
    this.furniture.setNight(this.night);
    this.bridges.setNight(this.night);
    this.tunnels.setNight(this.night);
    this.airTraffic.setNight(this.night);
  }

  /** The highest thing, ground included, within a radius of a point in the town's cells. */
  topNear(x: number, z: number, radius: number): number {
    return Math.max(this.getObstacles().heightNear(x, z, radius), this.deck?.heightAt(x, z) ?? 0);
  }

  private readonly blocksDog = (x: number, z: number, y: number) => this.getObstacles().hits(x, z, 0.03, y);

  /** Where the player is walking, in the town's cells, or null: the farm dogs come over and walk along. */
  setVisitor(visitor: { x: number; z: number } | null): void {
    this.buildings.setVisitor(visitor, this.blocksDog);
  }

  /** What stands where, for walking, sailing and flying through the city. */
  getObstacles(): ObstacleMap {
    return this.onGround(() => {
      if (this.needsSync && this.state) this.rebuild(this.state);
      this.needsSync = false;
      const footprints = this.buildings.getFootprints();
      const constructionRev = this.construction.revision;
      if (this.obstacles && this.obstacleFootprints === footprints && this.obstacleConstructionRev === constructionRev) return this.obstacles;
      // Imported assets can replace procedural footprints after loading, without a city edit.
      this.obstacleFootprints = footprints;
      this.obstacleConstructionRev = constructionRev;
      const boxes: Obstacle[] = [
        ...footprints,
        ...this.furniture.getObstacles(),
        ...this.bridges.getObstacles(),
        ...this.construction.getObstacles(),
        ...this.tunnels.obstacles,
        ...this.walls.getObstacles(),
      ];
      for (const { group: model } of this.models.values()) boxes.push(...modelObstacles(model));
      this.obstacles = new ObstacleMap(this.state?.grid.length ?? DEFAULT_GRID_SIZE, boxes);
      this.obstacles.stunts = this.buildings.getStuntTrack();
      return this.obstacles;
    });
  }

  private buildingDamageBounds(building: PlacedBuilding): THREE.Box3 | null {
    this.scene.updateWorldMatrix(true, false);
    const inverse = this.scene.matrixWorld.clone().invert(), bounds = new THREE.Box3();
    const model = this.models.get(building.id)?.group;
    if (model) { model.updateWorldMatrix(true, true); bounds.union(new THREE.Box3().setFromObject(model).applyMatrix4(inverse)); }
    for (const { mesh, index } of this.buildings.getBuildingInstances(building)) {
      mesh.updateWorldMatrix(true, false); mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
      const matrix = new THREE.Matrix4(); mesh.getMatrixAt(index, matrix);
      const transform = inverse.clone().multiply(mesh.matrixWorld).multiply(matrix);
      if (mesh.geometry.boundingBox) bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(transform));
    }
    return bounds.isEmpty() ? null : bounds;
  }

  private rebuild(state: CityState): void {
    this.collapsePoses.reset();
    this.cropSeason = getCropSeason(state.clock?.gameDay ?? 0);
    this.obstacles = null;
    const { look } = this;
    const style = CITY_STYLES[look.style];
    const roads = indexRoads(state.buildings);

    // The ground only changes with the layout, or when a lot gets its first building.
    // Where each line's buses pull up: the shelter stands on the kerb to their
    // right, and that is where people wait.
    const calls = new Map((state.busLines ?? []).map(line => [line.id, routeBusLine(state, line).calls] as const));
    const busStops = new Map<string, number>();
    for (const line of state.busLines ?? []) {
      line.stops.forEach((stop, i) => {
        const call = calls.get(line.id)?.[i];
        const cell = call ? `${call.x},${call.z}` : `${stop.x},${stop.z}`;
        if (!busStops.has(cell)) busStops.set(cell, call ? (call.heading + 1) & 3 : -1);
      });
    }
    const townCulture = resolveTownCulture(state.cultureId);
    const activeRules = state.eraRules ?? townCulture.rules;
    // A town saved before its era had walls does not say what they are made of.
    const wallStyle = activeRules?.cityWalls ?? townCulture.rules?.cityWalls;
    this.townCultureId = townCulture.id;
    this.workers.setCulture(townCulture);
    this.prologueDressing.sync(state, this.ground);
    this.construction.setCulture(townCulture.id);
    this.townEraRules = activeRules;
    this.furniture.setCulture(townCulture);
    const effectiveStreetNaming = resolveCultureStreetNaming(state.streetNaming, townCulture);
    const sfKey = typeof activeRules?.streetFurniture === 'string' ? activeRules.streetFurniture : JSON.stringify(activeRules?.streetFurniture ?? 'modern');
    const commonPrefix = `${state.grid.length}:${Number(hasParkingStructure())}:${townCulture.id}:${sfKey}:${String(activeRules?.roadMarkings ?? '')}:${activeRules?.maxBuildingHeight ?? ''}:${Number(Boolean(activeRules?.pitchedRoofs))}:${JSON.stringify(effectiveStreetNaming ?? null)}:${[...busStops].map(([cell, side]) => `${cell}/${side}`).sort().join(';')}`;
    let layoutKey = `${state.grid.length}:${landClimateKey()}:${wallStyle ?? ''}`;
    let furnitureKey = `${commonPrefix}:${townCulture.lampModelUrl ?? ''}:${townCulture.signModelUrl ?? ''}`;
    let key = commonPrefix;
    for (const b of state.buildings) {
      const base = `;${b.type},${b.position.x},${b.position.z},${b.orientation ?? ''}${b.heading ?? ''}${b.density ?? ''}${b.bridgeLevel ?? ''}${b.bridgeStyle ?? ''}${b.bridgePaint ?? ''}${b.elevation ?? ''}:${freeformTransportKey(b)}:${b.parcel ? JSON.stringify(b.parcel.boundary) : ''}`;
      const dev = b.developmentLevel ? 1 : 0;
      layoutKey += base;
      // StreetFurniture only depends on developmentLevel for low-density residential yards.
      furnitureKey += b.type === BuildingType.ZONE_RESIDENTIAL && b.density === 'low' ? `${base},${dev}` : base;
      key += `${base},${dev}`;
    }
    const layoutChanged = layoutKey !== this.layoutKey;
    const furnitureChanged = furnitureKey !== this.furnitureKey;
    const surfaceChanged = key !== this.surfaceKey;
    const wallKit = getWallKit(townCulture.id);
    if (!wallKit && townCulture.wallModelUrl && state.buildings.some(b => isCityWall(b.type))) {
      // Only the walls are drawn again when it arrives.
      void loadWallKit(townCulture.id).then(kit => { if (kit) this.needsSync = true; });
    }
    const wallsChanged = layoutChanged || this.walls.kit !== wallKit;
    if (layoutChanged || furnitureChanged || surfaceChanged || wallsChanged) {
      const isWater = (x: number, z: number) => state.grid[x]?.[z]?.terrain === 'water';
      if (layoutChanged) {
        this.layoutKey = layoutKey;
        const elevationPlan = analyzeRoadElevation(this.rawGround, state.buildings, state.grid.length, isWater);
        this.ground = this.onTerrainGraded
          ? gradeCityTerrain(this.rawGround, state.buildings, state.grid.length, isWater, {
              preserveTerrain: elevationPlan.preserveTerrain,
            })
          : this.rawGround;
        this.deck = raiseBridgeDecks(this.ground, state.buildings, state.grid.length, isWater);
        this.onTerrainGraded?.(this.ground, isDeckGround(this.deck) ? this.deck : undefined);
      }
      withGround(this.deck, () => {
        if (surfaceChanged) {
          this.surfaceKey = key;
          this.clearSurface();
          this.surface = this.roadSurface.build(state.buildings, roads, state.grid.length, { style, crossings: look.crossings, isWater, eraRules: activeRules });
          this.scene.add(this.surface);
        }
        if (layoutChanged) {
          this.railSurface.rebuild(state.buildings, state.grid.length, style);
          disposeFreeformTransport(this.freeformTransport);
          this.freeformTransport.add(buildFreeformTransport(state.buildings, undefined, style));
          this.bridges.rebuild(state.buildings, state.grid.length, style, isWater);
          this.tunnels.rebuild(isDeckGround(this.deck) && this.deck.tunnelRuns ? this.deck.tunnelRuns : [], this.ground);
          this.grassSpread = undefined;
        }
        if (wallsChanged) this.walls.rebuild(state.buildings, wallStyle, wallKit);
        if (furnitureChanged) {
          this.furnitureKey = furnitureKey;
          this.furniture.rebuild(state.buildings.filter(b => !b.freeformSegments), indexRoads(state.buildings.filter(b => !b.freeformSegments)), state.grid.length, style, look.trees, isWater, effectiveStreetNaming, busStops, activeRules, townCulture.lampModelUrl, townCulture.signModelUrl);
          this.obstacles = null;
        }
        if ((surfaceChanged || furnitureChanged) && this.surface) {
          this.furniture.alignStreetlightGlow(this.surface.geometry, this.roadSurface.detailMeshes());
        }
      });
    }
    // People ride the lines that have buses on them.
    this.furniture.crowd.setBusLines((state.busLines ?? []).filter(line => line.buses > 0 && line.stops.length > 1).map(line => ({
      id: line.id,
      stops: line.stops.map((stop, i) => {
        const call = calls.get(line.id)?.[i];
        return call ? { x: call.x, z: call.z, side: (call.heading + 1) & 3 } : { x: stop.x, z: stop.z };
      }),
    })));
    this.furniture.setCrowdDemand({
      // A neighbouring town may come without its totals: nobody out walking there.
      population: state.resources?.population ?? 0,
      homes: new Map((state.resources?.zonePopulations ?? []).map(z => [z.buildingId, z.population])),
    });
    const constructionCells = new Set(state.buildings.filter(b => isUnderConstruction(b, state.clock?.gameTimeMs ?? 0))
      .map(b => `${b.position.x},${b.position.z}`));
    this.buildings.rebuild(state.buildings, roads, {
      style, skyline: look.skyline, featuredApartment: true, ground: this.ground, grid: state.grid, cropSeason: this.cropSeason,
      constructionCells,
      eraRules: activeRules,
      cultureId: townCulture.id,
      modelFront: building => serviceFront(building, state.grid, roads),
    });
    const spread = this.buildings.getSpreadLand(state.grid), spreadKey = [...spread].sort().join(';');
    if (spreadKey !== this.grassSpread) {
      this.grassSpread = spreadKey;
      withGround(this.deck, () => this.wildGrass.rebuild(state.grid, (x, z) => roads.has(`${x},${z}`), state, spread));
    }
    this.syncModels(state.buildings, style, state.grid, roads);
    this.syncAirTraffic();
    this.syncFestivals();
    this.syncConstruction(state, roads);
    const opacity = this.layerOpacity();
    if (opacity < 1) this.applyModelsOpacity(opacity);
    // Models made just now follow the Transport layer too.
    if (this.transportView) this.syncImpostor();
    this.utilities.rebuild(this.operating ?? state);
    if (this.serviceCoverage.isActive()) this.serviceCoverage.rebuild(this.operating ?? state);
    if (this.selectionId) {
      const selected = state.buildings.find(b => b.id === this.selectionId);
      if (!selected) {
        this.clearSelectionHighlight();
      } else {
        const nextVariant = this.selectedVariant(selected);
        if (nextVariant !== this.selectionVariant) {
          this.setSelectedBuilding(selected);
        }
      }
    }
    this.refreshSeriesFocus();
  }

  /**
   * Resolves once every building, tree, plant and street furniture model the town on screen asked for has arrived (or given up),
   * so it can be shown without stand-ins. Imported models are drawn on the frame after.
   */
  async whenModelsReady(): Promise<void> {
    await Promise.all([
      ...[...this.modelsLoading].map(key => {
        const idx = key.indexOf(':');
        const type = (idx >= 0 ? key.slice(0, idx) : key) as BuildingType;
        const cid = idx >= 0 && idx + 1 < key.length ? key.slice(idx + 1) : undefined;
        return loadBuildingModel(type, cid);
      }),
      this.buildings.whenModelsLoaded(),
      this.furniture.whenModelsReady(),
      loadWallKit(this.townCultureId),
    ]);
  }

  private syncConstruction(state: CityState, roads?: RoadMap): void {
    const sites = state.buildings.filter(b => isUnderConstruction(b, state.clock?.gameTimeMs ?? 0));
    const size = state.grid.length;
    const rooflines = sites.some(b => b.construction?.previousZone)
      ? this.buildings.getZoneRooflines((this.operating ?? state).buildings, roads ?? indexRoads(state.buildings), {
        style: CITY_STYLES[this.look.style], skyline: this.look.skyline, featuredApartment: true, grid: state.grid, ground: this.ground,
      }) : undefined;
    this.construction.start(sites, b => {
      const rect = this.getBuildingFootprint(b);
      const base = this.ground?.padY(rect) ?? 0;
      let height = 0.3;
      for (const o of this.buildings.getFootprints()) {
        const x = (o.x0 + o.x1) / 2, z = (o.z0 + o.z1) / 2;
        if (x >= rect.x && x < rect.x + rect.w && z >= rect.z && z < rect.z + rect.d) {
          height = Math.max(height, o.top + (o.base ?? 0) - base);
        }
      }
      const model = this.models.get(b.id);
      if (model) height = Math.max(height, new THREE.Box3().setFromObject(model.group).max.y - base);
      let standing = 0;
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        for (let z = rect.z; z < rect.z + rect.d; z++) standing = Math.max(standing, (rooflines?.get(z * size + x) ?? base) - base);
      }
      return { rect, height, base, standing };
    });
    if (this.construction.group.children.length) this.bindConstruction();
  }

  getFreightPort(id: string) {
    const model = this.models.get(id);
    return model && freightPortOperations(model.group);
  }

  private syncModels(buildings: readonly PlacedBuilding[], style: CityStyle, grid?: Grid, roads?: RoadMap): void {
    const cultureId = this.townCultureId;
    let roadAlignmentKey = 5381;
    for (const b of buildings) if (b.freeformSegments) {
      const key = freeformTransportKey(b);
      for (let i = 0; i < key.length; i++) roadAlignmentKey = (Math.imul(roadAlignmentKey, 33) ^ key.charCodeAt(i)) >>> 0;
    }
    for (const type of new Set(buildings.map(b => b.type))) {
      const loadKey = `${type}:${cultureId ?? ''}`;
      if (isBuildingModelReady(type, cultureId) || this.modelsLoading.has(loadKey)) continue;
      this.modelsLoading.add(loadKey);
      void loadBuildingModel(type, cultureId).then(() => {
        this.modelsLoading.delete(loadKey);
        if (isBuildingModelReady(type, cultureId)) this.needsSync = true;
      });
    }
    const current = new Set<string>();
    for (const building of buildings) {
      const custom = hasServiceModel(building.type, cultureId);
      const civicBay = !custom && isFleetBuilding(building.type);
      if (!custom && !civicBay) continue;
      current.add(building.id);

      const drivewayFacing = roads && facesDriveway(building.type)
        ? findDepotDriveway(building, roads).facing
        : 'S';
      const foundationInset = civicBay ? this.buildings.getFoundationInset(buildingFootprint(building)) : undefined;
      const superyachtAccess = grid && hasMarinaSuperyachtAccess(grid, building);
      const eraRules = this.townEraRules;
      const waterVariant = `${Number(Boolean(eraRules?.aqueducts))}${Number(Boolean(eraRules?.waterWheels))}`;
      const dlcOverrideId = getActiveDLCBuildingModel(building.type, cultureId)?.id ?? '';
      const variant = `${isBuildingModelReady(building.type, cultureId) ? '' : 'loading:'}${building.type}:${building.position.x},${building.position.z}:${building.orientation ?? ''}:${drivewayFacing}:${building.upgradeLevel ?? 0}:${foundationInset?.join(',') ?? ''}:${Number(superyachtAccess ?? false)}:${waterVariant}:${dlcOverrideId}:${roadAlignmentKey}`;
      const existing = this.models.get(building.id);
      if (existing && existing.variant === variant) continue;
      if (existing) {
        this.scene.remove(existing.group);
        disposeModel(existing.group);
        this.models.delete(building.id);
      }

      let model: THREE.Group;
      if (custom) {
        model = createServiceModel(building, style, grid, roads, eraRules, this.townCultureId);
      } else {
        const { w, d } = getEffectiveSize(building.type, building.orientation);
        model = buildCivicGarageBayMesh(building.type, style, drivewayFacing, building.orientation, false, foundationInset);
        model.position.set((building.position.x + w / 2) * CELL_SIZE, 0, (building.position.z + d / 2) * CELL_SIZE);
        if (roads) {
          const front = serviceFront(building, grid, roads)?.front ?? [0, 1], raw = modelObstacles(model);
          const fit = alignModelToRoad(model, { ...building.position, w, d }, roads, { x: front[0], z: front[1] }, true);
          if (fit) model.userData.roadAlignedObstacles = raw.map(o => roadFitObstacle(o, fit));
        }
      }
      model.position.y = this.ground?.padY(buildingFootprint(building)) ?? 0;
      if (this.ground) connectWaterfrontToShore(model, building.type, this.ground, grid);
      this.models.set(building.id, { group: model, variant, type: building.type });
      this.scene.add(model);
    }
    for (const [id, { group: model }] of this.models) {
      if (current.has(id)) continue;
      this.scene.remove(model);
      disposeModel(model);
      this.models.delete(id);
    }
    this.rotors = [...this.models.values()].flatMap(({ group: model }) => model.getObjectByName('rotor') ?? []);
  }

  /** Crowds and elephants fill every finished Festival Arena, and bathers, washers and pilgrims every river ghat. */
  private syncFestivals(): void {
    const colours = resolveTownCulture(this.townCultureId).citizenColors;
    this.festivals.sync((this.operating?.buildings ?? []).flatMap(b => {
      const model = b.type === BuildingType.TOUR_STADIUM && !b.blastFire?.collapsing && this.models.get(b.id)?.group;
      return model && festivalGround(model) ? [{ id: b.id, model }] : [];
    }), colours);
    this.river.sync((this.operating?.buildings ?? []).flatMap(b => {
      const model = b.type === BuildingType.WATERFRONT_DOCK && !b.blastFire?.collapsing && this.models.get(b.id)?.group;
      return model && ghatSteps(model) ? [{ id: b.id, model }] : [];
    }), colours);
  }

  /** Planes fly from every finished airport unless disabled by the active era. */
  private syncAirTraffic(): void {
    if (this.townEraRules?.airTraffic === false) {
      this.airTraffic.sync([]);
      return;
    }
    this.airTraffic.sync((this.operating?.buildings ?? []).flatMap(b => {
      const model = b.type === BuildingType.TRANS_AIRPORT && this.models.get(b.id)?.group;
      return model ? [{ id: b.id, model, level: b.upgradeLevel ?? 0 }] : [];
    }));
  }

  private clearSurface(): void {
    if (!this.surface) return;
    this.scene.remove(this.surface);
    // Its fine detail shares its material, except for the wheel wear.
    const disposed = new Set<THREE.Material>();
    this.surface.traverse(object => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      if (mesh.name === 'road-wear' && !Array.isArray(mesh.material) && mesh.material) disposed.add(mesh.material);
    });
    for (const material of disposed) material.dispose();
    (this.surface.material as THREE.Material).dispose();
    this.surface = null;
  }

  clear(): void {
    this.collapsePoses.reset();
    this.blastDamage.clear();
    this.clearConstruction();
    this.state = null;
    this.obstacles = null;
    this.needsSync = false;
    this.surfaceKey = '';
    this.layoutKey = '';
    this.furnitureKey = '';
    this.clearSurface();
    this.roadSurface.clear();
    this.railSurface.clear();
    disposeFreeformTransport(this.freeformTransport);
    this.bridges.clear();
    this.tunnels.clear();
    this.walls.clear();
    this.buildings.clear();
    this.impostorMassing = null;
    this.disposeImpostor();
    this.furniture.clear();
    this.wildGrass.clear();
    this.grassSpread = undefined;
    this.utilities.clear();
    this.emergencies.clear();
    this.workers.clear();
    this.serviceReactions.clear();
    this.festivals.clear();
    this.river.clear();
    this.clearSelectionHighlight();
    this.seriesFocus.clear();
    this.syncModels([], CITY_STYLES[this.look.style]);
    this.airTraffic.sync([]);
  }
}

/** Airports are drawn in full from afar too, since planes fly between them. */
function keepsModel(type: BuildingType): boolean {
  return type === BuildingType.TRANS_AIRPORT && hasAirport();
}

function disposeModel(group: THREE.Group): void {
  freightPortOperations(group)?.dispose();
  group.traverse(child => {
    if (!(child instanceof THREE.Mesh) && !(child instanceof THREE.Line)) return;
    if (child instanceof THREE.InstancedMesh) child.dispose();
    if (!child.userData.sharedGeometry) child.geometry.dispose();
    if (!child.userData.sharedMaterial) {
      for (const material of Array.isArray(child.material) ? child.material : [child.material]) material.dispose();
    }
  });
}
