import { MaslowNeed, MASLOW_NEEDS_ORDERED, type PopulationSummary } from '@cityzen/shared';
import { MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';

const NEEDS: Record<MaslowNeed, { label: string; hint: string; about: string; color: string; icon: string }> = {
  [MaslowNeed.PHYSIOLOGICAL]: { label: 'Basic services', hint: 'Physiological needs', about: 'The everyday essentials. A city needs its foundations.', color: '#e8a18d', icon: MODERN_SERVICE_ICONS.water },
  [MaslowNeed.SAFETY]: { label: 'Safety', hint: 'Safety needs', about: 'Safer streets. Fewer worried citizens.', color: '#dfba79', icon: MODERN_SERVICE_ICONS.police },
  [MaslowNeed.LOVE_BELONGING]: { label: 'Community', hint: 'Love & belonging', about: 'Somewhere to belong, not just sleep.', color: '#d5ce85', icon: MODERN_SERVICE_ICONS.government },
  [MaslowNeed.ESTEEM]: { label: 'Civic pride', hint: 'Esteem', about: 'A little dignity goes a long way.', color: '#b0c785', icon: MODERN_SERVICE_ICONS.art_culture },
  [MaslowNeed.COGNITIVE]: { label: 'Learning', hint: 'Cognitive needs', about: 'Keep curious minds occupied.', color: '#96bdd3', icon: MODERN_SERVICE_ICONS.education },
  [MaslowNeed.AESTHETIC]: { label: 'Public spaces', hint: 'Aesthetic needs', about: 'A town worth looking up for.', color: '#c4acd5', icon: MODERN_CATEGORY_ICONS.Parks },
  [MaslowNeed.SELF_ACTUALIZATION]: { label: 'Fulfilment', hint: 'Self-actualization', about: 'Room for a life beyond the commute.', color: '#daa8bc', icon: MODERN_SERVICE_ICONS.tourism },
};
const bounded = (value: number): number => Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;
const count = (value: number): string => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0).toLocaleString();

export class MaslowPanel {
  private overlay: HTMLDivElement;
  private panel: HTMLElement;
  private bars = new Map<MaslowNeed, HTMLElement>();
  private tracks = new Map<MaslowNeed, HTMLElement>();
  private values = new Map<MaslowNeed, HTMLElement>();
  private migrationEl: HTMLElement;
  private visible = false;
  private summary: PopulationSummary | null = null;
  private frame = 0;
  private migrationTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(parent: HTMLElement) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'maslow-overlay';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = `
      <div class="maslow-panel maslow-game" role="dialog" aria-modal="true" aria-labelledby="maslow-title" tabindex="-1">
        <header class="civic-mood-header">
          <img src="${MODERN_CATEGORY_ICONS.Parks}" alt="" />
          <div><span class="civic-mood-eyebrow">Homes are built. Belonging takes work.</span>
            <h2 id="maslow-title">City Needs</h2><p>Seven needs. A whole town of opinions.</p>
          </div>
          <button type="button" class="hud-button maslow-close" aria-label="Close City Needs">×</button>
        </header>
        <div class="maslow-content">
          <div class="maslow-overview">
            <section class="civic-mood-score">
              <span class="civic-mood-kicker">How life feels here</span>
              <div class="civic-mood-gauge">
                <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="civic-mood-track" cx="60" cy="60" r="49" /><circle class="civic-mood-fill" cx="60" cy="60" r="49" pathLength="100" stroke-dasharray="0 100" /></svg>
                <div><strong class="maslow-score">—</strong><span>average happiness</span></div>
              </div>
              <p class="maslow-population">Waiting for residents</p>
              <p class="civic-mood-caption">People, not just population.</p>
            </section>
            <section class="maslow-residents"><h3>Your neighbours</h3>
              <div class="maslow-age-grid">${[['children', 'Children'], ['teens', 'Teens'], ['youngAdults', 'Young adults'], ['adults', 'Adults'], ['elders', 'Elders']].map(([key, label]) => `<span><strong data-age="${key}">—</strong>${label}</span>`).join('')}</div>
            </section>
          </div>
          <section class="maslow-needs-section"><h3>The building blocks of a good life</h3>
            <div class="maslow-body">${MASLOW_NEEDS_ORDERED.map(need => {
              const meta = NEEDS[need];
              return `<div class="maslow-row" data-need="${need}" style="--need-color:${meta.color}">
                <img src="${meta.icon}" alt="" /><div class="maslow-need-words"><strong class="maslow-label" title="${meta.hint}">${meta.label}</strong><small>${meta.about}</small></div>
                <span class="maslow-value">—</span>
                <div class="maslow-bar-track" role="meter" aria-label="${meta.label}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="No residents yet"><div class="maslow-bar-fill"></div></div>
              </div>`;
            }).join('')}</div>
          </section>
        </div>
        <div class="maslow-migration" role="status" aria-live="polite">A good town gives people reasons to stay.</div>
        <footer class="civic-mood-footer"><p>Basic needs weigh more heavily in happiness. Fix the foundations first.</p><button type="button" class="maslow-back">Back to town</button></footer>
      </div>`;
    this.panel = this.overlay.querySelector('.maslow-panel')!;
    this.migrationEl = this.overlay.querySelector('.maslow-migration')!;
    for (const need of MASLOW_NEEDS_ORDERED) {
      const row = this.overlay.querySelector<HTMLElement>(`[data-need="${need}"]`)!;
      this.bars.set(need, row.querySelector('.maslow-bar-fill')!);
      this.tracks.set(need, row.querySelector('.maslow-bar-track')!);
      this.values.set(need, row.querySelector('.maslow-value')!);
    }
    this.overlay.addEventListener('click', event => { if (event.target === this.overlay) this.hide(); });
    this.overlay.addEventListener('keydown', event => { if (event.key === 'Escape') this.hide(); event.stopPropagation(); });
    this.overlay.querySelector('.maslow-close')!.addEventListener('click', () => this.hide());
    this.overlay.querySelector('.maslow-back')!.addEventListener('click', () => this.hide());
    parent.appendChild(this.overlay);
  }

  update(summary: PopulationSummary | null): void {
    this.summary = summary;
    if (!this.visible || this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); });
  }

  private text(el: Element, value: string): void { if (el.textContent !== value) el.textContent = value; }

  private paint(): void {
    const summary = this.summary;
    const populated = !!summary && summary.total > 0;
    const happiness = populated ? bounded(summary.averageHappiness) : 0;
    this.text(this.panel.querySelector('.maslow-score')!, populated ? `${happiness}%` : '—');
    const arc = `${happiness} 100`;
    const fill = this.panel.querySelector('.civic-mood-fill')!;
    if (fill.getAttribute('stroke-dasharray') !== arc) fill.setAttribute('stroke-dasharray', arc);
    this.text(this.panel.querySelector('.maslow-population')!, populated ? `${count(summary.total)} residents call this town home` : 'No residents yet. Plenty of potential.');
    for (const el of this.panel.querySelectorAll<HTMLElement>('[data-age]')) {
      this.text(el, populated ? count(summary[el.dataset.age as 'children' | 'teens' | 'youngAdults' | 'adults' | 'elders']) : '—');
    }
    for (const need of MASLOW_NEEDS_ORDERED) {
      const value = populated ? bounded(summary.averageMaslow[need]) : 0;
      const bar = this.bars.get(need)!;
      const transform = `scaleX(${value / 100})`;
      if (bar.style.transform !== transform) bar.style.transform = transform;
      this.text(this.values.get(need)!, populated ? `${value}%` : '—');
      const meter = this.tracks.get(need)!;
      if (populated) {
        if (meter.getAttribute('aria-valuenow') !== String(value)) meter.setAttribute('aria-valuenow', String(value));
      } else meter.removeAttribute('aria-valuenow');
      const text = populated ? `${value}% satisfaction` : 'No residents yet';
      if (meter.getAttribute('aria-valuetext') !== text) meter.setAttribute('aria-valuetext', text);
    }
  }

  showMigrationWarning(amount: number, direction: 'in' | 'out', cityName: string): void {
    if (this.migrationTimer !== null) clearTimeout(this.migrationTimer);
    this.migrationEl.textContent = direction === 'out' ? `${count(amount)} people migrating to ${cityName}` : `${count(amount)} people arriving from ${cityName}`;
    this.migrationEl.classList.toggle('is-outgoing', direction === 'out');
    this.migrationEl.classList.toggle('is-incoming', direction === 'in');
    this.migrationTimer = setTimeout(() => {
      this.migrationTimer = null;
      this.migrationEl.textContent = 'A good town gives people reasons to stay.';
      this.migrationEl.classList.remove('is-outgoing', 'is-incoming');
    }, 5000);
  }

  toggle(): void { if (this.visible) this.hide(); else this.show(); }
  show(): void { this.visible = true; this.overlay.style.display = 'flex'; this.paint(); this.panel.focus({ preventScroll: true }); }
  hide(): void { this.visible = false; cancelAnimationFrame(this.frame); this.frame = 0; this.overlay.style.display = 'none'; }
  isVisible(): boolean { return this.visible; }
  dispose(): void { this.hide(); if (this.migrationTimer !== null) clearTimeout(this.migrationTimer); this.overlay.remove(); }
}
