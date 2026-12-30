import { getCurrencySymbol, type CityState } from '@cityzen/shared';
import { type AdvisorAction } from './happinessAdvice.js';
import { DEMAND_NAMES, type DemandKind } from './demandAdvice.js';
import { advisorReport, type AdvisorReport } from './advisorCalculation.js';
import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';
import { MODERN_BUILDING_ICONS, MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';

export class CityAdvisor {
  private dialog: HTMLDialogElement;
  private status: HTMLElement;
  private pauseNote: HTMLElement;
  private recommendations: HTMLOListElement;
  private zone: DemandKind | undefined;
  private city: CityState | null = null;
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private version = 0;
  private flight: number | null = null;
  private pending = false;
  private readonly rows = new Map<string, { node: HTMLElement; action?: AdvisorAction }>();

  constructor(parent: HTMLElement, private readonly onAction: (action: AdvisorAction) => void) {
    this.dialog = document.createElement('dialog');
    this.dialog.id = 'city-advisor';
    this.dialog.className = 'city-advisor advisor-game';
    this.dialog.setAttribute('aria-labelledby', 'city-advisor-title');
    this.dialog.innerHTML = `
      <header class="civic-mood-header">
        <img src="${MODERN_CATEGORY_ICONS.Parks}" alt="" />
        <div><span class="civic-mood-eyebrow">People have opinions. We took notes.</span>
          <h2 id="city-advisor-title">Happiness</h2><p>Less grumbling. More reasons to call this place home.</p>
        </div>
        <button type="button" class="hud-button advisor-close" aria-label="Close City Advisor" autofocus>×</button>
      </header>
      <div class="advisor-content">
        <div class="advisor-overview">
          <section class="civic-mood-score">
            <span class="civic-mood-kicker">The town mood</span>
            <div class="civic-mood-gauge">
              <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="civic-mood-track" cx="60" cy="60" r="49" /><circle class="civic-mood-fill" cx="60" cy="60" r="49" pathLength="100" stroke-dasharray="0 100" /></svg>
              <div><strong class="advisor-score">—</strong><span>happiness</span></div>
            </div>
            <p class="advisor-population">Waiting for residents</p>
            <p class="civic-mood-caption">A town is more than its tax base.</p>
          </section>
          <p class="advisor-status">Taking the town’s pulse…</p>
          <div class="advisor-pause-slot"><p class="advisor-pause" hidden>The simulation is paused. Resume it to see how changes affect happiness.</p></div>
        </div>
        <section class="advisor-workbench">
          <div class="advisor-list-heading"><h3>Give them something to smile about</h3><span class="advisor-live">Surveying…</span><button type="button" class="advisor-retry" hidden>Retry</button></div>
          <ol class="advisor-recommendations" tabindex="0" aria-label="City recommendations"></ol>
        </section>
      </div>
      <footer class="civic-mood-footer"><p>Start with the essentials. Even dream cities need working pipes.</p><button type="button" class="advisor-needs">Open City Needs</button></footer>
    `;
    this.status = this.dialog.querySelector('.advisor-status')!;
    this.pauseNote = this.dialog.querySelector('.advisor-pause')!;
    this.recommendations = this.dialog.querySelector('ol')!;
    this.dialog.querySelector('.advisor-close')!.addEventListener('click', () => this.hide());
    this.dialog.querySelector('.advisor-needs')!.addEventListener('click', () => { this.hide(); this.onAction({ kind: 'needs' }); });
    this.dialog.querySelector('.advisor-retry')!.addEventListener('click', () => { if (this.city) this.update(this.city); });
    this.dialog.addEventListener('close', () => { if (!this.dialog.open) this.stop(); });
    this.dialog.addEventListener('keydown', event => { event.stopPropagation(); });
    this.recommendations.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
      if (!button) return;
      const action = this.rows.get(button.dataset.action!)?.action;
      if (action) { this.hide(); this.onAction(action); }
    });
    parent.appendChild(this.dialog);
  }

  show(city: CityState, zone?: DemandKind): void {
    if (this.zone !== zone || this.city?.id !== city.id) {
      this.stop();
      this.rows.clear(); this.recommendations.replaceChildren();
      this.recommendations.scrollTop = 0;
      this.status.textContent = 'Taking the town’s pulse…';
    }
    this.zone = zone;
    if (!this.dialog.open) this.dialog.showModal();
    this.update(city);
  }

  hide(): void { this.stop(); this.dialog.close(); }
  isOpen(): boolean { return this.dialog.open; }
  dispose(): void { this.stop(); this.dialog.remove(); }

  update(city: CityState): void {
    if (this.city && this.city.id !== city.id) {
      this.stop(); this.rows.clear(); this.recommendations.replaceChildren(); this.recommendations.scrollTop = 0;
    }
    this.city = city;
    if (!this.dialog.open) return;
    const happiness = Number.isFinite(city.resources.happiness) ? Math.max(0, Math.min(100, Math.floor(city.resources.happiness))) : 0;
    this.dialog.querySelector('h2')!.textContent = this.zone ? `${DEMAND_NAMES[this.zone]} Demand Advisor` : 'Happiness';
    this.dialog.querySelector('.advisor-score')!.textContent = city.resources.population > 0 ? `${happiness}%` : '—';
    this.dialog.querySelector('.civic-mood-fill')!.setAttribute('stroke-dasharray', `${city.resources.population > 0 ? happiness : 0} 100`);
    this.dialog.querySelector('.advisor-population')!.textContent = city.resources.population > 0 ? `${city.resources.population.toLocaleString()} residents · ${city.name}` : 'No residents yet. Plenty of potential.';
    this.pauseNote.textContent = this.zone
      ? 'The simulation is paused. Resume it to see demand and development respond to changes.'
      : 'The simulation is paused. Resume it to see how changes affect happiness.';
    this.pauseNote.hidden = city.clock?.speed !== 0;
    this.version++;
    this.pending = true;
    this.setWorking(true);
    this.schedule();
  }

  private setWorking(busy: boolean): void {
    this.dialog.querySelector('.advisor-live')!.textContent = busy ? 'Surveying…' : 'Town report';
    this.recommendations.setAttribute('aria-busy', String(busy));
  }

  private schedule(): void {
    if (this.flight !== null || this.timer !== null || !this.dialog.open) return;
    this.timer = setTimeout(() => { this.timer = null; this.calculate(); }, 16);
  }

  private calculate(): void {
    if (!this.city || !this.dialog.open || !this.pending) return;
    const id = this.version;
    this.pending = false;
    this.flight = id;
    this.dialog.querySelector<HTMLElement>('.advisor-retry')!.hidden = true;
    try {
      if (typeof Worker === 'undefined') { this.receive(id, advisorReport(this.city, this.zone)); return; }
      if (!this.worker) {
        this.worker = new Worker(new URL('./advisorWorker.ts', import.meta.url), { type: 'module' });
        const worker = this.worker;
        this.worker.onmessage = (event: MessageEvent<{ id: number; report?: AdvisorReport; error?: string }>) => {
          if (this.worker !== worker) return;
          if (event.data.error) this.failed();
          else if (event.data.report) this.receive(event.data.id, event.data.report);
        };
        this.worker.onerror = () => { if (this.worker === worker) this.failed(); };
      }
      this.worker.postMessage({ id, city: this.city, zone: this.zone, currency: getCurrencySymbol() });
    } catch { this.failed(); }
  }

  private receive(id: number, report: AdvisorReport): void {
    if (!this.dialog.open || this.flight !== id) return;
    this.flight = null;
    // Publish the latest completed survey for this context even if another tick arrived meanwhile.
    // Otherwise a city updating faster than its survey can keep the advice blank indefinitely.
    if (report.cityId === this.city?.id && report.zone === this.zone) this.renderReport(report);
    if (this.pending) this.schedule();
    else this.setWorking(false);
  }

  private failed(): void {
    this.stop();
    if (!this.dialog.open) return;
    this.dialog.querySelector('.advisor-live')!.textContent = 'Survey unavailable';
    this.dialog.querySelector<HTMLElement>('.advisor-retry')!.hidden = false;
    this.recommendations.setAttribute('aria-busy', 'false');
    this.status.textContent = 'The survey hit a snag. Try again to refresh the recommendations.';
  }

  private stop(): void {
    this.version++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.worker?.terminate(); this.worker = null;
    this.flight = null; this.pending = false;
  }

  private renderReport(report: AdvisorReport): void {
    if (this.status.textContent !== report.status) this.status.textContent = report.status;
    this.pauseNote.hidden = !report.advice.length || this.city?.clock?.speed !== 0;
    const focused = document.activeElement as HTMLElement | null;
    const focusedKey = focused?.dataset.action;
    const scroll = this.recommendations.scrollTop;
    const top = this.recommendations.getBoundingClientRect().top;
    const anchor = [...this.rows.values()].find(row => row.node.getBoundingClientRect().bottom > top)?.node;
    const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
    const counts = new Map<string, number>();
    const kept = new Set<string>();
    let cursor = this.recommendations.firstElementChild;
    for (const item of report.advice) {
      const actionKey = JSON.stringify(item.action ?? item.title);
      const occurrence = counts.get(actionKey) ?? 0; counts.set(actionKey, occurrence + 1);
      const key = `${actionKey}:${occurrence}`;
      kept.add(key);
      let entry = this.rows.get(key);
      if (!entry) {
        const node = document.createElement('li');
        node.innerHTML = '<img alt="" /><div class="advisor-card-words"><h3></h3><p tabindex="0"></p></div>';
        if (item.action) {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'hud-button'; button.dataset.action = key; node.append(button);
        }
        entry = { node, action: item.action }; this.rows.set(key, entry);
      }
      const { node } = entry;
      entry.action = item.action;
      const image = node.querySelector('img')!;
      const icon = item.action?.kind === 'build' ? MODERN_BUILDING_ICONS[item.action.building] ?? MODERN_CATEGORY_ICONS.Services
        : item.action?.kind === 'finance' ? SECONDARY_ART_ICONS.finance
          : item.action?.kind === 'layer' ? MODERN_SERVICE_ICONS[item.action.layer === 'power' ? 'energy' : item.action.layer]
            : MODERN_CATEGORY_ICONS.Parks;
      if (image.getAttribute('src') !== icon) image.src = icon;
      const title = node.querySelector('h3')!; if (title.textContent !== item.title) title.textContent = item.title;
      const detail = node.querySelector('p')!; if (detail.textContent !== item.detail) detail.textContent = item.detail;
      const button = node.querySelector('button');
      if (button) button.textContent = item.action?.kind === 'build' ? 'Find in build menu'
        : item.action?.kind === 'layer' ? `Open ${item.action.layer[0].toUpperCase()}${item.action.layer.slice(1)} Layer`
          : item.action?.kind === 'finance' ? 'Open Finance' : 'Open City Needs';
      if (node !== cursor) this.recommendations.insertBefore(node, cursor);
      cursor = node.nextElementSibling;
    }
    for (const [key, entry] of this.rows) if (!kept.has(key)) { entry.node.remove(); this.rows.delete(key); }
    let empty = this.recommendations.querySelector('.advisor-empty');
    if (report.advice.length) empty?.remove();
    else if (!empty) {
      empty = document.createElement('li'); empty.className = 'advisor-empty';
      const image = document.createElement('img'); image.src = MODERN_CATEGORY_ICONS.Parks; image.alt = '';
      const heading = document.createElement('h3'); heading.textContent = this.city?.resources.population ? 'A little peace at town hall.' : 'Your future residents are all potential.';
      const note = document.createElement('p'); note.textContent = this.city?.resources.population ? 'No urgent recommendations. Enjoy this suspiciously quiet moment.' : 'Once people move in, their needs and recommendations will appear here.';
      empty.append(image, heading, note); this.recommendations.append(empty);
    }
    if (anchor?.isConnected) this.recommendations.scrollTop = scroll + anchor.getBoundingClientRect().top - anchorTop;
    else this.recommendations.scrollTop = scroll;
    if (focusedKey && !focused?.isConnected) {
      const next = this.rows.get(focusedKey)?.node.querySelector<HTMLButtonElement>('button');
      (next ?? this.dialog.querySelector<HTMLButtonElement>('.advisor-close'))?.focus({ preventScroll: true });
    }
  }
}
