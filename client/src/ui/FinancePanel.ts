import type { CityState, CommuteLink, LaborStats, Loan, TaxRates } from '@cityzen/shared';
import {
  BuildingType,
  calculateTaxCompliance,
  evaluateMilestones,
  LOAN_TERMS,
  LOAN_MIN_AMOUNT,
  LOAN_AMOUNT_STEP,
  MAX_ACTIVE_LOANS,
  BUDGET_YEAR_TICKS,
  formatMoney,
  formatYearly,
  MIN_TAX_RATE,
  MAX_TAX_RATE,
  TAX_RATE_STEP,
  TAX_COMFORT_RATE,
  TAX_LAFFER_THRESHOLD,
} from '@cityzen/shared';
import { MODERN_BUILDING_ICONS, MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';
import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';

import { FinanceCalculator } from './financeCalculator.js';
import type { FinanceSnapshot, FinanceQuote } from './financeCalculation.js';

/** The build menu's own pictures, so each line of the budget looks like what it pays for. */
const ICONS = {
  treasury: SECONDARY_ART_ICONS.finance,
  cashflow: SECONDARY_ART_ICONS.history,
  credit: MODERN_BUILDING_ICONS[BuildingType.GOV_COURTHOUSE],
  charter: MODERN_SERVICE_ICONS.government,
  residential: MODERN_BUILDING_ICONS[BuildingType.ZONE_RESIDENTIAL],
  commercial: MODERN_BUILDING_ICONS[BuildingType.ZONE_COMMERCIAL],
  industrial: MODERN_BUILDING_ICONS[BuildingType.ZONE_INDUSTRIAL],
  agriculture: MODERN_BUILDING_ICONS[BuildingType.ZONE_AGRICULTURE],
  tourism: MODERN_SERVICE_ICONS.tourism,
  energy: MODERN_SERVICE_ICONS.energy,
  aid: MODERN_BUILDING_ICONS[BuildingType.GOV_PARLIAMENT],
  grant: MODERN_BUILDING_ICONS[BuildingType.GOV_MONUMENT],
  contracts: MODERN_BUILDING_ICONS[BuildingType.UTILITY_POWER_LINE],
  safety: MODERN_SERVICE_ICONS.police,
  civic: MODERN_SERVICE_ICONS.health,
  roads: MODERN_CATEGORY_ICONS.Roads,
  services: MODERN_CATEGORY_ICONS.Services,
  water: MODERN_SERVICE_ICONS.water,
  airport: MODERN_BUILDING_ICONS[BuildingType.TRANS_AIRPORT],
} as const;
type IconName = keyof typeof ICONS;

interface LedgerLine {
  icon: IconName;
  label: string;
  /** Money per tick, always positive. */
  amount: number;
}

interface PeopleLine {
  label: string;
  people: number;
  /** Shown in place of the plain count. */
  text?: string;
  color: string;
  warn?: boolean;
}

const LOCAL_COLOR = '#7fc98f';
const VACANT_COLOR = '#66786d';
const JOBLESS_COLOR = '#ef8a80';
const COMMUTE_COLORS = ['#74b4e8', '#e9b872', '#b99ae6', '#6fd0c5'];

export interface FinancePanelCallbacks {
  onTaxRateChange: (rate: number) => void;
  onTaxRatesChange?: (rates: Partial<TaxRates>) => void;
  onTakeLoan: (amount: number, termDays: number) => Promise<{ success: boolean; error?: string }>;
  onRepayLoan: (loanId: string) => Promise<{ success: boolean; error?: string }>;
}

type SectorKey = keyof TaxRates;
type CadenceMode = 'tick' | 'year';

function money(value: number): string {
  return formatMoney(value);
}

function signedMoney(value: number): string {
  return `${value < 0 ? '' : '+'}${formatMoney(value)}`;
}

/** 0.0276 → "2.76%" */
const percent = (rate: number): string => `${Number((rate * 100).toFixed(2))}%`;

function describeTaxPolicy(rate: number): { text: string; cls: string } {
  if (rate < TAX_COMFORT_RATE) {
    return { text: 'Incentive', cls: 'finance-tag-boost' };
  }
  if (rate <= TAX_COMFORT_RATE + 1) {
    return { text: 'Neutral', cls: 'finance-tag-neutral' };
  }
  if (rate > TAX_LAFFER_THRESHOLD) {
    const eff = Math.round(calculateTaxCompliance(rate) * 100);
    return { text: `${eff}% coll.`, cls: 'finance-tag-warn' };
  }
  return { text: 'Drag', cls: 'finance-tag-drag' };
}

export class FinancePanel {
  private overlay: HTMLDivElement;
  private ratingBadgeEl!: HTMLSpanElement;
  private cadenceBtns: HTMLButtonElement[] = [];
  private milestoneEl!: HTMLDivElement;

  // Tax controls
  private modeToggleBtn!: HTMLButtonElement;
  private unifiedBox!: HTMLDivElement;
  private sectorBox!: HTMLDivElement;
  private unifiedSlider!: HTMLInputElement;
  private unifiedRateEl!: HTMLSpanElement;
  private unifiedTagEl!: HTMLSpanElement;
  private sectorSliders!: Record<SectorKey, HTMLInputElement>;
  private sectorRateEls!: Record<SectorKey, HTMLSpanElement>;
  private sectorTagEls!: Record<SectorKey, HTMLSpanElement>;
  private perSectorMode = false;

  private treasuryEl!: HTMLDivElement;
  private netEl!: HTMLDivElement;
  private debtEl!: HTMLDivElement;
  private netNoteEl!: HTMLDivElement;
  private revenueEl!: HTMLElement;
  private expensesEl!: HTMLElement;
  private jobsEl!: HTMLDivElement;
  /** Pictures are kept between updates: a new <img> every tick would flicker. */
  private readonly icons = new Map<string, HTMLImageElement>();
  private loansEl!: HTMLDivElement;
  private amountSlider!: HTMLInputElement;
  private amountLabel!: HTMLSpanElement;
  private termBtns: HTMLButtonElement[] = [];
  private quoteEl!: HTMLDivElement;
  private takeBtn!: HTMLButtonElement;
  private statusEl!: HTMLDivElement;
  private creditEl!: HTMLDivElement;

  private callbacks: FinancePanelCallbacks | null;
  private state: CityState | null = null;
  private cadence: CadenceMode = 'year';
  private selectedTermDays: number = LOAN_TERMS[1].days;
  private busy = false;
  private visible = false;
  private calculator: FinanceCalculator | null = null;
  private snapshot: FinanceSnapshot | null = null;
  private offer: FinanceQuote | null = null;
  private calculating = false;
  private modeTown: string | null = null;
  private scopeEl!: HTMLElement;
  private liveEl!: HTMLElement;
  private retryBtn!: HTMLButtonElement;
  private transactionStatus: { text: string; error: boolean } | null = null;
  private readonly rows = new WeakMap<HTMLElement, Map<string, HTMLElement>>();
  private readonly headers = new WeakMap<HTMLElement, HTMLElement>();
  private readonly peopleCards = new Map<string, HTMLElement>();
  private readonly loanItems = new Map<string, HTMLElement>();

  constructor(parent: HTMLElement, callbacks?: FinancePanelCallbacks) {
    this.callbacks = callbacks ?? null;
    this.overlay = document.createElement('div');
    this.overlay.className = 'finance-overlay';
    this.overlay.style.display = 'none';
    parent.appendChild(this.overlay);
    this.render();

    this.overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.hide();
      event.stopPropagation();
    });
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });
  }

  private render(): void {
    const panel = document.createElement('div');
    panel.className = 'finance-panel finance-game';
    panel.tabIndex = -1;
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'City Finances');

    const headerRow = document.createElement('div');
    headerRow.className = 'finance-header-row';
    const header = document.createElement('h2');
    header.textContent = 'City Finances';
    const words = document.createElement('div');
    words.className = 'finance-heading';
    const eyebrow = document.createElement('span');
    eyebrow.className = 'finance-eyebrow';
    eyebrow.textContent = 'Civic ambition. Actual invoices.';
    const subtitle = document.createElement('p');
    subtitle.textContent = 'Big plans meet the part where someone pays.';
    words.append(eyebrow, header, subtitle);

    const cadenceWrap = document.createElement('div');
    cadenceWrap.className = 'finance-cadence-toggle';
    for (const [mode, label] of [['tick', 'Per tick'], ['year', 'Per year']] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'finance-cadence-btn';
      btn.dataset.mode = mode;
      btn.textContent = label;
      btn.title = 'Each game day settles one year of the city budget';
      btn.addEventListener('click', () => {
        this.cadence = mode;
        this.syncCadenceButtons();
        if (this.snapshot) this.renderSnapshot(this.snapshot);
      });
      cadenceWrap.appendChild(btn);
      this.cadenceBtns.push(btn);
    }
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'finance-close';
    closeX.textContent = '×';
    closeX.setAttribute('aria-label', 'Close City Finances');
    closeX.addEventListener('click', () => this.hide());
    headerRow.append(this.icon('treasury', 'finance-heading'), words, cadenceWrap, closeX);
    panel.appendChild(headerRow);
    this.syncCadenceButtons();

    // Headline figures
    const summary = document.createElement('div');
    summary.className = 'finance-summary';
    const treasury = this.createTile('treasury', 'Treasury');
    this.treasuryEl = treasury.value;
    this.debtEl = treasury.note;
    const net = this.createTile('cashflow', 'Net cashflow');
    this.netEl = net.value;
    this.netNoteEl = net.note;
    const credit = this.createTile('credit', 'Credit rating');
    this.ratingBadgeEl = document.createElement('span');
    this.ratingBadgeEl.title = 'Municipal Credit Rating (affects loan interest rates)';
    credit.value.appendChild(this.ratingBadgeEl);
    this.creditEl = credit.note;
    const charter = this.createTile('charter', 'City charter');
    this.milestoneEl = charter.body;
    summary.append(treasury.tile, net.tile, credit.tile, charter.tile);
    panel.appendChild(summary);
    const bodyHeader = document.createElement('div');
    bodyHeader.className = 'finance-body-heading';
    this.scopeEl = document.createElement('span');
    this.liveEl = document.createElement('span');
    this.liveEl.setAttribute('role', 'status');
    this.liveEl.textContent = 'Opening the books…';
    this.retryBtn = document.createElement('button');
    this.retryBtn.className = 'finance-mode-btn';
    this.retryBtn.textContent = 'Retry';
    this.retryBtn.hidden = true;
    this.retryBtn.addEventListener('click', () => { if (this.state) this.update(this.state); });
    bodyHeader.append(this.scopeEl, this.liveEl, this.retryBtn);
    panel.appendChild(bodyHeader);

    // The budget and jobs on the left, the controls on the right
    const columns = document.createElement('div');
    columns.className = 'finance-columns';
    this.revenueEl = document.createElement('section');
    this.revenueEl.className = 'finance-card';
    this.expensesEl = document.createElement('section');
    this.expensesEl.className = 'finance-card';
    this.jobsEl = document.createElement('div');
    this.jobsEl.className = 'finance-jobs';
    const ledger = document.createElement('div');
    ledger.className = 'finance-ledger';
    ledger.append(this.revenueEl, this.expensesEl, this.jobsEl);
    const controls = document.createElement('div');
    controls.className = 'finance-controls';
    controls.append(this.renderTaxControls(), this.renderLoanSection());
    columns.append(ledger, controls);
    panel.appendChild(columns);

    // Only on small screens, where the header scrolls out of reach
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'menu-btn finance-close-footer';
    closeBtn.textContent = 'Back to town';
    closeBtn.addEventListener('click', () => this.hide());
    const footer = document.createElement('footer');
    footer.className = 'finance-footer';
    const note = document.createElement('p');
    note.textContent = 'One game day settles one budget year. The paperwork never sleeps.';
    footer.append(note, closeBtn);
    panel.appendChild(footer);

    this.overlay.appendChild(panel);
  }

  private createTile(icon: IconName, title: string) {
    const tile = document.createElement('div');
    tile.className = 'finance-tile';
    const body = document.createElement('div');
    body.className = 'finance-tile-body';
    const label = document.createElement('div');
    label.className = 'finance-tile-label';
    label.textContent = title;
    const value = document.createElement('div');
    value.className = 'finance-tile-value';
    const note = document.createElement('div');
    note.className = 'finance-tile-note';
    body.append(label, value, note);
    tile.append(this.icon(icon, `tile-${icon}`), body);
    return { tile, body, value, note };
  }

  /** The picture for one place in the panel, made once and moved on later updates. */
  private icon(name: IconName, slot: string): HTMLImageElement {
    let img = this.icons.get(slot);
    if (!img) {
      img = document.createElement('img');
      img.className = 'finance-icon';
      img.alt = '';
      img.draggable = false;
      img.src = ICONS[name] ?? '';
      this.icons.set(slot, img);
    }
    return img;
  }

  private syncCadenceButtons(): void {
    for (const btn of this.cadenceBtns) {
      btn.classList.toggle('active', btn.dataset.mode === this.cadence);
      btn.setAttribute('aria-pressed', String(btn.dataset.mode === this.cadence));
    }
  }

  private renderTaxControls(): HTMLDivElement {
    const controls = document.createElement('div');
    controls.className = 'finance-card finance-tax-controls';

    const topRow = document.createElement('div');
    topRow.className = 'finance-tax-header';
    const title = document.createElement('h3');
    title.textContent = 'Tax policy';
    this.modeToggleBtn = document.createElement('button');
    this.modeToggleBtn.type = 'button';
    this.modeToggleBtn.className = 'finance-mode-btn';
    this.modeToggleBtn.textContent = 'Per sector';
    this.modeToggleBtn.addEventListener('click', () => {
      this.perSectorMode = !this.perSectorMode;
      this.syncTaxModeUI();
    });
    topRow.append(title, this.modeToggleBtn);
    controls.appendChild(topRow);

    // Unified single slider
    this.unifiedBox = document.createElement('div');
    this.unifiedBox.innerHTML = `
      <label class="finance-row" for="tax-slider">
        <span class="finance-label">All sectors</span>
        <span class="finance-tax-val-wrap">
          <span class="finance-tax-tag" id="finance-tax-tag"></span>
          <span class="finance-value" id="finance-tax-rate"></span>
        </span>
      </label>
      <input type="range" id="tax-slider" class="finance-loan-slider"
        min="${MIN_TAX_RATE}" max="${MAX_TAX_RATE}" step="${TAX_RATE_STEP}" />
    `;
    this.unifiedRateEl = this.unifiedBox.querySelector('#finance-tax-rate')!;
    this.unifiedTagEl = this.unifiedBox.querySelector('#finance-tax-tag')!;
    this.unifiedSlider = this.unifiedBox.querySelector('#tax-slider')!;
    this.unifiedSlider.addEventListener('input', () => {
      const val = this.unifiedSlider.valueAsNumber;
      this.unifiedRateEl.textContent = `${val}%`;
      this.applyTag(this.unifiedTagEl, val);
      this.fillRange(this.unifiedSlider);
    });
    this.unifiedSlider.addEventListener('change', () => {
      this.callbacks?.onTaxRateChange(this.unifiedSlider.valueAsNumber);
    });
    this.unifiedBox.className = 'finance-tax-unified';
    const aside = document.createElement('p');
    aside.className = 'finance-tax-aside';
    aside.textContent = 'One rate for everyone. Equal opportunity grumbling.';
    this.unifiedBox.append(aside);
    const workbench = document.createElement('div');
    workbench.className = 'finance-tax-workbench';
    workbench.appendChild(this.unifiedBox);
    controls.appendChild(workbench);

    // Per-sector sliders (R / C / I)
    this.sectorBox = document.createElement('div');
    this.sectorBox.className = 'finance-sector-grid';
    this.sectorSliders = {} as Record<SectorKey, HTMLInputElement>;
    this.sectorRateEls = {} as Record<SectorKey, HTMLSpanElement>;
    this.sectorTagEls = {} as Record<SectorKey, HTMLSpanElement>;

    const sectors: Array<{ key: SectorKey; label: string; color: string }> = [
      { key: 'residential', label: 'Residential', color: '#66BB6A' },
      { key: 'commercial', label: 'Commercial', color: '#42A5F5' },
      { key: 'industrial', label: 'Industrial', color: '#FFA726' },
    ];
    for (const s of sectors) {
      const wrap = document.createElement('div');
      wrap.className = 'finance-sector-row';
      wrap.innerHTML = `
        <label class="finance-row" for="tax-slider-${s.key}">
          <span class="finance-sector-label">
            ${s.label}
          </span>
          <span class="finance-tax-val-wrap">
            <span class="finance-tax-tag" id="finance-tax-tag-${s.key}"></span>
            <span class="finance-value" id="finance-tax-rate-${s.key}"></span>
          </span>
        </label>
        <input type="range" id="tax-slider-${s.key}" class="finance-loan-slider"
          style="accent-color:${s.color}"
          min="${MIN_TAX_RATE}" max="${MAX_TAX_RATE}" step="${TAX_RATE_STEP}" />
      `;
      wrap.querySelector('.finance-sector-label')!.prepend(this.icon(s.key, `tax-${s.key}`));
      const slider = wrap.querySelector<HTMLInputElement>(`#tax-slider-${s.key}`)!;
      const rateEl = wrap.querySelector<HTMLSpanElement>(`#finance-tax-rate-${s.key}`)!;
      const tagEl = wrap.querySelector<HTMLSpanElement>(`#finance-tax-tag-${s.key}`)!;
      slider.addEventListener('input', () => {
        const val = slider.valueAsNumber;
        rateEl.textContent = `${val}%`;
        this.applyTag(tagEl, val);
        this.fillRange(slider);
      });
      slider.addEventListener('change', () => {
        const val = slider.valueAsNumber;
        if (this.callbacks?.onTaxRatesChange) {
          this.callbacks.onTaxRatesChange({ [s.key]: val });
        } else {
          this.callbacks?.onTaxRateChange(val);
        }
      });
      this.sectorSliders[s.key] = slider;
      this.sectorRateEls[s.key] = rateEl;
      this.sectorTagEls[s.key] = tagEl;
      this.sectorBox.appendChild(wrap);
    }
    workbench.appendChild(this.sectorBox);

    const hint = document.createElement('p');
    hint.id = 'finance-tax-hint';
    hint.className = 'finance-hint';
    hint.textContent = `Under ${TAX_COMFORT_RATE}% boosts demand; above ${TAX_LAFFER_THRESHOLD}% triggers tax evasion. One game day settles one year of the budget.`;
    controls.appendChild(hint);
    for (const slider of [this.unifiedSlider, ...Object.values(this.sectorSliders)]) {
      slider.addEventListener('blur', () => { if (this.snapshot) this.syncTaxSliders(this.snapshot); });
    }

    this.syncTaxModeUI();
    return controls;
  }

  private applyTag(el: HTMLSpanElement, rate: number): void {
    const info = describeTaxPolicy(rate);
    el.textContent = info.text;
    el.className = `finance-tax-tag ${info.cls}`;
  }

  private syncTaxModeUI(): void {
    this.unifiedBox.style.display = this.perSectorMode ? 'none' : 'block';
    this.sectorBox.style.display = this.perSectorMode ? 'flex' : 'none';
    this.modeToggleBtn.textContent = this.perSectorMode ? 'Unified' : 'Per sector';
    this.modeToggleBtn.setAttribute('aria-pressed', String(this.perSectorMode));
  }

  private renderLoanSection(): HTMLDivElement {
    const section = document.createElement('div');
    section.className = 'finance-card finance-loans';

    const title = document.createElement('h3');
    title.textContent = 'A little borrowed ambition';
    const loanNote = document.createElement('p');
    loanNote.className = 'finance-hint';
    loanNote.textContent = 'Bonds & loans. Future you gets the invoice.';
    section.append(title, loanNote);

    this.loansEl = document.createElement('div');
    this.loansEl.className = 'finance-loan-list';
    section.appendChild(this.loansEl);

    const form = document.createElement('div');
    form.className = 'finance-loan-form';

    const amountRow = document.createElement('div');
    amountRow.className = 'finance-row';
    const amountTitle = document.createElement('span');
    amountTitle.className = 'finance-label';
    amountTitle.textContent = 'Borrow';
    this.amountLabel = document.createElement('span');
    this.amountLabel.className = 'finance-value';
    amountRow.append(amountTitle, this.amountLabel);
    form.appendChild(amountRow);

    this.amountSlider = document.createElement('input');
    this.amountSlider.type = 'range';
    this.amountSlider.className = 'finance-loan-slider';
    this.amountSlider.min = String(LOAN_MIN_AMOUNT);
    this.amountSlider.step = String(LOAN_AMOUNT_STEP);
    this.amountSlider.max = String(LOAN_MIN_AMOUNT);
    this.amountSlider.value = String(LOAN_MIN_AMOUNT);
    this.amountSlider.setAttribute('aria-label', 'Loan amount');
    this.amountSlider.addEventListener('input', () => this.refreshQuote(true));
    this.amountSlider.addEventListener('blur', () => { if (this.offer) this.renderQuote(this.offer); });
    form.appendChild(this.amountSlider);

    const termRow = document.createElement('div');
    termRow.className = 'finance-loan-terms';
    for (const term of LOAN_TERMS) {
      const btn = document.createElement('button');
      btn.className = 'finance-term-btn';
      btn.dataset.days = String(term.days);
      const days = document.createElement('span');
      days.className = 'finance-term-days';
      days.textContent = `${term.days} yr`;
      const rate = document.createElement('span');
      rate.className = 'finance-term-rate';
      rate.textContent = percent(term.interestRate);
      btn.append(days, rate);
      btn.addEventListener('click', () => {
        this.selectedTermDays = term.days;
        this.refreshQuote(true);
      });
      termRow.appendChild(btn);
      this.termBtns.push(btn);
    }
    form.appendChild(termRow);

    this.quoteEl = document.createElement('div');
    this.quoteEl.className = 'finance-loan-quote';
    form.appendChild(this.quoteEl);

    this.takeBtn = document.createElement('button');
    this.takeBtn.className = 'menu-btn finance-loan-take';
    this.takeBtn.addEventListener('click', () => this.takeLoan());
    form.appendChild(this.takeBtn);

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'finance-loan-status';
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.setAttribute('aria-live', 'polite');
    form.appendChild(this.statusEl);

    section.appendChild(form);
    return section;
  }

  update(state: CityState): void {
    const changedTown = this.state?.id !== state.id;
    this.state = state;
    if (changedTown) {
      this.calculator?.dispose();
      this.calculator = null;
      this.snapshot = null;
      this.offer = null;
      this.transactionStatus = null;
      this.modeTown = null;
      this.amountSlider.value = String(LOAN_MIN_AMOUNT);
      this.scopeEl.textContent = `${state.name} · The town ledger`;
      this.takeBtn.disabled = true;
    }
    if (!this.visible) return;
    this.requestCalculation();
  }

  private requestCalculation(): void {
    if (!this.state || !this.visible) return;
    if (document.activeElement === this.retryBtn) this.overlay.querySelector<HTMLElement>('.finance-panel')!.focus({ preventScroll: true });
    this.retryBtn.hidden = true;
    try {
      this.calculator ??= new FinanceCalculator({
        snapshot: data => { this.snapshot = data; this.renderSnapshot(data); },
        quote: data => this.renderQuote(data),
        busy: value => {
          this.calculating = value;
          this.liveEl.textContent = value ? 'Balancing the books…' : 'Books up to date';
          this.liveEl.classList.toggle('is-updating', value);
          this.takeBtn.disabled = value || this.busy || !this.offer?.check.valid || !this.callbacks;
        },
        error: () => {
          this.calculator = null;
          this.offer = null;
          this.takeBtn.disabled = true;
          this.liveEl.textContent = 'The ledger hit a snag';
          this.retryBtn.hidden = false;
        },
      });
      this.calculator.update(this.state, this.amountSlider.valueAsNumber, this.selectedTermDays);
    } catch {
      this.calculator?.dispose();
      this.calculator = null;
      this.calculating = false;
      this.liveEl.textContent = 'The ledger hit a snag';
      this.retryBtn.hidden = false;
      this.takeBtn.disabled = true;
    }
  }

  private syncTaxSliders(data: FinanceSnapshot): void {
    if (this.modeTown !== data.cityId) {
      this.modeTown = data.cityId;
      this.perSectorMode = data.rates.residential !== data.rates.commercial || data.rates.commercial !== data.rates.industrial;
      this.syncTaxModeUI();
    }
    if (document.activeElement !== this.unifiedSlider && !this.unifiedSlider.matches(':active')) {
      this.unifiedSlider.value = String(data.taxRate);
      this.unifiedRateEl.textContent = `${data.taxRate}%`;
      this.applyTag(this.unifiedTagEl, data.taxRate);
      this.fillRange(this.unifiedSlider);
    }
    for (const key of ['residential', 'commercial', 'industrial'] as const) {
      const slider = this.sectorSliders[key];
      if (document.activeElement === slider || slider.matches(':active')) continue;
      slider.value = String(data.rates[key]);
      this.sectorRateEls[key].textContent = `${data.rates[key]}%`;
      this.applyTag(this.sectorTagEls[key], data.rates[key]);
      this.fillRange(slider);
    }
  }

  private fillRange(slider: HTMLInputElement): void {
    const span = Number(slider.max) - Number(slider.min);
    slider.style.setProperty('--range-fill', `${span > 0 ? (slider.valueAsNumber - Number(slider.min)) / span * 100 : 0}%`);
  }

  private renderSnapshot(data: FinanceSnapshot): void {
    const { taxes, expenses, labor, loanPayments, credit, debt } = data;
    this.scopeEl.textContent = `${data.name} · The town ledger`;
    this.ratingBadgeEl.textContent = credit.rating;
    this.ratingBadgeEl.className = `finance-rating-badge rating-${credit.rating.toLowerCase()}`;
    this.renderMilestoneCard(data.population, data.claimed);
    this.syncTaxSliders(data);
    // Scale revenue/expense figures by cadence (per tick, or per budget year)
    const mult = this.cadence === 'year' ? BUDGET_YEAR_TICKS : 1;
    const unitLabel = this.cadence === 'year' ? 'per year' : 'per tick';
    // Contract income is reported net of shortfall penalties; show the two apart.
    const { contractPenalties, exportIncome, waterBought } = data;
    const totalOutflow = expenses.total + loanPayments + contractPenalties + waterBought;
    const totalRevenue = taxes.total + exportIncome;
    const net = totalRevenue - totalOutflow;

    this.treasuryEl.textContent = money(data.money);
    this.treasuryEl.classList.toggle('finance-negative', data.money < 0);
    this.debtEl.textContent = debt > 0 ? `${money(debt)} owed on loans` : 'No debt';
    this.netEl.textContent = signedMoney(net * mult);
    this.netEl.classList.toggle('finance-positive', net >= 0);
    this.netEl.classList.toggle('finance-negative', net < 0);
    this.netNoteEl.textContent = unitLabel;

    const revenue: LedgerLine[] = [
      { icon: 'residential', label: 'Residential tax', amount: taxes.residents },
      { icon: 'commercial', label: 'Commercial tax', amount: taxes.commercial },
      { icon: 'industrial', label: 'Industrial tax', amount: taxes.industrial },
    ];
    if (data.hasFarms) {
      revenue.push({ icon: 'agriculture', label: 'Agriculture tax', amount: taxes.agriculture });
    }
    const { buyers } = data;
    const extraRevenue: LedgerLine[] = [
      { icon: 'tourism', label: 'Tourist spending tax', amount: taxes.tourists },
      { icon: 'energy', label: 'Utility bills', amount: taxes.utilityBills },
      { icon: 'aid', label: 'State & federal aid', amount: taxes.aid },
      { icon: 'grant', label: 'Small-town grant', amount: taxes.subsidy },
      { icon: 'contracts', label: `Supply contracts (${buyers.join(', ')})`, amount: exportIncome },
    ];
    revenue.push(...extraRevenue.filter(line => line.amount > 0));
    this.renderLedger(this.revenueEl, 'Revenue', revenue, totalRevenue, mult, 'positive');

    const { sellers } = data;
    const spending: LedgerLine[] = [
      { icon: 'energy', label: 'Power, water & sewage', amount: expenses.utilities },
      { icon: 'safety', label: 'Police & fire', amount: expenses.safety },
      { icon: 'civic', label: 'Civic, health & education', amount: expenses.civic },
      { icon: 'roads', label: 'Roads & transit', amount: expenses.roads },
      { icon: 'services', label: 'Admin, courts & welfare', amount: expenses.zones },
      { icon: 'water', label: `Water bought (${sellers})`, amount: waterBought },
      { icon: 'contracts', label: 'Contract shortfall penalties', amount: contractPenalties },
      { icon: 'credit', label: 'Loan repayments', amount: loanPayments },
    ];
    this.renderLedger(this.expensesEl, 'Expenses', spending.filter(line => line.amount > 0), totalOutflow, mult, 'negative');

    this.renderCommuting(labor, data.commuting);

    this.renderLoans(data.loans, data.money);
  }

  /** One side of the budget: its total, then each line with its share of that total. */
  private renderLedger(
    card: HTMLElement, title: string, lines: LedgerLine[], total: number, mult: number, tone: 'positive' | 'negative',
  ): void {
    const show = (amount: number): string => tone === 'positive' ? signedMoney(amount * mult) : `−${money(amount * mult)}`;
    this.syncHeader(card, title, show(total), tone);
    this.syncRows(card, lines.map(line => ({
      key: line.icon, icon: line.icon, label: line.label, value: show(line.amount),
      share: total > 0 ? Math.max(0, Math.min(100, line.amount / total * 100)) : 0, tone,
    })));
  }

  private syncHeader(card: HTMLElement, title: string, total: string, tone?: 'positive' | 'negative'): HTMLElement {
    let header = this.headers.get(card);
    if (!header) {
      header = this.createCardHeader(title, total, tone);
      this.headers.set(card, header);
      card.prepend(header);
    }
    this.text(header.querySelector('h3')!, title);
    const value = header.querySelector('.finance-card-total')!;
    this.text(value, total);
    value.className = tone ? `finance-card-total finance-${tone}` : 'finance-card-total';
    return header;
  }

  private text(el: Element, value: string): void {
    if (el.textContent !== value) el.textContent = value;
  }

  /** Patch numeric values in place; preserve icons, focus, and each card's scroll position. */
  private syncRows(card: HTMLElement, lines: Array<{ key: string; label: string; value: string; icon?: IconName; share?: number; tone?: 'positive' | 'negative'; dot?: string }>): void {
    let rows = this.rows.get(card);
    if (!rows) { rows = new Map(); this.rows.set(card, rows); }
    const keys = new Set(lines.map(line => line.key));
    for (const [key, row] of rows) if (!keys.has(key)) { row.remove(); rows.delete(key); }
    const marker = card.querySelector('.finance-people-bar') ?? this.headers.get(card);
    let cursor = marker ? marker.nextElementSibling : card.firstElementChild;
    for (const line of lines) {
      let row = rows.get(line.key);
      if (!row) {
        row = this.createRow(line.label, line.value);
        rows.set(line.key, row);
        if (line.icon) { row.classList.add('finance-ledger-row'); row.prepend(this.icon(line.icon, `row-${line.key}-${card === this.revenueEl ? 'revenue' : 'expense'}`)); }
        if (line.dot) { const dot = document.createElement('span'); dot.className = 'finance-dot'; row.prepend(dot); }
        if (line.share !== undefined) {
          const track = document.createElement('div');
          track.className = `finance-share finance-share-${line.tone}`;
          track.appendChild(document.createElement('div'));
          row.appendChild(track);
        }
      }
      const label = row.querySelector<HTMLElement>('.finance-label')!;
      this.text(label, line.label);
      label.title = line.label;
      const value = row.querySelector<HTMLElement>('.finance-value')!;
      this.text(value, line.value);
      value.classList.toggle('finance-negative', line.tone === 'negative' && line.share === undefined);
      if (line.dot) row.querySelector<HTMLElement>('.finance-dot')!.style.background = line.dot;
      if (line.share !== undefined) row.querySelector<HTMLElement>('.finance-share > div')!.style.width = `${line.share}%`;
      if (row !== cursor) card.insertBefore(row, cursor);
      cursor = row.nextElementSibling;
    }
  }

  /** Where residents work, and where the people working here live. */
  private renderCommuting(labor: LaborStats, links: CommuteLink[]): void {
    const count = (value: number): string => Math.max(0, Math.round(value)).toLocaleString();
    const commuters = (label: string, color: string, people: number, byRail = 0, byAir = 0): PeopleLine[] => {
      if (people <= 0) return [];
      const ways = ([[byRail, 'by train'], [byAir, 'by plane']] as const).filter(([n]) => n > 0);
      const all = ways.find(([n]) => n >= people);
      return [{
        label: all ? `${label} (${all[1]})` : label,
        people,
        color,
        text: ways.length && !all
          ? `${count(people)} (${ways.map(([n, way]) => `${count(n)} ${way}`).join(', ')})` : undefined,
      }];
    };
    const linkColor = (index: number): string => COMMUTE_COLORS[index % COMMUTE_COLORS.length];
    const { workers, jobs, employed, employedLocally, commutersIn, commutersOut, commutersElsewhere } = labor;

    const residents: PeopleLine[] = [
      { label: 'Work in town', people: employedLocally, color: LOCAL_COLOR },
      ...links.flatMap((link, i) =>
        commuters(`Commute to ${link.cityName}`, linkColor(i), link.outgoing, link.outgoingByRail, link.outgoingByAir)),
    ];
    if (Math.round(commutersElsewhere) > 0) {
      residents.push({ label: 'Commute elsewhere', people: commutersElsewhere, color: '#a9b8c9' });
    }
    residents.push({
      label: 'Out of work',
      people: workers - employedLocally - commutersOut - commutersElsewhere,
      color: JOBLESS_COLOR,
      warn: labor.employmentRate < 0.87,
    });

    const staff: PeopleLine[] = [
      { label: 'Filled by residents', people: employedLocally, color: LOCAL_COLOR },
      ...links.flatMap((link, i) =>
        commuters(`Commute from ${link.cityName}`, linkColor(i), link.incoming, link.incomingByRail, link.incomingByAir)),
      { label: 'Vacant', people: jobs - employed, color: VACANT_COLOR },
    ];

    const cards = [
      this.createPeopleCard('residential', 'Resident workers', count(workers), residents, count),
      this.createPeopleCard('commercial', 'Jobs in town', count(jobs), staff, count),
    ];

    if (links.some(link => link.touristsIn || link.touristsOut)) {
      const visitors = links.reduce((sum, link) => sum + (link.touristsIn ?? 0), 0);
      const lines = links.flatMap((link, i): PeopleLine[] => [
        ...(link.touristsIn ? [{ label: `Visiting from ${link.cityName}`, people: link.touristsIn, color: linkColor(i) }] : []),
        ...(link.touristsOut ? [{ label: `Away in ${link.cityName}`, people: link.touristsOut, color: VACANT_COLOR }] : []),
      ]);
      cards.push(this.createPeopleCard('airport', 'Tourists by plane', `${count(visitors)} visiting`, lines, count));
    }

    if (commutersIn === 0 && commutersOut === 0) {
      let hint = this.peopleCards.get('hint');
      if (!hint) { hint = document.createElement('p'); hint.className = 'finance-hint finance-jobs-hint'; this.peopleCards.set('hint', hint); }
      hint.textContent = 'People commute to neighbouring towns whose roads meet at the border, by train to any town with a station on the same line, and by plane between any towns with airports.';
      cards.push(hint);
    }
    for (const node of [...this.jobsEl.children]) if (!cards.includes(node as HTMLElement)) node.remove();
    let cursor = this.jobsEl.firstElementChild;
    for (const card of cards) { if (card !== cursor) this.jobsEl.insertBefore(card, cursor); cursor = card.nextElementSibling; }
  }

  /** A total with a bar split between the groups that make it up. */
  private createPeopleCard(
    icon: IconName, title: string, total: string, lines: PeopleLine[], count: (value: number) => string,
  ): HTMLElement {
    let card = this.peopleCards.get(icon);
    if (!card) {
      card = document.createElement('section');
      card.className = 'finance-card finance-people-card';
      this.peopleCards.set(icon, card);
    }
    const header = this.syncHeader(card, title, total);
    if (!header.querySelector('img')) header.prepend(this.icon(icon, `people-${icon}`));
    let bar = card.querySelector<HTMLElement>('.finance-people-bar');
    if (!bar) { bar = document.createElement('div'); bar.className = 'finance-people-bar'; header.after(bar); }
    const parts = lines.filter(line => Math.round(line.people) > 0);
    while (bar.children.length > parts.length) bar.lastElementChild!.remove();
    parts.forEach((line, i) => {
      let part = bar!.children[i] as HTMLElement | undefined;
      if (!part) { part = document.createElement('div'); bar!.appendChild(part); }
      part.style.flexGrow = String(line.people);
      part.style.background = line.color;
    });
    this.syncRows(card, lines.map(line => ({ key: line.label, label: line.label, value: line.text ?? count(line.people), dot: line.color, tone: line.warn ? 'negative' : undefined })));
    return card;
  }

  private renderMilestoneCard(population: number, claimed: string[]): void {
    const next = evaluateMilestones(population, claimed).nextMilestone;
    const label = this.milestoneEl.querySelector('.finance-tile-label')!;
    const value = this.milestoneEl.querySelector('.finance-tile-value')!;
    const note = this.milestoneEl.querySelector('.finance-tile-note')!;
    let track = this.milestoneEl.querySelector<HTMLElement>('.finance-loan-track');
    if (!track) {
      track = document.createElement('div'); track.className = 'finance-loan-track';
      const fill = document.createElement('div'); fill.className = 'finance-loan-fill'; track.append(fill); note.before(track);
    }
    this.text(label, next ? `Next charter · +${money(next.grant)}` : 'City charter');
    this.text(value, next ? next.label.replace(/ Charter$/, '') : 'Metropolis');
    this.text(note, next ? `${Math.floor(population).toLocaleString()} / ${next.population.toLocaleString()} residents` : 'All charters earned');
    track.firstElementChild!.setAttribute('style', `width:${next ? Math.max(0, Math.min(100, population / next.population * 100)) : 100}%`);
  }

  private createCardHeader(title: string, total: string, tone?: 'positive' | 'negative'): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'finance-card-header';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const value = document.createElement('span');
    value.className = tone ? `finance-card-total finance-${tone}` : 'finance-card-total';
    value.textContent = total;
    el.append(heading, value);
    return el;
  }

  private createRow(label: string, value: string, colorClass?: string): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'finance-row';
    const labelEl = document.createElement('span');
    labelEl.className = 'finance-label';
    labelEl.textContent = label;
    labelEl.title = label;
    const valueEl = document.createElement('span');
    valueEl.className = 'finance-value';
    if (colorClass) valueEl.classList.add(`finance-${colorClass}`);
    valueEl.textContent = value;
    row.append(labelEl, valueEl);
    return row;
  }

  private renderLoans(loans: Loan[], treasury: number): void {
    const ids = new Set(loans.map(loan => loan.id));
    for (const [id, node] of this.loanItems) {
      if (!ids.has(id)) {
        const hadFocus = node.contains(document.activeElement);
        node.remove(); this.loanItems.delete(id);
        if (hadFocus) this.takeBtn.focus({ preventScroll: true });
      }
    }
    let empty = this.loansEl.querySelector<HTMLElement>('.finance-loan-empty');
    if (loans.length) empty?.remove();
    else if (!empty) {
      empty = document.createElement('div'); empty.className = 'finance-loan-empty';
      empty.textContent = 'No active loans. Future you sends their thanks.'; this.loansEl.append(empty);
    }
    for (const loan of loans) {
      let item = this.loanItems.get(loan.id);
      if (!item) {
        item = document.createElement('div'); item.className = 'finance-loan-item'; item.dataset.loanId = loan.id;
        item.innerHTML = '<div class="finance-loan-info"><div class="finance-loan-main"></div><div class="finance-loan-detail"></div><div class="finance-loan-track"><div class="finance-loan-fill"></div></div></div>';
        const repay = document.createElement('button'); repay.type = 'button'; repay.className = 'finance-loan-repay'; repay.textContent = 'Repay now';
        repay.addEventListener('click', () => void this.repayLoan(loan.id)); item.append(repay);
        this.loanItems.set(loan.id, item); this.loansEl.append(item);
      }
      this.text(item.querySelector('.finance-loan-main')!, `${money(loan.remaining)} left of ${money(loan.totalDue)}`);
      const years = Math.ceil(loan.remaining / loan.paymentPerTick / BUDGET_YEAR_TICKS);
      this.text(item.querySelector('.finance-loan-detail')!, `${formatYearly(loan.paymentPerTick)} · about ${years} year${years === 1 ? '' : 's'} left`);
      item.querySelector<HTMLElement>('.finance-loan-fill')!.style.width = `${Math.max(0, Math.min(100, (1 - loan.remaining / loan.totalDue) * 100))}%`;
      const repay = item.querySelector<HTMLButtonElement>('button')!;
      const canRepay = treasury >= loan.remaining;
      repay.disabled = !canRepay || this.busy || !this.callbacks;
      repay.title = canRepay ? `Pay the remaining ${money(loan.remaining)} from the treasury` : `Needs ${money(loan.remaining)} in the treasury`;
    }
  }

  /** A quote-only request reuses the worker's town copy; dragging never scans the town here. */
  private refreshQuote(clearStatus = false): void {
    if (!this.state || !this.visible || this.busy) return;
    if (clearStatus) this.transactionStatus = null;
    this.amountLabel.textContent = money(this.amountSlider.valueAsNumber);
    this.fillRange(this.amountSlider);
    this.takeBtn.disabled = true;
    for (const btn of this.termBtns) {
      const selected = Number(btn.dataset.days) === this.selectedTermDays;
      btn.classList.toggle('active', selected);
      btn.setAttribute('aria-pressed', String(selected));
    }
    if (this.calculator) this.calculator.quote(this.amountSlider.valueAsNumber, this.selectedTermDays);
    else this.requestCalculation();
  }

  private renderQuote(offer: FinanceQuote): void {
    if (offer.cityId !== this.state?.id) return;
    this.offer = offer;
    const { available, loanCount, quote, check } = offer;
    if (document.activeElement !== this.amountSlider && !this.amountSlider.matches(':active')) {
      this.amountSlider.max = String(Math.max(LOAN_MIN_AMOUNT, available));
      if (this.amountSlider.valueAsNumber > available) this.amountSlider.value = String(Math.max(LOAN_MIN_AMOUNT, available));
    }
    if (this.amountSlider.valueAsNumber !== offer.amount || this.selectedTermDays !== offer.termDays) { this.refreshQuote(); return; }
    this.fillRange(this.amountSlider);
    this.amountLabel.textContent = money(offer.amount);
    this.creditEl.title = 'Grows with population and the tax base';
    this.creditEl.textContent = `${money(available)} available to borrow`;
    for (const btn of this.termBtns) {
      const days = Number(btn.dataset.days);
      btn.classList.toggle('active', days === this.selectedTermDays);
      btn.setAttribute('aria-pressed', String(days === this.selectedTermDays));
      btn.disabled = this.busy;
      const term = offer.terms.find(term => term.days === days);
      if (term) btn.querySelector('.finance-term-rate')!.textContent = percent(term.rate);
    }
    this.amountSlider.disabled = this.busy || available < LOAN_MIN_AMOUNT || loanCount >= MAX_ACTIVE_LOANS;
    if (quote) {
      this.syncRows(this.quoteEl, [
        { key: 'interest', label: 'Interest', value: `${money(quote.interest)} (${percent(quote.interestRate)} a year)` },
        { key: 'total', label: 'Total to repay', value: money(quote.totalDue) },
        { key: 'repayment', label: 'Repayment', value: formatYearly(quote.paymentPerTick) },
      ]);
    }
    this.takeBtn.textContent = this.busy ? 'Working…' : `Take ${money(offer.amount)} loan`;
    this.takeBtn.disabled = this.busy || this.calculating || !check.valid || !this.callbacks;
    const status = this.transactionStatus;
    this.setStatus(status?.text ?? (check.valid ? 'Borrow with ambition. Repay with discipline.' : check.reason ?? 'This loan is not available'), status?.error ?? !check.valid);
  }

  private setStatus(text: string, isError = false): void {
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('error', isError);
  }

  private async takeLoan(): Promise<void> {
    if (this.takeBtn.disabled || this.busy || !this.callbacks || !this.state) return;
    const amount = this.amountSlider.valueAsNumber;
    const term = this.selectedTermDays;
    await this.run(() => this.callbacks!.onTakeLoan(amount, term), `${money(amount)} added to the treasury.`);
  }

  private async repayLoan(loanId: string): Promise<void> {
    if (this.busy || !this.callbacks || !this.state) return;
    const loan = this.state.resources.loans?.find(loan => loan.id === loanId);
    if (!loan || this.state.resources.money < loan.remaining) return;
    await this.run(() => this.callbacks!.onRepayLoan(loanId), 'Loan repaid.');
  }

  private async run(action: () => Promise<{ success: boolean; error?: string }>, successText: string): Promise<void> {
    if (!this.state) return;
    const cityId = this.state.id;
    this.busy = true;
    this.takeBtn.disabled = true;
    this.takeBtn.textContent = 'Working…';
    this.amountSlider.disabled = true;
    for (const btn of this.termBtns) btn.disabled = true;
    for (const item of this.loanItems.values()) item.querySelector<HTMLButtonElement>('button')!.disabled = true;
    this.setStatus('The bank is shuffling the paperwork…');
    // Paint feedback before handing the action to the game connection.
    await new Promise(resolve => setTimeout(resolve, 30));
    if (this.state?.id !== cityId) {
      this.busy = false;
      if (this.visible) this.requestCalculation();
      return;
    }
    let message = successText;
    let failed = false;
    try {
      const result = await action();
      if (!result.success) { failed = true; message = result.error ?? 'The bank declined.'; }
    } catch { failed = true; message = 'Could not reach the server.'; }
    this.busy = false;
    if (this.state?.id === cityId) {
      this.transactionStatus = { text: message, error: failed };
      this.setStatus(message, failed);
    }
    if (this.state && this.visible) this.requestCalculation();
  }

  toggle(): void {
    if (this.visible) {
      this.hide();
    } else {
      this.show();
    }
  }

  show(): void {
    this.visible = true;
    this.transactionStatus = null;
    this.setStatus('');
    this.overlay.style.display = 'flex';
    this.overlay.querySelector<HTMLElement>('.finance-panel')!.focus({ preventScroll: true });
    this.requestCalculation();
  }

  hide(): void {
    this.visible = false;
    this.calculator?.dispose();
    this.calculator = null;
    this.calculating = false;
    this.overlay.style.display = 'none';
  }

  isVisible(): boolean {
    return this.visible;
  }
}
