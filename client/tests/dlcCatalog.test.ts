import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { DEFAULT_CULTURE_ID, type CultureConfig } from '@cityzen/shared';
import {
  MODERN_ENTRY,
  OFFICIAL_DLC_CATALOG,
  matchesCultureBaseId,
  resolveDlcCatalog,
  timelineOrder,
} from '../src/ui/dlcCatalogData.ts';

describe('Era DLC catalog promotion data', () => {
  it('promotes all 16 official Era DLCs with preview art on disk', async () => {
    const ids = OFFICIAL_DLC_CATALOG.map(e => e.id);
    assert.deepEqual(ids, [
      'abyssal-reef',
      'ww2-times',
      'age-of-pyramids',
      'imperial-rome',
      'cyberpunk-2099',
      'art-deco-1920s',
      'wild-west',
      'edo-japan',
      'polynesian-island',
      'medieval-europe',
      'viking-norse',
      'tibetan-plateau',
      'ming-china',
      'ancient-india',
      'maya-aztec-inca',
      'imperial-ethiopia',
    ]);
    assert.equal(OFFICIAL_DLC_CATALOG[0].badge, 'NEW');
    for (const entry of [MODERN_ENTRY, ...OFFICIAL_DLC_CATALOG]) {
      assert.ok(entry.previewImage, `${entry.id} should define a previewImage`);
      const info = await stat(new URL(`../public/${entry.previewImage}`, import.meta.url));
      assert.ok(info.size > 10_000, `${entry.previewImage} should be a non-empty image`);
    }
  });

  it('keeps the base game out of the DLC list and its installed count', () => {
    const items = resolveDlcCatalog([{ id: DEFAULT_CULTURE_ID, name: 'Modern (Default)' }]);
    assert.equal(items.length, OFFICIAL_DLC_CATALOG.length);
    assert.ok(items.every(item => !item.mounted && item.entry.id !== MODERN_ENTRY.id));
  });

  it('orders the timeline from the oldest era, with undated packs last', () => {
    const items = timelineOrder(resolveDlcCatalog([], [
      { id: 'cityzen-culture-mystery', title: 'Mystery', kind: 'dlc', path: 'carts/mystery.cart.png' },
    ]));
    assert.equal(items[0].entry.id, 'age-of-pyramids');
    assert.equal(items.at(-2)?.entry.id, 'cyberpunk-2099');
    assert.equal(items.at(-1)?.entry.id, 'mystery');
    assert.equal(items.at(-1)?.entry.startYear, undefined);
  });

  it('matches both bare and cart-prefixed culture IDs', () => {
    assert.equal(matchesCultureBaseId('abyssal-reef', 'abyssal-reef'), true);
    assert.equal(matchesCultureBaseId('dev-abyssal-reef:abyssal-reef', 'abyssal-reef'), true);
    assert.equal(matchesCultureBaseId('ww2-times', 'ww2-times'), true);
    assert.equal(matchesCultureBaseId('dev-ww2-times:ww2-times', 'ww2-times'), true);
    assert.equal(matchesCultureBaseId('cityzen-culture-ww2-times:ww2-times', 'ww2-times'), true);
    assert.equal(matchesCultureBaseId('dev-roman-times:imperial-rome', 'ww2-times'), false);
  });

  it('resolves mounted status for official DLCs and appends extra custom DLCs', () => {
    const mounted: CultureConfig[] = [
      { id: DEFAULT_CULTURE_ID, name: 'Modern (Default)' },
      { id: 'dev-abyssal-reef:abyssal-reef', name: 'Abyssal Reef Colony', startYear: 2085 },
      { id: 'dev-ww2-times:ww2-times', name: 'WW2 Times', startYear: 1939 },
      { id: 'dev-roman-times:imperial-rome', name: 'Imperial Rome', startYear: 117 },
      {
        id: 'community-steampunk:victorian-steam',
        name: 'Victorian Steam',
        eraLabel: 'Steam Age',
        startYear: 1888,
        currencySymbol: '£',
        description: 'Clockwork airships and brass factories.',
      },
    ];

    const resolved = resolveDlcCatalog(mounted);
    assert.equal(resolved.length, OFFICIAL_DLC_CATALOG.length + 1);
    assert.equal(resolved[0].entry.id, 'abyssal-reef');
    assert.equal(resolved[0].mounted?.id, 'dev-abyssal-reef:abyssal-reef');
    assert.equal(resolved[1].entry.id, 'ww2-times');
    assert.equal(resolved[1].mounted?.id, 'dev-ww2-times:ww2-times');
    assert.equal(resolved[2].entry.id, 'age-of-pyramids');
    assert.equal(resolved[2].mounted, undefined);
    assert.equal(resolved[3].entry.id, 'imperial-rome');
    assert.equal(resolved[3].mounted?.id, 'dev-roman-times:imperial-rome');
    const custom = resolved[resolved.length - 1];
    assert.equal(custom.entry.id, 'community-steampunk:victorian-steam');
    assert.equal(custom.entry.emblem, 'custom');
    assert.equal(custom.mounted?.id, 'community-steampunk:victorian-steam');
  });

  it('merges live CityZen Carts registry entries and appends registry-only DLCs', () => {
    const resolved = resolveDlcCatalog([], [
      {
        id: 'cityzen-culture-imperial-rome',
        title: 'Imperial Rome',
        version: '1.0.0',
        kind: 'dlc',
        extends: 'cityzen',
        path: 'carts/dlc/cityzen/cityzen-culture-imperial-rome.cart.png',
        size: 1_400_000,
      },
      {
        id: 'cityzen-culture-ancient-greece',
        title: 'Ancient Greece',
        version: '1.0.0',
        kind: 'dlc',
        extends: 'cityzen',
        description: 'Found a Classical Age polis.',
        tags: ['cityzen', 'dlc', 'ancient', 'greece'],
        path: 'carts/dlc/cityzen/cityzen-culture-ancient-greece.cart.png',
        size: 644_000,
      },
      {
        id: 'other-game-pack',
        title: 'Other Game Pack',
        kind: 'dlc',
        extends: 'other-game',
        path: 'carts/dlc/other-game/other-game-pack.cart.png',
      },
    ]);

    assert.equal(resolved.length, OFFICIAL_DLC_CATALOG.length + 1);
    const rome = resolved.find(i => i.entry.id === 'imperial-rome');
    assert.equal(rome?.registryCart?.id, 'cityzen-culture-imperial-rome');
    const greece = resolved.find(i => i.entry.id === 'ancient-greece');
    assert.ok(greece, 'should append registry-only Ancient Greece DLC');
    assert.equal(greece.entry.name, 'Ancient Greece');
    assert.equal(greece.entry.cartFilename, 'cityzen-culture-ancient-greece.cart.png');
    assert.equal(resolved.some(i => i.entry.id === 'other-game-pack'), false);
  });
  it('shows preview artwork for discovered historical DLCs and Ancient Greece', async () => {
    const ids = [
      'ancient-greece',
      'before-the-kings',
      'early-israel-1933-1950',
      'hasmonean-crossroads',
      'islamic-golden-age',
      'kingdom-of-israel',
      'occupied-europe',
      'second-temple-days',
    ];
    const mounted: CultureConfig[] = ids.map(id => ({ id: `dev-${id}:${id}`, name: id, startYear: 1000 }));
    const registry = ids.map(id => ({
      id: `cityzen-culture-${id}`,
      title: id,
      kind: 'dlc',
      path: `carts/dlc/cityzen/cityzen-culture-${id}.cart.png`,
    }));
    for (const resolved of [resolveDlcCatalog(mounted), resolveDlcCatalog([], registry)]) {
      for (const id of ids) {
        const item = resolved.find(i => matchesCultureBaseId(i.entry.id, id));
        assert.equal(item?.entry.previewImage, `dlc-previews/${id}.jpg`);
        const info = await stat(new URL(`../public/dlc-previews/${id}.jpg`, import.meta.url));
        assert.ok(info.size > 10_000);
      }
    }
    const unknown = resolveDlcCatalog([{ id: 'dev-unknown:unknown', name: 'Unknown', startYear: 1000 }]);
    assert.equal(unknown[unknown.length - 1].entry.previewImage, undefined);
  });
});
