import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  CULTURE_ACCESSORY_IDS,
  DEFAULT_CULTURE_ID,
  validateCultureConfig,
  type CultureConfig,
} from '@cityzen/shared';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) {
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
    return nextResolve(specifier, context);
  },
});

const {
  getShopInfo,
  itemsOf,
  keeperOutfitForCulture,
  PlayerWallet,
  registerCultureClothing,
  setActiveCultureClothing,
  unregisterCultureClothing,
} = await import('../src/world/explore/PlayerWallet.ts');
const { createAccessory, disposeWearable } = await import('../src/world/explore/WearableAccessories.ts');
const { ShopPreviewModel } = await import('../src/ui/ShopPreviewModel.ts');
const { registerCulture, setActiveCulture, unregisterCulture } = await import('../src/cart/cultureRegistry.ts');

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
    assert.ok(dirs.length >= 12);

    for (const dir of dirs) {
      const pack = JSON.parse(fs.readFileSync(path.join(dlcRoot, dir, 'pack.json'), 'utf8')) as {
        cultures?: CultureConfig[];
      };
      for (const c of pack.cultures ?? []) {
        const errors = validateCultureConfig(c);
        assert.deepEqual(errors, [], `Validation errors in dlc/${dir}/pack.json`);
        assert.ok((c.outfits?.length ?? 0) >= 4, `dlc/${dir} should define outfits`);
        assert.equal(c.exclusiveOutfits, true, `dlc/${dir} should enable exclusiveOutfits`);
        assert.ok(c.shopOverrides?.clothes?.name, `dlc/${dir} should override clothing store name`);
        assert.ok(c.outfits?.some(o => o.default), `dlc/${dir} should have a default starter outfit`);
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
    assert.ok(errors.some(e => e.includes('invalid price')));
    assert.ok(errors.some(e => e.includes('unknown accessory')));
    assert.ok(errors.some(e => e.includes('duplicate outfit id')));
    assert.ok(errors.some(e => e.includes('unknown shop kind')));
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
    assert.equal(getShopInfo('clothes').name, 'Clothing store');
    assert.equal(itemsOf('clothes').some(i => i.id === 'outfit-navy'), true);
    assert.equal(keeperOutfitForCulture(), null);

    // Activate culture
    setActiveCulture(TEST_CULTURE_ID);
    assert.equal(getShopInfo('clothes').name, 'Tailor & Fullonica');
    assert.equal(getShopInfo('clothes').keeper, 'tailor');
    const clothes = itemsOf('clothes');
    assert.deepEqual(clothes.map(c => c.id), [`${TEST_CULTURE_ID}:tunic`, `${TEST_CULTURE_ID}:senator`]);
    assert.equal(keeperOutfitForCulture()?.id, `${TEST_CULTURE_ID}:senator`);

    // Revert to Modern
    setActiveCulture(DEFAULT_CULTURE_ID);
    assert.equal(getShopInfo('clothes').name, 'Clothing store');
    assert.equal(itemsOf('clothes').some(i => i.id === 'outfit-navy'), true);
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
    assert.equal(wallet.buy('outfit-navy').ok, true);
    assert.equal(wallet.getLook().outfit?.jacket, 0x24365e);

    // Switching to Rome automatically puts on the Roman starter tunic and notifies listeners
    let notified = 0;
    const unsub = wallet.subscribe(() => { notified++; });
    setActiveCulture(TEST_CULTURE_ID);
    assert.ok(notified > 0);
    assert.equal(wallet.activeOutfitId(), `${TEST_CULTURE_ID}:tunic`);
    assert.equal(wallet.getLook().outfit?.jacket, 0xe5d8c0);

    // Buy the Senatorial Toga
    const res = wallet.buy(`${TEST_CULTURE_ID}:senator`);
    assert.equal(res.ok, true);
    assert.deepEqual(wallet.getLook().accessories, ['toga-drape', 'laurel']);
    assert.equal(wallet.getLook().accessoryColor, 0x7b2d4e);

    // Switching back to Modern restores Navy Blazer
    setActiveCulture(DEFAULT_CULTURE_ID);
    assert.equal(wallet.activeOutfitId(), 'outfit-navy');
    assert.equal(wallet.getLook().outfit?.jacket, 0x24365e);
    assert.equal(wallet.getLook().accessories, undefined);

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
    assert.equal(reloaded.owns(`${TEST_CULTURE_ID}:senator`), true);
    assert.equal(reloaded.activeOutfitId(), `${TEST_CULTURE_ID}:senator`);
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
    assert.deepEqual(model.rows().map(r => r.name), ['Plebeian Tunic', 'Legionary Kit']);
    assert.equal(model.select(`${TEST_CULTURE_ID}:legionary`), true);
    assert.deepEqual(model.previewLook().accessories, ['galea']);
    assert.equal(model.previewLook().accessoryColor, 0xa82424);
    wallet.dispose();
  });

  it('builds and disposes every procedural wearable accessory cleanly', () => {
    for (const id of CULTURE_ACCESSORY_IDS) {
      const mount = createAccessory(id, 0xabcdef);
      assert.match(mount.bone, /^Bip01_/);
      assert.ok(mount.object.children.length > 0);
      disposeWearable(mount.object);
    }
  });
});
