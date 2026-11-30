import * as THREE from 'three';
import {
  CELL_SIZE, DEFAULT_GRID_SIZE, getBuildingUtilityLayer, getEffectiveSize, getServiceSeries, isStarterEntranceRoad,
  type BuildingType, type CityState, type Grid, type PlacedBuilding, type UtilityGridReport, type UtilityLayer,
} from '@cityzen/shared';
import { CityBuildings, type GridRect } from './CityBuildings.js';
import { CITY_STYLES, type CityStyle, type CityStyleId } from './CityStyle.js';
import { createRoadSurface, indexRoads, type RoadMap } from './RoadSurface.js';
import { RailSurface } from './RailSurface.js';
import { BridgeStructures } from './BridgeStructures.js';
import { createServiceModel, hasServiceModel } from './ServiceModels.js';
import { buildCivicGarageBayMesh, findDepotDriveway, isFleetBuilding } from './DepotDriveway.js';
import { StreetFurniture } from './StreetFurniture.js';
import { UtilityOverlay } from './UtilityOverlay.js';
import { ServiceCoverageOverlay, ServiceSeriesFocus, type ServiceFilter } from './ServiceCoverageOverlay.js';
import { EmergencyEffects } from './EmergencyEffects.js';
import { ObstacleMap, STEP_HEIGHT, type Obstacle } from './explore/ObstacleMap.js';

const NIGHT_FADE_SECONDS = 1.2;

function selectionVariantKey(b: PlacedBuilding): string {
  return `${b.id}:${b.position.x},${b.position.z}:${b.orientation ?? ''}:${b.upgradeLevel ?? 0}`;
}

export interface CityLook {
  style: CityStyleId;
  /** Multiplier on building heights. */
  skyline: number;
  crossings: boolean;
  trees: boolean;
}

export class CityRenderer {
  private buildings = new CityBuildings();
  private railSurface = new RailSurface();
  private bridges = new BridgeStructures();
  private furniture = new StreetFurniture();
  private utilities = new UtilityOverlay();
  private serviceCoverage = new ServiceCoverageOverlay();
  private seriesFocus = new ServiceSeriesFocus();
  private placementFocus: { type: BuildingType; excludeId: string | null } | null = null;
  private emergencies = new EmergencyEffects();
  private surface: THREE.Mesh | null = null;
  private rotors: THREE.Object3D[] = [];
  private models = new Map<string, { group: THREE.Group; variant: string; type: BuildingType }>();
  private state: CityState | null = null;
  private needsSync = false;
  private surfaceKey = '';
  private night = 0;
  private activeLayer: UtilityLayer = 'surface';
  private look: CityLook = { style: 'classic', skyline: 1, crossings: true, trees: true };
  private obstacles: ObstacleMap | null = null;
  private selectionGroup: THREE.Group | null = null;
  private selectionId: string | null = null;
  private selectionVariant = '';
  private selectionPulse = 0;

  constructor(private scene: THREE.Scene, private entranceRoad: THREE.Group) {
    scene.add(
      this.buildings.group,
      this.railSurface.group,
      this.bridges.group,
      this.furniture.group,
      this.utilities.powerLinesGroup,
      this.utilities.layerGroup,
      this.serviceCoverage.group,
      this.seriesFocus.group,
      this.emergencies.group,
    );
  }

  setActiveLayer(layer: UtilityLayer): UtilityGridReport | null {
    this.activeLayer = layer;
    const opacity = this.layerOpacity();
    this.buildings.setLayerOpacity(opacity);
    this.applyModelsOpacity(opacity);
    return this.utilities.setActiveLayer(layer, this.state);
  }

  /** Show/hide the Services map layer: one service's radius of effect, or resident happiness. */
  setServiceView(active: boolean, filter: ServiceFilter = 'happiness'): void {
    const wasActive = this.serviceCoverage.isActive();
    this.serviceCoverage.setView(active, filter, this.state);
    this.refreshSeriesFocus();
    if (wasActive !== active) {
      const opacity = this.layerOpacity();
      this.buildings.setLayerOpacity(opacity);
      this.applyModelsOpacity(opacity);
    }
  }

  /**
   * The building type being placed (or moved, with its id excluded). For a
   * service building, every placed building in its series shows its radius.
   */
  setPlacementFocus(type: BuildingType | null, excludeId: string | null = null): void {
    this.placementFocus = type ? { type, excludeId } : null;
    this.refreshSeriesFocus();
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
      this.seriesFocus.update(this.state, placementSeries, null, this.placementFocus!.excludeId);
      return;
    }
    const selected = this.selectionId ? this.state?.buildings.find(b => b.id === this.selectionId) : undefined;
    this.seriesFocus.update(this.state, selected ? getServiceSeries(selected.type) : null, selected?.id ?? null);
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

  getUtilityReport(): UtilityGridReport | null {
    return this.utilities.getLastReport();
  }

  /** Fades models for the active layer view; buildings that belong to the open utility layer stay solid. */
  private applyModelsOpacity(layerOpacity: number): void {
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

  setLook(look: CityLook): void {
    if (JSON.stringify(look) === JSON.stringify(this.look)) return;
    if (look.style !== this.look.style) this.syncModels([], CITY_STYLES[look.style]);
    this.look = look;
    this.surfaceKey = '';
    this.needsSync = true;
  }

  syncState(state: CityState): void {
    this.state = state;
    this.needsSync = true;
  }

  highlightZones(highlight: boolean): void {
    this.buildings.highlightZones(highlight);
  }

  setPreviewClearance(rect: GridRect | null): void {
    this.buildings.setPreviewClearance(rect);
  }

  /** Highlights the footprint of the currently inspected building in 3D. */
  setSelectedBuilding(building: PlacedBuilding | null): void {
    this.clearSelectionHighlight();
    if (!building) {
      this.refreshSeriesFocus();
      return;
    }
    this.selectionId = building.id;
    this.selectionVariant = selectionVariantKey(building);
    this.selectionPulse = 0;
    const { w: effW, d: effD } = getEffectiveSize(building.type, building.orientation);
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
      building.position.x * CELL_SIZE + w / 2,
      0,
      building.position.z * CELL_SIZE + d / 2,
    );
    this.selectionGroup = group;
    this.scene.add(group);
    // Neighbourhood services: the selection and the rest of its series show their radius.
    this.refreshSeriesFocus();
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
    this.railSurface.updateCrossings(closedKeys, dt);
  }

  /** Apply pending changes and advance animations. Call once per frame. */
  update(deltaTime: number, isNight: boolean): void {
    if (this.needsSync && this.state) this.rebuild(this.state);
    this.needsSync = false;
    this.buildings.update(deltaTime);
    this.emergencies.update(deltaTime, this.state);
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

    const target = isNight ? 1 : 0;
    if (this.night !== target) {
      const step = deltaTime / NIGHT_FADE_SECONDS;
      this.night = target > this.night ? Math.min(1, this.night + step) : Math.max(0, this.night - step);
      this.buildings.setNight(this.night);
      this.furniture.setNight(this.night);
    }
  }

  /** What stands where, for walking, sailing and flying through the city. */
  getObstacles(): ObstacleMap {
    if (this.needsSync && this.state) this.rebuild(this.state);
    this.needsSync = false;
    if (this.obstacles) return this.obstacles;
    const boxes: Obstacle[] = [...this.buildings.getFootprints()];
    const box = new THREE.Box3();
    for (const { group: model } of this.models.values()) {
      model.updateMatrixWorld(true);
      model.traverse(child => {
        if (!(child instanceof THREE.Mesh) || child.name === 'wake') return;
        box.setFromObject(child);
        if (box.isEmpty() || box.max.y / CELL_SIZE < STEP_HEIGHT) return;
        boxes.push({
          x0: box.min.x / CELL_SIZE, z0: box.min.z / CELL_SIZE,
          x1: box.max.x / CELL_SIZE, z1: box.max.z / CELL_SIZE,
          top: box.max.y / CELL_SIZE,
        });
      });
    }
    this.obstacles = new ObstacleMap(this.state?.grid.length ?? DEFAULT_GRID_SIZE, boxes);
    return this.obstacles;
  }

  private rebuild(state: CityState): void {
    this.obstacles = null;
    this.entranceRoad.visible = state.buildings.length === 0
      || state.buildings.some(building => isStarterEntranceRoad(building, DEFAULT_GRID_SIZE));
    const { look } = this;
    const style = CITY_STYLES[look.style];
    const roads = indexRoads(state.buildings);

    // The ground only changes with the layout, or when a lot gets its first building.
    let key = `${state.grid.length}`;
    for (const b of state.buildings) {
      key += `;${b.type},${b.position.x},${b.position.z},${b.orientation ?? ''}${b.density ?? ''}${b.developmentLevel ? 1 : 0}`;
    }
    if (key !== this.surfaceKey) {
      this.surfaceKey = key;
      this.clearSurface();
      const isWater = (x: number, z: number) => state.grid[x]?.[z]?.terrain === 'water';
      this.surface = createRoadSurface(state.buildings, roads, state.grid.length, { style, crossings: look.crossings, isWater });
      this.scene.add(this.surface);
      this.railSurface.rebuild(state.buildings, state.grid.length, style);
      this.bridges.rebuild(state.buildings, state.grid.length, style, isWater);
      this.furniture.rebuild(state.buildings, roads, state.grid.length, style, look.trees, isWater);
    }
    this.buildings.rebuild(state.buildings, roads, { style, skyline: look.skyline });
    this.syncModels(state.buildings, style, state.grid, roads);
    const opacity = this.layerOpacity();
    if (opacity < 1) this.applyModelsOpacity(opacity);
    this.utilities.rebuild(state);
    if (this.serviceCoverage.isActive()) this.serviceCoverage.rebuild(state);
    if (this.selectionId) {
      const selected = state.buildings.find(b => b.id === this.selectionId);
      if (!selected) {
        this.clearSelectionHighlight();
      } else {
        const nextVariant = selectionVariantKey(selected);
        if (nextVariant !== this.selectionVariant) {
          this.setSelectedBuilding(selected);
        }
      }
    }
    this.refreshSeriesFocus();
  }

  private syncModels(buildings: readonly PlacedBuilding[], style: CityStyle, grid?: Grid, roads?: RoadMap): void {
    const current = new Set<string>();
    for (const building of buildings) {
      const custom = hasServiceModel(building.type);
      const civicBay = !custom && isFleetBuilding(building.type);
      if (!custom && !civicBay) continue;
      current.add(building.id);

      const drivewayFacing = roads && isFleetBuilding(building.type)
        ? findDepotDriveway(building, roads).facing
        : 'S';
      const variant = `${building.type}:${building.position.x},${building.position.z}:${building.orientation ?? ''}:${drivewayFacing}:${building.upgradeLevel ?? 0}`;
      const existing = this.models.get(building.id);
      if (existing && existing.variant === variant) continue;
      if (existing) {
        this.scene.remove(existing.group);
        disposeModel(existing.group);
        this.models.delete(building.id);
      }

      let model: THREE.Group;
      if (custom) {
        model = createServiceModel(building, style, grid, roads);
      } else {
        const { w, d } = getEffectiveSize(building.type, building.orientation);
        model = buildCivicGarageBayMesh(building.type, style, drivewayFacing, building.orientation);
        model.position.set((building.position.x + w / 2) * CELL_SIZE, 0, (building.position.z + d / 2) * CELL_SIZE);
      }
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

  private clearSurface(): void {
    if (!this.surface) return;
    this.scene.remove(this.surface);
    this.surface.geometry.dispose();
    (this.surface.material as THREE.Material).dispose();
    this.surface = null;
  }

  clear(): void {
    this.state = null;
    this.obstacles = null;
    this.needsSync = false;
    this.surfaceKey = '';
    this.entranceRoad.visible = false;
    this.clearSurface();
    this.railSurface.clear();
    this.bridges.clear();
    this.buildings.clear();
    this.furniture.clear();
    this.utilities.clear();
    this.emergencies.clear();
    this.clearSelectionHighlight();
    this.seriesFocus.clear();
    this.syncModels([], CITY_STYLES[this.look.style]);
  }
}

function disposeModel(group: THREE.Group): void {
  group.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.geometry.dispose();
    child.material.dispose();
  });
}
