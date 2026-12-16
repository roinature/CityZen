import * as THREE from 'three';
import {
  CELL_SIZE,
  DEFAULT_GRID_SIZE,
  getSite,
  isTileInRegion,
  neighbourTile,
  tileKey,
  tileOf,
  type CityState,
  type EdgeDirection,
  type WorldCityEntry,
  type WorldState,
} from '@cityzen/shared';
import { DICE_ICON } from './ToolbarIcons.js';
import { randomTownName, suggestTownName } from './townNames.js';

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

type EdgeState = { kind: 'expand' } | { kind: 'travel'; town: WorldCityEntry } | { kind: 'none' };

/**
 * One button at the middle of each edge of the town on screen: "Expand" where
 * the neighbouring tile is free, or "Go to" the town already there.
 */
export class TerritoryControls {
  private container = document.createElement('div');
  private buttons = new Map<EdgeDirection, HTMLButtonElement>();
  private states = new Map<EdgeDirection, EdgeState>();
  private dialog = document.createElement('form');
  private nameInput = document.createElement('input');
  private dialogTitle = document.createElement('h3');
  private pending: EdgeDirection | null = null;
  private city: CityState | null = null;
  private world: WorldState | null = null;
  private enabled = false;
  private far = false;
  private point = new THREE.Vector3();

  constructor(parent: HTMLElement, private options: TerritoryControlsOptions) {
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

    this.dialog.className = 'territory-dialog';
    this.dialog.hidden = true;
    this.nameInput.className = 'territory-name';
    this.nameInput.maxLength = 40;
    this.nameInput.required = true;
    this.nameInput.setAttribute('aria-label', 'Town name');
    const shuffle = document.createElement('button');
    shuffle.type = 'button';
    shuffle.className = 'hud-button territory-shuffle';
    shuffle.innerHTML = DICE_ICON;
    shuffle.title = 'Random name';
    shuffle.setAttribute('aria-label', 'Random name');
    shuffle.addEventListener('click', () => {
      this.nameInput.value = randomTownName([...this.townNames(), this.nameInput.value]);
    });
    const nameRow = document.createElement('div');
    nameRow.className = 'territory-name-row';
    nameRow.append(this.nameInput, shuffle);
    const actions = document.createElement('div');
    actions.className = 'territory-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'hud-button';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => this.closeDialog());
    const found = document.createElement('button');
    found.type = 'submit';
    found.className = 'hud-button territory-found';
    found.textContent = 'Found town';
    actions.append(cancel, found);
    this.dialog.append(this.dialogTitle, nameRow, actions);
    this.dialog.addEventListener('submit', event => {
      event.preventDefault();
      const name = this.nameInput.value.trim();
      const direction = this.pending;
      if (!name || !direction) return;
      this.closeDialog();
      this.options.onExpand(direction, name);
    });
    this.dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.closeDialog();
      // Keep typing out of the game's keyboard shortcuts.
      event.stopPropagation();
    });

    parent.append(this.container, this.dialog);
  }

  /**
   * Work out what lies across each edge. `enabled` is false wherever the player
   * can't expand: someone else's town, a read-only view, or a mode without it.
   */
  setCity(city: CityState | null, world: WorldState | null, enabled: boolean): void {
    this.city = city;
    this.world = world;
    this.enabled = enabled && !!city && !!getSite(city.siteId);
    if (!this.enabled || !city?.siteId) {
      this.hide();
      return;
    }
    const towns = new Map((world?.cities ?? []).flatMap(c => c.siteId ? [[tileKey(c.siteId, c.tile), c] as const] : []));
    for (const direction of DIRECTIONS) {
      const tile = neighbourTile(tileOf(city), direction);
      const town = towns.get(tileKey(city.siteId, tile));
      const state: EdgeState = town ? { kind: 'travel', town } : isTileInRegion(tile) ? { kind: 'expand' } : { kind: 'none' };
      this.states.set(direction, state);
      const button = this.buttons.get(direction)!;
      button.hidden = state.kind === 'none';
      button.classList.toggle('is-travel', state.kind === 'travel');
      if (state.kind === 'travel') {
        button.textContent = `${ARROW[direction]} ${state.town.name}`;
        button.title = `Go to ${state.town.name}`;
      } else {
        button.textContent = `＋ Expand ${direction}`;
        button.title = `Found a new town to the ${direction}`;
      }
    }
    this.container.hidden = false;
  }

  hide(): void {
    this.container.hidden = true;
    this.closeDialog();
  }

  /** While every town has a label of its own, only the edges still free need a button. */
  setTownsLabelled(labelled: boolean): void {
    this.container.classList.toggle('towns-labelled', labelled);
  }

  /** Put the buttons away while the view is this many world units tall and too far out for them. */
  setViewHeight(height: number): void {
    const far = tooFarToExpand(height, this.far);
    if (far === this.far) return;
    this.far = far;
    this.container.classList.toggle('is-far', far);
  }

  /** Keep each button beside its edge of the town as the camera moves. */
  update(camera: THREE.Camera, canvas: HTMLCanvasElement): void {
    if (this.container.hidden || this.far) return;
    const rect = canvas.getBoundingClientRect();
    for (const direction of DIRECTIONS) {
      const button = this.buttons.get(direction)!;
      if (button.hidden) continue;
      this.point.copy(ANCHOR[direction]).project(camera);
      const x = rect.left + (this.point.x + 1) / 2 * rect.width;
      const y = rect.top + (1 - this.point.y) / 2 * rect.height;
      const clampedX = Math.min(rect.right - KEEP_CLEAR.side, Math.max(rect.left + KEEP_CLEAR.side, x));
      const clampedY = Math.min(rect.bottom - KEEP_CLEAR.bottom, Math.max(rect.top + KEEP_CLEAR.top, y));
      button.style.transform = `translate(${clampedX}px, ${clampedY}px) translate(-50%, -50%)`;
    }
  }

  private activate(direction: EdgeDirection): void {
    const state = this.states.get(direction);
    if (!this.enabled || !state) return;
    if (state.kind === 'travel') {
      this.options.onTravel(state.town);
    } else if (state.kind === 'expand') {
      this.pending = direction;
      this.dialogTitle.textContent = `New town to the ${direction}`;
      this.nameInput.value = suggestTownName(this.city?.name ?? '', direction, this.townNames());
      this.dialog.hidden = false;
      this.nameInput.focus();
      this.nameInput.select();
    }
  }

  private townNames(): string[] {
    return (this.world?.cities ?? []).map(town => town.name);
  }

  private closeDialog(): void {
    this.pending = null;
    this.dialog.hidden = true;
  }
}
