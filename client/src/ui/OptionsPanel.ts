import { attachScrollHint } from './scrollHint.js';
import { DEFAULT_CULTURE_ID, normalizeCultureId } from '@cityzen/shared';
import { CAMERA_VIEWS, type CameraView } from '../scene/CameraController.js';
import { CELL_METRES, TOWN_GRID_SIZES } from '@cityzen/shared';
import { CITY_STYLES, onCityStylesChanged, type CityStyleId } from '../world/CityStyle.js';
import { getCulture, listCultures, onCulturesChanged } from '../cart/cultureRegistry.js';
import { DEFAULT_TERRAIN_RELIEF, MAX_TERRAIN_RELIEF } from '../world/terrainScale.js';
import { DAY_CYCLE_SOURCES, type DayCycleSource } from '../scene/DayCycle.js';
import { DEFAULT_REAL_WORLD_MAPS } from '../realmap/realMapGate.js';
import { DEFAULT_HISTORICAL_SYMBOLS, HISTORICAL_SYMBOLS_OPTIONS, type HistoricalSymbolsSetting } from '../world/historicalSymbols.js';
import { EraPicker } from './EraPicker.js';
import { eraOptions } from './eraOptions.js';
import { SECONDARY_ART_ICONS } from './secondaryToolbarIcons.js';
import { MODERN_CATEGORY_ICONS, MODERN_SERVICE_ICONS } from './modernToolbarIcons.js';

export interface GameOptions {
  showGrid: boolean;
  showCars: boolean;
  maxCars: number;
  cameraSpeed: number;
  shadowsEnabled: boolean;
  /** Glow round lights, colour grading and lens falloff. */
  postEffects: boolean;
  /** Photographed street surfaces and ambient occlusion in explore mode. */
  streetLook: boolean;
  /** Draw the scene at a lower resolution while the game runs slowly. */
  adaptiveResolution: boolean;
  cityStyle: CityStyleId;
  /** Active Year & Culture scenario preset (from built-in Modern or mounted DLC carts). */
  cultureId: string;
  cameraView: CameraView;
  /** The clock the sun follows. */
  dayCycle: DayCycleSource;
  /** Controls Nazi-era visual symbols in 1930s historical scenarios. */
  historicalSymbols: HistoricalSymbolsSetting;
  /** Optional real-world map view of the World Map (MapLibre + OpenStreetMap tiles). Off by default. */
  realWorldMaps: boolean;
  /** Cars drive with headlights on by day too; at night they always have them on. */
  dayHeadlights: boolean;
  /** Building heights, percent. */
  skyline: number;
  /** Hills and valleys, percent of their true height: 0 flat, 200 twice as steep. */
  terrainRelief: number;
  crossings: boolean;
  trees: boolean;
  /** Show pop-up toast notifications for city events; alerts remain in the Alerts inbox. */
  showToasts: boolean;
  unlimitedMoney: boolean;
  soundEnabled: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  /** City noise: traffic, birds, waves, construction and horns. */
  ambienceVolume: number;
  musicEnabled: boolean;
  sfxEnabled: boolean;
  ambienceEnabled: boolean;
}

/** The sound settings the quick sound control can change. */
export type SoundOptions = Pick<GameOptions, 'soundEnabled' | 'musicEnabled' | 'sfxEnabled' | 'ambienceEnabled'>;

const OPTIONS_KEY = 'cityzen_options';

const DEFAULT_OPTIONS: GameOptions = {
  showGrid: true,
  showCars: true,
  maxCars: 20,
  cameraSpeed: 30,
  shadowsEnabled: true,
  postEffects: true,
  streetLook: true,
  adaptiveResolution: true,
  cityStyle: 'classic',
  cultureId: DEFAULT_CULTURE_ID,
  cameraView: 'hero',
  dayCycle: 'relaxed',
  historicalSymbols: DEFAULT_HISTORICAL_SYMBOLS,
  realWorldMaps: DEFAULT_REAL_WORLD_MAPS,
  dayHeadlights: false,
  skyline: 100,
  terrainRelief: DEFAULT_TERRAIN_RELIEF,
  crossings: true,
  trees: true,
  showToasts: true,
  unlimitedMoney: false,
  soundEnabled: true,
  masterVolume: 50,
  musicVolume: 70,
  sfxVolume: 80,
  ambienceVolume: 80,
  musicEnabled: true,
  sfxEnabled: true,
  ambienceEnabled: true,
};

function selectOptions(items: Record<string, { label: string }>): string {
  return Object.entries(items).map(([id, { label }]) => `<option value="${id}">${label}</option>`).join('');
}

export interface OptionsChangeReason { cultureChanged?: boolean; changedKeys?: readonly (keyof GameOptions)[] }
export type OptionsChangeCallback = (options: GameOptions, reason?: OptionsChangeReason) => void;
const CATEGORIES = [
  { id: 'world', label: 'Your world', note: 'Set the scene', icon: SECONDARY_ART_ICONS.planTown },
  { id: 'view', label: 'View & traffic', note: 'Find your good angle', icon: SECONDARY_ART_ICONS.explore },
  { id: 'graphics', label: 'Picture & performance', note: 'Make it shine. Or fly.', icon: SECONDARY_ART_ICONS.perspective },
  { id: 'sound', label: 'Sound', note: 'Give the town a voice', icon: MODERN_SERVICE_ICONS.art_culture },
  { id: 'play', label: 'Play your way', note: 'A little mayoral licence', icon: MODERN_SERVICE_ICONS.government },
] as const;
type Category = typeof CATEGORIES[number]['id'];

export class OptionsPanel {
  private overlay: HTMLDivElement;
  private options: GameOptions;
  /** Saved DLC culture/style awaiting async DLC mount on page reload. */
  private pendingCultureId: string | null = null;
  private pendingCityStyle: CityStyleId | null = null;
  private townSizeCard: HTMLElement | null = null;
  private townSizeCurrentEl: HTMLElement | null = null;
  private townSizeSelect: HTMLSelectElement | null = null;
  private townSizeBtn: HTMLButtonElement | null = null;
  onExpandTownSize: ((targetSize: number) => Promise<void> | void) | null = null;
  private onChange: OptionsChangeCallback;
  private lastNotified: GameOptions;
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  private notifyFrame = 0;
  private explicitCultureChange = false;
  private activeCategory: Category = 'world';
  private scrollPositions = new Map<Category, number>();
  private unsubscribers: Array<() => void> = [];
  private culturePicker: EraPicker;
  private styleOptionsKey = '';
  private returnFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement, onChange: OptionsChangeCallback) {
    this.onChange = onChange;
    this.options = this.loadOptions();
    this.lastNotified = { ...this.options };

    this.overlay = document.createElement('div');
    this.overlay.className = 'menu-overlay';
    this.overlay.style.display = 'none';
    const row = (id: string, label: string, options: string) => `<div class="option-row"><label for="${id}">${label}</label><select id="${id}">${options}</select></div>`;
    const range = (id: string, label: string, min: number, max: number, step: number) => `<div class="option-row"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" /><span class="option-value" id="${id}-val"></span></div>`;
    const toggle = (id: string, label: string, note: string) => `<label class="option-toggle"><input type="checkbox" id="${id}" /><span><strong>${label}</strong><small>${note}</small></span></label>`;
    const heading = (icon: string, title: string, note: string) => `<div class="options-page-heading"><img src="${icon}" alt="" /><div><h3>${title}</h3><p>${note}</p></div></div>`;
    this.overlay.innerHTML = `
      <div class="options-panel options-game" role="dialog" aria-modal="true" aria-labelledby="options-title" tabindex="-1">
        <header class="options-game-header"><img src="${SECONDARY_ART_ICONS.autoMaintain}" alt="" /><div><span>A few executive preferences.</span><h2 id="options-title">Options</h2><p>Your town. Your taste. Your suspiciously specific settings.</p></div><button type="button" class="hud-button menu-close-btn" id="opt-close" aria-label="Close Options">×</button></header>
        <div class="options-game-body">
          <aside class="options-sidebar">
            <div class="options-categories" role="tablist" aria-label="Options categories" aria-orientation="vertical">${CATEGORIES.map(category => `<button type="button" role="tab" id="options-tab-${category.id}" data-category="${category.id}" aria-controls="options-page-${category.id}" aria-selected="${category.id === 'world'}" tabindex="${category.id === 'world' ? 0 : -1}"><img src="${category.icon}" alt="" /><span><strong>${category.label}</strong><small>${category.note}</small></span></button>`).join('')}</div>
            <div class="options-sidebar-note"><img src="${MODERN_CATEGORY_ICONS.Parks}" alt="" /><p>Even a dream city has preferences.</p></div>
          </aside>
          <div class="options-pages">
            <section class="options-page" id="options-page-world" role="tabpanel" aria-labelledby="options-tab-world" tabindex="0">
              ${heading(SECONDARY_ART_ICONS.planTown, 'Set the scene', 'A different era. A different skyline. Still your town.')}
              <div class="options-setting-card"><div class="option-row"><label for="opt-culture">Era &amp; Culture</label><div class="era-picker" id="opt-culture-picker"><button type="button" class="era-picker-trigger" id="opt-culture"></button></div></div>${row('opt-style', 'City Style', '')}${row('opt-day-cycle', 'Day Cycle', selectOptions(DAY_CYCLE_SOURCES))}${row('opt-historical-symbols', 'Historical Symbols', selectOptions(HISTORICAL_SYMBOLS_OPTIONS))}<p class="options-help">Controls Nazi-era emblems and boycott slogans in 1930s historical scenarios. Auto substitutes neutral emblems in Germany and Austria.</p></div>
              <div class="options-setting-card">${range('opt-skyline', 'Skyline Height', 50, 180, 10)}${range('opt-terrain', 'Terrain Height', 0, MAX_TERRAIN_RELIEF, 25)}<p class="options-help">Landscape changes settle when you pause or release the slider.</p></div>
              <div class="options-setting-card" id="opt-town-size-card" hidden>
                <div class="option-row">
                  <label for="opt-town-size-target">Town Size <span id="opt-town-size-current" class="options-note"></span></label>
                  <div style="display:flex;gap:8px;align-items:center;">
                    <select id="opt-town-size-target"></select>
                    <button type="button" id="opt-town-size-grow" class="options-btn-primary">Enlarge</button>
                  </div>
                </div>
                <p class="options-help">Grows the town grid outward while keeping your streets and buildings centered. Cannot be undone.</p>
              </div>
              <div class="options-toggle-grid">${toggle('opt-trees', 'Trees', 'A little green between the grand plans.')}${toggle('opt-real-world-maps', 'Real-world maps', 'Adds a Real map tab to the World Map with real streets and places. Off: nothing extra is downloaded.')}</div>
            </section>
            <section class="options-page" id="options-page-view" role="tabpanel" aria-labelledby="options-tab-view" tabindex="0" hidden>
              ${heading(SECONDARY_ART_ICONS.explore, 'Find your good angle', 'A view to admire. Traffic to blame on someone else.')}
              <div class="options-setting-card">${row('opt-view', 'Camera (V)', selectOptions(CAMERA_VIEWS))}${range('opt-cam-speed', 'Camera Speed', 10, 80, 5)}${range('opt-max-cars', 'Max Cars', 0, 50, 5)}</div>
              <div class="options-toggle-grid">${toggle('opt-grid', 'Show Grid', 'For the straight-line enthusiasts.')}${toggle('opt-cars', 'Traffic &amp; Boats', 'Keep the streets and waterways moving.')}${toggle('opt-day-headlights', 'Day Headlights', 'Night lights stay on automatically.')}${toggle('opt-crossings', 'Crosswalks', 'A little order at street level.')}</div>
            </section>
            <section class="options-page" id="options-page-graphics" role="tabpanel" aria-labelledby="options-tab-graphics" tabindex="0" hidden>
              ${heading(SECONDARY_ART_ICONS.perspective, 'Make it shine', 'Find the sweet spot between pretty and pleasantly smooth.')}
              <div class="options-toggle-grid">${toggle('opt-shadows', 'Shadows', 'Give the architecture a little depth.')}${toggle('opt-post', 'Glow &amp; Grading', 'Lights, colour, a little atmosphere.')}${toggle('opt-street-look', 'Street Detail &amp; AO', 'Richer surfaces and shading in explore mode.')}${toggle('opt-resolution', 'Auto Resolution', 'Soften the picture when needed to keep things smooth.')}</div>
              <div class="options-paper-note"><p>A little less sparkle can buy a smoother stroll.</p><small>Auto Resolution adapts to the game’s frame rate.</small></div>
            </section>
            <section class="options-page" id="options-page-sound" role="tabpanel" aria-labelledby="options-tab-sound" tabindex="0" hidden>
              ${heading(MODERN_SERVICE_ICONS.art_culture, 'Give the town a voice', 'A soundtrack for your plans. A volume knob for the rest.')}
              <div class="options-toggle-grid">${toggle('opt-sound', 'Sound', 'The master switch for all game audio.')}${toggle('opt-music-on', 'Music', 'A little accompaniment to your ambition.')}${toggle('opt-sfx-on', 'Effects', 'Building, alerts and little moments.')}${toggle('opt-ambience-on', 'City Noise', 'Traffic, birds, waves and construction.')}</div>
              <div class="options-setting-card">${range('opt-master-vol', 'Master Volume', 0, 100, 5)}${range('opt-music-vol', 'Music Volume', 0, 100, 5)}${range('opt-sfx-vol', 'Effects Volume', 0, 100, 5)}${range('opt-ambience-vol', 'City Noise Volume', 0, 100, 5)}</div>
            </section>
            <section class="options-page" id="options-page-play" role="tabpanel" aria-labelledby="options-tab-play" tabindex="0" hidden>
              ${heading(MODERN_SERVICE_ICONS.government, 'A little mayoral licence', 'Choose how much paperwork comes with the power.')}
              <div class="options-toggle-grid">${toggle('opt-toasts', 'Event Toasts', 'Pop-up city news. Alerts stay in the inbox either way.')}${toggle('opt-unlimited', 'Unlimited Money', 'Build without watching the treasury.')}</div>
              <div class="options-paper-note"><p>Big ideas. Optional budget meetings.</p><small>Turn Unlimited Money off to return to the town budget.</small></div>
            </section>
          </div>
        </div>
        <footer class="options-game-footer"><p id="opt-status" role="status" aria-live="polite">Changes apply automatically.</p><div class="options-buttons"><button type="button" class="menu-btn" id="opt-reset">Reset Defaults</button><button type="button" class="menu-btn" id="opt-back">Back to game</button></div></footer>
      </div>`;
    parent.appendChild(this.overlay);
    this.townSizeCard = this.overlay.querySelector('#opt-town-size-card');
    this.townSizeCurrentEl = this.overlay.querySelector('#opt-town-size-current');
    this.townSizeSelect = this.overlay.querySelector('#opt-town-size-target');
    this.townSizeBtn = this.overlay.querySelector('#opt-town-size-grow');
    this.townSizeBtn?.addEventListener('click', () => {
      const target = Number(this.townSizeSelect?.value);
      if (Number.isFinite(target) && target > 0) void this.onExpandTownSize?.(target);
    });
    attachScrollHint(this.overlay.querySelector<HTMLElement>('.options-sidebar'));
    this.culturePicker = new EraPicker(this.overlay.querySelector('#opt-culture-picker')!, this.overlay.querySelector('#opt-culture')!);

    this.overlay.addEventListener('keydown', event => { if (event.key === 'Escape') this.hide(); event.stopPropagation(); });
    this.overlay.querySelectorAll<HTMLButtonElement>('[data-category]').forEach(button => {
      button.addEventListener('click', () => this.selectCategory(button.dataset.category as Category));
      button.addEventListener('keydown', event => {
        const index = CATEGORIES.findIndex(category => category.id === this.activeCategory);
        const target = (event.key === 'ArrowDown' || event.key === 'ArrowRight') ? (index + 1) % CATEGORIES.length : (event.key === 'ArrowUp' || event.key === 'ArrowLeft') ? (index + CATEGORIES.length - 1) % CATEGORIES.length : event.key === 'Home' ? 0 : event.key === 'End' ? CATEGORIES.length - 1 : -1;
        if (target >= 0) { event.preventDefault(); this.selectCategory(CATEGORIES[target].id); this.overlay.querySelector<HTMLElement>(`#options-tab-${CATEGORIES[target].id}`)!.focus({ preventScroll: true }); }
      });
    });

    if (typeof matchMedia !== 'undefined') {
      const mobile = matchMedia('(max-width: 740px)');
      const align = () => {
        this.overlay.querySelector('.options-categories')!.setAttribute('aria-orientation', mobile.matches ? 'horizontal' : 'vertical');
        this.alignCategory();
      };
      mobile.addEventListener('change', align);
      this.unsubscribers.push(() => mobile.removeEventListener('change', align));
      align();
    }

    // Click outside to close
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });

    this.overlay.querySelector('#opt-close')!.addEventListener('click', () => this.hide());
    this.overlay.querySelector('#opt-back')!.addEventListener('click', () => this.hide());
    this.overlay.querySelector('#opt-reset')!.addEventListener('click', () => {
      this.cancelQueued();
      this.explicitCultureChange = false;
      this.pendingCultureId = this.pendingCityStyle = null;
      this.options = { ...DEFAULT_OPTIONS };
      this.syncUI();
      this.queueApply();
    });

    // Bind change handlers
    this.bindCheckbox('opt-grid', 'showGrid');
    this.bindCheckbox('opt-cars', 'showCars');
    this.bindCheckbox('opt-crossings', 'crossings');
    this.bindCheckbox('opt-day-headlights', 'dayHeadlights');
    this.bindCheckbox('opt-trees', 'trees');
    this.bindCheckbox('opt-real-world-maps', 'realWorldMaps');
    this.bindCheckbox('opt-toasts', 'showToasts');
    this.bindSelect('opt-style', 'cityStyle');
    this.bindSelect('opt-view', 'cameraView');
    this.bindSelect('opt-day-cycle', 'dayCycle');
    this.bindSelect('opt-historical-symbols', 'historicalSymbols');

    this.culturePicker.onChange = () => {
      this.syncCulture(this.culturePicker.value);
      this.explicitCultureChange = true;
      this.queueApply(60);
    };

    this.unsubscribers.push(onCulturesChanged(() => {
      if (this.pendingCultureId && getCulture(this.pendingCultureId)) {
        const restored = getCulture(this.pendingCultureId)!;
        this.options.cultureId = restored.id;
        const targetStyle = (this.pendingCityStyle && this.pendingCityStyle in CITY_STYLES)
          ? this.pendingCityStyle
          : (restored.styleId && restored.styleId in CITY_STYLES)
            ? restored.styleId
            : restored.baseStyle;
        if (targetStyle && targetStyle in CITY_STYLES) {
          this.options.cityStyle = targetStyle;
        }
        this.pendingCultureId = null;
        this.pendingCityStyle = null;
        this.refreshCultureAndStyleSelects();
        this.syncUI();
        this.saveAndNotify(true);
        return;
      }
      if (!this.pendingCultureId && !getCulture(this.options.cultureId)) {
        this.options.cultureId = DEFAULT_CULTURE_ID;
        if (!(this.options.cityStyle in CITY_STYLES)) this.options.cityStyle = DEFAULT_OPTIONS.cityStyle;
        this.saveAndNotify(true);
      }
      this.refreshCultureAndStyleSelects();
      this.syncUI();
    }));
    this.unsubscribers.push(onCityStylesChanged(() => {
      if (this.pendingCityStyle && this.pendingCityStyle in CITY_STYLES) {
        this.options.cityStyle = this.pendingCityStyle;
        this.pendingCityStyle = null;
        this.refreshCultureAndStyleSelects();
        this.syncUI();
        this.saveAndNotify(true);
        return;
      }
      if (!(this.options.cityStyle in CITY_STYLES)) {
        this.options.cityStyle = DEFAULT_OPTIONS.cityStyle;
        this.saveAndNotify(true);
      }
      this.refreshCultureAndStyleSelects();
      this.syncUI();
    }));
    this.refreshCultureAndStyleSelects();
    this.bindRange('opt-skyline', 'skyline', 'opt-skyline-val');
    this.bindRange('opt-terrain', 'terrainRelief', 'opt-terrain-val');
    this.bindCheckbox('opt-shadows', 'shadowsEnabled');
    this.bindCheckbox('opt-post', 'postEffects');
    this.bindCheckbox('opt-street-look', 'streetLook');
    this.bindCheckbox('opt-resolution', 'adaptiveResolution');
    this.bindCheckbox('opt-unlimited', 'unlimitedMoney');
    this.bindCheckbox('opt-sound', 'soundEnabled');
    this.bindCheckbox('opt-music-on', 'musicEnabled');
    this.bindCheckbox('opt-sfx-on', 'sfxEnabled');
    this.bindCheckbox('opt-ambience-on', 'ambienceEnabled');
    this.bindRange('opt-max-cars', 'maxCars', 'opt-max-cars-val');
    this.bindRange('opt-cam-speed', 'cameraSpeed', 'opt-cam-speed-val');
    this.bindRange('opt-master-vol', 'masterVolume', 'opt-master-vol-val');
    this.bindRange('opt-music-vol', 'musicVolume', 'opt-music-vol-val');
    this.bindRange('opt-sfx-vol', 'sfxVolume', 'opt-sfx-vol-val');
    this.bindRange('opt-ambience-vol', 'ambienceVolume', 'opt-ambience-vol-val');

    this.syncUI();
    // Emit initial options
    this.onChange({ ...this.options });
  }

  show(): void {
    if (!this.isVisible()) this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.overlay.style.display = 'flex';
    this.syncUI();
    this.overlay.querySelector<HTMLElement>(`#options-tab-${this.activeCategory}`)!.focus({ preventScroll: true });
    this.alignCategory();
  }

  hide(): void {
    this.culturePicker.close();
    this.overlay.style.display = 'none';
    try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(this.options)); } catch { /* Runtime changes still work. */ }
    if (this.notifyTimer !== null || this.notifyFrame) this.queueApply();
    if (this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true });
  }

  isVisible(): boolean {
    return this.overlay.style.display !== 'none';
  }

  getOptions(): GameOptions {
    return { ...this.options };
  }

  /** Changes the Event Toasts toggle from outside the panel, saving it like the panel does. */
  setShowToasts(enabled: boolean): void {
    if (this.options.showToasts === enabled) return;
    this.options.showToasts = enabled;
    this.syncUI();
    this.saveAndNotify();
  }

  /** Changes some sound settings from outside the panel, saving them like the panel does. */
  updateSound(patch: Partial<SoundOptions>): void {
    Object.assign(this.options, patch);
    this.syncUI();
    this.saveAndNotify();
  }

  private syncUI(): void {
    (this.overlay.querySelector('#opt-grid') as HTMLInputElement).checked = this.options.showGrid;
    (this.overlay.querySelector('#opt-cars') as HTMLInputElement).checked = this.options.showCars;
    (this.overlay.querySelector('#opt-shadows') as HTMLInputElement).checked = this.options.shadowsEnabled;
    (this.overlay.querySelector('#opt-post') as HTMLInputElement).checked = this.options.postEffects;
    (this.overlay.querySelector('#opt-street-look') as HTMLInputElement).checked = this.options.streetLook;
    (this.overlay.querySelector('#opt-resolution') as HTMLInputElement).checked = this.options.adaptiveResolution;
    (this.overlay.querySelector('#opt-unlimited') as HTMLInputElement).checked = this.options.unlimitedMoney;
    (this.overlay.querySelector('#opt-sound') as HTMLInputElement).checked = this.options.soundEnabled;
    (this.overlay.querySelector('#opt-music-on') as HTMLInputElement).checked = this.options.musicEnabled;
    (this.overlay.querySelector('#opt-sfx-on') as HTMLInputElement).checked = this.options.sfxEnabled;
    (this.overlay.querySelector('#opt-ambience-on') as HTMLInputElement).checked = this.options.ambienceEnabled;

    (this.overlay.querySelector('#opt-crossings') as HTMLInputElement).checked = this.options.crossings;
    (this.overlay.querySelector('#opt-day-headlights') as HTMLInputElement).checked = this.options.dayHeadlights;
    (this.overlay.querySelector('#opt-trees') as HTMLInputElement).checked = this.options.trees;
    (this.overlay.querySelector('#opt-real-world-maps') as HTMLInputElement).checked = this.options.realWorldMaps === true;
    (this.overlay.querySelector('#opt-toasts') as HTMLInputElement).checked = this.options.showToasts;
    this.syncCulturePicker();
    (this.overlay.querySelector('#opt-style') as HTMLSelectElement).value = this.options.cityStyle;
    (this.overlay.querySelector('#opt-view') as HTMLSelectElement).value = this.options.cameraView;
    (this.overlay.querySelector('#opt-day-cycle') as HTMLSelectElement).value = this.options.dayCycle;
    (this.overlay.querySelector('#opt-historical-symbols') as HTMLSelectElement).value = this.options.historicalSymbols;
    (this.overlay.querySelector('#opt-skyline') as HTMLInputElement).value = String(this.options.skyline);
    this.overlay.querySelector('#opt-skyline-val')!.textContent = String(this.options.skyline);
    (this.overlay.querySelector('#opt-terrain') as HTMLInputElement).value = String(this.options.terrainRelief);
    this.overlay.querySelector('#opt-terrain-val')!.textContent = String(this.options.terrainRelief);

    const maxCarsEl = this.overlay.querySelector('#opt-max-cars') as HTMLInputElement;
    maxCarsEl.value = String(this.options.maxCars);
    this.overlay.querySelector('#opt-max-cars-val')!.textContent = String(this.options.maxCars);

    const camSpeedEl = this.overlay.querySelector('#opt-cam-speed') as HTMLInputElement;
    camSpeedEl.value = String(this.options.cameraSpeed);
    this.overlay.querySelector('#opt-cam-speed-val')!.textContent = String(this.options.cameraSpeed);

    const masterVolEl = this.overlay.querySelector('#opt-master-vol') as HTMLInputElement;
    masterVolEl.value = String(this.options.masterVolume);
    this.overlay.querySelector('#opt-master-vol-val')!.textContent = String(this.options.masterVolume);

    const musicVolEl = this.overlay.querySelector('#opt-music-vol') as HTMLInputElement;
    musicVolEl.value = String(this.options.musicVolume);
    this.overlay.querySelector('#opt-music-vol-val')!.textContent = String(this.options.musicVolume);

    const sfxVolEl = this.overlay.querySelector('#opt-sfx-vol') as HTMLInputElement;
    sfxVolEl.value = String(this.options.sfxVolume);
    this.overlay.querySelector('#opt-sfx-vol-val')!.textContent = String(this.options.sfxVolume);

    (this.overlay.querySelector('#opt-ambience-vol') as HTMLInputElement).value = String(this.options.ambienceVolume);
    this.overlay.querySelector('#opt-ambience-vol-val')!.textContent = String(this.options.ambienceVolume);
    for (const slider of this.overlay.querySelectorAll<HTMLInputElement>('input[type="range"]')) this.paintRange(slider);
  }

  private bindCheckbox(id: string, key: keyof GameOptions): void {
    const el = this.overlay.querySelector(`#${id}`) as HTMLInputElement;
    el.addEventListener('change', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this.options as any)[key] = el.checked;
      this.queueApply();
    });
  }

  private bindSelect(id: string, key: 'cityStyle' | 'cameraView' | 'dayCycle' | 'historicalSymbols'): void {
    const el = this.overlay.querySelector(`#${id}`) as HTMLSelectElement;
    el.addEventListener('change', () => {
      Object.assign(this.options, { [key]: el.value });
      this.queueApply();
    });
  }

  nextCameraView(): CameraView {
    const views = Object.keys(CAMERA_VIEWS) as CameraView[];
    this.options.cameraView = views[(views.indexOf(this.options.cameraView) + 1) % views.length];
    this.syncUI();
    this.saveAndNotify();
    return this.options.cameraView;
  }

  private bindRange(id: string, key: keyof GameOptions, valueId: string): void {
    const el = this.overlay.querySelector(`#${id}`) as HTMLInputElement;
    el.addEventListener('input', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this.options as any)[key] = Number(el.value);
      this.overlay.querySelector(`#${valueId}`)!.textContent = el.value;
      this.paintRange(el);
      this.queueApply(key === 'skyline' || key === 'terrainRelief' ? 160 : 16);
    });
    el.addEventListener('change', () => this.queueApply());
  }

  private syncCulturePicker(): void {
    const id = getCulture(this.options.cultureId) ? this.options.cultureId : DEFAULT_CULTURE_ID;
    this.culturePicker.update(eraOptions(listCultures()), id);
  }

  private refreshCultureAndStyleSelects(): void {
    const styles = Object.entries(CITY_STYLES).map(([id, style]) => [id, style.label]);
    const patch = (id: string, items: string[][], previous: string): string => {
      const signature = JSON.stringify(items);
      if (signature === previous) return previous;
      const select = this.overlay.querySelector<HTMLSelectElement>(`#${id}`)!;
      const value = select.value;
      const old = new Map(Array.from(select.options ?? []).map(option => [option.value, option]));
      const options = items.map(([key, label]) => { const option = old.get(key) ?? document.createElement('option'); option.value = key; option.textContent = label; return option; });
      select.replaceChildren(...options);
      select.value = value;
      return signature;
    };
    this.syncCulturePicker();
    this.styleOptionsKey = patch('opt-style', styles, this.styleOptionsKey);
  }

  private selectCategory(category: Category): void {
    const pages = this.overlay.querySelector<HTMLElement>('.options-pages')!;
    this.scrollPositions.set(this.activeCategory, pages.scrollTop);
    this.activeCategory = category;
    for (const item of CATEGORIES) {
      const selected = item.id === category;
      const button = this.overlay.querySelector<HTMLButtonElement>(`#options-tab-${item.id}`)!;
      button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1;
      this.overlay.querySelector<HTMLElement>(`#options-page-${item.id}`)!.hidden = !selected;
    }
    pages.scrollTop = this.scrollPositions.get(category) ?? 0;
    this.alignCategory();
  }

  private alignCategory(): void {
    const tabs = this.overlay.querySelector('.options-categories');
    if (tabs?.getAttribute('aria-orientation') !== 'horizontal') return;
    this.overlay.querySelector<HTMLElement>('.options-sidebar')!.scrollLeft = this.overlay.querySelector<HTMLElement>(`#options-tab-${this.activeCategory}`)!.offsetLeft;
  }

  private paintRange(slider: HTMLInputElement): void {
    const span = Number(slider.max) - Number(slider.min);
    slider.style.setProperty('--range-fill', `${span > 0 ? (slider.valueAsNumber - Number(slider.min)) / span * 100 : 0}%`);
  }

  /** Switches the active Year & Culture ruleset and applies its matching city style. */
  setCulture(cultureId: string): void {
    this.syncCulture(cultureId);
    this.cancelQueued();
    this.lastNotified = { ...this.options };
    this.explicitCultureChange = false;
    this.onChange({ ...this.options }, { cultureChanged: true });
  }

  /**
   * Aligns the panel's stored culture and matching city style with a town's own era
   * without triggering `onChange` (so entering a town never overwrites it with a stale option).
   */
  setTownSizeInfo(currentSize: number | null, canGrow: boolean): void {
    if (!this.townSizeCard || !this.townSizeCurrentEl || !this.townSizeSelect || !this.townSizeBtn) return;
    if (!currentSize) {
      this.townSizeCard.hidden = true;
      return;
    }
    this.townSizeCard.hidden = false;
    const m = currentSize * CELL_METRES;
    const dist = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
    this.townSizeCurrentEl.textContent = `(${currentSize}×${currentSize} · ${dist})`;
    const larger = TOWN_GRID_SIZES.filter((s) => s > currentSize);
    this.townSizeSelect.innerHTML = larger.length > 0
      ? larger.map((s) => {
          const lm = s * CELL_METRES;
          const ld = lm >= 1000 ? `${(lm / 1000).toFixed(1)} km` : `${lm} m`;
          return `<option value="${s}">${s}×${s} (${ld})</option>`;
        }).join('')
      : '<option value="">Max size reached</option>';
    const disabled = !canGrow || larger.length === 0;
    this.townSizeSelect.disabled = disabled;
    this.townSizeBtn.disabled = disabled;
  }

  syncCulture(cultureId: string): void {
    const canonicalId = normalizeCultureId(cultureId);
    const nextCulture = getCulture(canonicalId);
    if (!nextCulture && canonicalId !== DEFAULT_CULTURE_ID) {
      if (this.pendingCultureId !== canonicalId) {
        this.pendingCityStyle = null;
      }
      this.pendingCultureId = canonicalId;
      this.options.cultureId = canonicalId;
      this.syncUI();
      return;
    }
    this.pendingCultureId = null;
    this.pendingCityStyle = null;
    this.options.cultureId = nextCulture ? nextCulture.id : DEFAULT_CULTURE_ID;
    const targetStyle = nextCulture?.styleId ?? nextCulture?.baseStyle;
    if (targetStyle && targetStyle in CITY_STYLES) {
      this.options.cityStyle = targetStyle;
    } else if (!(this.options.cityStyle in CITY_STYLES)) {
      this.options.cityStyle = DEFAULT_OPTIONS.cityStyle;
    }
    try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(this.options)); } catch { /* Runtime changes still work. */ }
    this.syncUI();
  }

  private cancelQueued(): void {
    if (this.notifyTimer !== null) clearTimeout(this.notifyTimer);
    this.notifyTimer = null;
    if (this.notifyFrame) cancelAnimationFrame(this.notifyFrame);
    this.notifyFrame = 0;
  }

  private queueApply(delay = 0): void {
    this.cancelQueued();
    const status = this.overlay.querySelector('#opt-status')!;
    if (status.textContent !== 'Applying your tweaks…') status.textContent = 'Applying your tweaks…';
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      // Yield a paint before scene changes; the switch/slider responds immediately.
      this.notifyFrame = requestAnimationFrame(() => {
        this.notifyFrame = 0;
        this.notifyTimer = setTimeout(() => { this.notifyTimer = null; this.saveAndNotify(); }, 0);
      });
    }, delay);
  }

  private saveAndNotify(fullRefresh = false): void {
    this.cancelQueued();
    const changedKeys = (Object.keys(this.options) as (keyof GameOptions)[]).filter(key => this.options[key] !== this.lastNotified[key]);
    let remembered = true;
    try { localStorage.setItem(OPTIONS_KEY, JSON.stringify(this.options)); } catch { remembered = false; }
    const cultureChanged = this.explicitCultureChange;
    this.explicitCultureChange = false;
    if (fullRefresh || changedKeys.length || cultureChanged) {
      this.onChange({ ...this.options }, fullRefresh ? undefined : { changedKeys, ...(cultureChanged ? { cultureChanged: true } : {}) });
      this.lastNotified = { ...this.options };
    }
    this.overlay.querySelector('#opt-status')!.textContent = remembered ? 'Changes apply automatically.' : 'Applied for this session; storage is unavailable.';
  }

  dispose(): void {
    this.saveAndNotify();
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.overlay.remove();
  }

  private loadOptions(): GameOptions {
    try {
      const raw = localStorage.getItem(OPTIONS_KEY);
      if (!raw) return { ...DEFAULT_OPTIONS };
      const options = { ...DEFAULT_OPTIONS, ...JSON.parse(raw) } as GameOptions;
      options.cultureId = normalizeCultureId(options.cultureId);
      if (options.cultureId !== DEFAULT_CULTURE_ID && !getCulture(options.cultureId)) {
        this.pendingCultureId = options.cultureId;
      }
      if (!(options.cityStyle in CITY_STYLES)) {
        this.pendingCityStyle = options.cityStyle;
        options.cityStyle = DEFAULT_OPTIONS.cityStyle;
      }
      if (!(options.cameraView in CAMERA_VIEWS)) options.cameraView = DEFAULT_OPTIONS.cameraView;
      if (!(options.dayCycle in DAY_CYCLE_SOURCES)) options.dayCycle = DEFAULT_OPTIONS.dayCycle;
      if (!(options.historicalSymbols in HISTORICAL_SYMBOLS_OPTIONS)) options.historicalSymbols = DEFAULT_OPTIONS.historicalSymbols;
      options.realWorldMaps = options.realWorldMaps === true;
      return options;
    } catch {
      return { ...DEFAULT_OPTIONS };
    }
  }
}
