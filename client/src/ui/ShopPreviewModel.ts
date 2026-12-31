import {
  CLASSIC_BODY, cleanlinessLabel, formatCash, getShopInfo, isGunWeaponItem, itemsOf, shopItem,
  type GunShape, type Outfit, type PlayerLook, type PlayerWallet, type ShopItem, type ShopKind,
} from '../world/explore/PlayerWallet.js';
import { AMMO_SPECS, isMeleeWeapon, usableItemSpec } from '../world/explore/WeaponSystem.js';

/** The colours the character came with, for the original outfit's swatch. */
const ORIGINAL: Outfit = { jacket: 0x55574f, shirt: 0xa5563a, trousers: 0x33495c };

/** A turn of the preview per pixel dragged, or per pixel of wheel. */
const DRAG_PER_PIXEL = 0.012;
const WHEEL_PER_PIXEL = 0.004;
/** How far the rotate buttons and arrow keys turn the preview. */
export const TURN_STEP = Math.PI / 8;

/** What the turntable shows for a shop. */
export type PreviewSubject = 'character' | 'gun' | 'vehicle' | 'horse';

export interface ShopRow {
  id: string;
  name: string;
  /** The pill at the end of the row: the price, `Owned`, or what it is to you now (`Wearing`, `In use`…). */
  pill: string;
  /** Whether this is what you wear, drive, carry or have now. */
  current: boolean;
  owned: boolean;
  /** Colours for the small swatch, or null for a mark. */
  swatch: number[] | null;
  /** A small mark for rows without colours. */
  mark: string;
}

export interface ShopAction {
  label: string;
  disabled: boolean;
  /** Why it is disabled, for the tooltip. */
  reason: string;
}

const TATTOO_MARKS: Record<string, string> = { anchor: '⚓', star: '★', bands: '☰', tear: '💧', rose: '🌹' };

const LIST_LABELS: Record<ShopKind, string> = {
  clothes: 'Outfits', barber: 'Cuts and colours', laundry: 'Services', tattoo: 'Tattoos', cars: 'Vehicles', guns: 'Guns', saddles: 'Saddles',
};

/**
 * What a shop shows, apart from the page: which item is on the preview
 * (picking one changes nothing until the action button is pressed), and which
 * way the preview faces. The turn is kept while items are picked, so they can
 * be compared from the back or the side. Every shop in the panel uses it.
 */
export class ShopPreviewModel {
  private shop: ShopKind = 'clothes';
  private selectedId: string | null = null;
  private yaw = 0;

  constructor(private wallet: PlayerWallet) {}

  get kind(): ShopKind { return this.shop; }
  get listLabel(): string { return getShopInfo(this.shop).listLabel ?? LIST_LABELS[this.shop]; }

  private items(): ShopItem[] {
    return itemsOf(this.shop);
  }

  /** What you have on, drive, carry or had done now; the first item when there is none. */
  currentId(): string {
    const items = this.items();
    return items.find(item => this.wallet.using(item.id))?.id ?? items[0].id;
  }

  /** Opens a shop on what you have now, facing front. */
  reset(shop: ShopKind): void {
    this.shop = shop;
    this.selectedId = this.currentId();
    this.yaw = 0;
  }

  get selected(): ShopItem {
    const items = this.items();
    const item = this.selectedId ? shopItem(this.selectedId) : undefined;
    if (item && items.some(i => i.id === item.id)) return item;
    return items[0];
  }

  /** Puts an item on the preview. Returns whether it is sold by this shop. */
  select(id: string): boolean {
    const items = this.items();
    if (!items.some(i => i.id === id)) return false;
    this.selectedId = id;
    return true;
  }

  /** Moves the selection up or down the list, stopping at its ends. */
  step(direction: number): string {
    const items = this.items();
    const index = items.findIndex(item => item.id === this.selected.id);
    const next = Math.max(0, Math.min(items.length - 1, index + Math.sign(direction)));
    this.selectedId = items[next].id;
    return this.selectedId;
  }

  private currentLabel(): string {
    switch (this.shop) {
      case 'clothes': return 'Wearing';
      case 'cars': return 'In use';
      case 'guns': return 'Carried';
      case 'tattoo': return 'Inked';
      case 'barber': return 'Current';
      case 'laundry': return '';
      case 'saddles': return 'In use';
    }
  }

  rows(): ShopRow[] {
    return this.items().map(item => {
      const owned = this.wallet.owns(item.id), current = this.wallet.using(item.id) && item.shop !== 'laundry';
      const isConsumable = item.shop === 'guns' && ('ammoPack' in item || 'consumable' in item);
      const pill = isConsumable
        ? formatCash(item.price)
        : current && this.currentLabel() ? (item.shop === 'guns' && 'laserUpgrade' in item ? 'Fitted' : this.currentLabel())
        : owned && item.shop !== 'barber' ? 'Owned'
        : item.price ? formatCash(item.price) : 'Free';
      let swatch: number[] | null = null, mark = '';
      switch (item.shop) {
        case 'clothes': {
          const o = item.outfit ?? ORIGINAL;
          swatch = [o.jacket, o.shirt, o.trousers];
          break;
        }
        case 'barber':
          if (item.hair.shade !== undefined) swatch = [item.hair.shade];
          else mark = item.hair.crop ? '✂' : '✂';
          break;
        case 'cars': swatch = [item.paint]; mark = item.mark ?? (item.car === 'kawasaki' || item.car === 'ridgeback' || item.car === 'longhaul' ? '🏍' : item.car === 'gigant' ? '🚲' : ''); break;
        case 'tattoo': mark = item.mark ?? TATTOO_MARKS[item.tattoo] ?? '✒'; break;
        case 'guns':
          if (item.mark) mark = item.mark;
          else if ('ammoPack' in item) mark = '📦';
          else if ('laserUpgrade' in item) mark = '🟢';
          else if ('consumable' in item) mark = usableItemSpec(item.consumable).icon;
          else mark = '🔫';
          break;
        case 'laundry': mark = '🧺'; break;
        case 'saddles': swatch = [...item.swatch]; break;
      }
      return { id: item.id, name: item.name, pill, current, owned, swatch, mark };
    });
  }

  /** The note under the selected item's name. */
  note(): string {
    const item = this.selected;
    if (item.shop === 'laundry') {
      return `${item.note} · now: ${cleanlinessLabel(this.wallet.cleanliness).toLowerCase()}`;
    }
    if (isGunWeaponItem(item) && this.wallet.owns(item.id)) {
      if (isMeleeWeapon(item.gun)) return item.note;
      const ammo = this.wallet.getAmmo(item.gun);
      return `${item.note} · ammo: ${ammo.mag} / ${ammo.reserve} (${AMMO_SPECS[item.gun].caliber})`;
    }
    if (item.shop === 'guns' && 'consumable' in item) {
      const spec = usableItemSpec(item.consumable);
      return `${item.note} · carrying ${this.wallet.itemCount(item.consumable)}/${spec.maxStack}`;
    }
    return item.note;
  }

  /** Gun shape to display on the gun-shop turntable (for ammo/laser/gear rows, shows your carried gun or HK416). */
  previewGunShape(): GunShape {
    const item = this.selected;
    if (isGunWeaponItem(item)) return item.gun;
    return this.wallet.getLook().gun ?? this.wallet.ownedGuns()[0]?.gun ?? 'hk416';
  }

  /** Optional custom GLB URL for what the gun-shop turntable shows: a weapon, or the ammunition itself. */
  previewGunModel(): string | null {
    const item = this.selected;
    if (isGunWeaponItem(item)) return item.model ?? null;
    if (item.shop === 'guns' && 'ammoPack' in item && item.model) return item.model;
    return this.wallet.getLook().gunModel ?? this.wallet.ownedGuns()[0]?.model ?? null;
  }

  get subject(): PreviewSubject {
    return this.shop === 'guns' ? 'gun' : this.shop === 'cars' ? 'vehicle' : this.shop === 'saddles' ? 'horse' : 'character';
  }

  /**
   * The look on the preview: the player as they are, with the selected item
   * tried on, and never a gun in hand (the gun shop shows the gun itself).
   */
  previewLook(): PlayerLook {
    const look = this.wallet.getLook();
    const item = this.selected;
    const base: PlayerLook = { ...look, gun: null };
    switch (item.shop) {
      case 'clothes': return {
        ...base,
        outfit: item.outfit,
        scuba: Boolean(item.scuba),
        accessories: item.accessories,
        accessoryColor: item.accessoryColor,
        modelUrl: item.modelUrl ?? CLASSIC_BODY,
      };
      case 'barber': return { ...base, hair: item.hair, bareheaded: true };
      case 'tattoo': return { ...base, bareheaded: true, tattoos: look.tattoos.includes(item.tattoo) ? look.tattoos : [...look.tattoos, item.tattoo] };
      // The wash, as it will leave you.
      case 'laundry': return { ...base, clean: 1 };
      default: return base;
    }
  }

  /** Where on the character the camera looks, for tattoos. */
  focus(): 'full' | 'head' | 'bust' | 'hands' {
    if (this.shop === 'barber') return 'head';
    const item = this.selected;
    if (item.shop !== 'tattoo') return 'full';
    switch (item.tattoo) {
      case 'anchor': case 'bands': return 'hands';
      case 'tear': return 'head';
      default: return 'bust';
    }
  }

  /** The main button under the preview, following the shop's usual rules and words. */
  action(): ShopAction {
    const item = this.selected, wallet = this.wallet;
    const owned = wallet.owns(item.id), using = wallet.using(item.id);
    let label: string;
    switch (item.shop) {
      case 'clothes': label = using ? 'Wearing' : owned ? 'Wear' : 'Buy'; break;
      case 'cars': case 'saddles': label = using ? 'In use' : owned ? 'Use' : 'Buy'; break;
      case 'guns':
        if ('ammoPack' in item || 'consumable' in item) label = `Buy — ${formatCash(item.price)}`;
        else if ('laserUpgrade' in item) label = owned ? 'Fitted' : `Buy — ${formatCash(item.price)}`;
        else label = using ? 'Put away' : owned ? 'Carry' : 'Buy';
        break;
      case 'tattoo': label = owned ? 'Inked' : 'Get inked'; break;
      case 'barber': label = using ? 'Current' : 'Cut'; break;
      case 'laundry': label = wallet.cleanliness < 1 ? 'Wash' : 'Clean'; break;
    }
    if (!wallet.available(item)) {
      const reason = item.shop === 'laundry' ? 'Your clothes are clean'
        : item.shop === 'clothes' ? 'You are wearing this'
        : item.shop === 'guns' && 'ammoPack' in item ? (wallet.ownedGuns().length ? 'Ammo is already full' : 'Buy a gun first')
        : item.shop === 'guns' && 'consumable' in item ? 'Carrying the maximum amount'
        : 'You already have this';
      return { label, disabled: true, reason };
    }
    // Owned things are used for free, as the wallet charges.
    const keeps = item.shop === 'clothes' || item.shop === 'cars' || item.shop === 'tattoo' || item.shop === 'saddles'
      || (item.shop === 'guns' && ('gun' in item || 'laserUpgrade' in item));
    const short = keeps && owned ? 0 : item.price - wallet.cash;
    if (short > 0) return { label: `${formatCash(short)} short`, disabled: true, reason: `You are ${formatCash(short)} short` };
    if (item.shop === 'clothes' && !owned) label = `Buy — ${formatCash(item.price)}`;
    return { label, disabled: false, reason: '' };
  }

  /** Price or ownership of the selected item, as shown beside its name. */
  status(): string {
    const item = this.selected;
    if (item.shop === 'laundry') return formatCash(item.price);
    if (this.wallet.using(item.id) && this.currentLabel()) return this.currentLabel();
    if (this.wallet.owns(item.id) && item.shop !== 'barber') return 'Owned';
    return item.price ? formatCash(item.price) : 'Free';
  }

  /** Buys, wears, uses or has done the selected item, with the shop's usual receipt. */
  confirm(): { ok: true; message: string } | { ok: false; error: string } {
    const item = this.selected;
    const owned = this.wallet.owns(item.id);
    const paid = owned || !item.price ? '' : ` · ${formatCash(item.price)} paid`;
    const result = this.wallet.buy(item.id);
    if (!result.ok) return { ok: false, error: result.error };
    let message: string;
    switch (item.shop) {
      case 'clothes': message = `Wearing ${item.name}${paid}`; break;
      case 'cars': message = `${item.name} is waiting outside${paid}`; break;
      case 'guns':
        if ('ammoPack' in item) message = `Ammo restocked for all owned guns${paid}`;
        else if ('laserUpgrade' in item) message = `Green tactical laser fitted · press L to toggle${paid}`;
        else if ('consumable' in item) message = `Added ${item.name} to your weapon wheel${paid}`;
        else message = this.wallet.using(item.id) ? `Carrying the ${item.name.toLowerCase()}${paid}` : `${item.name} put away`;
        break;
      case 'tattoo': message = `${item.name} tattoo done${paid}`; break;
      case 'barber': message = `${item.name} done${paid}`; break;
      case 'laundry': message = `Fresh and clean${paid}`; break;
      case 'saddles': message = `${item.name} is ready for your next ride${paid}`; break;
    }
    return { ok: true, message };
  }

  /** The footer line when the shop opens. */
  openingStatus(): string {
    if (this.shop === 'clothes') {
      const worn = itemsOf('clothes').find(item => this.wallet.using(item.id));
      return worn ? `Wearing ${worn.name}` : '';
    }
    if (this.shop === 'laundry') return `Your clothes are ${cleanlinessLabel(this.wallet.cleanliness).toLowerCase()}`;
    return '';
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
