import { formatCalendarYear } from '@cityzen/shared';
import { getActiveCulture, listCultures, onActiveCultureChanged, onCulturesChanged } from '../cart/cultureRegistry.js';
import {
  resolveDlcCatalog,
  type DlcCatalogEntry,
  type RegistryCartEntry,
  type ResolvedDlcCatalogItem,
} from './dlcCatalogData.js';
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

const EMBLEM_SVG: Record<DlcCatalogEntry['emblem'], string> = {
  abyssal: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="abyssal-sea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0e5273"/>
        <stop offset="100%" stop-color="#051c2c"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#abyssal-sea)"/>
    <path d="M52 0 L72 88 L98 88 L108 0 Z" fill="rgba(50,232,255,0.12)"/>
    <!-- Central biodome -->
    <path d="M44 74 A36 32 0 0 1 116 74 Z" fill="rgba(50,232,255,0.22)" stroke="#32e8ff" stroke-width="1.6"/>
    <path d="M62 74 A18 28 0 0 1 98 74" fill="none" stroke="#32e8ff" stroke-width="1" opacity="0.6"/>
    <rect x="0" y="74" width="160" height="14" fill="#072233"/>
    <!-- Spire & beacon -->
    <line x1="80" y1="22" x2="80" y2="42" stroke="#f5b841" stroke-width="1.8"/>
    <circle cx="80" cy="20" r="3" fill="#32e8ff"/>
    <!-- Warm habitat windows -->
    <rect x="64" y="64" width="8" height="5" rx="1" fill="#f5b841" opacity="0.85"/>
    <rect x="76" y="62" width="8" height="7" rx="1" fill="#f5b841" opacity="0.9"/>
    <rect x="88" y="64" width="8" height="5" rx="1" fill="#f5b841" opacity="0.85"/>
  </svg>`,
  ww2: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="ww2-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3c4734" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#1e241d" stop-opacity="0.95"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#ww2-sky)"/>
    <path d="M18 88 L46 20 L62 88 Z" fill="rgba(201,160,66,0.12)"/>
    <path d="M118 88 L98 14 L142 88 Z" fill="rgba(201,160,66,0.10)"/>
    <!-- Barrage balloon -->
    <ellipse cx="44" cy="24" rx="16" ry="8" fill="#a8afb5" opacity="0.88"/>
    <path d="M28 24 L20 18 L24 24 L20 30 Z" fill="#8b949b"/>
    <line x1="44" y1="32" x2="44" y2="74" stroke="#8b949b" stroke-width="0.9" stroke-dasharray="2 2"/>
    <!-- Chain Home Radar Mast -->
    <path d="M118 74 L124 20 L130 74 M114 26 L134 26 M117 42 L131 42 M116 58 L132 58" stroke="#c9a042" stroke-width="1.6" fill="none"/>
    <!-- Tank & bunker horizon silhouette -->
    <rect x="0" y="72" width="160" height="16" fill="#171b16"/>
    <rect x="64" y="62" width="28" height="10" rx="3" fill="#4f5a3c"/>
    <rect x="72" y="55" width="14" height="7" rx="2" fill="#3b442d"/>
    <line x1="86" y1="58" x2="102" y2="57" stroke="#c9a042" stroke-width="2.2"/>
    <!-- Allied star -->
    <polygon points="80,14 82,20 88,20 83,24 85,30 80,26 75,30 77,24 72,20 78,20" fill="#ecebe4" opacity="0.9"/>
  </svg>`,
  egypt: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="egypt-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e4e79"/>
        <stop offset="65%" stop-color="#c99b3b"/>
        <stop offset="100%" stop-color="#e3d1a7"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#egypt-sky)"/>
    <circle cx="122" cy="24" r="11" fill="#f7dd8c" opacity="0.92"/>
    <!-- Pyramids -->
    <polygon points="20,74 62,24 104,74" fill="#d9b048"/>
    <polygon points="62,24 104,74 74,74" fill="#b88d32"/>
    <polygon points="82,74 112,38 142,74" fill="#e3d1a7"/>
    <polygon points="112,38 142,74 122,74" fill="#c5ab76"/>
    <!-- Nile band -->
    <rect x="0" y="74" width="160" height="14" fill="#2d9ca8"/>
    <line x1="14" y1="80" x2="54" y2="80" stroke="#9be3ea" stroke-width="1.4" opacity="0.7"/>
    <line x1="94" y1="83" x2="144" y2="83" stroke="#9be3ea" stroke-width="1.4" opacity="0.7"/>
  </svg>`,
  rome: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <defs>
      <linearGradient id="rome-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#6e1e21"/>
        <stop offset="100%" stop-color="#2b1214"/>
      </linearGradient>
    </defs>
    <rect width="160" height="88" fill="url(#rome-sky)"/>
    <!-- Aqueduct top water & arches -->
    <rect x="8" y="34" width="144" height="5" fill="#29a8df"/>
    <rect x="8" y="39" width="144" height="8" fill="#d8cdb8"/>
    <path d="M12 76 V47 H148 V76 H134 V60 A8 8 0 0 0 118 60 V76 H102 V60 A8 8 0 0 0 86 60 V76 H70 V60 A8 8 0 0 0 54 60 V76 H38 V60 A8 8 0 0 0 22 60 V76 Z" fill="#d8cdb8"/>
    <rect x="0" y="74" width="160" height="14" fill="#42181a"/>
    <!-- Imperial gold laurel bar -->
    <rect x="44" y="16" width="72" height="3" rx="1.5" fill="#c9a666"/>
  </svg>`,
  custom: `<svg viewBox="0 0 160 88" aria-hidden="true" class="dlc-emblem-svg">
    <rect width="160" height="88" fill="#1e3142"/>
    <circle cx="80" cy="44" r="24" fill="none" stroke="#6cb899" stroke-width="2" opacity="0.8"/>
    <polygon points="80,22 86,44 80,66 74,44" fill="#6cb899" opacity="0.85"/>
    <polygon points="58,44 80,38 102,44 80,50" fill="#d8cdb8" opacity="0.7"/>
  </svg>`,
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function previewArtHtml(entry: DlcCatalogEntry, lazy = false): string {
  if (entry.previewImage) {
    const base = import.meta.env?.BASE_URL ?? '/';
    const src = `${base.endsWith('/') ? base : `${base}/`}${entry.previewImage}`;
    return `<img class="dlc-preview-img" src="${escapeHtml(src)}" alt="${escapeHtml(entry.name)} preview" decoding="async"${lazy ? ' loading="lazy"' : ''} />`;
  }
  return EMBLEM_SVG[entry.emblem];
}

export class DlcCatalogPage {
  private overlay = document.createElement('div');
  private heroHost: HTMLElement;
  private gridHost: HTMLElement;
  private countEl: HTMLElement;
  private registryCarts: RegistryCartEntry[] = [];
  private registryLoaded = false;
  private registryLoading: Promise<void> | null = null;
  private installingIds = new Set<string>();
  private unsubList: () => void;
  private unsubActive: () => void;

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
            <h3>All Era DLCs</h3>
            <span class="dlc-section-hint">Select any installed era to found a city on Earth, or drop in a <code>.cart.png</code> cart.</span>
          </div>
          <div class="dlc-grid"></div>
        </div>
      </section>
    `;

    parent.append(this.overlay);
    this.heroHost = this.overlay.querySelector('.dlc-hero-host')!;
    this.gridHost = this.overlay.querySelector('.dlc-grid')!;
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
    this.unsubActive = onActiveCultureChanged(() => this.render());
    this.render();
  }

  private renderHero(item: ResolvedDlcCatalogItem, activeId: string): HTMLElement {
    const { entry, mounted } = item;
    const isActive = Boolean(mounted && mounted.id === activeId);
    const yearText = formatCalendarYear(1, entry.startYear);

    const hero = document.createElement('article');
    hero.className = 'dlc-hero-card';
    hero.style.setProperty('--dlc-accent', entry.accent);

    hero.innerHTML = `
      <div class="dlc-hero-art">
        ${previewArtHtml(entry)}
        <span class="dlc-ribbon">NEW ERA DLC</span>
      </div>
      <div class="dlc-hero-body">
        <div class="dlc-meta-row">
          <span class="dlc-year-pill">${escapeHtml(yearText)} · ${escapeHtml(entry.eraLabel)}</span>
          <span class="dlc-status-pill ${mounted ? 'is-installed' : 'is-available'}">
            ${isActive ? 'Selected Era' : mounted ? 'Installed & Ready' : 'DLC Cart Available'}
          </span>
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
    ctaHost.append(this.makeActionButton(item, isActive, true));
    return hero;
  }

  private renderCard(item: ResolvedDlcCatalogItem, activeId: string): HTMLElement {
    const { entry, mounted } = item;
    const isActive = Boolean(mounted && mounted.id === activeId);
    const yearText = formatCalendarYear(1, entry.startYear);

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
          <span class="dlc-year-pill">${escapeHtml(yearText)} · ${escapeHtml(entry.eraLabel)}</span>
          <div class="dlc-swatches" title="Era palette">
            ${entry.swatches.map(c => `<i style="background:${escapeHtml(c)}"></i>`).join('')}
          </div>
        </div>
        <h4 class="dlc-card-title">${escapeHtml(entry.name)}</h4>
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
    if (item.mounted) {
      btn.className = `dlc-btn ${prominent ? 'dlc-btn-primary' : 'dlc-btn-install'}`;
      btn.textContent = isActive
        ? `Pick a Site for ${item.entry.name} →`
        : `Play ${item.entry.name} →`;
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

    const featured = items.find(i => i.entry.featured) ?? items[0];
    this.heroHost.replaceChildren();
    if (featured) {
      this.heroHost.append(this.renderHero(featured, activeId));
    }

    this.gridHost.replaceChildren();
    for (const item of items) {
      this.gridHost.append(this.renderCard(item, activeId));
    }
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
      const latest =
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
    this.overlay.remove();
  }
}
