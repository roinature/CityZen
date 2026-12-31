import { formatCalendarYear } from '@cityzen/shared';
import { nameWithoutYear, timelineOrder, type ResolvedDlcCatalogItem } from './dlcCatalogData.js';

/** Era cards pinned to a horizontal timeline, moved by swiping, the arrows or the slider above it. */
export class DlcTimeline {
  private track: HTMLElement;
  private slider: HTMLInputElement;
  private prev: HTMLButtonElement;
  private next: HTMLButtonElement;
  private label: HTMLElement;
  private stops: Array<{ id: string; label: string; el: HTMLElement }> = [];
  /** Where a smooth scroll is heading, so quick repeated steps add up. */
  private target: number | null = null;
  private settle?: ReturnType<typeof setTimeout>;
  private resize: ResizeObserver;

  constructor(host: HTMLElement) {
    host.innerHTML = `
      <div class="dlc-timeline-controls">
        <button type="button" class="dlc-btn dlc-btn-ghost dlc-timeline-prev" aria-label="Earlier era">←</button>
        <div class="dlc-timeline-scrub">
          <input type="range" class="dlc-timeline-slider" min="0" max="1" step="any" value="0" aria-label="Move through time" />
          <span class="dlc-timeline-label" aria-hidden="true"></span>
        </div>
        <button type="button" class="dlc-btn dlc-btn-ghost dlc-timeline-next" aria-label="Later era">→</button>
      </div>
      <div class="dlc-timeline-track" role="list" aria-label="Eras in order of time"></div>`;
    this.track = host.querySelector('.dlc-timeline-track')!;
    this.slider = host.querySelector('.dlc-timeline-slider')!;
    this.prev = host.querySelector('.dlc-timeline-prev')!;
    this.next = host.querySelector('.dlc-timeline-next')!;
    this.label = host.querySelector('.dlc-timeline-label')!;

    this.prev.onclick = () => this.step(-1);
    this.next.onclick = () => this.step(1);
    this.slider.oninput = () => {
      this.target = null;
      this.track.scrollTo({ left: this.slider.valueAsNumber * this.range, behavior: 'instant' });
    };
    // Arrow keys on the slider go era by era rather than by a sliver of the track.
    this.slider.onkeydown = event => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -4, PageUp: 4 }[event.key];
      if (!by) return;
      event.preventDefault();
      this.step(by);
    };
    this.track.onscroll = () => {
      this.sync();
      clearTimeout(this.settle);
      this.settle = setTimeout(() => { this.target = null; }, 150);
    };
    this.resize = new ResizeObserver(() => this.sync());
    this.resize.observe(this.track);
  }

  /** Redraws the cards, keeping the era in view where it is. */
  render(items: readonly ResolvedDlcCatalogItem[], card: (item: ResolvedDlcCatalogItem) => HTMLElement) {
    const shown = this.stops[this.current]?.id;
    const atStart = this.track.scrollLeft < 1;
    const thisYear = new Date().getFullYear();
    let todayPassed = false;
    this.stops = [];
    const nodes: HTMLElement[] = [];
    for (const item of timelineOrder(items)) {
      const { startYear, id, name } = item.entry;
      if (!todayPassed && (startYear === undefined || startYear > thisYear)) {
        todayPassed = true;
        const today = document.createElement('div');
        today.className = 'dlc-timeline-today';
        today.setAttribute('role', 'listitem');
        today.textContent = 'Today';
        nodes.push(today);
      }
      const year = startYear === undefined ? 'Undated' : formatCalendarYear(1, startYear);
      const el = document.createElement('div');
      el.className = 'dlc-timeline-stop';
      el.setAttribute('role', 'listitem');
      const pin = document.createElement('span');
      pin.className = 'dlc-timeline-year';
      pin.textContent = year;
      el.append(pin, card(item));
      nodes.push(el);
      this.stops.push({ id, label: `${year} · ${nameWithoutYear(name)}`, el });
    }
    this.track.replaceChildren(...nodes);
    // From the very start stay there, so packs that finish loading do not push the oldest era out of view.
    if (shown && !atStart) this.goTo(this.stops.findIndex(stop => stop.id === shown), 'instant');
    this.sync();
  }

  /** Brings an era into view. */
  show(id: string) {
    this.goTo(this.stops.findIndex(stop => stop.id === id), 'instant');
  }

  dispose() {
    clearTimeout(this.settle);
    this.resize.disconnect();
  }

  private get range() { return Math.max(0, this.track.scrollWidth - this.track.clientWidth); }

  private get progress() { return this.range ? Math.min(1, Math.max(0, this.track.scrollLeft / this.range)) : 0; }

  /** The era the slider points at: the first at one end, the last at the other, and always on screen. */
  private get current() { return Math.round(this.progress * (this.stops.length - 1)); }

  private step(by: number) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.goTo((this.target ?? this.current) + by, reduced ? 'instant' : 'smooth');
  }

  private goTo(index: number, behavior: ScrollBehavior) {
    if (index < 0 && behavior === 'instant') return;
    const last = this.stops.length - 1;
    const at = Math.max(0, Math.min(last, index));
    this.target = behavior === 'smooth' ? at : null;
    this.track.scrollTo({ left: last > 0 ? (at / last) * this.range : 0, behavior });
  }

  private sync() {
    const { progress, current } = this;
    const stop = this.stops[current];
    this.slider.value = String(progress);
    this.slider.style.setProperty('--fill', `${progress * 100}%`);
    this.slider.setAttribute('aria-valuetext', stop?.label ?? '');
    this.label.textContent = stop?.label ?? '';
    this.stops.forEach(({ el }, index) => el.classList.toggle('is-current', index === current));
    this.prev.disabled = progress <= 0.001;
    this.next.disabled = this.range === 0 || progress >= 0.999;
  }
}
