import {
  contractValue, formatYearly, getCurrencySymbol,
  UTILITY_CONTRACT_SHORTFALL_PENALTY,
  UTILITY_EXPORT_KINDS,
  evaluateCityUtilities,
  findUtilityNeighbors,
  getBuyerDemandAtPrice,
  getUtilityEdgeCells,
  quoteUtilityContract,
  type CityState,
  type EdgeDirection,
  type UtilityContract,
  type UtilityContractQuote,
  type UtilityContractRequest,
  type UtilityContractStatus,
  type UtilityExportDeal,
  type UtilityExportKind,
  type UtilityGridReport,
  type UtilityNeighbor,
  type WorldState,
} from '@cityzen/shared';
import { formatAmount } from './utilityFormat.js';

type ActionResult = { success: boolean; error?: string };

export interface ContractPanelCallbacks {
  onSign: (terms: UtilityContractRequest) => Promise<ActionResult>;
  onCancel: (contractId: string) => Promise<ActionResult>;
  onClose?: () => void;
}

/** The connection point the panel is open on. */
export interface ContractPanelPoint {
  kind: UtilityExportKind;
  direction: EdgeDirection;
}

const KIND_META: Record<UtilityExportKind, { label: string; icon: string; unit: string; priceUnit: string; carrier: string }> = {
  power: { label: 'Power', icon: '⚡', unit: 'MW', priceUnit: 'MWh', carrier: 'power line' },
  water: { label: 'Water', icon: '💧', unit: 'm³/h', priceUnit: 'm³', carrier: 'water pipe' },
  sewage: { label: 'Sewage', icon: '🚽', unit: 'm³/h', priceUnit: 'm³', carrier: 'sewer pipe' },
  waste: { label: 'Waste', icon: '🚛', unit: 't/h', priceUnit: 'tonne', carrier: 'road (for sanitation trucks)' },
};

const STATUS_META: Record<UtilityContractStatus, { text: string; tone: '' | 'warn' | 'alert' | 'muted' }> = {
  'delivering': { text: 'Delivering', tone: '' },
  'buyer-limited': { text: 'Buyer takes less', tone: 'warn' },
  'short': { text: 'Short supply', tone: 'alert' },
  'no-connection': { text: 'Disconnected', tone: 'alert' },
  'no-buyer': { text: 'Price too high', tone: 'warn' },
  'no-town': { text: 'Town gone', tone: 'muted' },
};

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function fmtPrice(p: number): string {
  if (p >= 1) return p.toFixed(2);
  if (p >= 0.1) return p.toFixed(3);
  return p.toFixed(4);
}

/** Smallest amount a contract can be set to. */
const AMOUNT_STEP = 0.0001;

/** A round step that gives the slider at least a hundred stops. */
function stepFor(max: number): number {
  return Math.max(AMOUNT_STEP, 10 ** Math.floor(Math.log10(max) - 2));
}

/** Drops to three significant digits without ever promising more than `n`. */
function roundDown(n: number): number {
  if (n < AMOUNT_STEP) return 0;
  const step = stepFor(n);
  return Number((Math.floor(n / step + 1e-9) * step).toPrecision(6));
}

/**
 * The contracts panel for one connection point on the map edge: where a
 * power line, water pipe, sewer pipe or road reaches the edge facing a
 * neighbouring town. The player picks a service sold at that point, sets how
 * much to deliver per tick and at what price, and signs, amends or cancels the
 * contract. A live estimate shows what the town will take at that price, what
 * the city can spare, and the income and any shortfall penalty.
 */
export class ContractPanel {
  private readonly root: HTMLElement;
  private readonly iconEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly statusEl: HTMLSpanElement;
  private readonly subtitleEl: HTMLDivElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly marketEl: HTMLDivElement;
  private readonly currentEl: HTMLDivElement;
  private readonly currentSection: HTMLElement;
  private readonly amountSlider: HTMLInputElement;
  private readonly amountInput: HTMLInputElement;
  private readonly amountUnitEl: HTMLSpanElement;
  private readonly priceSlider: HTMLInputElement;
  private readonly currencyEl: HTMLSpanElement;
  private readonly priceInput: HTMLInputElement;
  private readonly priceLabelEl: HTMLSpanElement;
  private readonly priceTagEl: HTMLSpanElement;
  private readonly estimateEl: HTMLDivElement;
  private readonly feedbackEl: HTMLDivElement;
  private readonly signBtn: HTMLButtonElement;
  private readonly cancelBtn: HTMLButtonElement;
  private readonly suggestBtn: HTMLButtonElement;

  private point: ContractPanelPoint | null = null;
  private state: CityState | null = null;
  private world: WorldState | null = null;
  private report: UtilityGridReport | null = null;
  private readOnly = false;
  private busy = false;
  /** Terms being edited; kept across refreshes so live updates do not overwrite typing. */
  private draft: { amount: number; price: number } | null = null;
  private confirmCancel = false;

  constructor(parent: HTMLElement, private readonly callbacks: ContractPanelCallbacks) {
    this.root = document.createElement('aside');
    this.root.className = 'building-card contract-card';
    this.root.setAttribute('aria-label', 'Supply contracts');
    this.root.hidden = true;

    const header = document.createElement('header');
    header.className = 'building-card-header';
    this.iconEl = document.createElement('div');
    this.iconEl.className = 'building-card-icon contract-card-icon';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'building-card-title-wrap';
    const topRow = document.createElement('div');
    topRow.className = 'building-card-top-row';
    this.titleEl = document.createElement('h2');
    this.statusEl = document.createElement('span');
    this.statusEl.className = 'building-status-pill';
    topRow.append(this.titleEl, this.statusEl);
    this.subtitleEl = document.createElement('div');
    this.subtitleEl.className = 'building-card-subtitle';
    titleWrap.append(topRow, this.subtitleEl);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hud-button building-card-close';
    closeBtn.setAttribute('aria-label', 'Close contracts');
    closeBtn.title = 'Close (Esc)';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      this.hide();
      this.callbacks.onClose?.();
    });
    header.append(this.iconEl, titleWrap, closeBtn);

    this.tabsEl = document.createElement('div');
    this.tabsEl.className = 'contract-tabs';
    this.tabsEl.setAttribute('role', 'tablist');

    const body = document.createElement('div');
    body.className = 'building-card-body';

    this.marketEl = this.createSection(body, 'Buyer & supply');
    this.currentEl = this.createSection(body, 'Current contract');
    this.currentSection = this.currentEl.parentElement!;
    const terms = this.createSection(body, 'Contract terms');

    // Amount
    const amountRow = document.createElement('label');
    amountRow.className = 'contract-term';
    const amountHead = document.createElement('div');
    amountHead.className = 'contract-term-head';
    const amountLabel = document.createElement('span');
    amountLabel.textContent = 'Amount per hour';
    const amountValue = document.createElement('span');
    amountValue.className = 'contract-term-value';
    this.amountInput = document.createElement('input');
    this.amountInput.type = 'number';
    this.amountInput.min = '0';
    this.amountInput.className = 'contract-number';
    this.amountInput.setAttribute('aria-label', 'Amount per hour');
    this.amountUnitEl = document.createElement('span');
    amountValue.append(this.amountInput, this.amountUnitEl);
    amountHead.append(amountLabel, amountValue);
    this.amountSlider = document.createElement('input');
    this.amountSlider.type = 'range';
    this.amountSlider.min = '0';
    this.amountSlider.className = 'finance-loan-slider';
    this.amountSlider.setAttribute('aria-label', 'Amount per hour');
    amountRow.append(amountHead, this.amountSlider);

    // Price
    const priceRow = document.createElement('label');
    priceRow.className = 'contract-term';
    const priceHead = document.createElement('div');
    priceHead.className = 'contract-term-head';
    this.priceLabelEl = document.createElement('span');
    const priceValue = document.createElement('span');
    priceValue.className = 'contract-term-value';
    this.currencyEl = document.createElement('span');
    this.priceInput = document.createElement('input');
    this.priceInput.type = 'number';
    this.priceInput.min = '0';
    this.priceInput.className = 'contract-number';
    this.priceInput.setAttribute('aria-label', 'Price per unit');
    this.priceTagEl = document.createElement('span');
    this.priceTagEl.className = 'contract-price-tag';
    priceValue.append(this.currencyEl, this.priceInput, this.priceTagEl);
    priceHead.append(this.priceLabelEl, priceValue);
    this.priceSlider = document.createElement('input');
    this.priceSlider.type = 'range';
    this.priceSlider.className = 'finance-loan-slider';
    this.priceSlider.setAttribute('aria-label', 'Price per unit');
    priceRow.append(priceHead, this.priceSlider);

    this.suggestBtn = document.createElement('button');
    this.suggestBtn.type = 'button';
    this.suggestBtn.className = 'hud-button contract-suggest';
    this.suggestBtn.textContent = 'Suggest best terms';
    this.suggestBtn.title = 'Pick the price that earns the most from the spare capacity you have now';
    this.suggestBtn.addEventListener('click', () => this.applySuggestion());

    this.estimateEl = document.createElement('div');
    this.estimateEl.className = 'contract-estimate';

    terms.append(amountRow, priceRow, this.suggestBtn, this.estimateEl);

    this.feedbackEl = document.createElement('div');
    this.feedbackEl.className = 'building-card-feedback';
    this.feedbackEl.hidden = true;

    const footer = document.createElement('footer');
    footer.className = 'building-card-footer';
    this.signBtn = document.createElement('button');
    this.signBtn.type = 'button';
    this.signBtn.className = 'hud-button building-card-move contract-sign';
    this.signBtn.addEventListener('click', () => void this.sign());
    this.cancelBtn = document.createElement('button');
    this.cancelBtn.type = 'button';
    this.cancelBtn.className = 'hud-button building-card-demolish contract-cancel';
    this.cancelBtn.addEventListener('click', () => void this.cancel());
    footer.append(this.signBtn, this.cancelBtn);

    this.root.append(header, this.tabsEl, body, this.feedbackEl, footer);
    parent.appendChild(this.root);

    const onAmount = (value: string) => {
      if (!this.draft) return;
      this.draft.amount = Math.max(0, Number(value) || 0);
      this.renderTerms(false);
    };
    const onPrice = (value: string) => {
      if (!this.draft) return;
      this.draft.price = Math.max(0, Number(value) || 0);
      this.renderTerms(false);
    };
    this.amountSlider.addEventListener('input', () => onAmount(this.amountSlider.value));
    this.amountInput.addEventListener('input', () => onAmount(this.amountInput.value));
    this.priceSlider.addEventListener('input', () => onPrice(this.priceSlider.value));
    this.priceInput.addEventListener('input', () => onPrice(this.priceInput.value));
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.hide();
        this.callbacks.onClose?.();
      }
    });
  }

  isVisible(): boolean {
    return !this.root.hidden;
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    if (this.isVisible()) this.render();
  }

  show(point: ContractPanelPoint, state: CityState, world: WorldState | null, report: UtilityGridReport | null): void {
    const switched = !this.point || this.point.kind !== point.kind || this.point.direction !== point.direction
      || this.state?.id !== state.id;
    this.point = { ...point };
    this.state = state;
    this.world = world;
    this.report = report;
    if (switched) this.resetDraft();
    this.root.hidden = false;
    this.render();
  }

  /** New city state from the server or a tick: update figures, keep the terms being edited. */
  refresh(state: CityState, world: WorldState | null, report: UtilityGridReport | null): void {
    if (!this.isVisible() || !this.point) return;
    if (state.id !== this.state?.id) {
      this.hide();
      return;
    }
    this.state = state;
    this.world = world;
    this.report = report;
    this.render();
  }

  hide(): void {
    this.root.hidden = true;
    this.point = null;
    this.draft = null;
    this.confirmCancel = false;
    this.setFeedback(null);
  }

  // --- State helpers ---

  private neighbors(): UtilityNeighbor[] {
    return this.state && this.world ? findUtilityNeighbors(this.state.id, this.world.cities) : [];
  }

  private neighbor(): UtilityNeighbor | null {
    if (!this.point) return null;
    return this.neighbors().find(n => n.direction === this.point!.direction) ?? null;
  }

  private utilityReport(): UtilityGridReport | null {
    if (!this.state) return null;
    // The renderer's report can lag a rebuild; fall back to evaluating the city here.
    return this.report ?? evaluateCityUtilities(this.state);
  }

  private contract(): UtilityContract | null {
    const n = this.neighbor();
    if (!n || !this.point || !this.state) return null;
    return (this.state.resources.utilityContracts ?? [])
      .find(c => c.kind === this.point!.kind && c.cityId === n.cityId) ?? null;
  }

  private deal(contract: UtilityContract | null): UtilityExportDeal | null {
    if (!contract || !this.state) return null;
    return this.state.resources.utilityExports?.deals.find(d => d.contractId === contract.id) ?? null;
  }

  private quote(price: number): UtilityContractQuote | null {
    const n = this.neighbor();
    const report = this.utilityReport();
    if (!n || !report || !this.point || !this.state) return null;
    return quoteUtilityContract(this.state, report, n, this.neighbors(), this.point.kind, price, this.contract()?.id);
  }

  /** Services with a connection point on this edge. */
  private kindsOnEdge(): UtilityExportKind[] {
    if (!this.state || !this.point) return [];
    const cells = getUtilityEdgeCells(this.state.buildings, this.state.grid.length);
    const present = new Set(cells.filter(c => c.direction === this.point!.direction).map(c => c.kind));
    // Keep a service with a contract visible even after its line is cut, so it can be cancelled.
    const n = this.neighbor();
    for (const c of this.state.resources.utilityContracts ?? []) {
      if (n && c.cityId === n.cityId) present.add(c.kind);
    }
    return UTILITY_EXPORT_KINDS.filter(k => present.has(k));
  }

  private resetDraft(): void {
    this.confirmCancel = false;
    this.setFeedback(null);
    const contract = this.contract();
    if (contract) {
      this.draft = { amount: contract.amount, price: contract.price };
      return;
    }
    this.draft = { amount: 0, price: 0 };
    this.applySuggestion(false);
  }

  /**
   * Set the terms that earn the most per tick from the spare capacity there
   * is now: the price that maximises price × what the town takes, capped by
   * what the city can deliver, and the amount it then takes.
   */
  private applySuggestion(render = true): void {
    if (!this.draft || !this.point) return;
    const n = this.neighbor();
    const q = this.quote(0);
    if (!n || !q) return;
    const supply = q.available;
    let best = { price: q.marketPrice, earn: -1, amount: 0 };
    const steps = 240;
    for (let i = 1; i <= steps; i++) {
      const price = q.maxPrice * (i / steps);
      const take = Math.min(supply, getBuyerDemandAtPrice(this.point.kind, n.population, price));
      const earn = price * take;
      if (earn > best.earn + 1e-9) best = { price, earn, amount: take };
    }
    if (best.earn <= 0) {
      // Nothing to spare: offer the market price and what the town would take there.
      best = { price: q.marketPrice, earn: 0, amount: q.marketDemand };
    }
    // Round the price for display first, then size the amount to what the town takes at that price.
    const price = Number(fmtPrice(best.price));
    const take = best.earn > 0
      ? Math.min(supply, getBuyerDemandAtPrice(this.point.kind, n.population, price))
      : best.amount;
    this.draft.price = price;
    this.draft.amount = roundDown(take);
    if (render) this.renderTerms(true);
  }

  // --- Rendering ---

  private render(): void {
    if (!this.point || !this.state) return;
    this.currencyEl.textContent = getCurrencySymbol();
    const meta = KIND_META[this.point.kind];
    const n = this.neighbor();
    const contract = this.contract();
    const deal = this.deal(contract);

    this.iconEl.textContent = meta.icon;
    this.titleEl.textContent = `${meta.label} contract`;
    this.subtitleEl.textContent = n
      ? `Connection point → ${n.name} · ${cap(this.point.direction)} edge`
      : `${cap(this.point.direction)} edge · no neighbouring town`;

    if (deal) {
      const s = STATUS_META[deal.status];
      this.statusEl.textContent = s.text;
      this.statusEl.dataset.tone = s.tone;
      this.statusEl.hidden = false;
    } else if (contract) {
      this.statusEl.textContent = 'Signed';
      this.statusEl.dataset.tone = 'muted';
      this.statusEl.hidden = false;
    } else {
      this.statusEl.textContent = 'No contract';
      this.statusEl.dataset.tone = 'muted';
      this.statusEl.hidden = false;
    }

    this.renderTabs();
    this.renderMarket(n);
    this.renderCurrent(contract, deal);
    this.renderTerms(true);
  }

  private renderTabs(): void {
    const kinds = this.kindsOnEdge();
    this.tabsEl.replaceChildren();
    this.tabsEl.hidden = kinds.length <= 1;
    const n = this.neighbor();
    for (const kind of kinds) {
      const meta = KIND_META[kind];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-button contract-tab';
      btn.setAttribute('role', 'tab');
      const active = kind === this.point?.kind;
      btn.setAttribute('aria-selected', String(active));
      if (active) btn.classList.add('active');
      const signed = n && (this.state?.resources.utilityContracts ?? []).some(c => c.kind === kind && c.cityId === n.cityId);
      btn.textContent = `${meta.icon} ${meta.label}${signed ? ' ●' : ''}`;
      btn.title = signed ? `${meta.label}: contract signed` : `${meta.label}: no contract`;
      btn.addEventListener('click', () => {
        if (!this.point || kind === this.point.kind) return;
        this.point = { ...this.point, kind };
        this.resetDraft();
        this.render();
      });
      this.tabsEl.appendChild(btn);
    }
  }

  private renderMarket(n: UtilityNeighbor | null): void {
    this.marketEl.replaceChildren();
    if (!n || !this.point) {
      this.marketEl.appendChild(this.note('No town on the plot across this edge. Contracts need a neighbouring town to buy.'));
      return;
    }
    const meta = KIND_META[this.point.kind];
    const q = this.quote(this.draft?.price ?? 0);
    if (!q) return;
    const grid = document.createElement('div');
    grid.className = 'building-stat-grid';
    grid.append(
      this.stat('Buyer', n.name),
      this.stat('Population', n.population.toLocaleString()),
      this.stat('Market price', `${getCurrencySymbol()}${fmtPrice(q.marketPrice)} / ${meta.priceUnit}`),
      this.stat('Wants at market', `${formatAmount(q.marketDemand)} ${meta.unit}`),
      this.stat('You can spare', `${formatAmount(q.available)} ${meta.unit}`, q.available > 0 ? 'positive' : 'warn-soft'),
      this.stat('Pays at most', `${getCurrencySymbol()}${fmtPrice(q.maxPrice)} / ${meta.priceUnit}`),
    );
    this.marketEl.appendChild(grid);
    if (!q.connected) {
      this.marketEl.appendChild(this.note(`No ${meta.carrier} reaches this edge any more, so nothing can be delivered. Reconnect it or cancel the contract.`));
    } else if (this.point.kind === 'waste') {
      const w = this.state?.resources.utilityExports?.waste;
      if (w) {
        this.marketEl.appendChild(this.note(
          `Your sanitation trucks collect ${formatAmount(w.capacity)} t/h and your residents produce ${formatAmount(w.generated)} t/h. Add trucks at a sewage plant or pump station to take more waste.`,
        ));
      }
    }
  }

  private renderCurrent(contract: UtilityContract | null, deal: UtilityExportDeal | null): void {
    this.currentSection.hidden = !contract;
    this.currentEl.replaceChildren();
    if (!contract || !this.point) return;
    const unit = KIND_META[this.point.kind].unit;
    const grid = document.createElement('div');
    grid.className = 'building-stat-grid';
    grid.append(
      this.stat('Terms', `${formatAmount(contract.amount)} ${unit} @ ${getCurrencySymbol()}${fmtPrice(contract.price)} / ${KIND_META[this.point.kind].priceUnit}`),
      this.stat('Delivered', deal ? `${formatAmount(deal.amount)} / ${formatAmount(deal.requested)} ${unit}` : 'From next tick'),
      this.stat('Income', deal ? `+${formatYearly(deal.income)}` : '—', 'positive'),
      this.stat('Penalty', deal && deal.penalty > 0 ? `−${formatYearly(deal.penalty)}` : 'None', deal && deal.penalty > 0 ? 'negative' : undefined),
    );
    this.currentEl.appendChild(grid);
    if (contract.entry) {
      this.currentEl.appendChild(this.note('This town asked for the water: it really receives it and pays for what is delivered. Cancelling cuts it off.'));
    }
    if (deal?.status === 'no-buyer') {
      this.currentEl.appendChild(this.note(`${deal.cityName} buys nothing at this price. Lower it to sell.`));
    } else if (deal?.status === 'buyer-limited') {
      this.currentEl.appendChild(this.note(`${deal.cityName} only wants ${formatAmount(deal.neighborDemand)} ${unit} at this price. Lower the price to sell more.`));
    } else if (deal?.status === 'no-town') {
      this.currentEl.appendChild(this.note('The buying town is no longer next to this one. Cancel the contract.'));
    }
  }

  /** Sliders, inputs, estimate and buttons. `syncInputs` writes the draft into the inputs. */
  private renderTerms(syncInputs: boolean): void {
    if (!this.point || !this.draft) return;
    const kind = this.point.kind;
    const meta = KIND_META[kind];
    const n = this.neighbor();
    const contract = this.contract();
    const q = this.quote(this.draft.price);
    const disabled = this.readOnly || this.busy || !n || !q;

    if (q) {
      // Spare capacity can be a hundred times what a small town buys, so it doesn't stretch the slider.
      const maxAmount = Math.max(q.marketDemand * 1.6, this.draft.amount, contract?.amount ?? 0, AMOUNT_STEP);
      const amountStep = stepFor(maxAmount);
      this.amountSlider.max = String(Math.ceil(maxAmount / amountStep) * amountStep);
      this.amountSlider.step = String(amountStep);
      this.amountInput.step = String(amountStep);
      const priceStep = q.marketPrice / 100;
      this.priceSlider.min = String(priceStep);
      this.priceSlider.max = String(q.maxPrice);
      this.priceSlider.step = String(priceStep);
      this.priceInput.step = String(priceStep);
      this.priceInput.max = String(q.maxPrice);
    }
    this.amountUnitEl.textContent = ` ${meta.unit}`;
    this.priceLabelEl.textContent = `Price per ${meta.priceUnit}`;
    // Keep what the player is typing; move only the control that did not change.
    if (syncInputs || document.activeElement !== this.amountInput) this.amountInput.value = String(this.draft.amount);
    if (syncInputs || document.activeElement !== this.priceInput) this.priceInput.value = fmtPrice(this.draft.price);
    this.amountSlider.value = String(this.draft.amount);
    this.priceSlider.value = String(this.draft.price);
    for (const el of [this.amountSlider, this.amountInput, this.priceSlider, this.priceInput, this.suggestBtn]) {
      el.disabled = disabled;
    }

    if (q) {
      const pct = Math.round((this.draft.price / q.marketPrice) * 100);
      this.priceTagEl.textContent = `${pct}% of market`;
      this.priceTagEl.dataset.tone = pct > 100 ? 'up' : pct < 100 ? 'down' : '';
    } else {
      this.priceTagEl.textContent = '';
    }

    this.renderEstimate(q);

    // Buttons
    const amount = this.draft.amount;
    const price = this.draft.price;
    const unchanged = !!contract && contract.amount === amount && contract.price === price;
    this.signBtn.textContent = contract ? (unchanged ? 'Contract signed' : 'Update contract') : 'Sign contract';
    this.signBtn.disabled = disabled || unchanged || amount <= 0 || price <= 0 || (q ? price > q.maxPrice + 1e-9 : true);
    this.cancelBtn.hidden = !contract;
    this.cancelBtn.disabled = this.readOnly || this.busy;
    this.cancelBtn.textContent = this.confirmCancel ? 'Confirm cancel' : 'Cancel contract';
    if (this.readOnly) this.signBtn.title = 'Read-only view: contracts can\'t be changed';
    else this.signBtn.title = '';
  }

  private renderEstimate(q: UtilityContractQuote | null): void {
    this.estimateEl.replaceChildren();
    if (!q || !this.draft || !this.point) return;
    const unit = KIND_META[this.point.kind].unit;
    const { amount, price } = this.draft;
    const takes = Math.min(amount, q.buyerDemand);
    const delivered = Math.min(takes, q.available);
    const shortfall = Math.max(0, takes - delivered);
    const income = contractValue(delivered, price);
    // Water a neighbour asked for is simply paid for as delivered.
    const penalty = this.contract()?.entry ? 0 : contractValue(shortfall, price) * UTILITY_CONTRACT_SHORTFALL_PENALTY;
    const net = income - penalty;

    const rows: Array<[string, string, string?]> = [
      ['Town takes at this price', `${formatAmount(takes)} ${unit}${q.buyerDemand < amount ? ` (wants ${formatAmount(q.buyerDemand)})` : ''}`],
      ['You can deliver now', `${formatAmount(delivered)} ${unit}`],
      ['Income', `+${formatYearly(income)}`, 'positive'],
    ];
    if (penalty > 0) rows.push(['Shortfall penalty', `−${formatYearly(penalty)}`, 'negative']);
    rows.push(['Net', `${net >= 0 ? '+' : '−'}${formatYearly(Math.abs(net))}`, net >= 0 ? 'positive' : 'negative']);
    for (const [k, v, tone] of rows) {
      const row = document.createElement('div');
      row.className = 'contract-estimate-row';
      const key = document.createElement('span');
      key.textContent = k;
      const val = document.createElement('strong');
      val.textContent = v;
      if (tone) val.className = tone;
      row.append(key, val);
      this.estimateEl.appendChild(row);
    }
    if (q.buyerDemand <= 0) {
      this.estimateEl.appendChild(this.note('No town pays this much. Lower the price.'));
    } else if (penalty > 0) {
      this.estimateEl.appendChild(this.note(
        `You can't supply all of it now. Each ${unit} short costs ${Math.round(UTILITY_CONTRACT_SHORTFALL_PENALTY * 100)}% of the price as a penalty.`,
      ));
    }
  }

  // --- Actions ---

  private async sign(): Promise<void> {
    const n = this.neighbor();
    if (!n || !this.point || !this.draft || this.busy || this.readOnly) return;
    this.busy = true;
    this.renderTerms(false);
    const existed = !!this.contract();
    const res = await this.callbacks.onSign({
      kind: this.point.kind,
      cityId: n.cityId,
      cityName: n.name,
      amount: this.draft.amount,
      price: this.draft.price,
    }).catch((e: unknown) => ({ success: false, error: e instanceof Error ? e.message : 'Could not sign the contract' }));
    this.busy = false;
    this.setFeedback(res.success ? (existed ? 'Contract updated.' : `Contract signed with ${n.name}.`) : res.error ?? 'Could not sign the contract', !res.success);
    this.render();
  }

  private async cancel(): Promise<void> {
    const contract = this.contract();
    if (!contract || this.busy || this.readOnly) return;
    if (!this.confirmCancel) {
      this.confirmCancel = true;
      this.renderTerms(false);
      return;
    }
    this.confirmCancel = false;
    this.busy = true;
    this.renderTerms(false);
    const res = await this.callbacks.onCancel(contract.id)
      .catch((e: unknown) => ({ success: false, error: e instanceof Error ? e.message : 'Could not cancel the contract' }));
    this.busy = false;
    if (res.success) {
      this.resetDraft();
      this.setFeedback('Contract cancelled.');
    } else {
      this.setFeedback(res.error ?? 'Could not cancel the contract', true);
    }
    this.render();
  }

  // --- DOM helpers ---

  private setFeedback(text: string | null, error = false): void {
    this.feedbackEl.hidden = !text;
    this.feedbackEl.textContent = text ?? '';
    this.feedbackEl.classList.toggle('error', error);
  }

  private createSection(body: HTMLElement, heading: string): HTMLDivElement {
    const section = document.createElement('section');
    section.className = 'building-card-section';
    const h3 = document.createElement('h3');
    h3.className = 'building-card-section-title';
    h3.textContent = heading;
    const content = document.createElement('div');
    content.className = 'building-card-section-content';
    section.append(h3, content);
    body.appendChild(section);
    return content;
  }

  private stat(label: string, value: string, tone?: string): HTMLDivElement {
    const box = document.createElement('div');
    box.className = 'building-stat-box';
    const l = document.createElement('span');
    l.className = 'building-stat-label';
    l.textContent = label;
    const v = document.createElement('span');
    v.className = `building-stat-val${tone ? ` ${tone}` : ''}`;
    v.textContent = value;
    box.append(l, v);
    return box;
  }

  private note(text: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'building-card-note';
    el.textContent = text;
    return el;
  }
}
