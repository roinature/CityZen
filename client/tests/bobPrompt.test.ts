import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { bobPrompt } = await import('../src/ui/bobPrompt.ts');
const { BOB_SOURCES } = await import('../src/ui/bobSources.ts');
const { createGalleryCatalog } = await import('../src/ui/ModelGalleryCatalog.ts');
const { registerDLCResidentialModel, unregisterDLCResidentialModel, setActiveCultureResidentialFilter, getDLCResidentialModelIds, getAllDLCZoneModelIds, BASE_GAME_ONLY } = await import('../src/world/ResidentialModels.ts');

const bench = { id: 'street-bench/street-bench', name: 'Street bench', category: 'Props' as const, description: 'A bench.', file: 'models/street-bench/street-bench.glb' };

test('the Bob prompt names the GLB and what was measured on it', () => {
  const text = bobPrompt(bench, { size: [1.8, 0.89, 0.61], triangles: 692, materials: ['wood'], nodes: ['frame', 'slats'], animations: [], skinned: false });
  assert.match(text, /client\/public\/models\/street-bench\/street-bench\.glb/);
  assert.match(text, /1\.8 x 0\.89 x 0\.61/);
  assert.match(text, /Triangles: 692/);
  assert.match(text, /frame, slats/);
});

test('code-built and DLC models do not claim a GLB file', () => {
  const built = bobPrompt({ ...bench, id: 'code-built', file: undefined });
  assert.match(built, /built in code/);
  assert.doesNotMatch(built, /client\/public/);
  assert.match(bobPrompt({ ...bench, file: undefined, dlcId: 'cart' }), /DLC cart "cart"/);
});

test('models made with Bob point to their script and how to rebuild them', () => {
  const ids = new Set(createGalleryCatalog().map(model => model.id));
  for (const [id, { pipe, build }] of Object.entries(BOB_SOURCES)) {
    assert.ok(ids.has(id), `${id} is in the gallery`);
    for (const path of [pipe, ...(build ? [build.split(' ')[1]] : [])])
      assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), path);
  }
  const shop = bobPrompt(createGalleryCatalog().find(model => model.id === 'zone_commercial-low-1')!);
  assert.match(shop, /corner-shop\.pipe/);
  assert.match(shop, /node scripts\/build-corner-shop\.mjs/);
  assert.doesNotMatch(shop, /it is built in code/);
});

test('zone entries show the base game under any culture, without the zone overlay', async () => {
  registerDLCResidentialModel('era:shop', 'shop.glb', { w: 2, d: 2 }, 'era', 'commercial', ['low']);
  registerDLCResidentialModel('any:shop', 'shop.glb', { w: 2, d: 2 }, undefined, 'commercial', ['low']);
  setActiveCultureResidentialFilter('era');
  try {
    assert.deepEqual(getDLCResidentialModelIds(undefined, 'commercial', 'low'), ['era:shop', 'any:shop']);
    assert.deepEqual(getDLCResidentialModelIds(BASE_GAME_ONLY, 'commercial', 'low'), []);
    assert.deepEqual(getAllDLCZoneModelIds(BASE_GAME_ONLY), []);
    const { object, dispose } = await createGalleryCatalog().find(model => model.id === 'zone_commercial-low-1')!.create!();
    const names = new Set<string>();
    object.traverse(child => { if (child.name) names.add(child.name); });
    assert.deepEqual([...names], ['city-buildings', 'corner-shop-walls', 'corner-shop-trim', 'corner-shop-glass']);
    dispose?.();
  } finally {
    setActiveCultureResidentialFilter(undefined);
    unregisterDLCResidentialModel('era:shop');
    unregisterDLCResidentialModel('any:shop');
  }
});
