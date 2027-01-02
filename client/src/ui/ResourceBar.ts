import {
  calculateLaborStats,
  formatCalendarYear,
  formatMoney,
  MAX_GAME_SPEED,
  type CityState,
  type CultureConfig,
  type GameClock,
  type ResourceState,
  type WorldState,
} from '@cityzen/shared';
import { DEMAND_NAMES, LOW_DEMAND, type DemandKind } from './demandAdvice.js';
import { DEMAND_COLORS, DEMAND_KINDS, clampDemand, demandCircle, demandPercent } from './demandPie.js';
import { LOW_HAPPINESS } from './happinessAdvice.js';
import { resolveDlcCatalog } from './dlcCatalogData.js';
import { svg } from './ToolbarIcons.js';

const SPEED_LABELS = ['Ⅱ', '1×', '2×', '3×'];
const speedName = (speed: number): string => speed === 0 ? 'paused' : SPEED_LABELS[speed];

const TREASURY_ICON = svg('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 10c0 1.7 3.1 3 7 3s7-1.3 7-3M5 14c0 1.7 3.1 3 7 3s7-1.3 7-3"/>');
const POPULATION_ICON = svg('<circle cx="12" cy="7.5" r="3.5"/><path d="M5 21c0-4.4 3.1-7 7-7s7 2.6 7 7"/>');
const WORLD_ICON = svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>');
const MAP_ICON = svg('<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15M15 6v15"/>');
/** Stands in for the eras that have no cover art, such as the modern day. */
const SKYLINE_ICON = svg('<path d="M3 21h18M5 21V10h5v11M10 21V4h6v17M16 21v-8h3v8M7 13h1M7 16h1M12.5 8h1M12.5 11h1M12.5 14h1"/>');

/** The DLC cover of a culture's era, or null when it has none. */
function eraCover(culture: CultureConfig): string | null {
  const path = resolveDlcCatalog([culture]).find(item => item.mounted?.id === culture.id)?.entry.previewImage;
  if (!path) return null;
  const base = import.meta.env.BASE_URL || './';
  return `${base.endsWith('/') ? base : `${base}/`}${path}`;
}

export class ResourceBar {
  private container: HTMLDivElement;
  private moneyEl: HTMLSpanElement;
  private treasuryButton: HTMLButtonElement;
  private popEl: HTMLSpanElement;
  private popItem: HTMLDivElement;
  private worldPopEl: HTMLSpanElement;
  private happyEl: HTMLSpanElement;
  private happyArc: SVGPathElement;
  private happinessButton: HTMLButtonElement;
  private cityButton: HTMLButtonElement;
  private cityNameEl: HTMLSpanElement;
  readonly actions: HTMLDivElement;
  /** The demand meters, for the build toolbar. */
  readonly demand: HTMLDivElement;
  /** The same as one coloured circle, for a phone: a tap opens the meters beside it. */
  readonly demandPie: HTMLDivElement;
  private demandPieButton: HTMLButtonElement;
  private lastMoney: number | null = null;
  private lastTick: number | undefined;
  private clockEl: HTMLSpanElement;
  private speedButton: HTMLButtonElement;
  private speed = 1;
  private eraImage: HTMLImageElement;
  private eraIcon: HTMLSpanElement;
  private eraNameEl: HTMLSpanElement;
  private mapCreditEl: HTMLAnchorElement;
  private requestedSpeed: { speed: number; expiresAt: number } | null = null;

  onGameSpeedChange: ((speed: number) => void) | null = null;
  onOpenDemandAdvisor: ((kind: DemandKind) => void) | null = null;
  onOpenAdvisor: (() => void) | null = null;
  onOpenFinance: (() => void) | null = null;
  onRenameCity: (() => void) | null = null;
  onBackToMap: (() => void) | null = null;
  /** Told what the city can spend whenever the treasury is refreshed; Infinity with unlimited money. */
  onFundsChange: ((funds: number) => void) | null = null;
  private unlimited = false;
  private treasury: number | null = null;
  private activeCulture: CultureConfig | null = null;
  private lastClock: GameClock | null = null;

  constructor(parent: HTMLElement) {
    this.container = document.createElement('div');
    this.container.className = 'resource-bar';
    this.container.innerHTML = `
      <div class="resource-row">
        <button type="button" class="hud-button hud-icon-button map-back" title="Back to map" aria-label="Back to map">${MAP_ICON}</button>
        <div class="resource-identity">
          <span class="resource-era-cover">
            <img alt="" hidden />
            <span class="resource-era-icon">${SKYLINE_ICON}</span>
          </span>
          <div class="resource-title">
            <button type="button" class="resource-city" disabled><strong id="res-city-name"></strong></button>
            <span class="resource-era" id="res-era"></span>
            <a class="resource-map-credit" id="res-map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" hidden></a>
          </div>
        </div>
        <div class="resource-stats">
          <button type="button" class="resource-item treasury-btn" title="Open City Finances">
            <span class="resource-icon" role="img" aria-label="Treasury">${TREASURY_ICON}</span>
            <span class="resource-value" id="res-money"></span>
          </button>
          <div class="resource-item" id="res-pop-item">
            <span class="resource-icon" role="img" aria-label="Population">${POPULATION_ICON}</span>
            <span class="resource-value" id="res-pop"></span>
          </div>
          <div class="resource-item" id="res-world-item">
            <span class="resource-icon" role="img" aria-label="World population">${WORLD_ICON}</span>
            <span class="resource-value" id="res-world-pop"></span>
          </div>
          <button type="button" class="happiness-advisor" aria-haspopup="dialog" aria-controls="city-advisor">
            <svg class="happiness-gauge" viewBox="0 0 48 27" aria-hidden="true">
              <path class="gauge-track" d="M4 24a20 20 0 0 1 40 0" />
              <path class="gauge-fill" d="M4 24a20 20 0 0 1 40 0" pathLength="100" stroke-dasharray="0 100" />
            </svg>
            <span class="resource-value" id="res-happy"></span>
          </button>
        </div>
        <div class="resource-actions">
          <button type="button" class="hud-button speed-cycle"></button>
        </div>
      </div>
      <div class="resource-date" id="res-clock"></div>
    `;
    this.actions = this.container.querySelector('.resource-actions')!;
    parent.appendChild(this.container);
    this.demand = this.createDemandMeters(kind => DEMAND_NAMES[kind][0]);

    this.demandPie = document.createElement('div');
    this.demandPie.className = 'demand-pie';
    const meters = this.createDemandMeters(kind => DEMAND_NAMES[kind]);
    meters.id = 'demand-pie-meters';
    // The browser closes it on a tap elsewhere or on Escape.
    meters.setAttribute('popover', 'auto');
    meters.addEventListener('click', () => meters.hidePopover?.());
    this.demandPieButton = document.createElement('button');
    this.demandPieButton.type = 'button';
    this.demandPieButton.className = 'demand-pie-btn';
    this.demandPieButton.setAttribute('popovertarget', meters.id);
    this.demandPieButton.setAttribute('aria-label', 'Zone demand');
    this.demandPieButton.innerHTML = '<span class="demand-pie-circle"></span>';
    this.demandPie.append(this.demandPieButton, meters);

    this.cityButton = this.container.querySelector('.resource-city')!;
    this.cityButton.addEventListener('click', () => this.onRenameCity?.());
    this.cityNameEl = this.container.querySelector('#res-city-name')!;
    this.mapCreditEl = this.container.querySelector('#res-map-credit')!;
    this.clockEl = this.container.querySelector('#res-clock')!;
    this.moneyEl = this.container.querySelector('#res-money')!;
    this.treasuryButton = this.container.querySelector('.treasury-btn')!;
    this.treasuryButton.addEventListener('click', () => this.onOpenFinance?.());
    this.popEl = this.container.querySelector('#res-pop')!;
    this.popItem = this.container.querySelector('#res-pop-item')!;
    this.worldPopEl = this.container.querySelector('#res-world-pop')!;
    this.happyEl = this.container.querySelector('#res-happy')!;
    this.happyArc = this.container.querySelector('.gauge-fill')!;
    this.eraImage = this.container.querySelector('.resource-era-cover img')!;
    this.eraIcon = this.container.querySelector('.resource-era-icon')!;
    this.eraNameEl = this.container.querySelector('#res-era')!;
    this.eraImage.addEventListener('error', () => this.showEraImage(false));
    this.container.querySelector('.map-back')!.addEventListener('click', () => this.onBackToMap?.());
    this.happinessButton = this.container.querySelector('.happiness-advisor')!;
    this.happinessButton.addEventListener('click', () => this.onOpenAdvisor?.());

    // One button for the tempo: each click goes faster, and from the fastest to a pause.
    this.speedButton = this.container.querySelector('.speed-cycle')!;
    this.speedButton.addEventListener('click', () => this.requestGameSpeed((this.speed + 1) % (MAX_GAME_SPEED + 1)));
    this.showSpeed(this.speed);
  }

  /** Whether a click on the city's name renames it. */
  setRenamable(enabled: boolean): void {
    this.cityButton.disabled = !enabled;
    const name = this.cityNameEl.textContent ?? '';
    this.cityButton.title = enabled ? `Rename ${name}` : name;
  }

  setUnlimitedMoney(enabled: boolean): void {
    this.unlimited = enabled;
    this.notifyFunds();
  }

  private notifyFunds(): void {
    if (this.unlimited) this.onFundsChange?.(Infinity);
    else if (this.treasury !== null) this.onFundsChange?.(this.treasury);
  }

  /** Everyone living in a town. People still waiting to move into one are not counted. */
  updateWorld(world: WorldState): void {
    const population = world.cities.reduce((sum, city) => sum + city.population, 0);
    this.worldPopEl.textContent = population.toLocaleString();
    this.worldPopEl.parentElement!.title = `World population: residents of all ${world.cities.length} towns in this world`;
  }

  setCulture(culture: CultureConfig | null): void {
    this.activeCulture = culture;
    this.eraNameEl.textContent = culture?.eraLabel ?? culture?.name ?? '';
    const cover = culture && eraCover(culture);
    if (cover) this.eraImage.src = cover;
    this.showEraImage(!!cover);
    if (this.lastClock) this.renderClockText(this.lastClock);
  }

  private showEraImage(shown: boolean): void {
    this.eraImage.hidden = !shown;
    this.eraIcon.hidden = shown;
  }

  private renderClockText(clock: GameClock): void {
    const yearText = formatCalendarYear(clock.gameYear, this.activeCulture?.startYear);
    this.clockEl.textContent = `Day ${clock.gameDay + 1}, ${yearText}`;
  }

  updateClock(clock: GameClock): void {
    this.lastClock = clock;
    this.renderClockText(clock);
    if (this.requestedSpeed && (this.requestedSpeed.speed === clock.speed || Date.now() >= this.requestedSpeed.expiresAt)) {
      this.requestedSpeed = null;
    }
    this.showSpeed(this.requestedSpeed?.speed ?? clock.speed);
  }

  private requestGameSpeed(speed: number): void {
    // Reflect the click immediately; the server clock is broadcast every tick.
    this.requestedSpeed = { speed, expiresAt: Date.now() + 5000 };
    this.showSpeed(speed);
    this.onGameSpeedChange?.(speed);
  }

  private showSpeed(speed: number): void {
    this.speed = speed;
    const next = (speed + 1) % (MAX_GAME_SPEED + 1);
    const label = `Game speed ${speedName(speed)}. Click for ${speedName(next)}`;
    this.speedButton.textContent = SPEED_LABELS[speed];
    this.speedButton.title = label;
    this.speedButton.setAttribute('aria-label', label);
  }

  update(resources: ResourceState, state?: CityState): void {
    this.treasury = resources.money;
    this.notifyFunds();
    const money = Math.floor(resources.money);
    this.moneyEl.textContent = this.unlimited ? '\u221E' : formatMoney(money, 4);
    this.moneyEl.classList.toggle('budget-negative', !this.unlimited && money < 0);
    this.treasuryButton.title = money < 0
      ? 'In debt: city services are degrading. Click to open City Finances.'
      : 'Open City Finances';
    // Flash on purchases and refunds: money that moves between ticks, not the budget's own trickle
    if (!this.unlimited && this.lastMoney !== null && state?.tick === this.lastTick && Math.abs(money - this.lastMoney) >= 5) {
      this.flashMoney(money > this.lastMoney);
    }
    this.lastMoney = money;
    this.lastTick = state?.tick;

    // A town nobody lives in can still be full of people who commute to it.
    const workers = state && resources.population === 0 ? Math.round(calculateLaborStats(state).employed) : 0;
    const popLabel = workers > 0 ? 'Workers' : 'Population';
    this.popItem.querySelector('.resource-icon')!.setAttribute('aria-label', popLabel);
    this.popEl.textContent = (workers || resources.population).toLocaleString();
    const happiness = Math.floor(resources.happiness);
    this.happyEl.textContent = `${happiness}%`;
    this.happyArc.setAttribute('stroke-dasharray', `${Math.max(0, Math.min(100, happiness))} 100`);
    this.happinessButton.classList.toggle('low', resources.population > 0 && resources.happiness < LOW_HAPPINESS);
    this.happinessButton.setAttribute('aria-label', `Happiness ${happiness}%. Open City Advisor`);
    this.happinessButton.title = `Happiness ${happiness}%. Open City Advisor`;

    // Update demographics tooltip
    const summary = resources.populationSummary;
    this.popItem.title = workers > 0
      ? 'Nobody lives here: these people commute in from other towns'
      : summary
      ? `Children: ${summary.children}\n` +
        `Teens: ${summary.teens}\n` +
        `Young Adults: ${summary.youngAdults}\n` +
        `Adults: ${summary.adults}\n` +
        `Elders: ${summary.elders}`
      : popLabel;

    if (state) {
      this.cityNameEl.textContent = state.name;
      this.cityButton.title = this.cityButton.disabled ? state.name : `Rename ${state.name}`;
      const attr = state.mapAttribution;
      if (attr?.credit) {
        this.mapCreditEl.textContent = attr.credit;
        this.mapCreditEl.title = attr.elevationCredit ? `${attr.credit} · ${attr.elevationCredit}` : attr.credit;
        this.mapCreditEl.hidden = false;
      } else {
        this.mapCreditEl.hidden = true;
      }
      if (state.clock) this.updateClock(state.clock);
    }

    if (resources.demand) {
      for (const kind of DEMAND_KINDS) this.updateDemandMeters(kind, resources.demand[kind]);
      const { background, text } = demandCircle(resources.demand);
      this.demandPieButton.querySelector<HTMLElement>('.demand-pie-circle')!.style.background = background;
      this.demandPieButton.title = `Zone demand: ${text}`;
      this.demandPieButton.setAttribute('aria-label', this.demandPieButton.title);
    }
  }

  private flashMoney(gain: boolean): void {
    const cls = gain ? 'money-flash-gain' : 'money-flash-spend';
    this.moneyEl.classList.remove('money-flash-gain', 'money-flash-spend');
    // Force a reflow so re-adding the class restarts the animation
    void this.moneyEl.offsetWidth;
    this.moneyEl.classList.add(cls);
  }

  /** A meter for each zone, which opens the advice on its demand. */
  private createDemandMeters(label: (kind: DemandKind) => string): HTMLDivElement {
    const bar = document.createElement('div');
    bar.className = 'demand-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Zone demand');
    bar.innerHTML = DEMAND_KINDS.map(kind => `
        <button type="button" class="demand-item" data-zone="${kind}" aria-haspopup="dialog" aria-controls="city-advisor" aria-label="${DEMAND_NAMES[kind]} demand advice">
          <span class="demand-label" style="color:${DEMAND_COLORS[kind]}">${label(kind)}</span>
          <div class="demand-meter-track"><div class="demand-meter-fill"></div></div>
          <span class="demand-percent"></span>
        </button>`).join('');
    for (const button of bar.querySelectorAll<HTMLButtonElement>('[data-zone]')) {
      button.addEventListener('click', () => this.onOpenDemandAdvisor?.(button.dataset.zone as DemandKind));
    }
    return bar;
  }

  private updateDemandMeters(kind: DemandKind, value: number): void {
    // Two-sided meter centred on 0: positive demand fills right in the zone colour
    // (zones develop), negative demand fills left in red (zones are held back).
    const v = clampDemand(value);
    const half = Math.abs(v) * 50;
    const pct = Math.round(v * 100);
    const words = pct > 0 ? demandPercent(v) : pct < 0 ? `${demandPercent(v)} (zones won't grow)` : 'none';
    for (const bar of [this.demand, this.demandPie]) {
      const item = bar.querySelector<HTMLElement>(`[data-zone="${kind}"]`)!;
      const fill = item.querySelector<HTMLElement>('.demand-meter-fill')!;
      fill.style.left = `${v >= 0 ? 50 : 50 - half}%`;
      fill.style.width = `${half}%`;
      fill.style.backgroundColor = v >= 0 ? DEMAND_COLORS[kind] : '#E53935';
      item.querySelector('.demand-percent')!.textContent = demandPercent(v);
      item.classList.toggle('demand-low', v <= LOW_DEMAND);
      item.title = `${DEMAND_NAMES[kind]} demand: ${words} — Click for reasons and advice`;
      item.setAttribute('aria-label', item.title);
    }
  }

}
