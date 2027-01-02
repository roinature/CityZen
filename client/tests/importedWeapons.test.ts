import { registerHooks } from 'node:module';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { PlayerWallet, SHOP_ITEMS, isGunWeaponItem } = await import('../src/world/explore/PlayerWallet.ts');
const { createGalleryCatalog } = await import('../src/ui/ModelGalleryCatalog.ts');

const repo = new URL('../../', import.meta.url);
const inPublic = (id: string) => `client/public/models/${id}/${id}.glb`;

async function glb(path: string) {
  const bytes = await readFile(new URL(path, repo));
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, `${path} is a GLB`);
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  // A weapon may come in several pieces, each with its own material.
  const parts = json.meshes[0].primitives.map((p: any) => json.accessors[p.attributes.POSITION]);
  const bound = (key: 'min' | 'max') => [0, 1, 2].map(k => Math[key](...parts.map((p: any) => p[key][k])));
  const triangles = json.meshes[0].primitives.reduce((n: number, p: any) => n + json.accessors[p.indices].count / 3, 0);
  return { size: bytes.length, json, min: bound('min'), max: bound('max'), triangles };
}

test('imported hand weapons are small and sit in the gun frame', async () => {
  for (const [path, length] of [
    ['dlc/medieval-europe/models/knightly-longsword.glb', 1.08], ['dlc/medieval-europe/models/infantry-spear.glb', 1.9], [inPublic('m4-carbine'), 1.09],
    [inPublic('walnut-pump-shotgun'), 0.94], [inPublic('glock-19'), 0.187],
    [inPublic('combat-shotgun'), 0.95], [inPublic('breacher-shotgun'), 0.86],
    ['dlc/wild-west/models/peacemaker-revolver.glb', 0.26], ['dlc/wild-west/models/blued-navy-revolver.glb', 0.33],
    ['dlc/wild-west/models/engraved-navy-revolver.glb', 0.32], ['dlc/wild-west/models/lever-action-rifle.glb', 1],
    ['dlc/cyberpunk-2099/models/riot-shotgun.glb', 0.95], ['dlc/abyssal-reef/models/boarding-shotgun.glb', 0.95],
    ['dlc/ww2-times/models/marksman-rifle.glb', 1.19],
    ['dlc/edo-japan/models/katana.glb', 1], ['dlc/cyberpunk-2099/models/pulse-carbine.glb', 1],
  ] as const) {
    const { size, json, min, max, triangles } = await glb(path);
    assert.ok(size < 450_000, `${path} is ${size} bytes`);
    assert.ok(triangles <= 18_000, `${path} has ${triangles} triangles`);
    assert.ok(json.extensionsRequired.includes('KHR_draco_mesh_compression'), `${path} is Draco-compressed`);
    assert.ok(Math.abs(max[0] - min[0] - length) < 0.01, `${path} is ${max[0] - min[0]} m long`);
    assert.ok(min[0] < 0 && max[0] > -min[0], `${path} points along +X from its grip`);
    assert.ok(Math.abs(min[2] + max[2]) < 0.005, `${path} is centred across`);
  }
});

test('the pulse carbine says where its foregrip and muzzle are', async () => {
  const { json } = await glb('dlc/cyberpunk-2099/models/pulse-carbine.glb');
  const { forend, muzzle } = json.nodes[0].extras;
  assert.equal(forend.length, 3);
  assert.ok(forend[0] > 0 && forend[0] < muzzle[0]);
});

test('the field ballista stands on its wheels', async () => {
  const { min, max, size } = await glb('dlc/medieval-europe/models/field-ballista.glb');
  assert.ok(size < 420_000);
  assert.ok(Math.abs(min[1]) < 0.001);
  assert.ok(Math.abs(max[2] - min[2] - 1) < 0.01, 'one unit long');
});

test('the modern gun shop sells each imported gun under their own names', async () => {
  for (const id of ['gun-m4', 'gun-walnut-pump', 'gun-glock19', 'gun-combat-shotgun', 'gun-breacher']) {
    const item = SHOP_ITEMS.find(i => i.id === id);
    assert.ok(isGunWeaponItem(item) && item.model, id);
    await stat(new URL(`client/public/${item.model}`, repo));
    const wallet = new PlayerWallet(`test-${id}`);
    wallet.earn(10_000);
    assert.equal(wallet.buy(id).ok, true);
    wallet.equipGun(id);
    assert.equal(wallet.getLook().gunModel, item.model);
    assert.equal(wallet.getLook().gunName, item.name);
  }
});

test('each imported weapon is in the gallery or sold in the pack of its era', async () => {
  const gallery = new Set(createGalleryCatalog().map(m => m.file));
  for (const id of ['m4-carbine', 'walnut-pump-shotgun', 'glock-19', 'combat-shotgun', 'breacher-shotgun', 'shotgun-shells'])
    assert.ok(gallery.has(`models/${id}/${id}.glb`), id);
  for (const [dlc, model] of [['edo-japan', 'katana'], ['cyberpunk-2099', 'pulse-carbine'], ['cyberpunk-2099', 'riot-shotgun'],
    ['wild-west', 'peacemaker-revolver'], ['wild-west', 'blued-navy-revolver'], ['wild-west', 'engraved-navy-revolver'], ['wild-west', 'lever-action-rifle'],
    ['ww2-times', 'marksman-rifle'], ['abyssal-reef', 'boarding-shotgun'], ['medieval-europe', 'knightly-longsword'], ['medieval-europe', 'infantry-spear']]) {
    const pack = JSON.parse(await readFile(new URL(`dlc/${dlc}/pack.json`, repo), 'utf8'));
    assert.ok(pack.cultures[0].shopProducts.guns.some((g: { model?: string }) => g.model === `models/${model}.glb`), `${dlc} sells ${model}`);
  }
});
