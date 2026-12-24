import { WEATHER_INFO, WEATHER_KINDS, type WeatherKind } from '../scene/WeatherSystem.js';

/**
 * Compact HUD pill for viewing and changing the current weather in both
 * City view and Street (Explore) view. Clicking opens a small popover with
 * Auto (seasonal) and all 7 weather modes.
 */
export class WeatherControl {
  private readonly wrap: HTMLDivElement;
  private readonly button: HTMLButtonElement;
  private readonly iconEl: HTMLSpanElement;
  private readonly labelEl: HTMLSpanElement;
  private readonly modeEl: HTMLSpanElement;
  private readonly panel: HTMLDivElement;
  private readonly autoBtn: HTMLButtonElement;
  private readonly kindButtons = new Map<WeatherKind, HTMLButtonElement>();
  private currentKind: WeatherKind = 'partly-cloudy';
  private autoMode = true;

  constructor(
    parent: HTMLElement,
    onSelect: (kind: WeatherKind | null) => void,
  ) {
    this.wrap = document.createElement('div');
    this.wrap.className = 'weather-control';

    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'weather-pill';
    this.button.setAttribute('aria-haspopup', 'true');
    this.button.setAttribute('aria-expanded', 'false');

    this.iconEl = document.createElement('span');
    this.iconEl.className = 'weather-pill-icon';
    this.iconEl.setAttribute('aria-hidden', 'true');

    this.labelEl = document.createElement('span');
    this.labelEl.className = 'weather-pill-label';

    this.modeEl = document.createElement('span');
    this.modeEl.className = 'weather-pill-mode';
    this.modeEl.textContent = 'Auto';

    this.button.append(this.iconEl, this.labelEl, this.modeEl);
    this.button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setOpen(this.panel.hidden);
    });

    this.panel = document.createElement('div');
    this.panel.className = 'weather-panel';
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'menu');
    this.panel.setAttribute('aria-label', 'Weather');
    this.panel.addEventListener('pointerdown', (e) => e.stopPropagation());

    this.autoBtn = document.createElement('button');
    this.autoBtn.type = 'button';
    this.autoBtn.className = 'weather-option weather-option-auto';
    this.autoBtn.setAttribute('role', 'menuitemradio');
    this.autoBtn.innerHTML = '<span class="weather-opt-icon" aria-hidden="true">🔄</span><span>Auto</span><small>Seasonal</small>';
    this.autoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelect(null);
      this.setOpen(false);
    });
    this.panel.appendChild(this.autoBtn);

    const divider = document.createElement('div');
    divider.className = 'weather-divider';
    this.panel.appendChild(divider);

    for (const kind of WEATHER_KINDS) {
      const info = WEATHER_INFO[kind];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'weather-option';
      btn.dataset.weather = kind;
      btn.setAttribute('role', 'menuitemradio');
      btn.innerHTML = `<span class="weather-opt-icon" aria-hidden="true">${info.icon}</span><span>${info.label}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(kind);
        this.setOpen(false);
      });
      this.kindButtons.set(kind, btn);
      this.panel.appendChild(btn);
    }

    this.wrap.append(this.button, this.panel);
    parent.appendChild(this.wrap);

    document.addEventListener('pointerdown', (e) => {
      if (!this.panel.hidden && !this.wrap.contains(e.target as Node)) this.setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && !this.panel.hidden) {
        e.stopImmediatePropagation();
        this.setOpen(false);
        this.button.focus();
      }
    }, true);

    this.sync(this.currentKind, this.autoMode);
  }

  sync(kind: WeatherKind, auto: boolean): void {
    this.currentKind = kind;
    this.autoMode = auto;
    const info = WEATHER_INFO[kind];
    this.iconEl.textContent = info.icon;
    this.labelEl.textContent = info.label;
    this.modeEl.hidden = !auto;
    this.button.title = `Weather: ${info.label}${auto ? ' (Auto)' : ''}`;
    this.button.setAttribute('aria-label', this.button.title);

    this.autoBtn.classList.toggle('is-active', auto);
    this.autoBtn.setAttribute('aria-checked', String(auto));
    for (const [k, btn] of this.kindButtons) {
      const active = !auto && k === kind;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    }
  }

  private setOpen(open: boolean): void {
    this.panel.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
  }
}
