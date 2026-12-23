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

const { createGun, disposeGun, loadGunModel, GUN_MODEL_FILES } = await import('../src/world/explore/PlayerAppearance.ts');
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
    near(minX, standIn.min.x, 0.01, 'rear');
    near(maxX, standIn.max.x, 0.01, 'muzzle');
    near(maxX, (stand.userData.muzzle as [number, number])[0], 0.01, 'muzzle marker');
    near(minZ + maxZ, 0, 0.002, 'centred across');
    near(maxY, standIn.max.y, 0.012, 'top of sights');
    assert.ok(minY < -0.05, 'grip and magazine hang below the origin');
    assert.ok(minX < 0 && maxX > 0, 'grip origin lies between butt and muzzle');
    disposeGun(stand);
  });
}

test('the pistol, revolver, shotgun and rifle start as procedural stand-ins, and other guns have no model', async () => {
  assert.equal(await loadGunModel('smg'), null);
  for (const shape of ['pistol', 'rifle', 'revolver', 'smg', 'shotgun'] as const) {
    const gun = createGun(shape);
    assert.equal(gun.name, `gun-${shape}`);
    assert.ok(gun.children.length > 0, `${shape} has a mesh straight away`);
    assert.ok(Array.isArray(gun.userData.muzzle));
    disposeGun(gun);
    assert.equal(gun.userData.disposed, true);
  }
  assert.deepEqual(Object.keys(GUN_MODEL_FILES).sort(), ['pistol', 'revolver', 'rifle', 'shotgun']);
});

test('the model gallery lists the Glock 17, the Korth revolver, the AK-74 and the pump shotgun', async () => {
  const catalog = createGalleryCatalog();
  for (const [id, file] of [['glock-17/glock-17', 'models/glock-17/glock-17.glb'], ['korth-revolver/korth-revolver', 'models/korth-revolver/korth-revolver.glb'], ['ak-74/ak-74', 'models/ak-74/ak-74.glb'], ['shotgun/shotgun', 'models/shotgun/shotgun.glb']]) {
    const entry = catalog.find(model => model.id === id);
    assert.ok(entry, `${id} in the gallery`);
    assert.equal(entry!.file, file);
    await stat(new URL(file.replace('models/', ''), models));
  }
});
