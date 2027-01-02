import * as THREE from 'three';
import {
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  calculateEdgeConnections,
  operatingCity,
  getSite,
  isTileInRegion,
  neighbourTile,
  tileKey,
  tileOf,
  tileSpanForGridSize,
  isTileOccupiedByCity,
  type CityState,
  type EdgeDirection,
  type WorldCityEntry,
  type WorldState,
} from '@cityzen/shared';
import type { TownNameDialog } from './TownNameDialog.js';
import type { Box } from './TownLabels.js';
import { suggestTownName } from './townNames.js';
import { groundAt } from '../world/ground.js';

export interface TerritoryControlsOptions {
  /** Found a town across this edge of the current one. */
  onExpand(direction: EdgeDirection, name: string): void;
  /** Open the town already across this edge. */
  onTravel(town: WorldCityEntry): void;
}

const DIRECTIONS: readonly EdgeDirection[] = ['north', 'east', 'south', 'west'];
const ARROW: Record<EdgeDirection, string> = { north: '↑', east: '→', south: '↓', west: '←' };

/** Just outside the middle of each edge, in world units. */
const OUTSIDE = 2.5 * CELL_SIZE;
const MIDDLE = (DEFAULT_GRID_SIZE / 2) * CELL_SIZE;
const FAR = DEFAULT_GRID_SIZE * CELL_SIZE + OUTSIDE;
const ANCHOR: Record<EdgeDirection, THREE.Vector3> = {
  north: new THREE.Vector3(MIDDLE, 0, -OUTSIDE),
  south: new THREE.Vector3(MIDDLE, 0, FAR),
  west: new THREE.Vector3(-OUTSIDE, 0, MIDDLE),
  east: new THREE.Vector3(FAR, 0, MIDDLE),
};
/**
 * How far a button's centre stays inside the screen when its edge is out of
 * view, clear of the tool rails at the sides and the bars at the top and bottom.
 */
const KEEP_CLEAR = { side: 160, top: 130, bottom: 90 };

/**
 * The buttons go once the view is this tall, in world units, where they would
 * run into the towns' labels, and come back when it is under the second.
 */
const HIDE_AT = 122;
const SHOW_AT = 114;

/** Whether a view this tall is too far out for the buttons; `far` is whether it was until now. */
export function tooFarToExpand(height: number, far: boolean): boolean {
  return height >= (far ? SHOW_AT : HIDE_AT);
}

const borderPoint = new THREE.Vector3();

/** Whether any of the town's border along this edge, as it lies on the ground, is on screen. */
export function borderInView(direction: EdgeDirection, camera: THREE.Camera, ground: (x: number, z: number) => number = groundAt, gridSize: number = DEFAULT_GRID_SIZE): boolean {
  const across = direction === 'north' || direction === 'west' ? 0 : gridSize;
  const alongX = direction === 'north' || direction === 'south';
  const step = gridSize > 128 ? 2 : 1;
  for (let i = 0; i <= gridSize; i += step) {
    const x = alongX ? i : across;
    const z = alongX ? across : i;
    borderPoint.set(x * CELL_SIZE, ground(x, z), z * CELL_SIZE).project(camera);
    if (Math.abs(borderPoint.x) <= 1 && Math.abs(borderPoint.y) <= 1 && Math.abs(borderPoint.z) <= 1) return true;
  }
  return false;
}

/** Space kept between a button and a point it stepped aside for, in pixels. */
const ASIDE = 14;

/** Where the middle of a button goes so that it covers none of `points`: beside the one in its way. */
export function stepAside(box: Box, points: ReadonlyArray<{ x: number; y: number }>): number {
  const reach = box.width / 2 + ASIDE;
  const covered = points.find(p => Math.abs(p.x - box.x) < reach && Math.abs(p.y - box.y) < box.height / 2 + ASIDE);
  if (!covered) return box.x;
  return box.x > covered.x ? covered.x + reach : covered.x - reach;
}

type EdgeState = { kind: 'expand'; byAir: boolean } | { kind: 'travel'; town: WorldCityEntry } | { kind: 'none' };

/**
 * One button at the middle of each edge of the town on screen: "Expand" where
 * the neighbouring tile is free and can be reached, or "Go to" the town already
 * there. An edge that can't be expanded across yet has no button, and "Expand"
 * goes away while the border it crosses is off screen.
 */
export class TerritoryControls {
  private container = document.createElement('div');
  private buttons = new Map<EdgeDirection, HTMLButtonElement>();
  private states = new Map<EdgeDirection, EdgeState>();
  private city: CityState | null = null;
  private world: WorldState | null = null;
  private enabled = false;
  private far = false;
  private labelled = false;
  /** Size of each button, measured only when its text changes. */
  private sizes = new Map<EdgeDirection, { width: number; height: number }>();
  private placed: Box[] = [];
  private point = new THREE.Vector3();

  constructor(parent: HTMLElement, private nameDialog: TownNameDialog, private options: TerritoryControlsOptions) {
    this.container.className = 'territory-controls';
    this.container.hidden = true;
    for (const direction of DIRECTIONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'hud-button territory-button';
      button.dataset.direction = direction;
      button.addEventListener('click', () => this.activate(direction));
      this.buttons.set(direction, button);
      this.container.appendChild(button);
    }
    parent.append(this.container);
  }

  /**
   * Work out what lies across each edge, and whether a road or rail reaches the free ones. `enabled` is false wherever the player
   * can't expand: someone else's town, a read-only view, or a mode without it. When `hasAirport` is true, unconnected edges
   * can still be expanded by air (starting with a ferry terminal on coastline or a small airport inland).
   */
  setCity(city: CityState | null, world: WorldState | null, enabled: boolean, hasAirport = false): void {
    this.city = city;
    this.world = world;
    this.enabled = enabled && !!city && !!getSite(city.siteId);
    if (!this.enabled || !city?.siteId) {
      this.hide();
      return;
    }
    const gridSize = city.grid.length || DEFAULT_GRID_SIZE;
    const span = tileSpanForGridSize(gridSize);
    const roads = new Set(calculateEdgeConnections(operatingCity(city).buildings, gridSize).flatMap(e => e.positions.length || e.rails?.length ? [e.direction] : []));
    const siteTowns = (world?.cities ?? []).filter(c => c.siteId === city.siteId && c.cityId !== city.id);
    for (const direction of DIRECTIONS) {
      const base = tileOf(city);
      const tile = direction === 'east' ? { tx: base.tx + span, tz: base.tz }
        : direction === 'south' ? { tx: base.tx, tz: base.tz + span }
        : neighbourTile(base, direction);
      const town = siteTowns.find(c => isTileOccupiedByCity(tile, c.tile, c.gridSize));
      const hasRoad = roads.has(direction);
      const state: EdgeState = town ? { kind: 'travel', town }
        : isTileInRegion(tile) && (hasRoad || hasAirport) ? { kind: 'expand', byAir: !hasRoad } : { kind: 'none' };
      this.states.set(direction, state);
      const button = this.buttons.get(direction)!;
      button.hidden = state.kind === 'none';
      button.classList.toggle('is-travel', state.kind === 'travel');
      if (state.kind === 'travel') {
        button.textContent = `${ARROW[direction]} ${state.town.name}`;
        button.title = `Go to ${state.town.name}`;
      } else if (state.kind === 'expand' && state.byAir) {
        button.textContent = `✈ Expand ${direction}`;
        button.title = `Found a new town to the ${direction} by air (starts with a ferry terminal on coastline or a small airport inland)`;
      } else {
        button.textContent = `＋ Expand ${direction}`;
        button.title = `Found a new town to the ${direction}`;
      }
    }
    this.sizes.clear();
    this.container.hidden = false;
  }

  hide(): void {
    // Already away: the name dialog, if open, is renaming the town.
    if (this.container.hidden) return;
    this.container.hidden = true;
    this.nameDialog.close();
  }

  /** While every town has a label of its own, only the edges still free need a button. */
  setTownsLabelled(labelled: boolean): void {
    if (labelled === this.labelled) return;
    this.labelled = labelled;
    this.container.classList.toggle('towns-labelled', labelled);
  }

  /** Put the buttons away while the view is this many world units tall and too far out for them. */
  setViewHeight(height: number): void {
    const far = tooFarToExpand(height, this.far);
    if (far === this.far) return;
    this.far = far;
    this.container.classList.toggle('is-far', far);
  }

  /** Keep each button beside its edge of the town as the camera moves, off any of the `points` (pixels) it would cover. */
  update(camera: THREE.Camera, canvas: HTMLCanvasElement, points: ReadonlyArray<{ x: number; y: number }> = []): void {
    this.placed = [];
    if (this.container.hidden || this.far) return;
    const rect = canvas.getBoundingClientRect();
    for (const direction of DIRECTIONS) {
      const button = this.buttons.get(direction)!;
      if (button.hidden || (this.labelled && this.states.get(direction)?.kind === 'travel')) continue;
      const offScreen = this.states.get(direction)?.kind === 'expand' && !borderInView(direction, camera);
      button.classList.toggle('is-border-off-screen', offScreen);
      if (offScreen) continue;
      this.point.copy(ANCHOR[direction]).project(camera);
      const x = rect.left + (this.point.x + 1) / 2 * rect.width;
      const y = rect.top + (1 - this.point.y) / 2 * rect.height;
      const clampedX = Math.min(rect.right - KEEP_CLEAR.side, Math.max(rect.left + KEEP_CLEAR.side, x));
      const clampedY = Math.min(rect.bottom - KEEP_CLEAR.bottom, Math.max(rect.top + KEEP_CLEAR.top, y));
      let size = this.sizes.get(direction);
      if (!size) this.sizes.set(direction, size = { width: button.offsetWidth, height: button.offsetHeight });
      const asideX = stepAside({ x: clampedX, y: clampedY, ...size }, points);
      button.style.transform = `translate(${asideX}px, ${clampedY}px) translate(-50%, -50%)`;
      this.placed.push({ x: asideX, y: clampedY, ...size });
    }
  }

  /** Where the buttons on screen were last put, by their middles. */
  getBoxes(): readonly Box[] {
    return this.placed;
  }

  private activate(direction: EdgeDirection): void {
    const state = this.states.get(direction);
    if (!this.enabled || !state) return;
    if (state.kind === 'travel') {
      this.options.onTravel(state.town);
    } else if (state.kind === 'expand') {
      const taken = (this.world?.cities ?? []).map(town => town.name);
      this.nameDialog.open({
        title: state.byAir ? `New town to the ${direction} (by air)` : `New town to the ${direction}`,
        value: suggestTownName(this.city?.name ?? '', direction, taken),
        submitLabel: 'Found town',
        taken,
        onSubmit: name => this.options.onExpand(direction, name),
      });
    }
  }
}
