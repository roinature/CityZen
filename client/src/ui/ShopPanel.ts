import {
  formatCash, getShopInfo, type CarModelId, type PlayerWallet, type ShopKind,
} from '../world/explore/PlayerWallet.js';
import { ShopPreviewModel } from './ShopPreviewModel.js';
import { ShopPreview } from './ShopPreview.js';

const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** The shop's counter: what it sells listed by name, and a 3D preview of the selected item on a turntable. */
export class ShopPanel {
  private overlay: HTMLDivElement;
  private iconEl: HTMLSpanElement;
  private titleEl: HTMLHeadingElement;
  private taglineEl: HTMLParagraphElement;
  private cashEl: HTMLSpanElement;
  private statusEl: HTMLParagraphElement;
  private shop: ShopKind | null = null;
  private panel: HTMLElement;
  private layout: HTMLDivElement;
  private list!: HTMLDivElement;
  private detailName!: HTMLHeadingElement;
  private detailNote!: HTMLParagraphElement;
  private detailStatus!: HTMLSpanElement;
  private detailAction!: HTMLButtonElement;
  private model: ShopPreviewModel;
  private preview: ShopPreview;
  /** Called when the player leaves the shop. */
  onClose: (() => void) | null = null;
  /** Called when the player buys or selects a vehicle at the dealership to pick it up outside. */
  onBuyCar: ((car: { id: string; model: CarModelId; paint: number; name: string }) => void) | null = null;

  constructor(parent: HTMLElement, private wallet: PlayerWallet) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'shop-overlay';
    this.overlay.hidden = true;
    // A click beside the gallery walks back out.
    this.overlay.addEventListener('pointerdown', e => { if (e.target === this.overlay) this.close(); });

    const panel = this.panel = document.createElement('section');
    panel.className = 'shop-panel shop-panel-preview';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');

    const header = document.createElement('header');
    header.className = 'shop-header';
    this.iconEl = document.createElement('span');
    this.iconEl.className = 'shop-icon';
    this.iconEl.setAttribute('aria-hidden', 'true');
    const heading = document.createElement('div');
    heading.className = 'shop-heading';
    this.titleEl = document.createElement('h2');
    this.taglineEl = document.createElement('p');
    heading.append(this.titleEl, this.taglineEl);
    const purse = document.createElement('div');
    purse.className = 'shop-cash';
    const purseLabel = document.createElement('span');
    purseLabel.className = 'shop-cash-label';
    purseLabel.textContent = 'Wallet';
    this.cashEl = document.createElement('span');
    this.cashEl.className = 'shop-cash-value';
    purse.append(purseLabel, this.cashEl);
    const leave = document.createElement('button');
    leave.className = 'hud-button shop-close';
    leave.textContent = 'Leave';
    leave.title = 'Leave the shop (Esc)';
    leave.addEventListener('click', () => this.close());
    header.append(this.iconEl, heading, purse, leave);

    this.statusEl = document.createElement('p');
    this.statusEl.className = 'shop-status';
    this.statusEl.setAttribute('aria-live', 'polite');

    this.model = new ShopPreviewModel(wallet);
    this.preview = new ShopPreview(this.model);
    this.layout = this.buildLayout();

    panel.append(header, this.layout, this.statusEl);
    this.overlay.append(panel);
    parent.appendChild(this.overlay);
    wallet.subscribe(() => { if (this.shop) this.render(); });
  }

  isOpen(): boolean {
    return this.shop !== null;
  }

  open(shop: ShopKind): void {
    const info = getShopInfo(shop);
    this.shop = shop;
    this.iconEl.textContent = info.icon;
    this.iconEl.style.background = info.color;
    this.titleEl.textContent = info.name;
    this.taglineEl.textContent = info.tagline;
    this.overlay.hidden = false;
    this.model.reset(shop);
    this.statusEl.textContent = this.model.openingStatus();
    this.statusEl.classList.remove('shop-status-error');
    this.list.setAttribute('aria-label', this.model.listLabel);
    this.preview.start();
    this.render();
    this.list.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.shop) return;
    this.shop = null;
    this.overlay.hidden = true;
    this.preview.stop();
    this.onClose?.();
  }

  private buildLayout(): HTMLDivElement {
    const root = document.createElement('div');
    root.className = 'clothes-layout';

    this.list = document.createElement('div');
    this.list.className = 'clothes-list';
    this.list.setAttribute('role', 'listbox');
    this.list.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      this.pick(this.model.step(event.key === 'ArrowDown' ? 1 : -1));
      this.list.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    });

    const fitting = document.createElement('div');
    fitting.className = 'clothes-fitting';
    const details = document.createElement('div');
    details.className = 'clothes-details';
    const text = document.createElement('div');
    text.className = 'clothes-details-text';
    this.detailName = document.createElement('h3');
    this.detailNote = document.createElement('p');
    this.detailNote.className = 'clothes-details-note';
    text.append(this.detailName, this.detailNote);
    this.detailStatus = document.createElement('span');
    this.detailStatus.className = 'clothes-details-status';
    this.detailAction = document.createElement('button');
    this.detailAction.type = 'button';
    this.detailAction.className = 'hud-button shop-item-buy clothes-details-action';
    this.detailAction.addEventListener('click', () => {
      const item = this.model.selected;
      const result = this.model.confirm();
      this.statusEl.textContent = result.ok ? result.message : result.error;
      this.statusEl.classList.toggle('shop-status-error', !result.ok);
      if (result.ok && item.shop === 'cars' && this.onBuyCar) {
        this.close();
        this.onBuyCar({ id: item.id, model: item.car, paint: item.paint, name: item.name });
      }
    });
    details.append(text, this.detailStatus, this.detailAction);
    fitting.append(this.preview.element, details);

    root.append(this.list, fitting);
    return root;
  }

  /** Puts an item on the preview only; nothing is bought or used until the action button. */
  private pick(id: string): void {
    if (!this.model.select(id)) return;
    this.render();
  }

  private render(): void {
    this.cashEl.textContent = formatCash(this.wallet.cash);
    const model = this.model;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.item;
    const selected = model.selected.id;
    this.list.replaceChildren(...model.rows().map(row => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'clothes-row';
      button.dataset.item = row.id;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(row.id === selected));
      button.classList.toggle('clothes-row-wearing', row.current);
      const swatch = document.createElement('span');
      swatch.className = 'clothes-swatch' + (row.swatch ? '' : ' clothes-swatch-mark');
      swatch.setAttribute('aria-hidden', 'true');
      if (row.swatch) {
        for (const color of row.swatch) {
          const band = document.createElement('span');
          band.style.background = hex(color);
          swatch.append(band);
        }
      }
      if (row.mark) swatch.dataset.mark = row.mark;
      const name = document.createElement('span');
      name.className = 'clothes-row-name';
      name.textContent = row.name;
      const pill = document.createElement('span');
      pill.className = 'clothes-pill' + (row.current ? ' clothes-pill-wearing' : row.owned ? ' clothes-pill-owned' : '');
      pill.textContent = row.pill;
      button.append(swatch, name, pill);
      button.addEventListener('click', () => this.pick(row.id));
      return button;
    }));
    if (focused && this.list.contains(document.activeElement)) {
      this.list.querySelector<HTMLButtonElement>(`button[data-item="${focused}"]`)?.focus({ preventScroll: true });
    }

    const item = model.selected;
    this.detailName.textContent = item.name;
    this.detailNote.textContent = model.note();
    this.detailStatus.textContent = model.status();
    const action = model.action();
    this.detailAction.textContent = action.label;
    this.detailAction.disabled = action.disabled;
    this.detailAction.title = action.reason;
    this.detailAction.dataset.item = item.id;

    this.preview.show();
  }
}
