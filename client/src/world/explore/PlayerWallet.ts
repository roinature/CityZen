/**
 * The explorer's own money and what it has bought. Nothing here touches the
 * city treasury: the wallet is personal, kept in this browser for one world.
 */

export type ShopKind = 'clothes' | 'cars' | 'tattoo' | 'barber' | 'laundry' | 'guns';

export const SHOP_KINDS: readonly ShopKind[] = ['clothes', 'barber', 'laundry', 'tattoo', 'cars', 'guns'];

export interface ShopInfo {
  /** Name over the door and in the gallery's heading. */
  name: string;
  /** One or two characters drawn on the sign and the minimap. */
  icon: string;
  color: string;
  tagline: string;
  /** Opening and closing hour (0..24, closing may be 24); null for a shop that never closes. */
  hours: readonly [number, number] | null;
  /** What the person behind the counter is called in the prompt. */
  keeper: string;
}

export const SHOPS: Record<ShopKind, ShopInfo> = {
  clothes: { name: 'Clothing store', icon: '👕', color: '#4f8fd9', tagline: 'Outfits to wear around town', hours: [9, 19], keeper: 'shop assistant' },
  barber: { name: 'Barber', icon: '✂', color: '#d9534f', tagline: 'A fresh cut or a new colour', hours: [9, 19], keeper: 'barber' },
  laundry: { name: 'Laundromat', icon: '🧺', color: '#3fb6a8', tagline: 'Clothes get grubby on the road', hours: null, keeper: 'attendant' },
  tattoo: { name: 'Tattoo parlour', icon: '✒', color: '#8a5fd0', tagline: 'Ink that stays', hours: [12, 24], keeper: 'tattoo artist' },
  cars: { name: 'Car dealership', icon: '🚗', color: '#e0a23a', tagline: 'Your own set of wheels for Drive mode', hours: [9, 19], keeper: 'salesperson' },
  guns: { name: 'Gun shop', icon: '🔫', color: '#70787f', tagline: 'Carried in hand · Q or right mouse to fire', hours: null, keeper: 'gunsmith' },
};

/** Whether a shop of this kind is open at `hour` (0..24) of the day. */
export function shopOpenAt(kind: ShopKind, hour: number): boolean {
  const hours = SHOPS[kind].hours;
  if (!hours) return true;
  const h = ((hour % 24) + 24) % 24;
  const [open, close] = hours;
  return open < close ? h >= open && h < close : h >= open || h < close;
}

const clock = (hour: number) => `${String(Math.floor(hour) % 24).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}`;

/** "09:00–19:00", or "Open 24 hours". */
export function shopHoursLabel(kind: ShopKind): string {
  const hours = SHOPS[kind].hours;
  return hours ? `${clock(hours[0])}–${clock(hours[1])}` : 'Open 24 hours';
}

/** When a closed shop next opens, as "09:00"; null for one that never closes. */
export function shopOpensAt(kind: ShopKind): string | null {
  const hours = SHOPS[kind].hours;
  return hours ? clock(hours[0]) : null;
}

/** Which kind of shop a commercial building is, from a number 0..1 fixed for that building. */
export function shopKindFor(roll: number): ShopKind {
  // Everyday shops are common; dealerships and gun shops are few.
  const share: Array<[ShopKind, number]> = [
    ['clothes', 0.26], ['barber', 0.18], ['laundry', 0.18], ['tattoo', 0.14], ['cars', 0.14], ['guns', 0.1],
  ];
  let sum = 0;
  for (const [kind, part] of share) {
    sum += part;
    if (roll < sum) return kind;
  }
  return 'clothes';
}

export type CarModelId = 'civic' | 'fiesta' | 'mini' | 'kansai' | 'cheetah' | 'kawasaki' | 'gigant';
export type GunShape = 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'rifle' | 'hk416' | 'sniper';

/** Colours of the three garments, as 0xRRGGBB; absent keeps what the character came with. */
export interface Outfit { jacket: number; shirt: number; trousers: number }
/** `shade` recolours the hair; `crop` (0..1) fades it towards the scalp, for a short cut. */
export interface Hair { shade?: number; crop?: number }

interface ItemBase {
  id: string;
  shop: ShopKind;
  name: string;
  price: number;
  note: string;
}
export type ShopItem = ItemBase & (
  | { shop: 'clothes'; outfit: Outfit | null }
  | { shop: 'barber'; hair: Hair }
  | { shop: 'laundry'; wash: true }
  | { shop: 'tattoo'; tattoo: string }
  | { shop: 'cars'; car: CarModelId; paint: number }
  | { shop: 'guns'; gun: GunShape }
);

export const SHOP_ITEMS: readonly ShopItem[] = [
  // Clothes: bought once, worn whenever.
  { id: 'outfit-original', shop: 'clothes', name: 'Tweed and denim', price: 0, note: 'What you arrived in', outfit: null },
  { id: 'outfit-navy', shop: 'clothes', name: 'Navy blazer', price: 180, note: 'White shirt, grey trousers', outfit: { jacket: 0x24365e, shirt: 0xe9e6dc, trousers: 0x6b6f76 } },
  { id: 'outfit-bomber', shop: 'clothes', name: 'Olive bomber', price: 140, note: 'Black tee, dark jeans', outfit: { jacket: 0x55613a, shirt: 0x26282b, trousers: 0x2b3340 } },
  { id: 'outfit-leather', shop: 'clothes', name: 'Black leather', price: 420, note: 'Red shirt, black jeans', outfit: { jacket: 0x1c1b1d, shirt: 0xb3312c, trousers: 0x202226 } },
  { id: 'outfit-summer', shop: 'clothes', name: 'Summer linen', price: 220, note: 'Sand jacket, sky shirt, cream trousers', outfit: { jacket: 0xc9b48d, shirt: 0x8fc0e0, trousers: 0xd9cfb8 } },
  { id: 'outfit-track', shop: 'clothes', name: 'Tracksuit', price: 95, note: 'Red on red, yellow tee', outfit: { jacket: 0xc22f2f, shirt: 0xf0c63c, trousers: 0xb02a2a } },
  { id: 'outfit-suit', shop: 'clothes', name: 'Charcoal suit', price: 950, note: 'Tailored, with a pale blue shirt', outfit: { jacket: 0x2e3136, shirt: 0xbcd3ea, trousers: 0x2e3136 } },
  { id: 'outfit-white', shop: 'clothes', name: 'White suit', price: 1600, note: 'Shows every speck of dirt', outfit: { jacket: 0xeeeae0, shirt: 0x1f2630, trousers: 0xeeeae0 } },

  // Barber: paid for each visit.
  { id: 'hair-trim', shop: 'barber', name: 'Trim', price: 25, note: 'Back to your natural hair', hair: {} },
  { id: 'hair-crop', shop: 'barber', name: 'Short crop', price: 30, note: 'Clipped close', hair: { crop: 0.45 } },
  { id: 'hair-buzz', shop: 'barber', name: 'Buzz cut', price: 30, note: 'Down to stubble', hair: { crop: 0.8 } },
  { id: 'hair-black', shop: 'barber', name: 'Jet black', price: 60, note: 'Cut and colour', hair: { shade: 0x17171a } },
  { id: 'hair-blond', shop: 'barber', name: 'Blond', price: 85, note: 'Bleach and tone', hair: { shade: 0xd8b46a } },
  { id: 'hair-silver', shop: 'barber', name: 'Silver', price: 85, note: 'Bleach and tone', hair: { shade: 0xb9bcc0 } },
  { id: 'hair-red', shop: 'barber', name: 'Copper red', price: 70, note: 'Cut and colour', hair: { shade: 0xa8482a } },
  { id: 'hair-blue', shop: 'barber', name: 'Electric blue', price: 110, note: 'Not subtle', hair: { shade: 0x2f6fe0 } },

  // Laundry.
  { id: 'wash', shop: 'laundry', name: 'Wash and dry', price: 12, note: 'Everything you are wearing, clean again', wash: true },

  // Tattoos: bought once, and they stay on; any number can be worn.
  { id: 'tattoo-anchor', shop: 'tattoo', name: 'Anchor', price: 150, note: 'Back of the hands', tattoo: 'anchor' },
  { id: 'tattoo-star', shop: 'tattoo', name: 'Nautical star', price: 180, note: 'Side of the neck', tattoo: 'star' },
  { id: 'tattoo-bands', shop: 'tattoo', name: 'Knuckle bands', price: 120, note: 'Across the fingers', tattoo: 'bands' },
  { id: 'tattoo-tear', shop: 'tattoo', name: 'Teardrop', price: 90, note: 'Under the eye', tattoo: 'tear' },
  { id: 'tattoo-rose', shop: 'tattoo', name: 'Rose', price: 320, note: 'On the throat', tattoo: 'rose' },

  // Cars: bought once; the one in use is what Drive mode starts in.
  { id: 'car-civic', shop: 'cars', name: 'Civic DX', price: 0, note: 'Your first car', car: 'civic', paint: 0xf2f4f8 },
  { id: 'car-fiesta', shop: 'cars', name: 'Fiesta', price: 6500, note: 'Nimble around town', car: 'fiesta', paint: 0x2f6fb0 },
  { id: 'car-mini', shop: 'cars', name: 'Mini Countryman', price: 14000, note: 'Grippy and quick to turn', car: 'mini', paint: 0xc2453a },
  { id: 'car-kawasaki', shop: 'cars', name: 'Kawasaki Ninja', price: 11000, note: 'Motorbike · 300 km/h', car: 'kawasaki', paint: 0x3c8d5a },
  { id: 'car-gigant', shop: 'cars', name: 'Gigant Road', price: 2500, note: 'Road bicycle · pedal-powered · 45 km/h', car: 'gigant', paint: 0x1f6f63 },
  { id: 'car-kansai', shop: 'cars', name: 'Kansai Spirit', price: 28000, note: 'Fast saloon · 230 km/h', car: 'kansai', paint: 0x1d1f24 },
  { id: 'car-cheetah', shop: 'cars', name: 'Cheetah', price: 85000, note: 'Supercar · 280 km/h', car: 'cheetah', paint: 0xe0a23a },

  // Guns: bought once; one is carried at a time.
  { id: 'gun-pistol', shop: 'guns', name: '9 mm pistol', price: 450, note: 'Compact sidearm', gun: 'pistol' },
  { id: 'gun-revolver', shop: 'guns', name: 'Revolver', price: 700, note: 'Six shots, long barrel', gun: 'revolver' },
  { id: 'gun-smg', shop: 'guns', name: 'Submachine gun', price: 1400, note: 'Short and boxy', gun: 'smg' },
  { id: 'gun-shotgun', shop: 'guns', name: 'Pump shotgun', price: 1100, note: 'Wooden stock', gun: 'shotgun' },
  { id: 'gun-rifle', shop: 'guns', name: 'Rifle', price: 2400, note: 'Full length', gun: 'rifle' },
  { id: 'gun-sniper', shop: 'guns', name: 'Sniper rifle', price: 4800, note: 'AWM with sniper scope', gun: 'sniper' },
  { id: 'gun-hk416', shop: 'guns', name: 'HK416', price: 2900, note: 'Tactical 5.56 carbine · fast and accurate', gun: 'hk416' },
];

const ITEMS = new Map(SHOP_ITEMS.map(item => [item.id, item]));
export const shopItem = (id: string): ShopItem | undefined => ITEMS.get(id);
export const itemsOf = (shop: ShopKind): ShopItem[] => SHOP_ITEMS.filter(item => item.shop === shop);

/** What a new explorer has in their pocket. */
export const STARTING_CASH = 2500;
/** Paid for every PAY_SECONDS spent exploring. */
export const PAYCHECK = 400;
export const PAY_SECONDS = 60;
/** Clothes go from clean to filthy over this many cells on foot (about 3 km). */
const CELLS_TO_FILTHY = 600;
/** The look is redrawn when cleanliness has moved this much. */
const CLEAN_STEP = 0.1;

/** How the character is drawn: what the avatar reads. */
export interface PlayerLook {
  outfit: Outfit | null;
  hair: Hair;
  tattoos: readonly string[];
  /** 1 clean, 0 filthy; in steps, so the look changes only now and then. */
  clean: number;
  gun: GunShape | null;
}

export type Purchase = { ok: true; item: ShopItem } | { ok: false; error: string };

interface Saved {
  cash: number;
  owned: string[];
  outfit: string;
  hair: string;
  car: string;
  gun: string | null;
  clean: number;
  paid: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const fresh = (): Saved => ({
  cash: STARTING_CASH, owned: ['outfit-original', 'car-civic'], outfit: 'outfit-original', hair: 'hair-trim',
  car: 'car-civic', gun: null, clean: 1, paid: 0,
});

export class PlayerWallet {
  private data: Saved;
  private listeners = new Set<() => void>();
  private look: PlayerLook | null = null;

  constructor(private key: string, private storage: Store | null) {
    this.data = this.load();
  }

  private load(): Saved {
    const data = fresh();
    try {
      const value = JSON.parse(this.storage?.getItem(this.key) ?? 'null');
      if (!value || typeof value !== 'object') return data;
      if (typeof value.cash === 'number' && Number.isFinite(value.cash) && value.cash >= 0) data.cash = value.cash;
      if (Array.isArray(value.owned)) {
        for (const id of value.owned) if (ITEMS.has(id) && !data.owned.includes(id)) data.owned.push(id);
      }
      const pick = (id: unknown, shop: ShopKind, owned: boolean) =>
        typeof id === 'string' && ITEMS.get(id)?.shop === shop && (!owned || data.owned.includes(id)) ? id : null;
      data.outfit = pick(value.outfit, 'clothes', true) ?? data.outfit;
      data.hair = pick(value.hair, 'barber', false) ?? data.hair;
      data.car = pick(value.car, 'cars', true) ?? data.car;
      data.gun = pick(value.gun, 'guns', true);
      if (typeof value.clean === 'number' && value.clean >= 0 && value.clean <= 1) data.clean = value.clean;
      if (typeof value.paid === 'number' && value.paid >= 0 && value.paid < PAY_SECONDS) data.paid = value.paid;
    } catch { /* A damaged save starts over. */ }
    return data;
  }

  private save(): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.data));
    } catch { /* Storage can be unavailable or full; the wallet still works for this visit. */ }
  }

  private changed(): void {
    this.look = null;
    this.save();
    for (const listener of [...this.listeners]) listener();
  }

  /** Calls `listener` after every change; returns how to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  get cash(): number { return this.data.cash; }
  /** 1 clean, 0 filthy. */
  get cleanliness(): number { return this.data.clean; }

  owns(id: string): boolean { return this.data.owned.includes(id); }

  /** Whether this item is the one worn, driven or carried now (a tattoo: whether it is on). */
  using(id: string): boolean {
    const d = this.data;
    return id === d.outfit || id === d.hair || id === d.car || id === d.gun
      || (ITEMS.get(id)?.shop === 'tattoo' && this.owns(id));
  }

  /** Whether buying or using this item would do anything. */
  available(item: ShopItem): boolean {
    if (item.shop === 'laundry') return this.data.clean < 1;
    if (item.shop === 'tattoo') return !this.owns(item.id);
    // The carried gun can be put away again.
    if (item.shop === 'guns') return true;
    return !this.using(item.id);
  }

  /** Buys the item (or pays for the service) and puts it to use. Owned things are used for free. */
  buy(id: string): Purchase {
    const item = ITEMS.get(id);
    if (!item) return { ok: false, error: 'Not for sale' };
    const d = this.data;
    const owned = this.owns(id);
    const keeps = item.shop === 'clothes' || item.shop === 'cars' || item.shop === 'guns' || item.shop === 'tattoo';
    if (!this.available(item)) return { ok: false, error: item.shop === 'laundry' ? 'Your clothes are clean' : 'You already have this' };
    const price = keeps && owned ? 0 : item.price;
    if (price > d.cash) return { ok: false, error: `You are ${formatCash(price - d.cash)} short` };
    d.cash -= price;
    if (keeps && !owned) d.owned.push(id);
    switch (item.shop) {
      case 'clothes': d.outfit = id; d.clean = 1; break;
      case 'barber': d.hair = id; break;
      case 'laundry': d.clean = 1; break;
      case 'cars': d.car = id; break;
      case 'guns': d.gun = d.gun === id ? null : id; break;
      case 'tattoo': break;
    }
    this.changed();
    return { ok: true, item };
  }

  /**
   * Arrested: pays a fine, as much of it as there is cash for, and loses the
   * gun in hand for good. Returns what was paid and the gun taken, if any.
   */
  arrest(fine: number): { paid: number; gun: ShopItem | null } {
    const d = this.data;
    const paid = Math.max(0, Math.min(d.cash, Math.round(fine)));
    d.cash -= paid;
    const gun = d.gun ? ITEMS.get(d.gun) ?? null : null;
    if (d.gun) d.owned = d.owned.filter(id => id !== d.gun);
    d.gun = null;
    this.changed();
    return { paid, gun };
  }

  /** Pays a bill that cannot be refused, as much of it as there is cash for. Returns what was paid. */
  bill(amount: number): number {
    const paid = Math.max(0, Math.min(this.data.cash, Math.round(amount)));
    if (!paid) return 0;
    this.data.cash -= paid;
    this.changed();
    return paid;
  }

  /** Adds money; whole dollars. */
  earn(amount: number): void {
    if (!(amount > 0)) return;
    this.data.cash += Math.round(amount);
    this.changed();
  }

  /**
   * Counts time spent exploring towards the next paycheck. Returns what was
   * paid just now, 0 most of the time.
   */
  work(seconds: number): number {
    if (!(seconds > 0)) return 0;
    this.data.paid += seconds;
    if (this.data.paid < PAY_SECONDS) return 0;
    const pay = Math.floor(this.data.paid / PAY_SECONDS) * PAYCHECK;
    this.data.paid %= PAY_SECONDS;
    this.earn(pay);
    return pay;
  }

  /** Clothes pick up dirt with every cell walked. */
  wear(cells: number): void {
    if (!(cells > 0) || this.data.clean <= 0) return;
    const before = this.data.clean;
    this.data.clean = Math.max(0, before - cells / CELLS_TO_FILTHY);
    // Told (and saved) only when it shows.
    if (Math.ceil(before / CLEAN_STEP) !== Math.ceil(this.data.clean / CLEAN_STEP)) this.changed();
  }

  /** The car Drive mode starts in. */
  car(): { model: CarModelId; paint: number } {
    const item = ITEMS.get(this.data.car);
    return item?.shop === 'cars' ? { model: item.car, paint: item.paint } : { model: 'civic', paint: 0xf2f4f8 };
  }

  /** How the character looks now; the same object until something changes. */
  getLook(): PlayerLook {
    if (this.look) return this.look;
    const d = this.data;
    const outfit = ITEMS.get(d.outfit), hair = ITEMS.get(d.hair), gun = d.gun ? ITEMS.get(d.gun) : undefined;
    return this.look = {
      outfit: outfit?.shop === 'clothes' ? outfit.outfit : null,
      hair: hair?.shop === 'barber' ? hair.hair : {},
      tattoos: SHOP_ITEMS.flatMap(item => item.shop === 'tattoo' && this.owns(item.id) ? [item.tattoo] : []),
      clean: Math.ceil(d.clean / CLEAN_STEP) * CLEAN_STEP,
      gun: gun?.shop === 'guns' ? gun.gun : null,
    };
  }
}

/** "$45", "$12,500": the wallet deals in whole dollars. */
export function formatCash(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

/** How clean the clothes are, in a word. */
export function cleanlinessLabel(clean: number): string {
  return clean >= 0.85 ? 'Clean' : clean >= 0.55 ? 'Worn' : clean >= 0.25 ? 'Grubby' : 'Filthy';
}

let active: PlayerWallet | null = null;
/** The wallet of the explorer in this window: their figure dresses from it. */
export const activeWallet = (): PlayerWallet | null => active;
export function setActiveWallet(wallet: PlayerWallet | null): void {
  active = wallet;
}
