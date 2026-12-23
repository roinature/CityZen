import {
  SHOPS, formatCash, type PlayerWallet, type ShopKind,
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
    const info = SHOPS[shop];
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
      const result = this.model.confirm();
      this.statusEl.textContent = result.ok ? result.message : result.error;
      this.statusEl.classList.toggle('shop-status-error', !result.ok);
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

    this.fitting.setLook(model.previewLook());
  }

  private card(item: ShopItem): HTMLElement {
    const wallet = this.wallet;
    const card = document.createElement('article');
    card.className = 'shop-item';
    const using = wallet.using(item.id);
    card.classList.toggle('shop-item-using', using);

    const name = document.createElement('h3');
    name.textContent = item.name;
    const note = document.createElement('p');
    note.className = 'shop-item-note';
    note.textContent = item.shop === 'laundry' ? `${item.note} · now: ${cleanlinessLabel(wallet.cleanliness).toLowerCase()}` : item.note;

    const owned = wallet.owns(item.id);
    const price = document.createElement('span');
    price.className = 'shop-item-price';
    price.textContent = owned ? 'Owned' : item.price ? formatCash(item.price) : 'Free';

    const button = document.createElement('button');
    button.className = 'hud-button shop-item-buy';
    button.dataset.item = item.id;
    button.textContent = this.action(item, owned, using);
    const short = owned ? 0 : item.price - wallet.cash;
    if (!wallet.available(item)) button.disabled = true;
    else if (short > 0) {
      button.disabled = true;
      button.textContent = `${formatCash(short)} short`;
    }
    button.addEventListener('click', () => {
      const result = wallet.buy(item.id);
      this.statusEl.textContent = result.ok ? this.receipt(item, owned) : result.error;
      this.statusEl.classList.toggle('shop-status-error', !result.ok);
    });

    const foot = document.createElement('div');
    foot.className = 'shop-item-foot';
    foot.append(price, button);
    card.append(this.preview(item), name, note, foot);
    return card;
  }

  /** What the button does, in a word or two. */
  private action(item: ShopItem, owned: boolean, using: boolean): string {
    switch (item.shop) {
      case 'clothes': return using ? 'Wearing' : owned ? 'Wear' : 'Buy';
      case 'cars': return using ? 'In use' : owned ? 'Use' : 'Buy';
      case 'guns': return using ? 'Put away' : owned ? 'Carry' : 'Buy';
      case 'tattoo': return owned ? 'Inked' : 'Get inked';
      case 'barber': return using ? 'Current' : 'Cut';
      case 'laundry': return this.wallet.cleanliness < 1 ? 'Wash' : 'Clean';
    }
  }

  private receipt(item: ShopItem, owned: boolean): string {
    const paid = owned || !item.price ? '' : ` · ${formatCash(item.price)} paid`;
    switch (item.shop) {
      case 'clothes': return `Wearing ${item.name}${paid}`;
      case 'cars': return `${item.name} is your car now: start Drive to take it out${paid}`;
      case 'guns': return this.wallet.using(item.id) ? `Carrying the ${item.name.toLowerCase()}${paid}` : `${item.name} put away`;
      case 'tattoo': return `${item.name} tattoo done${paid}`;
      case 'barber': return `${item.name} done${paid}`;
      case 'laundry': return `Fresh and clean${paid}`;
    }
  }

  /** A swatch of the item: its colours, or a mark for what has none. */
  private preview(item: ShopItem): HTMLElement {
    const box = document.createElement('div');
    box.className = `shop-item-preview shop-preview-${item.shop}`;
    box.setAttribute('aria-hidden', 'true');
    const band = (color: string, grow: number) => {
      const el = document.createElement('span');
      el.style.background = color;
      el.style.flexGrow = String(grow);
      box.append(el);
    };
    switch (item.shop) {
      case 'clothes': {
        const o = item.outfit ?? { jacket: 0x55574f, shirt: 0xa5563a, trousers: 0x33495c };
        band(hex(o.jacket), 3);
        band(hex(o.shirt), 1.2);
        band(hex(o.trousers), 3);
        break;
      }
      case 'barber':
        band(hex(item.hair.shade ?? 0x3a2a1f), 1);
        box.style.opacity = String(1 - (item.hair.crop ?? 0) * 0.6);
        break;
      case 'cars':
        band(hex(item.paint), 1);
        box.dataset.mark = item.car === 'kawasaki' ? '🏍' : item.car === 'gigant' ? '🚲' : '🚗';
        break;
      case 'tattoo': box.dataset.mark = TATTOO_MARKS[item.tattoo] ?? '✒'; break;
      case 'guns': box.dataset.mark = '🔫'; break;
      case 'laundry': box.dataset.mark = '🧺'; break;
    }
    return box;
  }
}
