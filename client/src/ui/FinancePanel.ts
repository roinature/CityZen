import type { CityState, CommuteLink, LaborStats, Loan, TaxRates } from '@cityzen/shared';
import {
  BuildingType,
  calculateTaxBreakdown,
  calculateExpenseBreakdown,
  calculateLaborStats,
  calculateLoanPayments,
  calculateCreditRating,
  calculateTaxCompliance,
  evaluateMilestones,
  waterImportCost,
  getEffectiveTaxRates,
  getAvailableCredit,
  getOutstandingDebt,
  quoteLoan,
  validateLoanRequest,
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

  constructor(parent: HTMLElement, callbacks?: FinancePanelCallbacks) {
    this.callbacks = callbacks ?? null;
    this.overlay = document.createElement('div');
    this.overlay.className = 'finance-overlay';
    this.overlay.style.display = 'none';
    parent.appendChild(this.overlay);
    this.render();

    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });
  }

  private render(): void {
    const panel = document.createElement('div');
    panel.className = 'finance-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'City Finances');

    const headerRow = document.createElement('div');
    headerRow.className = 'finance-header-row';
    const header = document.createElement('h2');
    header.textContent = 'City Finances';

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
        if (this.state) this.update(this.state);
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
    headerRow.append(header, cadenceWrap, closeX);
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
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', () => this.hide());
    panel.appendChild(closeBtn);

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
    });
    this.unifiedSlider.addEventListener('change', () => {
      this.callbacks?.onTaxRateChange(this.unifiedSlider.valueAsNumber);
    });
    controls.appendChild(this.unifiedBox);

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
    controls.appendChild(this.sectorBox);

    const hint = document.createElement('p');
    hint.id = 'finance-tax-hint';
    hint.className = 'finance-hint';
    hint.textContent = `Under ${TAX_COMFORT_RATE}% boosts demand; above ${TAX_LAFFER_THRESHOLD}% triggers tax evasion. One game day settles one year of the budget.`;
    controls.appendChild(hint);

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
  }

  private renderLoanSection(): HTMLDivElement {
    const section = document.createElement('div');
    section.className = 'finance-card finance-loans';

    const title = document.createElement('h3');
    title.textContent = 'Bonds & loans';
    section.appendChild(title);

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
    this.amountSlider.addEventListener('input', () => this.refreshQuote());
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
        this.refreshQuote();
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
    form.appendChild(this.statusEl);

    section.appendChild(form);
    return section;
  }

  update(state: CityState): void {
    this.state = state;
    const res = state.resources;
    const taxes = calculateTaxBreakdown(state);
    const expenses = calculateExpenseBreakdown(state);
    const labor = calculateLaborStats(state);
    const loanPayments = calculateLoanPayments(res);
    const credit = calculateCreditRating(state);
    const rates = getEffectiveTaxRates(res);
    const debt = getOutstandingDebt(res);

    // Auto-switch to Per Sector if the city already has diverging rates
    if (rates.residential !== rates.commercial || rates.commercial !== rates.industrial) {
      if (!this.perSectorMode) {
        this.perSectorMode = true;
        this.syncTaxModeUI();
      }
    }

    // Credit rating badge
    this.ratingBadgeEl.textContent = credit.rating;
    this.ratingBadgeEl.className = `finance-rating-badge rating-${credit.rating.toLowerCase()}`;

    // Next milestone progress card
    this.renderMilestoneCard(res.population, res.claimedMilestones ?? []);

    // Sync sliders (unless actively dragged)
    if (!this.unifiedSlider.matches(':active')) {
      this.unifiedSlider.value = String(res.taxRate);
      this.unifiedRateEl.textContent = `${res.taxRate}%`;
      this.applyTag(this.unifiedTagEl, res.taxRate);
    }
    for (const key of ['residential', 'commercial', 'industrial'] as const) {
      const slider = this.sectorSliders[key];
      if (!slider.matches(':active')) {
        slider.value = String(rates[key]);
        this.sectorRateEls[key].textContent = `${rates[key]}%`;
        this.applyTag(this.sectorTagEls[key], rates[key]);
      }
    }

    // Scale revenue/expense figures by cadence (per tick, or per budget year)
    const mult = this.cadence === 'year' ? BUDGET_YEAR_TICKS : 1;
    const unitLabel = this.cadence === 'year' ? 'per year' : 'per tick';
    // Contract income is reported net of shortfall penalties; show the two apart.
    const contractPenalties = res.utilityExports?.penalties ?? 0;
    const exportIncome = (res.utilityExports?.income ?? 0) + contractPenalties;
    const waterBought = waterImportCost(state);
    const totalOutflow = expenses.total + loanPayments + contractPenalties + waterBought;
    const totalRevenue = taxes.total + exportIncome;
    const net = totalRevenue - totalOutflow;

    this.treasuryEl.textContent = money(res.money);
    this.treasuryEl.classList.toggle('finance-negative', res.money < 0);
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
    if (state.buildings.some(b => b.farm)) {
      revenue.push({ icon: 'agriculture', label: 'Agriculture tax', amount: taxes.agriculture });
    }
    const buyers = [...new Set((res.utilityExports?.deals ?? []).filter(d => d.income > 0).map(d => d.cityName))];
    const extraRevenue: LedgerLine[] = [
      { icon: 'tourism', label: 'Tourist spending tax', amount: taxes.tourists },
      { icon: 'energy', label: 'Utility bills', amount: taxes.utilityBills },
      { icon: 'aid', label: 'State & federal aid', amount: taxes.aid },
      { icon: 'grant', label: 'Small-town grant', amount: taxes.subsidy },
      { icon: 'contracts', label: `Supply contracts (${buyers.join(', ')})`, amount: exportIncome },
    ];
    revenue.push(...extraRevenue.filter(line => line.amount > 0));
    this.renderLedger(this.revenueEl, 'Revenue', revenue, totalRevenue, mult, 'positive');

    const sellers = (res.waterImports ?? []).map(i => i.cityName).join(', ');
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

    this.renderCommuting(labor, res.commuting ?? []);

    this.renderLoans(res.loans ?? [], res.money);
    this.refreshQuote();
  }

  /** One side of the budget: its total, then each line with its share of that total. */
  private renderLedger(
    card: HTMLElement, title: string, lines: LedgerLine[], total: number, mult: number, tone: 'positive' | 'negative',
  ): void {
    const show = (amount: number): string => tone === 'positive' ? signedMoney(amount * mult) : `−${money(amount * mult)}`;
    const rows = lines.map(line => {
      const row = this.createRow(line.label, show(line.amount));
      row.classList.add('finance-ledger-row');
      row.prepend(this.icon(line.icon, `${title}-${line.icon}`));
      const track = document.createElement('div');
      track.className = `finance-share finance-share-${tone}`;
      const fill = document.createElement('div');
      fill.style.width = `${total > 0 ? Math.max(0, Math.min(100, (line.amount / total) * 100)) : 0}%`;
      track.appendChild(fill);
      row.appendChild(track);
      return row;
    });
    card.replaceChildren(this.createCardHeader(title, show(total), tone), ...rows);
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
      const hint = document.createElement('p');
      hint.className = 'finance-hint finance-jobs-hint';
      hint.textContent = 'People commute to neighbouring towns whose roads meet at the border, by train to any town with a station on the same line, and by plane between any towns with airports.';
      cards.push(hint);
    }
    this.jobsEl.replaceChildren(...cards);
  }

  /** A total with a bar split between the groups that make it up. */
  private createPeopleCard(
    icon: IconName, title: string, total: string, lines: PeopleLine[], count: (value: number) => string,
  ): HTMLElement {
    const card = document.createElement('section');
    card.className = 'finance-card';
    const header = this.createCardHeader(title, total);
    header.prepend(this.icon(icon, `people-${icon}`));
    const bar = document.createElement('div');
    bar.className = 'finance-people-bar';
    const rows = lines.map(line => {
      if (Math.round(line.people) > 0) {
        const part = document.createElement('div');
        part.style.flexGrow = String(line.people);
        part.style.background = line.color;
        bar.appendChild(part);
      }
      const row = this.createRow(line.label, line.text ?? count(line.people), line.warn ? 'negative' : undefined);
      const dot = document.createElement('span');
      dot.className = 'finance-dot';
      dot.style.background = line.color;
      row.prepend(dot);
      return row;
    });
    card.append(header, bar, ...rows);
    return card;
  }

  private renderMilestoneCard(population: number, claimed: string[]): void {
    const next = evaluateMilestones(population, claimed).nextMilestone;
    if (!next) {
      this.milestoneEl.innerHTML = `
        <div class="finance-tile-label">City charter</div>
        <div class="finance-tile-value">Metropolis</div>
        <div class="finance-tile-note">All charters earned</div>
      `;
      return;
    }

    const pct = Math.max(0, Math.min(100, (population / next.population) * 100));
    this.milestoneEl.innerHTML = `
      <div class="finance-tile-label">Next charter · <span class="finance-positive">+${money(next.grant)}</span></div>
      <div class="finance-tile-value">${next.label.replace(/ Charter$/, '')}</div>
      <div class="finance-loan-track"><div class="finance-loan-fill" style="width:${pct.toFixed(1)}%"></div></div>
      <div class="finance-tile-note">${Math.floor(population).toLocaleString()} / ${next.population.toLocaleString()} residents</div>
    `;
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
    this.loansEl.innerHTML = '';
    if (loans.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'finance-loan-empty';
      empty.textContent = 'No active loans.';
      this.loansEl.appendChild(empty);
      return;
    }

    for (const loan of loans) {
      const item = document.createElement('div');
      item.className = 'finance-loan-item';

      const info = document.createElement('div');
      info.className = 'finance-loan-info';
      const main = document.createElement('div');
      main.className = 'finance-loan-main';
      main.textContent = `${money(loan.remaining)} left of ${money(loan.totalDue)}`;
      const yearsLeft = Math.ceil(loan.remaining / loan.paymentPerTick / BUDGET_YEAR_TICKS);
      const detail = document.createElement('div');
      detail.className = 'finance-loan-detail';
      detail.textContent =
        `${formatYearly(loan.paymentPerTick)} · about ${yearsLeft} year${yearsLeft === 1 ? '' : 's'} left`;

      const track = document.createElement('div');
      track.className = 'finance-loan-track';
      const fill = document.createElement('div');
      fill.className = 'finance-loan-fill';
      fill.style.width = `${Math.max(0, Math.min(100, (1 - loan.remaining / loan.totalDue) * 100))}%`;
      track.appendChild(fill);
      info.append(main, detail, track);

      const repayBtn = document.createElement('button');
      repayBtn.className = 'finance-loan-repay';
      repayBtn.textContent = 'Repay now';
      const canRepay = treasury >= loan.remaining;
      repayBtn.disabled = !canRepay || this.busy;
      repayBtn.title = canRepay
        ? `Pay the remaining ${money(loan.remaining)} from the treasury`
        : `Needs ${money(loan.remaining)} in the treasury`;
      repayBtn.addEventListener('click', () => this.repayLoan(loan.id));

      item.append(info, repayBtn);
      this.loansEl.appendChild(item);
    }
  }

  /** Recompute slider bounds, credit-adjusted term rates, quote, and availability. */
  private refreshQuote(): void {
    if (!this.state) return;
    const available = getAvailableCredit(this.state);
    const loanCount = (this.state.resources.loans ?? []).length;

    this.amountSlider.max = String(Math.max(LOAN_MIN_AMOUNT, available));
    if (Number(this.amountSlider.value) > available) {
      this.amountSlider.value = String(Math.max(LOAN_MIN_AMOUNT, available));
    }
    const amount = Number(this.amountSlider.value);
    this.amountLabel.textContent = money(amount);
    this.creditEl.title = 'Grows with population and the tax base';
    this.creditEl.textContent = `${money(available)} available to borrow`;

    for (const btn of this.termBtns) {
      const days = Number(btn.dataset.days);
      btn.classList.toggle('active', days === this.selectedTermDays);
      const q = quoteLoan(amount, days, this.state);
      const rateEl = btn.querySelector('.finance-term-rate');
      if (q && rateEl) {
        rateEl.textContent = percent(q.interestRate);
      }
    }

    const quote = quoteLoan(amount, this.selectedTermDays, this.state);
    const check = validateLoanRequest(this.state, amount, this.selectedTermDays);
    this.amountSlider.disabled = available < LOAN_MIN_AMOUNT || loanCount >= MAX_ACTIVE_LOANS;

    this.quoteEl.innerHTML = '';
    if (quote) {
      this.quoteEl.append(
        this.createRow('Interest', `${money(quote.interest)} (${percent(quote.interestRate)} a year)`),
        this.createRow('Total to repay', money(quote.totalDue)),
        this.createRow('Repayment', formatYearly(quote.paymentPerTick)),
      );
    }

    this.takeBtn.textContent = this.busy ? 'Working…' : `Take ${money(amount)} loan`;
    this.takeBtn.disabled = this.busy || !check.valid || !this.callbacks;
    if (!check.valid) {
      this.setStatus(check.reason ?? 'This loan is not available', true);
    } else if (this.statusEl.classList.contains('error')) {
      this.setStatus('');
    }
  }

  private setStatus(text: string, isError = false): void {
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('error', isError);
  }

  private async takeLoan(): Promise<void> {
    if (this.busy || !this.callbacks || !this.state) return;
    const amount = Number(this.amountSlider.value);
    await this.run(
      () => this.callbacks!.onTakeLoan(amount, this.selectedTermDays),
      `${money(amount)} added to the treasury.`,
    );
  }

  private async repayLoan(loanId: string): Promise<void> {
    if (this.busy || !this.callbacks) return;
    await this.run(() => this.callbacks!.onRepayLoan(loanId), 'Loan repaid.');
  }

  private async run(
    action: () => Promise<{ success: boolean; error?: string }>,
    successText: string,
  ): Promise<void> {
    this.busy = true;
    this.refreshQuote();
    let message = successText;
    let failed = false;
    try {
      const result = await action();
      if (!result.success) {
        failed = true;
        message = result.error ?? 'The bank declined.';
      }
    } catch {
      failed = true;
      message = 'Could not reach the server.';
    }
    this.busy = false;
    if (this.state) this.update(this.state);
    this.setStatus(message, failed);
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
    this.setStatus('');
    this.overlay.style.display = 'flex';
  }

  hide(): void {
    this.visible = false;
    this.overlay.style.display = 'none';
  }

  isVisible(): boolean {
    return this.visible;
  }
}
