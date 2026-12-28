import { DEFAULT_CULTURE_ID, normalizeCultureId } from '@cityzen/shared';
import { CAMERA_VIEWS, type CameraView } from '../scene/CameraController.js';
import { CITY_STYLES, onCityStylesChanged, type CityStyleId } from '../world/CityStyle.js';
import { getCulture, listCultures, onCulturesChanged } from '../cart/cultureRegistry.js';
import { DEFAULT_TERRAIN_RELIEF, MAX_TERRAIN_RELIEF } from '../world/terrainScale.js';
import { DAY_CYCLE_SOURCES, type DayCycleSource } from '../scene/DayCycle.js';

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

export type OptionsChangeCallback = (options: GameOptions, reason?: { cultureChanged?: boolean }) => void;

export class OptionsPanel {
  private overlay: HTMLDivElement;
  private options: GameOptions;
  /** Saved DLC culture/style awaiting async DLC mount on page reload. */
  private pendingCultureId: string | null = null;
  private pendingCityStyle: CityStyleId | null = null;
  private onChange: OptionsChangeCallback;

  constructor(parent: HTMLElement, onChange: OptionsChangeCallback) {
    this.onChange = onChange;
    this.options = this.loadOptions();

    this.overlay = document.createElement('div');
    this.overlay.className = 'menu-overlay';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = `
      <div class="options-panel">
        <div class="menu-header">
          <h2>Options</h2>
          <button type="button" class="hud-button menu-close-btn" id="opt-close" aria-label="Close Options">×</button>
        </div>
        <div class="options-list">
          <div class="option-row">
            <label for="opt-culture">Era &amp; Culture</label>
            <select id="opt-culture"></select>
          </div>
          <div class="option-row">
            <label for="opt-style">City Style</label>
            <select id="opt-style">${selectOptions(CITY_STYLES)}</select>
          </div>
          <div class="option-row">
            <label for="opt-view">Camera (V)</label>
            <select id="opt-view">${selectOptions(CAMERA_VIEWS)}</select>
          </div>
          <div class="option-row">
            <label for="opt-day-cycle">Day Cycle</label>
            <select id="opt-day-cycle">${selectOptions(DAY_CYCLE_SOURCES)}</select>
          </div>
          <div class="option-row">
            <label for="opt-skyline">Skyline Height</label>
            <input type="range" id="opt-skyline" min="50" max="180" step="10" />
            <span class="option-value" id="opt-skyline-val"></span>
          </div>
          <div class="option-row">
            <label for="opt-terrain">Terrain Height</label>
            <input type="range" id="opt-terrain" min="0" max="${MAX_TERRAIN_RELIEF}" step="25" />
            <span class="option-value" id="opt-terrain-val"></span>
          </div>
          <div class="option-row">
            <label for="opt-max-cars">Max Cars</label>
            <input type="range" id="opt-max-cars" min="0" max="50" step="5" />
            <span class="option-value" id="opt-max-cars-val"></span>
          </div>
          <div class="option-row">
            <label for="opt-cam-speed">Camera Speed</label>
            <input type="range" id="opt-cam-speed" min="10" max="80" step="5" />
            <span class="option-value" id="opt-cam-speed-val"></span>
          </div>
          <div class="options-toggle-grid">
            <label class="option-toggle"><input type="checkbox" id="opt-grid" /><span>Show Grid</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-cars" /><span>Traffic &amp; Boats</span></label>
            <label class="option-toggle" title="Cars always have their headlights on at night; this keeps them on by day too"><input type="checkbox" id="opt-day-headlights" /><span>Day Headlights</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-crossings" /><span>Crosswalks</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-trees" /><span>Trees</span></label>
            <label class="option-toggle" title="Show pop-up toast notifications for city events (alerts remain in the Alerts inbox)"><input type="checkbox" id="opt-toasts" /><span>Event Toasts</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-shadows" /><span>Shadows</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-post" /><span>Glow &amp; Grading</span></label>
            <label class="option-toggle" title="Detailed street textures and ambient occlusion in explore mode"><input type="checkbox" id="opt-street-look" /><span>Street Detail &amp; AO</span></label>
            <label class="option-toggle" title="Softens the picture when the game runs slowly, to keep it smooth"><input type="checkbox" id="opt-resolution" /><span>Auto Resolution</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-unlimited" /><span>Unlimited Money</span></label>
          </div>
          <div class="menu-divider"></div>
          <div class="options-toggle-grid">
            <label class="option-toggle"><input type="checkbox" id="opt-sound" /><span>Sound</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-music-on" /><span>Music</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-sfx-on" /><span>Effects</span></label>
            <label class="option-toggle"><input type="checkbox" id="opt-ambience-on" /><span>City Noise</span></label>
          </div>
          <div class="option-row">
            <label for="opt-master-vol">Master Volume</label>
            <input type="range" id="opt-master-vol" min="0" max="100" step="5" />
            <span class="option-value" id="opt-master-vol-val"></span>
          </div>
          <div class="option-row">
            <label for="opt-music-vol">Music Volume</label>
            <input type="range" id="opt-music-vol" min="0" max="100" step="5" />
            <span class="option-value" id="opt-music-vol-val"></span>
          </div>
          <div class="option-row">
            <label for="opt-sfx-vol">Effects Volume</label>
            <input type="range" id="opt-sfx-vol" min="0" max="100" step="5" />
            <span class="option-value" id="opt-sfx-vol-val"></span>
          </div>
          <div class="option-row">
            <label for="opt-ambience-vol">City Noise Volume</label>
            <input type="range" id="opt-ambience-vol" min="0" max="100" step="5" />
            <span class="option-value" id="opt-ambience-vol-val"></span>
          </div>
        </div>
        <div class="options-buttons">
          <button class="menu-btn" id="opt-back">Back</button>
          <button class="menu-btn" id="opt-reset">Reset Defaults</button>
        </div>
      </div>
    `;
    parent.appendChild(this.overlay);

    // Click outside to close
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });

    this.overlay.querySelector('#opt-close')!.addEventListener('click', () => this.hide());
    this.overlay.querySelector('#opt-back')!.addEventListener('click', () => this.hide());
    this.overlay.querySelector('#opt-reset')!.addEventListener('click', () => {
      this.options = { ...DEFAULT_OPTIONS };
      this.syncUI();
      this.saveAndNotify();
    });

    // Bind change handlers
    this.bindCheckbox('opt-grid', 'showGrid');
    this.bindCheckbox('opt-cars', 'showCars');
    this.bindCheckbox('opt-crossings', 'crossings');
    this.bindCheckbox('opt-day-headlights', 'dayHeadlights');
    this.bindCheckbox('opt-trees', 'trees');
    this.bindCheckbox('opt-toasts', 'showToasts');
    this.bindSelect('opt-style', 'cityStyle');
    this.bindSelect('opt-view', 'cameraView');
    this.bindSelect('opt-day-cycle', 'dayCycle');

    const cultureSelect = this.overlay.querySelector('#opt-culture') as HTMLSelectElement;
    cultureSelect.addEventListener('change', () => {
      this.setCulture(cultureSelect.value);
    });

    onCulturesChanged(() => {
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
        this.saveAndNotify();
        return;
      }
      if (!this.pendingCultureId && !getCulture(this.options.cultureId)) {
        this.options.cultureId = DEFAULT_CULTURE_ID;
        if (!(this.options.cityStyle in CITY_STYLES)) this.options.cityStyle = DEFAULT_OPTIONS.cityStyle;
        this.saveAndNotify();
      }
      this.refreshCultureAndStyleSelects();
      this.syncUI();
    });
    onCityStylesChanged(() => {
      if (this.pendingCityStyle && this.pendingCityStyle in CITY_STYLES) {
        this.options.cityStyle = this.pendingCityStyle;
        this.pendingCityStyle = null;
        this.refreshCultureAndStyleSelects();
        this.syncUI();
        this.saveAndNotify();
        return;
      }
      if (!(this.options.cityStyle in CITY_STYLES)) {
        this.options.cityStyle = DEFAULT_OPTIONS.cityStyle;
        this.saveAndNotify();
      }
      this.refreshCultureAndStyleSelects();
      this.syncUI();
    });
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
    this.onChange(this.options);
  }

  show(): void {
    this.overlay.style.display = 'flex';
    this.syncUI();
  }

  hide(): void {
    this.overlay.style.display = 'none';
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
    (this.overlay.querySelector('#opt-toasts') as HTMLInputElement).checked = this.options.showToasts;
    (this.overlay.querySelector('#opt-culture') as HTMLSelectElement).value = getCulture(this.options.cultureId)
      ? this.options.cultureId
      : DEFAULT_CULTURE_ID;
    (this.overlay.querySelector('#opt-style') as HTMLSelectElement).value = this.options.cityStyle;
    (this.overlay.querySelector('#opt-view') as HTMLSelectElement).value = this.options.cameraView;
    (this.overlay.querySelector('#opt-day-cycle') as HTMLSelectElement).value = this.options.dayCycle;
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
  }

  private bindCheckbox(id: string, key: keyof GameOptions): void {
    const el = this.overlay.querySelector(`#${id}`) as HTMLInputElement;
    el.addEventListener('change', () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this.options as any)[key] = el.checked;
      this.saveAndNotify();
    });
  }

  private bindSelect(id: string, key: 'cityStyle' | 'cameraView' | 'dayCycle'): void {
    const el = this.overlay.querySelector(`#${id}`) as HTMLSelectElement;
    el.addEventListener('change', () => {
      Object.assign(this.options, { [key]: el.value });
      this.saveAndNotify();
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
      this.saveAndNotify();
    });
  }

  private refreshCultureAndStyleSelects(): void {
    const cultureEl = this.overlay.querySelector('#opt-culture') as HTMLSelectElement | null;
    if (cultureEl) {
      cultureEl.replaceChildren();
      for (const c of listCultures()) {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.eraLabel ? `${c.name} (${c.eraLabel})` : c.name;
        cultureEl.appendChild(opt);
      }
    }
    const styleEl = this.overlay.querySelector('#opt-style') as HTMLSelectElement | null;
    if (styleEl) {
      styleEl.innerHTML = selectOptions(CITY_STYLES);
    }
  }

  /** Switches the active Year & Culture ruleset and applies its matching city style. */
  setCulture(cultureId: string): void {
    this.syncCulture(cultureId);
    this.onChange(this.options, { cultureChanged: true });
  }

  /**
   * Aligns the panel's stored culture and matching city style with a town's own era
   * without triggering `onChange` (so entering a town never overwrites it with a stale option).
   */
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
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(this.options));
    this.syncUI();
  }

  private saveAndNotify(): void {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(this.options));
    this.onChange(this.options);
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
      return options;
    } catch {
      return { ...DEFAULT_OPTIONS };
    }
  }
}
