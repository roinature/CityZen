import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PngCartAPI, PngCartDLC } from '../src/cart/dlcManager.ts';
import type { GalleryModel } from '../src/ui/ModelGalleryCatalog.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { DLCManager } = await import('../src/cart/dlcManager.ts');
const { getDLCResidentialModelIds, getResidentialModelFootprint } = await import('../src/world/ResidentialModels.ts');

function createFakePngCart(initial: PngCartDLC[] = []) {
  const dlcs = [...initial];
  const listeners = new Set<(e: { type: 'added' | 'removed'; dlc: PngCartDLC; dlcs: PngCartDLC[] }) => void>();
  const api: PngCartAPI = {
    get dlcs() { return dlcs.slice(); },
    getDLC: id => dlcs.find(d => d.id === id) ?? null,
    onDLCChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return {
    api,
    push(dlc: PngCartDLC) {
      dlcs.push(dlc);
      for (const fn of listeners) fn({ type: 'added', dlc, dlcs: dlcs.slice() });
    },
    remove(id: string) {
      const idx = dlcs.findIndex(d => d.id === id);
      if (idx < 0) return;
      const [old] = dlcs.splice(idx, 1);
      for (const fn of listeners) fn({ type: 'removed', dlc: old, dlcs: dlcs.slice() });
    },
  };
}

describe('DLCManager', () => {
  it('loads multiple DLCs at startup and hot-loads/hot-unloads live', async () => {
    const gallery: GalleryModel[] = [];
    const notices: string[] = [];

    const packA = {
      buildings: [
        { id: 'neon-tower', name: 'Neon Tower', file: 'models/neon-tower.glb', footprint: { w: 4, d: 3 } },
      ],
      gallery: [
        { id: 'cyber-car', name: 'Cyber Cruiser', category: 'Vehicles', file: 'models/cyber-car.glb' },
      ],
    };

    const fakeFetch = (async (url: string | URL | Request) => {
      const s = String(url);
      if (s === '/__dlc/cityzen-neon/pack.json') {
        return new Response(JSON.stringify(packA), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const fake = createFakePngCart([
      {
        id: 'cityzen-neon',
        title: 'Neon District',
        base: '/__dlc/cityzen-neon/',
        files: ['pack.json', 'models/neon-tower.glb', 'models/cyber-car.glb'],
      },
    ]);

    const mgr = new DLCManager({
      addGalleryModels: models => gallery.push(...models),
      removeGalleryModels: dlcId => {
        for (let i = gallery.length - 1; i >= 0; i--) {
          if (gallery[i].dlcId === dlcId) gallery.splice(i, 1);
        }
      },
      notify: msg => notices.push(msg),
      fetchFn: fakeFetch,
    });

    await mgr.start(fake.api);

    // Initial DLC mounted: residential building + 2 gallery items
    assert.deepEqual(getDLCResidentialModelIds(), ['cityzen-neon:neon-tower']);
    assert.deepEqual(getResidentialModelFootprint('cityzen-neon:neon-tower'), { w: 4, d: 3 });
    assert.equal(gallery.length, 2);
    assert.equal(gallery[0].url, '/__dlc/cityzen-neon/models/neon-tower.glb');
    assert.equal(gallery[1].url, '/__dlc/cityzen-neon/models/cyber-car.glb');
    assert.equal(notices.length, 0); // silent on initial startup

    // Hot-load a second DLC with no pack.json (auto-discovers .glb files)
    fake.push({
      id: 'cityzen-props',
      title: 'Street Props Pack',
      base: '/__dlc/cityzen-props/',
      files: ['assets/fountain.glb', 'README.txt'],
    });
    await new Promise(r => setTimeout(r, 10));

    assert.equal(gallery.length, 3);
    assert.equal(gallery[2].name, 'Fountain');
    assert.equal(gallery[2].url, '/__dlc/cityzen-props/assets/fountain.glb');
    assert.deepEqual(notices, ['DLC loaded: Street Props Pack']);

    // Hot-unload first DLC
    fake.remove('cityzen-neon');
    await new Promise(r => setTimeout(r, 10));

    assert.deepEqual(getDLCResidentialModelIds(), []);
    assert.equal(gallery.length, 1);
    assert.equal(gallery[0].dlcId, 'cityzen-props');
    assert.deepEqual(notices, ['DLC loaded: Street Props Pack', 'DLC unloaded: Neon District']);

    // Clean up remaining DLC
    await mgr.unmount('cityzen-props', false);
    mgr.stop();
  });
});
