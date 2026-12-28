import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CULTURE_ACCESSORY_IDS,
  DEFAULT_CULTURE_ID,
  validateCultureConfig,
  type CultureConfig,
} from '@cityzen/shared';
import {
  getShopInfo,
  itemsOf,
  keeperOutfitForCulture,
  PlayerWallet,
  registerCultureClothing,
  setActiveCultureClothing,
  unregisterCultureClothing,
} from '../src/world/explore/PlayerWallet.js';
import { createAccessory, disposeWearable } from '../src/world/explore/WearableAccessories.js';
import { ShopPreviewModel } from '../src/ui/ShopPreviewModel.js';
import { registerCulture, setActiveCulture, unregisterCulture } from '../src/cart/cultureRegistry.js';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

const TEST_CULTURE_ID = 'test-rome-clothes';

afterEach(() => {
  setActiveCulture(DEFAULT_CULTURE_ID);
  setActiveCultureClothing(DEFAULT_CULTURE_ID);
  unregisterCultureClothing(TEST_CULTURE_ID);
  unregisterCulture(TEST_CULTURE_ID);
});

describe('Culture- and era-matching clothing & stores', () => {
  it('validates outfits and shopOverrides across all 12 shipped DLC packs', () => {
    const dlcRoot = path.resolve(process.cwd(), 'dlc');
    const dirs = fs.readdirSync(dlcRoot).filter(d => fs.existsSync(path.join(dlcRoot, d, 'pack.json')));
    expect(dirs.length).toBeGreaterThanOrEqual(12);

    for (const dir of dirs) {
      const pack = JSON.parse(fs.readFileSync(path.join(dlcRoot, dir, 'pack.json'), 'utf8')) as {
        cultures?: CultureConfig[];
      };
      for (const c of pack.cultures ?? []) {
        const errors = validateCultureConfig(c);
        expect(errors, `Validation errors in dlc/${dir}/pack.json`).toEqual([]);
        expect(c.outfits?.length ?? 0, `dlc/${dir} should define outfits`).toBeGreaterThanOrEqual(4);
        expect(c.exclusiveOutfits, `dlc/${dir} should enable exclusiveOutfits`).toBe(true);
        expect(c.shopOverrides?.clothes?.name, `dlc/${dir} should override clothing store name`).toBeTruthy();
        expect(c.outfits?.some(o => o.default), `dlc/${dir} should have a default starter outfit`).toBe(true);
      }
    }
  });

  it('rejects invalid accessories, duplicate outfit ids, negative prices, and unknown shop kinds', () => {
    const errors = validateCultureConfig({
      id: 'bad-era',
      name: 'Bad Era',
      outfits: [
        { id: 'dup', name: 'A', price: -10, note: '', outfit: null, accessories: ['not-a-hat' as never] },
        { id: 'dup', name: 'B', price: 50, note: '', outfit: null },
      ],
      shopOverrides: {
        ['invalid-shop' as never]: { name: 'Oops' },
      },
    });
    expect(errors.some(e => e.includes('invalid price'))).toBe(true);
    expect(errors.some(e => e.includes('unknown accessory'))).toBe(true);
    expect(errors.some(e => e.includes('duplicate outfit id'))).toBe(true);
    expect(errors.some(e => e.includes('unknown shop kind'))).toBe(true);
  });

  it('switches clothing store catalog, shop branding, and shopkeeper outfit with active culture', () => {
    registerCultureClothing(
      TEST_CULTURE_ID,
      [
        { id: 'tunic', name: 'Plebeian Tunic', price: 0, note: 'Starter tunic', outfit: { jacket: '#e5d8c0', shirt: '#d8c7a9', trousers: '#8a5a3c' }, default: true },
        { id: 'senator', name: 'Senatorial Toga', price: 500, note: 'Purple & laurel', outfit: { jacket: '#f4ede0', shirt: '#7b2d4e', trousers: '#e5d8c0' }, accessories: ['toga-drape', 'laurel'], accessoryColor: '#7b2d4e', keeper: true },
      ],
      true,
      { clothes: { name: 'Tailor & Fullonica', keeper: 'tailor', tagline: 'Tunics and togas' } },
    );
    registerCulture({ id: TEST_CULTURE_ID, name: 'Test Rome' });

    // Modern before switching
    expect(getShopInfo('clothes').name).toBe('Clothing store');
    expect(itemsOf('clothes').some(i => i.id === 'outfit-navy')).toBe(true);
    expect(keeperOutfitForCulture()).toBeNull();

    // Activate culture
    setActiveCulture(TEST_CULTURE_ID);
    expect(getShopInfo('clothes').name).toBe('Tailor & Fullonica');
    expect(getShopInfo('clothes').keeper).toBe('tailor');
    const clothes = itemsOf('clothes');
    expect(clothes.map(c => c.id)).toEqual([`${TEST_CULTURE_ID}:tunic`, `${TEST_CULTURE_ID}:senator`]);
    expect(keeperOutfitForCulture()?.id).toBe(`${TEST_CULTURE_ID}:senator`);

    // Revert to Modern
    setActiveCulture(DEFAULT_CULTURE_ID);
    expect(getShopInfo('clothes').name).toBe('Clothing store');
    expect(itemsOf('clothes').some(i => i.id === 'outfit-navy')).toBe(true);
  });

  it('auto-dresses player in era starter outfit, keeps per-culture outfits, and preserves DLC purchases across reloads', () => {
    const storage = memoryStorage();
    const wallet = new PlayerWallet('wallet-test', storage);
    registerCultureClothing(
      TEST_CULTURE_ID,
      [
        { id: 'tunic', name: 'Plebeian Tunic', price: 0, note: 'Starter', outfit: { jacket: '#e5d8c0', shirt: '#d8c7a9', trousers: '#8a5a3c' }, default: true },
        { id: 'senator', name: 'Senatorial Toga', price: 400, note: 'Purple & laurel', outfit: { jacket: '#f4ede0', shirt: '#7b2d4e', trousers: '#e5d8c0' }, accessories: ['toga-drape', 'laurel'], accessoryColor: '#7b2d4e' },
      ],
      true,
    );
    registerCulture({ id: TEST_CULTURE_ID, name: 'Test Rome' });

    // Buy a modern outfit first
    expect(wallet.buy('outfit-navy').ok).toBe(true);
    expect(wallet.getLook().outfit?.jacket).toBe(0x24365e);

    // Switching to Rome automatically puts on the Roman starter tunic and notifies listeners
    let notified = 0;
    const unsub = wallet.subscribe(() => { notified++; });
    setActiveCulture(TEST_CULTURE_ID);
    expect(notified).toBeGreaterThan(0);
    expect(wallet.activeOutfitId()).toBe(`${TEST_CULTURE_ID}:tunic`);
    expect(wallet.getLook().outfit?.jacket).toBe(0xe5d8c0);

    // Buy the Senatorial Toga
    const res = wallet.buy(`${TEST_CULTURE_ID}:senator`);
    expect(res.ok).toBe(true);
    expect(wallet.getLook().accessories).toEqual(['toga-drape', 'laurel']);
    expect(wallet.getLook().accessoryColor).toBe(0x7b2d4e);

    // Switching back to Modern restores Navy Blazer
    setActiveCulture(DEFAULT_CULTURE_ID);
    expect(wallet.activeOutfitId()).toBe('outfit-navy');
    expect(wallet.getLook().outfit?.jacket).toBe(0x24365e);
    expect(wallet.getLook().accessories).toBeUndefined();

    // Simulate reload BEFORE the DLC has mounted
    unsub();
    wallet.dispose();
    unregisterCultureClothing(TEST_CULTURE_ID);
    const reloaded = new PlayerWallet('wallet-test', storage);
    // Re-mount DLC after reload
    registerCultureClothing(
      TEST_CULTURE_ID,
      [
        { id: 'tunic', name: 'Plebeian Tunic', price: 0, note: 'Starter', outfit: { jacket: '#e5d8c0', shirt: '#d8c7a9', trousers: '#8a5a3c' }, default: true },
        { id: 'senator', name: 'Senatorial Toga', price: 400, note: 'Purple & laurel', outfit: { jacket: '#f4ede0', shirt: '#7b2d4e', trousers: '#e5d8c0' }, accessories: ['toga-drape', 'laurel'], accessoryColor: '#7b2d4e' },
      ],
      true,
    );
    setActiveCulture(TEST_CULTURE_ID);
    expect(reloaded.owns(`${TEST_CULTURE_ID}:senator`)).toBe(true);
    expect(reloaded.activeOutfitId()).toBe(`${TEST_CULTURE_ID}:senator`);
    reloaded.dispose();
  });

  it('previews era outfits and accessories in ShopPreviewModel', () => {
    registerCultureClothing(
      TEST_CULTURE_ID,
      [
        { id: 'tunic', name: 'Plebeian Tunic', price: 0, note: 'Starter', outfit: { jacket: '#e5d8c0', shirt: '#d8c7a9', trousers: '#8a5a3c' }, default: true },
        { id: 'legionary', name: 'Legionary Kit', price: 600, note: 'Galea helm', outfit: { jacket: '#9c2f24', shirt: '#b84a39', trousers: '#6b4730' }, accessories: ['galea'], accessoryColor: '#a82424' },
      ],
      true,
    );
    registerCulture({ id: TEST_CULTURE_ID, name: 'Test Rome' });
    setActiveCulture(TEST_CULTURE_ID);

    const wallet = new PlayerWallet('preview-test', memoryStorage());
    const model = new ShopPreviewModel(wallet);
    model.reset('clothes');
    expect(model.rows().map(r => r.name)).toEqual(['Plebeian Tunic', 'Legionary Kit']);
    expect(model.select(`${TEST_CULTURE_ID}:legionary`)).toBe(true);
    expect(model.previewLook().accessories).toEqual(['galea']);
    expect(model.previewLook().accessoryColor).toBe(0xa82424);
    wallet.dispose();
  });

  it('builds and disposes every procedural wearable accessory cleanly', () => {
    for (const id of CULTURE_ACCESSORY_IDS) {
      const mount = createAccessory(id, 0xabcdef);
      expect(mount.bone).toMatch(/^Bip01_/);
      expect(mount.object.children.length).toBeGreaterThan(0);
      disposeWearable(mount.object);
    }
  });
});
