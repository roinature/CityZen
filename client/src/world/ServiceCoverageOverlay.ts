import * as THREE from 'three';
import {
  BuildingType,
  CELL_SIZE,
  SERVICE_SERIES_META,
  evaluateServiceCoverage,
  getServiceCenter,
  getServiceRadius,
  getServiceSeries,
  type CityState,
  type PlacedBuilding,
  type ServiceCoverageReport,
  type ServiceSeries,
} from '@cityzen/shared';
import { computeZoneHappiness, happinessColorHex } from './zoneHappiness.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { drapeAt, drapeGeometry } from './drape.js';
import { getGround } from './ground.js';

/** The Services layer shows exactly one view at a time: a service's reach, or resident happiness. */
export type ServiceFilter = ServiceSeries | 'happiness';

const RING_WIDTH = 0.09 * CELL_SIZE;

function disposeGroup(group: THREE.Group): void {
  group.traverse(child => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) m.dispose();
    }
  });
  group.clear();
}

/**
 * A translucent disc plus a crisp outline marking a service building's reach.
 * `radiusTiles` is measured from the footprint centre, matching the simulation.
 */
export function buildServiceRadiusMesh(
  building: Pick<PlacedBuilding, 'type' | 'position' | 'orientation' | 'upgradeLevel'>,
  opts: { fillOpacity?: number; ringOpacity?: number; radiusOverride?: number } = {},
): THREE.Group | null {
  const series = getServiceSeries(building.type);
  const radius = opts.radiusOverride ?? getServiceRadius(building);
  if (!series || radius <= 0) return null;

  const color = new THREE.Color(SERVICE_SERIES_META[series].color);
  const c = getServiceCenter(building);
  const r = radius * CELL_SIZE;
  const cx = c.x * CELL_SIZE, cz = c.z * CELL_SIZE;
  const ground = getGround();
  const group = new THREE.Group();
  group.position.set(cx, 0, cz);

  // Both lie over the ground, however far the radius reaches over the hills.
  const disc = new THREE.Mesh(
    drapeAt(new THREE.CircleGeometry(r, 64).rotateX(-Math.PI / 2), ground, cx, cz),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opts.fillOpacity ?? 0.07, depthWrite: false }),
  );
  disc.position.y = 0.04;
  disc.renderOrder = 6;

  // The outline ignores depth so the edge of the radius stays readable behind buildings.
  const ring = new THREE.Mesh(
    drapeAt(new THREE.RingGeometry(Math.max(0, r - RING_WIDTH), r, 96).rotateX(-Math.PI / 2), ground, cx, cz),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: opts.ringOpacity ?? 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: false,
    }),
  );
  ring.position.y = 0.05;
  ring.renderOrder = 20;

  group.add(disc, ring);
  return group;
}

/**
 * Shows the radius of every placed building in one service series, e.g. all
 * police buildings while a police building is being placed or is selected.
 */
export class ServiceSeriesFocus {
  readonly group = new THREE.Group();
  private key = '';

  constructor() {
    this.group.name = 'service-series-focus';
  }

  /**
   * @param series      series to show, or null to hide
   * @param highlightId building drawn with a stronger fill (the selection)
   * @param excludeId   building left out (one being moved; its ring follows the cursor)
   */
  update(
    state: CityState | null,
    series: ServiceSeries | null,
    highlightId: string | null = null,
    excludeId: string | null = null,
  ): void {
    const members = state && series
      ? state.buildings.filter(b => b.id !== excludeId && getServiceSeries(b.type) === series)
      : [];
    const key = members.length === 0 ? '' : [
      series,
      highlightId ?? '',
      ...members.map(b => `${b.id}:${b.position.x},${b.position.z}:${b.orientation ?? ''}:${b.upgradeLevel ?? 0}`),
    ].join('|');
    if (key === this.key) return;
    this.key = key;
    disposeGroup(this.group);
    members
      .sort((a, b) => getServiceRadius(b) - getServiceRadius(a))
      .forEach(b => {
        const highlighted = b.id === highlightId;
        const mesh = buildServiceRadiusMesh(b, {
          fillOpacity: highlighted ? 0.1 : 0.05,
          ringOpacity: highlighted ? 0.95 : 0.7,
        });
        if (mesh) this.group.add(mesh);
      });
  }

  clear(): void {
    this.key = '';
    disposeGroup(this.group);
  }
}

/**
 * Services map layer. Exactly one view is shown at a time:
 * - a service series: that series' radii, and homes tinted green (reached) / red (not);
 * - 'happiness': every occupied home tinted by its residents' happiness.
 */
export class ServiceCoverageOverlay {
  readonly group = new THREE.Group();
  private active = false;
  private filter: ServiceFilter = 'happiness';
  private lastReport: ServiceCoverageReport | null = null;

  constructor() {
    this.group.name = 'service-coverage-overlay';
    this.group.visible = false;
  }

  isActive(): boolean {
    return this.active;
  }

  getFilter(): ServiceFilter {
    return this.filter;
  }

  getLastReport(): ServiceCoverageReport | null {
    return this.lastReport;
  }

  setView(active: boolean, filter: ServiceFilter, state: CityState | null): void {
    this.active = active;
    this.filter = filter;
    this.group.visible = active;
    if (!active || !state) {
      disposeGroup(this.group);
      return;
    }
    this.rebuild(state);
  }

  rebuild(state: CityState): void {
    this.lastReport = evaluateServiceCoverage(state);
    disposeGroup(this.group);
    if (!this.active) return;

    if (this.filter === 'happiness') {
      this.buildHappinessTint(state);
      return;
    }
    const series = this.filter;

    // 1. Home tint: reached by this series (green) / not reached (red)
    const report = this.lastReport;
    if (report.zones.length > 0) {
      const good = new THREE.Color(0x69f0ae);
      const bad = new THREE.Color(0xff5252);
      this.addHomeTiles(report.zones.map(zone => ({
        x: zone.x,
        z: zone.z,
        color: zone.series.has(series) ? good : bad,
      })), 0.5);
    }

    // 2. Radius discs & rings, larger ones first so small rings draw on top
    const services = state.buildings
      .filter(b => getServiceSeries(b.type) === series)
      .sort((a, b) => getServiceRadius(b) - getServiceRadius(a));
    for (const b of services) {
      const mesh = buildServiceRadiusMesh(b, { fillOpacity: 0.1 });
      if (mesh) this.group.add(mesh);
    }
  }

  private buildHappinessTint(state: CityState): void {
    const zones = computeZoneHappiness(state);
    const occupied = new Set(zones.map(z => z.zoneId));
    const empty = new THREE.Color(0x90a4ae);
    const tiles = zones.map(z => ({ x: z.x, z: z.z, color: new THREE.Color(happinessColorHex(z.happiness)) }));
    // Empty homes get a faint grey so they read as "no residents yet", not as unhappy.
    const emptyTiles = state.buildings
      .filter(b => b.type === BuildingType.ZONE_RESIDENTIAL && !occupied.has(b.id))
      .map(b => ({ x: b.position.x, z: b.position.z, color: empty }));
    if (emptyTiles.length > 0) this.addHomeTiles(emptyTiles, 0.22);
    if (tiles.length > 0) this.addHomeTiles(tiles, 0.6);
  }

  private addHomeTiles(tiles: Array<{ x: number; z: number; color: THREE.Color }>, opacity: number): void {
    // One mesh of coloured squares, draped so each lies on its lot's slope.
    const squares = tiles.map(tile => {
      const square = new THREE.PlaneGeometry(CELL_SIZE * 0.9, CELL_SIZE * 0.9).rotateX(-Math.PI / 2)
        .translate((tile.x + 0.5) * CELL_SIZE, 0.045, (tile.z + 0.5) * CELL_SIZE);
      const colors = new Float32Array(square.attributes.position.count * 3);
      for (let v = 0; v < colors.length; v += 3) colors.set([tile.color.r, tile.color.g, tile.color.b], v);
      square.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return square;
    });
    const merged = mergeGeometries(squares);
    squares.forEach(square => square.dispose());
    if (!merged) return;
    const geo = drapeGeometry(merged, getGround());
    if (geo !== merged) merged.dispose();
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, vertexColors: true });
    const homes = new THREE.Mesh(geo, mat);
    homes.renderOrder = 7;
    this.group.add(homes);
  }

  clear(): void {
    this.lastReport = null;
    disposeGroup(this.group);
  }
}
