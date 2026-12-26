import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { DEFAULT_CULTURE_ID } = await import('@cityzen/shared');
const { DLCManager } = await import('../src/cart/dlcManager.ts');
const { setActiveCulture } = await import('../src/cart/cultureRegistry.ts');
const {
  BUILTIN_BILLBOARD_ADS,
  areBillboardsEnabled,
  getActiveBillboardAdUrls,
  getBillboardUniforms,
  getBuiltinBillboardAdUrls,
} = await import('../src/world/BillboardAds.ts');

describe('BillboardAds and DLC overrides', () => {
  it('exposes built-in billboard ads by default', () => {
    setActiveCulture(DEFAULT_CULTURE_ID);
    assert.equal(areBillboardsEnabled(), true);
    const urls = getActiveBillboardAdUrls();
    assert.equal(urls.length, BUILTIN_BILLBOARD_ADS.length);
    assert.deepEqual(urls, getBuiltinBillboardAdUrls());
    const uniforms = getBillboardUniforms();
    assert.equal(uniforms.uBillboardsEnabled.value, 1);
  });

  it('appends global DLC billboard ads and removes them on unmount', async () => {
    const pack = {
      billboardAds: [
        'ads/neon-ramen.webp',
        { id: 'cyber-soda', file: 'ads/cyber-soda.png' },
      ],
    };
    const manager = new DLCManager({
      fetchFn: async () => new Response(JSON.stringify(pack), { status: 200 }),
    });

    await manager.mount({
      id: 'neon-pack',
      title: 'Neon Pack',
      base: '/__dlc/neon-pack/',
      files: ['pack.json', 'ads/neon-ramen.webp', 'ads/cyber-soda.png'],
    });

    const urls = getActiveBillboardAdUrls();
    assert.equal(urls.length, BUILTIN_BILLBOARD_ADS.length + 2);
    assert.ok(urls.includes('/__dlc/neon-pack/ads/neon-ramen.webp'));
    assert.ok(urls.includes('/__dlc/neon-pack/ads/cyber-soda.png'));

    await manager.unmount('neon-pack');
    assert.deepEqual(getActiveBillboardAdUrls(), getBuiltinBillboardAdUrls());
  });

  it('replaces built-in ads when a DLC sets exclusiveBillboardAds', async () => {
    const pack = {
      exclusiveBillboardAds: true,
      billboardAds: ['ads/retro-cola.jpg', 'ads/retro-cinema.jpg'],
    };
    const manager = new DLCManager({
      fetchFn: async () => new Response(JSON.stringify(pack), { status: 200 }),
    });

    await manager.mount({
      id: 'retro-80s',
      title: 'Retro 80s',
      base: '/__dlc/retro-80s/',
      files: ['pack.json', 'ads/retro-cola.jpg', 'ads/retro-cinema.jpg'],
    });

    assert.deepEqual(getActiveBillboardAdUrls(), [
      '/__dlc/retro-80s/ads/retro-cola.jpg',
      '/__dlc/retro-80s/ads/retro-cinema.jpg',
    ]);

    await manager.unmount('retro-80s');
    assert.deepEqual(getActiveBillboardAdUrls(), getBuiltinBillboardAdUrls());
  });

  it('supports culture-scoped exclusive ads and disabling billboards for historical eras', async () => {
    const pack = {
      cultures: [
        {
          id: 'neo-tokyo',
          name: 'Neo Tokyo',
          exclusiveBillboardAds: true,
          billboardAds: ['ads/tokyo-1.webp', 'ads/tokyo-2.webp'],
        },
        {
          id: 'ancient-rome',
          name: 'Ancient Rome',
          startYear: 117,
          rules: { billboards: false },
        },
      ],
    };
    const manager = new DLCManager({
      fetchFn: async () => new Response(JSON.stringify(pack), { status: 200 }),
    });

    await manager.mount({
      id: 'era-bundle',
      title: 'Era Bundle',
      base: '/__dlc/era-bundle/',
      files: ['pack.json', 'ads/tokyo-1.webp', 'ads/tokyo-2.webp'],
    });

    // Modern culture does not receive culture-scoped ads
    setActiveCulture(DEFAULT_CULTURE_ID);
    assert.deepEqual(getActiveBillboardAdUrls(), getBuiltinBillboardAdUrls());

    // Neo Tokyo switches to exclusively its own ads
    setActiveCulture('era-bundle:neo-tokyo');
    assert.equal(areBillboardsEnabled(), true);
    assert.deepEqual(getActiveBillboardAdUrls(), [
      '/__dlc/era-bundle/ads/tokyo-1.webp',
      '/__dlc/era-bundle/ads/tokyo-2.webp',
    ]);

    // Ancient Rome disables billboards completely
    setActiveCulture('era-bundle:ancient-rome');
    assert.equal(areBillboardsEnabled(), false);
    assert.deepEqual(getActiveBillboardAdUrls(), []);
    assert.equal(getBillboardUniforms().uBillboardsEnabled.value, 0);

    // Unmounting restores Modern defaults
    await manager.unmount('era-bundle');
    assert.equal(areBillboardsEnabled(), true);
    assert.equal(getBillboardUniforms().uBillboardsEnabled.value, 1);
    assert.deepEqual(getActiveBillboardAdUrls(), getBuiltinBillboardAdUrls());
  });
});
