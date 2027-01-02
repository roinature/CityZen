import { hasParkingStructure } from '../world/ParkingLayout.js';
import {
  formatMoney, FARM_USES, type FarmUse,
  BuildingType, BUILDING_DEFS, INFRA_WATERFRONT_TYPES, RAIL_CATALOG_TYPES, ROAD_TYPES,
  ZONE_DENSITY_COSTS, ZONE_TYPES, ZoneDensity, getZoneColor, isCityWall, isRailTrack, isUtilityConduit, isZone,
  getCultureBuildingLabel,
  type CultureConfig, type ZoneType,
} from '@cityzen/shared';
import { BuildingFactory } from '../world/BuildingFactory.js';
import {
  AUTO_STUNT_ICON,
  getDensityIcon,
} from './ToolbarIcons.js';
import { applyToolbarIcon, buildCategories, getCultureBuildingIcon, isRasterIconUrl, serviceCategories, usesModernToolbarIcons, type ToolbarGroup } from './cultureToolbar.js';
import { MODERN_DENSITY_ICONS, MODERN_FARM_ICONS, MODERN_TOOL_ICONS } from './modernToolbarIcons.js';
import { getMinimumBuildCost, isClickBlocked, setAffordable } from './affordability.js';
import { attachDockMagnifier, isStrip } from './dockMagnifier.js';
import { formatFlow, formatPower } from './utilityFormat.js';

interface MainCategory {
  label: string;
  types: readonly BuildingType[];
}

const CATEGORIES: readonly MainCategory[] = [
  { label: 'Roads', types: ROAD_TYPES },
  { label: 'Rail', types: RAIL_CATALOG_TYPES },
  { label: 'Zones', types: ZONE_TYPES },
  { label: 'Parks', types: [BuildingType.PARK, BuildingType.PARKING, BuildingType.AUTO_GARAGE, BuildingType.GAS_STATION] },
  {
    label: 'Stunts',
    types: [
      BuildingType.STUNT_STRAIGHT, BuildingType.STUNT_CLIMB, BuildingType.STUNT_LANDING,
      BuildingType.STUNT_TURN_LEFT, BuildingType.STUNT_TURN_RIGHT,
      BuildingType.STUNT_LOOP, BuildingType.STUNT_CORKSCREW, BuildingType.STUNT_WALL_RIDE, BuildingType.STUNT_RAMP,
    ],
  },
  { label: 'Walls', types: [BuildingType.CITY_WALL] },
  { label: 'Waterfront', types: INFRA_WATERFRONT_TYPES },
  { label: 'Services', types: [] },
];

const ZONE_DENSITIES: ReadonlyArray<{ density: ZoneDensity; label: string }> = [
  { density: ZoneDensity.LOW, label: 'Low Density' },
  { density: ZoneDensity.MEDIUM, label: 'Medium Density' },
  { density: ZoneDensity.HIGH, label: 'High Density' },
];

/** Back to the start, whichever way the list runs: down a rail, or along the strip a phone gets. */
function resetScroll(list: HTMLElement): void {
  list.scrollTop = list.scrollLeft = 0;
}

/** How long a tapped tool's name and price stay up, in milliseconds. */
const TAP_TOOLTIP_MS = 3500;

function formatBuildingTooltipSub(type: BuildingType): string {
  const def = BUILDING_DEFS[type];
  if (type === BuildingType.ZONE_AGRICULTURE) return 'Drag a parcel · roads activate farms';
  if (type === BuildingType.PARKING && !hasParkingStructure()) return `${formatMoney(def.cost)} per tile · drag a rectangle beside a street`;
  const price = isZone(type)
    ? `${formatMoney(ZONE_DENSITY_COSTS[ZoneDensity.LOW])}–${formatMoney(ZONE_DENSITY_COSTS[ZoneDensity.HIGH])}`
    : formatMoney(def.cost);
  const sizeText = isCityWall(type) ? 'drag · roads make gates' : isUtilityConduit(type) || (isRailTrack(type) && type !== BuildingType.RAIL_CROSSING)
    ? 'drag'
    : `${def.size.w}×${def.size.d}`;
  const spec = def.effects.powerGenerationMW
    ? ` · ${formatPower(def.effects.powerGenerationMW)}`
    : def.effects.waterSupplyM3
      ? ` · ${formatFlow(def.effects.waterSupplyM3)}`
      : def.effects.sewageCapacityM3
        ? ` · ${formatFlow(def.effects.sewageCapacityM3)}`
        : '';
  return `${price} · ${sizeText}${spec}`;
}

export class Toolbar {
  readonly controls: HTMLDivElement;
  private dock: HTMLDivElement;
  private level2Rail: HTMLDivElement;
  private level2List: HTMLDivElement;
  private level3Rail: HTMLDivElement;
  private level3List: HTMLDivElement;
  private tooltip: HTMLDivElement;

  private categoryButtons = new Map<string, HTMLButtonElement>();
  private serviceButtons = new Map<string, HTMLButtonElement>();
  private itemButtons = new Map<BuildingType, HTMLButtonElement>();
  private farmButtons = new Map<FarmUse, HTMLButtonElement>();
  private activeFarmUse: FarmUse | null = null;
  private densityButtons = new Map<ZoneDensity, HTMLButtonElement>();
  private autoStuntBtn: HTMLButtonElement | null = null;
  private autoStuntBusy = false;
  private autoStuntSelecting = false;

  /** What the city can spend; Infinity with unlimited money. */
  private funds = Infinity;
  private activeType: BuildingType | null = null;
  private activeDensity: ZoneDensity | null = null;
  private openCategory: string | null = null;
  private openServiceId: string | null = null;
  private openZoneType: BuildingType | null = null;
  private culture: CultureConfig | null = null;
  /** The groups as the era has them. */
  private categories: ToolbarGroup[] = buildCategories(CATEGORIES, null);
  private services: ToolbarGroup[] = serviceCategories(null);

  constructor(
    parent: HTMLElement,
    demand: HTMLElement,
    private onSelect: (type: BuildingType, density?: ZoneDensity, farmUse?: FarmUse) => void,
    private onOpen?: () => void,
    /** Puts down the zone tool when its menu closes, so zone colours never outlast it. */
    private onZonesClosed?: () => void,
    /** Asks the local AI model to design and build a stunt course on empty lots. */
    private onAutoStunt?: () => void,
  ) {
    this.dock = document.createElement('div');
    this.dock.className = 'build-dock';

    // Level 1: Primary vertical rail
    const mainRail = document.createElement('div');
    mainRail.className = 'build-rail build-rail-main';

    this.controls = document.createElement('div');
    this.controls.className = 'build-controls';

    const sep1 = document.createElement('div');
    sep1.className = 'build-rail-sep';

    const categories = document.createElement('div');
    categories.className = 'build-categories';
    categories.setAttribute('role', 'group');
    categories.setAttribute('aria-label', 'Build categories');

    for (const { label: id } of CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn';
      btn.setAttribute('aria-controls', 'build-catalog-l2');
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', () => {
        if (this.openCategory === id) {
          this.close();
          return;
        }
        const category = this.categories.find(c => c.id === id);
        if (category) this.showCategory(category);
      });
      categories.appendChild(btn);
      this.categoryButtons.set(id, btn);
    }
    this.syncCategoryButtons();

    const sep2 = document.createElement('div');
    sep2.className = 'build-rail-sep';

    mainRail.append(this.controls, sep1, categories, sep2, demand);

    // Level 2: Sub-options rail (build artifacts or service subcategories)
    this.level2Rail = document.createElement('div');
    this.level2Rail.className = 'build-rail build-rail-sub';
    this.level2Rail.id = 'build-catalog-l2';
    this.level2Rail.hidden = true;
    this.level2List = document.createElement('div');
    this.level2List.className = 'build-rail-list';
    this.level2Rail.appendChild(this.level2List);

    // Level 3: Nested rail (zone density levels or service buildings)
    this.level3Rail = document.createElement('div');
    this.level3Rail.className = 'build-rail build-rail-leaf';
    this.level3Rail.id = 'build-catalog-l3';
    this.level3Rail.hidden = true;
    this.level3List = document.createElement('div');
    this.level3List.className = 'build-rail-list';
    this.level3Rail.appendChild(this.level3List);

    // Shared floating hover tooltip (never clipped by scrolling rails)
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'build-tooltip';
    this.tooltip.setAttribute('role', 'tooltip');
    this.tooltip.hidden = true;

    this.dock.append(mainRail, this.level2Rail, this.level3Rail, this.tooltip);
    parent.appendChild(this.dock);

    const placeTooltip = this.bindTooltips();
    attachDockMagnifier(mainRail, mainRail, placeTooltip);
    attachDockMagnifier(this.level2Rail, this.level2List, placeTooltip);
    attachDockMagnifier(this.level3Rail, this.level3List, placeTooltip);
  }

  /** Returns a function that keeps the open tooltip beside its icon while the icon swells. */
  private bindTooltips(): () => void {
    let activeTarget: HTMLElement | null = null;

    const place = (): void => {
      if (!activeTarget || this.tooltip.hidden) return;
      const rect = activeTarget.getBoundingClientRect();
      const tipHeight = this.tooltip.offsetHeight;
      if (isStrip(this.dock)) {
        // Along the bottom of a phone: over the strips, as near the tool as the screen's edges let it be.
        const tipWidth = this.tooltip.offsetWidth;
        const left = Math.max(8, Math.min(rect.left + rect.width / 2 - tipWidth / 2, window.innerWidth - tipWidth - 8));
        this.tooltip.style.left = `${left}px`;
        // A tool may bring up a bar of its own there, such as the road heights.
        const bars = [this.dock, ...document.querySelectorAll('.road-elevation-bar:not([hidden])')];
        const top = Math.min(...bars.map(bar => bar.getBoundingClientRect().top));
        this.tooltip.style.top = `${top - tipHeight - 8}px`;
        return;
      }
      const top = Math.max(8, Math.min(rect.top + rect.height / 2 - tipHeight / 2, window.innerHeight - tipHeight - 8));
      this.tooltip.style.left = `${rect.right + 10}px`;
      this.tooltip.style.top = `${top}px`;
    };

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
      if (target.dataset.tooltipDesc) {
        const descEl = document.createElement('span');
        descEl.className = 'build-tooltip-desc';
        descEl.textContent = target.dataset.tooltipDesc;
        this.tooltip.appendChild(descEl);
      }
      this.tooltip.hidden = false;
      place();
    };

    let tapTimer = 0;
    const hide = (): void => {
      window.clearTimeout(tapTimer);
      activeTarget = null;
      this.tooltip.hidden = true;
    };

    // A finger cannot hover: tapping a tool says what it is and costs, for a moment.
    this.dock.addEventListener('click', (event) => {
      if ((event as PointerEvent).pointerType !== 'touch') return;
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('.build-rail-list [data-tooltip-title]');
      hide();
      if (!btn?.isConnected) return;
      show(btn);
      tapTimer = window.setTimeout(hide, TAP_TOOLTIP_MS);
    });

    this.dock.addEventListener('pointerover', (event) => {
      if ((event as PointerEvent).pointerType === 'touch') return;
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (btn) show(btn);
    });

    this.dock.addEventListener('pointerout', (event) => {
      if (!activeTarget) return;
      const next = (event.relatedTarget as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (next !== activeTarget) hide();
    });

    this.dock.addEventListener('focusin', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip-title]');
      if (btn && btn.matches(':focus-visible')) show(btn);
    });

    this.dock.addEventListener('focusout', () => hide());
    this.level2List.addEventListener('scroll', hide, { passive: true });
    this.level3List.addEventListener('scroll', hide, { passive: true });
    return place;
  }

  private hideTooltip(): void {
    this.tooltip.hidden = true;
  }

  private dropZoneTool(): void {
    if (this.activeType && isZone(this.activeType)) this.onZonesClosed?.();
  }

  private showCategory(category: ToolbarGroup): void {
    if (category.id !== 'Zones') this.dropZoneTool();
    this.onOpen?.();
    this.openCategory = category.id;
    this.openServiceId = null;
    this.openZoneType = null;
    this.level2Rail.hidden = false;
    this.level3Rail.hidden = true;
    this.level3List.replaceChildren();
    this.densityButtons.clear();
    this.farmButtons.clear();
    this.autoStuntBtn = null;
    this.updateCategories();

    if (category.id === 'Services') {
      this.renderServiceCategories();
      if (this.activeType) {
        const activeService = this.services.find((s) => s.types.includes(this.activeType!));
        if (activeService) this.showServiceCategory(activeService);
      }
      return;
    }

    this.renderBuildings(this.level2List, category.types);
    if (category.id === 'Stunts' && this.onAutoStunt) {
      this.prependAutoStuntAction(this.level2List);
    }
    if (category.id === 'Zones' && this.activeType && isZone(this.activeType)) {
      this.showZoneDensities(this.activeType);
    }
  }

  private prependAutoStuntAction(container: HTMLDivElement): void {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool-round-btn tool-round-btn-tinted';
    btn.style.setProperty('--btn-accent', '#f2c230');
    applyToolbarIcon(btn, usesModernToolbarIcons(this.culture) ? MODERN_TOOL_ICONS.autoStunt : AUTO_STUNT_ICON);
    btn.addEventListener('click', () => this.onAutoStunt?.());
    this.autoStuntBtn = btn;
    this.syncAutoStuntButton();

    const sep = document.createElement('div');
    sep.className = 'build-rail-sep';
    container.prepend(btn, sep);
  }

  private syncAutoStuntButton(): void {
    if (!this.autoStuntBtn) return;
    this.autoStuntBtn.setAttribute('aria-busy', String(this.autoStuntBusy));
    this.autoStuntBtn.setAttribute('aria-pressed', String(this.autoStuntBusy || this.autoStuntSelecting));
    this.autoStuntBtn.setAttribute(
      'aria-label',
      this.autoStuntBusy ? 'Cancel Auto stunt' : this.autoStuntSelecting ? 'Cancel stunt area selection' : 'Auto stunt',
    );
    this.autoStuntBtn.dataset.tooltipTitle = this.autoStuntBusy
      ? 'Designing stunt course…'
      : this.autoStuntSelecting
        ? 'Draw stunt area'
        : 'Auto stunt';
    this.autoStuntBtn.dataset.tooltipSub = this.autoStuntBusy
      ? 'Click to cancel'
      : this.autoStuntSelecting
        ? 'Drag an area on empty lots · click again to cancel'
        : 'Drag an area on empty lots for AI to build a stunt road';
  }

  setAutoStuntBusy(busy: boolean): void {
    this.autoStuntBusy = busy;
    if (busy) this.autoStuntSelecting = false;
    this.syncAutoStuntButton();
  }

  setAutoStuntSelecting(selecting: boolean): void {
    this.autoStuntSelecting = selecting;
    this.syncAutoStuntButton();
  }

  private renderServiceCategories(): void {
    this.level2List.replaceChildren();
    this.serviceButtons.clear();
    this.itemButtons.clear();

    for (const service of this.services) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn';
      applyToolbarIcon(btn, service.icon);
      btn.setAttribute('aria-label', service.label);
      btn.setAttribute('aria-controls', 'build-catalog-l3');
      btn.setAttribute('aria-expanded', String(this.openServiceId === service.id));
      btn.dataset.tooltipTitle = service.label;
      btn.dataset.tooltipSub = `${service.types.length} building${service.types.length === 1 ? '' : 's'}`;
      btn.addEventListener('click', () => {
        if (this.openServiceId === service.id) {
          this.closeLevel3();
          return;
        }
        this.showServiceCategory(service);
      });
      this.serviceButtons.set(service.id, btn);
      this.level2List.appendChild(btn);
    }
    resetScroll(this.level2List);
  }

  private showServiceCategory(service: ToolbarGroup): void {
    this.openServiceId = service.id;
    this.openZoneType = null;
    this.densityButtons.clear();
    this.farmButtons.clear();
    this.level3Rail.hidden = false;
    this.updateServiceButtons();
    this.renderBuildings(this.level3List, service.types);
  }

  private showZoneDensities(zoneType: BuildingType): void {
    const zoneLabel = getCultureBuildingLabel(zoneType, BUILDING_DEFS[zoneType].label, this.culture);
    this.openZoneType = zoneType;
    this.openServiceId = null;
    this.level3Rail.hidden = false;
    this.level3List.replaceChildren();
    this.densityButtons.clear();
    this.farmButtons.clear();
    const modern = usesModernToolbarIcons(this.culture);

    if (zoneType === BuildingType.ZONE_AGRICULTURE) {
      for (const use of Object.keys(FARM_USES) as FarmUse[]) {
        const farm = FARM_USES[use];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tool-round-btn tool-round-btn-tinted';
        btn.style.setProperty('--btn-accent', farm.color);
        if (modern) applyToolbarIcon(btn, MODERN_FARM_ICONS[use]);
        else btn.textContent = farm.icon;
        btn.setAttribute('aria-label', farm.label);
        btn.dataset.tooltipTitle = farm.label;
        btn.dataset.tooltipSub = `${formatMoney(farm.cost)} per tile · min. ${farm.minArea} tiles, ${farm.minSide} per side`;
        btn.addEventListener('click', () => {
          if (isClickBlocked(btn)) return;
          if (this.activeType === zoneType && this.activeFarmUse === use) this.onSelect(zoneType);
          else this.onSelect(zoneType, undefined, use);
        });
        this.farmButtons.set(use, btn);
        this.level3List.appendChild(btn);
      }
      this.syncActiveStates();
      this.syncZoneExpanded();
      resetScroll(this.level3List);
      return;
    }

    for (const { density, label } of ZONE_DENSITIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn tool-round-btn-tinted';
      btn.style.setProperty('--btn-accent', getZoneColor(zoneType as ZoneType, density));
      applyToolbarIcon(btn, modern ? MODERN_DENSITY_ICONS[density] : getDensityIcon(density));
      const cost = formatMoney(ZONE_DENSITY_COSTS[density]);
      btn.setAttribute('aria-label', `${zoneLabel} — ${label} (${cost})`);
      btn.setAttribute(
        'aria-pressed',
        String(this.activeType === zoneType && this.activeDensity === density),
      );
      btn.dataset.tooltipTitle = label;
      btn.dataset.tooltipSub = `${zoneLabel} · ${cost}`;

      btn.addEventListener('click', () => {
        if (isClickBlocked(btn)) return;
        if (this.activeType === zoneType && this.activeDensity === density) {
          this.activeDensity = null;
          this.onSelect(zoneType);
        } else {
          this.activeDensity = density;
          this.onSelect(zoneType, density);
        }
        this.syncActiveStates();
      });

      this.densityButtons.set(density, btn);
      this.level3List.appendChild(btn);
    }

    this.syncAffordability();
    resetScroll(this.level3List);
    this.syncZoneExpanded();
  }

  /** Rearranges the toolbar for an era: its own groups, names and icons, and nothing it lacks. */
  setCulture(culture: CultureConfig | null): void {
    if (this.culture === culture) return;
    this.culture = culture;
    this.categories = buildCategories(CATEGORIES, culture);
    this.services = serviceCategories(culture);
    this.syncCategoryButtons();
    this.hideTooltip();
    if (!this.openCategory) return;

    // Draw what is open again, as far as the era still has it.
    const category = this.categories.find(c => c.id === this.openCategory);
    if (!category || this.isEmpty(category)) {
      this.close();
      return;
    }
    const serviceId = this.openServiceId, zone = this.openZoneType;
    this.closeLevel3();
    if (category.id === 'Services') {
      this.renderServiceCategories();
      const service = this.services.find(s => s.id === serviceId);
      if (service) this.showServiceCategory(service);
      return;
    }
    this.renderBuildings(this.level2List, category.types);
    if (category.id === 'Stunts' && this.onAutoStunt) this.prependAutoStuntAction(this.level2List);
    if (zone && category.types.includes(zone)) this.showZoneDensities(zone);
  }

  private isEmpty(category: ToolbarGroup): boolean {
    return category.id === 'Services' ? !this.services.length : !category.types.length;
  }

  private syncCategoryButtons(): void {
    for (const category of this.categories) {
      const btn = this.categoryButtons.get(category.id);
      if (!btn) continue;
      btn.hidden = this.isEmpty(category);
      applyToolbarIcon(btn, category.icon);
      btn.setAttribute('aria-label', category.label);
      btn.dataset.tooltipTitle = category.label;
    }
  }

  private renderBuildings(container: HTMLDivElement, types: readonly BuildingType[]): void {
    container.replaceChildren();
    this.itemButtons.clear();

    for (const type of types) {
      const def = BUILDING_DEFS[type];
      const label = getCultureBuildingLabel(type, def.label, this.culture);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tool-round-btn';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', String(this.activeType === type));
      btn.dataset.tooltipTitle = label;
      btn.dataset.tooltipSub = formatBuildingTooltipSub(type);
      const description = this.culture?.buildingOverrides?.[type]?.description;
      if (description) btn.dataset.tooltipDesc = description;

      const customSvg = getCultureBuildingIcon(type, this.culture);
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

      if (isZone(type)) {
        btn.setAttribute('aria-controls', 'build-catalog-l3');
        btn.setAttribute('aria-expanded', String(this.openZoneType === type));
        btn.addEventListener('click', () => {
          if (isClickBlocked(btn)) return;
          if (this.openZoneType === type) {
            this.closeLevel3();
            return;
          }
          this.showZoneDensities(type);
          if (type === BuildingType.ZONE_AGRICULTURE && this.activeType !== type) this.onSelect(type, undefined, 'crops');
        });
      } else {
        btn.addEventListener('click', () => {
          if (!isClickBlocked(btn)) this.onSelect(type);
        });
      }

      this.itemButtons.set(type, btn);
      container.appendChild(btn);
    }

    this.syncAffordability();
    resetScroll(container);
  }

  showBuilding(type: BuildingType): void {
    const direct = this.categories.find((category) => category.types.includes(type));
    if (direct) {
      this.showCategory(direct);
      if (isZone(type)) {
        this.showZoneDensities(type);
      }
      this.itemButtons.get(type)?.focus();
      return;
    }

    const service = this.services.find((category) => category.types.includes(type));
    const servicesMain = this.categories.find((category) => category.id === 'Services');
    if (!service || !servicesMain) return;
    this.showCategory(servicesMain);
    this.showServiceCategory(service);
    this.itemButtons.get(type)?.focus();
  }

  private closeLevel3(): boolean {
    if (this.level3Rail.hidden) return false;
    this.openServiceId = null;
    this.openZoneType = null;
    this.level3Rail.hidden = true;
    this.level3List.replaceChildren();
    this.densityButtons.clear();
    this.farmButtons.clear();
    this.updateServiceButtons();
    this.syncZoneExpanded();
    this.hideTooltip();
    return true;
  }

  private updateCategories(): void {
    for (const [label, btn] of this.categoryButtons) {
      btn.setAttribute('aria-expanded', String(label === this.openCategory));
    }
  }

  private updateServiceButtons(): void {
    for (const [id, btn] of this.serviceButtons) {
      btn.setAttribute('aria-expanded', String(id === this.openServiceId));
    }
  }

  private syncZoneExpanded(): void {
    for (const [type, btn] of this.itemButtons) {
      if (isZone(type)) {
        btn.setAttribute('aria-expanded', String(type === this.openZoneType));
      }
    }
  }

  private syncActiveStates(): void {
    for (const [use, btn] of this.farmButtons) {
      btn.setAttribute('aria-pressed', String(this.activeType === BuildingType.ZONE_AGRICULTURE && this.activeFarmUse === use));
    }
    for (const [itemType, btn] of this.itemButtons) {
      btn.setAttribute('aria-pressed', String(itemType === this.activeType));
    }
    for (const [density, btn] of this.densityButtons) {
      btn.setAttribute(
        'aria-pressed',
        String(this.openZoneType !== null && this.activeType === this.openZoneType && this.activeDensity === density),
      );
    }
  }

  setFunds(funds: number): void {
    this.funds = funds;
    this.syncAffordability();
  }

  private syncAffordability(): void {
    for (const [type, btn] of this.itemButtons) setAffordable(btn, this.funds >= getMinimumBuildCost(type));
    for (const [density, btn] of this.densityButtons) setAffordable(btn, this.funds >= ZONE_DENSITY_COSTS[density]);
  }

  dismissPicker(): boolean {
    // Only eat a map click if the user opened a zone's density menu and hasn't picked a density yet.
    if (this.openZoneType !== null && this.activeType !== this.openZoneType) {
      return this.closeLevel3();
    }
    return false;
  }

  close(): boolean {
    this.hideTooltip();
    if (!this.openCategory) return false;
    this.openCategory = null;
    this.openServiceId = null;
    this.openZoneType = null;
    this.level2Rail.hidden = true;
    this.level2List.replaceChildren();
    this.level3Rail.hidden = true;
    this.level3List.replaceChildren();
    this.serviceButtons.clear();
    this.itemButtons.clear();
    this.densityButtons.clear();
    this.farmButtons.clear();
    this.autoStuntBtn = null;
    this.updateCategories();
    this.dropZoneTool();
    return true;
  }

  setActive(type: BuildingType | null, farmUse?: FarmUse): void {
    this.activeFarmUse = farmUse ?? null;
    this.activeType = type;
    if (type !== null) this.autoStuntSelecting = false;
    if (type === null || !isZone(type)) {
      this.activeDensity = null;
    }
    this.syncActiveStates();
    this.syncAutoStuntButton();
  }
}
