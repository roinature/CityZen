import type { SoundOptions } from './OptionsPanel.js';

const SPEAKER = '<path d="M2.5 6h2.5l3.5-3v10l-3.5-3H2.5z" fill="currentColor" stroke="none"/>';
const WAVES = '<path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.5a6 6 0 0 1 0 9"/>';
const CROSS = '<path d="M11 6l4 4M15 6l-4 4"/>';
const icon = (muted: boolean) =>
  `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SPEAKER}${muted ? CROSS : WAVES}</svg>`;

const CHANNELS: { key: keyof SoundOptions; label: string; hint: string }[] = [
  { key: 'soundEnabled', label: 'All sound', hint: 'Mute everything' },
  { key: 'musicEnabled', label: 'Music', hint: 'Background tracks' },
  { key: 'sfxEnabled', label: 'Effects', hint: 'Building, alerts, engines' },
  { key: 'ambienceEnabled', label: 'City noise', hint: 'Traffic, birds, waves' },
];

/**
 * A speaker button in the HUD that opens a small panel of on/off switches
 * for all sound, music, effects and city noise. Volumes stay in Options.
 */
export class SoundControl {
  private readonly button: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private readonly inputs = new Map<keyof SoundOptions, HTMLInputElement>();
  private state: SoundOptions = { soundEnabled: true, musicEnabled: true, sfxEnabled: true, ambienceEnabled: true };

  constructor(parent: HTMLElement, onChange: (patch: Partial<SoundOptions>) => void, onMoreOptions: () => void) {
    const wrap = document.createElement('div');
    wrap.className = 'sound-control';

    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'hud-button hud-icon-button';
    this.button.setAttribute('aria-haspopup', 'true');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.addEventListener('click', () => this.setOpen(this.panel.hidden));

    this.panel = document.createElement('div');
    this.panel.className = 'sound-panel';
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'group');
    this.panel.setAttribute('aria-label', 'Sound');

    for (const { key, label, hint } of CHANNELS) {
      const row = document.createElement('label');
      row.className = `sound-switch${key === 'soundEnabled' ? ' sound-switch-all' : ''}`;
      row.innerHTML = `<span class="sound-switch-text"><span>${label}</span><small>${hint}</small></span>`;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.addEventListener('change', () => {
        const patch: Partial<SoundOptions> = { [key]: input.checked };
        // Turning a channel on while everything is muted should be heard.
        if (input.checked && key !== 'soundEnabled' && !this.state.soundEnabled) patch.soundEnabled = true;
        onChange(patch);
      });
      row.appendChild(input);
      this.inputs.set(key, input);
      this.panel.appendChild(row);
    }

    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'sound-more';
    more.textContent = 'Volume settings…';
    more.addEventListener('click', () => { this.setOpen(false); onMoreOptions(); });
    this.panel.appendChild(more);

    wrap.append(this.button, this.panel);
    parent.appendChild(wrap);

    document.addEventListener('pointerdown', e => {
      if (!this.panel.hidden && !wrap.contains(e.target as Node)) this.setOpen(false);
    });
    document.addEventListener('keydown', e => {
      if (e.code === 'Escape' && !this.panel.hidden) {
        e.stopImmediatePropagation();
        this.setOpen(false);
        this.button.focus();
      }
    }, true);

    this.render();
  }

  /** Shows the settings as they are now saved. */
  sync(options: SoundOptions): void {
    this.state = {
      soundEnabled: options.soundEnabled,
      musicEnabled: options.musicEnabled,
      sfxEnabled: options.sfxEnabled,
      ambienceEnabled: options.ambienceEnabled,
    };
    this.render();
  }

  private setOpen(open: boolean): void {
    this.panel.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
  }

  private render(): void {
    const { soundEnabled, musicEnabled, sfxEnabled, ambienceEnabled } = this.state;
    const muted = !soundEnabled || (!musicEnabled && !sfxEnabled && !ambienceEnabled);
    this.button.innerHTML = icon(muted);
    const label = muted ? 'Sound (muted)' : 'Sound';
    this.button.title = label;
    this.button.setAttribute('aria-label', label);
    for (const [key, input] of this.inputs) {
      input.checked = this.state[key];
      // Channel switches keep their setting but read as inactive while all sound is off.
      input.closest('label')!.classList.toggle('is-dimmed', key !== 'soundEnabled' && !soundEnabled);
    }
  }
}
