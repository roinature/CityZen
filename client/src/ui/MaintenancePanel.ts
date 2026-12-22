import { formatAmount } from './utilityFormat.js';
import {
  formatMoney, formatYearly,
  BUILDING_DEFS, BuildingType, DEFAULT_MAINTENANCE_CATEGORIES, MAINTENANCE_CATEGORIES,
  getEffectiveSize, isRoad, isUtilityConduit, isZone, planMaintenance, waterCost,
  type AutoMaintenance, type WaterSupplier,
  type CityState, type MaintenanceAction, type MaintenanceCategory, type MaintenancePlan,
} from '@cityzen/shared';

const SETTINGS_KEY = 'cityzen_maintenance_categories';
/** The options there were when the choice was saved, so ones added since start at their defaults. */
const KNOWN_KEY = 'cityzen_maintenance_known';
/** Saved choices from before KNOWN_KEY was kept knew every option but these. */
const ADDED_LATER: readonly MaintenanceCategory[] = ['zoning'];
const MODERNIZE_KEY = 'cityzen_maintenance_modernize';
const BUDGET_KEY = 'cityzen_maintenance_budget';
const AUTOMATIC_KEY = 'cityzen_maintenance_automatic';
const SCALE = 5;

/** `about` says what an option does while it is off. */
const CATEGORY_META: Record<MaintenanceCategory, { label: string; color: string; about?: string }> = {
  power: { label: 'Power', color: '#ffd740' },
  water: { label: 'Water', color: '#40c4ff' },
  sewage: { label: 'Sewage', color: '#e0a868' },
  police: { label: 'Police', color: '#5c8dff' },
  fire: { label: 'Fire', color: '#ff5252' },
  health: { label: 'Clinics', color: '#69f0ae' },
  education: { label: 'Schools (optional)', color: '#ffab40' },
  culture: { label: 'Arts (optional)', color: '#e040fb' },
  parks: { label: 'Parks (optional)', color: '#9ccc65' },
  zoning: {
    label: 'Zone new land', color: '#b388ff',
    about: 'Zones homes, shops and industry for the demand the town has, sized to the demand and the free land, with streets where the roads run out.',
  },
  zones: {
    label: 'Upgrade grown zones (optional)', color: '#ff80ab',
    about: 'Moves fully grown lots up to the next density where there is demand. Nobody has to move out.',
  },
};

const money = (amount: number) => formatMoney(amount);

/** "2 × Nuclear Plant, 40 × Water Pipe, 1 × Pump Station upgrade, replaces 12 × Solar Farm" */
function describe(actions: readonly MaintenanceAction[]): string {
  const counts = new Map<string, number>();
  const replaced = new Map<string, number>();
  // Several upgrades or pump steps on one building read as one job.
  const seen = new Set<string>();
  const deals: string[] = [];
  for (const a of actions) {
    if (a.kind === 'import') {
      deals.push(`buys ${formatAmount(a.amount)} m³/h of water from ${a.cityName} for ${formatYearly(waterCost(a.amount, a.price))}`);
      continue;
    }
    const { label } = BUILDING_DEFS[a.type];
    if (a.kind === 'place') {
      counts.set(label, (counts.get(label) ?? 0) + 1);
      continue;
    }
    if (a.kind === 'retire') {
      replaced.set(label, (replaced.get(label) ?? 0) + 1);
      continue;
    }
    if (a.kind === 'densify') {
      const text = `${label} to ${a.density} density`;
      counts.set(text, (counts.get(text) ?? 0) + 1);
      continue;
    }
    const job = `${a.kind}:${a.buildingId}`;
    if (seen.has(job)) continue;
    seen.add(job);
    const text = a.kind === 'upgrade' ? `${label} upgrade` : `${label} pump boost`;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const list = (entries: Map<string, number>) => [...entries].map(([text, n]) => `${n} × ${text}`).join(', ');
  return [list(counts), replaced.size ? `replaces ${list(replaced)}` : '', ...deals].filter(Boolean).join(', ');
}

/** Surveys the city, previews the missing utilities and services, and builds them on request. */
export class MaintenancePanel {
  private overlay: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private stats: HTMLElement;
  private hint: HTMLElement;
  private buildButton: HTMLButtonElement;
  private budgetRow: HTMLElement;
  private budgetSlider: HTMLInputElement;
  private selected: Set<MaintenanceCategory>;
  private city: CityState | null = null;
  private findSuppliers: () => WaterSupplier[] = () => [];
  /** Looked up by the first survey after opening. */
  private suppliers: WaterSupplier[] | null = null;
  private modernize = true;
  private automatic = false;
  private unlimited = false;
  private busy = false;
  private surveyTimer: ReturnType<typeof setTimeout> | null = null;
  private surveyFrame = 0;

  constructor(
    parent: HTMLElement,
    private onBuild: (categories: MaintenanceCategory[], budget: number, modernize: boolean) => Promise<void>,
    /** The player turned automatic runs on or off, or changed what they do. */
    private onAutomaticChange: () => void = () => {},
  ) {
    this.selected = this.load();
    this.overlay = document.createElement('div');
    this.overlay.className = 'menu-overlay';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = `
      <div class="town-planner" role="dialog" aria-modal="true" aria-labelledby="maintenance-title">
        <div class="town-planner-preview">
          <h2 id="maintenance-title">Auto maintain</h2>
          <div class="maintenance-map">
            <canvas width="${64 * SCALE}" height="${64 * SCALE}" aria-label="Map of the planned work"></canvas>
            <div class="maintenance-spinner" aria-hidden="true"></div>
          </div>
          <div class="town-planner-stats" aria-live="polite"></div>
          <label class="maintenance-item">
            <input type="checkbox" id="maintenance-automatic" />
            <strong class="maintenance-plain">Run automatically</strong>
            <small>Checks all your towns in turn and builds what is ticked here, up to the spending limit each time. Skips work that would leave a town losing money.</small>
          </label>
        </div>
        <div class="town-planner-settings">
          <fieldset class="maintenance-list" aria-label="What to maintain">
            ${MAINTENANCE_CATEGORIES.map(c => `
              <label class="maintenance-item" style="--swatch:${CATEGORY_META[c].color}">
                <input type="checkbox" data-category="${c}" />
                <strong>${CATEGORY_META[c].label}</strong>
                <span class="maintenance-cost" data-cost="${c}"></span>
                <small data-detail="${c}"></small>
              </label>`).join('')}
          </fieldset>
          <label class="maintenance-item">
            <input type="checkbox" id="maintenance-modernize" />
            <strong class="maintenance-plain">Replace outdated plants</strong>
            <small>Modern plants take over from small or dirty ones, which come down once the new ones are running. Half their cost is refunded.</small>
          </label>
          <div class="option-row" id="maintenance-budget-row">
            <label for="maintenance-budget">Spend up to</label>
            <input type="range" id="maintenance-budget" min="10" max="100" step="5" value="80" />
            <span class="option-value" id="maintenance-budget-val"></span>
          </div>
          <p class="town-planner-connection-hint"></p>
        </div>
        <div class="options-buttons">
          <button type="button" class="menu-btn" id="maintenance-cancel">Cancel</button>
          <button type="button" class="menu-btn menu-btn-primary" id="maintenance-build">Build</button>
        </div>
      </div>`;
    parent.appendChild(this.overlay);
    this.canvas = this.overlay.querySelector('canvas')!;
    this.stats = this.overlay.querySelector('.town-planner-stats')!;
    this.hint = this.overlay.querySelector('.town-planner-connection-hint')!;
    this.buildButton = this.overlay.querySelector('#maintenance-build')!;
    this.budgetRow = this.overlay.querySelector('#maintenance-budget-row')!;
    this.budgetSlider = this.overlay.querySelector('#maintenance-budget')!;

    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });
    this.overlay.querySelector('#maintenance-cancel')!.addEventListener('click', () => this.hide());
    this.buildButton.addEventListener('click', () => void this.build());
    this.overlay.querySelectorAll<HTMLInputElement>('[data-category]').forEach(box => {
      const category = box.dataset.category as MaintenanceCategory;
      box.checked = this.selected.has(category);
      box.addEventListener('change', () => {
        if (box.checked) this.selected.add(category);
        else this.selected.delete(category);
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify([...this.selected]));
          localStorage.setItem(KNOWN_KEY, JSON.stringify(MAINTENANCE_CATEGORIES));
        } catch { /* Not remembered; nothing else depends on it. */ }
        this.onAutomaticChange();
        this.survey(250);
      });
    });
    const modernizeBox = this.overlay.querySelector<HTMLInputElement>('#maintenance-modernize')!;
    try {
      this.modernize = localStorage.getItem(MODERNIZE_KEY) !== 'false';
    } catch { /* Keep the default. */ }
    modernizeBox.checked = this.modernize;
    modernizeBox.addEventListener('change', () => {
      this.modernize = modernizeBox.checked;
      try {
        localStorage.setItem(MODERNIZE_KEY, String(this.modernize));
      } catch { /* Not remembered; nothing else depends on it. */ }
      this.onAutomaticChange();
      this.survey(250);
    });
    try {
      this.budgetSlider.value = localStorage.getItem(BUDGET_KEY) ?? this.budgetSlider.value;
      this.automatic = localStorage.getItem(AUTOMATIC_KEY) === 'true';
    } catch { /* Keep the defaults. */ }
    this.budgetSlider.addEventListener('input', () => {
      this.showBudget();
      this.survey(200);
    });
    this.budgetSlider.addEventListener('change', () => {
      try {
        localStorage.setItem(BUDGET_KEY, this.budgetSlider.value);
      } catch { /* Not remembered; nothing else depends on it. */ }
      this.onAutomaticChange();
    });
    const automaticBox = this.overlay.querySelector<HTMLInputElement>('#maintenance-automatic')!;
    automaticBox.checked = this.automatic;
    automaticBox.addEventListener('change', () => {
      this.automatic = automaticBox.checked;
      try {
        localStorage.setItem(AUTOMATIC_KEY, String(this.automatic));
      } catch { /* Not remembered; nothing else depends on it. */ }
      this.onAutomaticChange();
    });
  }

  /** What automatic runs should do, or null while they are off. */
  getAutomatic(unlimitedMoney: boolean): AutoMaintenance | null {
    if (!this.automatic) return null;
    return {
      categories: [...this.selected], modernize: this.modernize,
      budgetShare: this.budgetSlider.valueAsNumber / 100, unlimitedMoney,
    };
  }

  /** `findSuppliers`: finds the neighbouring towns that water can be bought from; slow, so it runs once the panel is up. */
  show(city: CityState, unlimitedMoney: boolean, findSuppliers: () => WaterSupplier[] = () => []): void {
    this.city = city;
    this.findSuppliers = findSuppliers;
    this.suppliers = null;
    this.unlimited = unlimitedMoney;
    this.budgetRow.hidden = unlimitedMoney;
    this.budgetRow.style.display = unlimitedMoney ? 'none' : '';
    this.overlay.style.display = 'flex';
    this.showBudget();
    this.clearPlan();
    this.survey();
  }

  hide(): void {
    this.cancelSurvey();
    this.overlay.style.display = 'none';
  }

  isVisible(): boolean {
    return this.overlay.style.display !== 'none';
  }

  private load(): Set<MaintenanceCategory> {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
      if (Array.isArray(saved)) {
        const stored: unknown = JSON.parse(localStorage.getItem(KNOWN_KEY) ?? 'null');
        const known = Array.isArray(stored) ? stored : MAINTENANCE_CATEGORIES.filter(c => !ADDED_LATER.includes(c));
        return new Set(MAINTENANCE_CATEGORIES.filter(c =>
          saved.includes(c) || (!known.includes(c) && DEFAULT_MAINTENANCE_CATEGORIES.includes(c))));
      }
    } catch { /* Fall through to the defaults. */ }
    return new Set(DEFAULT_MAINTENANCE_CATEGORIES);
  }

  private budget(): number {
    if (this.unlimited) return Number.MAX_SAFE_INTEGER;
    return Math.max(0, Math.floor((this.city?.resources.money ?? 0) * this.budgetSlider.valueAsNumber / 100));
  }

  private showBudget(): void {
    this.overlay.querySelector('#maintenance-budget-val')!.textContent = money(this.budget());
  }

  /** Takes the last plan off the panel and shows the spinner until there is a new one. */
  private clearPlan(): void {
    this.overlay.querySelectorAll('[data-cost], [data-detail]').forEach(el => { el.textContent = ''; });
    this.hint.textContent = '';
    this.buildButton.textContent = 'Build';
    this.setLoading(true);
  }

  private setLoading(loading: boolean): void {
    this.overlay.querySelector('.town-planner')!.classList.toggle('is-loading', loading);
  }

  private cancelSurvey(): void {
    if (this.surveyTimer) clearTimeout(this.surveyTimer);
    this.surveyTimer = null;
    cancelAnimationFrame(this.surveyFrame);
  }

  /** Plans after the next paint, since a big city takes a noticeable moment. */
  private survey(delay = 0): void {
    this.buildButton.disabled = true;
    this.stats.textContent = 'Surveying the city…';
    this.cancelSurvey();
    const plan = () => {
      this.surveyTimer = null;
      if (!this.city) return;
      this.suppliers ??= this.findSuppliers();
      const categories = [...this.selected];
      const { modernize, suppliers: waterSuppliers } = this;
      const result = planMaintenance(this.city, { categories, modernize, waterSuppliers, budget: this.budget() });
      const fullCost = result.limitedByBudget
        ? planMaintenance(this.city, { categories, modernize, waterSuppliers, budget: Infinity }).cost
        : result.cost;
      this.render(result, fullCost);
    };
    // Two frames, so the spinner is on screen and turning before the planning blocks the page.
    this.surveyTimer = setTimeout(() => {
      this.surveyFrame = requestAnimationFrame(() => {
        this.surveyFrame = requestAnimationFrame(() => { this.surveyTimer = setTimeout(plan); });
      });
    }, delay);
  }

  private render(plan: MaintenancePlan, fullCost: number): void {
    this.setLoading(false);
    for (const category of MAINTENANCE_CATEGORIES) {
      const on = this.selected.has(category);
      const actions = plan.actions.filter(a => a.category === category);
      const cost = actions.reduce((sum, a) => sum + a.cost, 0);
      const note = plan.notes[category];
      this.overlay.querySelector(`[data-cost="${category}"]`)!.textContent = actions.length ? money(cost) : '';
      const idle = plan.limitedByBudget ? 'No work within this budget' : 'Nothing needed';
      this.overlay.querySelector(`[data-detail="${category}"]`)!.textContent = !on ? CATEGORY_META[category].about ?? ''
        : [actions.length ? describe(actions) : note ? '' : idle, note].filter(Boolean).join('. ');
    }
    this.draw(plan);

    const any = plan.actions.length > 0;
    this.stats.textContent = any
      ? `Cost ${money(plan.cost)} · Income ${formatYearly(plan.incomeBefore)} → ${formatYearly(plan.incomeAfter)}`
      : plan.limitedByBudget ? 'This budget is too small for any of the work'
        : Object.keys(plan.notes).length ? 'No work can be done right now' : 'The city has everything it needs';
    const hints: string[] = [];
    if (plan.limitedByBudget) hints.push(`Doing everything would cost about ${money(fullCost)}. Utilities come first.`);
    if (any && plan.incomeAfter < 0 && plan.incomeAfter < plan.incomeBefore) {
      hints.push('Upkeep will leave the city losing money each year.');
    }
    if (plan.refund) hints.push(`Replaced plants will refund ${money(plan.refund)}.`);
    if (plan.clearedLots) hints.push(`Uses ${plan.clearedLots} empty zoned ${plan.clearedLots === 1 ? 'lot' : 'lots'}.`);
    this.hint.textContent = hints.join(' ');
    this.hint.classList.toggle('maintenance-warning', plan.limitedByBudget || (any && plan.incomeAfter < 0));
    this.buildButton.disabled = !any;
    this.buildButton.textContent = any ? `Build for ${money(plan.cost)}` : 'Build';
  }

  private draw(plan: MaintenancePlan): void {
    const city = this.city!;
    const ctx = this.canvas.getContext('2d')!;
    city.grid.forEach((column, x) => column.forEach((cell, z) => {
      ctx.fillStyle = cell.terrain === 'water' ? '#2f5568' : cell.terrain === 'steep' ? '#4d4636' : '#4a523f';
      ctx.fillRect(x * SCALE, z * SCALE, SCALE, SCALE);
    }));
    for (const b of city.buildings) {
      if (isUtilityConduit(b.type)) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
      ctx.fillStyle = isRoad(b.type) ? '#22252a' : isZone(b.type) ? '#6d7862' : '#8d929a';
      ctx.fillRect(b.position.x * SCALE, b.position.z * SCALE, w * SCALE, d * SCALE);
    }
    const byId = new Map(city.buildings.map(b => [b.id, b]));
    for (const action of plan.actions) {
      ctx.fillStyle = ctx.strokeStyle = CATEGORY_META[action.category].color;
      if (action.kind === 'place') {
        const { w, d } = getEffectiveSize(action.type);
        const { x, z } = action.position;
        if (!isUtilityConduit(action.type)) ctx.fillRect(x * SCALE, z * SCALE, w * SCALE, d * SCALE);
        else if (action.type === BuildingType.UTILITY_SEWAGE_PIPE) ctx.fillRect(x * SCALE + 3, z * SCALE + 3, 2, 2);
        else ctx.fillRect(x * SCALE, z * SCALE, 3, 3);
        continue;
      }
      // A deal shows as the pipe it comes through.
      if (action.kind === 'import') continue;
      const b = byId.get(action.buildingId);
      if (!b) continue;
      const { w, d } = getEffectiveSize(b.type, b.orientation, b.farm);
      if (action.kind === 'densify') {
        ctx.fillRect(b.position.x * SCALE, b.position.z * SCALE, w * SCALE, d * SCALE);
        continue;
      }
      ctx.lineWidth = 2;
      ctx.strokeRect(b.position.x * SCALE + 1, b.position.z * SCALE + 1, w * SCALE - 2, d * SCALE - 2);
      if (action.kind !== 'retire') continue;
      // Crossed out: it comes down.
      ctx.beginPath();
      ctx.moveTo(b.position.x * SCALE + 1, b.position.z * SCALE + 1);
      ctx.lineTo((b.position.x + w) * SCALE - 1, (b.position.z + d) * SCALE - 1);
      ctx.stroke();
    }
  }

  /** Closes first and builds after the next paint, since the work blocks the page in a big city. */
  private async build(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const categories = [...this.selected];
    const budget = this.budget();
    const { modernize } = this;
    this.hide();
    await new Promise(resolve => setTimeout(resolve, 30));
    try {
      await this.onBuild(categories, budget, modernize);
    } finally {
      this.busy = false;
    }
  }
}
