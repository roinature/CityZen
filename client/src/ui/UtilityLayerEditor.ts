import {
  BUILDING_DEFS,
  BuildingType,
  INFRA_ENERGY_TYPES,
  INFRA_SEWAGE_TYPES,
  INFRA_WATER_TYPES,
  evaluateCityUtilities,
  isUtilityConduit,
  isZone,
  type CityState,
  type UtilityGridReport,
  type UtilityLayer,
} from '@cityzen/shared';
import { BuildingFactory } from '../world/BuildingFactory.js';
import type { ToolMode } from './BuildTools.js';
import { LAYER_ICONS, TOOL_ICONS, getBuildingSvgIcon } from './ToolbarIcons.js';

export interface UtilityLayerCallbacks {
  onSelectLayer: (layer: UtilityLayer) => void;
  onSelectBuilding: (type: BuildingType, layer: UtilityLayer) => void;
  onSelectBulldoze: (layer: UtilityLayer) => void;
}

const LAYER_META: ReadonlyArray<{
  id: UtilityLayer;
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
];

function formatBuildingSpec(type: BuildingType): string {
  const def = BUILDING_DEFS[type];
  const e = def.effects;
  const costLabel = def.cost >= 10_000 && def.cost % 1000 === 0
    ? `$${def.cost / 1000}k`
    : `$${def.cost.toLocaleString()}`;
  const parts = [costLabel];
  if (type === BuildingType.UTILITY_POWER_LINE) {
    parts.push('span 6', 'range 4');
  } else if (isUtilityConduit(type)) {
    parts.push('drag');
  } else {
    parts.push(`${def.size.w}×${def.size.d}`);
  }
  if (e.powerGenerationMW) parts.push(`+${e.powerGenerationMW} MW`, 'range 6');
  if (e.waterSupplyM3) parts.push(`${e.waterSupplyM3} m³/h`);
  if (e.sewageCapacityM3) parts.push(`${e.sewageCapacityM3} m³/h`);
  if (e.requiresWaterSource) parts.push('source');
  if (type === BuildingType.ENERGY_SUBSTATION) parts.push('range 9');
  return parts.join(' · ');
}

function applyBuildingRoundIcon(btn: HTMLButtonElement, type: BuildingType): void {
  const def = BUILDING_DEFS[type];
  const customSvg = getBuildingSvgIcon(type);
  const iconPath = customSvg ? null : BuildingFactory.getBuildingIcon(type);

  if (customSvg) {
    if (isZone(type) || isUtilityConduit(type)) {
      btn.classList.add('tool-round-btn-tinted');
      btn.style.setProperty('--btn-accent', def.color);
    }
    btn.innerHTML = customSvg;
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

  private readonly tabButtons = new Map<UtilityLayer, HTMLButtonElement>();
  private readonly tabDots = new Map<UtilityLayer, HTMLSpanElement>();
  private readonly tabStatuses = new Map<UtilityLayer, 'ok' | 'warn' | 'alert' | 'idle'>();
  private toolButtons = new Map<BuildingType, HTMLButtonElement>();
  private bulldozeBtn: HTMLButtonElement | null = null;
  private inspectorBtn: HTMLButtonElement | null = null;
  private inspectorDot: HTMLSpanElement | null = null;

  private activeLayer: UtilityLayer = 'surface';
  private activeBuilding: BuildingType | null = null;
  private activeToolMode: ToolMode = 'pointer';
  private inspectorOpen = false;
  private lastState: CityState | null = null;
  private lastReport: UtilityGridReport | null = null;

  constructor(parent: HTMLElement, private readonly callbacks: UtilityLayerCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'utility-layer-dock';

    // Level 1: Horizontal layer switcher pill rail
    this.switcher = document.createElement('div');
    this.switcher.className = 'build-rail utility-layer-bar';
    this.switcher.setAttribute('role', 'tablist');
    this.switcher.setAttribute('aria-label', 'City utility layers (press L to cycle)');

    for (const meta of LAYER_META) {
      if (meta.id === 'power') {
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
      btn.dataset.tooltipSub = meta.id === 'surface' ? 'Normal city view (L)' : 'Click to edit (L)';
      btn.innerHTML = meta.icon;

      if (meta.id !== 'surface') {
        const dot = document.createElement('span');
        dot.className = 'utility-layer-dot';
        btn.appendChild(dot);
        this.tabDots.set(meta.id, dot);
      }

      btn.addEventListener('click', () => {
        const next = this.activeLayer === meta.id && meta.id !== 'surface' ? 'surface' : meta.id;
        this.callbacks.onSelectLayer(next);
      });
      this.switcher.appendChild(btn);
      this.tabButtons.set(meta.id, btn);
    }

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

    this.panel.append(header, this.statsEl, meterTrack, this.hintEl, this.legendEl);

    this.tooltip = document.createElement('div');
    this.tooltip.className = 'build-tooltip';
    this.tooltip.setAttribute('role', 'tooltip');
    this.tooltip.hidden = true;

    this.root.append(this.switcher, this.toolsRail, this.panel, this.tooltip);
    parent.appendChild(this.root);

    this.bindTooltips();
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

  getLayer(): UtilityLayer {
    return this.activeLayer;
  }

  cycleLayer(): UtilityLayer {
    const order: UtilityLayer[] = ['surface', 'power', 'water', 'sewage'];
    const next = order[(order.indexOf(this.activeLayer) + 1) % order.length];
    this.callbacks.onSelectLayer(next);
    return next;
  }

  setLayer(layer: UtilityLayer): void {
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
      this.renderLayerTools(layer);
      this.renderLegend(layer);
    }
    this.syncPanelVisibility();
    this.refreshStats();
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
    this.updateStatusDots();
    if (!this.panel.hidden) {
      this.refreshStats();
    }
  }

  private renderLayerTools(layer: Exclude<UtilityLayer, 'surface'>): void {
    const meta = LAYER_META.find(m => m.id === layer)!;
    this.titleEl.textContent = meta.title;
    this.titleEl.style.color = meta.accent;

    this.toolsRail.replaceChildren();
    this.toolButtons.clear();

    for (const type of meta.types) {
      const def = BUILDING_DEFS[type];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn';
      btn.setAttribute('aria-label', def.label);
      btn.dataset.tooltipTitle = def.label;
      btn.dataset.tooltipSub = formatBuildingSpec(type);
      applyBuildingRoundIcon(btn, type);
      btn.addEventListener('click', () => this.callbacks.onSelectBuilding(type, layer));
      this.toolsRail.appendChild(btn);
      this.toolButtons.set(type, btn);
    }

    const sep = document.createElement('div');
    sep.className = 'utility-rail-sep';
    this.toolsRail.appendChild(sep);

    const bulldozeLabel = layer === 'power'
      ? 'Clear Power Line'
      : layer === 'water'
        ? 'Clear Water Pipe'
        : 'Clear Sewage Pipe';
    this.bulldozeBtn = document.createElement('button');
    this.bulldozeBtn.type = 'button';
    this.bulldozeBtn.className = 'tool-round-btn utility-tool-bulldoze';
    this.bulldozeBtn.innerHTML = TOOL_ICONS.bulldoze;
    this.bulldozeBtn.setAttribute('aria-label', bulldozeLabel);
    this.bulldozeBtn.dataset.tooltipTitle = bulldozeLabel;
    this.bulldozeBtn.dataset.tooltipSub = `Remove ${layer} items (B)`;
    this.bulldozeBtn.addEventListener('click', () => this.callbacks.onSelectBulldoze(layer));
    this.toolsRail.appendChild(this.bulldozeBtn);

    this.inspectorBtn = document.createElement('button');
    this.inspectorBtn.type = 'button';
    this.inspectorBtn.className = 'tool-round-btn utility-layer-tab';
    this.inspectorBtn.innerHTML = LAYER_ICONS.inspector;
    this.inspectorBtn.setAttribute('aria-label', `${meta.title} stats & legend`);
    this.inspectorBtn.setAttribute('aria-controls', this.panel.id);
    this.inspectorBtn.setAttribute('aria-expanded', String(this.inspectorOpen));
    this.inspectorBtn.setAttribute('aria-pressed', String(this.inspectorOpen));

    this.inspectorDot = document.createElement('span');
    this.inspectorDot.className = 'utility-layer-dot';
    const currentStatus = this.tabStatuses.get(layer) ?? 'idle';
    this.inspectorDot.dataset.status = currentStatus;
    this.inspectorBtn.dataset.status = currentStatus;
    this.inspectorBtn.appendChild(this.inspectorDot);

    this.inspectorBtn.addEventListener('click', () => this.setInspectorOpen(!this.inspectorOpen));
    this.toolsRail.appendChild(this.inspectorBtn);

    this.toolsRail.scrollLeft = 0;
    this.syncInspectorTooltip();
    this.syncToolSelection();
  }

  private syncInspectorTooltip(): void {
    if (!this.inspectorBtn || this.activeLayer === 'surface') return;
    const meta = LAYER_META.find(m => m.id === this.activeLayer)!;
    const tabBtn = this.tabButtons.get(this.activeLayer);
    const summaryLine = tabBtn?.dataset.tooltipSub?.replace(/ · Press L.*$/, '');
    this.inspectorBtn.dataset.tooltipTitle = `${meta.title} Stats`;
    this.inspectorBtn.dataset.tooltipSub = summaryLine
      ? `${summaryLine} · ${this.inspectorOpen ? 'Hide' : 'Details'}`
      : this.inspectorOpen ? 'Hide stats & legend' : 'Show stats & legend';
  }

  private syncToolSelection(): void {
    for (const [type, btn] of this.toolButtons) {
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
    const setTabStatus = (layer: UtilityLayer, status: 'ok' | 'warn' | 'alert' | 'idle', sub?: string) => {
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
    if (!s) {
      setTabStatus('power', 'idle', 'Click to edit (L)');
      setTabStatus('water', 'idle', 'Click to edit (L)');
      setTabStatus('sewage', 'idle', 'Click to edit (L)');
      this.syncInspectorTooltip();
      return;
    }

    const consumers = s.poweredBuildings + s.unpoweredBuildings;
    setTabStatus(
      'power',
      s.unpoweredBuildings > 0 ? 'alert'
        : s.brownoutBuildings > 0 || s.powerLoadPct > 90 ? 'warn'
        : consumers > 0 || s.powerGenerationMW > 0 ? 'ok' : 'idle',
      `${s.powerDemandMW.toFixed(1)} / ${s.powerGenerationMW.toFixed(1)} MW` +
        (s.unpoweredBuildings > 0 ? ` (${s.unpoweredBuildings} unpowered)` : '') +
        ' · Press L',
    );
    setTabStatus(
      'water',
      s.unwateredBuildings > 0 ? 'alert'
        : s.waterLoadPct > 90 ? 'warn'
        : consumers > 0 || s.waterSupplyM3 > 0 ? 'ok' : 'idle',
      `${s.waterDemandM3} / ${s.waterSupplyM3} m³/h` +
        (s.unwateredBuildings > 0 ? ` (${s.unwateredBuildings} dry)` : '') +
        ' · Press L',
    );
    setTabStatus(
      'sewage',
      s.backedUpBuildings > 0 ? 'alert'
        : s.sewageLoadPct > 90 ? 'warn'
        : consumers > 0 || s.sewageCapacityM3 > 0 ? 'ok' : 'idle',
      `${s.sewageDemandM3} / ${s.sewageCapacityM3} m³/h` +
        (s.backedUpBuildings > 0 ? ` (${s.backedUpBuildings} backed up)` : '') +
        ' · Press L',
    );
    this.syncInspectorTooltip();
  }

  private refreshStats(): void {
    if (this.activeLayer === 'surface') return;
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
        ['Generation', `${s.powerGenerationMW.toFixed(1)} MW`],
        ['Consumption', `${s.powerDemandMW.toFixed(1)} MW (${s.powerLoadPct}%)`],
        ['Powered Buildings', `${s.poweredBuildings} / ${totalBld}`],
        ['Active Subgrids', `${s.powerSubgrids}`],
      ]);
      this.setMeter(s.powerLoadPct, '#ffd54f');

      if (s.powerGenerationMW <= 0 && totalBld > 0) {
        this.hintEl.textContent = 'No power generation! Build a Wind Turbine, Solar Farm, or Coal Plant and wire Power Lines.';
      } else if (s.powerDemandMW > s.powerGenerationMW) {
        this.hintEl.textContent = `Grid overloaded (${s.powerDemandMW.toFixed(1)} / ${s.powerGenerationMW.toFixed(1)} MW)! Add generators to stop brownouts and blackouts.`;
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
        ['Water Supply', `${s.waterSupplyM3} m³/h`],
        ['Water Demand', `${s.waterDemandM3} m³/h (${s.waterLoadPct}%)`],
        ['Supplied Buildings', `${s.wateredBuildings} / ${totalBld}`],
        ['Active Sources', `${s.activeWaterSources}`],
      ]);
      this.setMeter(s.waterLoadPct, '#29b6f6');

      const dryNote = [...report.facilityNotes.values()][0];
      if (dryNote) {
        this.hintEl.textContent = dryNote;
      } else if (s.activeWaterSources === 0) {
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
        ['Treatment Cap.', `${s.sewageCapacityM3} m³/h`],
        ['Wastewater Load', `${s.sewageDemandM3} m³/h (${s.sewageLoadPct}%)`],
        ['Drained Buildings', `${s.drainedBuildings} / ${totalBld}`],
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

  private renderStatRows(rows: Array<[string, string]>): void {
    this.statsEl.replaceChildren();
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'utility-stat-row';
      row.innerHTML = `<span>${k}</span><strong>${v}</strong>`;
      this.statsEl.appendChild(row);
    }
  }

  private setMeter(loadPct: number, color: string): void {
    const clamped = Math.max(0, Math.min(100, loadPct));
    this.meterFillEl.style.width = `${clamped}%`;
    this.meterFillEl.style.backgroundColor = loadPct > 100 ? '#ef5350' : loadPct > 85 ? '#ffa726' : color;
  }
}
