import { attachScrollHint } from './scrollHint.js';
import {
  formatMoney, formatYearly,
  BUILDING_DEFS,
  BuildingType,
  INFRA_ENERGY_TYPES,
  INFRA_SEWAGE_TYPES,
  INFRA_WATER_TYPES,
  SERVICE_RADIUS_DEFS,
  SERVICE_SERIES_META,
  SERVICE_SERIES_ORDER,
  evaluateBusNetwork,
  evaluateCityUtilities,
  getTransitCoverageShare,
  getUtilityWarnings,
  waterCost,
  evaluateServiceCoverage,
  getCultureBuildingLabel,
  getEffectiveSize,
  getServiceRadius,
  getServiceSeries,
  hasServiceRadius,
  isBuildingAllowedInCulture,
  isRailTrack,
  isRoad,
  isUtilityConduit,
  isZone,
  type CityState,
  type CultureConfig,
  type PlacedBuilding,
  type ServiceCoverageReport,
  type UtilityExportKind,
  type UtilityGridReport,
  type UtilityLayer,
} from '@cityzen/shared';
import type { ServiceFilter } from '../world/ServiceCoverageOverlay.js';
import { HAPPINESS_BANDS, computeZoneHappiness, happinessColorHex, type ZoneHappiness } from '../world/zoneHappiness.js';
import { isTransportType } from '../world/transportView.js';
import { BuildingFactory } from '../world/BuildingFactory.js';
import type { ToolMode } from './BuildTools.js';
import { LAYER_ICONS } from './ToolbarIcons.js';
import { applyToolbarIcon, getCultureBuildingIcon, getCultureLayerIcon, getCultureToolIcon, isRasterIconUrl } from './cultureToolbar.js';
import { MODERN_LAYER_ICONS } from './modernToolbarIcons.js';
import { getMinimumBuildCost, isClickBlocked, setAffordable } from './affordability.js';
import { formatAmount, formatFlow, formatPower } from './utilityFormat.js';

/** Map layers in the switcher: the utility layers plus the Services and Transport layers, which are views of the surface. */
export type MapLayer = UtilityLayer | 'services' | 'transport';

/** The layer that building on this map layer happens on. */
export function placementLayer(layer: MapLayer): UtilityLayer {
  return layer === 'services' || layer === 'transport' ? 'surface' : layer;
}

export interface UtilityLayerCallbacks {
  onSelectLayer: (layer: MapLayer) => void;
  onServiceFilter: (filter: ServiceFilter) => void;
  onSelectBuilding: (type: BuildingType, layer: MapLayer) => void;
  onSelectBulldoze: (layer: UtilityLayer) => void;
  /** Pan the camera to a facility listed in the inspector and select it. */
  onFocusBuilding: (building: PlacedBuilding, center: { x: number; z: number }) => void;
  /** Toggle the era warfare / army command & resources panel. */
  onToggleWarfare?: () => void;
}

const WARFARE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/>' +
  '<path d="M14.5 6.5L18 3h3v3l-3.5 3.5"/><path d="M5 14l4 4"/><path d="M7 17l-3 3"/><path d="M3 21l2-2"/>' +
  '</svg>';

const LAYER_META: ReadonlyArray<{
  id: MapLayer;
  label: string;
  title: string;
  accent: string;
  icon: string;
  types: readonly BuildingType[];
}> = [
  {
    id: 'surface',
    label: 'Surface',
    title: 'Surface View',
    accent: '#a7dfb8',
    icon: LAYER_ICONS.surface,
    types: [],
  },
  {
    id: 'power',
    label: 'Power',
    title: 'Electricity Grid',
    accent: '#ffd54f',
    icon: LAYER_ICONS.power,
    types: INFRA_ENERGY_TYPES,
  },
  {
    id: 'water',
    label: 'Water',
    title: 'Water & Hydrology',
    accent: '#4fc3f7',
    icon: LAYER_ICONS.water,
    types: INFRA_WATER_TYPES,
  },
  {
    id: 'sewage',
    label: 'Sewage',
    title: 'Sewage & Drainage',
    accent: '#4db6ac',
    icon: LAYER_ICONS.sewage,
    types: INFRA_SEWAGE_TYPES,
  },
  {
    id: 'services',
    label: 'Services',
    title: 'Service Coverage',
    accent: '#b39ddb',
    icon: LAYER_ICONS.services,
    types: [],
  },
  {
    id: 'transport',
    label: 'Transport',
    title: 'Transport Networks',
    accent: '#ffb74d',
    icon: LAYER_ICONS.transport,
    types: [],
  },
];

function serviceViewLabel(filter: ServiceFilter): string {
  return filter === 'happiness' ? 'Happiness' : SERVICE_SERIES_META[filter].label;
}

function serviceViewColor(filter: ServiceFilter): string {
  return filter === 'happiness' ? '#ffd166' : SERVICE_SERIES_META[filter].color;
}

/** Share (0–100) of homes / residents a series reaches. */
function seriesCoveragePct(report: ServiceCoverageReport, series: (typeof SERVICE_SERIES_ORDER)[number]): number {
  const s = report.series[series];
  if (report.totalResidents > 0) return Math.round((s.coveredResidents / report.totalResidents) * 100);
  return report.totalZones > 0 ? Math.round((s.coveredZones / report.totalZones) * 100) : 0;
}

function formatBuildingSpec(type: BuildingType): string {
  const def = BUILDING_DEFS[type];
  const e = def.effects;
  const parts = [formatMoney(def.cost)];
  if (type === BuildingType.UTILITY_POWER_LINE) {
    parts.push('span 6', 'range 4');
  } else if (isUtilityConduit(type)) {
    parts.push('drag');
  } else {
    parts.push(`${def.size.w}×${def.size.d}`);
  }
  if (e.powerGenerationMW) parts.push(`+${formatPower(e.powerGenerationMW)}`, 'range 6');
  if (e.waterSupplyM3) parts.push(formatFlow(e.waterSupplyM3));
  if (e.sewageCapacityM3) parts.push(formatFlow(e.sewageCapacityM3));
  if (e.requiresWaterSource) parts.push('source');
  if (type === BuildingType.ENERGY_SUBSTATION) parts.push('range 9');
  return parts.join(' · ');
}

function applyBuildingRoundIcon(btn: HTMLButtonElement, type: BuildingType, culture: CultureConfig | null): void {
  const def = BUILDING_DEFS[type];
  const customSvg = getCultureBuildingIcon(type, culture);
  const iconPath = customSvg ? null : BuildingFactory.getBuildingIcon(type);

  if (customSvg) {
    if (!isRasterIconUrl(customSvg) && (isZone(type) || isUtilityConduit(type))) {
      btn.classList.add('tool-round-btn-tinted');
      btn.style.setProperty('--btn-accent', def.color);
    }
    applyToolbarIcon(btn, customSvg);
  } else if (iconPath) {
    btn.classList.add('tool-round-btn-artifact');
    const thumb = document.createElement('span');
    thumb.className = 'tool-btn-thumb';
    thumb.style.backgroundColor = def.color;
    thumb.style.backgroundImage = `url(${iconPath})`;
    btn.appendChild(thumb);
  } else {
    const swatch = document.createElement('span');
    swatch.className = 'tool-btn-swatch';
    swatch.style.backgroundColor = def.color;
    btn.appendChild(swatch);
  }
}

/**
 * Horizontal Layer Switcher + Utility Build Rail & Network Inspector for
 * Electricity (`power`), Water & Hydrology (`water`), and Sewage (`sewage`).
 */
export class UtilityLayerEditor {
  private readonly root: HTMLDivElement;
  private readonly switcher: HTMLDivElement;
  private readonly toolsRail: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly tooltip: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly statsEl: HTMLDivElement;
  private readonly meterFillEl: HTMLDivElement;
  private readonly hintEl: HTMLParagraphElement;
  private readonly legendEl: HTMLDivElement;
  private readonly facilitiesEl: HTMLDivElement;
  private facilitiesSignature = '';

  private readonly tabButtons = new Map<MapLayer, HTMLButtonElement>();
  private readonly tabDots = new Map<MapLayer, HTMLSpanElement>();
  private readonly tabStatuses = new Map<MapLayer, 'ok' | 'warn' | 'alert' | 'idle'>();
  private readonly filterButtons = new Map<ServiceFilter, HTMLButtonElement>();
  private serviceFilter: ServiceFilter = 'happiness';
  private serviceViewLabel: HTMLSpanElement | null = null;
  private serviceBuildings: HTMLDivElement | null = null;
  private lastServiceReport: ServiceCoverageReport | null = null;
  private lastHappiness: ZoneHappiness[] = [];
  private toolButtons = new Map<BuildingType, HTMLButtonElement>();
  private bulldozeBtn: HTMLButtonElement | null = null;
  private inspectorBtn: HTMLButtonElement | null = null;
  private inspectorDot: HTMLSpanElement | null = null;
  private readonly warfareSep: HTMLDivElement;
  private readonly warfareBtn: HTMLButtonElement;
  private readonly warfareDot: HTMLSpanElement;
  private warfareActive = false;

  /** What the city can spend; Infinity with unlimited money. */
  private funds = Infinity;
  private activeLayer: MapLayer = 'surface';
  private activeBuilding: BuildingType | null = null;
  private activeToolMode: ToolMode = 'pointer';
  private inspectorOpen = false;
  private lastState: CityState | null = null;
  private lastReport: UtilityGridReport | null = null;
  private culture: CultureConfig | null = null;

  constructor(parent: HTMLElement, private readonly callbacks: UtilityLayerCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'utility-layer-dock';

    // Level 1: Horizontal layer switcher pill rail
    this.switcher = document.createElement('div');
    this.switcher.className = 'build-rail utility-layer-bar';
    this.switcher.setAttribute('role', 'tablist');
    this.switcher.setAttribute('aria-label', 'City utility layers (press L to cycle)');

    for (const meta of LAYER_META) {
      if (meta.id === 'power' || meta.id === 'services') {
        const sep = document.createElement('div');
        sep.className = 'utility-rail-sep';
        this.switcher.appendChild(sep);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn utility-layer-tab';
      btn.dataset.layer = meta.id;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-label', meta.label);
      btn.setAttribute('aria-selected', String(meta.id === 'surface'));
      btn.setAttribute('aria-pressed', String(meta.id === 'surface'));
      btn.dataset.tooltipTitle = meta.title;
      btn.dataset.tooltipSub = meta.id === 'surface' ? 'Normal city view (L)'
        : meta.id === 'transport' ? 'Roads, rail and bus lines without the buildings (L)' : 'Click to edit (L)';

      let dot: HTMLSpanElement | undefined;
      if (meta.id !== 'surface' && meta.id !== 'transport') {
        dot = document.createElement('span');
        dot.className = 'utility-layer-dot';
        this.tabDots.set(meta.id, dot);
      }
      this.applyLayerTabIcon(btn, getCultureLayerIcon(meta.id, this.culture, meta.icon), dot);

      btn.addEventListener('click', () => {
        const next = this.activeLayer === meta.id && meta.id !== 'surface' ? 'surface' : meta.id;
        this.callbacks.onSelectLayer(next);
      });
      this.switcher.appendChild(btn);
      this.tabButtons.set(meta.id, btn);
    }

    // Optional Warfare / Army toggle (shown only in eras with rules.warfare.enabled)
    this.warfareSep = document.createElement('div');
    this.warfareSep.className = 'utility-rail-sep';
    this.warfareSep.hidden = true;

    this.warfareBtn = document.createElement('button');
    this.warfareBtn.type = 'button';
    this.warfareBtn.className = 'tool-round-btn utility-layer-tab';
    this.warfareBtn.dataset.layer = 'warfare';
    this.warfareBtn.setAttribute('role', 'tab');
    this.warfareBtn.setAttribute('aria-label', 'Army & War Resources');
    this.warfareBtn.setAttribute('aria-selected', 'false');
    this.warfareBtn.setAttribute('aria-pressed', 'false');
    this.warfareBtn.dataset.tooltipTitle = 'Army & War Resources';
    this.warfareBtn.dataset.tooltipSub = 'Toggle troops, war resources, forge & RTS command';
    this.warfareBtn.innerHTML = WARFARE_ICON;
    this.warfareBtn.hidden = true;

    this.warfareDot = document.createElement('span');
    this.warfareDot.className = 'utility-layer-dot';
    this.warfareDot.dataset.status = 'idle';
    this.warfareBtn.appendChild(this.warfareDot);

    this.warfareBtn.addEventListener('click', () => {
      this.callbacks.onToggleWarfare?.();
    });
    this.switcher.append(this.warfareSep, this.warfareBtn);

    // Level 2: Horizontal utility build tools rail
    this.toolsRail = document.createElement('div');
    this.toolsRail.className = 'build-rail utility-tools-rail';
    this.toolsRail.id = 'utility-layer-tools-rail';
    this.toolsRail.setAttribute('role', 'toolbar');
    this.toolsRail.setAttribute('aria-label', 'Utility layer tools');
    this.toolsRail.hidden = true;

    // Optional expanded network stats & legend inspector card
    this.panel = document.createElement('div');
    this.panel.className = 'utility-layer-panel';
    this.panel.id = 'utility-layer-inspector';
    this.panel.hidden = true;

    const header = document.createElement('div');
    header.className = 'utility-layer-header';
    this.titleEl = document.createElement('h3');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tool-round-btn tool-round-btn-sm utility-layer-close';
    closeBtn.innerHTML = LAYER_ICONS.close;
    closeBtn.setAttribute('aria-label', 'Hide network inspector');
    closeBtn.dataset.tooltipTitle = 'Hide Inspector';
    closeBtn.dataset.tooltipSub = 'Keep editing layer';
    closeBtn.addEventListener('click', () => this.setInspectorOpen(false));
    header.append(this.titleEl, closeBtn);

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'utility-layer-stats';

    const meterTrack = document.createElement('div');
    meterTrack.className = 'utility-meter-track';
    this.meterFillEl = document.createElement('div');
    this.meterFillEl.className = 'utility-meter-fill';
    meterTrack.appendChild(this.meterFillEl);

    this.hintEl = document.createElement('p');
    this.hintEl.className = 'utility-layer-hint';

    this.legendEl = document.createElement('div');
    this.legendEl.className = 'utility-layer-legend';

    this.facilitiesEl = document.createElement('div');
    this.facilitiesEl.className = 'utility-facilities';

    this.panel.append(header, this.statsEl, meterTrack, this.hintEl, this.facilitiesEl, this.legendEl);

    this.tooltip = document.createElement('div');
    this.tooltip.className = 'build-tooltip';
    this.tooltip.setAttribute('role', 'tooltip');
    this.tooltip.hidden = true;

    this.root.append(this.switcher, this.toolsRail, this.panel);
    attachScrollHint(this.switcher);
    attachScrollHint(this.toolsRail);
    parent.appendChild(this.root);
    // The HUD is its own stacking context (z-index 28), which would keep the tooltip under the
    // build rail; hang it off #ui-root instead, where the HUD colour variables still apply.
    (parent.closest('#ui-root') ?? document.body).appendChild(this.tooltip);

    this.bindTooltips();
    window.addEventListener('resize', () => this.alignToolsToActiveTab());
  }

  /** The vertical dock container below the layer switcher rail, for era-specific resource panels. */
  getDockElement(): HTMLDivElement {
    return this.root;
  }

  setWarfareVisible(visible: boolean): void {
    this.warfareSep.hidden = !visible;
    this.warfareBtn.hidden = !visible;
  }

  setWarfareActive(active: boolean): void {
    if (this.warfareActive === active) return;
    this.warfareActive = active;
    this.warfareBtn.classList.toggle('active', active);
    this.warfareBtn.setAttribute('aria-selected', String(active));
    this.warfareBtn.setAttribute('aria-pressed', String(active));
  }

  setWarfareAlert(status: 'idle' | 'ok' | 'warn' | 'alert'): void {
    this.warfareDot.dataset.status = status;
    this.warfareBtn.dataset.status = status;
  }

  private bindTooltips(): void {
    let activeTarget: HTMLElement | null = null;

    const show = (target: HTMLElement): void => {
      const title = target.dataset.tooltipTitle;
      if (!title) return;
      activeTarget = target;
      const sub = target.dataset.tooltipSub;
      this.tooltip.replaceChildren();
      const titleEl = document.createElement('span');
      titleEl.className = 'build-tooltip-title';
      titleEl.textContent = title;
      this.tooltip.appendChild(titleEl);
      if (sub) {
        const subEl = document.createElement('span');
        subEl.className = 'build-tooltip-sub';
        subEl.textContent = sub;
        this.tooltip.appendChild(subEl);
      }
      this.tooltip.hidden = false;

      const rect = target.getBoundingClientRect();
      const tipWidth = this.tooltip.offsetWidth;
      const tipHeight = this.tooltip.offsetHeight;
      const left = Math.max(8, Math.min(rect.left + rect.width / 2 - tipWidth / 2, window.innerWidth - tipWidth - 8));
      const preferBottom = rect.bottom + 10;
      const top = preferBottom + tipHeight <= window.innerHeight - 8
        ? preferBottom
        : Math.max(8, rect.top - tipHeight - 10);
      this.tooltip.style.left = `${left}px`;
      this.tooltip.style.top = `${top}px`;
    };

    const hide = (): void => {
      activeTarget = null;
      this.tooltip.hidden = true;
    };

    this.root.addEventListener('pointerover', (event) => {
      if ((event as PointerEvent).pointerType === 'touch') return;
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (btn) show(btn);
    });

    this.root.addEventListener('pointerout', (event) => {
      if (!activeTarget) return;
      const next = (event.relatedTarget as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (next !== activeTarget) hide();
    });

    this.root.addEventListener('focusin', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (btn && btn.matches(':focus-visible')) show(btn);
    });

    this.root.addEventListener('focusout', () => hide());
    this.switcher.addEventListener('scroll', hide, { passive: true });
    this.toolsRail.addEventListener('scroll', hide, { passive: true });
  }

  getLayer(): MapLayer {
    return this.activeLayer;
  }

  getServiceFilter(): ServiceFilter {
    return this.serviceFilter;
  }

  /** Names the tools as the era does, and leaves out layers and tools it lacks, such as the power grid. */
  setCulture(culture: CultureConfig | null): void {
    if (this.culture === culture) return;
    this.culture = culture;
    this.tooltip.hidden = true;
    for (const meta of LAYER_META) {
      const btn = this.tabButtons.get(meta.id)!;
      btn.hidden = !this.hasLayer(meta.id);
      btn.dataset.tooltipTitle = this.layerTitle(meta.id);
      this.applyLayerTabIcon(btn, getCultureLayerIcon(meta.id, culture, meta.icon), this.tabDots.get(meta.id));
    }
    this.applyLayerTabIcon(this.warfareBtn, getCultureLayerIcon('warfare', culture, WARFARE_ICON), this.warfareDot);
    if (!this.hasLayer(this.activeLayer)) {
      this.callbacks.onSelectLayer('surface');
    } else if (this.activeLayer === 'services') {
      const lost = !this.serviceFilters().includes(this.serviceFilter);
      this.renderServiceTools();
      if (lost) {
        this.setServiceFilter('happiness');
        this.callbacks.onServiceFilter('happiness');
      }
    } else if (this.activeLayer === 'power' || this.activeLayer === 'water' || this.activeLayer === 'sewage') {
      this.renderLayerTools(this.activeLayer);
    }
    if (!this.serviceFilters().includes(this.serviceFilter)) this.serviceFilter = 'happiness';
  }

  private applyLayerTabIcon(btn: HTMLButtonElement, icon: string, dot?: HTMLSpanElement): void {
    applyToolbarIcon(btn, icon);
    if (dot) btn.appendChild(dot);
  }

  /** Whether the era has anything to build on a utility layer; the others are always there. */
  private hasLayer(layer: MapLayer): boolean {
    const types = LAYER_META.find(m => m.id === layer)!.types;
    return !types.length || types.some(type => isBuildingAllowedInCulture(type, this.culture));
  }

  private layerTitle(layer: MapLayer): string {
    const own = layer === 'power' || layer === 'water' || layer === 'sewage' ? this.culture?.toolbar?.layers?.[layer] : undefined;
    return own ?? LAYER_META.find(m => m.id === layer)!.title;
  }

  private buildingLabel(type: BuildingType): string {
    return getCultureBuildingLabel(type, BUILDING_DEFS[type].label, this.culture);
  }

  /** The buildings of a service that the era has. */
  private serviceTypes(filter: Exclude<ServiceFilter, 'happiness'>): BuildingType[] {
    return (Object.keys(SERVICE_RADIUS_DEFS) as BuildingType[])
      .filter(t => SERVICE_RADIUS_DEFS[t]?.series === filter && isBuildingAllowedInCulture(t, this.culture));
  }

  private serviceFilters(): ServiceFilter[] {
    return ['happiness', ...SERVICE_SERIES_ORDER.filter(series => this.serviceTypes(series).length > 0)];
  }

  cycleLayer(): MapLayer {
    const order = LAYER_META.map(m => m.id).filter(id => this.hasLayer(id));
    const next = order[(order.indexOf(this.activeLayer) + 1) % order.length];
    this.callbacks.onSelectLayer(next);
    return next;
  }

  setLayer(layer: MapLayer): void {
    const changed = this.activeLayer !== layer;
    this.activeLayer = layer;
    for (const [id, btn] of this.tabButtons) {
      const active = id === layer;
      btn.setAttribute('aria-selected', String(active));
      btn.setAttribute('aria-pressed', String(active));
    }

    if (layer === 'surface') {
      this.toolsRail.hidden = true;
      this.panel.hidden = true;
      this.tooltip.hidden = true;
      return;
    }

    this.toolsRail.hidden = false;
    this.panel.dataset.layer = layer;
    if (changed) {
      if (layer === 'services') {
        this.renderServiceTools();
        this.renderServiceLegend();
      } else if (layer === 'transport') {
        this.renderTransportTools();
      } else {
        this.renderLayerTools(layer);
        this.renderLegend(layer);
      }
    }
    this.syncPanelVisibility();
    this.refreshStats();
    this.alignToolsToActiveTab();
  }

  /**
   * Slides the tools rail so its first button sits right under the selected layer tab, and the
   * details panel under the rail, each pulled back left as far as needed to stay on screen.
   */
  private alignToolsToActiveTab(): void {
    const tab = this.tabButtons.get(this.activeLayer);
    const first = this.toolsRail.firstElementChild as HTMLElement | null;
    if (this.toolsRail.hidden || !tab || !first) return;
    const railLeft = this.shiftUnder(this.toolsRail, first, tab.getBoundingClientRect().left);
    if (!this.panel.hidden) this.shiftUnder(this.panel, this.panel, railLeft);
  }

  /** Moves `el` right (by margin) until `anchor` starts at `targetLeft`, clamped to the room between the toolbars at the sides. Returns el's new left. */
  private shiftUnder(el: HTMLElement, anchor: HTMLElement, targetLeft: number): number {
    el.style.marginLeft = '0px';
    const rect = el.getBoundingClientRect();
    const wanted = targetLeft - anchor.getBoundingClientRect().left;
    // The city's own toolbar stands along the right edge, over whatever reaches it.
    const dock = document.querySelector('.secondary-dock')?.getBoundingClientRect();
    const edge = dock?.width ? Math.min(window.innerWidth - 12, dock.left - 6) : window.innerWidth - 12;
    const room = edge - rect.right;
    // The build toolbar stands along the left one.
    const rail = document.querySelector('.build-rail-main')?.getBoundingClientRect();
    const clear = rail?.width ? rail.right + 6 - rect.left : 0;
    const shift = Math.round(Math.max(0, clear, Math.min(wanted, room)));
    el.style.marginLeft = `${shift}px`;
    return rect.left + shift;
  }

  private setInspectorOpen(open: boolean): void {
    this.inspectorOpen = open;
    this.tooltip.hidden = true;
    this.syncPanelVisibility();
    if (open) {
      this.refreshStats();
    }
  }

  private syncPanelVisibility(): void {
    const visible = this.activeLayer !== 'surface' && this.inspectorOpen;
    this.panel.hidden = !visible;
    if (visible) this.alignToolsToActiveTab();
    if (this.inspectorBtn) {
      this.inspectorBtn.setAttribute('aria-expanded', String(visible));
      this.inspectorBtn.setAttribute('aria-pressed', String(visible));
      this.syncInspectorTooltip();
    }
  }

  setActiveTool(mode: ToolMode, building: BuildingType | null): void {
    this.activeToolMode = mode;
    this.activeBuilding = building;
    this.syncToolSelection();
  }

  update(state: CityState | null, precomputedReport?: UtilityGridReport | null): void {
    this.lastState = state;
    this.lastReport = state ? (precomputedReport ?? evaluateCityUtilities(state)) : null;
    this.lastServiceReport = state ? evaluateServiceCoverage(state) : null;
    this.lastHappiness = state ? computeZoneHappiness(state) : [];
    this.updateStatusDots();
    if (!this.panel.hidden) {
      this.refreshStats();
    }
  }

  /** Nothing is built from this view's own rail: it holds the stats and legend. */
  private renderTransportTools(): void {
    const meta = LAYER_META.find(m => m.id === 'transport')!;
    this.titleEl.textContent = meta.title;
    this.titleEl.style.color = meta.accent;
    this.toolsRail.replaceChildren();
    this.toolButtons.clear();
    this.filterButtons.clear();
    this.serviceBuildings = null;
    this.bulldozeBtn = null;
    this.legendEl.replaceChildren();
    this.appendInspectorButton('transport', meta.title);
    this.inspectorDot?.remove();
    this.inspectorDot = null;
  }

  private refreshTransportStats(): void {
    const state = this.lastState;
    if (!state) {
      this.statsEl.textContent = '';
      this.hintEl.textContent = '';
      this.legendEl.replaceChildren();
      return;
    }
    const lines = state.busLines ?? [];
    const report = evaluateBusNetwork(state);
    const coverage = Math.round(getTransitCoverageShare(state, report) * 100);
    const roads = state.buildings.filter(b => isRoad(b.type)).length;
    const broken = lines.filter(line => !report.routes.get(line.id)?.ok).length;
    this.renderStatRows([
      ['Road Tiles', `${roads}`],
      ['Rail Tiles', `${state.buildings.filter(b => isRailTrack(b.type)).length}`],
      ['Bus Lines', `${lines.length}`],
      ['Bus Stops', `${new Set(lines.flatMap(line => line.stops.map(s => `${s.x},${s.z}`))).size}`],
      ['Homes Near a Bus Stop', `${coverage}%`],
    ]);
    // More is better here, so a full meter is not an overload.
    this.setMeter(coverage, '#ffb74d');
    this.meterFillEl.style.backgroundColor = '#ffb74d';
    this.hintEl.textContent = roads === 0
      ? 'No roads yet. Build some to start the network.'
      : broken > 0
        ? `${broken} bus line${broken === 1 ? ' has' : 's have'} no complete route. Check that roads join ${broken === 1 ? 'its' : 'their'} stops and depots.`
        : lines.length === 0
          ? 'No bus lines yet. Build a Bus Depot and open its card to draw one.'
          : 'Numbered pins mark bus stops. Select a Bus Depot to edit its lines.';

    this.legendEl.replaceChildren();
    for (const line of lines) {
      const chip = document.createElement('span');
      chip.className = 'utility-legend-item';
      const swatch = document.createElement('i');
      swatch.style.background = line.color;
      // Line names are typed by players: text, never HTML.
      chip.append(swatch, line.name);
      this.legendEl.appendChild(chip);
    }
  }

  private renderServiceTools(): void {
    const meta = LAYER_META.find(m => m.id === 'services')!;
    this.titleEl.textContent = meta.title;
    this.titleEl.style.color = meta.accent;

    this.toolsRail.replaceChildren();
    this.toolButtons.clear();
    this.filterButtons.clear();
    this.bulldozeBtn = null;

    // A radio group: exactly one view is shown, and clicking the active one keeps it.
    const group = document.createElement('div');
    group.className = 'service-view-group';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Services map view');

    for (const filter of this.serviceFilters()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn tool-round-btn-tinted service-filter-btn';
      btn.setAttribute('role', 'radio');
      const label = serviceViewLabel(filter);
      const color = serviceViewColor(filter);
      btn.style.setProperty('--btn-accent', color);
      btn.setAttribute('aria-label', label);
      btn.dataset.tooltipTitle = label;
      btn.dataset.tooltipSub = filter === 'happiness'
        ? 'Homes coloured by how happy their residents are'
        : `${label} reach only · red homes are outside it`;
      if (filter === 'happiness') {
        btn.classList.remove('tool-round-btn-tinted');
        applyToolbarIcon(btn, MODERN_LAYER_ICONS.happiness);
      } else {
        btn.innerHTML = `<span class="service-filter-swatch" style="color:${color}"></span>`;
      }
      btn.addEventListener('click', () => {
        if (this.serviceFilter === filter) return;
        this.setServiceFilter(filter);
        this.callbacks.onServiceFilter(filter);
      });
      group.appendChild(btn);
      this.filterButtons.set(filter, btn);

      if (filter === 'happiness') {
        const sep = document.createElement('div');
        sep.className = 'utility-rail-sep';
        group.appendChild(sep);
      }
    }
    this.toolsRail.appendChild(group);

    this.serviceViewLabel = document.createElement('span');
    this.serviceViewLabel.className = 'service-view-label';
    this.serviceViewLabel.setAttribute('aria-live', 'polite');
    this.toolsRail.appendChild(this.serviceViewLabel);

    // The picked filter's buildings, so they can be placed straight from the coverage view.
    this.serviceBuildings = document.createElement('div');
    this.serviceBuildings.className = 'service-building-group';
    this.toolsRail.appendChild(this.serviceBuildings);

    const sep = document.createElement('div');
    sep.className = 'utility-rail-sep';
    this.toolsRail.appendChild(sep);

    this.appendInspectorButton('services', meta.title);
    this.syncFilterSelection();
    this.renderServiceBuildings();
  }

  private renderServiceBuildings(): void {
    const group = this.serviceBuildings;
    if (!group) return;
    group.replaceChildren();
    this.toolButtons.clear();
    const filter = this.serviceFilter;
    const types = filter === 'happiness' ? [] : this.serviceTypes(filter);
    group.hidden = types.length === 0;
    if (types.length === 0) return;

    const sep = document.createElement('div');
    sep.className = 'utility-rail-sep';
    group.appendChild(sep);
    for (const type of types) {
      const label = this.buildingLabel(type);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn';
      btn.setAttribute('aria-label', label);
      btn.dataset.tooltipTitle = label;
      btn.dataset.tooltipSub = `${formatBuildingSpec(type)} · reach ${SERVICE_RADIUS_DEFS[type]!.radius}`;
      applyBuildingRoundIcon(btn, type, this.culture);
      btn.addEventListener('click', () => {
        if (!isClickBlocked(btn)) this.callbacks.onSelectBuilding(type, 'services');
      });
      group.appendChild(btn);
      this.toolButtons.set(type, btn);
    }
    this.syncToolSelection();
  }

  private setServiceFilter(filter: ServiceFilter): void {
    this.serviceFilter = filter;
    this.syncFilterSelection();
    this.renderServiceBuildings();
    this.renderServiceLegend();
    this.refreshStats();
    this.alignToolsToActiveTab();
  }

  private syncFilterSelection(): void {
    for (const [f, btn] of this.filterButtons) {
      const active = f === this.serviceFilter;
      btn.setAttribute('aria-checked', String(active));
      btn.setAttribute('aria-pressed', String(active));
      btn.tabIndex = active ? 0 : -1;
    }
    if (this.serviceViewLabel) {
      this.serviceViewLabel.textContent = serviceViewLabel(this.serviceFilter);
      this.serviceViewLabel.style.setProperty('--btn-accent', serviceViewColor(this.serviceFilter));
    }
    if (this.activeLayer === 'services') {
      this.titleEl.textContent = this.serviceFilter === 'happiness'
        ? 'Resident Happiness'
        : `${serviceViewLabel(this.serviceFilter)} Coverage`;
      this.titleEl.style.color = serviceViewColor(this.serviceFilter);
    }
  }

  private renderServiceLegend(): void {
    this.legendEl.replaceChildren();
    const f = this.serviceFilter;
    const items: Array<[string, string]> = f === 'happiness'
      ? [
          ...HAPPINESS_BANDS.map(b => [b.color, b.label] as [string, string]),
          ['#90a4ae', 'No residents yet'],
        ]
      : [
          [SERVICE_SERIES_META[f].color, `${SERVICE_SERIES_META[f].label} radius`],
          ['#69f0ae', 'Home inside reach'],
          ['#ff5252', 'Home outside reach'],
        ];
    for (const [hex, text] of items) {
      const chip = document.createElement('span');
      chip.className = 'utility-legend-item';
      chip.innerHTML = `<i style="background:${hex}"></i>${text}`;
      this.legendEl.appendChild(chip);
    }
  }

  private appendInspectorButton(layer: MapLayer, title: string): void {
    this.inspectorBtn = document.createElement('button');
    this.inspectorBtn.type = 'button';
    this.inspectorBtn.className = 'tool-round-btn utility-layer-tab';
    this.inspectorBtn.setAttribute('aria-label', `${title} stats & legend`);
    this.inspectorBtn.setAttribute('aria-controls', this.panel.id);
    this.inspectorBtn.setAttribute('aria-expanded', String(this.inspectorOpen));
    this.inspectorBtn.setAttribute('aria-pressed', String(this.inspectorOpen));

    this.inspectorDot = document.createElement('span');
    this.inspectorDot.className = 'utility-layer-dot';
    const currentStatus = this.tabStatuses.get(layer) ?? 'idle';
    this.inspectorDot.dataset.status = currentStatus;
    this.inspectorBtn.dataset.status = currentStatus;
    this.applyLayerTabIcon(this.inspectorBtn, MODERN_LAYER_ICONS.inspector, this.inspectorDot);

    this.inspectorBtn.addEventListener('click', () => this.setInspectorOpen(!this.inspectorOpen));
    this.toolsRail.appendChild(this.inspectorBtn);

    this.toolsRail.scrollLeft = 0;
    this.syncInspectorTooltip();
    this.syncToolSelection();
  }

  private renderLayerTools(layer: Exclude<UtilityLayer, 'surface'>): void {
    const meta = LAYER_META.find(m => m.id === layer)!;
    this.titleEl.textContent = this.layerTitle(layer);
    this.titleEl.style.color = meta.accent;

    this.toolsRail.replaceChildren();
    this.toolButtons.clear();
    this.filterButtons.clear();
    this.serviceBuildings = null;

    for (const type of meta.types) {
      if (!isBuildingAllowedInCulture(type, this.culture)) continue;
      const label = this.buildingLabel(type);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn';
      btn.setAttribute('aria-label', label);
      btn.dataset.tooltipTitle = label;
      btn.dataset.tooltipSub = formatBuildingSpec(type);
      applyBuildingRoundIcon(btn, type, this.culture);
      btn.addEventListener('click', () => {
        if (!isClickBlocked(btn)) this.callbacks.onSelectBuilding(type, layer);
      });
      this.toolsRail.appendChild(btn);
      this.toolButtons.set(type, btn);
    }

    const sep = document.createElement('div');
    sep.className = 'utility-rail-sep';
    this.toolsRail.appendChild(sep);

    const bulldozeLabel = `Clear ${this.buildingLabel(layer === 'power'
      ? BuildingType.UTILITY_POWER_LINE
      : layer === 'water' ? BuildingType.UTILITY_WATER_PIPE : BuildingType.UTILITY_SEWAGE_PIPE)}`;
    this.bulldozeBtn = document.createElement('button');
    this.bulldozeBtn.type = 'button';
    this.bulldozeBtn.className = 'tool-round-btn utility-tool-bulldoze';
    applyToolbarIcon(this.bulldozeBtn, getCultureToolIcon('bulldoze', this.culture));
    this.bulldozeBtn.setAttribute('aria-label', bulldozeLabel);
    this.bulldozeBtn.dataset.tooltipTitle = bulldozeLabel;
    this.bulldozeBtn.dataset.tooltipSub = `Remove ${layer} items (B)`;
    this.bulldozeBtn.addEventListener('click', () => this.callbacks.onSelectBulldoze(layer));
    this.toolsRail.appendChild(this.bulldozeBtn);

    this.appendInspectorButton(layer, this.layerTitle(layer));
  }

  private syncInspectorTooltip(): void {
    if (!this.inspectorBtn || this.activeLayer === 'surface') return;
    const tabBtn = this.tabButtons.get(this.activeLayer);
    const summaryLine = tabBtn?.dataset.tooltipSub?.replace(/ · Press L.*$/, '');
    this.inspectorBtn.dataset.tooltipTitle = `${this.layerTitle(this.activeLayer)} Stats`;
    this.inspectorBtn.dataset.tooltipSub = summaryLine
      ? `${summaryLine} · ${this.inspectorOpen ? 'Hide' : 'Details'}`
      : this.inspectorOpen ? 'Hide stats & legend' : 'Show stats & legend';
  }

  setFunds(funds: number): void {
    this.funds = funds;
    this.syncToolSelection();
  }

  private syncToolSelection(): void {
    for (const [type, btn] of this.toolButtons) {
      setAffordable(btn, this.funds >= getMinimumBuildCost(type));
      btn.setAttribute('aria-pressed', String(this.activeToolMode === 'build' && this.activeBuilding === type));
    }
    if (this.bulldozeBtn) {
      this.bulldozeBtn.setAttribute('aria-pressed', String(this.activeToolMode === 'bulldoze'));
    }
  }

  private renderLegend(layer: Exclude<UtilityLayer, 'surface'>): void {
    const items: Array<[string, string]> = layer === 'power'
      ? [
          ['#ffeb3b', 'Energized line'],
          ['#69f0ae', 'Powered'],
          ['#ffab40', 'Brownout / overload'],
          ['#ff5252', 'Unpowered'],
        ]
      : layer === 'water'
        ? [
            ['#00b0ff', 'Shore / Aquifer source'],
            ['#40c4ff', 'Pressurized pipe & homes'],
            ['#78909c', 'Dry pipe (needs source)'],
            ['#ff5252', 'No water'],
          ]
        : [
            ['#26a69a', 'Draining sewer'],
            ['#64ffda', 'Drained building'],
            ['#ff6e40', 'Backed up'],
            ['#8d6e63', 'Disconnected pipe'],
          ];

    this.legendEl.replaceChildren();
    for (const [hex, text] of items) {
      const chip = document.createElement('span');
      chip.className = 'utility-legend-item';
      chip.innerHTML = `<i style="background:${hex}"></i>${text}`;
      this.legendEl.appendChild(chip);
    }
  }

  private updateStatusDots(): void {
    const s = this.lastReport?.summary;
    const setTabStatus = (layer: MapLayer, status: 'ok' | 'warn' | 'alert' | 'idle', sub?: string) => {
      this.tabStatuses.set(layer, status);
      const dot = this.tabDots.get(layer);
      const btn = this.tabButtons.get(layer);
      if (dot) dot.dataset.status = status;
      if (btn) {
        btn.dataset.status = status;
        if (sub) btn.dataset.tooltipSub = sub;
      }
      if (layer === this.activeLayer && this.inspectorBtn && this.inspectorDot) {
        this.inspectorDot.dataset.status = status;
        this.inspectorBtn.dataset.status = status;
      }
    };
    const sr = this.lastServiceReport;
    if (!sr || sr.totalZones === 0) {
      setTabStatus('services', 'idle', 'Radius of effect for police, fire, health… (L)');
    } else {
      const built = SERVICE_SERIES_ORDER.filter(k => sr.series[k].buildings > 0);
      const core = (['police', 'fire', 'health'] as const).map(k => seriesCoveragePct(sr, k));
      const worst = Math.min(...core);
      const gaps = built.filter(k => seriesCoveragePct(sr, k) < 100).length;
      setTabStatus(
        'services',
        worst < 50 ? 'alert' : worst < 90 ? 'warn' : 'ok',
        `Police ${core[0]}% · Fire ${core[1]}% · Health ${core[2]}%` +
          (gaps > 0 ? ` (${gaps} with gaps)` : '') + ' · Press L',
      );
    }

    if (!s) {
      setTabStatus('power', 'idle', 'Click to edit (L)');
      setTabStatus('water', 'idle', 'Click to edit (L)');
      setTabStatus('sewage', 'idle', 'Click to edit (L)');
      this.syncInspectorTooltip();
      return;
    }

    const consumers = s.poweredBuildings + s.unpoweredBuildings;
    const warnings = getUtilityWarnings(s);
    setTabStatus(
      'power',
      warnings.power ?? (consumers > 0 || s.powerGenerationMW > 0 ? 'ok' : 'idle'),
      `${formatPower(s.powerDemandMW)} / ${formatPower(s.powerGenerationMW)}` +
        (s.unpoweredBuildings > 0 ? ` (${s.unpoweredBuildings} unpowered)` : '') +
        ' · Press L',
    );
    setTabStatus(
      'water',
      warnings.water ?? (consumers > 0 || s.waterSupplyM3 > 0 ? 'ok' : 'idle'),
      `${formatAmount(s.waterDemandM3)} / ${formatFlow(s.waterSupplyM3)}` +
        (s.unwateredBuildings > 0 ? ` (${s.unwateredBuildings} dry)` : '') +
        ' · Press L',
    );
    setTabStatus(
      'sewage',
      warnings.sewage ?? (consumers > 0 || s.sewageCapacityM3 > 0 ? 'ok' : 'idle'),
      `${formatAmount(s.sewageDemandM3)} / ${formatFlow(s.sewageCapacityM3)}` +
        (s.backedUpBuildings > 0 ? ` (${s.backedUpBuildings} backed up)` : '') +
        ' · Press L',
    );
    this.syncInspectorTooltip();
  }

  private refreshStats(): void {
    if (this.activeLayer === 'surface') return;
    this.renderFacilities();
    if (this.activeLayer === 'services') {
      this.refreshServiceStats();
      return;
    }
    if (this.activeLayer === 'transport') {
      this.refreshTransportStats();
      return;
    }
    const report = this.lastReport;
    if (!report || !this.lastState) {
      this.statsEl.textContent = '';
      this.hintEl.textContent = '';
      return;
    }

    const s = report.summary;
    if (this.activeLayer === 'power') {
      const totalBld = s.poweredBuildings + s.unpoweredBuildings;
      this.renderStatRows([
        ['Generation', formatPower(s.powerGenerationMW)],
        ['Consumption', `${formatPower(s.powerDemandMW)} (${s.powerLoadPct}%)`],
        ['Powered Buildings', `${s.electrifiedBuildings ?? s.poweredBuildings} / ${totalBld}`],
        ['Active Subgrids', `${s.powerSubgrids}`],
        ...this.exportRows('power', 'MW'),
      ]);
      this.setMeter(s.powerLoadPct, '#ffd54f');

      if (s.electrifiedBuildings !== undefined) {
        const plant = this.buildingLabel(BuildingType.ENERGY_STEAM_DYNAMO), line = this.buildingLabel(BuildingType.UTILITY_POWER_LINE);
        this.hintEl.textContent = s.powerGenerationMW <= 0
          ? `This town gets by without electricity. Build a ${plant} beside its streets for electric light and happier people.`
          : s.powerDemandMW > s.powerGenerationMW
            ? `The ${plant} has no current to spare, so some buildings keep their oil lamps. Upgrade it or build another.`
            : `${s.electrifiedBuildings} of ${totalBld} buildings have electric light. Run ${line} to reach more; the rest manage without.`;
      } else if (s.powerGenerationMW <= 0 && totalBld > 0) {
        const plants = INFRA_ENERGY_TYPES.filter(t => BUILDING_DEFS[t].effects.powerGenerationMW && isBuildingAllowedInCulture(t, this.culture))
          .map(t => this.buildingLabel(t));
        this.hintEl.textContent = `No power generation! Build one of these and wire Power Lines: ${plants.join(', ')}.`;
      } else if (s.powerDemandMW > s.powerGenerationMW) {
        this.hintEl.textContent = `Grid overloaded (${formatPower(s.powerDemandMW)} / ${formatPower(s.powerGenerationMW)})! Add generators to stop brownouts and blackouts.`;
      } else if (s.unpoweredBuildings > 0) {
        this.hintEl.textContent = `${s.unpoweredBuildings} building${s.unpoweredBuildings === 1 ? ' is' : 's are'} outside grid reach. Stretch Power Lines to the edge of your zoned district (zones pass electricity automatically).`;
      } else if (s.powerSubgrids > 1) {
        this.hintEl.textContent = `${s.powerSubgrids} separate power subgrids detected. Stretch Power Lines across unzoned gaps to share reserve MW.`;
      } else {
        this.hintEl.textContent = 'Power grid healthy! Zoned neighborhoods conduct electricity automatically; stretch Power Lines only across unzoned gaps.';
      }
    } else if (this.activeLayer === 'water') {
      const totalBld = s.wateredBuildings + s.unwateredBuildings;
      this.renderStatRows([
        ['Water Supply', formatFlow(s.waterSupplyM3)],
        ['Water Demand', `${formatFlow(s.waterDemandM3)} (${s.waterLoadPct}%)`],
        ['Supplied Buildings', `${s.wateredBuildings} / ${totalBld}`],
        ['Active Sources', `${s.activeWaterSources}`],
        ...(this.lastState?.resources.waterImports ?? []).map((i): [string, string] => [
          `Bought from ${i.cityName}`, `${formatFlow(i.amount)} · −${formatYearly(waterCost(i.amount, i.price))}`,
        ]),
        ...this.exportRows('water', 'm³/h'),
      ]);
      this.setMeter(s.waterLoadPct, '#29b6f6');

      const dryNote = [...report.facilityNotes.values()][0];
      if (dryNote) {
        this.hintEl.textContent = dryNote;
      } else if (s.activeWaterSources === 0 && !this.lastState?.resources.waterImports?.length) {
        this.hintEl.textContent = 'Blue tiles mark shorelines and underground aquifers. Place a Pump Station or Water Tower on a blue source, then drag Water Pipes.';
      } else if (s.waterDemandM3 > s.waterSupplyM3) {
        this.hintEl.textContent = 'Water demand exceeds pumping supply! Click a Pump Station or Plant to raise its Power Level, or add another source.';
      } else if (s.unwateredBuildings > 0) {
        this.hintEl.textContent = `${s.unwateredBuildings} building${s.unwateredBuildings === 1 ? ' lacks' : 's lack'} piped water. Drag Water Pipes from your source network.`;
      } else {
        this.hintEl.textContent = 'All buildings have pressurized water. Surface buildings are faded so you can edit underground mains.';
      }
    } else if (this.activeLayer === 'sewage') {
      const totalBld = s.drainedBuildings + s.backedUpBuildings;
      this.renderStatRows([
        ['Treatment Cap.', formatFlow(s.sewageCapacityM3)],
        ['Wastewater Load', `${formatFlow(s.sewageDemandM3)} (${s.sewageLoadPct}%)`],
        ['Drained Buildings', `${s.drainedBuildings} / ${totalBld}`],
        ...this.exportRows('sewage', 'm³/h'),
      ]);
      this.setMeter(s.sewageLoadPct, '#26a69a');

      if (s.sewageCapacityM3 <= 0 && totalBld > 0) {
        this.hintEl.textContent = 'Build a Sewage Station or Sewage Plant (powered) and run Sewage Pipes to drain wastewater.';
      } else if (s.sewageDemandM3 > s.sewageCapacityM3) {
        this.hintEl.textContent = 'Sewage treatment overloaded! Click a Sewage Station or Plant to raise its Power Level, or add another Sewage Plant.';
      } else if (s.backedUpBuildings > 0) {
        this.hintEl.textContent = `${s.backedUpBuildings} building${s.backedUpBuildings === 1 ? ' is' : 's are'} not connected to an active Sewer Pipe.`;
      } else {
        this.hintEl.textContent = 'Sewer network draining cleanly. Zones require Sewage drainage to reach Level 3 high-rises.';
      }
    }
  }

  private refreshServiceStats(): void {
    const report = this.lastServiceReport;
    if (!report) {
      this.statsEl.textContent = '';
      this.hintEl.textContent = '';
      return;
    }

    if (this.serviceFilter === 'happiness') {
      const homes = this.lastHappiness;
      const residents = homes.reduce((sum, h) => sum + h.population, 0);
      const avg = residents > 0 ? homes.reduce((sum, h) => sum + h.happiness * h.population, 0) / residents : 0;
      const unhappy = homes.filter(h => h.happiness < 50);
      const unhappyResidents = unhappy.reduce((sum, h) => sum + h.population, 0);
      this.renderStatRows([
        ['Average Happiness', residents > 0 ? `${Math.round(avg)}%` : '—'],
        ['Occupied Homes', `${homes.length}`],
        ['Unhappy Homes (<50%)', `${unhappy.length}`],
        ['Unhappy Residents', `${unhappyResidents.toLocaleString()}`],
      ]);
      this.setMeter(avg, happinessColorHex(avg));
      this.meterFillEl.style.backgroundColor = happinessColorHex(avg);
      this.hintEl.textContent = homes.length === 0
        ? 'Happiness appears once residents move into homes.'
        : unhappy.length > 0
          ? 'Red and orange homes lack nearby services or utilities. Switch to a service view to see whose reach they fall outside.'
          : 'Residents are content across the city. Keep services within reach as neighbourhoods grow.';
      return;
    }

    const focus = this.serviceFilter;
    const unit = report.totalResidents > 0 ? 'residents' : 'homes';
    const s = report.series[focus];
    const pct = seriesCoveragePct(report, focus);
    const totalHomes = report.totalZones;
    this.renderStatRows([
      [`${SERVICE_SERIES_META[focus].label} Buildings`, `${s.buildings}`],
      ['Coverage', s.buildings > 0 ? `${pct}% of ${unit}` : 'none built'],
      ['Homes Inside Reach', `${s.coveredZones} / ${totalHomes}`],
    ]);
    this.setMeter(pct, SERVICE_SERIES_META[focus].color);
    // Meter shows coverage (higher is better), so don't paint it as overloaded.
    this.meterFillEl.style.backgroundColor = pct < 50 ? '#ef5350' : pct < 90 ? '#ffa726' : SERVICE_SERIES_META[focus].color;

    if (report.totalZones === 0) {
      this.hintEl.textContent = 'Zone some residential land — each home only benefits from services whose radius reaches it.';
    } else if (s.buildings === 0) {
      this.hintEl.textContent = `No ${SERVICE_SERIES_META[focus].label.toLowerCase()} buildings yet. Larger buildings in a series reach further.`;
    } else if (pct < 100) {
      this.hintEl.textContent = 'Red homes are outside this service\'s reach. Build nearby, choose a larger building, or upgrade one to widen its reach.';
    } else {
      this.hintEl.textContent = 'Every home is inside this service\'s reach. Upgrades widen a radius by 20% per tier.';
    }
  }

  /** Facilities (non-conduit buildings) belonging to the active layer / service filter. */
  private getLayerFacilities(): PlacedBuilding[] {
    const state = this.lastState;
    if (!state || this.activeLayer === 'surface') return [];
    let list: PlacedBuilding[];
    if (this.activeLayer === 'services') {
      const filter = this.serviceFilter;
      if (filter === 'happiness') return [];
      list = state.buildings.filter(b => hasServiceRadius(b.type) && getServiceSeries(b.type) === filter);
    } else if (this.activeLayer === 'transport') {
      list = state.buildings.filter(b => isTransportType(b.type) && !isRoad(b.type) && !isRailTrack(b.type));
    } else {
      const types = new Set(LAYER_META.find(m => m.id === this.activeLayer)!.types);
      list = state.buildings.filter(b => types.has(b.type) && !isUtilityConduit(b.type));
    }
    return list.sort((a, b) =>
      BUILDING_DEFS[a.type].label.localeCompare(BUILDING_DEFS[b.type].label)
      || a.position.z - b.position.z
      || a.position.x - b.position.x);
  }

  private describeFacility(b: PlacedBuilding): string {
    const def = BUILDING_DEFS[b.type];
    const e = def.effects;
    const parts: string[] = [`(${b.position.x}, ${b.position.z})`];
    if (this.activeLayer === 'services') {
      parts.push(`radius ${Math.round(getServiceRadius(b) * 10) / 10}`);
    } else if (this.activeLayer === 'power' && e.powerGenerationMW) {
      parts.push(`+${formatPower(e.powerGenerationMW)}`);
    } else if (this.activeLayer === 'water' && e.waterSupplyM3) {
      parts.push(formatFlow(e.waterSupplyM3));
    } else if (this.activeLayer === 'sewage' && e.sewageCapacityM3) {
      parts.push(formatFlow(e.sewageCapacityM3));
    }
    if (b.upgradeLevel) parts.push(`tier ${b.upgradeLevel}`);
    if (b.pumpLevel && b.pumpLevel > 1) parts.push(`power lv ${b.pumpLevel}`);
    return parts.join(' · ');
  }

  private renderFacilities(): void {
    if (this.activeLayer === 'services' && this.serviceFilter === 'happiness') {
      this.renderUnhappiestHomes();
      return;
    }
    const facilities = this.getLayerFacilities();
    const notes = this.activeLayer === 'services' ? null : this.lastReport?.facilityNotes;
    const signature = `${this.activeLayer}|${this.serviceFilter}|` + facilities
      .map(b => `${b.id}:${b.position.x},${b.position.z}:${b.upgradeLevel ?? 0}:${b.pumpLevel ?? 0}:${notes?.get(b.id) ?? ''}`)
      .join(';');
    if (signature === this.facilitiesSignature) return;
    this.facilitiesSignature = signature;

    this.facilitiesEl.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'utility-facilities-heading';
    heading.textContent = `Facilities (${facilities.length})`;
    this.facilitiesEl.appendChild(heading);

    if (facilities.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'utility-facilities-empty';
      empty.textContent = 'None built on this layer yet.';
      this.facilitiesEl.appendChild(empty);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'utility-facilities-list';
    for (const b of facilities) {
      const def = BUILDING_DEFS[b.type];
      const note = notes?.get(b.id);
      const item = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'utility-facility-item';
      btn.dataset.buildingId = b.id;
      if (note) btn.dataset.status = 'warn';

      const swatch = document.createElement('i');
      swatch.style.background = this.activeLayer === 'services'
        ? SERVICE_SERIES_META[getServiceSeries(b.type)!].color
        : def.color;
      const text = document.createElement('span');
      text.className = 'utility-facility-text';
      const name = document.createElement('strong');
      name.textContent = def.label;
      const sub = document.createElement('small');
      sub.textContent = note ?? this.describeFacility(b);
      text.append(name, sub);
      btn.append(swatch, text);
      btn.setAttribute('aria-label', `Focus ${def.label} at ${b.position.x}, ${b.position.z}`);
      btn.title = note ? `${note}\nClick to focus on map` : 'Click to focus on map';

      btn.addEventListener('click', () => {
        const { w, d } = getEffectiveSize(b.type, b.orientation);
        this.callbacks.onFocusBuilding(b, { x: b.position.x + w / 2, z: b.position.z + d / 2 });
      });
      item.appendChild(btn);
      list.appendChild(item);
    }
    this.facilitiesEl.appendChild(list);
  }

  /** In the Happiness view, list the least happy homes so the player can jump to trouble spots. */
  private renderUnhappiestHomes(): void {
    const state = this.lastState;
    const homes = [...this.lastHappiness].sort((a, b) => a.happiness - b.happiness).slice(0, 25);
    const signature = 'happiness|' + homes.map(h => `${h.zoneId}:${Math.round(h.happiness)}:${h.population}`).join(';');
    if (signature === this.facilitiesSignature) return;
    this.facilitiesSignature = signature;

    this.facilitiesEl.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'utility-facilities-heading';
    heading.textContent = 'Least happy homes';
    this.facilitiesEl.appendChild(heading);

    if (homes.length === 0 || !state) {
      const empty = document.createElement('p');
      empty.className = 'utility-facilities-empty';
      empty.textContent = 'No occupied homes yet.';
      this.facilitiesEl.appendChild(empty);
      return;
    }

    const byId = new Map(state.buildings.map(b => [b.id, b] as const));
    const list = document.createElement('ul');
    list.className = 'utility-facilities-list';
    for (const home of homes) {
      const building = byId.get(home.zoneId);
      if (!building) continue;
      const item = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'utility-facility-item';
      const swatch = document.createElement('i');
      swatch.style.background = happinessColorHex(home.happiness);
      const text = document.createElement('span');
      text.className = 'utility-facility-text';
      const name = document.createElement('strong');
      name.textContent = `${Math.round(home.happiness)}% happy`;
      const sub = document.createElement('small');
      sub.textContent = `Home (${home.x}, ${home.z}) · ${home.population} resident${home.population === 1 ? '' : 's'}`;
      text.append(name, sub);
      btn.append(swatch, text);
      btn.setAttribute('aria-label', `Focus home at ${home.x}, ${home.z}, ${Math.round(home.happiness)}% happy`);
      btn.title = 'Click to focus on map';
      btn.addEventListener('click', () => {
        this.callbacks.onFocusBuilding(building, { x: home.x + 0.5, z: home.z + 0.5 });
      });
      item.appendChild(btn);
      list.appendChild(item);
    }
    this.facilitiesEl.appendChild(list);
  }

  /** One row per supply contract for this service, from the last simulated tick. */
  private exportRows(kind: UtilityExportKind, unit: string): Array<[string, string]> {
    const deals = (this.lastState?.resources.utilityExports?.deals ?? []).filter(d => d.kind === kind);
    if (deals.length === 0) {
      return [['Contracts', 'None: run a line/pipe to a map edge facing a town, then tap its beacon']];
    }
    return deals.map((d): [string, string] => [
      `Contract: ${d.cityName}`,
      `${d.amount} / ${d.contracted} ${unit} · +${formatYearly(d.income)}${d.penalty > 0 ? ` −${formatYearly(d.penalty)}` : ''}`,
    ]);
  }

  private renderStatRows(rows: Array<[string, string]>): void {
    this.statsEl.replaceChildren();
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'utility-stat-row';
      // Town names come from other players: set as text, never as HTML.
      const key = document.createElement('span');
      key.textContent = k;
      const val = document.createElement('strong');
      val.textContent = v;
      row.append(key, val);
      this.statsEl.appendChild(row);
    }
  }

  private setMeter(loadPct: number, color: string): void {
    const clamped = Math.max(0, Math.min(100, loadPct));
    this.meterFillEl.style.width = `${clamped}%`;
    this.meterFillEl.style.backgroundColor = loadPct > 100 ? '#ef5350' : loadPct > 85 ? '#ffa726' : color;
  }
}
