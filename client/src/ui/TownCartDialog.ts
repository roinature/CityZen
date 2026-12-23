import { CartError } from '../cart/cartFile.js';
import type { LandHolder } from '../network/p2p/LocalCityHost.js';

export interface ExportableTown { id: string; name: string; detail: string }
export interface ImportableTown { name: string; detail: string; holder: LandHolder | null }

interface Row { name: string; detail: string; warning?: string; checked: boolean; disabled?: boolean }

/** Picks which towns go into a cart, and which come out of one. */
export class TownCartDialog {
  private overlay = document.createElement('div');
  private title: HTMLElement;
  private text: HTMLElement;
  private picture: HTMLElement;
  /** Which row the picture shows; it goes on the cart while that row is ticked. */
  private pictured = -1;
  private towns: HTMLElement;
  private error: HTMLElement;
  private confirm: HTMLButtonElement;
  private cancel: HTMLButtonElement;
  /** Resolves false to leave the dialog open. */
  private action: ((chosen: number[]) => Promise<boolean>) | null = null;
  private busy = false;

  constructor(parent: HTMLElement) {
    this.overlay.className = 'menu-overlay cart-overlay';
    this.overlay.style.display = 'none';
    this.overlay.innerHTML = `
      <section class="menu-panel cart-panel" role="dialog" aria-modal="true" aria-labelledby="cart-title">
        <div class="menu-header">
          <h2 id="cart-title"></h2>
          <button type="button" class="hud-button menu-close-btn cart-close" aria-label="Close">×</button>
        </div>
        <p class="cart-text"></p>
        <figure class="cart-picture"><figcaption></figcaption></figure>
        <div class="cart-towns"></div>
        <div class="menu-status" role="alert"></div>
        <div class="menu-grid">
          <button type="button" class="menu-btn cart-cancel"></button>
          <button type="button" class="menu-btn menu-btn-primary cart-confirm"></button>
        </div>
      </section>`;
    parent.appendChild(this.overlay);
    this.title = this.overlay.querySelector('h2')!;
    this.text = this.overlay.querySelector('.cart-text')!;
    this.picture = this.overlay.querySelector('.cart-picture')!;
    this.towns = this.overlay.querySelector('.cart-towns')!;
    this.error = this.overlay.querySelector('.menu-status')!;
    this.confirm = this.overlay.querySelector('.cart-confirm')!;
    this.cancel = this.overlay.querySelector('.cart-cancel')!;
    this.cancel.onclick = () => this.hide();
    (this.overlay.querySelector('.cart-close') as HTMLButtonElement).onclick = () => this.hide();
    this.overlay.onclick = event => { if (event.target === this.overlay) this.hide(); };
    this.towns.onchange = () => this.refresh();
    this.confirm.onclick = () => void this.run();
  }

  /** `photo` shows the current town as the player sees it. */
  showExport(towns: readonly ExportableTown[], current: string | null, photo: HTMLCanvasElement | null, onExport: (ids: string[]) => Promise<boolean>): void {
    const known = towns.some(town => town.id === current);
    this.show('Export Cart',
      'Saves towns and their map in a picture. Friends can import it into CityZen, or look around the map in Cart Launcher. '
      + 'Send it as a file: apps that re-encode pictures remove the town.',
      towns.map(town => ({ ...town, checked: !known || town.id === current })), 'Export',
      chosen => onExport(chosen.map(i => towns[i].id)),
      photo ? { photo, row: towns.findIndex(town => town.id === current) } : null);
  }

  showImport(towns: readonly ImportableTown[], onImport: (chosen: number[]) => Promise<boolean>): void {
    this.show('Import Cart', 'Towns go on the same land they were built on, and become yours.', towns.map(({ name, detail, holder }) => ({
      name, detail,
      checked: !holder, disabled: !!holder && !holder.own,
      ...(holder ? { warning: holder.own ? `Replaces your town ${holder.name}, for good` : `${holder.name} is already on this land` } : {}),
    })), 'Import', onImport);
  }

  showError(err: unknown): void {
    this.show('Import Cart', messageFor(err), [], '', null);
  }

  hide(): void {
    if (this.busy) return;
    this.overlay.style.display = 'none';
    this.action = null;
  }

  isVisible(): boolean {
    return this.overlay.style.display !== 'none';
  }

  private show(title: string, text: string, rows: Row[], confirm: string, action: TownCartDialog['action'],
    picture: { photo: HTMLCanvasElement; row: number } | null = null): void {
    this.title.textContent = title;
    this.text.textContent = text;
    this.error.textContent = '';
    this.action = action;
    this.pictured = picture?.row ?? -1;
    this.picture.querySelector('canvas')?.remove();
    if (picture) {
      this.picture.prepend(picture.photo);
      this.picture.querySelector('figcaption')!.textContent = 'The picture is your view of the town. For another, close this and move the camera.';
    }
    this.towns.replaceChildren(...rows.map(row => {
      const label = document.createElement('label');
      label.className = 'cart-town';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = row.checked;
      box.disabled = !!row.disabled;
      const words = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = row.name;
      const detail = document.createElement('small');
      detail.textContent = row.detail;
      words.append(name, detail);
      if (row.warning) {
        const warning = document.createElement('small');
        warning.className = 'cart-warning';
        warning.textContent = row.warning;
        words.append(warning);
      }
      label.append(box, words);
      return label;
    }));
    this.confirm.textContent = confirm;
    this.confirm.hidden = !action;
    this.cancel.textContent = action ? 'Cancel' : 'Close';
    this.overlay.style.display = 'flex';
    this.refresh();
    (action ? this.confirm : this.cancel).focus();
  }

  private chosen(): number[] {
    return [...this.towns.querySelectorAll('input')].flatMap((box, i) => box.checked ? [i] : []);
  }

  private refresh(): void {
    this.picture.hidden = !this.chosen().includes(this.pictured);
    this.confirm.disabled = this.busy || !this.chosen().length;
    this.cancel.disabled = this.busy;
  }

  private async run(): Promise<void> {
    if (!this.action || this.busy) return;
    this.busy = true;
    this.error.textContent = '';
    this.refresh();
    let done = false;
    try {
      done = await this.action(this.chosen());
    } catch (err) {
      console.error('Cart failed:', err);
      this.error.textContent = messageFor(err);
    }
    this.busy = false;
    this.refresh();
    if (done) this.hide();
  }
}

function messageFor(err: unknown): string {
  return err instanceof CartError ? err.message : 'Something went wrong with the cart';
}
