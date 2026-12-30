import { getCurrencySymbol, type CityState } from '@cityzen/shared';
import { financeSnapshot, financeQuote, type FinanceSnapshot, type FinanceQuote, type FinanceRequest, type FinanceReply } from './financeCalculation.js';

/** One calculation in flight, with only the latest town and selection waiting behind it. */
export class FinanceCalculator {
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private state: CityState | null = null;
  private pendingState: CityState | null = null;
  private pendingQuote = false;
  private selection = { amount: 0, termDays: 0 };
  private stateVersion = 0;
  private quoteVersion = 0;
  private nextId = 0;
  private flight: { id: number; stateVersion: number; quoteVersion: number } | null = null;
  private disposed = false;

  constructor(private readonly events: {
    snapshot(data: FinanceSnapshot): void;
    quote(data: FinanceQuote): void;
    busy(value: boolean): void;
    error(): void;
  }) {
    if (typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('./financeWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<FinanceReply>) => this.receive(event.data);
      this.worker.onerror = () => this.fail();
    }
  }

  update(state: CityState, amount: number, termDays: number): void {
    this.state = this.pendingState = state;
    this.stateVersion++;
    this.quote(amount, termDays);
  }

  quote(amount: number, termDays: number): void {
    if (this.disposed) return;
    this.selection = { amount, termDays };
    this.quoteVersion++;
    this.pendingQuote = true;
    this.events.busy(true);
    this.schedule();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.flight = null;
    this.pendingState = this.state = null;
  }

  private schedule(): void {
    if (this.disposed || this.flight || this.timer !== null) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 16);
  }

  private flush(): void {
    if (this.disposed || !this.state || !this.pendingQuote) return;
    const id = ++this.nextId;
    const common = { id, ...this.selection, currency: getCurrencySymbol() };
    const request: FinanceRequest = this.pendingState
      ? { ...common, kind: 'snapshot', state: this.pendingState }
      : { ...common, kind: 'quote' };
    this.pendingState = null;
    this.pendingQuote = false;
    this.flight = { id, stateVersion: this.stateVersion, quoteVersion: this.quoteVersion };
    try {
      if (this.worker) this.worker.postMessage(request);
      else this.receive({ id, ...(request.kind === 'snapshot' ? { snapshot: financeSnapshot(this.state) } : {}), quote: financeQuote(this.state, request.amount, request.termDays) });
    } catch { this.fail(); }
  }

  private receive(reply: FinanceReply): void {
    const flight = this.flight;
    if (this.disposed || !flight || flight.id !== reply.id) return;
    this.flight = null;
    if (reply.error) { this.fail(); return; }
    if (flight.stateVersion === this.stateVersion) {
      if (reply.snapshot) this.events.snapshot(reply.snapshot);
      if (reply.quote && flight.quoteVersion === this.quoteVersion) this.events.quote(reply.quote);
    }
    if (this.pendingQuote) this.schedule();
    else this.events.busy(false);
  }

  private fail(): void {
    if (this.disposed) return;
    this.dispose();
    this.events.busy(false);
    this.events.error();
  }
}
