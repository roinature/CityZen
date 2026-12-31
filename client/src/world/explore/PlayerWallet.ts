/**
 * The explorer's own money and what it has bought. Nothing here touches the
 * city treasury: the wallet is personal, kept in this browser for one world.
 */

import {
  DEFAULT_CULTURE_ID,
  getCurrencySymbol,
  normalizeCultureId,
  type CultureAccessoryId,
  type CultureColorValue,
  type CultureOutfitSpec,
  type CultureShopOverride,
  type CultureShopProducts,
  type CultureShopSignConfig,
  type CultureShopSignStyle,
} from '@cityzen/shared';

export type ShopKind = 'clothes' | 'cars' | 'tattoo' | 'barber' | 'laundry' | 'guns' | 'saddles';

export const SHOP_KINDS: readonly ShopKind[] = ['clothes', 'barber', 'laundry', 'tattoo', 'cars', 'guns', 'saddles'];

/** The saddles a horse can wear; each is modelled in horse-tack.glb. */
export const SADDLE_STYLES = ['farm', 'english', 'western', 'royal'] as const;
export type SaddleStyle = typeof SADDLE_STYLES[number];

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
  /** Optional list heading/aria-label override (e.g. "Chariots & Carts"). */
  listLabel?: string;
  /** Optional per-shop sign style override. */
  signStyle?: CultureShopSignStyle;
  /** Optional resolved URL for a custom sign banner image. */
  signImage?: string;
}

export interface ResolvedShopSignConfig {
  style: CultureShopSignStyle;
  background: string;
  borderColor?: string;
  textColor?: string;
  imageUrl?: string;
}

export const SHOPS: Record<ShopKind, ShopInfo> = {
  clothes: { name: 'Clothing store', icon: '👕', color: '#4f8fd9', tagline: 'Outfits to wear around town', hours: [9, 19], keeper: 'shop assistant' },
  barber: { name: 'Barber', icon: '✂', color: '#d9534f', tagline: 'A fresh cut or a new colour', hours: [9, 19], keeper: 'barber' },
  laundry: { name: 'Laundromat', icon: '🧺', color: '#3fb6a8', tagline: 'Clothes get grubby on the road', hours: null, keeper: 'attendant' },
  tattoo: { name: 'Tattoo parlour', icon: '✒', color: '#8a5fd0', tagline: 'Ink that stays', hours: [12, 24], keeper: 'tattoo artist' },
  cars: { name: 'Car dealership', icon: '🚗', color: '#e0a23a', tagline: 'Your own set of wheels for Drive mode', hours: [9, 19], keeper: 'salesperson' },
  guns: { name: 'Gun shop', icon: '🔫', color: '#70787f', tagline: 'Carried in hand · Q or right mouse to fire', hours: null, keeper: 'gunsmith' },
  saddles: { name: 'Saddle shop', icon: '🐎', color: '#a9713d', tagline: 'Saddles for the horse you ride', hours: [8, 19], keeper: 'saddler' },
};

const DEFAULT_SHOP_SHARES: Record<ShopKind, number> = {
  clothes: 0.26,
  barber: 0.18,
  laundry: 0.16,
  tattoo: 0.12,
  cars: 0.12,
  guns: 0.08,
  saddles: 0.08,
};

/** Whether a shop of this kind is open at `hour` (0..24) of the day. */
export function shopOpenAt(kind: ShopKind, hour: number, cultureId = activeClothingCultureId): boolean {
  const hours = getShopInfo(kind, cultureId).hours;
  if (!hours) return true;
  const h = ((hour % 24) + 24) % 24;
  const [open, close] = hours;
  return open < close ? h >= open && h < close : h >= open || h < close;
}

const clock = (hour: number) => `${String(Math.floor(hour) % 24).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}`;

/** "09:00–19:00", or "Open 24 hours". */
export function shopHoursLabel(kind: ShopKind, cultureId = activeClothingCultureId): string {
  const hours = getShopInfo(kind, cultureId).hours;
  return hours ? `${clock(hours[0])}–${clock(hours[1])}` : 'Open 24 hours';
}

/** When a closed shop next opens, as "09:00"; null for one that never closes. */
export function shopOpensAt(kind: ShopKind, cultureId = activeClothingCultureId): string | null {
  const hours = getShopInfo(kind, cultureId).hours;
  return hours ? clock(hours[0]) : null;
}

/** Shop kinds enabled in the given (or active) culture. */
export function getEnabledShopKinds(cultureId = activeClothingCultureId): ShopKind[] {
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  if (!entry) return [...SHOP_KINDS];
  const enabled = SHOP_KINDS.filter(kind => entry.shopOverrides[kind]?.enabled !== false);
  return enabled.length ? enabled : ['clothes'];
}

/** Which kind of shop a commercial building is, from a number 0..1 fixed for that building. */
export function shopKindFor(roll: number, cultureId = activeClothingCultureId): ShopKind {
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  const enabled = getEnabledShopKinds(cultureId);
  const weights = enabled.map(kind => {
    const w = entry?.shopOverrides[kind]?.weight;
    return [kind, typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : DEFAULT_SHOP_SHARES[kind]] as const;
  });
  const total = weights.reduce((acc, [, w]) => acc + w, 0) || 1;
  const clamped = ((roll % 1) + 1) % 1;
  let sum = 0;
  for (const [kind, w] of weights) {
    sum += w / total;
    if (clamped < sum) return kind;
  }
  return enabled[enabled.length - 1] ?? 'clothes';
}

export type BuiltinCarModelId = 'civic' | 'fiesta' | 'mini' | 'kansai' | 'cheetah' | 'kawasaki' | 'ridgeback' | 'longhaul' | 'gigant';
/** Either a built-in player vehicle id or a culture-scoped DLC vehicle id (e.g. "imperial-rome:chariot"). */
export type CarModelId = BuiltinCarModelId | (string & {});
export type GunShape = 'bat' | 'pistol' | 'revolver' | 'smg' | 'shotgun' | 'rifle' | 'hk416' | 'sniper';

/** Whether this weapon is a melee weapon (no ammunition, reload, or firearm optics). */
export const isMeleeWeapon = (shape: GunShape | null | undefined): boolean => shape === 'bat';

/** Ammunition and reload parameters for a firearm. */
export interface AmmoSpec {
  /** Rounds in a full magazine or cylinder. */
  magSize: number;
  /** Reserve rounds granted when the gun is first bought. */
  startReserve: number;
  /** Maximum reserve rounds that can be carried for this gun. */
  maxReserve: number;
  /** Seconds to complete a reload. */
  reloadSeconds: number;
  /** Rounds added per gun-shop ammo pack purchase. */
  packSize: number;
  /** Short calibre / gauge label for HUD and wheel. */
  caliber: string;
}

export const AMMO_SPECS: Record<GunShape, AmmoSpec> = {
  bat: { magSize: 0, startReserve: 0, maxReserve: 0, reloadSeconds: 0, packSize: 0, caliber: 'Melee' },
  pistol: { magSize: 17, startReserve: 51, maxReserve: 170, reloadSeconds: 1.35, packSize: 34, caliber: '9mm' },
  revolver: { magSize: 6, startReserve: 24, maxReserve: 72, reloadSeconds: 1.8, packSize: 18, caliber: '.357' },
  smg: { magSize: 32, startReserve: 96, maxReserve: 256, reloadSeconds: 1.6, packSize: 64, caliber: '9mm SMG' },
  shotgun: { magSize: 6, startReserve: 24, maxReserve: 60, reloadSeconds: 2.1, packSize: 18, caliber: '12 ga' },
  rifle: { magSize: 30, startReserve: 90, maxReserve: 240, reloadSeconds: 1.9, packSize: 60, caliber: '5.45mm' },
  hk416: { magSize: 30, startReserve: 90, maxReserve: 240, reloadSeconds: 1.7, packSize: 60, caliber: '5.56mm' },
  sniper: { magSize: 5, startReserve: 20, maxReserve: 50, reloadSeconds: 2.4, packSize: 15, caliber: '.338' },
};

export interface AmmoCount {
  mag: number;
  reserve: number;
}

export function defaultAmmoFor(gun: GunShape): AmmoCount {
  const spec = AMMO_SPECS[gun];
  return { mag: spec.magSize, reserve: spec.startReserve };
}

/** Usable tactical / recovery items carried in the explorer's radial wheel. */
export type UsableItemId = 'item-medkit' | 'item-bandage' | 'item-energy' | 'item-armor';

export interface UsableItemSpec {
  id: UsableItemId;
  name: string;
  shortName: string;
  icon: string;
  description: string;
  maxStack: number;
  starterCount: number;
  heal?: number;
  armor?: number;
  sprintBoostSeconds?: number;
}

export const USABLE_ITEMS: readonly UsableItemSpec[] = [
  {
    id: 'item-medkit',
    name: 'First-aid kit',
    shortName: 'Medkit',
    icon: '✚',
    description: 'Restores +50 health immediately',
    maxStack: 5,
    starterCount: 1,
    heal: 50,
  },
  {
    id: 'item-bandage',
    name: 'Field bandage',
    shortName: 'Bandage',
    icon: '🩹',
    description: 'Quick patch · +25 health',
    maxStack: 8,
    starterCount: 2,
    heal: 25,
  },
  {
    id: 'item-energy',
    name: 'Energy drink',
    shortName: 'Energy',
    icon: '⚡',
    description: '+15 health & 15s sprint boost',
    maxStack: 6,
    starterCount: 1,
    heal: 15,
    sprintBoostSeconds: 15,
  },
  {
    id: 'item-armor',
    name: 'Kevlar vest',
    shortName: 'Armor',
    icon: '🛡',
    description: '+50 ballistic armor · halves bullet harm',
    maxStack: 3,
    starterCount: 0,
    armor: 50,
  },
];

const USABLE_MAP = new Map<UsableItemId, UsableItemSpec>(USABLE_ITEMS.map(item => [item.id, item]));
export const usableItemSpec = (id: UsableItemId): UsableItemSpec => USABLE_MAP.get(id)!;
export function isUsableItemId(id: string): id is UsableItemId {
  return USABLE_MAP.has(id as UsableItemId);
}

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
  | {
      shop: 'clothes';
      outfit: Outfit | null;
      scuba?: true;
      accessories?: readonly CultureAccessoryId[];
      accessoryColor?: number;
      modelUrl?: string;
      cultureId?: string;
      default?: boolean;
      keeper?: boolean;
    }
  | { shop: 'barber'; hair: Hair; cultureId?: string }
  | { shop: 'laundry'; wash: true; cultureId?: string }
  | { shop: 'tattoo'; tattoo: string; mark?: string; cultureId?: string }
  | { shop: 'cars'; car: CarModelId; paint: number; mark?: string; cultureId?: string; default?: boolean }
  | { shop: 'guns'; gun: GunShape; model?: string; mark?: string; cultureId?: string }
  | { shop: 'guns'; ammoPack: true; model?: string; mark?: string; cultureId?: string }
  | { shop: 'guns'; laserUpgrade: true; mark?: string; cultureId?: string }
  | { shop: 'guns'; consumable: UsableItemId; quantity: number; mark?: string; cultureId?: string }
  | { shop: 'saddles'; saddle: SaddleStyle; swatch: readonly number[]; cultureId?: string }
);

export type ClothesShopItem = Extract<ShopItem, { shop: 'clothes' }>;

export type GunShopWeapon = Extract<ShopItem, { shop: 'guns'; gun: GunShape }>;
export function isGunWeaponItem(item: ShopItem | undefined): item is GunShopWeapon {
  return !!item && item.shop === 'guns' && 'gun' in item;
}

/** The body the player arrives in (scripts/build-explorer-man.py), under the client's base URL. */
export const DEFAULT_BODY = 'models/explorer/explorer-man.glb';

/** What recoloured outfits are painted on: explorer.glb's clothes with the player's own head (scripts/build-outfits.py). */
export const CLASSIC_BODY = 'models/explorer/outfits/classic.glb';

export const SHOP_ITEMS: readonly ShopItem[] = [
  // Clothes: bought once, worn whenever.
  { id: 'outfit-original', shop: 'clothes', name: 'Olive tee and jeans', price: 0, note: 'What you arrived in', outfit: null, modelUrl: DEFAULT_BODY },
  { id: 'outfit-tweed', shop: 'clothes', name: 'Tweed and denim', price: 0, note: 'Brown shirt, blue jeans', outfit: null },
  { id: 'outfit-navy', shop: 'clothes', name: 'Navy blazer', price: 180, note: 'White shirt, grey trousers', outfit: { jacket: 0x24365e, shirt: 0xe9e6dc, trousers: 0x6b6f76 } },
  { id: 'outfit-bomber', shop: 'clothes', name: 'Olive bomber', price: 140, note: 'Black tee, dark jeans', outfit: { jacket: 0x55613a, shirt: 0x26282b, trousers: 0x2b3340 } },
  { id: 'outfit-leather', shop: 'clothes', name: 'Black leather', price: 420, note: 'Red shirt, black jeans', outfit: { jacket: 0x1c1b1d, shirt: 0xb3312c, trousers: 0x202226 } },
  { id: 'outfit-summer', shop: 'clothes', name: 'Summer linen', price: 220, note: 'Sand jacket, sky shirt, cream trousers', outfit: { jacket: 0xc9b48d, shirt: 0x8fc0e0, trousers: 0xd9cfb8 } },
  { id: 'outfit-track', shop: 'clothes', name: 'Tracksuit', price: 95, note: 'Red on red, yellow tee', outfit: { jacket: 0xc22f2f, shirt: 0xf0c63c, trousers: 0xb02a2a } },
  { id: 'outfit-scuba', shop: 'clothes', name: 'Scuba dive suit', price: 650, note: '4-min O₂ tank, mask & flippers · +20% underwater swim speed', outfit: { jacket: 0x161c24, shirt: 0x0e7490, trousers: 0x141920 }, scuba: true },
  { id: 'outfit-suit', shop: 'clothes', name: 'Charcoal suit', price: 950, note: 'Tailored, with a pale blue shirt', outfit: { jacket: 0x2e3136, shirt: 0xbcd3ea, trousers: 0x2e3136 } },
  // Whole outfits (scripts/build-outfits.py): the default man in other clothes. The colours are for the swatch.
  { id: 'outfit-business', shop: 'clothes', name: 'Business suit', price: 1200, note: 'Navy two-piece, white shirt and tie', outfit: { jacket: 0x2b2f42, shirt: 0xe8e6e0, trousers: 0x2b2f42 }, modelUrl: 'models/explorer/outfits/suit.glb' },
  { id: 'outfit-firefighter', shop: 'clothes', name: 'Firefighter kit', price: 780, note: 'Turnout coat, gloves and helmet', outfit: { jacket: 0x23272c, shirt: 0xe0bf1a, trousers: 0x23272c }, modelUrl: 'models/explorer/outfits/firefighter.glb' },
  { id: 'outfit-builder', shop: 'clothes', name: 'Construction worker', price: 260, note: 'Hard hat, plaid shirt and tool belt', outfit: { jacket: 0x6f9db5, shirt: 0xe9ebee, trousers: 0x4a6a8a }, modelUrl: 'models/explorer/outfits/builder.glb' },
  { id: 'outfit-police', shop: 'clothes', name: 'Police uniform', price: 640, note: 'Blue shirt, duty belt and cap', outfit: { jacket: 0x4f7190, shirt: 0x1f3a8a, trousers: 0x3f5a75 }, modelUrl: 'models/explorer/outfits/police.glb' },
  { id: 'outfit-security', shop: 'clothes', name: 'Security guard', price: 380, note: 'Grey shirt, black tie and peaked cap', outfit: { jacket: 0x55555c, shirt: 0x18181a, trousers: 0x232326 }, modelUrl: 'models/explorer/outfits/security.glb' },
  { id: 'outfit-delivery', shop: 'clothes', name: 'Delivery driver', price: 170, note: 'Red check shirt, turned-up jeans and a woolly hat', outfit: { jacket: 0xb3262c, shirt: 0x37332f, trousers: 0x5b7185 }, modelUrl: 'models/explorer/outfits/delivery.glb' },
  { id: 'outfit-farmer', shop: 'clothes', name: 'Farmer', price: 150, note: 'Work jacket, gloves and yellow wellingtons', outfit: { jacket: 0x4a3a28, shirt: 0xd8d6cc, trousers: 0xd0a52c }, modelUrl: 'models/explorer/outfits/farmer.glb' },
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
  { id: 'car-ridgeback', shop: 'cars', name: 'Ridgeback 1200', price: 16500, note: 'V-twin cruiser · 190 km/h', car: 'ridgeback', paint: 0x9a3412 },
  { id: 'car-longhaul', shop: 'cars', name: 'Longhaul 121', price: 24000, note: 'V-twin tourer · 185 km/h', car: 'longhaul', paint: 0x86b81f },
  { id: 'car-gigant', shop: 'cars', name: 'Gigant Road', price: 2500, note: 'Road bicycle · pedal-powered · 45 km/h', car: 'gigant', paint: 0x1f6f63 },
  { id: 'car-kansai', shop: 'cars', name: 'Kansai Spirit', price: 28000, note: 'Fast saloon · 230 km/h', car: 'kansai', paint: 0x1d1f24 },
  { id: 'car-cheetah', shop: 'cars', name: 'Cheetah', price: 85000, note: 'Supercar · 280 km/h', car: 'cheetah', paint: 0xe0a23a },

  // Guns & melee weapons: bought once; one is carried at a time.
  { id: 'gun-bat', shop: 'guns', name: 'Baseball bat', price: 85, note: 'Hardwood slugger · heavy melee swings', gun: 'bat' },
  { id: 'gun-pistol', shop: 'guns', name: '9 mm pistol', price: 450, note: 'Compact sidearm', gun: 'pistol' },
  { id: 'gun-revolver', shop: 'guns', name: 'Revolver', price: 700, note: 'Six shots, long barrel', gun: 'revolver' },
  { id: 'gun-smg', shop: 'guns', name: 'Submachine gun', price: 1400, note: 'Short and boxy', gun: 'smg' },
  { id: 'gun-shotgun', shop: 'guns', name: 'Pump shotgun', price: 1100, note: 'Wooden stock', gun: 'shotgun' },
  { id: 'gun-rifle', shop: 'guns', name: 'Rifle', price: 2400, note: 'Full length', gun: 'rifle' },
  { id: 'gun-sniper', shop: 'guns', name: 'Sniper rifle', price: 4800, note: 'AWM with sniper scope', gun: 'sniper' },
  { id: 'gun-hk416', shop: 'guns', name: 'HK416', price: 2900, note: 'Tactical 5.56 carbine · fast and accurate', gun: 'hk416' },
  // Guns with a body of their own that handle, and share ammunition, like the shape they name (scripts/import-tripo-weapons.mjs).
  { id: 'gun-glock19', shop: 'guns', name: 'Glock 19', price: 520, note: 'Short-frame 9 mm pistol', gun: 'pistol', model: 'models/glock-19/glock-19.glb' },
  { id: 'gun-walnut-pump', shop: 'guns', name: 'Walnut pump shotgun', price: 1250, note: 'Blued steel, long walnut stock', gun: 'shotgun', model: 'models/walnut-pump-shotgun/walnut-pump-shotgun.glb' },
  { id: 'gun-combat-shotgun', shop: 'guns', name: 'Combat shotgun', price: 1650, note: 'Black 12-gauge with ghost-ring sights', gun: 'shotgun', model: 'models/combat-shotgun/combat-shotgun.glb' },
  { id: 'gun-breacher', shop: 'guns', name: 'Breacher shotgun', price: 1500, note: 'Short barrel, spare shells on the receiver', gun: 'shotgun', model: 'models/breacher-shotgun/breacher-shotgun.glb' },
  { id: 'gun-m4', shop: 'guns', name: 'M4 carbine', price: 2750, note: 'Railed 5.56 carbine with iron sights', gun: 'hk416', model: 'models/m4-carbine/m4-carbine.glb' },

  // Ammunition, optics/laser upgrade & tactical consumables sold at the Gun shop.
  { id: 'ammo-pack', shop: 'guns', name: 'Ammo pack', price: 95, note: 'Refills reserve ammunition for every gun you own', ammoPack: true, model: 'models/shotgun-shells/shotgun-shells.glb' },
  { id: 'gear-laser', shop: 'guns', name: 'Green tactical laser', price: 220, note: 'Upgrades your weapon laser sight (L) to high-visibility green', laserUpgrade: true },
  { id: 'buy-medkit', shop: 'guns', name: 'First-aid kit', price: 120, note: 'Restores +50 health from the weapon wheel (Tab)', consumable: 'item-medkit', quantity: 1 },
  { id: 'buy-bandage', shop: 'guns', name: 'Field bandages (×2)', price: 75, note: 'Two quick patches · +25 health each', consumable: 'item-bandage', quantity: 2 },
  { id: 'buy-energy', shop: 'guns', name: 'Energy drinks (×2)', price: 60, note: '+15 health & 15s sprint boost each', consumable: 'item-energy', quantity: 2 },
  { id: 'buy-armor', shop: 'guns', name: 'Kevlar vest', price: 350, note: '+50 ballistic armor · halves incoming bullet damage', consumable: 'item-armor', quantity: 1 },

  // Saddles: bought once; the one in use goes on whichever horse you ride.
  { id: 'saddle-farm', shop: 'saddles', name: 'Farm saddle', price: 0, note: 'Plain brown leather on a red wool blanket', saddle: 'farm', swatch: [0x6b3d20, 0x8c3129] },
  { id: 'saddle-english', shop: 'saddles', name: 'English saddle', price: 650, note: 'Small black seat on a white quilted cloth', saddle: 'english', swatch: [0x211915, 0xeceae3] },
  { id: 'saddle-western', shop: 'saddles', name: 'Western saddle', price: 1200, note: 'Tooled tan leather, a horn and a striped blanket', saddle: 'western', swatch: [0xb4763a, 0x2f6f6a, 0xd8662f] },
  { id: 'saddle-royal', shop: 'saddles', name: 'Royal saddle', price: 3800, note: 'Crimson velvet, gold trim and a parade cloth', saddle: 'royal', swatch: [0x8d1226, 0x20316b, 0xd9ab3c] },
];

const ITEMS = new Map(SHOP_ITEMS.map(item => [item.id, item]));

interface CultureClothingEntry {
  cultureId: string;
  outfits: ClothesShopItem[];
  exclusive: boolean;
  shopOverrides: Partial<Record<ShopKind, CultureShopOverride>>;
  shopSign?: CultureShopSignConfig;
  products: Partial<Record<Exclude<ShopKind, 'clothes'>, ShopItem[]>>;
}

const BUILTIN_CAR_IDS = new Set<string>(['civic', 'fiesta', 'mini', 'kansai', 'cheetah', 'kawasaki', 'ridgeback', 'longhaul', 'gigant']);

const cultureClothing = new Map<string, CultureClothingEntry>();
const dlcClothingById = new Map<string, ClothesShopItem>();
const dlcShopItemsById = new Map<string, ShopItem>();
let activeClothingCultureId: string = DEFAULT_CULTURE_ID;
const clothingCultureListeners = new Set<() => void>();

function parseCultureColor(value: CultureColorValue): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/^#/, '');
    const parsed = Number.parseInt(cleaned, 16);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0x808080;
}

function notifyClothingCultureChanged(): void {
  for (const fn of [...clothingCultureListeners]) fn();
}

/** Registers a culture's outfits, shop overrides, sign styling, and era shop products (called by DLCManager on mount). */
export function registerCultureClothing(
  cultureId: string,
  outfits: readonly CultureOutfitSpec[] | undefined,
  exclusive: boolean,
  shopOverrides?: Partial<Record<ShopKind, CultureShopOverride>>,
  shopSign?: CultureShopSignConfig,
  shopProducts?: CultureShopProducts,
): void {
  const id = normalizeCultureId(cultureId);
  if (!id || id === DEFAULT_CULTURE_ID) return;
  unregisterCultureClothing(id);
  const scopeId = (raw: string) => (raw.includes(':') ? raw : `${id}:${raw}`);

  const items: ClothesShopItem[] = (outfits ?? []).map(spec => {
    const fullId = scopeId(spec.id);
    const accessories = (spec.accessories ?? []).filter((a): a is CultureAccessoryId => typeof a === 'string');
    const item: ClothesShopItem = {
      id: fullId,
      shop: 'clothes',
      name: spec.name,
      price: spec.price,
      note: spec.note,
      outfit: spec.outfit
        ? {
            jacket: parseCultureColor(spec.outfit.jacket),
            shirt: parseCultureColor(spec.outfit.shirt),
            trousers: parseCultureColor(spec.outfit.trousers),
          }
        : null,
      ...(spec.scuba ? { scuba: true as const } : {}),
      ...(accessories.length ? { accessories } : {}),
      ...(spec.accessoryColor !== undefined ? { accessoryColor: parseCultureColor(spec.accessoryColor) } : {}),
      ...(spec.model ? { modelUrl: spec.model } : {}),
      cultureId: id,
      ...(spec.default ? { default: true } : {}),
      ...(spec.keeper ? { keeper: true } : {}),
    };
    dlcClothingById.set(fullId, item);
    dlcShopItemsById.set(fullId, item);
    return item;
  });

  const products: CultureClothingEntry['products'] = {};
  if (shopProducts?.barber?.length) {
    products.barber = shopProducts.barber.map(spec => {
      const fullId = scopeId(spec.id);
      const hair: Hair = {};
      if (spec.hair.shade !== undefined) hair.shade = parseCultureColor(spec.hair.shade);
      if (spec.hair.crop !== undefined) hair.crop = spec.hair.crop;
      const item: ShopItem = { id: fullId, shop: 'barber', name: spec.name, price: spec.price, note: spec.note, hair, cultureId: id };
      dlcShopItemsById.set(fullId, item);
      return item;
    });
  }
  if (shopProducts?.laundry?.length) {
    products.laundry = shopProducts.laundry.map(spec => {
      const fullId = scopeId(spec.id);
      const item: ShopItem = { id: fullId, shop: 'laundry', name: spec.name, price: spec.price, note: spec.note, wash: true, cultureId: id };
      dlcShopItemsById.set(fullId, item);
      return item;
    });
  }
  if (shopProducts?.tattoo?.length) {
    products.tattoo = shopProducts.tattoo.map(spec => {
      const fullId = scopeId(spec.id);
      const item: ShopItem = {
        id: fullId, shop: 'tattoo', name: spec.name, price: spec.price, note: spec.note,
        tattoo: spec.tattoo, ...(spec.mark ? { mark: spec.mark } : {}), cultureId: id,
      };
      dlcShopItemsById.set(fullId, item);
      return item;
    });
  }
  if (shopProducts?.cars?.length) {
    products.cars = shopProducts.cars.map(spec => {
      const fullId = scopeId(spec.id);
      const carModel: CarModelId = BUILTIN_CAR_IDS.has(spec.vehicleId)
        ? spec.vehicleId
        : (spec.vehicleId.includes(':') ? spec.vehicleId : `${id}:${spec.vehicleId}`);
      const paint = spec.paint !== undefined ? parseCultureColor(spec.paint) : 0xc8a978;
      const item: ShopItem = {
        id: fullId, shop: 'cars', name: spec.name, price: spec.price, note: spec.note,
        car: carModel, paint,
        ...(spec.mark ? { mark: spec.mark } : {}),
        ...(spec.default ? { default: true } : {}),
        cultureId: id,
      };
      dlcShopItemsById.set(fullId, item);
      return item;
    });
  }
  if (shopProducts?.guns?.length) {
    products.guns = [];
    for (const spec of shopProducts.guns) {
      const fullId = scopeId(spec.id);
      let item: ShopItem | null = null;
      if (spec.gun) {
        item = {
          id: fullId, shop: 'guns', name: spec.name, price: spec.price, note: spec.note, gun: spec.gun,
          ...(spec.model ? { model: spec.model } : {}),
          ...(spec.mark ? { mark: spec.mark } : {}),
          cultureId: id,
        };
      } else if (spec.ammoPack) {
        item = { id: fullId, shop: 'guns', name: spec.name, price: spec.price, note: spec.note, ammoPack: true, ...(spec.model ? { model: spec.model } : {}), ...(spec.mark ? { mark: spec.mark } : {}), cultureId: id };
      } else if (spec.laserUpgrade) {
        item = { id: fullId, shop: 'guns', name: spec.name, price: spec.price, note: spec.note, laserUpgrade: true, ...(spec.mark ? { mark: spec.mark } : {}), cultureId: id };
      } else if (spec.consumable) {
        item = {
          id: fullId, shop: 'guns', name: spec.name, price: spec.price, note: spec.note,
          consumable: spec.consumable, quantity: spec.quantity ?? 1, ...(spec.mark ? { mark: spec.mark } : {}), cultureId: id,
        };
      }
      if (item) {
        dlcShopItemsById.set(fullId, item);
        products.guns.push(item);
      }
    }
  }

  cultureClothing.set(id, {
    cultureId: id,
    outfits: items,
    exclusive: Boolean(exclusive),
    shopOverrides: shopOverrides ? { ...shopOverrides } : {},
    ...(shopSign ? { shopSign: { ...shopSign } } : {}),
    products,
  });
  if (activeClothingCultureId === id) notifyClothingCultureChanged();
}

/** Removes a culture's outfits, shop overrides, and products (called by DLCManager on unmount). */
export function unregisterCultureClothing(cultureId: string): void {
  const id = normalizeCultureId(cultureId);
  const existing = cultureClothing.get(id);
  if (!existing) return;
  for (const item of existing.outfits) {
    dlcClothingById.delete(item.id);
    dlcShopItemsById.delete(item.id);
  }
  for (const list of Object.values(existing.products)) {
    for (const item of list ?? []) dlcShopItemsById.delete(item.id);
  }
  cultureClothing.delete(id);
  if (activeClothingCultureId === id) notifyClothingCultureChanged();
}

/** Switches which culture's clothing catalog and shop branding are active. */
export function setActiveCultureClothing(cultureId: string | undefined): void {
  const next = cultureId ? normalizeCultureId(cultureId) : DEFAULT_CULTURE_ID;
  if (next === activeClothingCultureId) return;
  activeClothingCultureId = next;
  notifyClothingCultureChanged();
}

/** Returns the active clothing culture id. */
export function getActiveClothingCultureId(): string {
  return activeClothingCultureId;
}

/** Subscribes to active clothing culture or catalog changes. */
export function onCultureClothingChanged(fn: () => void): () => void {
  clothingCultureListeners.add(fn);
  return () => { clothingCultureListeners.delete(fn); };
}

/** Returns ShopInfo for `kind` with the active (or specified) culture's overrides applied. */
export function getShopInfo(kind: ShopKind, cultureId = activeClothingCultureId): ShopInfo {
  const base = SHOPS[kind];
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  const ov = entry?.shopOverrides[kind];
  if (!ov) return base;
  return {
    ...base,
    ...(ov.name ? { name: ov.name } : {}),
    ...(ov.icon ? { icon: ov.icon } : {}),
    ...(ov.color ? { color: ov.color } : {}),
    ...(ov.tagline ? { tagline: ov.tagline } : {}),
    ...(ov.keeper ? { keeper: ov.keeper } : {}),
    ...(ov.hours !== undefined ? { hours: ov.hours } : {}),
    ...(ov.listLabel ? { listLabel: ov.listLabel } : {}),
    ...(ov.signStyle ? { signStyle: ov.signStyle } : {}),
    ...(ov.signImage ? { signImage: ov.signImage } : {}),
  };
}

/** Returns resolved street sign visual styling for `kind` in the active (or specified) culture. */
export function getShopSignConfig(kind: ShopKind, cultureId = activeClothingCultureId): ResolvedShopSignConfig {
  const info = getShopInfo(kind, cultureId);
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  const ov = entry?.shopOverrides[kind];
  const sign = entry?.shopSign;
  return {
    style: ov?.signStyle ?? sign?.style ?? 'modern',
    background: ov?.color ?? sign?.background ?? info.color,
    borderColor: sign?.borderColor,
    textColor: sign?.textColor,
    imageUrl: ov?.signImage,
  };
}

/** Returns the default starter vehicle item id for a culture (falls back to 'car-civic'). */
export function defaultCarIdForCulture(cultureId = activeClothingCultureId): string {
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  const cars = entry?.products.cars;
  if (cars && cars.length > 0) {
    const flagged = cars.find(c => c.shop === 'cars' && c.default);
    if (flagged) return flagged.id;
    const free = cars.find(c => c.price === 0);
    if (free) return free.id;
    return cars[0].id;
  }
  return 'car-civic';
}

/** Returns the default starter outfit id for a culture (falls back to 'outfit-original'). */
export function defaultOutfitIdForCulture(cultureId = activeClothingCultureId): string {
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  if (entry && entry.outfits.length > 0) {
    const flagged = entry.outfits.find(o => o.default);
    if (flagged) return flagged.id;
    const free = entry.outfits.find(o => o.price === 0);
    if (free) return free.id;
    if (entry.exclusive) return entry.outfits[0].id;
  }
  return 'outfit-original';
}

/** Returns the shopkeeper's outfit look for a culture, or null if the culture has no custom clothing. */
export function keeperOutfitForCulture(cultureId = activeClothingCultureId): ClothesShopItem | null {
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  if (!entry || entry.outfits.length === 0) return null;
  return entry.outfits.find(o => o.keeper)
    ?? entry.outfits.find(o => o.default)
    ?? entry.outfits[0]
    ?? null;
}

export const shopItem = (id: string): ShopItem | undefined => ITEMS.get(id) ?? dlcShopItemsById.get(id) ?? dlcClothingById.get(id);

export const itemsOf = (shop: ShopKind, cultureId = activeClothingCultureId): ShopItem[] => {
  const entry = cultureClothing.get(normalizeCultureId(cultureId));
  if (shop === 'clothes') {
    if (entry && entry.outfits.length > 0) {
      if (entry.exclusive) return [...entry.outfits];
      const modern = SHOP_ITEMS.filter(item => item.shop === 'clothes');
      return [...entry.outfits, ...modern];
    }
  } else if (entry?.products[shop]?.length) {
    return [...entry.products[shop]!];
  }
  return SHOP_ITEMS.filter(item => item.shop === shop);
};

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
  /** Optional custom GLB URL for a weapon replacing the base gun shape mesh: a DLC asset URL, or `models/…` under the client's base URL. */
  gunModel?: string | null;
  /** Optional custom display name for the currently equipped weapon (e.g. DLC melee weapon). */
  gunName?: string | null;
  /** Optional custom icon/mark for the currently equipped weapon. */
  gunIcon?: string | null;
  /** True when the 3D scuba dive kit (tank, mask, flippers) is worn. */
  scuba?: boolean;
  /** Optional bone-mounted 3D era wearable accessories. */
  accessories?: readonly CultureAccessoryId[];
  /** Optional accent colour for procedural era wearables. */
  accessoryColor?: number;
  /** Optional URL of a rigged Bip01 GLB replacing the modern explorer body mesh. */
  modelUrl?: string;
  /** Without the outfit's hat, as at the barber's. */
  bareheaded?: boolean;
}

export type Purchase = { ok: true; item: ShopItem } | { ok: false; error: string };

interface Saved {
  cash: number;
  owned: string[];
  outfit: string;
  /** Per-culture equipped outfit id so switching eras dresses the explorer appropriately. */
  outfitByCulture: Record<string, string>;
  hair: string;
  car: string;
  /** Per-culture active vehicle id so switching eras drives an era-appropriate vehicle. */
  carByCulture: Record<string, string>;
  gun: string | null;
  saddle: string;
  clean: number;
  paid: number;
  ammo: Partial<Record<GunShape, AmmoCount>>;
  items: Partial<Record<UsableItemId, number>>;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const starterItems = (): Partial<Record<UsableItemId, number>> => {
  const out: Partial<Record<UsableItemId, number>> = {};
  for (const spec of USABLE_ITEMS) {
    if (spec.starterCount > 0) out[spec.id] = spec.starterCount;
  }
  return out;
};

const fresh = (): Saved => ({
  cash: STARTING_CASH, owned: ['outfit-original', 'car-civic'], outfit: 'outfit-original', outfitByCulture: {}, hair: 'hair-trim',
  car: 'car-civic', carByCulture: {}, gun: null, saddle: 'saddle-farm', clean: 1, paid: 0, ammo: {}, items: starterItems(),
});

export class PlayerWallet {
  private data: Saved;
  private listeners = new Set<() => void>();
  private look: PlayerLook | null = null;
  private unsubCulture: () => void;

  constructor(private key: string, private storage: Store | null) {
    this.data = this.load();
    this.unsubCulture = onCultureClothingChanged(() => {
      this.look = null;
      for (const listener of [...this.listeners]) listener();
    });
  }

  /** Stops listening for culture clothing changes (optional cleanup in tests). */
  dispose(): void {
    this.unsubCulture();
  }

  private load(): Saved {
    const data = fresh();
    try {
      const value = JSON.parse(this.storage?.getItem(this.key) ?? 'null');
      if (!value || typeof value !== 'object') return data;
      if (typeof value.cash === 'number' && Number.isFinite(value.cash) && value.cash >= 0) data.cash = value.cash;
      if (Array.isArray(value.owned)) {
        for (const id of value.owned) {
          if (typeof id !== 'string') continue;
          // Preserve DLC-scoped outfit IDs (containing ':') even if the DLC has not mounted yet.
          if ((shopItem(id) || id.includes(':')) && !data.owned.includes(id)) data.owned.push(id);
        }
      }
      const pick = (id: unknown, shop: ShopKind, owned: boolean) => {
        if (typeof id !== 'string') return null;
        const found = shopItem(id);
        return found?.shop === shop && (!owned || data.owned.includes(id)) ? id : null;
      };
      data.outfit = pick(value.outfit, 'clothes', true) ?? data.outfit;
      if (value.outfitByCulture && typeof value.outfitByCulture === 'object') {
        for (const [cid, oid] of Object.entries(value.outfitByCulture as Record<string, unknown>)) {
          if (typeof cid === 'string' && typeof oid === 'string' && oid.trim()) {
            data.outfitByCulture[normalizeCultureId(cid)] = oid;
          }
        }
      }
      data.hair = pick(value.hair, 'barber', false) ?? (typeof value.hair === 'string' && value.hair.includes(':') ? value.hair : data.hair);
      data.car = pick(value.car, 'cars', true) ?? data.car;
      if (value.carByCulture && typeof value.carByCulture === 'object') {
        for (const [cid, vid] of Object.entries(value.carByCulture as Record<string, unknown>)) {
          if (typeof cid === 'string' && typeof vid === 'string' && vid.trim()) {
            data.carByCulture[normalizeCultureId(cid)] = vid;
          }
        }
      }
      const gunPick = pick(value.gun, 'guns', true);
      data.gun = gunPick && isGunWeaponItem(shopItem(gunPick)) ? gunPick : null;
      data.saddle = pick(value.saddle, 'saddles', true) ?? data.saddle;
      if (typeof value.clean === 'number' && value.clean >= 0 && value.clean <= 1) data.clean = value.clean;
      if (typeof value.paid === 'number' && value.paid >= 0 && value.paid < PAY_SECONDS) data.paid = value.paid;
      if (value.ammo && typeof value.ammo === 'object') {
        for (const [shape, raw] of Object.entries(value.ammo as Record<string, unknown>)) {
          if (!(shape in AMMO_SPECS) || !raw || typeof raw !== 'object') continue;
          const spec = AMMO_SPECS[shape as GunShape];
          const r = raw as { mag?: unknown; reserve?: unknown };
          const mag = typeof r.mag === 'number' && Number.isFinite(r.mag) ? Math.max(0, Math.min(spec.magSize, Math.floor(r.mag))) : spec.magSize;
          const reserve = typeof r.reserve === 'number' && Number.isFinite(r.reserve) ? Math.max(0, Math.min(spec.maxReserve, Math.floor(r.reserve))) : spec.startReserve;
          data.ammo[shape as GunShape] = { mag, reserve };
        }
      }
      // Backward compatibility: ensure every owned gun has an initialized ammo entry.
      for (const id of data.owned) {
        const item = shopItem(id);
        if (isGunWeaponItem(item) && !data.ammo[item.gun]) {
          data.ammo[item.gun] = defaultAmmoFor(item.gun);
        }
      }
      if (value.items && typeof value.items === 'object') {
        data.items = {};
        for (const [id, qty] of Object.entries(value.items as Record<string, unknown>)) {
          if (!isUsableItemId(id)) continue;
          if (typeof qty !== 'number' || !Number.isFinite(qty)) continue;
          const clamped = Math.max(0, Math.min(usableItemSpec(id).maxStack, Math.floor(qty)));
          if (clamped > 0) data.items[id] = clamped;
        }
      }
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

  owns(id: string): boolean {
    if (this.data.owned.includes(id)) return true;
    const item = shopItem(id);
    if (item?.shop === 'clothes' && (item.default || item.price === 0)) return true;
    if (item?.shop === 'cars' && (item.default || item.price === 0)) return true;
    if (item?.shop === 'saddles' && item.price === 0) return true;
    return false;
  }

  /** The saddle that goes on the horse you ride. */
  saddle(): SaddleStyle {
    const item = shopItem(this.data.saddle);
    return item?.shop === 'saddles' ? item.saddle : 'farm';
  }

  /** The vehicle item id currently active for the active culture. */
  activeCarId(cultureId = activeClothingCultureId): string {
    const cid = normalizeCultureId(cultureId);
    if (cid === DEFAULT_CULTURE_ID) return this.data.car;
    const saved = this.data.carByCulture[cid];
    if (saved) {
      const found = shopItem(saved);
      if (found?.shop === 'cars' && this.owns(saved)) return saved;
    }
    const entry = cultureClothing.get(cid);
    if (entry?.products.cars?.length) {
      return defaultCarIdForCulture(cid);
    }
    return this.data.car;
  }

  /** The outfit id currently worn for the active culture. */
  activeOutfitId(cultureId = activeClothingCultureId): string {
    const cid = normalizeCultureId(cultureId);
    if (cid === DEFAULT_CULTURE_ID) return this.data.outfit;
    const saved = this.data.outfitByCulture[cid];
    if (saved) {
      const found = shopItem(saved);
      if (found?.shop === 'clothes' && this.owns(saved)) return saved;
    }
    const entry = cultureClothing.get(cid);
    if (entry && entry.outfits.length > 0) {
      return defaultOutfitIdForCulture(cid);
    }
    return this.data.outfit;
  }

  /** Whether this item is the one worn, driven or carried now (a tattoo: whether it is on). */
  using(id: string): boolean {
    const d = this.data;
    const item = shopItem(id);
    return id === this.activeOutfitId() || id === d.hair || id === this.activeCarId() || id === d.gun || id === d.saddle
      || (item?.shop === 'tattoo' && this.owns(id))
      || (item?.shop === 'guns' && 'laserUpgrade' in item && this.owns(id));
  }

  /** Whether buying or using this item would do anything. */
  available(item: ShopItem): boolean {
    if (item.shop === 'laundry') return this.data.clean < 1;
    if (item.shop === 'tattoo') return !this.owns(item.id);
    if (item.shop === 'guns') {
      if ('ammoPack' in item) {
        return this.ownedGuns().some(g => this.getAmmo(g.gun).reserve < AMMO_SPECS[g.gun].maxReserve);
      }
      if ('laserUpgrade' in item) return !this.owns(item.id);
      if ('consumable' in item) {
        return this.itemCount(item.consumable) < usableItemSpec(item.consumable).maxStack;
      }
      // The carried gun can be put away again.
      return true;
    }
    return !this.using(item.id);
  }

  /** Buys the item (or pays for the service) and puts it to use. Owned things are used for free. */
  buy(id: string): Purchase {
    const item = shopItem(id);
    if (!item) return { ok: false, error: 'Not for sale' };
    const d = this.data;
    const owned = this.owns(id);
    const keeps = item.shop === 'clothes'
      || item.shop === 'cars'
      || item.shop === 'tattoo'
      || item.shop === 'saddles'
      || (item.shop === 'guns' && ('gun' in item || 'laserUpgrade' in item));
    if (!this.available(item)) {
      if (item.shop === 'laundry') return { ok: false, error: 'Your clothes are clean' };
      if (item.shop === 'guns' && 'ammoPack' in item) {
        return { ok: false, error: this.ownedGuns().length ? 'Ammo is already full' : 'Buy a gun first' };
      }
      if (item.shop === 'guns' && 'consumable' in item) {
        return { ok: false, error: 'Carrying the maximum amount' };
      }
      return { ok: false, error: 'You already have this' };
    }
    const price = keeps && owned ? 0 : item.price;
    if (price > d.cash) return { ok: false, error: `You are ${formatCash(price - d.cash)} short` };
    d.cash -= price;
    if (keeps && !owned) d.owned.push(id);
    switch (item.shop) {
      case 'clothes':
        if (activeClothingCultureId === DEFAULT_CULTURE_ID) {
          d.outfit = id;
        } else {
          d.outfitByCulture[activeClothingCultureId] = id;
        }
        d.clean = 1;
        break;
      case 'barber': d.hair = id; break;
      case 'laundry': d.clean = 1; break;
      case 'saddles': d.saddle = id; break;
      case 'cars':
        if (activeClothingCultureId === DEFAULT_CULTURE_ID) {
          d.car = id;
        } else {
          d.carByCulture[activeClothingCultureId] = id;
        }
        break;
      case 'guns':
        if ('gun' in item) {
          if (!owned || !d.ammo[item.gun]) d.ammo[item.gun] = defaultAmmoFor(item.gun);
          d.gun = d.gun === id ? null : id;
        } else if ('ammoPack' in item) {
          this.refillAllAmmoInternal();
        } else if ('consumable' in item) {
          const spec = usableItemSpec(item.consumable);
          d.items[item.consumable] = Math.min(spec.maxStack, (d.items[item.consumable] ?? 0) + item.quantity);
        }
        break;
      case 'tattoo': break;
    }
    this.changed();
    return { ok: true, item };
  }

  /** Equips an owned weapon by shop item id, or holsters when passed null. */
  equipGun(id: string | null): boolean {
    if (id === null) {
      if (this.data.gun === null) return true;
      this.data.gun = null;
      this.changed();
      return true;
    }
    const item = shopItem(id);
    if (!isGunWeaponItem(item) || !this.owns(id)) return false;
    if (!this.data.ammo[item.gun]) this.data.ammo[item.gun] = defaultAmmoFor(item.gun);
    if (this.data.gun === id) return true;
    this.data.gun = id;
    this.changed();
    return true;
  }

  /** All firearms currently owned by the explorer, in catalog order. */
  ownedGuns(): GunShopWeapon[] {
    const seen = new Set<string>();
    const out: GunShopWeapon[] = [];
    for (const item of [...itemsOf('guns'), ...SHOP_ITEMS, ...dlcShopItemsById.values()]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (isGunWeaponItem(item) && this.owns(item.id)) out.push(item);
    }
    return out;
  }

  /** Whether the explorer has upgraded to the green tactical laser sight. */
  hasGreenLaser(): boolean {
    if (this.owns('gear-laser')) return true;
    for (const item of dlcShopItemsById.values()) {
      if (item.shop === 'guns' && 'laserUpgrade' in item && this.owns(item.id)) return true;
    }
    return false;
  }

  /** Whether the explorer owns the Scuba dive suit (or an era diving suit). */
  hasScubaSuit(): boolean {
    if (this.owns('outfit-scuba')) return true;
    for (const item of dlcClothingById.values()) {
      if (item.scuba && this.owns(item.id)) return true;
    }
    return false;
  }

  /** Current magazine and reserve counts for `gun`. */
  getAmmo(gun: GunShape): AmmoCount {
    const entry = this.data.ammo[gun];
    if (entry) return { mag: entry.mag, reserve: entry.reserve };
    return defaultAmmoFor(gun);
  }

  /** Consumes 1 round from `gun`'s magazine. Returns false when the magazine is empty. */
  consumeRound(gun: GunShape): boolean {
    const entry = this.data.ammo[gun] ?? (this.data.ammo[gun] = defaultAmmoFor(gun));
    if (entry.mag <= 0) return false;
    entry.mag -= 1;
    this.changed();
    return true;
  }

  /** Moves rounds from reserve into the magazine up to magSize. Returns rounds loaded. */
  finishReload(gun: GunShape): number {
    const spec = AMMO_SPECS[gun];
    const entry = this.data.ammo[gun] ?? (this.data.ammo[gun] = defaultAmmoFor(gun));
    const needed = Math.max(0, spec.magSize - entry.mag);
    const loaded = Math.min(needed, entry.reserve);
    if (loaded <= 0) return 0;
    entry.mag += loaded;
    entry.reserve -= loaded;
    this.changed();
    return loaded;
  }

  /** Adds reserve rounds for `gun`, clamped to maxReserve. Returns rounds actually added. */
  addAmmo(gun: GunShape, rounds: number): number {
    if (!(rounds > 0)) return 0;
    const spec = AMMO_SPECS[gun];
    const entry = this.data.ammo[gun] ?? (this.data.ammo[gun] = defaultAmmoFor(gun));
    const before = entry.reserve;
    entry.reserve = Math.min(spec.maxReserve, before + Math.floor(rounds));
    const added = entry.reserve - before;
    if (added > 0) this.changed();
    return added;
  }

  private refillAllAmmoInternal(): number {
    let total = 0;
    for (const g of this.ownedGuns()) {
      const spec = AMMO_SPECS[g.gun];
      const entry = this.data.ammo[g.gun] ?? (this.data.ammo[g.gun] = defaultAmmoFor(g.gun));
      const before = entry.reserve;
      entry.reserve = Math.min(spec.maxReserve, before + spec.packSize);
      total += entry.reserve - before;
    }
    return total;
  }

  /** How many of usable item `id` the explorer is carrying. */
  itemCount(id: UsableItemId): number {
    return this.data.items[id] ?? 0;
  }

  /** Consumes one usable item from inventory. Returns false if none left. */
  useItem(id: UsableItemId): boolean {
    const count = this.data.items[id] ?? 0;
    if (count <= 0) return false;
    if (count === 1) delete this.data.items[id];
    else this.data.items[id] = count - 1;
    this.changed();
    return true;
  }

  /** Adds `qty` usable items to inventory, clamped to maxStack. Returns amount added. */
  addItem(id: UsableItemId, qty = 1): number {
    if (!(qty > 0)) return 0;
    const spec = usableItemSpec(id);
    const before = this.data.items[id] ?? 0;
    const next = Math.min(spec.maxStack, before + Math.floor(qty));
    const added = next - before;
    if (added > 0) {
      this.data.items[id] = next;
      this.changed();
    }
    return added;
  }

  /**
   * Arrested: pays a fine, as much of it as there is cash for, and loses the
   * gun in hand for good. Returns what was paid and the gun taken, if any.
   */
  arrest(fine: number): { paid: number; gun: ShopItem | null } {
    const d = this.data;
    const paid = Math.max(0, Math.min(d.cash, Math.round(fine)));
    d.cash -= paid;
    const gun = d.gun ? shopItem(d.gun) ?? null : null;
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
    const item = shopItem(this.activeCarId());
    return item?.shop === 'cars' ? { model: item.car, paint: item.paint } : { model: 'civic', paint: 0xf2f4f8 };
  }

  /** How the character looks now; the same object until something changes. */
  getLook(): PlayerLook {
    if (this.look) return this.look;
    const d = this.data;
    const outfit = shopItem(this.activeOutfitId()), hair = shopItem(d.hair), gun = d.gun ? shopItem(d.gun) : undefined;
    const clothes = outfit?.shop === 'clothes' ? outfit : undefined;
    const tattooSet = new Set<string>();
    for (const item of [...SHOP_ITEMS, ...dlcShopItemsById.values()]) {
      if (item.shop === 'tattoo' && this.owns(item.id)) tattooSet.add(item.tattoo);
    }
    return this.look = {
      outfit: clothes ? clothes.outfit : null,
      hair: hair?.shop === 'barber' ? hair.hair : {},
      tattoos: [...tattooSet],
      clean: Math.ceil(d.clean / CLEAN_STEP) * CLEAN_STEP,
      gun: isGunWeaponItem(gun) ? gun.gun : null,
      ...(isGunWeaponItem(gun) && gun.model ? { gunModel: gun.model } : {}),
      ...(isGunWeaponItem(gun) && (gun.cultureId || gun.model) ? { gunName: gun.name } : {}),
      ...(isGunWeaponItem(gun) && gun.mark ? { gunIcon: gun.mark } : {}),
      scuba: Boolean(clothes?.scuba),
      ...(clothes?.accessories?.length ? { accessories: clothes.accessories } : {}),
      ...(clothes?.accessoryColor !== undefined ? { accessoryColor: clothes.accessoryColor } : {}),
      modelUrl: clothes?.modelUrl ?? CLASSIC_BODY,
    };
  }
}

/** "$45", "$12,500": the wallet deals in whole units of the era's money. */
export function formatCash(amount: number): string {
  return `${getCurrencySymbol()}${Math.round(amount).toLocaleString('en-US')}`;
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
