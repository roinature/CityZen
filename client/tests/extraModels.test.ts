import { registerHooks } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingType, validateCultureConfig } from '@cityzen/shared';
import type { GalleryModel } from '../src/ui/ModelGalleryCatalog.ts';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/')) return nextResolve(specifier.slice(0, -3) + '.ts', context);
  return nextResolve(specifier, context);
} });
(globalThis as { document?: unknown }).document ??= {
  createElement: () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 64 }),
      beginPath() {}, moveTo() {}, bezierCurveTo() {}, closePath() {}, clip() {},
      fillStyle: '',
    }),
  }),
};
const { DLCManager, validateDLCPack } = await import('../src/cart/dlcManager.ts');
const { readCartBundle } = await import('../src/cart/cartFile.ts');
const { extraModelUrl, hasExtraModel, isExtrasPackMounted, isInBaseGame, onExtraModelsChanged } = await import('../src/world/ExtraModels.ts');
const { TRIPO_BUSES, TRIPO_VEHICLES } = await import('../src/world/TripoVehicles.ts');
const { TRIPO_VESSELS } = await import('../src/world/TripoVessels.ts');
const { MODERN_MODELS } = await import('../src/world/modernSites.ts');
const { getAllResidentialModelIds } = await import('../src/world/ResidentialModels.ts');
const { createServiceVehicleMesh } = await import('../src/world/ServiceVehicles.ts');

const { PACK_RESIDENTIAL_MODELS } = await import('../src/world/ResidentialModels.ts');
const { PACK_PARTS, packPartUrl } = await import('../src/world/ExtraModels.ts');

const root = new URL('../../', import.meta.url), dir = new URL('dlc/modern-extras/', root);
const pack = JSON.parse(readFileSync(new URL('pack.json', dir), 'utf8'));
const entries: Array<{ id: string; file: string }> = [...pack.extras.vehicles, ...pack.extras.boats, ...pack.extras.buildings];
const files = readdirSync(dir, { recursive: true }).map(String);
const known = [
  ...TRIPO_VEHICLES.map(m => [m.id, 'tripo-vehicles']), ...TRIPO_VESSELS.map(m => [m.id, 'tripo-vessels']), ...MODERN_MODELS.map(m => [m.id, 'tripo-buildings']),
  ...PACK_RESIDENTIAL_MODELS.map(id => [id, id]),
] as Array<[string, string]>;

test('every import is in the game or in exactly one pack, where its list says', () => {
  const packs = readdirSync(new URL('dlc/', root)).filter(name => existsSync(new URL(`dlc/${name}/pack.json`, root)));
  const listed = packs.flatMap(name => Object.values(JSON.parse(readFileSync(new URL(`dlc/${name}/pack.json`, root), 'utf8')).extras ?? {}).flat() as Array<{ id: string }>);
  const cultures = packs.flatMap(name => (JSON.parse(readFileSync(new URL(`dlc/${name}/pack.json`, root), 'utf8')).cultures ?? []) as any[]);
  const inEras = new Set(cultures.flatMap(c => [...c.vehicles ?? [], ...c.boats ?? [], ...c.buildings ?? []].map((m: { id: string }) => m.id)));
  for (const [id, folder] of known) {
    const count = listed.filter(entry => entry.id === id).length;
    assert.equal(existsSync(new URL(`client/public/models/${folder}/${id}.glb`, root)), isInBaseGame(id), id);
    assert.ok(isInBaseGame(id) ? count === 0 : count === 1 || inEras.has(id), `${id}: in ${count} packs`);
  }
  assert.ok(TRIPO_BUSES.some(bus => isInBaseGame(bus.id)), 'the depots need a bus without any pack');
});

test('the pack is valid, its cart is up to date, and its entries would do for an era as they are', async () => {
  assert.deepEqual(validateDLCPack(pack, files), []);
  const cart = await readCartBundle(new Uint8Array(readFileSync(new URL('cityzen-culture-modern-extras.cart.png', dir))));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(cart.files['pack.json'])), pack);
  assert.equal(cart.manifest.version, pack.version);
  for (const { file } of entries) assert.ok(cart.files[file], file);
  const culture = { id: 'era', name: 'Era', ...pack.extras };
  assert.deepEqual(validateCultureConfig(culture, new Set(Object.values(BuildingType)), files), []);
  assert.match(validateDLCPack({ extras: { vehicles: [{ id: 'hovercraft', file: 'models/hovercraft.glb' }] } }, files).join(), /not a model the game knows.*missing file/);
});

test('mounting the pack brings its models, and unmounting takes them away', async () => {
  const gallery: GalleryModel[] = [], events: string[] = [];
  const stop = onExtraModelsChanged(({ type, id }) => events.push(`${type} ${id}`));
  const manager = new DLCManager({
    addGalleryModels: models => gallery.push(...models),
    fetchFn: (async (url: string) => new Response(readFileSync(new URL(url.replace('/extras/', ''), dir)))) as unknown as typeof fetch,
  });
  const buses = () => new Set(Array.from({ length: 200 }, () => createServiceVehicleMesh('bus').group.userData.busModel as string));
  assert.ok([...buses()].every(isInBaseGame));
  assert.ok(!hasExtraModel('ghost-ship') && !getAllResidentialModelIds().includes('aurelis-tower'));

  await manager.mount({ id: 'cityzen-culture-modern-extras', title: 'Modern Extras', base: '/extras/', files });
  assert.equal(gallery.length, entries.length);
  assert.ok(known.every(([id]) => hasExtraModel(id)));
  assert.ok(isExtrasPackMounted('modern-extras'));
  assert.equal(extraModelUrl('ghost-ship', 'models/tripo-vessels'), '/extras/models/ghost-ship.glb');
  assert.ok(getAllResidentialModelIds().includes('aurelis-tower'));
  assert.ok([...buses()].some(id => !isInBaseGame(id)));

  await manager.unmount('cityzen-culture-modern-extras');
  assert.ok(!hasExtraModel('ghost-ship') && !isExtrasPackMounted('modern-extras') && !getAllResidentialModelIds().includes('aurelis-tower'));
  assert.ok([...buses()].every(isInBaseGame));
  assert.equal(events.length, entries.length * 2);
  stop();
});

test('every part the game draws with comes from one pack, whose cart carries it', async () => {
  const from = new Map<string, string>();
  for (const name of readdirSync(new URL('dlc/', root))) {
    const packDir = new URL(`dlc/${name}/`, root);
    if (!existsSync(new URL('pack.json', packDir))) continue;
    const parts = (JSON.parse(readFileSync(new URL('pack.json', packDir), 'utf8')).extras?.parts ?? []) as Array<{ id: string; file: string }>;
    if (!parts.length) continue;
    const packFiles = readdirSync(packDir, { recursive: true }).map(String), gallery: GalleryModel[] = [];
    const { files: inCart } = await readCartBundle(new Uint8Array(readFileSync(new URL(packFiles.find(f => f.endsWith('.cart.png'))!, packDir))));
    const manager = new DLCManager({
      addGalleryModels: models => gallery.push(...models),
      fetchFn: (async (url: string) => new Response(readFileSync(new URL(url.replace('/p/', ''), packDir)))) as unknown as typeof fetch,
    });
    await manager.mount({ id: name, title: name, base: '/p/', files: packFiles });
    for (const { id, file } of parts) {
      assert.ok(!from.has(id), id);
      from.set(id, name);
      assert.ok(inCart[file], `${file} is in the ${name} cart`);
      assert.equal(packPartUrl(id as typeof PACK_PARTS[number]), `/p/${file}`);
    }
    assert.ok(gallery.every(model => !model.dlcFile?.endsWith('.bin') && !model.dlcFile?.endsWith('.json')));
    await manager.unmount(name);
  }
  assert.deepEqual([...from.keys()].sort(), [...PACK_PARTS].sort());
  for (const id of PACK_PARTS) assert.equal(packPartUrl(id), undefined, id);
});
