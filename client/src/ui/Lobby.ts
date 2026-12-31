import { MODERN_LAYER_ICONS } from './modernToolbarIcons.js';

export interface LobbyOptions {
  initialName?: string;
  onEnterWorld(name: string): Promise<void>;
}

export class Lobby {
  private overlay = document.createElement('div');
  private input: HTMLInputElement;
  private statusEl: HTMLDivElement;

  constructor(parent: HTMLElement, options: LobbyOptions) {
    this.overlay.className = 'lobby-overlay';
    this.overlay.innerHTML = `
      <form class="lobby-panel">
        <div class="lobby-header">
          <img class="lobby-crest" src="${MODERN_LAYER_ICONS.surface}" alt="" draggable="false" />
          <div class="lobby-title-block">
            <span class="lobby-eyebrow">Welcome, Mayor</span>
            <h1>CityZen</h1>
          </div>
        </div>
        <p class="lobby-subtitle">Find a place on Earth to build your city.</p>
        <label class="lobby-field" for="player-name">
          <span class="lobby-label">Your name</span>
          <input id="player-name" aria-label="Your name" placeholder="Enter your name" maxlength="32" autocomplete="nickname" />
        </label>
        <button id="enter-world-btn" type="submit">
          <span>Explore Earth</span>
          <span class="lobby-btn-arrow" aria-hidden="true">→</span>
        </button>
        <div class="lobby-status" role="status" aria-live="polite"></div>
        <p class="lobby-aside">Your town. Your tempo.</p>
      </form>`;
    parent.append(this.overlay);

    this.input = this.overlay.querySelector<HTMLInputElement>('#player-name')!;
    this.input.value = options.initialName?.trim() || 'Player';
    const button = this.overlay.querySelector<HTMLButtonElement>('#enter-world-btn')!;
    this.statusEl = this.overlay.querySelector<HTMLDivElement>('.lobby-status')!;

    this.overlay.querySelector('form')!.onsubmit = async event => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      this.statusEl.classList.remove('error');
      this.statusEl.textContent = 'Loading Earth…';
      try {
        await options.onEnterWorld(this.input.value.trim() || 'Player');
        this.statusEl.textContent = '';
      } catch {
        this.statusEl.classList.add('error');
        this.statusEl.textContent = 'Could not load Earth. Try again.';
      } finally {
        button.disabled = false;
      }
    };
  }

  setName(name: string): void {
    this.input.value = name.trim() || 'Player';
  }

  show(errorMessage?: string): void {
    this.overlay.style.display = 'flex';
    if (errorMessage) {
      this.statusEl.classList.add('error');
      this.statusEl.textContent = errorMessage;
    } else {
      this.statusEl.classList.remove('error');
      this.statusEl.textContent = '';
    }
  }

  hide(): void { this.overlay.style.display = 'none'; }
  isVisible(): boolean { return this.overlay.style.display !== 'none'; }
}
