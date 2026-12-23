import { registerHooks } from 'node:module';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.includes('/client/src/'))
      return nextResolve(specifier.slice(0, -3) + '.ts', context);
    return nextResolve(specifier, context);
  },
});

const { createGun, disposeGun, GUN_MODEL_FILES } = await import('../src/world/explore/PlayerAppearance.ts');
const { createGalleryCatalog } = await import('../src/ui/ModelGalleryCatalog.ts');

const models = new URL('../public/models/', import.meta.url);

async function glbJson(file: URL): Promise<Record<string, any>> {
  const bytes = await readFile(file);
  assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'GLB magic');
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
}

const near = (a: number, b: number, tolerance: number, message: string) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} vs ${b}`);

for (const [shape, dir, file, maxBytes] of [
  ['pistol', 'glock-17', 'glock-17.glb', 150_000],
  ['revolver', 'korth-revolver', 'korth-revolver.glb', 150_000],
  ['rifle', 'ak-74', 'ak-74.glb', 400_000],
  ['shotgun', 'shotgun', 'shotgun.glb', 150_000],
  ['sniper', 'awm-sniper', 'awm-sniper.glb', 400_000],
] as const) {
  test(`${dir} is a small Draco GLB in the procedural ${shape}'s frame`, async () => {
    const path = new URL(`${dir}/${file}`, models);
    assert.equal(GUN_MODEL_FILES[shape], `${dir}/${file}`);
    const manifest = JSON.parse(await readFile(new URL(`${dir}/manifest.json`, models), 'utf8'));
    const bytes = (await stat(path)).size;
    assert.equal(manifest.bytes, bytes);
    assert.ok(bytes < maxBytes, `${dir} is ${bytes} bytes`);
    const json = await glbJson(path);
    assert.ok(json.extensionsUsed?.includes('KHR_draco_mesh_compression'), 'Draco compressed');
    assert.ok(json.extensionsRequired?.includes('KHR_draco_mesh_compression'));
    assert.ok(json.materials.length >= 4, 'separate PBR finishes per part');
    for (const material of json.materials) assert.ok(material.pbrMetallicRoughness, `${material.name} is PBR`);
    await stat(new URL(`${dir}/ATTRIBUTION.txt`, models));

    // Manifest bounds are glTF Y-up: x along the barrel, y up, z across.
    const stand = createGun(shape);
    const standIn = new THREE.Box3().setFromObject(stand);
    const [minX, minY, minZ] = manifest.boundsMin as [number, number, number];
    const [maxX, maxY, maxZ] = manifest.boundsMax as [number, number, number];
    // The sniper's stand-in is only a rough long rifle; its model is checked against the AK-74's frame instead.
    if (shape !== 'sniper') {
      near(minX, standIn.min.x, 0.01, 'rear');
      near(maxX, standIn.max.x, 0.01, 'muzzle');
      near(maxY, standIn.max.y, 0.012, 'top of sights');
    }
    near(maxX, (stand.userData.muzzle as [number, number])[0], 0.01, 'muzzle marker');
    // The AWM's bolt handle sticks out to one side, so its bounding box is a little off centre; its barrel is centred.
    near(minZ + maxZ, 0, shape === 'sniper' ? 0.004 : 0.002, 'centred across');
    // The AWM's origin is the middle of its short pistol grip, so only the grip's lower half hangs below it.
    assert.ok(minY < (shape === 'sniper' ? -0.02 : -0.05), 'grip and magazine hang below the origin');
    assert.ok(minX < 0 && maxX > 0, 'grip origin lies between butt and muzzle');
    disposeGun(stand);
  });
}

test('the pistol, revolver, SMG, shotgun, rifle, HK416 and sniper start as procedural stand-ins, and every gun has a model', async () => {
  for (const shape of ['pistol', 'rifle', 'sniper', 'revolver', 'smg', 'shotgun'] as const) {
    const gun = createGun(shape);
    assert.equal(gun.name, `gun-${shape}`);
    assert.ok(gun.children.length > 0, `${shape} has a mesh straight away`);
    assert.ok(Array.isArray(gun.userData.muzzle));
    disposeGun(gun);
    assert.equal(gun.userData.disposed, true);
  }
  assert.deepEqual(Object.keys(GUN_MODEL_FILES).sort(), ['hk416', 'pistol', 'revolver', 'rifle', 'shotgun', 'smg', 'sniper']);
});

test('the model gallery lists the Glock 17, the Korth revolver, the Uzi, the AK-74, the pump shotgun, the HK416 and the AWM sniper', async () => {
  const catalog = createGalleryCatalog();
  for (const [id, file] of [['glock-17/glock-17', 'models/glock-17/glock-17.glb'], ['korth-revolver/korth-revolver', 'models/korth-revolver/korth-revolver.glb'], ['uzi/uzi', 'models/uzi/uzi.glb'], ['ak-74/ak-74', 'models/ak-74/ak-74.glb'], ['shotgun/shotgun', 'models/shotgun/shotgun.glb'], ['hk-416/hk-416', 'models/hk-416/hk-416.glb'], ['awm-sniper/awm-sniper', 'models/awm-sniper/awm-sniper.glb']]) {
    const entry = catalog.find(model => model.id === id);
    assert.ok(entry, `${id} in the gallery`);
    assert.equal(entry!.file, file);
    await stat(new URL(file.replace('models/', ''), models));
  }
});

test('uzi is a small Draco GLB for the submachine gun, grip at the origin', async () => {
  const path = new URL('uzi/uzi.glb', models);
  assert.equal(GUN_MODEL_FILES.smg, 'uzi/uzi.glb');
  const manifest = JSON.parse(await readFile(new URL('uzi/manifest.json', models), 'utf8'));
  const bytes = (await stat(path)).size;
  assert.equal(manifest.bytes, bytes);
  assert.ok(bytes < 150_000, `uzi is ${bytes} bytes`);
  assert.ok(manifest.triangles >= 4_000 && manifest.triangles <= 20_000, `uzi has ${manifest.triangles} triangles`);
  const json = await glbJson(path);
  assert.ok(json.extensionsUsed?.includes('KHR_draco_mesh_compression'), 'Draco compressed');
  assert.ok(json.extensionsRequired?.includes('KHR_draco_mesh_compression'));
  assert.ok(json.materials.length >= 4, 'separate PBR finishes per part');
  for (const material of json.materials) assert.ok(material.pbrMetallicRoughness, `${material.name} is PBR`);
  await stat(new URL('uzi/ATTRIBUTION.txt', models));

  // Manifest bounds are glTF Y-up: x along the barrel, y up, z across.
  const [minX, minY, minZ] = manifest.boundsMin as [number, number, number];
  const [maxX, maxY, maxZ] = manifest.boundsMax as [number, number, number];
  near(maxX - minX, 0.477, 0.005, 'length, stock extended with suppressor');
  near(maxX, manifest.muzzle[0], 0.001, 'muzzle at the suppressor tip');
  assert.ok(minX < 0 && maxX > 0, 'grip origin lies between butt plate and muzzle');
  assert.ok(minX > -0.25 && maxX < 0.3, 'compact, shorter than the rifle');
  assert.ok(minY < -0.05, 'grip and magazine hang below the origin');
  assert.ok(maxY > 0.1, 'sights and top rail rise above the origin');
  const smg = createGun('smg');
  assert.ok(smg.children.length > 0, 'smg has a mesh straight away');
  disposeGun(smg);
});

test('hk-416 is a small textured Draco GLB in the rifle frame, sold as its own gun', async () => {
  const path = new URL('hk-416/hk-416.glb', models);
  assert.equal(GUN_MODEL_FILES.hk416, 'hk-416/hk-416.glb');
  assert.equal(GUN_MODEL_FILES.rifle, 'ak-74/ak-74.glb', 'the AK-74 stays the rifle');
  const manifest = JSON.parse(await readFile(new URL('hk-416/manifest.json', models), 'utf8'));
  const bytes = (await stat(path)).size;
  assert.equal(manifest.bytes, bytes);
  assert.ok(bytes < 200_000, `hk-416 is ${bytes} bytes`);
  assert.ok(manifest.triangles >= 5_000 && manifest.triangles <= 25_000, `${manifest.triangles} triangles`);
  const json = await glbJson(path);
  assert.ok(json.extensionsUsed?.includes('KHR_draco_mesh_compression'), 'Draco compressed');
  assert.ok(json.extensionsRequired?.includes('KHR_draco_mesh_compression'));
  assert.ok(json.images.length >= 1, 'keeps its supplied textures');
  for (const material of json.materials) assert.ok(material.pbrMetallicRoughness, `${material.name} is PBR`);
  await stat(new URL('hk-416/ATTRIBUTION.txt', models));

  const [minX, minY, minZ] = manifest.boundsMin as [number, number, number];
  const [maxX, maxY, maxZ] = manifest.boundsMax as [number, number, number];
  const length = maxX - minX;
  assert.ok(length > 0.8 && length < 1.15, `carbine length ${length}`);
  near(maxX, manifest.muzzle[0], 0.01, 'muzzle at the front');
  assert.ok(minY < -0.05, 'grip and magazine hang below the origin');
  assert.ok(minX < 0 && maxX > 0, 'grip origin lies between butt and muzzle');
  assert.ok(maxZ - minZ < 0.12, 'slim across');

  const gun = createGun('hk416');
  assert.equal(gun.name, 'gun-hk416');
  assert.ok(gun.children.length > 0, 'procedural rifle stand-in straight away');
  near((gun.userData.muzzle as [number, number])[0], manifest.muzzle[0], 0.01, 'muzzle marker');
  disposeGun(gun);

  const { itemsOf } = await import('../src/world/explore/PlayerWallet.ts');
  const hk = itemsOf('guns').find(item => item.id === 'gun-hk416');
  assert.ok(hk && hk.shop === 'guns' && hk.gun === 'hk416', 'HK416 listed in the gun shop');
  assert.ok(itemsOf('guns').some(item => item.id === 'gun-rifle' && item.shop === 'guns' && item.gun === 'rifle'), 'Rifle still listed');
  const entry = createGalleryCatalog().find(model => model.id === 'hk-416/hk-416');
  assert.ok(entry, 'HK416 in the gallery');
  assert.equal(entry!.file, 'models/hk-416/hk-416.glb');
});

test('the AWM sniper comes with its scope: a black scope body and tinted lenses on top', async () => {
  const json = await glbJson(new URL('awm-sniper/awm-sniper.glb', models));
  const names = (json.materials as Array<{ name: string }>).map(m => m.name);
  assert.ok(names.some(n => /scope and rings/.test(n)), 'scope body material');
  assert.ok(names.some(n => /lenses/.test(n)), 'lens material');
  assert.ok(names.some(n => /olive drab polymer/.test(n)), 'olive drab chassis material');
  assert.ok(json.meshes[0].primitives.length >= 4, 'one primitive per finish');
  const manifest = JSON.parse(await readFile(new URL('awm-sniper/manifest.json', models), 'utf8'));
  assert.ok(manifest.lensFaces > 0, 'lens discs kept through simplification');
  assert.ok(manifest.length >= 1.15 && manifest.length <= 1.2, `AWM length ${manifest.length}`);
  // The scope sits above the receiver: the model is taller than the AK-74's iron sights.
  const ak = JSON.parse(await readFile(new URL('ak-74/manifest.json', models), 'utf8'));
  assert.ok(manifest.boundsMax[1] > ak.boundsMax[1] + 0.05, 'scope rises above the rifle');
  // Same frame as the AK-74: butt behind the grip, muzzle ahead, grip near the origin.
  assert.ok(manifest.boundsMin[0] < -0.2 && manifest.boundsMax[0] > 0.8);
});

test('the gun shop sells the AWM sniper rifle beside the AK-74 rifle', async () => {
  const { SHOP_ITEMS } = await import('../src/world/explore/PlayerWallet.ts');
  const guns = SHOP_ITEMS.filter(item => item.shop === 'guns');
  const sniper = guns.find(item => item.id === 'gun-sniper');
  assert.ok(sniper && sniper.shop === 'guns');
  assert.equal(sniper!.shop === 'guns' ? sniper!.gun : null, 'sniper');
  assert.match(sniper!.name, /sniper/i);
  const rifle = guns.find(item => item.id === 'gun-rifle');
  assert.ok(rifle && rifle.shop === 'guns' && rifle.gun === 'rifle', 'the AK-74 rifle stays on sale');
  assert.ok(sniper!.price > rifle!.price);
});

test('the sniper rifle is a slow bolt-action with the longest reach and tightest spread', async () => {
  const { GUN_SPECS } = await import('../src/world/explore/Ballistics.ts');
  for (const [shape, spec] of Object.entries(GUN_SPECS)) {
    if (shape === 'sniper') continue;
    assert.ok(GUN_SPECS.sniper.range > spec.range, `range over ${shape}`);
    assert.ok(GUN_SPECS.sniper.spread < spec.spread, `spread under ${shape}`);
    assert.ok(GUN_SPECS.sniper.interval > spec.interval, `slower than ${shape}`);
  }
});

test('aiming the sniper rifle shows its scope sight and zooms in, and leaving restores the view', async () => {
  const css = await readFile(new URL('../src/ui/styles/main.css', import.meta.url), 'utf8');
  assert.match(css, /\.sniper-scope \{/);
  assert.match(css, /\.drive-crosshair-mildot \{/);
  const mode = await readFile(new URL('../src/world/explore/ExploreMode.ts', import.meta.url), 'utf8');
  assert.match(mode, /walker\.gunInHand === 'sniper'/);
  assert.match(mode, /restoreScopeZoom\(\)/);
  const walker = await readFile(new URL('../src/world/explore/WalkTraveller.ts', import.meta.url), 'utf8');
  assert.match(walker, /get gunInHand\(\)/);
  assert.match(walker, /get aimWeight\(\)/);
});
