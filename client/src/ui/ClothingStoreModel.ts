import {
  formatCash, itemsOf, shopItem,
  type Outfit, type PlayerLook, type PlayerWallet, type ShopItem,
} from '../world/explore/PlayerWallet.js';

/** A clothing shop item, as the outfit list shows it. */
export type ClothingItem = Extract<ShopItem, { shop: 'clothes' }>;

/** The colours the character came with, for the original outfit's swatch. */
const ORIGINAL: Outfit = { jacket: 0x55574f, shirt: 0xa5563a, trousers: 0x33495c };

/** A turn of the preview per pixel dragged, or per pixel of wheel. */
const DRAG_PER_PIXEL = 0.012;
const WHEEL_PER_PIXEL = 0.004;
/** How far the rotate buttons and arrow keys turn the preview. */
export const TURN_STEP = Math.PI / 8;

export interface OutfitRow {
  id: string;
  name: string;
  /** The pill at the end of the row: `Wearing`, `Owned`, or the price. */
  pill: string;
  wearing: boolean;
  owned: boolean;
  swatch: Outfit;
}

export interface OutfitAction {
  label: string;
  disabled: boolean;
  /** Why it is disabled, for the tooltip. */
  reason: string;
}

/**
 * What the clothing store shows, apart from the page: which outfit is on the
 * preview (trying one on changes nothing until Buy or Wear), and which way the
 * preview faces. The turn is kept while outfits are tried on, so they can be
 * compared from the back or the side.
 */
export class ClothingStoreModel {
  private selectedId: string | null = null;
  private yaw = 0;

  constructor(private wallet: PlayerWallet) {}

  private outfits(): ClothingItem[] {
    return itemsOf('clothes') as ClothingItem[];
  }

  /** The outfit the player has on. */
  wornId(): string {
    return this.outfits().find(item => this.wallet.using(item.id))?.id ?? 'outfit-original';
  }

  /** Opens on the outfit being worn, facing front. */
  reset(): void {
    this.selectedId = this.wornId();
    this.yaw = 0;
  }

  get selected(): ClothingItem {
    const item = this.selectedId ? shopItem(this.selectedId) : undefined;
    return item?.shop === 'clothes' ? item : this.outfits()[0];
  }

  /** Tries an outfit on the preview. Returns whether it is an outfit of this shop. */
  select(id: string): boolean {
    const item = shopItem(id);
    if (item?.shop !== 'clothes') return false;
    this.selectedId = id;
    return true;
  }

  /** Moves the selection up or down the list, stopping at its ends. */
  step(direction: number): string {
    const outfits = this.outfits();
    const index = outfits.findIndex(item => item.id === this.selected.id);
    const next = Math.max(0, Math.min(outfits.length - 1, index + Math.sign(direction)));
    this.selectedId = outfits[next].id;
    return this.selectedId;
  }

  rows(): OutfitRow[] {
    return this.outfits().map(item => {
      const owned = this.wallet.owns(item.id), wearing = this.wallet.using(item.id);
      return {
        id: item.id,
        name: item.name,
        pill: wearing ? 'Wearing' : owned ? 'Owned' : item.price ? formatCash(item.price) : 'Free',
        wearing,
        owned,
        swatch: item.outfit ?? ORIGINAL,
      };
    });
  }

  /** The look on the preview: the player as they are, in the selected outfit, without a gun in hand. */
  previewLook(): PlayerLook {
    const look = this.wallet.getLook();
    return { ...look, outfit: this.selected.outfit, gun: null };
  }

  /** The main button under the preview, following the shop's usual rules. */
  action(): OutfitAction {
    const item = this.selected, wallet = this.wallet;
    const owned = wallet.owns(item.id);
    if (wallet.using(item.id)) return { label: 'Wearing', disabled: true, reason: 'You are wearing this' };
    if (!wallet.available(item)) return { label: owned ? 'Wear' : 'Buy', disabled: true, reason: 'You already have this' };
    const short = owned ? 0 : item.price - wallet.cash;
    if (short > 0) return { label: `${formatCash(short)} short`, disabled: true, reason: `You are ${formatCash(short)} short` };
    return { label: owned ? 'Wear' : `Buy — ${formatCash(item.price)}`, disabled: false, reason: '' };
  }

  /** Price or ownership of the selected outfit, as shown beside its name. */
  status(): string {
    const item = this.selected;
    if (this.wallet.using(item.id)) return 'Wearing';
    if (this.wallet.owns(item.id)) return 'Owned';
    return item.price ? formatCash(item.price) : 'Free';
  }

  /** Buys or puts on the selected outfit. */
  confirm(): { ok: true; message: string } | { ok: false; error: string } {
    const item = this.selected;
    const paid = this.wallet.owns(item.id) || !item.price ? '' : ` · ${formatCash(item.price)} paid`;
    const result = this.wallet.buy(item.id);
    return result.ok ? { ok: true, message: `Wearing ${item.name}${paid}` } : { ok: false, error: result.error };
  }

  get rotation(): number { return this.yaw; }

  /** Turns the preview by `radians`, kept within one turn. */
  turn(radians: number): void {
    if (!Number.isFinite(radians)) return;
    const full = Math.PI * 2;
    this.yaw = ((this.yaw + radians) % full + full) % full;
  }

  drag(dxPixels: number): void { this.turn(dxPixels * DRAG_PER_PIXEL); }
  wheel(deltaPixels: number): void { this.turn(deltaPixels * WHEEL_PER_PIXEL); }
}
