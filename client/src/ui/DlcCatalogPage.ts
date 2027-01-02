import { getActiveCulture, listCultures, MODERN_CULTURE, onActiveCultureChanged, onCulturesChanged } from '../cart/cultureRegistry.js';
import {
  MODERN_ENTRY,
  MODERN_EXTRAS_ID,
  modernExtrasItem,
  nameWithoutYear,
  resolveDlcCatalog,
  type RegistryCartEntry,
  type ResolvedDlcCatalogItem,
} from './dlcCatalogData.js';
import { isExtrasPackMounted, onExtraModelsChanged } from '../world/ExtraModels.js';
import { DlcTimeline } from './DlcTimeline.js';
import { escapeHtml, previewArtHtml } from './dlcPreviewArt.js';
import './styles/dlc-catalog.css';

export interface DlcCatalogCallbacks {
  /** Called when the player selects an installed Era DLC to play on Earth. */
  onSelectCulture(cultureId: string): void;
  /** Called when the player wants to import a `.cart.png` DLC file locally. */
  onImportCart?: () => void;
  /** Called when the player installs a DLC cart directly in-game from the Carts Registry. */
  onInstallRegistryCart?: (item: ResolvedDlcCatalogItem, cartUrl: string) => Promise<void>;
  /** Carts Registry base URL used to fetch `index.json` and `.cart.png` downloads. */
  importUrl?: string;
  /** Called when the page is closed to return to the world selection screen. */
  onClose?: () => void;
}

export class DlcCatalogPage {
  private overlay = document.createElement('div');
  private heroHost: HTMLElement;
  private timeline: DlcTimeline;
  private countEl: HTMLElement;
  private registryCarts: RegistryCartEntry[] = [];
  private registryLoaded = false;
  private registryLoading: Promise<void> | null = null;
  private installingIds = new Set<string>();
  private unsubList: () => void;
  private unsubActive: () => void;
  private unsubExtras: () => void;
  private extrasTimer?: ReturnType<typeof setTimeout>;

  constructor(parent: HTMLElement, private callbacks: DlcCatalogCallbacks) {
    this.overlay.className = 'dlc-catalog-overlay';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-labelledby', 'dlc-catalog-title');
    this.overlay.style.display = 'none';

    this.overlay.innerHTML = `
      <section class="dlc-catalog-shell">
        <header class="dlc-catalog-header">
          <div class="dlc-catalog-heading">
            <span class="dlc-catalog-eyebrow">New Era Expansions</span>
            <h2 id="dlc-catalog-title">CityZen Era DLCs</h2>
            <p class="dlc-catalog-subtitle">
              Step into a different century. Every Era DLC transforms buildings, road fleets, ships, street names, currency, and simulation rules.
            </p>
          </div>
          <div class="dlc-catalog-header-actions">
            <span class="dlc-catalog-count"></span>
            <button type="button" class="dlc-btn dlc-btn-secondary dlc-import-btn" hidden>Import .cart.png</button>
            <button type="button" class="dlc-btn dlc-btn-ghost dlc-back-btn">← Back to Earth</button>
          </div>
        </header>
        <div class="dlc-catalog-scroll">
          <div class="dlc-hero-host"></div>
          <div class="dlc-section-bar">
            <h3>Eras Through Time</h3>
            <span class="dlc-section-hint">Select any installed era to found a city on Earth, or drop in a <code>.cart.png</code> cart.</span>
          </div>
          <div class="dlc-timeline"></div>
        </div>
      </section>
    `;

    parent.append(this.overlay);
    this.heroHost = this.overlay.querySelector('.dlc-hero-host')!;
    this.timeline = new DlcTimeline(this.overlay.querySelector('.dlc-timeline')!);
    this.countEl = this.overlay.querySelector('.dlc-catalog-count')!;

    const backBtn = this.overlay.querySelector('.dlc-back-btn') as HTMLButtonElement;
    backBtn.onclick = () => this.hide();

    const importBtn = this.overlay.querySelector('.dlc-import-btn') as HTMLButtonElement;
    if (callbacks.onImportCart) {
      importBtn.hidden = false;
      importBtn.textContent = 'Import .cart.png';
      importBtn.title = 'Load a .cart.png DLC file from your device';
      importBtn.onclick = () => callbacks.onImportCart?.();
    } else if (callbacks.importUrl) {
      importBtn.hidden = false;
      importBtn.textContent = 'Open Carts Registry ↗';
      importBtn.title = `Open ${callbacks.importUrl}`;
      importBtn.onclick = () => {
        window.open(callbacks.importUrl, '_blank', 'noopener,noreferrer');
      };
    }

    this.overlay.onclick = event => {
      if (event.target === this.overlay) this.hide();
    };

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.isVisible()) {
        event.preventDefault();
        event.stopPropagation();
        this.hide();
      }
    });

    this.unsubList = onCulturesChanged(() => this.render());
    this.unsubExtras = onExtraModelsChanged(() => {
      // A pack brings dozens at once.
      this.extrasTimer ??= setTimeout(() => { this.extrasTimer = undefined; this.render(); }, 0);
    });
    this.unsubActive = onActiveCultureChanged(() => this.render());
    this.render();
  }

  /** The base game heads the page: always there to go back to, whatever is installed. */
  private renderHero(activeId: string): HTMLElement {
    const entry = MODERN_ENTRY;
    const isActive = activeId === MODERN_CULTURE.id;

    const hero = document.createElement('article');
    hero.className = 'dlc-hero-card';
    hero.style.setProperty('--dlc-accent', entry.accent);

    hero.innerHTML = `
      <div class="dlc-hero-art">
        ${previewArtHtml(entry)}
        <span class="dlc-ribbon">DEFAULT ERA</span>
      </div>
      <div class="dlc-hero-body">
        <div class="dlc-meta-row">
          <span class="dlc-year-pill">${escapeHtml(entry.eraLabel)}</span>
          <span class="dlc-status-pill is-installed">${isActive ? 'Selected Era' : 'Always Included'}</span>
        </div>
        <h3 class="dlc-hero-title">${escapeHtml(entry.name)}</h3>
        <p class="dlc-hero-tagline">${escapeHtml(entry.tagline)}</p>
        <p class="dlc-hero-desc">${escapeHtml(entry.description)}</p>
        <ul class="dlc-highlights">
          ${entry.highlights.map(h => `<li>${escapeHtml(h)}</li>`).join('')}
        </ul>
        <div class="dlc-hero-footer">
          <div class="dlc-stats">
            ${entry.stats.map(s => `<span class="dlc-stat-chip">${escapeHtml(s)}</span>`).join('')}
          </div>
          <div class="dlc-hero-cta"></div>
        </div>
      </div>
    `;

    const ctaHost = hero.querySelector('.dlc-hero-cta')!;
    ctaHost.append(this.makeActionButton({ entry, mounted: MODERN_CULTURE }, isActive, true), this.makeExtrasButton());
    return hero;
  }

  /** The pack of further vehicles, ships and buildings for the modern city. */
  private makeExtrasButton(): HTMLButtonElement {
    const item = modernExtrasItem(this.registryCarts);
    if (!isExtrasPackMounted(MODERN_EXTRAS_ID)) {
      const btn = this.makeActionButton(item, false, false);
      if (btn.textContent === 'Install from Registry') btn.textContent = 'Add Modern Extras';
      return btn;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dlc-btn dlc-btn-secondary';
    btn.textContent = 'Modern Extras installed';
    btn.disabled = true;
    return btn;
  }

  private renderCard(item: ResolvedDlcCatalogItem, activeId: string): HTMLElement {
    const { entry, mounted } = item;
    const isActive = Boolean(mounted && mounted.id === activeId);

    const card = document.createElement('article');
    card.className = `dlc-card${isActive ? ' is-selected' : ''}`;
    card.dataset.dlcId = entry.id;
    card.style.setProperty('--dlc-accent', entry.accent);

    card.innerHTML = `
      <div class="dlc-card-banner">
        ${previewArtHtml(entry)}
        ${entry.badge ? `<span class="dlc-badge">${escapeHtml(entry.badge)}</span>` : ''}
        <span class="dlc-status-pill ${mounted ? 'is-installed' : 'is-available'}">
          ${isActive ? 'Selected' : mounted ? 'Installed' : 'Cart'}
        </span>
      </div>
      <div class="dlc-card-body">
        <div class="dlc-card-top">
          <span class="dlc-year-pill">${escapeHtml(entry.eraLabel)}</span>
          <div class="dlc-swatches" title="Era palette">
            ${entry.swatches.map(c => `<i style="background:${escapeHtml(c)}"></i>`).join('')}
          </div>
        </div>
        <h4 class="dlc-card-title">${escapeHtml(nameWithoutYear(entry.name))}</h4>
        <p class="dlc-card-desc">${escapeHtml(entry.description)}</p>
        <div class="dlc-stats">
          ${entry.stats.map(s => `<span class="dlc-stat-chip">${escapeHtml(s)}</span>`).join('')}
        </div>
        <div class="dlc-card-footer"></div>
      </div>
    `;

    const footer = card.querySelector('.dlc-card-footer')!;
    footer.append(this.makeActionButton(item, isActive, false));
    return card;
  }

  private makeActionButton(item: ResolvedDlcCatalogItem, isActive: boolean, prominent: boolean): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    const name = nameWithoutYear(item.entry.name);
    if (item.mounted) {
      btn.className = `dlc-btn ${prominent ? 'dlc-btn-primary' : 'dlc-btn-install'}`;
      btn.textContent = isActive
        ? `Pick a Site for ${name} →`
        : `Play ${name} →`;
      btn.onclick = () => {
        this.callbacks.onSelectCulture(item.mounted!.id);
        this.hide();
      };
    } else if (this.callbacks.onInstallRegistryCart && this.callbacks.importUrl) {
      const installing = this.installingIds.has(item.entry.id);
      btn.className = `dlc-btn ${prominent ? 'dlc-btn-primary' : 'dlc-btn-secondary'}`;
      btn.textContent = installing ? 'Installing…' : 'Install from Registry';
      btn.title = `Download and install ${item.entry.name} directly into CityZen`;
      btn.disabled = installing;
      btn.onclick = () => {
        void this.installFromRegistry(item);
      };
    } else if (this.callbacks.importUrl) {
      const url = this.callbacks.importUrl;
      btn.className = 'dlc-btn dlc-btn-secondary';
      btn.textContent = 'Open Carts Registry ↗';
      btn.title = `Get ${item.entry.name} from Carts Registry`;
      btn.onclick = () => {
        window.open(url, '_blank', 'noopener,noreferrer');
      };
    } else {
      btn.className = 'dlc-btn dlc-btn-secondary';
      btn.textContent = this.callbacks.onImportCart ? 'Import DLC Cart' : item.entry.cartFilename;
      btn.title = `Load ${item.entry.cartFilename}`;
      btn.disabled = !this.callbacks.onImportCart;
      btn.onclick = () => this.callbacks.onImportCart?.();
    }
    return btn;
  }

  render(): void {
    const items = resolveDlcCatalog(listCultures(), this.registryCarts);
    const activeId = getActiveCulture().id;
    const installedCount = items.filter(i => i.mounted).length;
    this.countEl.textContent = `${installedCount} of ${items.length} installed`;

    this.heroHost.replaceChildren(this.renderHero(activeId));

    this.timeline.render(items, item => this.renderCard(item, activeId));
  }

  private resolveCartUrl(item: ResolvedDlcCatalogItem): string {
    const raw = this.callbacks.importUrl ?? '';
    const base = raw.endsWith('/') ? raw : `${raw}/`;
    const rel = item.registryCart?.path || `carts/${item.entry.cartFilename}`;
    return new URL(rel, base).href;
  }

  private async installFromRegistry(item: ResolvedDlcCatalogItem): Promise<void> {
    if (!this.callbacks.onInstallRegistryCart || this.installingIds.has(item.entry.id)) return;
    this.installingIds.add(item.entry.id);
    this.render();
    try {
      await this.loadRegistryIndex();
      const latest = item.entry.id === MODERN_EXTRAS_ID ? modernExtrasItem(this.registryCarts) :
        resolveDlcCatalog(listCultures(), this.registryCarts).find(i => i.entry.id === item.entry.id)
        ?? item;
      await this.callbacks.onInstallRegistryCart(latest, this.resolveCartUrl(latest));
    } finally {
      this.installingIds.delete(item.entry.id);
      this.render();
    }
  }

  private async loadRegistryIndex(): Promise<void> {
    if (this.registryLoaded || !this.callbacks.importUrl) return;
    if (this.registryLoading) return this.registryLoading;
    this.registryLoading = (async () => {
      try {
        const base = this.callbacks.importUrl!.endsWith('/')
          ? this.callbacks.importUrl!
          : `${this.callbacks.importUrl!}/`;
        const res = await fetch(`${base}index.json`);
        if (!res.ok) return;
        const data = (await res.json()) as { carts?: RegistryCartEntry[] };
        if (Array.isArray(data?.carts)) {
          this.registryCarts = data.carts;
          this.registryLoaded = true;
          this.render();
        }
      } catch {
        // Offline or registry unreachable; keep built-in catalog entries.
      } finally {
        this.registryLoading = null;
      }
    })();
    return this.registryLoading;
  }

  show(): void {
    this.render();
    this.overlay.style.display = 'flex';
    const activeId = getActiveCulture().id;
    const active = resolveDlcCatalog(listCultures(), this.registryCarts).find(item => item.mounted?.id === activeId);
    if (active) this.timeline.show(active.entry.id);
    void this.loadRegistryIndex();
  }

  hide(): void {
    if (this.overlay.style.display === 'none') return;
    this.overlay.style.display = 'none';
    this.callbacks.onClose?.();
  }

  isVisible(): boolean {
    return this.overlay.style.display !== 'none';
  }

  dispose(): void {
    this.unsubList();
    this.unsubActive();
    this.unsubExtras();
    clearTimeout(this.extrasTimer);
    this.timeline.dispose();
    this.overlay.remove();
  }
}
