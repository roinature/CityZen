import type { CityListItem } from '@cityzen/shared';
import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';
import { MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';

export interface GameMenuCallbacks {
  onSave: () => void;
  onLoadCity: (cityId: string) => void;
  onRestart: () => void;
  onEndGame: () => void;
  onOptions: () => void;
  onPlanTown: () => void;
  onIntroduction?: () => void;
  onStreetNames?: () => void;
  onGallery?: () => void;
  onInvite?: () => void;
  onResume: () => void;
  onExportBackup?: () => void | Promise<void>;
  onImportBackup?: (rawJson: string) => void | Promise<void>;
  /** A native file picker, if there is one. Resolves null on cancel; returns null to use the browser's. */
  pickNativeBackup?: () => Promise<string | null> | null;
  /** Pack towns into a cart picture, and add towns from one. */
  onExportCart?: () => void;
  onImportCart?: () => void;
  fetchCities: () => Promise<CityListItem[]>;
  /** Names of the towns a map reset would delete. */
  getOwnTownNames: () => string[];
  onResetMap: () => void;
}

export class GameMenu {
  private overlay: HTMLDivElement;
  private callbacks: GameMenuCallbacks;
  private statusEl: HTMLDivElement;
  private menuPanel: HTMLDivElement;
  private loadPanel: HTMLDivElement;
  private resetPanel: HTMLDivElement;
  private confirmingAction: 'restart' | 'end' | null = null;
  private loadRequest = 0;
  private returnFocus: HTMLElement | null = null;
  private statusTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  private exporting = false;

  constructor(parent: HTMLElement, callbacks: GameMenuCallbacks) {
    this.callbacks = callbacks;

    this.overlay = document.createElement('div');
    this.overlay.className = 'menu-overlay game-menu-overlay';
    this.overlay.style.display = 'none';
    const shortcut = (action: string, label: string, detail: string, icon: string, wide = false) => `
      <button type="button" class="menu-btn game-menu-shortcut${wide ? ' game-menu-wide' : ''}" data-action="${action}" aria-label="${label}" aria-describedby="menu-desc-${action}">
        <img src="${icon}" alt="" /><span><strong class="game-menu-label">${label}</strong><small id="menu-desc-${action}">${detail}</small></span>
      </button>`;
    const header = (title: string, subtitle: string, id: string, close: string) => `
      <header class="menu-header game-menu-header"><img src="${SECONDARY_ART_ICONS.menu}" alt="" />
        <div><span class="game-menu-eyebrow">A moment, Mayor.</span><h2 id="${id}">${title}</h2><p>${subtitle}</p></div>${close}
      </header>`;
    this.overlay.innerHTML = `
      <div class="menu-panel game-menu-panel game-menu-main" id="menu-main-panel" role="dialog" aria-modal="true" aria-labelledby="game-menu-title" tabindex="-1">
        ${header('Game Menu', 'Big plans can take a breather.', 'game-menu-title', '<button type="button" class="hud-button menu-close-btn" data-action="resume" aria-label="Resume Game">×</button>')}
        <button type="button" class="menu-btn game-menu-resume" data-action="resume" aria-label="Resume Game">
          <img src="${SECONDARY_ART_ICONS.planTown}" alt="" /><span><strong>Resume Game</strong><small>Your town is waiting. Probably with requests.</small></span><b aria-hidden="true">↗</b>
        </button>
        <div class="game-menu-sections">
          <section><h3><span>01</span> Your next move</h3><div class="menu-grid game-menu-shortcuts">
            ${shortcut('save', 'Save Game', 'Put the paperwork somewhere safe.', SECONDARY_ART_ICONS.history)}
            ${shortcut('load', 'Load City', 'An old town. A fresh perspective.', MODERN_CATEGORY_ICONS.Zones)}
            ${shortcut('plan', 'Town Planner', 'A little urban ambition.', SECONDARY_ART_ICONS.planTown)}
            ${shortcut('introduction', 'Play Introduction', 'Get your mayoral bearings.', SECONDARY_ART_ICONS.explore)}
            ${shortcut('options', 'Options', 'Fine-tune your corner of the world.', SECONDARY_ART_ICONS.autoMaintain)}
            ${callbacks.onStreetNames ? shortcut('street-names', 'Street Atelier', 'Give those streets some character.', MODERN_CATEGORY_ICONS.Roads) : ''}
            ${callbacks.onGallery ? shortcut('gallery', 'Model Gallery', 'Admire the architecture.', MODERN_SERVICE_ICONS.art_culture) : ''}
          </div></section>
          <section><h3><span>02</span> Take your town with you</h3><div class="menu-grid game-menu-shortcuts">
            ${callbacks.onExportBackup ? shortcut('export-backup', 'Export Backup', 'Keep a little insurance.', SECONDARY_ART_ICONS.menu) : ''}
            ${callbacks.onImportBackup ? shortcut('import-backup', 'Import Backup', 'Bring back the master plan.', SECONDARY_ART_ICONS.menu) : ''}
            ${callbacks.onExportCart ? shortcut('export-cart', 'Export Cart…', 'A town you can pass around.', SECONDARY_ART_ICONS.planTown) : ''}
            ${callbacks.onImportCart ? shortcut('import-cart', 'Import Cart…', 'Unpack a new possibility.', MODERN_CATEGORY_ICONS.Zones) : ''}
            ${callbacks.onInvite ? shortcut('invite', 'Invite Friends', 'Good neighbours. Questionable zoning.', SECONDARY_ART_ICONS.townChat, true) : ''}
          </div><p class="game-menu-aside">A city worth building is a city worth keeping.</p></section>
        </div>
        <div class="menu-grid game-menu-departures">
          <button type="button" class="menu-btn menu-btn-danger" data-action="restart" aria-label="Restart City"><strong class="game-menu-label">Restart City</strong><small>Start this city over</small></button>
          <button type="button" class="menu-btn menu-btn-danger" data-action="end" aria-label="Exit to Earth"><strong class="game-menu-label">Exit to Earth</strong><small>Back to the bigger picture</small></button>
          <button type="button" class="menu-btn menu-btn-danger" data-action="reset-map" aria-label="Reset Map…"><strong class="game-menu-label">Reset Map…</strong><small>Reset all your towns</small></button>
        </div>
        <div class="menu-status" id="menu-status" role="status" aria-live="polite"></div>
        <footer class="menu-footer"><span class="app-version" title="Client build version">${__APP_VERSION__}</span><span class="menu-hint">ESC to close</span></footer>
      </div>
      <div class="menu-panel game-menu-panel game-menu-subpanel load-panel" id="menu-load-panel" style="display:none" role="dialog" aria-modal="true" aria-labelledby="game-load-title" tabindex="-1">
        ${header('Load City', 'Your next chapter might be one you already started.', 'game-load-title', '<button type="button" class="hud-button menu-close-btn" id="load-close-btn" aria-label="Close">×</button>')}
        <div class="game-menu-subtitle"><img src="${MODERN_CATEGORY_ICONS.Zones}" alt="" /><p>Pick a town. There’s always another street to fuss over.</p></div>
        <div class="load-city-list" id="load-city-list" role="region" aria-label="Saved cities" aria-busy="false" tabindex="0"><div class="load-loading">Looking through the town records…</div></div>
        <footer class="game-menu-subfooter"><p>Every town has unfinished business.</p><button type="button" class="menu-btn" id="load-back-btn">Back to menu</button></footer>
      </div>
      <div class="menu-panel game-menu-panel game-menu-subpanel reset-panel" id="menu-reset-panel" style="display:none" role="dialog" aria-modal="true" aria-labelledby="game-reset-title" tabindex="-1">
        ${header('Reset the whole map?', 'A very fresh start. Read the fine print.', 'game-reset-title', '<button type="button" class="hud-button menu-close-btn" data-action="reset-cancel" aria-label="Back to menu">×</button>')}
        <div class="game-menu-reset-body"><div class="game-menu-reset-paper"><img src="${SECONDARY_ART_ICONS.planTown}" alt="" />
          <h3>The whole drawing board.</h3><p id="reset-towns"></p>
          <p>You start again from the globe. This can't be undone, except from a backup. Friends keep their own towns.</p>
        </div>
        ${callbacks.onExportBackup ? '<button type="button" class="menu-btn game-menu-backup-first" data-action="export-backup"><strong class="game-menu-label">Export Backup First</strong></button>' : ''}
        <div class="menu-status" id="reset-status" role="status" aria-live="polite"></div></div>
        <footer class="game-menu-subfooter"><button type="button" class="menu-btn" data-action="reset-cancel">Cancel</button><button type="button" class="menu-btn menu-btn-danger" data-action="reset-confirm">Delete All Towns</button></footer>
      </div>`;
    parent.appendChild(this.overlay);

    this.statusEl = this.overlay.querySelector('#menu-status')!;
    this.menuPanel = this.overlay.querySelector('#menu-main-panel')!;
    this.loadPanel = this.overlay.querySelector('#menu-load-panel')!;
    this.resetPanel = this.overlay.querySelector('#menu-reset-panel')!;

    this.overlay.querySelector('#load-back-btn')!.addEventListener('click', () => {
      this.loadRequest++;
      this.loadPanel.style.display = 'none';
      this.menuPanel.style.display = '';
      this.menuPanel.querySelector<HTMLElement>('[data-action="load"]')!.focus({ preventScroll: true });
    });
    this.overlay.querySelector('#load-close-btn')!.addEventListener('click', () => this.hide());

    this.overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') this.hide();
      event.stopPropagation();
    });

    // Click outside panel to close
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });

    // Button handlers
    this.overlay.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = (btn as HTMLElement).dataset.action;
        if (action !== 'restart' && action !== 'end') {
          this.resetConfirmations();
        }
        switch (action) {
          case 'resume': this.hide(); this.callbacks.onResume(); break;
          case 'save': this.callbacks.onSave(); break;
          case 'load': void this.showLoadPanel(); break;
          case 'plan': this.hide(); this.callbacks.onPlanTown(); break;
          case 'introduction': this.hide(); this.callbacks.onIntroduction?.(); break;
          case 'options': this.hide(); this.callbacks.onOptions(); break;
          case 'street-names': this.hide(); this.callbacks.onStreetNames?.(); break;
          case 'gallery': this.hide(); this.callbacks.onGallery?.(); break;
          case 'invite': this.hide(); this.callbacks.onInvite?.(); break;
          case 'export-backup': void this.exportBackup(); break;
          case 'import-backup': this.promptImportBackup(); break;
          case 'export-cart': this.hide(); this.callbacks.onExportCart?.(); break;
          case 'import-cart': this.callbacks.onImportCart?.(); break;
          case 'reset-map': this.showResetPanel(); break;
          case 'reset-cancel': this.show(); break;
          case 'reset-confirm': this.hide(); this.callbacks.onResetMap(); break;
          case 'restart': this.handleConfirmAction('restart', 'Confirm Restart', () => this.callbacks.onRestart()); break;
          case 'end': this.handleConfirmAction('end', 'Confirm Exit', () => this.callbacks.onEndGame()); break;
        }
      });
    });
  }

  show(): void {
    if (!this.isVisible()) this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.loadRequest++;
    this.clearStatusTimers();
    this.resetConfirmations();
    this.overlay.style.display = 'flex';
    this.menuPanel.style.display = '';
    this.loadPanel.style.display = 'none';
    this.resetPanel.style.display = 'none';
    this.statusEl.textContent = '';
    this.menuPanel.querySelector<HTMLElement>('.game-menu-resume')!.focus({ preventScroll: true });
  }

  hide(): void {
    this.loadRequest++;
    this.resetConfirmations();
    this.overlay.style.display = 'none';
    if (this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true });
  }

  isVisible(): boolean {
    return this.overlay.style.display !== 'none';
  }

  private showResetPanel(): void {
    this.loadRequest++;
    const names = this.callbacks.getOwnTownNames();
    if (!names.length) {
      this.showStatus('You have no towns to reset');
      return;
    }
    this.menuPanel.style.display = 'none';
    this.loadPanel.style.display = 'none';
    this.resetPanel.style.display = '';
    this.resetPanel.querySelector<HTMLElement>('[data-action="reset-cancel"]')!.focus({ preventScroll: true });
    this.resetPanel.querySelector('#reset-towns')!.textContent = names.length === 1
      ? `This deletes your town, ${names[0]}, and everything in it.`
      : `This deletes your ${names.length} towns and everything in them: ${names.join(', ')}.`;
  }

  private async showLoadPanel(): Promise<void> {
    const request = ++this.loadRequest;
    this.menuPanel.style.display = 'none';
    this.resetPanel.style.display = 'none';
    this.loadPanel.style.display = '';
    this.loadPanel.querySelector<HTMLElement>('#load-back-btn')!.focus({ preventScroll: true });
    const list = this.overlay.querySelector<HTMLElement>('#load-city-list')!;
    list.setAttribute('aria-busy', 'true');
    const notice = (message: string) => {
      const node = document.createElement('div'); node.className = 'load-empty'; node.textContent = message; list.replaceChildren(node);
    };
    notice('Looking through the town records…');
    const current = () => request === this.loadRequest && this.isVisible() && this.loadPanel.style.display !== 'none';
    try {
      const cities = await this.callbacks.fetchCities();
      if (!current()) return;
      list.replaceChildren();
      if (!cities.length) { notice('No saved cities found. A blank page has its charms.'); return; }
      // Build large libraries a little at a time; yield between batches so the menu keeps drawing.
      for (let start = 0; start < cities.length; start += 60) {
        if (!current()) return;
        const batch = document.createDocumentFragment();
        for (const city of cities.slice(start, start + 60)) {
          const item = document.createElement('button'); item.type = 'button'; item.className = 'load-city-item';
          const image = document.createElement('img'); image.src = MODERN_CATEGORY_ICONS.Zones; image.alt = '';
          const words = document.createElement('span'); words.className = 'load-city-words';
          const name = document.createElement('strong'); name.className = 'load-city-name'; name.textContent = city.name;
          const stats = document.createElement('small'); stats.className = 'load-city-stats'; stats.textContent = `${city.buildingCount} buildings, ${city.playerCount} online`;
          words.append(name, stats); item.append(image, words);
          item.addEventListener('click', () => { this.hide(); this.callbacks.onLoadCity(city.id); }); batch.append(item);
        }
        list.append(batch);
        if (start + 60 < cities.length) await new Promise(resolve => requestAnimationFrame(resolve));
      }
    } catch { if (current()) notice('Failed to load city list. Head back and try again.'); }
    finally { if (current()) list.setAttribute('aria-busy', 'false'); }
  }

  showStatus(message: string): void {
    const status = this.resetPanel.style.display === 'none' ? this.statusEl : this.resetPanel.querySelector<HTMLDivElement>('#reset-status')!;
    const previous = this.statusTimers.get(status);
    if (previous !== undefined) clearTimeout(previous);
    status.textContent = message;
    this.statusTimers.set(status, setTimeout(() => { status.textContent = ''; this.statusTimers.delete(status); }, 3000));
  }

  private clearStatusTimers(): void {
    for (const timer of this.statusTimers.values()) clearTimeout(timer);
    this.statusTimers.clear();
  }

  private async exportBackup(): Promise<void> {
    if (this.exporting || !this.callbacks.onExportBackup) return;
    this.exporting = true;
    const buttons = [...this.overlay.querySelectorAll<HTMLButtonElement>('[data-action="export-backup"]')];
    for (const button of buttons) button.disabled = true;
    try { await this.callbacks.onExportBackup(); }
    catch { this.showStatus('Could not export backup. Try again.'); }
    finally { this.exporting = false; for (const button of buttons) button.disabled = false; }
  }

  dispose(): void { this.loadRequest++; this.clearStatusTimers(); this.overlay.remove(); }

  private promptImportBackup(): void {
    const picked = this.callbacks.pickNativeBackup?.();
    if (picked) {
      picked
        .then(async (text) => {
          if (text !== null) await this.callbacks.onImportBackup?.(text);
        })
        .catch(() => this.showStatus('Could not read backup file'));
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        await this.callbacks.onImportBackup?.(text);
      } catch {
        this.showStatus('Could not read backup file');
      }
    };
    input.click();
  }

  private resetConfirmations(): void {
    this.confirmingAction = null;
    const restartBtn = this.overlay.querySelector('[data-action="restart"]') as HTMLButtonElement | null;
    if (restartBtn) {
      restartBtn.querySelector('.game-menu-label')!.textContent = 'Restart City';
      restartBtn.setAttribute('aria-label', 'Restart City');
      restartBtn.classList.remove('menu-btn-confirm');
    }
    const endBtn = this.overlay.querySelector('[data-action="end"]') as HTMLButtonElement | null;
    if (endBtn) {
      endBtn.querySelector('.game-menu-label')!.textContent = 'Exit to Earth';
      endBtn.setAttribute('aria-label', 'Exit to Earth');
      endBtn.classList.remove('menu-btn-confirm');
    }
  }

  private handleConfirmAction(action: 'restart' | 'end', confirmLabel: string, onConfirm: () => void): void {
    if (this.confirmingAction === action) {
      this.resetConfirmations();
      onConfirm();
      this.hide();
      return;
    }
    this.resetConfirmations();
    this.confirmingAction = action;
    const btn = this.overlay.querySelector(`[data-action="${action}"]`) as HTMLButtonElement | null;
    if (btn) {
      btn.querySelector('.game-menu-label')!.textContent = confirmLabel;
      btn.setAttribute('aria-label', confirmLabel);
      btn.classList.add('menu-btn-confirm');
    }
  }
}
