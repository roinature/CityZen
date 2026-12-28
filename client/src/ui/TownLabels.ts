import { getCulture } from '../cart/cultureRegistry.js';
import { resolveEraBadge } from '../world/eraWorld.js';
import * as THREE from 'three';
import { CELL_SIZE, DEFAULT_GRID_SIZE, getSite, tileOf, type CityState, type WorldCityEntry, type UtilityWarnings, type WorldState, type ZoningSummary } from '@cityzen/shared';
import { DEMAND_NAMES, LOW_DEMAND, type DemandKind } from './demandAdvice.js';
import { LAYER_ICONS, SECONDARY_ICONS } from './ToolbarIcons.js';

export interface TownLabelsOptions {
  /** Open another town. */
  onTravel(town: WorldCityEntry): void;
  /** Look at the town already open. */
  onHome(): void;
  /** Ground height, in world units, at the middle of the tile this many tiles away. */
  groundHeight(dx: number, dz: number): number;
  /** A wheel turn over a label, which should zoom the map beneath it. */
  onWheel(event: WheelEvent): void;
}

/** The labels show once the view is this tall, in world units, and go again when it is back under the second. */
const SHOW_AT = 62;
const HIDE_AT = 56;
/** Height of a label's foot above the ground, in world units: about the roofs of a low town. */
const ABOVE_GROUND = 3 * CELL_SIZE;
/** How far a label's middle stays inside the screen, clear of the tool rails and bars. */
const KEEP_CLEAR = { side: 170, top: 150, bottom: 90 };
/** Space kept between two labels, in pixels. */
const GAP = 6;

const ZONE_KINDS: readonly DemandKind[] = ['residential', 'commercial', 'industrial'];
/** Zone colours, as on the demand meters of the toolbar. */
const ZONE_COLORS: Record<keyof ZoningSummary, string> = {
  residential: '#66BB6A', commercial: '#42A5F5', industrial: '#FFA726', agriculture: '#b69243', unzoned: '#8A9590',
};

type UtilityKind = keyof UtilityWarnings;
const UTILITY_KINDS: readonly UtilityKind[] = ['power', 'water', 'sewage'];
/** What each warning means, in words. */
const UTILITY_WORDS: Record<UtilityKind, { alert: string; warn: string }> = {
  power: { alert: 'Buildings without power', warn: 'Power is running short' },
  water: { alert: 'Buildings without water', warn: 'Water is running short' },
  sewage: { alert: 'Sewage is backing up', warn: 'Sewage treatment is nearly full' },
};

/** The zones a town wants more of; a demand the toolbar marks as low does not count. */
export function zonesInDemand(town: WorldCityEntry): DemandKind[] {
  return ZONE_KINDS.filter(kind => (town.demand?.[kind] ?? 0) > LOW_DEMAND);
}

/** How many live in a town, or how many work there when nobody lives in it. */
function peopleText({ population, workers = 0 }: WorldCityEntry): string {
  const [count, noun] = population === 0 && workers > 0 ? [workers, 'worker'] : [population, 'citizen'];
  return `${count.toLocaleString()} ${noun}${count === 1 ? '' : 's'}`;
}

/** A circle split by how the land is zoned, and the same in words; null when there is no land to split. */
export function zoningCircle(zoning: ZoningSummary | undefined): { background: string; text: string } | null {
  if (!zoning) return null;
  const parts = ([...ZONE_KINDS, 'agriculture', 'unzoned'] as const)
    .map(kind => ({ kind, cells: Math.max(0, Number(zoning[kind]) || 0) }));
  const total = parts.reduce((sum, part) => sum + part.cells, 0);
  if (!total) return null;
  let cells = 0;
  const slices: string[] = [], words: string[] = [];
  for (const part of parts) {
    if (!part.cells) continue;
    const from = cells / total * 100;
    cells += part.cells;
    slices.push(`${ZONE_COLORS[part.kind]} ${from.toFixed(1)}% ${(cells / total * 100).toFixed(1)}%`);
    const share = part.cells / total * 100;
    words.push(`${share < 1 ? '<1' : Math.round(share)}% ${part.kind}`);
  }
  return { background: `conic-gradient(${slices.join(', ')})`, text: words.join(', ') };
}

export interface Box { x: number; y: number; width: number; height: number }

/**
 * Moves boxes, given by their middles, apart up or down until none overlap.
 * Earlier ones hold their place; `top` and `bottom` bound the middles.
 */
export function spreadApart(boxes: readonly Box[], top: number, bottom: number): Box[] {
  const placed: Box[] = [];
  for (const box of boxes) {
    const beside = placed.filter(other => Math.abs(other.x - box.x) < (other.width + box.width) / 2 + GAP);
    const clear = (y: number) => beside.every(other => Math.abs(other.y - y) >= (other.height + box.height) / 2 + GAP - 1e-6);
    // The nearest free place is either its own or right against another label.
    const places = beside.flatMap(other => {
      const apart = (other.height + box.height) / 2 + GAP;
      return [other.y - apart, other.y + apart];
    }).filter(y => y >= top && y <= bottom && clear(y));
    const y = clear(box.y) || !places.length
      ? box.y
      : places.reduce((best, at) => Math.abs(at - box.y) < Math.abs(best - box.y) ? at : best);
    placed.push({ ...box, y });
  }
  return placed;
}

interface Label {
  town: WorldCityEntry;
  button: HTMLButtonElement;
  arrow: HTMLSpanElement;
  name: HTMLSpanElement;
  era: HTMLSpanElement;
  people: HTMLSpanElement;
  circle: HTMLSpanElement;
  dots: Record<DemandKind, HTMLSpanElement>;
  warnings: Record<UtilityKind, HTMLSpanElement>;
  /** Marks a town that Auto maintain looks after by itself. */
  auto: HTMLSpanElement;
  /** What the dots, circle, warnings and title were last drawn for. */
  zonesKey: string;
  dx: number;
  dz: number;
  /** Out of view, so held at the edge of the screen. */
  away: boolean;
  /** Size on screen, measured only when the text changes; 0 until measured. */
  width: number;
  height: number;
}

/**
 * Zoomed out far enough to see the region, a label over each town with how
 * many people live there (or work there, if nobody does), the zones it wants, how its land is zoned and which
 * utilities are in trouble; clicking one opens that town. A town out of view
 * keeps its label at the edge of the screen, pointing the way.
 */
export class TownLabels {
  private container = document.createElement('div');
  private labels = new Map<string, Label>();
  private homeId: string | null = null;
  private visible = false;
  private point = new THREE.Vector3();

  constructor(parent: HTMLElement, private options: TownLabelsOptions) {
    this.container.className = 'town-labels';
    this.container.hidden = true;
    parent.append(this.container);
  }

  /** The towns around `city`, itself included; null for no labels. `auto`: whether a town is looked after by itself. */
  setTowns(city: CityState | null, world: WorldState | null, auto: (town: WorldCityEntry) => boolean = () => false): void {
    const site = getSite(city?.siteId);
    const towns = city && site ? (world?.cities ?? []).filter(town => town.siteId === site.id) : [];
    this.homeId = city?.id ?? null;
    const home = city ? tileOf(city) : null;
    const kept = new Set<string>();
    // A town on its own is already named in the bar above.
    if (home && towns.length > 1) for (const town of towns) {
      kept.add(town.cityId);
      const label = this.labels.get(town.cityId) ?? this.create(town);
      const tile = tileOf(town);
      label.town = town;
      label.dx = tile.tx - home.tx;
      label.dz = tile.tz - home.tz;
      const here = town.cityId === this.homeId;
      const people = peopleText(town);
      if (label.name.textContent !== town.name || label.people.textContent !== people) {
        label.name.textContent = town.name;
        label.people.textContent = people;
        label.width = 0;
      }
      // Neighbouring towns of another era show their era, so mixed-era regions read at a glance.
      const badge = here ? null : resolveEraBadge(town.cultureId, id => getCulture(id));
      const eraText = badge && badge.label !== 'Modern' ? badge.label : '';
      if (label.era.textContent !== eraText) {
        label.era.textContent = eraText;
        label.era.hidden = !eraText;
        if (badge) label.era.style.setProperty('--era-accent', badge.accent);
        label.width = 0;
      }
      label.button.classList.toggle('is-here', here);
      this.showZones(label, here, auto(town));
    }
    for (const [id, label] of this.labels) {
      if (kept.has(id)) continue;
      label.button.remove();
      this.labels.delete(id);
    }
  }

  /** The dots, the circle, the warnings and the words on hover; the page is touched only when one of them changes. */
  private showZones(label: Label, here: boolean, auto: boolean): void {
    const { name, zoning, demand, utilityWarnings } = label.town;
    const wanted = zonesInDemand(label.town);
    const key = [here, auto, name, !!demand, wanted, zoning?.residential, zoning?.commercial, zoning?.industrial, zoning?.unzoned,
      ...UTILITY_KINDS.map(kind => utilityWarnings?.[kind])].join('|');
    if (key === label.zonesKey) return;
    label.zonesKey = key;
    label.auto.hidden = !auto;
    for (const kind of ZONE_KINDS) {
      const hidden = !wanted.includes(kind);
      if (label.dots[kind].hidden === hidden) continue;
      label.dots[kind].hidden = hidden;
      label.width = 0;
    }
    const troubles: string[] = [];
    for (const kind of UTILITY_KINDS) {
      const level = utilityWarnings?.[kind];
      const icon = label.warnings[kind];
      if (level) {
        icon.dataset.status = level;
        troubles.push(UTILITY_WORDS[kind][level]);
      }
      if (icon.hidden === !level) continue;
      icon.hidden = !level;
      label.width = 0;
    }
    const circle = zoningCircle(zoning);
    if (label.circle.hidden === !!circle) {
      label.circle.hidden = !circle;
      label.width = 0;
    }
    if (circle) label.circle.style.background = circle.background;
    label.button.title = [
      here ? `You are in ${name}` : `Go to ${name}`,
      ...troubles,
      ...(auto ? ['Auto maintain is running here'] : []),
      ...(demand ? [`In demand: ${wanted.map(kind => DEMAND_NAMES[kind].toLowerCase()).join(', ') || 'nothing'}`] : []),
      ...(circle ? [`Land: ${circle.text}`] : []),
    ].join('\n');
  }

  /** Whether the labels are showing, for a view this many world units tall. */
  setViewHeight(height: number): boolean {
    this.visible = this.labels.size > 0 && height >= (this.visible ? HIDE_AT : SHOW_AT);
    if (this.container.hidden === this.visible) this.container.hidden = !this.visible;
    return this.visible;
  }

  /** Keep each label over its town as the camera moves. */
  update(camera: THREE.Camera, canvas: HTMLCanvasElement): void {
    if (!this.visible) return;
    const rect = canvas.getBoundingClientRect();
    const left = rect.left + KEEP_CLEAR.side, right = rect.right - KEEP_CLEAR.side;
    const top = rect.top + KEEP_CLEAR.top, bottom = rect.bottom - KEEP_CLEAR.bottom;
    // The town on screen holds its place, then the nearest to it.
    const labels = [...this.labels.values()].sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
    for (const label of labels) {
      if (label.width) continue;
      label.width = label.button.offsetWidth;
      label.height = label.button.offsetHeight;
    }
    const spots = labels.map(label => {
      const middle = (tiles: number) => (tiles + 0.5) * DEFAULT_GRID_SIZE * CELL_SIZE;
      this.point.set(middle(label.dx), this.options.groundHeight(label.dx, label.dz) + ABOVE_GROUND, middle(label.dz));
      const behind = this.point.applyMatrix4(camera.matrixWorldInverse).z >= 0;
      this.point.applyMatrix4(camera.projectionMatrix);
      // Behind the camera the projection turns over; far out that way is off the right edge.
      const turn = behind ? -1000 : 1;
      const x = rect.left + (this.point.x * turn + 1) / 2 * rect.width;
      const y = rect.top + (1 - this.point.y * turn) / 2 * rect.height - label.height / 2;
      const away = x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
      return {
        away, angle: Math.atan2(y - (top + bottom) / 2, x - (left + right) / 2),
        x: Math.min(right, Math.max(left, x)), y: Math.min(bottom, Math.max(top, y)),
        width: label.width, height: label.height,
      };
    });
    spreadApart(spots, top, bottom).forEach(({ x, y }, i) => {
      const { button, arrow } = labels[i];
      const { away, angle } = spots[i];
      if (away !== labels[i].away) {
        labels[i].away = away;
        button.classList.toggle('is-away', away);
        // The arrow takes room of its own.
        labels[i].width = 0;
      }
      if (away) arrow.style.transform = `rotate(${angle}rad)`;
      button.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    });
  }

  private create(town: WorldCityEntry): Label {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hud-button town-label';
    const arrow = document.createElement('span');
    arrow.className = 'town-label-arrow';
    arrow.textContent = '➤';
    arrow.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'town-label-name';
    const people = document.createElement('span');
    people.className = 'town-label-people';
    const era = document.createElement('span');
    era.className = 'town-label-era';
    era.hidden = true;
    const circle = document.createElement('span');
    circle.className = 'town-label-zoning';
    circle.hidden = true;
    const demand = document.createElement('span');
    demand.className = 'town-label-demand';
    const dot = (kind: DemandKind) => {
      const el = document.createElement('span');
      el.className = 'town-label-dot';
      el.style.background = ZONE_COLORS[kind];
      el.hidden = true;
      demand.append(el);
      return el;
    };
    const dots = { residential: dot('residential'), commercial: dot('commercial'), industrial: dot('industrial') };
    const troubles = document.createElement('span');
    troubles.className = 'town-label-warnings';
    const warning = (kind: UtilityKind) => {
      const el = document.createElement('span');
      el.className = 'town-label-warning';
      el.innerHTML = LAYER_ICONS[kind];
      el.hidden = true;
      troubles.append(el);
      return el;
    };
    const warnings = { power: warning('power'), water: warning('water'), sewage: warning('sewage') };
    const auto = document.createElement('span');
    auto.className = 'town-label-auto';
    auto.innerHTML = SECONDARY_ICONS.autoMaintain;
    auto.hidden = true;
    button.append(arrow, name, era, people, demand, circle, troubles, auto);
    const label: Label = { town, button, arrow, name, era, people, circle, dots, warnings, auto, zonesKey: '', dx: 0, dz: 0, away: false, width: 0, height: 0 };
    button.addEventListener('click', () => {
      if (label.town.cityId === this.homeId) this.options.onHome();
      else this.options.onTravel(label.town);
    });
    button.addEventListener('wheel', event => {
      event.preventDefault();
      this.options.onWheel(event);
    }, { passive: false });
    this.labels.set(town.cityId, label);
    this.container.append(button);
    return label;
  }
}
