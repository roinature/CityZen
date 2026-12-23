import { CartError } from '../cart/cartFile.js';
import { FRAME_STYLES, type FrameStyle } from '../cart/frame.js';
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
  /** Shows what the cart will look like. Null when importing. */
  private preview: ((chosen: number[]) => Promise<HTMLCanvasElement>) | null = null;
  /** The row whose town is in the player's view; the cart shows that view while it is ticked. */
  private inView = -1;
  /** Counts previews asked for, so that a slow one can't replace a newer one. */
  private previews = 0;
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
        <div class="cart-towns"></div>
        <div class="cart-picture">
          <div class="cart-preview"></div>
          <div>
            <fieldset class="cart-frames">
              <legend>Cartridge</legend>
              ${[...FRAME_STYLES, ''].map(style => `<label><input type="radio" name="cart-frame" value="${style}"${style === 'classic' ? ' checked' : ''}>${style ? style[0].toUpperCase() + style.slice(1) : 'None'}</label>`).join('')}
            </fieldset>
            <small></small>
          </div>
        </div>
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
    this.towns.onchange = () => { this.refresh(); void this.redraw(); };
    this.picture.onchange = () => void this.redraw();
    this.confirm.onclick = () => void this.run();
  }

  /** `current` is the town in the player's view, if there is a photo of it to put on the cart. */
  showExport(
    towns: readonly ExportableTown[], current: string | null,
    preview: (ids: string[], frame: FrameStyle | null) => Promise<HTMLCanvasElement>,
    onExport: (ids: string[], frame: FrameStyle | null) => Promise<boolean>,
  ): void {
    const idsOf = (chosen: number[]) => chosen.map(i => towns[i].id);
    const known = towns.some(town => town.id === current);
    this.show('Export Cart',
      'Saves towns and their map in a picture. Friends can import it into CityZen, or look around the map in Cart Launcher. '
      + 'Send it as a file: apps that re-encode pictures remove the town.',
      towns.map(town => ({ ...town, checked: !known || town.id === current })), 'Export',
      chosen => onExport(idsOf(chosen), this.frame()),
      chosen => preview(idsOf(chosen), this.frame()), towns.findIndex(town => town.id === current));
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
    preview: TownCartDialog['preview'] = null, inView = -1): void {
    this.title.textContent = title;
    this.text.textContent = text;
    this.error.textContent = '';
    this.action = action;
    this.preview = preview;
    this.inView = inView;
    this.picture.hidden = !preview;
    this.picture.querySelector('.cart-preview')!.replaceChildren();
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
    void this.redraw();
    (action ? this.confirm : this.cancel).focus();
  }

  private frame(): FrameStyle | null {
    const style = this.picture.querySelector<HTMLInputElement>('input:checked')!.value;
    return FRAME_STYLES.find(s => s === style) ?? null;
  }

  private async redraw(): Promise<void> {
    const turn = ++this.previews, chosen = this.chosen();
    const place = this.picture.querySelector('.cart-preview')!;
    if (!this.preview || !chosen.length) {
      place.replaceChildren();
      return;
    }
    this.picture.querySelector('small')!.textContent = chosen.includes(this.inView)
      ? 'The picture is your view of the town. For another, close this and move the camera.'
      : 'The picture is a map. For a 3D view, include the town you are in.';
    try {
      const canvas = await this.preview(chosen);
      if (turn === this.previews) place.replaceChildren(canvas);
    } catch (err) {
      console.error('Could not draw the cart:', err);
      if (turn === this.previews) place.replaceChildren();
    }
  }

  private chosen(): number[] {
    return [...this.towns.querySelectorAll('input')].flatMap((box, i) => box.checked ? [i] : []);
  }

  private refresh(): void {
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
